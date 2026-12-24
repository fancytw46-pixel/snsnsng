import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Optional subprocess adapter for verified external VM devirtualizers
 * or dynamic constant dumpers. Disabled by default (ENABLE_EXTERNAL_RUNNERS=false).
 *
 * Expected runner file location:
 *   ${RUNNERS_DIR}/${mode}_${id}.(js|py|lua)
 * Example:
 *   ./runners/deobf_prometheus.lua
 *   ./runners/dump_luraph.py
 */
function resolveRunnerScript(mode, id) {
  if (String(process.env.ENABLE_EXTERNAL_RUNNERS || '').toLowerCase() !== 'true') {
    return null;
  }
  const runnersDir = path.resolve(process.env.RUNNERS_DIR || './runners');
  const candidates = [
    { ext: '.js', bin: process.execPath },
    { ext: '.py', bin: process.env.PYTHON_BIN || 'python3' },
    { ext: '.lua', bin: process.env.LUA_BIN || 'lua' },
  ];
  for (const c of candidates) {
    const file = path.join(runnersDir, `${mode}_${id}${c.ext}`);
    if (fs.existsSync(file)) {
      return { file, bin: c.bin };
    }
  }
  return null;
}

export async function runExternalAdapter(mode, id, source) {
  const found = resolveRunnerScript(mode, id);
  if (!found) return null;

  const timeoutMs = Number(process.env.RUNNER_TIMEOUT_MS) || 25000;
  const maxOutBytes = Number(process.env.MAX_INPUT_BYTES) || 4 * 1024 * 1024;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sv-run-'));
  const inputPath = path.join(tmpDir, 'input.lua');
  const outputPath = path.join(tmpDir, 'output.lua');

  fs.writeFileSync(inputPath, String(source || ''), 'utf8');

  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(found.bin, [found.file, inputPath, outputPath], {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { PATH: process.env.PATH || '' },
      });

      let stderr = '';
      let stdout = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          child.kill('SIGKILL');
          reject(new Error(`External runner timed out after ${timeoutMs}ms.`));
        }
      }, timeoutMs);

      child.stdout.on('data', (chunk) => {
        if (stdout.length < maxOutBytes) stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 16384) stderr += chunk.toString('utf8');
      });

      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(err);
        }
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(stderr.trim() || `External runner exited with code ${code}.`));
          return;
        }
        const out = fs.existsSync(outputPath) ? fs.readFileSync(outputPath, 'utf8') : stdout;
        resolve({ output: out, stderr: stderr.trim() });
      });
    });

    return result;
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
