# Cloudflare Inbound Email Worker

This Worker receives Cloudflare Email Routing messages and forwards them to the existing server endpoint:

`POST /api/email/inbound`

## Configure

Copy the example config:

```sh
cp wrangler.toml.example wrangler.toml
```

Set `INBOUND_EMAIL_ENDPOINT` to the public URL for this app's inbound email endpoint.

Set `FORWARD_EMAIL_TO` if you also want Cloudflare to forward each processed email to a mailbox.

Set the secret to match `INBOUND_EMAIL_SECRET` on the server:

```sh
wrangler secret put INBOUND_EMAIL_SECRET
```

## Deploy

If you are using Wrangler, deploy the TypeScript module in `src/index.ts`:

```sh
wrangler deploy
```

If you are using the Cloudflare dashboard editor directly, paste `worker.js` instead of `src/index.ts`.
The `worker.js` file uses Cloudflare's older Service Worker syntax so it works in dashboard editors that reject `export default`.
The `src/index.ts` file contains TypeScript-only declarations that the dashboard editor will not compile.

In Cloudflare Email Routing, create a route that sends the desired recipient address to this Worker.
