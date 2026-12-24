import fs from 'node:fs';
import path from 'node:path';

/**
 * Downloads the exact sample folders from terrorlua/obfuscator-samples
 * into ./samples/ so you can verify detection signatures locally with
 * `npm run test:detect`.
 */
const OWNER = 'terrorlua';
const REPO = 'obfuscator-samples';
const BRANCH = 'main';

const FOLDERS = [
  'Prometheus',
  'MoonVeil/v1.4.5',
  'LuaObfuscator/ChaoticGood',
  'LuaObfuscator/ChaoticEvil',
  'IronBrew2',
  'MoonSec/V3',
  'MoonSec/V2',
  'Luraph/v14.9',
  'Luraph/v14.8',
  'Luraph/v14.7',
  'Ironbrew1',
  'wYnFuscate',
];

const OUT_ROOT = path.resolve('./samples');

async function fetchFolder(folderPath) {
  const apiUrl = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${folderPath}?ref=${BRANCH}`;
  const res = await fetch(apiUrl, {
    headers: { 'User-Agent': 'ShitVirtualize-SampleFetcher/1.0' },
  });
  if (!res.ok) {
    console.warn(`Skipped ${folderPath}: HTTP ${res.status}`);
    return;
  }
  const items = await res.json();
  if (!Array.isArray(items)) return;

  const targetDir = path.join(OUT_ROOT, folderPath);
  fs.mkdirSync(targetDir, { recursive: true });

  for (const item of items) {
    if (item.type === 'dir') {
      await fetchFolder(item.path);
    } else if (item.type === 'file' && item.download_url) {
      const fileRes = await fetch(item.download_url);
      if (!fileRes.ok) continue;
      const content = Buffer.from(await fileRes.arrayBuffer());
      fs.writeFileSync(path.join(OUT_ROOT, item.path), content);
      console.log(`Saved ${item.path} (${content.byteLength} bytes)`);
    }
  }
}

for (const folder of FOLDERS) {
  console.log(`\nFetching ${folder}...`);
  await fetchFolder(folder);
}
console.log('\nDone. Run `npm run test:detect` to inspect detector matches.');
