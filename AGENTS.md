# AGENTS.md

## Project Context

Minimal, zero-dependency Cloudflare Worker (ES Modules) that relays Uploadcare webhooks to a Discord webhook as formatted embeds.

## File Layout

- `src/index.js` — Worker entrypoint exporting default `{ fetch(request, env) }`.
- `wrangler.toml` — Cloudflare Worker config (no secrets).
- `.dev.vars.example` — Template for local Wrangler environment secrets (`.dev.vars`).
- `README.md` — Setup, local dev, secrets, and GitHub auto-deploy instructions.

## Coding Guidelines

- **Runtime:** Cloudflare Workers ES Modules only.
- **Cryptography:** Use the Web Crypto API (`crypto.subtle`) exclusively—never import Node.js `crypto`, `Buffer`, or other Node built-ins.
- **Dependencies:** Keep the repository zero-dependency. Do not add npm packages or `package.json` unless strictly required.
- **Secrets:** Never commit `.env`, `.dev.vars`, webhook URLs, or signing secrets. Never put secrets in `wrangler.toml`, error responses, or logs.
- **Security:**
  - Accept only `POST` requests (`405` with `Allow: POST` otherwise).
  - Verify `X-Uc-Signature` (`v1=<hex>`) against the raw request body bytes before parsing JSON when `env.UPLOADCARE_WEBHOOK_SECRET` is set, using constant-time byte comparison.
  - Validate JSON input and handle upstream failures cleanly (`4xx`/`5xx`) without leaking secrets or raw upstream response bodies.
  - Include `allowed_mentions: { parse: [] }` in Discord webhook payloads.
- **Discord Embed Format & Limits:**
  - Keep titles within 256 characters, field values within 1024 characters, and footer text within 2048 characters.
  - Per-event styles live in `EVENT_STYLES` (`file.uploaded`, `file.stored`, `file.info_updated`, `file.deleted`, `file.infected`, plus `DEFAULT_EVENT_STYLE`).
  - Layout: action-based title, three inline fields (`File Name`, `File Size`, `MIME Type`), one full-width `URL` field with the raw CDN URL, event name in `footer.text`, and event-aware `timestamp` (`datetime_removed` for `file.deleted`, `datetime_stored` for `file.stored`, fallback `datetime_uploaded`).
  - Thumbnails (`embed.thumbnail`): use the direct CDN URL for images and Uploadcare `/videoframe/<0s|1s>/-/resize/600x/-/format/jpeg/thumb.jpg` only when `data.content_info.video` is present; omit thumbnails on `file.deleted` and `file.infected`, and omit `embed.url` on `file.deleted`.
