import { useCallback, useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, Play, Square, Trash2 } from 'lucide-react';
import type { LiveBotStatus } from '../types';

const EMPTY_STATUS: LiveBotStatus = {
  status: 'stopped',
  prefix: '.',
  hasEnvToken: false,
  botTag: null,
  guildCount: null,
  startedAt: null,
  uptimeSeconds: 0,
  lastError: null,
  logs: [],
};

function formatUptime(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

export function LiveBotControl() {
  const [bot, setBot] = useState<LiveBotStatus>(EMPTY_STATUS);
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [useEnvToken, setUseEnvToken] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logBoxRef = useRef<HTMLDivElement | null>(null);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/bot/status');
      if (!res.ok) return;
      const data = (await res.json()) as LiveBotStatus;
      setBot(data);
    } catch {
      // ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const timer = window.setInterval(() => {
      void fetchStatus();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [fetchStatus]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [bot.logs.length]);

  const handleStart = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/bot/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(useEnvToken ? { useEnvToken: true } : { token }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not start bot.');
      }
      setBot(data as LiveBotStatus);
      setToken('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start bot.');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/bot/stop', { method: 'POST' });
      const data = (await res.json()) as LiveBotStatus;
      setBot(data);
    } catch {
      setError('Failed to stop bot.');
    } finally {
      setBusy(false);
    }
  };

  const handleClearLogs = async () => {
    try {
      const res = await fetch('/api/bot/logs/clear', { method: 'POST' });
      if (res.ok) {
        setBot((await res.json()) as LiveBotStatus);
      }
    } catch {
      // ignore
    }
  };

  const isRunning = bot.status === 'online' || bot.status === 'starting';

  const statusColor =
    bot.status === 'online'
      ? 'text-[#57F287]'
      : bot.status === 'starting'
      ? 'text-[#5865F2]'
      : bot.status === 'error'
      ? 'text-[#ED4245]'
      : 'text-[#8A94A8]';

  const statusLabel =
    bot.status === 'online'
      ? 'Online'
      : bot.status === 'starting'
      ? 'Starting...'
      : bot.status === 'error'
      ? 'Error'
      : 'Offline';

  return (
    <div className="border border-[#252A38] bg-[#161923] rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-[#252A38] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {bot.status === 'starting' ? (
            <img
              src="/assets/aistudio/1530485612354998293_1cb9e52e.webp"
              alt="Starting"
              referrerPolicy="no-referrer"
              className="w-5 h-5 object-contain shrink-0"
            />
          ) : bot.status === 'online' ? (
            <img
              src="/assets/aistudio/1530485613856423988-1_77f0b514.webp"
              alt="Online"
              referrerPolicy="no-referrer"
              className="w-5 h-5 object-contain shrink-0"
            />
          ) : (
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                bot.status === 'error' ? 'bg-[#ED4245]' : 'bg-[#4E576B]'
              }`}
            />
          )}
          <div>
            <div className="text-sm font-semibold text-white">Live Bot Runner</div>
            <div className="text-xs text-[#8A94A8]">
              {bot.botTag
                ? `${bot.botTag} · ${bot.guildCount ?? 0} server(s) · uptime ${formatUptime(bot.uptimeSeconds)}`
                : 'Runs bot/src/index.js directly with fixed prefix "."'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="font-mono bg-[#0C0E14] border border-[#222736] text-[#D8DEE9] px-2.5 py-1 rounded-md">
            Prefix: <strong className="text-white">.</strong>
          </span>
          <span className={`font-semibold ${statusColor}`}>{statusLabel}</span>
        </div>
      </div>

      <div className="p-5 flex flex-col gap-4">
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="discord-bot-token" className="text-xs font-medium text-[#C9D1E0]">
              Discord Bot Token
            </label>
            <div className="relative">
              <input
                id="discord-bot-token"
                type={showToken ? 'text' : 'password'}
                value={token}
                onChange={(e) => setToken(e.target.value)}
                disabled={useEnvToken || busy}
                autoComplete="off"
                spellCheck={false}
                placeholder={
                  useEnvToken
                    ? 'Using server DISCORD_TOKEN secret'
                    : 'Paste your Discord bot token...'
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isRunning && !busy) {
                    void handleStart();
                  }
                }}
                className="w-full bg-[#0C0E14] border border-[#252A38] focus:border-[#5865F2] rounded-lg px-3.5 py-2.5 pr-10 text-sm font-mono text-white placeholder:text-[#5B6478] focus:outline-none disabled:opacity-50"
              />
              <button
                type="button"
                onClick={() => setShowToken((v) => !v)}
                aria-label={showToken ? 'Hide token' : 'Show token'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#7B859A] hover:text-white transition-colors cursor-pointer"
              >
                {showToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {!isRunning ? (
              <button
                type="button"
                onClick={handleStart}
                disabled={busy || (!useEnvToken && !token.trim())}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#5865F2] hover:bg-[#4752C4] disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4" />
                {busy ? 'Starting...' : 'Start Bot'}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStop}
                disabled={busy}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#ED4245] hover:bg-[#C93437] disabled:opacity-50 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                {busy ? 'Stopping...' : 'Stop Bot'}
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#8A94A8]">
          <span>
            Token is kept in memory for the running process only and redacted from logs. Prefix is locked to{' '}
            <code className="font-mono text-[#D8DEE9]">.</code>.
          </span>
          {bot.hasEnvToken && (
            <label className="inline-flex items-center gap-2 text-[#C9D1E0] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useEnvToken}
                onChange={(e) => setUseEnvToken(e.target.checked)}
                className="rounded border-[#252A38] bg-[#0C0E14] text-[#5865F2]"
              />
              Use server DISCORD_TOKEN
            </label>
          )}
        </div>

        {(error || bot.lastError) && (
          <div className="bg-[#ED4245]/10 border border-[#ED4245]/40 rounded-lg px-3.5 py-2.5 text-xs text-[#F5B7B8] font-mono break-words">
            {error || bot.lastError}
          </div>
        )}

        <div className="border border-[#222736] bg-[#0C0E14] rounded-lg overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#1E2230] flex items-center justify-between text-[11px] text-[#8A94A8]">
            <span>Bot Console</span>
            <button
              type="button"
              onClick={handleClearLogs}
              className="inline-flex items-center gap-1 hover:text-white transition-colors cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Clear
            </button>
          </div>
          <div
            ref={logBoxRef}
            className="h-44 overflow-y-auto px-3.5 py-2.5 font-mono text-xs leading-relaxed flex flex-col gap-1"
          >
            {bot.logs.length === 0 ? (
              <span className="text-[#5B6478]">
                Paste your Discord bot token and click Start Bot to bring ShitVirtualize online with prefix &quot;.&quot;.
              </span>
            ) : (
              bot.logs.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.stream === 'stderr'
                      ? 'text-[#F28B8C] break-words'
                      : entry.stream === 'system'
                      ? 'text-[#8FA2FF] break-words'
                      : 'text-[#D2D8E4] break-words'
                  }
                >
                  <span className="text-[#5B6478] mr-2 select-none">
                    {new Date(entry.timestamp).toLocaleTimeString([], { hour12: false })}
                  </span>
                  {entry.line}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
