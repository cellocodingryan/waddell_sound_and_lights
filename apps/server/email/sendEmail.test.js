import test from "node:test";
import assert from "node:assert/strict";

const previousToken = process.env.MAILTRAP_TOKEN;
process.env.MAILTRAP_TOKEN ||= "test-only-placeholder";
const { sendEmail } = await import("./sendEmail.js");
const { mailTransport } = await import("./mailtrapClient.js");
if (previousToken === undefined) delete process.env.MAILTRAP_TOKEN;

const message = { subject: "Show contract", text: "Please review the attached contract." };
const addresses = (recipients) => recipients?.map((recipient) => recipient.address);

test("sending a document to the master user omits the duplicate Bcc", async (t) => {
  const result = { messageId: "sent" };
  const send = t.mock.method(mailTransport, "sendMail", async (email) => {
    assert.deepEqual(addresses(email.to), ["admin@example.test"]);
    assert.equal(email.bcc, undefined);
    return result;
  });
  assert.equal(await sendEmail({ ...message, to: " admin@example.test ", bcc: "ADMIN@example.test" }), result);
  assert.equal(send.mock.callCount(), 1);
});

test("duplicate addresses in strings and objects keep one delivery and distinct Bcc recipients", async (t) => {
  const attachment = { filename: "contract.pdf", content: Buffer.from("pdf") };
  const from = { name: "Invoices", address: "invoices@example.test" };
  t.mock.method(mailTransport, "sendMail", async (email) => {
    assert.deepEqual(addresses(email.to), ["client@example.test", "other@example.test"]);
    assert.equal(email.to[0].name, "Client, Jane");
    assert.deepEqual(addresses(email.bcc), ["master@example.test"]);
    assert.equal(email.bcc[0].name, "Master User");
    assert.equal(email.from, from);
    assert.deepEqual(email.attachments, [attachment]);
    assert.equal(email.category, "show_document");
    assert.equal(email.messageId, "<test@example.test>");
  });
  await sendEmail({
    ...message,
    to: ['"Client, Jane" <client@example.test>, other@example.test', { address: "CLIENT@example.test" }],
    bcc: ["client@example.test", { name: "Master User", address: " master@example.test " }, "MASTER@example.test"],
    from,
    attachments: [attachment],
    category: "show_document",
    messageId: "<test@example.test>",
  });
});

test("a sender may also be a recipient and unrelated Bcc addresses are retained", async (t) => {
  t.mock.method(mailTransport, "sendMail", async (email) => {
    assert.deepEqual(addresses(email.to), ["sender@example.test"]);
    assert.deepEqual(addresses(email.bcc), ["master@example.test"]);
  });
  await sendEmail({ ...message, from: { address: "sender@example.test" }, to: "sender@example.test", bcc: "master@example.test" });
});

test("empty To lists are rejected before contacting the email transport", async (t) => {
  const send = t.mock.method(mailTransport, "sendMail", async () => {});
  for (const to of [undefined, "", "  ", [], [""]]) {
    await assert.rejects(sendEmail({ ...message, to }), /recipient email address is required/);
  }
  assert.equal(send.mock.callCount(), 0);
});
