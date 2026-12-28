import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEmailMime, normalizeStoredEmail } from './emailMime.js';
import { messageContent, buildEmailConversations } from './emailConversations.js';
import { mixedTable, brokenOutlookMultipart, outlookPlain, outlookHtml, gmailHtml, gmailPlain, outlookDesktop, thunderbird, yahoo } from './fixtures/emailFormats.js';

test('mixed text/HTML preserves a readable table rather than literal tags', async () => {
  const parsed = await decodeEmailMime(mixedTable);
  const content = messageContent(parsed.body);
  assert.match(content.display_body,/<table/); assert.match(content.new_text,/Part Number\tDescription/);
  assert.doesNotMatch(content.new_text,/<td|<table/); assert.equal(content.quoted_messages.length,0);
});
test('the reported legacy multipart shape decodes one alternative and separates both Outlook replies', async () => {
  const raw = brokenOutlookMultipart();
  const {body} = await decodeEmailMime(raw);
  assert.match(body,/Printer working!!!/); assert.doesNotMatch(body,/Content-Transfer-Encoding:|^--_000_/m);
  const content = messageContent(body);
  assert.match(content.new_text,/Printer working!!!/); assert.match(content.new_text,/Client Signature/);
  assert.doesNotMatch(content.new_text,/No worries|Hi Client|I attached/);
  assert.equal(content.quoted_messages.length,2);
  assert.deepEqual(content.quoted_messages.map(q=>q.from_email),['office@example.test','client@example.test']);
  assert.match(content.quoted_messages[0].text,/I attached the event services contract/);
  assert.match(content.quoted_messages[1].text,/My printer is not working/);
  assert.doesNotMatch(content.quoted_messages[1].text,/I attached/);
  assert.ok(raw.includes('Content-Transfer-Encoding: base64'),'stored original is unchanged');
});
test('plain Outlook header blocks separate replies and retain signatures', () => {
  const content=messageContent(outlookPlain);
  assert.equal(content.quoted_messages.length,2); assert.match(content.new_text,/Thank you!!!/);
  assert.doesNotMatch(content.new_text,/From:|No worries|I attached/);
  assert.match(content.quoted_messages[1].text,/Client Signature/);
});
for(const [name,body,count] of [['Gmail HTML',gmailHtml,2],['Gmail folded plain text',gmailPlain,2],['Outlook desktop',outlookDesktop,1],['Thunderbird',thunderbird,1],['Yahoo',yahoo,1]]) {
  test(`${name} separates embedded messages with identities and readable content`,()=> {
    const content=messageContent(body);
    assert.equal(content.quoted_messages.length,count);
    assert.ok(content.quoted_messages.every(q=>q.from_email));
    assert.doesNotMatch(content.new_text,/Could you confirm|Please send the new stage plan|Please confirm the date/);
    if(name.includes('folded')) assert.match(content.new_text,/My inline answer: add two microphones/);
    if(name==='Thunderbird') assert.match(content.new_text,/Regards, Client/);
  });
}
test('full nested MIME ignores attachment encodings and reads charsets/alternatives',async()=> {
  const raw='MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="outer"\r\n\r\n--outer\r\nContent-Type: multipart/alternative; boundary="inner"\r\n\r\n--inner\r\nContent-Type: text/plain; charset=iso-8859-1\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nCaf=E9 event\r\n--inner\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+Buffer.from('<p>Café event</p>').toString('base64')+'\r\n--inner--\r\n--outer\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="plan.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nJVBERi0xLjQK\r\n--outer--';
  assert.equal(messageContent((await decodeEmailMime(raw)).body).new_text,'Café event');
});
test('read normalization works for existing records without rewriting their stored body',async()=> {
  const row={id:'old',body:brokenOutlookMultipart(),subject:'Contract'};
  const normalized=await normalizeStoredEmail(row);
  assert.match(normalized.body,/Printer working/); assert.notEqual(normalized.body,row.body); assert.match(row.body,/Content-Transfer-Encoding/);
});
test('quoted history is not promoted to received messages or allowed to change reply status',()=> {
  const rows=[{id:'actual',from_user_id:'client',to_user_id:'owner',from_email:'client@example.test',to_email:'office@example.test',created_at:'2026-12-27T12:00:00Z',email_message_id:'<actual@example.test>',body:outlookHtml}];
  const thread=buildEmailConversations(rows,'owner')[0];
  assert.equal(thread.messages.length,1); assert.equal(thread.latest_incoming_id,'actual'); assert.equal(thread.needs_reply,true);
  assert.equal(thread.messages[0].quoted_messages.length,2);
});

test('AI context labels recovered replies but targets the actual latest received message',async()=>{
  const { emailSnapshot }=await import('../reply-drafts/adapters.js');
  const { replyContext }=await import('../reply-drafts/generator.js');
  const prior=process.env.MASTER_USER_ID; process.env.MASTER_USER_ID='owner';
  const id='11111111-1111-4111-8111-111111111111';
  try {
    const row={id,body:brokenOutlookMultipart(),subject:'Contract',from_user_id:'client',to_user_id:'owner',
      from_email:'client@example.test',to_email:'office@example.test',created_at:'2026-12-27T12:00:00Z',email_message_id:'<latest@example.test>'};
    const snapshot=await emailSnapshot(id,{query:async()=>({rows:[row]})});
    assert.equal(snapshot.incomingId,id); assert.equal(snapshot.messages.length,3);
    assert.deepEqual(snapshot.messages.map(message=>message.direction),['quoted','quoted','received']);
    assert.match(snapshot.messages.at(-1).text,/Printer working!!!/);
    assert.doesNotMatch(snapshot.messages.at(-1).text,/No worries|I attached/);
    const context=replyContext(snapshot,'');
    assert.equal(context.latest_incoming_message_id,id); assert.equal(context.conversation[0].source,'embedded_quote');
    assert.equal(context.conversation.at(-1).source,'synced_email');
  }finally{if(prior===undefined) delete process.env.MASTER_USER_ID;else process.env.MASTER_USER_ID=prior;}
});
test('Outlook desktop wrappers and Apple Mail attribution retain separate messages',()=>{
  const desktop=messageContent('<p>New answer</p><div><div id="divRplyFwdMsg"><b>From:</b> Staff &lt;office@example.test&gt;<br><b>Sent:</b> December 23, 2026 10:00 AM<br><b>To:</b> Client &lt;client@example.test&gt;<br><b>Subject:</b> Plan<br></div></div><p>Previous question</p>');
  assert.equal(desktop.quoted_messages.length,1); assert.equal(desktop.new_text,'New answer'); assert.equal(desktop.quoted_messages[0].text,'Previous question');
  const apple=messageContent('<p>New answer</p><div>On Dec 23, 2026 at 10:00 AM Staff &lt;office@example.test&gt; wrote:</div><blockquote type="cite"><p>Previous question</p></blockquote>');
  assert.equal(apple.quoted_messages[0].from_email,'office@example.test'); assert.equal(apple.new_text,'New answer');
});

test('plain separators and embedded From headers are not mistaken for transport MIME',async()=>{
  const ordinary='Hello,\n-- Regards\nPlease bring the stage lights.\n-- Regards';
  assert.equal((await decodeEmailMime(ordinary)).body,ordinary);
  const quote='From: Staff <office@example.test>\nDate: December 23, 2026 10:00 AM\nTo: Client <client@example.test>\nSubject: Plan\n\nEarlier message';
  const parsed=await decodeEmailMime(quote);
  assert.equal(parsed.body,quote); assert.equal(parsed.toHeader,undefined);
});
