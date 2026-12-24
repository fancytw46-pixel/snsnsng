export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(2)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export function formatElapsed(ms, digits = 4) {
  const sec = Math.max(0, ms / 1000);
  return `${sec.toFixed(digits)}s`;
}

export function extractPreview(source, maxLines = 5, maxChars = 680) {
  const text = String(source || '').replace(/\r\n/g, '\n');
  const lines = text.split('\n').slice(0, maxLines);
  let joined = lines.join('\n');
  if (joined.length > maxChars) {
    joined = `${joined.slice(0, maxChars - 3)}...`;
  }
  return joined.replace(/```/g, '`\u200b``');
}

export function stripBackticks(value) {
  return String(value || '').replace(/```/g, '');
}
