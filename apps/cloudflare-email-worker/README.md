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

## Email conversation metadata

Both supported entry points forward Message-ID, In-Reply-To, References, Date,
Reply-To, To/Cc headers, and the original MIME bytes (Base64) to the server.
Redeploy the worker after upgrading the server email schema with
`npm --prefix apps/server run schema:email`. The server accepts inbound JSON up
to 20 MB, including Base64 overhead; larger originals are rejected. An API failure
must be retried from the provider/mailbox rather than assuming it was saved.

Original emails, including attachments, remain private and can be downloaded by
the owning mailbox user as `.eml`. Existing messages cannot regain headers or
attachments that older workers discarded. Worker deployment is separate from
server deployment; changing these files does not update a running Cloudflare worker.
