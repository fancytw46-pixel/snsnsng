import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const EMOJIS_DIR = path.resolve(__dirname, '..', '..', 'assets', 'emojis');

/**
 * Custom animated Discord emojis bundled in assets/emojis/:
 *   - assets/emojis/sv_loading.webp
 *   - assets/emojis/sv_done.webp
 *
 * Automatically resolves and syncs the bot's own Discord Application Emojis
 * (or guild emojis) on ClientReady so the user never has to copy IDs manually.
 */
export const EMOJIS = {
  loading: process.env.EMOJI_LOADING?.trim() || '<a:sv_loading:1585687441833197661>',
  done: process.env.EMOJI_DONE?.trim() || '<a:sv_done:1585687444068630639>',
  error: process.env.EMOJI_ERROR?.trim() || '❌',
  pending: process.env.EMOJI_STEP_PENDING?.trim() || '▫',
  complete: '✓',
};

const TARGET_EMOJIS = [
  { key: 'loading', envKey: 'EMOJI_LOADING', name: 'sv_loading', file: 'sv_loading.webp' },
  { key: 'done', envKey: 'EMOJI_DONE', name: 'sv_done', file: 'sv_done.webp' },
];

function formatEmoji(emoji) {
  const prefix = emoji.animated ? 'a' : '';
  return `<${prefix}:${emoji.name}:${emoji.id}>`;
}

function loadEmojiDataUri(fullPath) {
  const raw = fs.readFileSync(fullPath);
  const isAnimatedWebp = raw.includes('ANIM') && raw.includes('ANMF');

  // Discord reliably preserves animation on GIF uploads via REST API.
  if (isAnimatedWebp) {
    const tmpGif = path.join(os.tmpdir(), `sv_emoji_${Date.now()}_${Math.random().toString(36).slice(2)}.gif`);
    try {
      execFileSync('convert', [fullPath, '-coalesce', '-background', 'none', '-loop', '0', '-layers', 'Optimize', tmpGif], {
        stdio: 'ignore',
        timeout: 15_000,
      });
      const gifBuf = fs.readFileSync(tmpGif);
      if (gifBuf.length > 0 && gifBuf.length <= 256 * 1024) {
        return `data:image/gif;base64,${gifBuf.toString('base64')}`;
      }
    } catch {
      // Fallback to raw WebP if ImageMagick is unavailable
    } finally {
      try {
        fs.unlinkSync(tmpGif);
      } catch {
        // ignore
      }
    }
  }

  return `data:image/webp;base64,${raw.toString('base64')}`;
}

export async function syncBotEmojis(client, botName = 'ShitVirtualize') {
  try {
    let appEmojis = null;
    if (client.application?.emojis?.fetch) {
      appEmojis = await client.application.emojis.fetch().catch(() => null);
    }

    for (const target of TARGET_EMOJIS) {
      const explicitEnv = process.env[target.envKey]?.trim();
      if (explicitEnv) {
        EMOJIS[target.key] = explicitEnv;
        continue;
      }

      // 1. Check bot's own Application Emojis (exact name first, then loose match for typos)
      if (appEmojis) {
        const exact = appEmojis.find((e) => e.name?.toLowerCase() === target.name);
        const loose =
          exact ||
          appEmojis.find((e) => {
            const n = (e.name || '').toLowerCase();
            return target.key === 'done'
              ? n.includes('sv_done') || n === 'done'
              : n.includes('sv_load') || n.includes('loading');
          });
        if (loose && loose.animated) {
          EMOJIS[target.key] = formatEmoji(loose);
          continue;
        }
        // Keep static match as temporary fallback while attempting animated upload
        if (loose) {
          EMOJIS[target.key] = formatEmoji(loose);
        }
      }

      // 2. Check Guild emojis cached on the bot (if user uploaded them to their server)
      const guildMatch = client.emojis?.cache?.find((e) => {
        const n = (e.name || '').toLowerCase();
        return n === target.name || (target.key === 'loading' && n.startsWith('sv_load'));
      });
      if (guildMatch && guildMatch.animated) {
        EMOJIS[target.key] = formatEmoji(guildMatch);
        continue;
      }

      // 3. Auto-upload bundled animated emoji to this bot's Application Emojis
      const fullPath = path.join(EMOJIS_DIR, target.file);
      if (client.application?.emojis?.create && fs.existsSync(fullPath)) {
        try {
          if (appEmojis) {
            const existingSame = appEmojis.find((e) => e.name?.toLowerCase() === target.name);
            if (existingSame && !existingSame.animated) {
              await existingSame.delete().catch(() => {});
            }
          }
          const attachment = loadEmojiDataUri(fullPath);
          const created = await client.application.emojis.create({
            attachment,
            name: target.name,
          });
          EMOJIS[target.key] = formatEmoji(created);
          continue;
        } catch (err) {
          console.warn(`[${botName}] Could not auto-upload ${target.name}: ${err?.message || err}`);
        }
      }

      if (guildMatch) {
        EMOJIS[target.key] = formatEmoji(guildMatch);
      }
    }

    console.log(`[${botName}] Emojis synced: loading=${EMOJIS.loading} done=${EMOJIS.done}`);
  } catch (err) {
    console.warn(`[${botName}] Emoji sync warning: ${err?.message || err}`);
  }
}

export function renderStepLine(label, state) {
  if (state === 'active') return `${EMOJIS.loading} **${label}**`;
  if (state === 'done') return `${EMOJIS.done} ${label}`;
  if (state === 'error') return `${EMOJIS.error} ${label}`;
  return `${EMOJIS.pending} ${label}`;
}
