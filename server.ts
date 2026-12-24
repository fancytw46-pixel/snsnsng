import express from 'express';
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIR = path.resolve(__dirname);
const BOT_DIR = path.resolve(ROOT_DIR, 'bot');
const BOT_ENTRY = path.resolve(BOT_DIR, 'src', 'index.js');
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

const BINARY_EXTENSIONS = new Set(['.webp', '.png', '.jpg', '.jpeg', '.gif', '.ico']);
const FIXED_PREFIX = '.' as const;
const MAX_LOG_LINES = 100;

interface BotFileEntry {
  path: string;
  size: number;
  binary: boolean;
  category: string;
}

interface LogEntry {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  line: string;
}

type LiveStatus = 'stopped' | 'starting' | 'online' | 'error';

class LiveBotController {
  private proc: ChildProcess | null = null;
  private status: LiveStatus = 'stopped';
  private botTag: string | null = null;
  private guildCount: number | null = null;
  private startedAt: number | null = null;
  private lastError: string | null = null;
  private activeToken: string | null = null;
  private logs: LogEntry[] = [];
  private logId = 0;

  private redact(text: string): string {
    let out = text;
    if (this.activeToken && this.activeToken.length >= 12) {
      out = out.split(this.activeToken).join('[REDACTED_TOKEN]');
    }
    return out;
  }

  private pushLog(stream: LogEntry['stream'], rawLine: string) {
    const clean = this.redact(rawLine).trimEnd();
    if (!clean) return;
    this.logs.push({
      id: ++this.logId,
      timestamp: new Date().toISOString(),
      stream,
      line: clean.slice(0, 600),
    });
    if (this.logs.length > MAX_LOG_LINES) {
      this.logs.splice(0, this.logs.length - MAX_LOG_LINES);
    }

    const readyMatch = clean.match(/Logged in as (.+?) \((\d+) guild/i);
    if (readyMatch) {
      this.status = 'online';
      this.botTag = readyMatch[1];
      this.guildCount = Number(readyMatch[2]);
      this.lastError = null;
    }

    if (stream === 'stderr' && /invalid token|disallowed intent|token is missing|error/i.test(clean)) {
      this.lastError = clean.slice(0, 300);
    }
  }

  getSnapshot() {
    const envToken = (process.env.DISCORD_TOKEN || '').trim();
    const hasEnvToken = Boolean(envToken && envToken !== 'your_discord_bot_token_here');
    return {
      status: this.status,
      prefix: FIXED_PREFIX,
      hasEnvToken,
      botTag: this.botTag,
      guildCount: this.guildCount,
      startedAt: this.startedAt ? new Date(this.startedAt).toISOString() : null,
      uptimeSeconds: this.startedAt && this.status === 'online' ? Math.floor((Date.now() - this.startedAt) / 1000) : 0,
      lastError: this.lastError,
      logs: [...this.logs],
    };
  }

  clearLogs() {
    this.logs = [];
  }

  async stop(): Promise<void> {
    const child = this.proc;
    this.proc = null;
    this.activeToken = null;
    this.botTag = null;
    this.guildCount = null;
    this.startedAt = null;
    if (child && !child.killed) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // already exited
          }
          resolve();
        }, 2500);
        child.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        try {
          child.kill('SIGTERM');
        } catch {
          clearTimeout(timer);
          resolve();
        }
      });
    }
    this.status = 'stopped';
    this.pushLog('system', 'Bot stopped.');
  }

  async start(rawToken?: string, useEnvToken?: boolean): Promise<ReturnType<LiveBotController['getSnapshot']>> {
    const chosen = useEnvToken ? (process.env.DISCORD_TOKEN || '').trim() : String(rawToken || '').trim();
    if (!chosen || chosen === 'your_discord_bot_token_here') {
      throw new Error(
        useEnvToken
          ? 'DISCORD_TOKEN environment secret is not configured.'
          : 'Enter a valid Discord bot token before starting.'
      );
    }
    if (/\s/.test(chosen)) {
      throw new Error('Discord bot token cannot contain spaces or newlines.');
    }
    if (!fs.existsSync(BOT_ENTRY)) {
      throw new Error('bot/src/index.js was not found.');
    }

    if (this.proc) {
      await this.stop();
    }

    this.activeToken = chosen;
    this.status = 'starting';
    this.botTag = null;
    this.guildCount = null;
    this.lastError = null;
    this.startedAt = Date.now();
    this.pushLog('system', `Starting ShitVirtualize bot with fixed prefix "${FIXED_PREFIX}"...`);

    const child = spawn(process.execPath, [BOT_ENTRY], {
      cwd: BOT_DIR,
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        DISCORD_TOKEN: chosen,
        BOT_PREFIX: FIXED_PREFIX,
        EMOJI_LOADING: process.env.EMOJI_LOADING || '<a:sv_loading:1585687441833197661>',
        EMOJI_DONE: process.env.EMOJI_DONE || '<a:sv_done:1585687444068630639>',
        DATA_DIR: path.resolve(BOT_DIR, 'data'),
      },
    });

    this.proc = child;

    const handleChunk = (stream: 'stdout' | 'stderr') => {
      let remainder = '';
      return (chunk: Buffer) => {
        const text = remainder + chunk.toString('utf8');
        const parts = text.split(/\r?\n/);
        remainder = parts.pop() || '';
        for (const line of parts) {
          this.pushLog(stream, line);
        }
      };
    };

    child.stdout?.on('data', handleChunk('stdout'));
    child.stderr?.on('data', handleChunk('stderr'));

    child.on('error', (err) => {
      if (this.proc !== child) return;
      this.status = 'error';
      this.lastError = err.message;
      this.pushLog('stderr', `Failed to spawn bot process: ${err.message}`);
      this.proc = null;
      this.activeToken = null;
      this.startedAt = null;
    });

    child.on('exit', (code, signal) => {
      if (this.proc !== child) return;
      this.proc = null;
      this.activeToken = null;
      this.botTag = null;
      this.guildCount = null;
      this.startedAt = null;
      if (code === 0 || signal === 'SIGTERM') {
        this.status = 'stopped';
        this.pushLog('system', 'Bot process exited.');
      } else {
        this.status = 'error';
        if (!this.lastError) {
          this.lastError = `Bot exited with code ${code ?? 'unknown'}${signal ? ` (${signal})` : ''}.`;
        }
        this.pushLog('stderr', this.lastError);
      }
    });

    // Give Discord login a brief moment to catch instant token/intent errors
    await new Promise((r) => setTimeout(r, 900));
    return this.getSnapshot();
  }
}

const liveBot = new LiveBotController();

const shutdownBot = () => {
  void liveBot.stop().finally(() => process.exit(0));
};
process.once('SIGTERM', shutdownBot);
process.once('SIGINT', shutdownBot);

function classifyFile(relPath: string): string {
  if (relPath.startsWith('assets/')) return 'Assets';
  if (relPath.startsWith('scripts/')) return 'Scripts';
  if (relPath.startsWith('runners/')) return 'Runners';
  if (relPath.startsWith('src/core/')) return 'Core Engine';
  if (relPath.startsWith('src/commands/')) return 'Commands';
  if (relPath.startsWith('src/ui/')) return 'Discord UI';
  if (relPath.startsWith('src/config/')) return 'Config';
  if (relPath.startsWith('src/utils/')) return 'Utilities';
  if (relPath.startsWith('src/')) return 'Entry';
  return 'Root';
}

function listBotFiles(dir: string = BOT_DIR, base: string = BOT_DIR): BotFileEntry[] {
  if (!fs.existsSync(dir)) return [];
  const entries: BotFileEntry[] = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (item.name === 'node_modules' || item.name === '.DS_Store' || item.name === 'data') continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) {
      entries.push(...listBotFiles(full, base));
    } else if (item.isFile()) {
      const rel = path.relative(base, full).replace(/\\/g, '/');
      const stat = fs.statSync(full);
      const ext = path.extname(item.name).toLowerCase();
      entries.push({
        path: rel,
        size: stat.size,
        binary: BINARY_EXTENSIONS.has(ext),
        category: classifyFile(rel),
      });
    }
  }
  entries.sort((a, b) => a.path.localeCompare(b.path));
  return entries;
}

function resolveSafeBotPath(relPath: string): string | null {
  if (!relPath || relPath.includes('\0')) return null;
  const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(BOT_DIR, normalized);
  if (resolved !== BOT_DIR && !resolved.startsWith(`${BOT_DIR}${path.sep}`)) {
    return null;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return resolved;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/bot/status', (_req, res) => {
    res.json(liveBot.getSnapshot());
  });

  app.post('/api/bot/start', async (req, res) => {
    try {
      const token = typeof req.body?.token === 'string' ? req.body.token : '';
      const useEnvToken = Boolean(req.body?.useEnvToken);
      const snap = await liveBot.start(token, useEnvToken);
      res.json(snap);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Failed to start Discord bot.',
      });
    }
  });

  app.post('/api/bot/stop', async (_req, res) => {
    await liveBot.stop();
    res.json(liveBot.getSnapshot());
  });

  app.post('/api/bot/logs/clear', (_req, res) => {
    liveBot.clearLogs();
    res.json(liveBot.getSnapshot());
  });

  app.get('/api/bot-manifest', (_req, res) => {
    const files = listBotFiles();
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    res.json({
      archiveName: 'shitvirtualize-discord-bot.zip',
      rootFolder: 'shitvirtualize-bot',
      fileCount: files.length,
      totalBytes,
      files,
    });
  });

  app.get('/api/bot-file', (req, res) => {
    const rel = String(req.query.path || '');
    const safePath = resolveSafeBotPath(rel);
    if (!safePath) {
      res.status(404).json({ error: 'File not found.' });
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    if (BINARY_EXTENSIONS.has(ext)) {
      res.setHeader('Content-Type', ext === '.webp' ? 'image/webp' : 'application/octet-stream');
      res.sendFile(safePath);
      return;
    }
    const content = fs.readFileSync(safePath, 'utf8');
    const stat = fs.statSync(safePath);
    res.json({
      path: rel.replace(/\\/g, '/').replace(/^\/+/, ''),
      size: stat.size,
      lines: content.split(/\r?\n/).length,
      content,
    });
  });

  app.get('/api/download-bot.zip', async (_req, res) => {
    try {
      const files = listBotFiles();
      const zip = new JSZip();
      const root = zip.folder('shitvirtualize-bot');
      if (!root) {
        res.status(500).json({ error: 'Could not initialize archive.' });
        return;
      }

      for (const file of files) {
        const full = resolveSafeBotPath(file.path);
        if (!full) continue;
        root.file(file.path, fs.readFileSync(full));
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="shitvirtualize-discord-bot.zip"');
      res.setHeader('Content-Length', String(buffer.byteLength));
      res.setHeader('Cache-Control', 'no-store');
      res.end(buffer);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to package bot archive.',
      });
    }
  });

  if (isProd) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ShitVirtualize bot launcher running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
