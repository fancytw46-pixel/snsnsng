import fs from 'node:fs';
import path from 'node:path';
import { formatPromNotFoundError, formatWrongDumperError } from '../src/config/constants.js';
import { detectObfuscator } from '../src/core/detector.js';

const samplesRoot = path.resolve('./samples');

function walkFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (/\.(lua|luau|txt)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

if (!fs.existsSync(samplesRoot)) {
  console.log('No ./samples directory found. Running built-in smoke checks...\n');
  const checks = [
    { label: 'Prometheus marker', code: '-- Prometheus\nreturn(function(...) local a={"foo","bar"} for i,v in ipairs({{1,2}}) do while true do end end end)()' },
    { label: 'Luarmor bootstrapper', code: '_bsdata0={4273761988,"abc"}\nsuperflow_bytecode={"\\122\\219"}' },
    { label: 'IronBrew2 marker', code: 'local ByteString="LOL!" local function gBits8() end local function gBits32() end local function Deserialize() end' },
    { label: 'MoonSec marker', code: '-- MoonSec V3\n(function(...) local a="\\104\\101" end)()' },
    { label: 'Luraph marker', code: '--[[ This file was protected using Luraph ]]\nreturn(function(...) local a={} end)()' },
  ];
  for (const c of checks) {
    const r = detectObfuscator(c.code);
    console.log(`${c.label} -> ${r.best ? `${r.best.name} (${r.best.confidencePct})` : 'Unknown'}`);
  }
  console.log('\nSample error strings:');
  console.log(`  Deobf mismatch: ${formatPromNotFoundError('Prometheus')}`);
  console.log(`  Dumper mismatch: ${formatWrongDumperError('Luraph')}`);
  process.exit(0);
}

const files = walkFiles(samplesRoot);
console.log(`Scanning ${files.length} sample files...\n`);
for (const file of files) {
  const rel = path.relative(samplesRoot, file);
  const src = fs.readFileSync(file, 'utf8');
  const res = detectObfuscator(src);
  const label = res.best ? `${res.best.name} (${res.best.confidencePct})` : 'Unrecognized';
  console.log(`${rel.padEnd(55)} => ${label}`);
}
