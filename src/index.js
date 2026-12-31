const encoder = new TextEncoder();
const decoder = new TextDecoder();

const EVENT_STYLES = {
  "file.uploaded": {
    title: "📤│File Uploaded",
    color: 0x3b82f6, // blue
  },
  "file.stored": {
    title: "✅│File Stored",
    color: 0x22c55e, // green
  },
  "file.info_updated": {
    title: "🔄│File Info Updated",
    color: 0x06b6d4, // cyan
  },
  "file.deleted": {
    title: "🗑️│File Deleted",
    color: 0xef4444, // red
  },
  "file.infected": {
    title: "⚠️ Infected File Detected ⚠️",
    color: 0xf97316, // orange
    description: "<a:h_bruhhh:1579175615683235900> Malware was detected in this file. <a:h_bruhhh:1579175615683235900>",
  },
};

const DEFAULT_EVENT_STYLE = {
  title: "📁│File Event",
  color: 0x64748b, // slate
};

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function truncate(value, maxLength) {
  const str = String(value);
  if (str.length <= maxLength) return str;
  return `${str.slice(0, maxLength - 1)}…`;
}

function isHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length === 0 || hex.length % 2 !== 0) {
    return null;
  }
  if (!/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Verifies Uploadcare's `X-Uc-Signature: v1=<hex>` header against the raw
 * request body using HMAC-SHA256 via the Web Crypto API.
 */
async function verifyUploadcareSignature(rawBody, signatureHeader, secret) {
  if (!signatureHeader || !signatureHeader.startsWith("v1=")) {
    return false;
  }

  const providedHex = signatureHeader.slice(3).trim();
  const providedBytes = hexToBytes(providedHex);
  if (!providedBytes || providedBytes.length !== 32) {
    return false;
  }

  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const computedBuffer = await crypto.subtle.sign("HMAC", key, rawBody);
  const computedBytes = new Uint8Array(computedBuffer);

  return timingSafeEqualBytes(computedBytes, providedBytes);
}

function formatBytes(bytes) {
  if (typeof bytes !== "number" || !Number.isFinite(bytes) || bytes < 0) {
    return "Unknown";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = -1;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(2)} ${units[unitIndex]} (${bytes.toLocaleString("en-US")} bytes)`;
}

function resolveCdnUrl(data) {
  if (typeof data.original_file_url === "string" && isHttpUrl(data.original_file_url)) {
    return data.original_file_url;
  }
  if (typeof data.uuid === "string" && data.uuid.trim().length > 0) {
    return `https://ucarecdn.com/${encodeURIComponent(data.uuid.trim())}/`;
  }
  return null;
}

function resolveTimestamp(data, event) {
  const candidates = [];
  if (event === "file.deleted") {
    candidates.push(data.datetime_removed);
  } else if (event === "file.stored") {
    candidates.push(data.datetime_stored);
  }
  candidates.push(data.datetime_uploaded);

  for (const candidate of candidates) {
    if (typeof candidate === "string") {
      const parsed = Date.parse(candidate);
      if (!Number.isNaN(parsed)) {
        return new Date(parsed).toISOString();
      }
    }
  }
  return new Date().toISOString();
}

function resolveThumbnailUrl(data, cdnUrl, mimeType, event) {
  if (!cdnUrl || event === "file.deleted" || event === "file.infected") {
    return null;
  }

  const isImage =
    data.is_image === true || mimeType.toLowerCase().startsWith("image/");
  if (isImage) {
    return cdnUrl;
  }

  const videoInfo = data.content_info?.video;
  if (videoInfo && typeof videoInfo === "object") {
    try {
      const parsed = new URL(cdnUrl);
      const rawUuid =
        typeof data.uuid === "string" && data.uuid.trim().length > 0
          ? data.uuid.trim()
          : parsed.pathname.split("/").filter(Boolean)[0];

      if (rawUuid) {
        const duration = videoInfo.duration;
        const timestamp =
          typeof duration === "number" && Number.isFinite(duration) && duration >= 2000
            ? "1s"
            : "0s";
        return `${parsed.origin}/${encodeURIComponent(rawUuid)}/videoframe/${timestamp}/-/resize/600x/-/format/jpeg/thumb.jpg`;
      }
    } catch {
      return null;
    }
  }

  return null;
}

function buildDiscordPayload(payload) {
  const hook = payload.hook && typeof payload.hook === "object" ? payload.hook : {};
  const data = payload.data && typeof payload.data === "object" ? payload.data : {};

  const event = typeof hook.event === "string" && hook.event ? hook.event : "unknown";
  const style = EVENT_STYLES[event] ?? DEFAULT_EVENT_STYLE;
  const fileName =
    (typeof data.original_filename === "string" && data.original_filename) ||
    (typeof data.uuid === "string" && data.uuid) ||
    "Unnamed file";
  const fileSize = formatBytes(data.size);
  const mimeType =
    (typeof data.mime_type === "string" && data.mime_type) ||
    (typeof data.content_info?.mime?.mime === "string" && data.content_info.mime.mime) ||
    "Unknown";
  const cdnUrl = resolveCdnUrl(data);
  const thumbnailUrl = resolveThumbnailUrl(data, cdnUrl, mimeType, event);

  const fields = [
    { name: "File Name", value: truncate(fileName, 1024), inline: true },
    { name: "File Size", value: truncate(fileSize, 1024), inline: true },
    { name: "MIME Type", value: truncate(mimeType, 1024), inline: true },
  ];

  if (cdnUrl) {
    fields.push({
      name: "URL",
      value: truncate(cdnUrl, 1024),
      inline: false,
    });
  }

  const embed = {
    title: truncate(style.title, 256),
    color: style.color,
    fields,
    footer: { text: "Event: " + truncate(event, 2048) },
    timestamp: resolveTimestamp(data, event),
  };

  if (style.description) {
    embed.description = style.description;
  }

  if (cdnUrl && event !== "file.deleted") {
    embed.url = cdnUrl;
  }

  if (thumbnailUrl) {
    embed.thumbnail = { url: thumbnailUrl };
  }

  return {
    embeds: [embed],
    allowed_mentions: { parse: [] },
  };
}

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return jsonResponse(
        { error: "Method Not Allowed" },
        405,
        { Allow: "POST" },
      );
    }

    if (!env.DISCORD_WEBHOOK_URL || !isHttpUrl(env.DISCORD_WEBHOOK_URL)) {
      console.error("DISCORD_WEBHOOK_URL is missing or invalid.");
      return jsonResponse({ error: "Server misconfiguration" }, 500);
    }

    let rawBody;
    try {
      rawBody = await request.arrayBuffer();
    } catch {
      return jsonResponse({ error: "Failed to read request body" }, 400);
    }

    if (env.UPLOADCARE_WEBHOOK_SECRET) {
      const signatureHeader = request.headers.get("X-Uc-Signature");
      let isValid = false;
      try {
        isValid = await verifyUploadcareSignature(
          rawBody,
          signatureHeader,
          env.UPLOADCARE_WEBHOOK_SECRET,
        );
      } catch {
        console.error("Signature verification failed unexpectedly.");
        return jsonResponse({ error: "Signature verification error" }, 500);
      }

      if (!isValid) {
        return jsonResponse({ error: "Invalid signature" }, 401);
      }
    }

    let payload;
    try {
      const text = decoder.decode(rawBody);
      payload = JSON.parse(text);
    } catch {
      return jsonResponse({ error: "Invalid JSON payload" }, 400);
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return jsonResponse({ error: "Webhook payload must be a JSON object" }, 400);
    }

    if (payload.data !== undefined && (typeof payload.data !== "object" || payload.data === null || Array.isArray(payload.data))) {
      return jsonResponse({ error: "Invalid payload data object" }, 400);
    }

    const discordPayload = buildDiscordPayload(payload);

    let discordResponse;
    try {
      discordResponse = await fetch(env.DISCORD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(discordPayload),
      });
    } catch {
      console.error("Network error while forwarding webhook to Discord.");
      return jsonResponse({ error: "Failed to reach Discord webhook" }, 502);
    }

    if (!discordResponse.ok) {
      console.error(`Discord webhook returned HTTP ${discordResponse.status}.`);
      const status = discordResponse.status === 429 ? 429 : 502;
      return jsonResponse({ error: "Discord webhook rejected the payload" }, status);
    }

    return jsonResponse({ ok: true }, 200);
  },
};
