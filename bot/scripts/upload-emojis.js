import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Uploads the bundled animated WebP emojis from assets/emojis/ to your own
 * Discord application using Discord REST API v10 (Application Emojis).
 *
 * Requires DISCORD_TOKEN and DISCORD_CLIENT_ID in .env.
 */
const token = process.env.DISCORD_TOKEN?.trim();
const clientId = process.env.DISCORD_CLIENT_ID?.trim();

if (!token || !clientId || token === 'your_discord_bot_token_here') {
  console.error('Set DISCORD_TOKEN and DISCORD_CLIENT_ID in .env before running this script.');
  process.exit(1);
}

const emojiDir = path.resolve('./assets/emojis');
const files = [
  { name: 'sv_loading', envKey: 'EMOJI_LOADING', file: 'sv_loading.webp' },
  { name: 'sv_done', envKey: 'EMOJI_DONE', file: 'sv_done.webp' },
];

async function uploadOne({ name, envKey, file }) {
  const fullPath = path.join(emojiDir, file);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Missing emoji file: ${fullPath}`);
  }
  const bytes = fs.readFileSync(fullPath);
  const dataUri = `data:image/webp;base64,${bytes.toString('base64')}`;

  const res = await fetch(`https://discord.com/api/v10/applications/${clientId}/emojis`, {
    method: 'POST',
    headers: {
      Authorization: `Bot ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ name, image: dataUri }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Failed uploading ${name}: HTTP ${res.status} ${JSON.stringify(body)}`);
  }

  const prefix = body.animated ? 'a' : '';
  console.log(`${envKey}=<${prefix}:${body.name}:${body.id}>`);
}

console.log('Uploading custom emojis to Discord application...\n');
for (const entry of files) {
  await uploadOne(entry);
}
console.log('\nCopy the lines above into your .env file and restart the bot.');
