import dns from 'node:dns/promises';
import net from 'node:net';

function isPrivateIp(ip) {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 0 || parts[0] === 10 || parts[0] === 127) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    return (
      norm === '::' ||
      norm === '::1' ||
      norm.startsWith('fc') ||
      norm.startsWith('fd') ||
      norm.startsWith('fe80') ||
      norm.startsWith('::ffff:127.') ||
      norm.startsWith('::ffff:10.') ||
      norm.startsWith('::ffff:192.168.') ||
      norm.startsWith('::ffff:169.254.')
    );
  }
  return true;
}

async function assertSafeUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS URLs are allowed.');
  }

  const host = parsed.hostname.replace(/^\[|\]$/g, '');
  if (!host || host.toLowerCase() === 'localhost') {
    throw new Error('Target host is not allowed.');
  }

  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error('Private or loopback IP targets are blocked.');
    return parsed;
  }

  const records = await dns.lookup(host, { all: true }).catch(() => {
    throw new Error(`Could not resolve host "${host}".`);
  });

  if (!records.length) {
    throw new Error(`Could not resolve host "${host}".`);
  }
  for (const rec of records) {
    if (isPrivateIp(rec.address)) {
      throw new Error('Resolved IP points to a restricted network range.');
    }
  }

  return parsed;
}

export function identifyProvider(url, body = '') {
  const u = String(url || '').toLowerCase();
  const head = String(body || '').slice(0, 4096).toLowerCase();
  if (u.includes('luarmor') || head.includes('luarmor') || head.includes('superflow_bytecode')) {
    return 'Luarmor';
  }
  if (u.includes('raw.githubusercontent.com') || u.includes('github.com')) return 'GitHub';
  if (u.includes('pastebin.com')) return 'Pastebin';
  if (u.includes('pastefy.app')) return 'Pastefy';
  if (u.includes('gist.githubusercontent.com')) return 'GitHub Gist';
  try {
    return new URL(url).hostname;
  } catch {
    return 'Remote URL';
  }
}

export async function fetchScriptFromUrl(rawUrl, onStage) {
  const timeoutMs = Number(process.env.FETCH_TIMEOUT_MS) || 15000;
  const maxBytes = Number(process.env.MAX_INPUT_BYTES) || 4 * 1024 * 1024;
  const maxRedirects = Number(process.env.MAX_REDIRECTS) || 5;

  let currentUrl = String(rawUrl || '').trim();
  let hops = 0;

  if (onStage) await onStage('validate');

  while (true) {
    const parsed = await assertSafeUrl(currentUrl);
    if (onStage && hops === 0) await onStage('download');

    const res = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'ShitVirtualize-Bot/1.0 (+https://discord.com)',
        Accept: 'text/plain, text/x-lua, application/octet-stream, */*',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      hops += 1;
      if (hops > maxRedirects) {
        throw new Error('Too many redirects while fetching URL.');
      }
      currentUrl = new URL(res.headers.get('location'), parsed).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} received from target host.`);
    }

    const contentLength = Number(res.headers.get('content-length') || 0);
    if (contentLength > maxBytes) {
      throw new Error(`Remote file exceeds limit (${maxBytes} bytes).`);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > maxBytes) {
      throw new Error(`Remote file exceeds limit (${maxBytes} bytes).`);
    }

    const content = buf.toString('utf8');
    return {
      url: currentUrl,
      content,
      bytes: buf.byteLength,
      filename: 'fetched.lua',
      provider: identifyProvider(currentUrl, content),
    };
  }
}
