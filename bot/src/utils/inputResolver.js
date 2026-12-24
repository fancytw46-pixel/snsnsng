import { fetchScriptFromUrl } from '../core/fetcher.js';

const ALLOWED_EXTENSIONS = ['.lua', '.luau', '.txt'];
const URL_REGEX = /^https?:\/\/[^\s<>]+$/i;

export function getMaxInputBytes() {
  const raw = Number(process.env.MAX_INPUT_BYTES);
  return Number.isFinite(raw) && raw > 0 ? raw : 4 * 1024 * 1024;
}

function extractCodeBlock(text) {
  const match = String(text || '').match(/```(?:lua|luau|txt)?\s*\n?([\s\S]*?)```/i);
  return match ? match[1].trim() : null;
}

function findAllowedAttachment(message) {
  if (!message?.attachments?.size) return null;
  for (const attachment of message.attachments.values()) {
    const name = String(attachment.name || '').toLowerCase();
    if (ALLOWED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      return attachment;
    }
  }
  return null;
}

async function downloadAttachment(attachment) {
  const maxBytes = getMaxInputBytes();
  if (typeof attachment.size === 'number' && attachment.size > maxBytes) {
    throw new Error(`Attachment exceeds maximum size of ${maxBytes} bytes.`);
  }
  const res = await fetch(attachment.url, {
    signal: AbortSignal.timeout(Number(process.env.FETCH_TIMEOUT_MS) || 15000),
  });
  if (!res.ok) {
    throw new Error(`Failed to download attachment (HTTP ${res.status}).`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw new Error(`Attachment exceeds maximum size of ${maxBytes} bytes.`);
  }
  return {
    source: buf.toString('utf8'),
    filename: attachment.name || 'sample.lua',
    bytes: buf.byteLength,
    origin: 'attachment',
  };
}

/**
 * Resolves a Lua/Luau sample from:
 *   1. Attached .lua/.luau/.txt file on the command message
 *   2. Replied-to message attachment, code block, or plain text
 *   3. URL argument
 *   4. Code block or raw pasted Lua code after the command
 */
export async function resolveSampleInput(message, argsText = '') {
  const directAttachment = findAllowedAttachment(message);
  if (directAttachment) {
    return downloadAttachment(directAttachment);
  }

  const trimmed = String(argsText || '').trim();
  if (trimmed) {
    const block = extractCodeBlock(trimmed);
    if (block) {
      const buf = Buffer.from(block, 'utf8');
      return { source: block, filename: 'pasted.lua', bytes: buf.byteLength, origin: 'paste' };
    }

    const firstToken = trimmed.split(/\s+/)[0];
    if (URL_REGEX.test(firstToken)) {
      const fetched = await fetchScriptFromUrl(firstToken);
      return {
        source: fetched.content,
        filename: fetched.filename,
        bytes: fetched.bytes,
        origin: 'url',
        url: firstToken,
        provider: fetched.provider,
      };
    }

    const loadstringMatch = trimmed.match(/loadstring\s*\(\s*game\s*:\s*HttpGet(?:Async)?\s*\(\s*["'](https?:\/\/[^"']+)["']/i);
    if (loadstringMatch) {
      const fetched = await fetchScriptFromUrl(loadstringMatch[1]);
      return {
        source: fetched.content,
        filename: fetched.filename,
        bytes: fetched.bytes,
        origin: 'url',
        url: loadstringMatch[1],
        provider: fetched.provider,
      };
    }

    if (trimmed.length >= 4 && (trimmed.includes('local ') || trimmed.includes('function') || trimmed.includes('return') || trimmed.includes('--') || trimmed.includes('='))) {
      const buf = Buffer.from(trimmed, 'utf8');
      return { source: trimmed, filename: 'pasted.lua', bytes: buf.byteLength, origin: 'paste' };
    }
  }

  if (message.reference?.messageId) {
    const replied = await message.fetchReference().catch(() => null);
    if (replied) {
      const refAttachment = findAllowedAttachment(replied);
      if (refAttachment) {
        return downloadAttachment(refAttachment);
      }
      const refBlock = extractCodeBlock(replied.content);
      if (refBlock) {
        const buf = Buffer.from(refBlock, 'utf8');
        return { source: refBlock, filename: 'reply.lua', bytes: buf.byteLength, origin: 'reply' };
      }
      const refText = String(replied.content || '').trim();
      if (URL_REGEX.test(refText.split(/\s+/)[0] || '')) {
        const fetched = await fetchScriptFromUrl(refText.split(/\s+/)[0]);
        return {
          source: fetched.content,
          filename: fetched.filename,
          bytes: fetched.bytes,
          origin: 'url',
          url: refText.split(/\s+/)[0],
          provider: fetched.provider,
        };
      }
      if (refText.length >= 4) {
        const buf = Buffer.from(refText, 'utf8');
        return { source: refText, filename: 'reply.lua', bytes: buf.byteLength, origin: 'reply' };
      }
    }
  }

  return null;
}
