import { formatWrongDumperError } from '../config/constants.js';
import { matchesObfuscator } from './detector.js';
import { unescapeLuaString, deobfuscateLua } from './deobfuscator.js';
import { runExternalAdapter } from './runnerBridge.js';

const LURAPH_NOISE_EXACT = new Set([
  'error in error handling',
  'The metatable is locked',
  ':(%d+)[:]',
  '=[C]',
  '[C]',
  'slnaf',
]);

function isVmPackedSource(source, dumperId) {
  if (dumperId === 'luraph') return true;
  const head = source.slice(0, 6000);
  return /Luraph Obfuscator/i.test(head) || /\[(=*)\[LPH/.test(source.slice(0, 200_000));
}

function isDumpNoiseString(s) {
  if (typeof s !== 'string') return true;
  const t = s.trim();
  if (t.length < 2) return true;
  if (LURAPH_NOISE_EXACT.has(t)) return true;
  if (
    /Luraph Obfuscator/i.test(t) ||
    /https?:\/\/lura\.ph/i.test(t) ||
    /memcorrupt/i.test(t) ||
    t.includes('The debug library is required on Luau platforms') ||
    t.includes('LPH_NO_UPVALUES') ||
    t.includes('return setfenv(function(...) return %s(...)') ||
    t.includes("'setfenv' cannot change environment of given object")
  ) {
    return true;
  }
  // Randomized string.packsize format-string probes (e.g. "=l<>>>T<<T=h", "<=c212<=")
  if (
    t.length <= 40 &&
    /[<>=]/.test(t) &&
    !/https?:\/\//i.test(t) &&
    /^[bBhHlLjJTfiIdncxzs<>=!X\d ]+$/.test(t) &&
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(t)
  ) {
    return true;
  }
  // Reject non-printable binary / compressed garbage
  let printable = 0;
  for (let i = 0; i < t.length; i++) {
    const code = t.charCodeAt(i);
    if ((code >= 32 && code <= 126) || code === 9 || code === 10 || code === 13) {
      printable++;
    }
  }
  if (printable / t.length < 0.9) return true;
  return false;
}

function isLooksLikeVmBlob(s) {
  if (s.length < 16) return false;
  if (/^LPH[~!#%|]/.test(s)) return true;
  if (s.length >= 64 && !/\s/.test(s) && /[!#$%&'()*+,\-./:;<=>?@[\]^_`{|}~]{6,}/.test(s)) {
    return true;
  }
  return false;
}

function extractConstants(source, engineResult, dumperId) {
  const strings = new Set();
  const numbers = new Set();
  const urls = new Set();
  const apis = new Set();
  let filteredNoise = 0;

  const packedVm = isVmPackedSource(source, dumperId);

  const pushString = (raw, kind) => {
    if (typeof raw !== 'string' || raw.length === 0) return;
    if (isDumpNoiseString(raw) || isLooksLikeVmBlob(raw)) {
      filteredNoise++;
      return;
    }
    if (kind === 'url' || /^https?:\/\//i.test(raw)) urls.add(raw);
    if (kind === 'api') apis.add(raw);
    strings.add(raw);
  };

  // Merge sandbox-decrypted strings and constant pool entries from the engine first
  if (engineResult) {
    for (const u of engineResult.urls || []) {
      if (typeof u === 'string' && u.length > 0 && !/lura\.ph/i.test(u)) urls.add(u);
    }
    for (const api of engineResult.apiCalls || []) {
      if (typeof api === 'string' && api.length > 0 && !isDumpNoiseString(api)) apis.add(api);
    }
    for (const s of engineResult.decryptedRuntimeStrings || []) {
      pushString(s);
      if (strings.size >= 2500) break;
    }
    for (const entry of engineResult.constants || []) {
      pushString(entry?.value, entry?.kind);
      if (strings.size >= 2500) break;
    }
  }

  // Only run naive static literal/number regexes on non-VM-packed scripts or when the engine returned nothing
  if (!packedVm || strings.size === 0) {
    const strRe = /(["'])((?:\\.|(?!\1)[^\\\r\n]){1,512})\1/g;
    let m;
    while ((m = strRe.exec(source)) !== null) {
      const decoded = unescapeLuaString(m[2]);
      if (decoded.length === 0) continue;
      if (/^https?:\/\//i.test(decoded) && !/lura\.ph/i.test(decoded)) urls.add(decoded);
      if (packedVm && (isDumpNoiseString(decoded) || isLooksLikeVmBlob(decoded))) {
        filteredNoise++;
        continue;
      }
      strings.add(decoded);
      if (strings.size >= 2500) break;
    }

    const charRe = /string\.char\s*\(\s*(\d{1,3}(?:\s*,\s*\d{1,3})*)\s*\)/g;
    while ((m = charRe.exec(source)) !== null) {
      const nums = m[1].split(',').map((s) => Number(s.trim()));
      if (nums.length >= 2 && nums.every((n) => Number.isInteger(n) && n >= 32 && n <= 126)) {
        const s = nums.map((n) => String.fromCharCode(n)).join('');
        pushString(s);
      }
    }
  }

  if (!packedVm) {
    const numRe = /\b(?:0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?)\b/g;
    let m;
    while ((m = numRe.exec(source)) !== null) {
      numbers.add(m[0]);
      if (numbers.size >= 800) break;
    }
  }

  return {
    strings: Array.from(strings),
    numbers: Array.from(numbers),
    urls: Array.from(urls),
    apis: Array.from(apis),
    filteredNoise,
    packedVm,
  };
}

/**
 * Runs constant extraction for the chosen dumper (Luraph, IronBrew1, wYnFuscate),
 * backed by The Devirtualizer engine's runtime string/constant capture + stage-2 extraction.
 */
export async function runConstantDumper(dumper, source, onProgress) {
  const startedAt = Date.now();
  const steps = dumper.steps || ['Parsing sample', 'Validating structure', 'Formatting dump output'];

  const emit = async (idx) => {
    if (onProgress) await onProgress(idx, steps, Date.now() - startedAt);
  };

  await emit(0);
  await emit(1);

  if (!matchesObfuscator(source, dumper.id)) {
    const err = new Error(formatWrongDumperError(dumper.name));
    err.code = 'WRONG_DUMPER';
    err.dumperName = dumper.name;
    throw err;
  }

  await emit(2);

  const external = await runExternalAdapter('dump', dumper.id, source);
  if (external?.output && external.output.trim().length > 0) {
    await emit(steps.length - 1);
    return {
      output: external.output,
      filename: `${dumper.id}_constants.lua`,
      elapsedMs: Date.now() - startedAt,
      mode: 'external',
      counts: null,
    };
  }

  await emit(3);

  let engineResult = null;
  try {
    const hint = dumper.id === 'luraph' ? 'Luraph' : 'auto';
    engineResult = deobfuscateLua(source, { obfuscatorHint: hint });
  } catch {
    engineResult = null;
  }

  const extracted = extractConstants(source, engineResult, dumper.id);
  await emit(steps.length - 1);

  const label = engineResult?.obfuscator && dumper.id === 'luraph'
    ? engineResult.obfuscator
    : dumper.name;
  const lines = [
    `-- Constants dump (${label})`,
    `-- Strings: ${extracted.strings.length} | Numbers: ${extracted.numbers.length} | URLs: ${extracted.urls.length} | APIs: ${extracted.apis.length}`,
  ];
  if (extracted.filteredNoise > 0) {
    lines.push(`-- Filtered noise/probe entries: ${extracted.filteredNoise}`);
  }
  if (engineResult?.stats) {
    lines.push(
      `-- Sandbox runtime captures: ${engineResult.stats.runtimeDecryptedCount || 0} decrypted strings, ${engineResult.stats.sandboxCalls || 0} calls`
    );
    if (engineResult.stats.sandboxError) {
      const compactErr = String(engineResult.stats.sandboxError).replace(/\r?\n/g, ' ').slice(0, 180);
      lines.push(`-- Sandbox status: ${compactErr}`);
    }
  }
  if (extracted.packedVm) {
    lines.push('-- Note: Raw LPH/Ascii85 payload literals were excluded from static regex scanning.');
  }
  lines.push('');

  if (extracted.urls.length > 0) {
    lines.push('-- Detected URLs');
    for (const u of extracted.urls) lines.push(`--   ${u}`);
    lines.push('');
  }

  if (extracted.apis.length > 0) {
    lines.push('-- Detected APIs / Services');
    for (const a of extracted.apis.slice(0, 120)) lines.push(`--   ${a}`);
    lines.push('');
  }

  lines.push('return {');
  lines.push('    strings = {');
  for (const s of extracted.strings) {
    const escaped = s
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\r/g, '\\r')
      .replace(/\n/g, '\\n');
    lines.push(`        "${escaped}",`);
  }
  lines.push('    },');
  lines.push('    numbers = {');
  for (const n of extracted.numbers.slice(0, 300)) {
    lines.push(`        ${n},`);
  }
  lines.push('    },');
  lines.push('}');

  return {
    output: `${lines.join('\n')}\n`,
    filename: `${dumper.id}_constants.lua`,
    elapsedMs: Date.now() - startedAt,
    mode: engineResult?.success ? 'engine' : 'static',
    counts: {
      strings: extracted.strings.length,
      numbers: extracted.numbers.length,
      urls: extracted.urls.length,
    },
  };
}
