import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
for (const filename of ['src/index.ts','worker.js']) {
  test(`Cloudflare ${filename} forwards reply metadata and lossless MIME originals`, async () => {
    const source=await readFile(new URL(`../../cloudflare-email-worker/${filename}`,import.meta.url),'utf8');
    let payload;
    const fakeFetch=async (_url,options)=> { payload=JSON.parse(options.body); return new Response('{}'); };
    const headers=new Headers({ from:'Client <client@example.test>',to:'Office <office@example.test>',subject:'Re: Event',
      'message-id':'<latest@example.test>','in-reply-to':'<previous@example.test>',references:'<root@example.test> <previous@example.test>',
      date:'Thu, 24 Dec 2026 12:00:00 GMT','reply-to':'coordinator@example.test',cc:'venue@example.test','content-type':'text/plain' });
    const bytes=Buffer.concat([Buffer.from('From: client@example.test\r\nContent-Type: text/plain\r\n\r\nFirst paragraph\r\n\r\nSecond paragraph\r\n'),Buffer.from([0xff,0xfe])]);
    const raw=new ReadableStream({start(controller){controller.enqueue(new Uint8Array(bytes));controller.close();}});
    const message={headers,from:'client@example.test',to:'office@example.test',raw,setReject(){assert.fail('unexpected rejection');}};
    let handler;
    const context={fetch:fakeFetch,Response,Headers,TextDecoder,Uint8Array,btoa,atob,console:{log(){},error:assert.fail},
      INBOUND_EMAIL_ENDPOINT:'https://example.test/api/email/inbound',INBOUND_EMAIL_SECRET:'test-secret',
      addEventListener(event,callback){if(event==='email')handler=callback;}};
    if(filename==='worker.js'){
      vm.runInNewContext(source,context); let task; handler({message,waitUntil(value){task=value;}}); await task;
    }else{
      const code=source.replace('export default','globalThis.worker =');
      vm.runInNewContext(code,context); await context.worker.email(message,{INBOUND_EMAIL_ENDPOINT:context.INBOUND_EMAIL_ENDPOINT,INBOUND_EMAIL_SECRET:context.INBOUND_EMAIL_SECRET},{});
    }
    assert.equal(payload.in_reply_to,'<previous@example.test>'); assert.equal(payload.references,'<root@example.test> <previous@example.test>');
    assert.equal(payload.reply_to,'coordinator@example.test'); assert.equal(payload.cc_header,'venue@example.test');
    assert.match(payload.body,/First paragraph/); assert.match(payload.body,/Second paragraph/);
    assert.deepEqual(Buffer.from(payload.raw_email_base64,'base64'),bytes);
  });
}
