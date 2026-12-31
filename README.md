# Uploadcare to Discord Webhook Relay

A lightweight, zero-dependency Cloudflare Worker (ES Modules) that receives Uploadcare webhook events and forwards them to a Discord channel as formatted embeds.

## Features

- Accepts `POST` requests only (`405 Method Not Allowed` otherwise).
- Optional HMAC-SHA256 verification of the `X-Uc-Signature` header (`v1=<hex>`) using the Web Crypto API when `UPLOADCARE_WEBHOOK_SECRET` is set.
- Parses Uploadcare webhook payloads (`hook` and `data`) and builds a clean Discord embed with file name, file size, MIME type, event type, and direct CDN URL.
- Automatically displays image uploads in the embed preview (`embed.image`).
- Forwards payloads to `DISCORD_WEBHOOK_URL` via `fetch()` without exposing secrets in error responses.

## Local Development

Cloudflare Workers use `.dev.vars` (not `.env`) for local secrets.

1. Copy `.dev.vars.example` to `.dev.vars`:
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Fill in your values in `.dev.vars`:
   - `DISCORD_WEBHOOK_URL` (required): your Discord channel webhook URL.
   - `UPLOADCARE_WEBHOOK_SECRET` (optional): your Uploadcare webhook signing secret. Leave empty to skip signature verification locally.
3. Start the local dev server with Wrangler (no `package.json` required):
   ```bash
   npx wrangler dev
   ```
4. Send a test request:
   ```bash
   curl -X POST http://localhost:8787 \
     -H "Content-Type: application/json" \
     -d '{
       "hook": { "event": "file.uploaded" },
       "data": {
         "uuid": "f5c4ee6e-f41a-4ff2-a86e-a3e92bcc334d",
         "original_filename": "example.png",
         "original_file_url": "https://ucarecdn.com/f5c4ee6e-f41a-4ff2-a86e-a3e92bcc334d/example.png",
         "size": 102400,
         "mime_type": "image/png",
         "is_image": true
       }
     }'
   ```

## Setting Secrets

Never place secrets in `wrangler.toml` or commit `.dev.vars`.

### Option A: Wrangler CLI

```bash
npx wrangler secret put DISCORD_WEBHOOK_URL
# Optional (recommended in production):
npx wrangler secret put UPLOADCARE_WEBHOOK_SECRET
```

### Option B: Cloudflare Dashboard

1. Open your Worker in **Workers & Pages**.
2. Go to **Settings → Variables and Secrets**.
3. Under **Secrets**, add:
   - `DISCORD_WEBHOOK_URL` (Type: **Secret**)
   - `UPLOADCARE_WEBHOOK_SECRET` (Type: **Secret**, optional)
4. Save and redeploy if prompted.

## Deploying via GitHub (Auto-Deploy)

1. Push this repository to GitHub.
2. In the Cloudflare Dashboard, go to **Workers & Pages → Create → Workers → Connect to Git**.
3. Select this repository and branch (`main`).
4. Configure the build/deploy settings:
   - **Build command:** *(leave empty)*
   - **Deploy command:** `npx wrangler deploy`
5. After the first deploy, add `DISCORD_WEBHOOK_URL` (and optionally `UPLOADCARE_WEBHOOK_SECRET`) under **Settings → Variables and Secrets**.
6. Configure your Uploadcare project webhook to send events (e.g., `file.uploaded`) to your Worker URL. If you use a signing secret, set the same value as `UPLOADCARE_WEBHOOK_SECRET`.

You can also deploy manually from your machine with:

```bash
npx wrangler deploy
```
