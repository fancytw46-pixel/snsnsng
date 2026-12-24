import { useEffect, useState } from 'react';
import { Check, Copy, Download, Play } from 'lucide-react';
import { BotPreview } from './components/BotPreview';
import { FileBrowser } from './components/FileBrowser';
import { LiveBotControl } from './components/LiveBotControl';
import type { BotManifest } from './types';
import { formatBytes } from './types';

const DEOBFUSCATORS = [
  { name: 'Prometheus', command: '.promdeobf', mode: 'Auto-detect & button' },
  { name: 'MoonVeil', command: '.moonveil', mode: 'Auto-detect & button' },
  { name: 'LuaObfuscator', command: '.luaobf', mode: 'Auto-detect & button' },
  { name: 'IronBrew2', command: '.ibdeobf', mode: 'Auto-detect & button' },
  { name: 'MoonSec', command: '.msdeobf', mode: 'Auto-detect & button' },
  { name: 'Luraph', command: '.deobf', mode: 'Auto-detect & button' },
];

const DUMPERS = [
  { name: 'Luraph', command: '.lph' },
  { name: 'IronBrew1', command: '.ib1' },
  { name: 'wYnFuscate', command: '.wyn' },
];

const SETUP_STEPS = [
  { label: 'Install bot dependencies', cmd: 'npm install' },
  { label: 'Create environment file', cmd: 'cp .env.example .env' },
  { label: 'Upload bundled animated emojis', cmd: 'npm run upload-emojis' },
  { label: 'Run local detector smoke check', cmd: 'npm run test:detect' },
  { label: 'Start the Discord bot', cmd: 'npm start' },
];

export default function App() {
  const [manifest, setManifest] = useState<BotManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/bot-manifest')
      .then(async (res) => {
        if (!res.ok) throw new Error('Failed to load bot package manifest.');
        return res.json() as Promise<BotManifest>;
      })
      .then((data) => {
        setManifest(data);
        setLoading(false);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to reach server.');
        setLoading(false);
      });
  }, []);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/api/download-bot.zip');
      if (!res.ok) throw new Error('Archive download failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = manifest?.archiveName || 'shitvirtualize-discord-bot.zip';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download ZIP archive. Please retry.');
    } finally {
      setDownloading(false);
    }
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      window.setTimeout(() => setCopiedCmd(null), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <div className="min-h-screen bg-[#0F1117] text-[#F1F3F5] flex flex-col">
      <header className="sticky top-0 z-20 bg-[#0F1117]/95 backdrop-blur border-b border-[#1E2230]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#live-bot"
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ShitVirtualize
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm text-[#9AA3B5]">
            <a href="#live-bot" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Live Bot
            </a>
            <a href="#commands" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Commands
            </a>
            <a href="#files" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Files
            </a>
            <a href="#setup" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
              Emojis &amp; Setup
            </a>
          </nav>

          <a
            href="#live-bot"
            className="px-4 py-2 text-xs font-semibold text-white bg-[#5865F2] hover:bg-[#4752C4] rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <Play className="w-3.5 h-3.5" />
            Live Bot
          </a>
        </div>
      </header>

      <main className="flex-1 max-w-[1200px] w-full mx-auto px-6 py-12 flex flex-col gap-14">
        {/* Live Bot Launcher + Preview */}
        <section id="live-bot" className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-10 items-stretch">
          <div className="flex flex-col justify-center gap-6">
            <h1
              className="text-[clamp(2.2rem,4vw,3.2rem)] font-bold tracking-tight leading-[1.1] text-white"
              style={{ fontFamily: 'var(--font-display)', textWrap: 'balance' }}
            >
              ShitVirtualize Live Discord Bot
            </h1>

            <p className="text-base text-[#A9B2C3] leading-relaxed max-w-[58ch]">
              Paste your Discord bot token below and start the live bot directly from this web panel.
              Prefix is fixed to <code className="font-mono text-white">.</code> with the bundled
              deobfuscator engine inside <code className="font-mono text-[#D8DEE9]">bot/src/core/deobfuscator.js</code>.
            </p>

            <LiveBotControl />

            <div className="pt-2 border-t border-[#1E2230] flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#8A94A8] tabular-nums">
              <span>Prefix: . (fixed)</span>
              <span aria-hidden="true">·</span>
              <span>discord.js v14 Components V2</span>
              <span aria-hidden="true">·</span>
              <span>{manifest ? `${manifest.fileCount} files` : 'Loading manifest...'}</span>
              {manifest && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{formatBytes(manifest.totalBytes)} unpacked</span>
                </>
              )}
            </div>
          </div>

          <BotPreview />
        </section>

        {/* Supported Names & Exact Errors */}
        <section id="commands" className="flex flex-col gap-6 pt-6 border-t border-[#1E2230]">
          <div className="flex flex-col gap-1.5">
            <h2
              className="text-2xl font-bold tracking-tight text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Supported obfuscators &amp; errors
            </h2>
            <p className="text-sm text-[#9AA3B5] max-w-[65ch]">
              Buttons, help tabs, and error responses show only obfuscator names without version numbers.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="border border-[#252A38] bg-[#161923] rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-[#252A38] text-xs font-semibold text-[#C9D1E0]">
                Deobfuscators
              </div>
              <div className="divide-y divide-[#1E2230]">
                {DEOBFUSCATORS.map((item) => (
                  <div
                    key={item.name}
                    className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                  >
                    <span className="font-medium text-white">{item.name}</span>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="font-mono text-[#9AA3B5]">{item.command}</span>
                      <span className="text-[#6E778B]">{item.mode}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-6">
              <div className="border border-[#252A38] bg-[#161923] rounded-xl overflow-hidden">
                <div className="px-5 py-3 border-b border-[#252A38] text-xs font-semibold text-[#C9D1E0]">
                  Constant dumpers
                </div>
                <div className="divide-y divide-[#1E2230]">
                  {DUMPERS.map((item) => (
                    <div
                      key={item.name}
                      className="px-5 py-3 flex items-center justify-between gap-4 text-sm"
                    >
                      <span className="font-medium text-white">{item.name}</span>
                      <span className="font-mono text-xs text-[#9AA3B5]">{item.command}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="border border-[#252A38] bg-[#161923] rounded-xl p-5 flex flex-col gap-3">
                <div className="text-xs font-semibold text-[#C9D1E0]">Mismatch error responses</div>
                <div className="flex flex-col gap-2 text-xs font-mono text-[#D8DEE9]">
                  <div className="bg-[#0C0E14] border border-[#222736] rounded-md px-3 py-2">
                    [PROM-102] &lt;Obfuscator Name&gt; was not found.
                  </div>
                  <div className="bg-[#0C0E14] border border-[#222736] rounded-md px-3 py-2">
                    ShitVirtualize does not think this file is &lt;Dumper Name&gt;.
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Live File Browser */}
        <section id="files" className="flex flex-col gap-6 pt-6 border-t border-[#1E2230]">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <h2
                className="text-2xl font-bold tracking-tight text-white"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Bot files in archive
              </h2>
              <p className="text-sm text-[#9AA3B5]">
                Inspect every source file, script, and bundled animated emoji included in{' '}
                <span className="font-mono text-[#D8DEE9]">shitvirtualize-discord-bot.zip</span>.
              </p>
            </div>

            <button
              type="button"
              onClick={handleDownload}
              disabled={downloading}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#222738] hover:bg-[#2C3349] border border-[#323A52] rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download All Files (.zip)
            </button>
          </div>

          <FileBrowser
            files={manifest?.files || []}
            loading={loading}
            error={error}
          />
        </section>

        {/* Bundled Emojis & Setup */}
        <section id="setup" className="grid grid-cols-1 lg:grid-cols-2 gap-8 pt-6 border-t border-[#1E2230]">
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <h2
                className="text-2xl font-bold tracking-tight text-white"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Bundled emojis
              </h2>
              <p className="text-sm text-[#9AA3B5]">
                Both animated WebP emojis are packaged under <span className="font-mono text-[#D8DEE9]">assets/emojis/</span> and uploaded by{' '}
                <span className="font-mono text-[#D8DEE9]">npm run upload-emojis</span>.
              </p>
            </div>

            <div className="border border-[#252A38] bg-[#161923] rounded-xl divide-y divide-[#1E2230]">
              <div className="p-4 flex items-center gap-4">
                <div className="w-14 h-14 rounded-lg bg-[#0F1117] border border-[#252A38] flex items-center justify-center shrink-0">
                  <img
                    src="/assets/aistudio/1530485612354998293_1cb9e52e.webp"
                    alt="sv_loading animated emoji"
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 object-contain"
                  />
                </div>
                <div className="min-w-0 flex flex-col gap-1">
                  <span className="font-mono text-sm font-medium text-white">sv_loading.webp</span>
                  <span className="font-mono text-xs text-[#8A94A8] truncate">
                    &lt;a:sv_loading:1585687441833197661&gt;
                  </span>
                </div>
              </div>

              <div className="p-4 flex items-center gap-4">
                <div className="w-14 h-14 rounded-lg bg-[#0F1117] border border-[#252A38] flex items-center justify-center shrink-0">
                  <img
                    src="/assets/aistudio/1530485613856423988-1_77f0b514.webp"
                    alt="sv_done animated emoji"
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 object-contain"
                  />
                </div>
                <div className="min-w-0 flex flex-col gap-1">
                  <span className="font-mono text-sm font-medium text-white">sv_done.webp</span>
                  <span className="font-mono text-xs text-[#8A94A8] truncate">
                    &lt;a:sv_done:1585687444068630639&gt;
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1.5">
              <h2
                className="text-2xl font-bold tracking-tight text-white"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Local setup
              </h2>
              <p className="text-sm text-[#9AA3B5]">
                Extract the ZIP, add your token and client ID to <span className="font-mono text-[#D8DEE9]">.env</span>, then run these commands.
              </p>
            </div>

            <div className="border border-[#252A38] bg-[#161923] rounded-xl divide-y divide-[#1E2230]">
              {SETUP_STEPS.map((step, idx) => (
                <div key={step.cmd} className="px-4 py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex flex-col gap-0.5">
                    <span className="text-xs text-[#8A94A8]">
                      0{idx + 1}. {step.label}
                    </span>
                    <code className="font-mono text-xs text-white truncate">{step.cmd}</code>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyCommand(step.cmd)}
                    aria-label={`Copy ${step.cmd}`}
                    className="p-2 rounded-md text-[#9AA3B5] hover:text-white hover:bg-[#222738] transition-colors shrink-0 cursor-pointer"
                  >
                    {copiedCmd === step.cmd ? (
                      <Check className="w-3.5 h-3.5 text-[#57F287]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#1E2230] py-6">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-[#6E778B]">
          <span>ShitVirtualize Live Discord Bot</span>
          <span>Prefix &quot;.&quot; (fixed) · In-process token handling</span>
        </div>
      </footer>
    </div>
  );
}
