/**
 * Structural Lua/Luau obfuscator detector.
 *
 * Reports the detected Luraph variant (e.g. Luraph 14.9, 14.8, 14.7, v15)
 * while keeping other user-facing names clean and uniform.
 *
 * Validate and tune marker weights against the local sample corpus
 * with: `npm run fetch-samples && npm run test:detect`.
 */

const SIGNATURES = [
  {
    id: 'luraph',
    name: 'Luraph',
    kind: 'both',
    supportedDeobf: true,
    supportedDump: true,
    rules: [
      { re: /--\[\[.*Luraph/i, weight: 0.96, label: 'header marker' },
      { re: /\bThis file was protected using Luraph\b/i, weight: 0.98, label: 'banner' },
      { re: /return\s*\(\s*function\s*\(\s*\.{3}\s*\)\s*local\s+[A-Za-z_]\w*\s*=\s*\{/, weight: 0.25, label: 'loader wrapper' },
      { re: /\bbit32\.(bxor|band|bor|lshift|rshift|extract|btest)\b/, weight: 0.16, label: 'bit32 ops' },
      { re: /string\.(byte|char|sub|unpack)\s*\(/, weight: 0.12, label: 'string unpacking' },
      { re: /LPH[_A-Z0-9]{2,}|__index\s*=\s*function/, weight: 0.22, label: 'lph marker' },
      { re: /return\s+setmetatable\s*\(\s*\{[\s\S]{0,600}\[\d+\]\s*=\s*(?:bit32|buffer|string|table|math)\.\w+/, weight: 0.65, label: 'luraph v15 table' },
      { re: /while\s+true\s+do\s+if\s+[A-Za-z_]\w*\s*[<>=~]+/, weight: 0.22, label: 'state machine loop' },
    ],
    minScore: 0.55,
  },
  {
    id: 'luarmor',
    name: 'Luarmor bootstrapper',
    kind: 'loader',
    supportedDeobf: false,
    supportedDump: false,
    rules: [
      { re: /\b_bsdata\d*\s*=/, weight: 0.72, label: 'bsdata payload' },
      { re: /\bsuperflow_bytecode\s*=/, weight: 0.72, label: 'superflow bytecode' },
      { re: /\bluarmor\b/i, weight: 0.85, label: 'luarmor marker' },
      { re: /loadstring\s*\(\s*game:HttpGet\s*\([^)]*luarmor/i, weight: 0.9, label: 'luarmor loader' },
    ],
    minScore: 0.65,
  },
  {
    id: 'moonsec',
    name: 'MoonSec',
    kind: 'deobf',
    supportedDeobf: true,
    supportedDump: false,
    rules: [
      { re: /MoonSec\s*(?:V2|V3|v2|v3)?/i, weight: 0.95, label: 'header marker' },
      { re: /\(\s*function\s*\(\s*\.{3}\s*\)\s*local\s+[A-Za-z_]\w*\s*=\s*"\\/, weight: 0.34, label: 'escaped loader' },
      { re: /\bgsub\s*\(\s*['"]\.+['"]\s*,\s*function/, weight: 0.28, label: 'gsub decoder' },
      { re: /\btonumber\s*\([^,]+,\s*16\s*\)/, weight: 0.16, label: 'hex decode' },
      { re: /repeat\s+until\s+true|while\s+[A-Za-z_]\w*\s*~=\s*\d+\s+do/, weight: 0.18, label: 'control loop' },
      { re: /\bgetfenv\s*\(\s*\)|\b_ENV\b/, weight: 0.12, label: 'env lookup' },
    ],
    minScore: 0.52,
  },
  {
    id: 'moonveil',
    name: 'MoonVeil',
    kind: 'deobf',
    supportedDeobf: true,
    supportedDump: false,
    rules: [
      { re: /MoonVeil/i, weight: 0.97, label: 'header marker' },
      { re: /\b(?:mv_|__mv)[A-Za-z0-9_]+/, weight: 0.48, label: 'mv prefix' },
      { re: /local\s+[a-zA-Z0-9_]{1,3}\s*=\s*\{\s*["']\\x[0-9a-f]{2}/i, weight: 0.28, label: 'hex pool' },
      { re: /table\.(concat|unpack|create|move)/, weight: 0.12, label: 'table ops' },
      { re: /\bstring\.char\b[\s\S]{0,180}\bbit32\b/, weight: 0.2, label: 'char+bit32' },
    ],
    minScore: 0.5,
  },
  {
    id: 'prometheus',
    name: 'Prometheus',
    kind: 'deobf',
    supportedDeobf: true,
    supportedDump: false,
    rules: [
      { re: /Prometheus/i, weight: 0.96, label: 'header marker' },
      { re: /wearedevs\.net\/obfuscator/i, weight: 0.96, label: 'wearedevs banner' },
      { re: /return\s*\(\s*function\s*\([^)]*\)\s*local\s+[A-Za-z]\s*=\s*\{[^}]{40,}\}/, weight: 0.5, label: 'string table wrapper' },
      { re: /return\s*\(\s*function\s*\(\s*\.{3}\s*\)\s*local\s+[A-Za-z_]\w*\s*=\s*\{\s*["']\\\d{3}/, weight: 0.35, label: 'decimal string pool' },
      { re: /for\s+[A-Za-z_]\w*,\s*[A-Za-z_]\w*\s+in\s+ipairs\s*\(\s*\{[^}]+\}\s*\)\s*do\s+while/, weight: 0.44, label: 'array shuffle loop' },
      { re: /local\s+function\s+[A-Za-z_]\w*\([A-Za-z_]\w*\)\s*return\s+[A-Za-z_]\w*\[[A-Za-z_]\w*\s*-\s*-?\d+\]/, weight: 0.42, label: 'offset getter' },
      { re: /table\.insert\([^,]+,\s*1\s*,\s*table\.remove/, weight: 0.36, label: 'array rotation' },
      { re: /string\.byte\([^,]+,\s*[A-Za-z_]\w*\)\s*\+\s*-?\d+/, weight: 0.24, label: 'byte shift' },
    ],
    minScore: 0.48,
  },
  {
    id: 'luaobfuscator',
    name: 'LuaObfuscator',
    kind: 'deobf',
    supportedDeobf: true,
    supportedDump: false,
    rules: [
      { re: /LuaObfuscator|ChaoticGood|ChaoticEvil/i, weight: 0.96, label: 'header marker' },
      { re: /\bv\d{1,3}\s*=\s*\(?function\(/, weight: 0.45, label: 'vN wrapper pattern' },
      { re: /local\s+v\d+\s*=\s*0\s*;\s*while\s+true\s+do\s+if\s*\(\s*v\d+\s*==/, weight: 0.55, label: 'vN state machine' },
      { re: /local\s+v\d+\s*=\s*tonumber|local\s+v\d+\s*=\s*string\.char/, weight: 0.28, label: 'vN locals' },
      { re: /local\s+v\d+\s*=\s*require|local\s+v\d+\s*=\s*bit32/, weight: 0.16, label: 'vN imports' },
    ],
    minScore: 0.5,
  },
  {
    id: 'ironbrew2',
    name: 'IronBrew2',
    kind: 'deobf',
    supportedDeobf: true,
    supportedDump: false,
    rules: [
      { re: /IronBrew\s*2|IB2/i, weight: 0.96, label: 'header marker' },
      { re: /\blocal\s+ByteString\s*=|\blocal\s+Deserialize\b/, weight: 0.65, label: 'deserializer symbol' },
      { re: /local\s+function\s+gBits(?:8|16|32|Float|String)/, weight: 0.82, label: 'gBits reader' },
      { re: /local\s+Instr\s*=|local\s+Proto\s*=|local\s+Const\s*=/, weight: 0.46, label: 'vm table names' },
      { re: /local\s+[A-Za-z_]\w*\s*=\s*string\.byte\s*;\s*local\s+[A-Za-z_]\w*\s*=\s*string\.char\s*;\s*local\s+[A-Za-z_]\w*\s*=\s*string\.sub\s*;/, weight: 0.48, label: 'ib2 string aliases' },
      { re: /tonumber\s*\(\s*[A-Za-z_]\w*\s*\(\s*[A-Za-z_]\w*\s*,\s*[A-Za-z_]\w*\s*,\s*[A-Za-z_]\w*\s*\)\s*,\s*36\s*\)/, weight: 0.42, label: 'base36 lzw decoder' },
      { re: /math\.ldexp/, weight: 0.14, label: 'ldexp float reader' },
      { re: /getfenv\s+or\s+function\s*\(\s*\)\s*return\s+_ENV\s+end/, weight: 0.18, label: 'env shim' },
      { re: /LOL!|PSU|25ms/, weight: 0.4, label: 'bytecode prefix' },
      { re: /local\s+[A-Za-z_]\w*\s*=\s*string\.gsub\s*\([^)]*['"]\.\.['"]/, weight: 0.22, label: 'rle string unpack' },
    ],
    minScore: 0.48,
  },
  {
    id: 'ironbrew1',
    name: 'IronBrew1',
    kind: 'dump',
    supportedDeobf: false,
    supportedDump: true,
    rules: [
      { re: /IronBrew\s*1|IronBrew(?!\s*2|\s*3)|IB1/i, weight: 0.95, label: 'header marker' },
      { re: /local\s+Byte\s*=\s*string\.byte/, weight: 0.3, label: 'byte alias' },
      { re: /local\s+Sub\s*=\s*string\.sub/, weight: 0.25, label: 'sub alias' },
      { re: /local\s+function\s+[A-Za-z_]\w*\(\)\s*local\s+a,\s*b\s*=\s*Byte\(/, weight: 0.55, label: 'ib1 reader' },
      { re: /local\s+Constants\s*=\s*\{\}|local\s+Instructions\s*=\s*\{\}/, weight: 0.45, label: 'vm arrays' },
      { re: /local\s+gBits(?:8|16|32)\b/, weight: 0.2, label: 'bit reader' },
    ],
    minScore: 0.46,
  },
  {
    id: 'wynfuscate',
    name: 'wYnFuscate',
    kind: 'dump',
    supportedDeobf: false,
    supportedDump: true,
    rules: [
      { re: /wYnFuscate|wYn\s*Fuscate/i, weight: 0.97, label: 'header marker' },
      { re: /--\s*Obfuscated\s+by\s+wYn/i, weight: 0.97, label: 'banner' },
      { re: /\bloadstring\s*\(\s*table\.concat\s*\(/, weight: 0.35, label: 'table concat loader' },
      { re: /\\\d{1,3}\\\d{1,3}\\\d{1,3}\\\d{1,3}\\\d{1,3}\\\d{1,3}/, weight: 0.24, label: 'decimal escaped blob' },
      { re: /string\.char\s*\(\s*\d+(?:\s*,\s*\d+){10,}/, weight: 0.28, label: 'char array literal' },
    ],
    minScore: 0.46,
  },
];

function clampConfidence(raw) {
  if (raw <= 0) return 0;
  return Math.min(0.9999, Math.max(0.05, raw));
}

function detectLuraphVariant(text, head, matched) {
  const bannerRe = /protected\s+using\s+Luraph(?:\s+Obfuscator)?\s+v?(\d+(?:\.\d+)*)/i;
  const generalRe = /\bLuraph(?:\s+Obfuscator)?\s+v?(\d+(?:\.\d+)*)/i;
  const bannerMatch = bannerRe.exec(head) || bannerRe.exec(text) || generalRe.exec(head) || generalRe.exec(text);
  if (bannerMatch) return bannerMatch[1];

  if (matched.includes('luraph v15 table')) return 'v15';
  if (/return\s*\(\s*\{\s*[A-Za-z_]\w*\s*=\s*function\s*\(/.test(head)) return 'v14';
  if (/return\s*\(\s*function\s*\(\s*(?:[A-Za-z_]\w*\s*,\s*){12,}/.test(head)) return 'v13';
  return null;
}

export function detectObfuscator(source) {
  const text = String(source || '');
  const head = text.slice(0, 64000);
  const candidates = [];

  for (const sig of SIGNATURES) {
    let score = 0;
    const matched = [];
    for (const rule of sig.rules) {
      if (rule.re.test(head) || (rule.weight >= 0.7 && rule.re.test(text))) {
        score += rule.weight;
        matched.push(rule.label);
      }
    }
    if (score >= sig.minScore) {
      const variant = sig.id === 'luraph' ? detectLuraphVariant(text, head, matched) : null;
      const displayName = variant ? `${sig.name} ${variant}` : sig.name;
      candidates.push({
        id: sig.id,
        name: displayName,
        ...(variant ? { variant } : {}),
        kind: sig.kind,
        supportedDeobf: sig.supportedDeobf,
        supportedDump: sig.supportedDump,
        score,
        confidence: clampConfidence(score),
        confidencePct: `${(clampConfidence(score) * 100).toFixed(2)}%`,
        matched,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const threshold = Number(process.env.AUTO_DETECT_THRESHOLD);
  const autoThreshold = Number.isFinite(threshold) && threshold > 0 ? threshold : 0.72;

  if (candidates.length === 0) {
    return {
      detected: false,
      autoRunnable: false,
      best: null,
      candidates: [],
      profile: 'Unknown',
    };
  }

  const best = candidates[0];
  return {
    detected: true,
    autoRunnable: best.supportedDeobf && best.confidence >= autoThreshold,
    best,
    candidates,
    profile: 'Direct',
  };
}

export function matchesObfuscator(source, targetId) {
  const detection = detectObfuscator(source);
  if (!targetId) return false;
  const id = String(targetId).toLowerCase();
  if (detection.best?.id === id) return true;
  return detection.candidates.some((c) => c.id === id && c.score >= 0.48);
}
