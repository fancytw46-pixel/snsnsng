import fs from 'node:fs';
import path from 'node:path';

function getStorePath() {
  const dir = path.resolve(process.env.DATA_DIR || './data');
  fs.mkdirSync(dir, { recursive: true });
  return path.join(dir, 'invites.json');
}

function readAll() {
  const file = getStorePath();
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeAll(data) {
  const file = getStorePath();
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

export function getInviteCount(guildId, userId) {
  const data = readAll();
  return Number(data[guildId]?.[userId] || 0);
}

export function incrementInvite(guildId, userId, delta = 1) {
  const data = readAll();
  if (!data[guildId]) data[guildId] = {};
  data[guildId][userId] = Math.max(0, Number(data[guildId][userId] || 0) + delta);
  writeAll(data);
  return data[guildId][userId];
}

export function getLeaderboard(guildId, limit = 10) {
  const data = readAll();
  const entries = Object.entries(data[guildId] || {});
  return entries
    .map(([userId, count]) => ({ userId, count: Number(count || 0) }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export async function syncGuildInvites(guild, cacheMap) {
  try {
    const invites = await guild.invites.fetch();
    const userCounts = new Map();
    for (const inv of invites.values()) {
      userCounts.set(inv.code, {
        uses: inv.uses || 0,
        inviterId: inv.inviter?.id || null,
      });
    }
    cacheMap.set(guild.id, userCounts);
  } catch {
    // Missing Manage Guild permission; skip live invite caching.
  }
}
