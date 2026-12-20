import React from 'react';
import {
  Cog,
  Cpu,
  Download,
  FileText,
  Flame,
  FlaskConical,
  KeyRound,
  Lock,
  Moon,
  Orbit,
  Puzzle,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  DEOBF_PROCESS_STAGES,
  type BotEmoteConfig,
  type ObfuscatorHint,
} from '../types/deobfuscator';

export function resolveClientEmoteUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const emotelyPage =
    /^https?:\/\/(?:www\.)?emotely\.bot\/media\/([a-f0-9]{16,128})(?:\/|\?.*|#.*)?$/i.exec(trimmed);
  if (emotelyPage) {
    return `/api/emotes/image?id=${emotelyPage[1].toLowerCase()}`;
  }
  const emotelyCdn =
    /^https?:\/\/media\.emotely\.bot\/emote\/([a-f0-9]{16,128})\.(webp|gif|png)(?:\?.*|#.*)?$/i.exec(trimmed);
  if (emotelyCdn) {
    return `/api/emotes/image?id=${emotelyCdn[1].toLowerCase()}`;
  }
  const localProxy = /^\/api\/emotes\/image\?id=([a-f0-9]{16,128})$/i.exec(trimmed);
  if (localProxy) {
    return `/api/emotes/image?id=${localProxy[1].toLowerCase()}`;
  }
  const customDiscord = /^<(a?):([a-zA-Z0-9_~]+):(\d{15,22})>$/.exec(trimmed);
  if (customDiscord) {
    const ext = customDiscord[1] === 'a' ? 'gif' : 'webp';
    return `https://cdn.discordapp.com/emojis/${customDiscord[3]}.${ext}?size=64&quality=lossless`;
  }
  if (/^https?:\/\/.+\.(png|webp|gif|jpe?g)(?:\?.*)?$/i.test(trimmed)) {
    return trimmed;
  }
  return null;
}

export const EmoteIcon: React.FC<{
  value?: string | null;
  fallback: React.ReactNode;
  className?: string;
  alt?: string;
}> = ({ value, fallback, className = 'w-4 h-4', alt = 'icon' }) => {
  const [failedUrl, setFailedUrl] = React.useState<string | null>(null);
  const raw = typeof value === 'string' ? value.trim() : '';
  const url = resolveClientEmoteUrl(raw);

  if (url && failedUrl !== url) {
    return (
      <img
        src={url}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(url)}
        className={`object-contain shrink-0 rounded-[2px] ${className}`}
      />
    );
  }

  if (raw && !url && !/^https?:\/\//i.test(raw) && !/^<a?:/.test(raw)) {
    return (
      <span
        className={`inline-flex items-center justify-center leading-none shrink-0 text-[1.05em] ${className}`}
        aria-hidden="true"
      >
        {raw}
      </span>
    );
  }

  return <>{fallback}</>;
};

export const DoneBadgeIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="10" fill="#14532d" fillOpacity="0.65" stroke="#22c55e" strokeWidth="2" />
    <path
      d="M7.5 12.4l3 3 6-6.2"
      stroke="#22c55e"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const StepCheckIcon: React.FC<{ className?: string }> = ({
  className = 'w-4 h-4',
}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    className={`shrink-0 ${className}`}
    aria-hidden="true"
  >
    <path
      d="M5.5 12.5l4.5 4.5 8.5-9"
      stroke="#34d399"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ProcessSpinnerIcon: React.FC<{ className?: string }> = ({
  className = 'w-5 h-5',
}) => {
  const dots = Array.from({ length: 10 }, (_, idx) => {
    const angle = (idx * 36 * Math.PI) / 180;
    const cx = 12 + Math.cos(angle - Math.PI / 2) * 8.2;
    const cy = 12 + Math.sin(angle - Math.PI / 2) * 8.2;
    const opacity = Number((0.18 + (idx / 9) * 0.82).toFixed(2));
    return { idx, cx: Number(cx.toFixed(2)), cy: Number(cy.toFixed(2)), opacity };
  });

  return (
    <svg
      viewBox="0 0 24 24"
      className={`shrink-0 animate-[spin_1.1s_linear_infinite] ${className}`}
      aria-hidden="true"
    >
      {dots.map((dot) => (
        <circle
          key={dot.idx}
          cx={dot.cx}
          cy={dot.cy}
          r="1.95"
          fill="#e2e8f0"
          fillOpacity={dot.opacity}
        />
      ))}
    </svg>
  );
};

export const ObfuscatorIcon: React.FC<{
  id: ObfuscatorHint | 'prompt';
  className?: string;
}> = ({ id, className = 'w-3.5 h-3.5' }) => {
  switch (id) {
    case 'auto':
      return <Sparkles className={`shrink-0 ${className}`} />;
    case 'WeAreDevs':
      return <Shield className={`shrink-0 ${className}`} />;
    case 'Prometheus':
      return <Flame className={`shrink-0 ${className}`} />;
    case 'MoonVeil-1.4.5':
    case 'MoonVeil-2.0.26':
      return <Moon className={`shrink-0 ${className}`} />;
    case 'MoonSec-V2':
      return <Lock className={`shrink-0 ${className}`} />;
    case 'MoonSec-V3':
      return <KeyRound className={`shrink-0 ${className}`} />;
    case 'PSU-4.5':
      return <Zap className={`shrink-0 ${className}`} />;
    case 'PSU-5.0':
      return <Cog className={`shrink-0 ${className}`} />;
    case 'Luraph':
      return <Puzzle className={`shrink-0 ${className}`} />;
    case 'IronBrew2':
      return <FlaskConical className={`shrink-0 ${className}`} />;
    case 'LuaObfuscator':
      return <Orbit className={`shrink-0 ${className}`} />;
    case 'prompt':
    default:
      return <Cpu className={`shrink-0 ${className}`} />;
  }
};

export function formatShortObfName(
  rawName?: string,
  hint?: ObfuscatorHint
): string {
  if (hint && hint !== 'auto') {
    if (hint.startsWith('MoonVeil')) return 'MoonVeil';
    if (hint.startsWith('MoonSec')) return 'MoonSec';
    if (hint.startsWith('PSU')) return 'PSU';
    return hint;
  }
  const source = (rawName || '').trim();
  if (!source) return 'Lua';
  if (/moonveil/i.test(source)) return 'MoonVeil';
  if (/moonsec/i.test(source)) return 'MoonSec';
  if (/wearedevs/i.test(source)) return 'WeAreDevs';
  if (/prometheus/i.test(source)) return 'Prometheus';
  if (/ironbrew/i.test(source)) return 'IronBrew2';
  if (/luaobfuscator/i.test(source)) return 'LuaObfuscator';
  if (/luraph/i.test(source)) return 'Luraph';
  if (/psu/i.test(source)) return 'PSU';
  return source.replace(/\s*\(.*?\)\s*/g, '').trim() || 'Lua';
}

export function extractPreviewSnippet(code: string, maxLines = 5): {
  preview: string;
  totalLines: number;
  remainingLines: number;
} {
  const normalized = (code || '').replace(/\r\n/g, '\n').trimEnd();
  if (!normalized) {
    return { preview: '-- Empty output', totalLines: 0, remainingLines: 0 };
  }
  const allLines = normalized.split('\n');
  const shown = allLines.slice(0, maxLines);
  const remainingLines = Math.max(allLines.length - shown.length, 0);
  return {
    preview: shown.join('\n'),
    totalLines: allLines.length,
    remainingLines,
  };
}

export function formatKB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0.0 KB';
  return `${(bytes / 1024).toFixed(bytes >= 10_240 ? 2 : 1)} KB`;
}

export const DiscordProcessCard: React.FC<{
  obfuscatorLabel: string;
  stageIndex: number;
  inputBytes: number;
  elapsedSeconds: number;
  emotes?: BotEmoteConfig;
  className?: string;
}> = ({
  obfuscatorLabel,
  stageIndex,
  inputBytes,
  elapsedSeconds,
  emotes,
  className = '',
}) => {
  const clampedStage = Math.max(
    0,
    Math.min(stageIndex, DEOBF_PROCESS_STAGES.length - 1)
  );
  const loadingRaw = emotes?.loadingIcon;
  const stepDoneRaw = emotes?.stepDoneIcon;
  const pendingRaw = emotes?.pendingIcon;

  return (
    <div
      className={`rounded-lg bg-[#2b2d31] border border-[#383a40] border-l-4 border-l-slate-500 p-4 text-slate-100 shadow-sm ${className}`}
    >
      <div className="flex items-center gap-2.5">
        <EmoteIcon
          value={loadingRaw}
          alt="processing"
          className="w-5 h-5"
          fallback={<ProcessSpinnerIcon className="w-5 h-5" />}
        />
        <h3 className="text-base font-bold tracking-tight text-white">
          Running {obfuscatorLabel}
        </h3>
      </div>

      <p className="text-sm text-slate-200 mt-1.5">Working on your sample.</p>

      <div className="border-t border-[#3f4147] my-3" />

      <div className="space-y-1.5 text-sm">
        {DEOBF_PROCESS_STAGES.map((stage, idx) => {
          const isDone = idx < clampedStage;
          const isActive = idx === clampedStage;

          if (isActive) {
            return (
              <div
                key={stage}
                className="flex items-center gap-2.5 font-semibold text-white"
              >
                <EmoteIcon
                  value={loadingRaw}
                  alt="active"
                  className="w-4 h-4"
                  fallback={<ProcessSpinnerIcon className="w-4 h-4" />}
                />
                <span>{stage}</span>
              </div>
            );
          }

          if (isDone) {
            return (
              <div
                key={stage}
                className="flex items-center gap-2.5 text-emerald-300/90"
              >
                <EmoteIcon
                  value={stepDoneRaw === '✓' ? '' : stepDoneRaw}
                  alt="step done"
                  className="w-4 h-4"
                  fallback={<StepCheckIcon className="w-4 h-4" />}
                />
                <span>{stage}</span>
              </div>
            );
          }

          return (
            <div
              key={stage}
              className="flex items-center gap-2.5 text-slate-400 pl-0.5"
            >
              <EmoteIcon
                value={pendingRaw}
                alt="pending"
                className="w-3.5 h-3.5"
                fallback={
                  <span
                    className="inline-block w-1.5 h-1.5 border border-slate-500 rounded-[1px] ml-1 mr-0.5 shrink-0"
                    aria-hidden="true"
                  />
                }
              />
              <span>{stage}</span>
            </div>
          );
        })}
      </div>

      <div className="mt-4 text-xs text-slate-400 font-mono tabular-nums">
        {formatKB(inputBytes)} input • {elapsedSeconds.toFixed(1)}s elapsed
      </div>
    </div>
  );
};

export const DiscordDoneCard: React.FC<{
  obfuscatorLabel: string;
  code: string;
  durationMs: number;
  attachmentName?: string;
  attachmentBytes?: number;
  emotes?: BotEmoteConfig;
  onDownload?: () => void;
  onViewFullSource?: () => void;
  className?: string;
}> = ({
  obfuscatorLabel,
  code,
  durationMs,
  attachmentName = 'deobfuscated.lua',
  attachmentBytes,
  emotes,
  onDownload,
  onViewFullSource,
  className = '',
}) => {
  const { preview, remainingLines } = extractPreviewSnippet(code, 5);
  const bytes =
    attachmentBytes !== undefined
      ? attachmentBytes
      : new Blob([code || '']).size;
  const seconds = (Math.max(durationMs, 0) / 1000).toFixed(4);
  const doneRaw = emotes?.doneIcon;

  return (
    <div
      className={`rounded-lg bg-[#2b2d31] border border-[#383a40] border-l-4 border-l-emerald-500 p-4 text-slate-100 shadow-sm ${className}`}
    >
      <div className="flex items-center gap-2.5">
        <EmoteIcon
          value={doneRaw}
          alt="done"
          className="w-5 h-5"
          fallback={<DoneBadgeIcon className="w-5 h-5" />}
        />
        <h3 className="text-base font-bold tracking-tight text-white">
          {obfuscatorLabel} Deobfuscated!
        </h3>
      </div>

      <div className="mt-3">
        <div className="text-xs font-semibold text-slate-100 mb-1.5">
          Preview (first 5 lines):
        </div>
        <div className="rounded-md bg-[#1e1f22] border border-[#313338] px-3 py-2.5 font-mono text-xs leading-5 text-slate-200 overflow-x-auto">
          <pre className="whitespace-pre-wrap break-words">{preview}</pre>
          {remainingLines > 0 && (
            <div className="mt-2.5 text-slate-300">
              ... and {remainingLines.toLocaleString()} more!
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[#3f4147] my-3" />

      <div className="text-xs text-slate-400">
        This file was generated in{' '}
        <span className="font-mono tabular-nums text-slate-300">{seconds}s</span>
        {' '}· The Devirtualizer
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-md bg-[#1e1f22] border border-[#313338] px-3 py-2.5">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded bg-[#2b2d31] border border-[#3f4147] flex items-center justify-center shrink-0">
            <FileText className="w-5 h-5 text-slate-300" />
          </div>
          <div className="min-w-0">
            <button
              type="button"
              onClick={onViewFullSource || onDownload}
              className="text-sm font-medium text-sky-400 hover:underline truncate block cursor-pointer"
            >
              {attachmentName}
            </button>
            <div className="text-[11px] font-mono tabular-nums text-slate-400">
              {formatKB(bytes)}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onViewFullSource && (
            <button
              type="button"
              onClick={onViewFullSource}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#2b2d31] hover:bg-[#383a40] border border-[#3f4147] rounded transition-colors cursor-pointer whitespace-nowrap"
            >
              Open Full Source
            </button>
          )}
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              aria-label={`Download ${attachmentName}`}
              className="p-2 text-slate-300 hover:text-white hover:bg-[#2b2d31] rounded transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
