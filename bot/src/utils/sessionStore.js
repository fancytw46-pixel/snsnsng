import crypto from 'node:crypto';

const TTL_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 200;
const sessions = new Map();

function prune() {
  const now = Date.now();
  for (const [id, entry] of sessions.entries()) {
    if (now - entry.createdAt > TTL_MS) {
      sessions.delete(id);
    }
  }
  while (sessions.size > MAX_ENTRIES) {
    const oldestKey = sessions.keys().next().value;
    if (oldestKey) sessions.delete(oldestKey);
    else break;
  }
}

export function createSession(data) {
  prune();
  const id = crypto.randomBytes(6).toString('hex');
  sessions.set(id, { ...data, createdAt: Date.now() });
  return id;
}

export function getSession(id) {
  prune();
  const entry = sessions.get(id);
  if (!entry) return null;
  if (Date.now() - entry.createdAt > TTL_MS) {
    sessions.delete(id);
    return null;
  }
  return entry;
}

export function deleteSession(id) {
  sessions.delete(id);
}
