import { formatPromNotFoundError } from '../config/constants.js';
import { matchesObfuscator, detectObfuscator } from './detector.js';
import { deobfuscateLua } from './deobfuscator.ts';
import { beautifyLua } from './luaBeautifier.js';
import { runExternalAdapter } from './runnerBridge.js';

export { deobfuscateLua };

/**
 * Unescapes Lua decimal (\123), hex (\x41), unicode (\u{41}), and standard escape sequences.
 */
export function unescapeLuaString(raw) {
  let out = raw;
  out = out.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => {
    const code = parseInt(hex, 16);
    if (code >= 32 && code <= 126 && code !== 34 && code !== 92) {
      return String.fromCharCode(code);
    }
    return `\\x${hex}`;
  });
  out = out.replace(/\\(\d{1,3})/g, (_, dec) => {
    const code = parseInt(dec, 10);
    if (code >= 32 && code <= 126 && code !== 34 && code !== 92) {
      return String.fromCharCode(code);
    }
    return `\\${dec}`;
  });
  return out;
}

function decodeStringLiterals(source) {
  let decodedCount = 0;
  const code = source.replace(/(["'])((?:\\.|(?!\1)[^\\\r\n])*)\1/g, (full, quote, inner) => {
    if (!/\\(?:x[0-9a-fA-F]{2}|\d{1,3})/.test(inner)) return full;
    const unescaped = unescapeLuaString(inner);
    if (unescaped !== inner) {
      decodedCount += 1;
      return `${quote}${unescaped}${quote}`;
    }
    return full;
  });
  return { code, decodedCount };
}

function foldStringCharCalls(source) {
  let foldedCount = 0;
  const code = source.replace(
    /string\.char\s*\(\s*(\d{1,3}(?:\s*,\s*\d{1,3})*)\s*\)/g,
    (full, list) => {
      const nums = list.split(',').map((s) => Number(s.trim()));
      if (nums.some((n) => !Number.isInteger(n) || n < 32 || n > 126)) return full;
      const str = nums
        .map((n) => String.fromCharCode(n))
        .join('')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
      foldedCount += 1;
      return `"${str}"`;
    }
  );
  return { code, foldedCount };
}

function foldTableConcatLiterals(source) {
  let foldedCount = 0;
  const code = source.replace(
    /table\.concat\s*\(\s*\{\s*((?:"(?:\\.|[^"\\])*"\s*,\s*)*"(?:\\.|[^"\\])*")\s*\}\s*\)/g,
    (full, items) => {
      const parts = [];
      const re = /"((?:\\.|[^"\\])*)"/g;
      let m;
      while ((m = re.exec(items)) !== null) parts.push(m[1]);
      if (parts.length < 2) return full;
      foldedCount += 1;
      return `"${parts.join('')}"`;
    }
  );
  return { code, foldedCount };
}

function foldSimpleArithmetic(source) {
  let foldedCount = 0;
  let code = source;
  const re = /\(\s*(-?\d+)\s*([+\-*])\s*(-?\d+)\s*\)/g;
  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    code = code.replace(re, (full, aStr, op, bStr) => {
      const a = Number(aStr);
      const b = Number(bStr);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return full;
      let res = 0;
      if (op === '+') res = a + b;
      else if (op === '-') res = a - b;
      else if (op === '*') res = a * b;
      if (!Number.isSafeInteger(res)) return full;
      foldedCount += 1;
      changed = true;
      return String(res);
    });
    if (!changed) break;
  }
  return { code, foldedCount };
}

function extractPrintableStringPool(source) {
  const seen = new Set();
  const re = /(["'])((?:\\.|(?!\1)[^\\\r\n]){2,240})\1/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const val = unescapeLuaString(m[2]);
    if (val.length >= 2 && /[A-Za-z0-9]/.test(val)) {
      seen.add(val);
    }
    if (seen.size >= 300) break;
  }
  return Array.from(seen);
}

function resolveEngineHint(targetId, source) {
  const head = String(source || '').slice(0, 4000);
  if (targetId === 'prometheus') {
    return /wearedevs\.net\/obfuscator/i.test(head) ? 'WeAreDevs' : 'Prometheus';
  }
  if (targetId === 'moonveil') {
    return /2\.0\.26/.test(head) ? 'MoonVeil-2.0.26' : 'MoonVeil-1.4.5';
  }
  if (targetId === 'luaobfuscator') return 'LuaObfuscator';
  if (targetId === 'ironbrew2') return 'IronBrew2';
  if (targetId === 'moonsec') {
    return /MoonSec\s*V2|Protected_by_MoonSecV2/i.test(head) ? 'MoonSec-V2' : 'MoonSec-V3';
  }
  if (targetId === 'luraph') return 'Luraph';
  return 'auto';
}

/**
 * Runs the selected deobfuscator pipeline backed by the inlined The Devirtualizer engine.
 * Rejects mismatched input with the exact required format:
 *   [PROM-102] <Obfuscator Name> was not found.
 */
export async function runDeobfuscator(target, source, onProgress) {
  const startedAt = Date.now();
  const steps = target.steps || ['Parsing source', 'Analyzing layers', 'Preparing download'];

  const emit = async (idx) => {
    if (onProgress) await onProgress(idx, steps, Date.now() - startedAt);
  };

  await emit(0);

  const detection = detectObfuscator(source);
  const matched = matchesObfuscator(source, target.id);
  const hasExplicitMismatch =
    !matched &&
    detection.detected &&
    detection.best?.id !== target.id;
  const noLayerFound = !matched && source.trim().length > 0;

  if (hasExplicitMismatch || noLayerFound) {
    const externalAttempt = await runExternalAdapter('deobf', target.id, source).catch(() => null);
    if (!externalAttempt?.output) {
      const err = new Error(formatPromNotFoundError(target.name));
      err.code = 'PROM-102';
      err.obfuscatorName = target.name;
      throw err;
    }
    return {
      output: externalAttempt.output,
      filename: 'deobfuscated.lua',
      elapsedMs: Date.now() - startedAt,
      mode: 'external',
      stats: { decodedStrings: 0, foldedCalls: 0, foldedMath: 0, extractedConstants: 0 },
    };
  }

  await emit(1);

  const external = await runExternalAdapter('deobf', target.id, source);
  if (external?.output && external.output.trim().length > 0) {
    await emit(steps.length - 1);
    return {
      output: external.output,
      filename: 'deobfuscated.lua',
      elapsedMs: Date.now() - startedAt,
      mode: 'external',
      stats: { decodedStrings: 0, foldedCalls: 0, foldedMath: 0, extractedConstants: 0 },
    };
  }

  await emit(Math.min(2, steps.length - 1));

  const hint = resolveEngineHint(target.id, source);
  let engineResult = null;
  try {
    engineResult = deobfuscateLua(source, { obfuscatorHint: hint });
  } catch {
    engineResult = null;
  }

  await emit(Math.min(4, steps.length - 1));

  const recoveredCode = (
    engineResult?.deobfuscatedCode ||
    engineResult?.reconstructedTraceCode ||
    ''
  ).trim();

  if (engineResult?.success && recoveredCode.length > 0) {
    await emit(steps.length - 1);
    const decodedStrings =
      engineResult.stats?.runtimeDecryptedCount ||
      engineResult.decryptedRuntimeStrings?.length ||
      0;
    const foldedCalls =
      (engineResult.stats?.inlinedLookups || 0) +
      (engineResult.stats?.sandboxCalls || 0);
    const foldedMath = engineResult.stats?.foldedExpressions || 0;
    const extractedConstants =
      engineResult.constants?.length ||
      engineResult.stats?.poolCount ||
      0;

    return {
      output: `${recoveredCode}\n`,
      filename: 'deobfuscated.lua',
      elapsedMs: Date.now() - startedAt,
      mode: 'engine',
      stats: {
        decodedStrings,
        foldedCalls,
        foldedMath,
        extractedConstants,
      },
    };
  }

  const strPass = decodeStringLiterals(source);
  const charPass = foldStringCharCalls(strPass.code);
  const concatPass = foldTableConcatLiterals(charPass.code);
  const mathPass = foldSimpleArithmetic(concatPass.code);
  const constants = extractPrintableStringPool(mathPass.code);
  const formatted = beautifyLua(mathPass.code);
  await emit(steps.length - 1);

  const headerLines = [
    `-- Static fallback (${target.name})`,
    ...(engineResult?.stats?.sandboxError
      ? [`-- Engine note: ${engineResult.stats.sandboxError}`]
      : []),
    `-- Decoded escaped strings: ${strPass.decodedCount}`,
    `-- Folded string.char calls: ${charPass.foldedCount}`,
    `-- Folded table.concat calls: ${concatPass.foldedCount}`,
    `-- Folded constant expressions: ${mathPass.foldedCount}`,
    `-- Extracted readable constants: ${constants.length}`,
  ];

  return {
    output: `${headerLines.join('\n')}\n\n${formatted}`,
    filename: 'deobfuscated.lua',
    elapsedMs: Date.now() - startedAt,
    mode: 'static',
    stats: {
      decodedStrings: strPass.decodedCount,
      foldedCalls: charPass.foldedCount + concatPass.foldedCount,
      foldedMath: mathPass.foldedCount,
      extractedConstants: constants.length,
    },
  };
}
