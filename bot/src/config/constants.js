export const BOT_NAME = process.env.BOT_NAME?.trim() || 'ShitVirtualize';
export const BOT_INVITE_LABEL = process.env.BOT_INVITE_LABEL?.trim() || 'ShitVirtualize';
export const BOT_PREFIX = process.env.BOT_PREFIX?.trim() || '.';

export const ACCENT_COLORS = {
  neutral: 0x2b2d31,
  working: 0x5865f2,
  success: 0x57f287,
  warning: 0xfee75c,
  error: 0xed4245,
};

/**
 * Display names intentionally exclude version numbers everywhere
 * (help panels, selection buttons, detection results, and error messages).
 */
export const DEOBFUSCATORS = [
  {
    id: 'prometheus',
    name: 'Prometheus',
    command: 'promdeobf',
    aliases: ['prom', 'prometheus'],
    steps: [
      'Parsing Prometheus source',
      'Recovering constants and string builders',
      'Decrypting strings and removing wrappers',
      'Removing Vmify layers',
      'Structuring recovered source',
      'Verifying reconstructed source',
      'Preparing download',
    ],
  },
  {
    id: 'moonveil',
    name: 'MoonVeil',
    command: 'moonveil',
    aliases: ['mv', 'mvdeobf'],
    steps: [
      'Parsing MoonVeil source',
      'Extracting encoded constant pool',
      'Decrypting string literals',
      'Simplifying wrapper expressions',
      'Structuring recovered source',
      'Preparing download',
    ],
  },
  {
    id: 'luaobfuscator',
    name: 'LuaObfuscator',
    command: 'luaobf',
    aliases: ['chaoticgood', 'chaoticevil', 'lo'],
    steps: [
      'Parsing LuaObfuscator source',
      'Inspecting control-flow wrappers',
      'Decoding string and numeric tables',
      'Folding constant expressions',
      'Structuring recovered source',
      'Preparing download',
    ],
  },
  {
    id: 'ironbrew2',
    name: 'IronBrew2',
    command: 'ibdeobf',
    aliases: ['ib2', 'ironbrew2'],
    steps: [
      'Parsing IronBrew2 source',
      'Locating VM bytecode blob',
      'Extracting constant table entries',
      'Decoding escape sequences and wrappers',
      'Structuring recovered source',
      'Preparing download',
    ],
  },
  {
    id: 'moonsec',
    name: 'MoonSec',
    command: 'msdeobf',
    aliases: ['ms', 'moonsec'],
    steps: [
      'Parsing MoonSec source',
      'Locating dispatcher and bytecode blob',
      'Extracting string pool candidates',
      'Decoding literal wrappers',
      'Structuring recovered source',
      'Preparing download',
    ],
  },
  {
    id: 'luraph',
    name: 'Luraph',
    command: 'luraph',
    aliases: ['lphdeobf'],
    steps: [
      'Parsing Luraph source',
      'Inspecting VM loader structure',
      'Extracting constant pool literals',
      'Decoding literal encodings',
      'Structuring recovered output',
      'Preparing download',
    ],
  },
];

export const DUMPERS = [
  {
    id: 'luraph',
    name: 'Luraph',
    command: 'lph',
    aliases: ['lphdump'],
    steps: [
      'Parsing Luraph sample',
      'Validating Luraph structure',
      'Scanning constant tables',
      'Extracting string and numeric constants',
      'Formatting dump output',
    ],
  },
  {
    id: 'ironbrew1',
    name: 'IronBrew1',
    command: 'ib1',
    aliases: ['ib1dump'],
    steps: [
      'Parsing IronBrew1 sample',
      'Validating IronBrew1 structure',
      'Locating constant array',
      'Extracting string and numeric constants',
      'Formatting dump output',
    ],
  },
  {
    id: 'wynfuscate',
    name: 'wYnFuscate',
    command: 'wyn',
    aliases: ['wyndump', 'wynfuscate'],
    steps: [
      'Parsing wYnFuscate sample',
      'Validating wYnFuscate structure',
      'Unwrapping encoded string chunks',
      'Extracting string and numeric constants',
      'Formatting dump output',
    ],
  },
];

export function findDeobfuscator(query) {
  if (!query) return null;
  const q = String(query).trim().toLowerCase();
  return (
    DEOBFUSCATORS.find(
      (d) =>
        d.id === q ||
        d.name.toLowerCase() === q ||
        d.command.toLowerCase() === q ||
        d.aliases.includes(q)
    ) || null
  );
}

export function findDumper(query) {
  if (!query) return null;
  const q = String(query).trim().toLowerCase();
  return (
    DUMPERS.find(
      (d) =>
        d.id === q ||
        d.name.toLowerCase() === q ||
        d.command.toLowerCase() === q ||
        d.aliases.includes(q)
    ) || null
  );
}

/**
 * Exact error message requested for wrong/missing deobfuscator layer
 * and .get obfuscator validation failures.
 */
export function formatPromNotFoundError(obfuscatorName) {
  const clean = String(obfuscatorName || 'Unknown').trim();
  return `[PROM-102] ${clean} was not found.`;
}

export function formatWrongDumperError(dumperName) {
  const clean = String(dumperName || 'Unknown').trim();
  return `${BOT_NAME} does not think this file is ${clean}.`;
}
