import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { REST, Routes } from 'discord.js';

const execFileAsync = promisify(execFile);

export interface ResolvedEmotelyMedia {
  inputUrl: string;
  id: string;
  mediaUrl: string;
  name: string;
  animated: boolean;
  bytes?: number;
  contentType?: string;
}

const EMOTELY_PAGE_RE =
  /^https?:\/\/(?:www\.)?emotely\.bot\/media\/([a-f0-9]{16,128})(?:\/|\?.*|#.*)?$/i;
const EMOTELY_CDN_RE =
  /^https?:\/\/media\.emotely\.bot\/emote\/([a-f0-9]{16,128})\.(webp|gif|png)(?:\?.*|#.*)?$/i;

const DISCORD_EMOJI_LIMIT_BYTES = 256 * 1024;
const metadataCache = new Map<string, ResolvedEmotelyMedia>();

export function isAnimatedWebp(buf: Buffer): boolean {
  if (buf.length < 16) return false;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return false;
  }
  const vp8xIdx = buf.indexOf('VP8X', 12);
  if (vp8xIdx >= 0 && vp8xIdx + 8 < buf.length && (buf[vp8xIdx + 8] & 0x02) !== 0) {
    return true;
  }
  return buf.includes(Buffer.from('ANIM')) && buf.includes(Buffer.from('ANMF'));
}

export function isGifBuffer(buf: Buffer): boolean {
  if (buf.length < 6) return false;
  const sig = buf.toString('ascii', 0, 6);
  return sig === 'GIF87a' || sig === 'GIF89a';
}

export async function optimizeEmoteForDiscord(
  rawBuf: Buffer,
  contentType: string,
  hintedAnimated: boolean
): Promise<{ buffer: Buffer; contentType: string; animated: boolean }> {
  const webpAnimated = isAnimatedWebp(rawBuf);
  const isGif = contentType === 'image/gif' || isGifBuffer(rawBuf);
  const isAnimated = webpAnimated || isGif || hintedAnimated;
  const needsGifConvert = webpAnimated || (hintedAnimated && contentType === 'image/webp');
  const needsResize = rawBuf.length > DISCORD_EMOJI_LIMIT_BYTES;

  if (!needsGifConvert && !needsResize) {
    return { buffer: rawBuf, contentType, animated: isAnimated };
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'deobf-emote-'));
  const ext =
    contentType === 'image/gif'
      ? 'gif'
      : contentType === 'image/png'
        ? 'png'
        : contentType === 'image/jpeg'
          ? 'jpg'
          : 'webp';
  const inputPath = path.join(tmpDir, `input.${ext}`);

  try {
    await fs.writeFile(inputPath, rawBuf);

    if (isAnimated || needsGifConvert) {
      const outputPath = path.join(tmpDir, 'output.gif');
      const passes: string[][] = [
        ['-coalesce', '-background', 'none', '-loop', '0', '-fuzz', '5%', '-layers', 'Optimize'],
        ['-coalesce', '-background', 'none', '-loop', '0', '-resize', '96x96>', '-fuzz', '6%', '-layers', 'Optimize'],
        ['-coalesce', '-background', 'none', '-loop', '0', '-resize', '80x80>', '-fuzz', '8%', '-colors', '128', '-layers', 'Optimize'],
        ['-coalesce', '-background', 'none', '-loop', '0', '-resize', '64x64>', '-fuzz', '10%', '-colors', '96', '-layers', 'Optimize'],
        ['-coalesce', '-background', 'none', '-loop', '0', '-resize', '48x48>', '-fuzz', '12%', '-colors', '64', '-layers', 'Optimize'],
      ];

      for (const flags of passes) {
        await execFileAsync('convert', [inputPath, ...flags, outputPath], {
          timeout: 15_000,
          maxBuffer: 8 * 1024 * 1024,
        });
        const outBuf = await fs.readFile(outputPath);
        if (isGifBuffer(outBuf) && outBuf.length <= DISCORD_EMOJI_LIMIT_BYTES) {
          return { buffer: outBuf, contentType: 'image/gif', animated: true };
        }
      }
      const lastBuf = await fs.readFile(outputPath).catch(() => rawBuf);
      return {
        buffer: lastBuf,
        contentType: isGifBuffer(lastBuf) ? 'image/gif' : contentType,
        animated: true,
      };
    }

    const outputPath = path.join(tmpDir, 'output.png');
    for (const size of ['128x128>', '96x96>', '64x64>', '48x48>']) {
      await execFileAsync(
        'convert',
        [inputPath, '-background', 'none', '-resize', size, '-strip', outputPath],
        { timeout: 15_000, maxBuffer: 8 * 1024 * 1024 }
      );
      const outBuf = await fs.readFile(outputPath);
      if (outBuf.length <= DISCORD_EMOJI_LIMIT_BYTES) {
        return { buffer: outBuf, contentType: 'image/png', animated: false };
      }
    }
    return { buffer: rawBuf, contentType, animated: false };
  } catch {
    return { buffer: rawBuf, contentType, animated: isAnimated };
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

export function extractEmotelyId(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const pageMatch = EMOTELY_PAGE_RE.exec(trimmed);
  if (pageMatch) return pageMatch[1].toLowerCase();
  const cdnMatch = EMOTELY_CDN_RE.exec(trimmed);
  if (cdnMatch) return cdnMatch[1].toLowerCase();
  return null;
}

export function getEmotelyDirectUrl(raw?: string | null): string | null {
  const id = extractEmotelyId(raw);
  if (!id) return null;
  return `https://media.emotely.bot/emote/${id}.webp`;
}

export function sanitizeDiscordEmojiName(raw: string, fallback = 'emote'): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = cleaned.length >= 2 ? cleaned : fallback;
  return base.slice(0, 32);
}

export async function resolveEmotelyMedia(rawUrl: string): Promise<ResolvedEmotelyMedia> {
  const id = extractEmotelyId(rawUrl);
  if (!id) {
    throw new Error('Expected an https://emotely.bot/media/<id> or media.emotely.bot URL.');
  }

  const cached = metadataCache.get(id);
  if (cached) return cached;

  const pageUrl = `https://emotely.bot/media/${id}`;
  const fallbackMediaUrl = `https://media.emotely.bot/emote/${id}.webp`;
  let name = `em_${id.slice(0, 8)}`;
  let animated = false;
  let mediaUrl = fallbackMediaUrl;

  try {
    const res = await fetch(pageUrl, {
      headers: {
        'User-Agent': 'TheDevirtualizer/1.0',
        Accept: 'text/html',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (res.ok) {
      const html = await res.text();
      const titleMatch =
        /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
        /<title>([^<]+)<\/title>/i.exec(html);
      if (titleMatch?.[1]) {
        const rawTitle = titleMatch[1].trim();
        if (/\banimated\b/i.test(rawTitle)) animated = true;
        const namePart = rawTitle
          .replace(/\s*(?:animated\s+)?discord\s+emote.*$/i, '')
          .replace(/\s*-\s*emotely.*$/i, '')
          .trim();
        if (namePart) {
          name = sanitizeDiscordEmojiName(namePart, name);
        }
      }

      const ogImgMatch =
        /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i.exec(html);
      if (ogImgMatch?.[1] && extractEmotelyId(ogImgMatch[1]) === id) {
        mediaUrl = ogImgMatch[1];
      }
    }
  } catch {
    // Fall back to deterministic CDN URL
  }

  const result: ResolvedEmotelyMedia = {
    inputUrl: pageUrl,
    id,
    mediaUrl,
    name,
    animated,
  };
  metadataCache.set(id, result);
  return result;
}

export interface DiscordEmojiSyncResult {
  key: string;
  inputUrl: string;
  ok: boolean;
  emojiString?: string;
  name?: string;
  animated?: boolean;
  bytes?: number;
  error?: string;
}

export async function uploadEmotelyToApplicationEmoji(
  token: string,
  applicationId: string,
  key: string,
  rawUrl: string
): Promise<DiscordEmojiSyncResult> {
  try {
    const info = await resolveEmotelyMedia(rawUrl);
    const imgRes = await fetch(info.mediaUrl, {
      headers: { 'User-Agent': 'TheDevirtualizer/1.0' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!imgRes.ok) {
      return {
        key,
        inputUrl: rawUrl,
        ok: false,
        name: info.name,
        error: `Failed to download Emotely media (HTTP ${imgRes.status}).`,
      };
    }

    const rawContentType = (imgRes.headers.get('content-type') || 'image/webp').split(';')[0].trim();
    if (!/^image\/(webp|gif|png|jpeg)$/i.test(rawContentType)) {
      return {
        key,
        inputUrl: rawUrl,
        ok: false,
        name: info.name,
        error: `Unsupported image content-type: ${rawContentType}`,
      };
    }

    const rawBuf = Buffer.from(await imgRes.arrayBuffer());
    const optimized = await optimizeEmoteForDiscord(rawBuf, rawContentType, info.animated);
    const bytes = optimized.buffer.byteLength;
    if (bytes > DISCORD_EMOJI_LIMIT_BYTES) {
      return {
        key,
        inputUrl: rawUrl,
        ok: false,
        name: info.name,
        animated: optimized.animated,
        bytes,
        error: `Emote "${info.name}" is ${(bytes / 1024).toFixed(0)} KB even after compression — over Discord's 256 KB emoji upload limit. It still renders live in the web UI; paste a <:name:id> for Discord.`,
      };
    }

    const rest = new REST({ version: '10' }).setToken(token);
    const safeName = sanitizeDiscordEmojiName(info.name, `em_${info.id.slice(0, 6)}`);

    // Reuse an existing application emoji with the same name unless we need to upgrade a static one to animated
    try {
      const existing = (await rest.get(Routes.applicationEmojis(applicationId))) as {
        items?: Array<{ id: string; name: string; animated?: boolean }>;
      };
      const found = existing?.items?.find(
        (e) => e.name.toLowerCase() === safeName.toLowerCase()
      );
      if (found) {
        if (optimized.animated && !found.animated) {
          await rest.delete(Routes.applicationEmoji(applicationId, found.id)).catch(() => {});
        } else {
          return {
            key,
            inputUrl: rawUrl,
            ok: true,
            name: found.name,
            animated: Boolean(found.animated),
            bytes,
            emojiString: found.animated
              ? `<a:${found.name}:${found.id}>`
              : `<:${found.name}:${found.id}>`,
          };
        }
      }
    } catch {
      // Proceed to create attempt
    }

    const dataUri = `data:${optimized.contentType};base64,${optimized.buffer.toString('base64')}`;
    const created = (await rest.post(Routes.applicationEmojis(applicationId), {
      body: {
        name: safeName,
        image: dataUri,
      },
    })) as { id: string; name: string; animated?: boolean };

    return {
      key,
      inputUrl: rawUrl,
      ok: true,
      name: created.name,
      animated: Boolean(created.animated),
      bytes,
      emojiString: created.animated
        ? `<a:${created.name}:${created.id}>`
        : `<:${created.name}:${created.id}>`,
    };
  } catch (err: any) {
    return {
      key,
      inputUrl: rawUrl,
      ok: false,
      error: err?.message || 'Failed to sync Emotely emote to Discord.',
    };
  }
}
