import { createInstagramApi } from "./instagram.api.js";
import { getInstagramConnection } from "./instagram.connection.js";
import { logRequestError } from "../utils/logging.js";

const messageFields = "id,created_time,from,to,message,attachments";
const permissionHelp = "Check instagram_manage_messages, pages_messaging, and linked Facebook Page access in the Meta login configuration, then reconnect Instagram in Settings. Enable Allow access to messages in Instagram.";
const fail = (status, message) => Object.assign(new Error(message), { status });

function cursor(query = {}) {
  if (query.after === undefined) return undefined;
  if (typeof query.after !== "string" || !query.after || query.after.length > 2048) throw fail(400, "Invalid Instagram pagination cursor.");
  return query.after;
}

function nextCursor(result) {
  // Never return or follow Meta's paging URLs: they can contain access tokens.
  return result.paging?.next && typeof result.paging?.cursors?.after === "string" ? result.paging.cursors.after : null;
}

function conversationId(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_:=+-]{1,512}$/.test(value)) throw fail(400, "Invalid Instagram conversation ID.");
  return encodeURIComponent(value);
}

function safeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

function messageView(message, connection) {
  return {
    id: message.id, text: typeof message.message === "string" ? message.message : "",
    created_at: message.created_time,
    direction: [connection.accountId, connection.pageId].includes(message.from?.id) ? "sent" : "received",
    attachments: (message.attachments?.data || []).map((attachment) => ({
      id: attachment.id,
      url: safeUrl(attachment.image_data?.url || attachment.video_data?.url || attachment.file_url),
    })).filter((attachment) => attachment.url),
  };
}

// Resolve a Page token from the existing server-side OAuth connection. No extra
// credentials or message content are persisted, and account changes take effect immediately.
export async function getInstagramMessagingConnection(connection, fetchImpl = fetch) {
  if (!connection.accessToken || !/^\d+$/.test(connection.accountId || "") || !/^v\d+\.\d+$/.test(connection.version)) {
    throw fail(503, connection.connectionIssue || "Connect Instagram in Settings before opening Instagram messages.");
  }
  const api = createInstagramApi(connection, fetchImpl);
  let after;
  for (let page = 0; page < 20; page += 1) {
    const result = await api("me/accounts", undefined, {
      fields: "id,access_token,tasks,instagram_business_account,connected_instagram_account",
      query: { limit: 100, after },
    });
    const linked = (result.data || []).find((item) =>
      item.instagram_business_account?.id === connection.accountId || item.connected_instagram_account?.id === connection.accountId);
    if (linked) {
      if (!/^\d+$/.test(linked.id || "") || typeof linked.access_token !== "string" || !linked.access_token
        || !linked.tasks?.some((task) => ["MESSAGING", "MANAGE"].includes(task))) throw fail(503, permissionHelp);
      return { ...connection, pageId: linked.id, accessToken: linked.access_token };
    }
    const next = nextCursor(result);
    if (!next) break;
    if (next === after) throw fail(502, "Instagram returned an invalid pagination cursor. Try again.");
    after = next;
  }
  throw fail(503, `No accessible Facebook Page is linked to the connected Instagram account. ${permissionHelp} If Unified Login does not share Page access, use the Facebook User login configuration described in the README.`);
}

async function thread(api, id, connection, fields = messageFields) {
  // Expand the recent messages in the same request to stay within the
  // Conversations API's low request rate while still checking account ownership.
  const result = await api(id, undefined, { fields: `id,participants${fields ? `,messages.limit(20){${fields}}` : ""}` });
  const participants = result.participants?.data || [];
  if (!participants.some((person) => person.id === connection.accountId)) throw fail(404, "Conversation not found for the connected Instagram account.");
  const others = participants.filter((person) => ![connection.accountId, connection.pageId].includes(person.id));
  if (others.length !== 1 || !/^\d+$/.test(others[0].id || "")) throw fail(409, "Only one-to-one Instagram conversations are supported.");
  return {
    conversation: { id: result.id, participant: { id: others[0].id, username: others[0].username || others[0].id } },
    messages: result.messages?.data || [],
  };
}

export function createInstagramMessagingHandlers({ getConnection = getInstagramConnection, fetchImpl = (...args) => fetch(...args), logError = logRequestError, recordContact = async () => {} } = {}) {
  async function context() {
    const connection = await getInstagramMessagingConnection(await getConnection(), fetchImpl);
    return { connection, api: createInstagramApi(connection, fetchImpl) };
  }
  function errorResponse(res, error, attempted = false) {
    const uncertain = attempted && !error.metaRejected;
    const closedWindow = attempted && error.metaRejected && error.metaCode === 10 && error.metaSubcode === 2534022;
    let message = "Could not load Instagram messages. Check the connection and try again.";
    if (uncertain) {
      message = "Instagram did not confirm delivery. The reply may have been sent. Refresh the conversation and check Instagram before sending again.";
    } else if (error.status) {
      message = error.message;
    } else if (closedWindow) {
      message = "Instagram rejected this reply because its messaging window is closed (10/2534022). Wait for a new message from this person or reply directly in Instagram. Your draft has been kept.";
    } else if (error.metaCode === 190) {
      message = "Instagram access expired or is invalid. Reconnect Instagram in Settings.";
    } else if (error.metaCode) {
      message = `Instagram rejected the request (code ${error.metaCode}). ${permissionHelp}`;
    }
    return res.status(closedWindow ? 409 : error.status || 502).json({
      error: message, ...(uncertain ? { delivery_unknown: true } : {}),
    });
  }
  return {
    async list(req, res) {
      res.set("Cache-Control", "no-store");
      try {
        const after = cursor(req.query);
        const { connection, api } = await context();
        const result = await api(`${connection.pageId}/conversations`, undefined, {
          fields: "id,updated_time,participants", query: { platform: "instagram", limit: 25, after },
        });
        const conversations = (result.data || []).filter((item) => item.participants?.data?.some((person) => person.id === connection.accountId))
          .map((item) => ({ id: item.id, updated_at: item.updated_time,
            participant: item.participants.data.filter((person) => ![connection.accountId, connection.pageId].includes(person.id))
              .map((person) => ({ id: person.id, username: person.username || person.id }))[0] || null,
          }));
        for (const item of conversations) observeInstagramConversation(item.id);
        return res.json({ conversations, next_cursor: nextCursor(result), username: connection.username || null });
      } catch (error) { return errorResponse(res, error); }
    },
    async messages(req, res) {
      res.set("Cache-Control", "no-store");
      try {
        const id = conversationId(req.params.conversationId);
        const { connection, api } = await context();
        const { conversation, messages } = await thread(api, id, connection);
        await recordContact(conversation.participant.id, messages.map(message => messageView(message, connection))).catch(error => logError(req,error,"Tracking Instagram conversation failed"));
        observeInstagramConversation(conversation.id);
        return res.json({ conversation, messages: messages.map((message) => messageView(message, connection))
          .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)) });
      } catch (error) { return errorResponse(res, error); }
    },
    async reply(req, res) {
      res.set("Cache-Control", "no-store");
      let attempted = false;
      try {
        const id = conversationId(req.params.conversationId);
        const text = typeof req.body?.text === "string" ? req.body.text.trim() : "";
        if (!text || Buffer.byteLength(text, "utf8") > 1000) throw fail(400, "Enter a reply between 1 and 1,000 UTF-8 bytes. Emoji and accented characters may use more than one byte.");
        const { connection, api } = await context();
        const { conversation } = await thread(api, id, connection, null);
        // Let Meta enforce the applicable messaging window. A partial history
        // cannot establish that a conversation is ineligible for API replies.
        attempted = true;
        const sent = await api(`${connection.pageId}/messages`, {
          recipient: { id: conversation.participant.id }, message: { text },
        });
        if (typeof sent.message_id !== "string" || !sent.message_id || sent.recipient_id !== conversation.participant.id) throw new Error("unconfirmed_delivery");
        await recordContact(conversation.participant.id,[{id:sent.message_id,text,direction:"sent",created_at:new Date().toISOString()}]).catch(error => logError(req,error,"Tracking sent Instagram reply failed"));
        return res.json({ sent: true, message_id: sent.message_id });
      } catch (error) {
        if (!error.status || error.status >= 500) {
          logError(req, error, "Sending Instagram reply failed");
        }
        return errorResponse(res, error, attempted);
      }
    },
  };
}

export const instagramMessaging = createInstagramMessagingHandlers({recordContact:async (...args)=>{if(process.env.MASTER_USER_ID){const {recordInstagramContact}=await import("../prospects/prospects.js");await recordInstagramContact(...args);}}});

// Read-only conversation adapter. The model never receives the Page token or API capability.
export async function loadInstagramDraftThread(id) {
  const connection = await getInstagramMessagingConnection(await getInstagramConnection());
  const api = createInstagramApi(connection);
  const result = await thread(api, conversationId(id), connection);
  return { accountId: connection.accountId, pageId: connection.pageId, recipientId: result.conversation.participant.id,
    messages: result.messages.map(message => messageView(message, connection)).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)) };
}

function observeInstagramConversation(id) {
  if (!process.env.MASTER_USER_ID) return;
  void import('../reply-drafts/runtime.js').then(({ scheduleDraft }) => scheduleDraft('instagram', id)).catch(() => {});
}
