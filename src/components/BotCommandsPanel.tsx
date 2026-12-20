import React, { useEffect, useState } from 'react';
import { Download, Play, RefreshCw, Terminal } from 'lucide-react';
import {
  DEOBF_PROCESS_STAGES,
  LURAPH_VERSIONS,
  type BotCommandName,
  type BotStatusSnapshot,
  type LuraphVersion,
  type ObfuscatorHint,
} from '../types/deobfuscator';
import {
  DiscordDoneCard,
  DiscordProcessCard,
  DoneBadgeIcon,
  EmoteIcon,
  ObfuscatorIcon,
  ProcessSpinnerIcon,
  formatShortObfName,
} from './DeobfIcons';

const OBFUSCATOR_CHOICES: Array<{ id: ObfuscatorHint; label: string }> = [
  { id: 'auto', label: 'Auto-Detect' },
  { id: 'WeAreDevs', label: 'WeAreDevs' },
  { id: 'Prometheus', label: 'Prometheus' },
  { id: 'MoonVeil-1.4.5', label: 'MoonVeil 1.4.5' },
  { id: 'MoonVeil-2.0.26', label: 'MoonVeil 2.0.26' },
  { id: 'MoonSec-V2', label: 'MoonSec V2' },
  { id: 'MoonSec-V3', label: 'MoonSec V3' },
  { id: 'PSU-4.5', label: 'PSU 4.5' },
  { id: 'PSU-5.0', label: 'PSU 5.0' },
  { id: 'Luraph', label: 'Luraph' },
  { id: 'IronBrew2', label: 'IronBrew2' },
  { id: 'LuaObfuscator', label: 'LuaObfuscator' },
];

type ObfuscatorMode = 'prompt' | ObfuscatorHint;

interface ConsoleOutput {
  ok: boolean;
  command: BotCommandName;
  title: string;
  summary: string;
  fields: Array<{ name: string; value: string }>;
  attachmentName?: string;
  attachmentContent?: string;
  sessionId?: string;
  selectedObfuscator?: ObfuscatorHint;
  buttons?: Array<{ id: ObfuscatorHint; label: string; active: boolean; icon?: string }>;
  isDoneDeobfMenu?: boolean;
  obfuscatorShortName?: string;
  previewText?: string;
  remainingLines?: number;
  generatedSeconds?: string;
  durationMs: number;
}

interface Props {
  botStatus: BotStatusSnapshot;
  workbenchCode: string;
  onRefresh: () => void;
}

export const BotCommandsPanel: React.FC<Props> = ({
  botStatus,
  workbenchCode,
  onRefresh,
}) => {
  const [selectedCmd, setSelectedCmd] = useState<BotCommandName>('deobf');
  const [selectedObfuscator, setSelectedObfuscator] = useState<ObfuscatorMode>('prompt');
  const [inputMode, setInputMode] = useState<'workbench' | 'sample' | 'custom'>('sample');
  const [lphInputMode, setLphInputMode] = useState<'version' | 'workbench' | 'custom'>('version');
  const [lphVersion, setLphVersion] = useState<LuraphVersion>('v14.7');
  const [samplePath, setSamplePath] = useState('Prometheus/WeAreDevs/0003d9e06049f5ed.lua');
  const [customCode, setCustomCode] = useState('');
  const [junkieTarget, setJunkieTarget] = useState('');
  const [junkieDeobf, setJunkieDeobf] = useState(false);
  const [running, setRunning] = useState(false);
  const [processStage, setProcessStage] = useState(0);
  const [processElapsed, setProcessElapsed] = useState(0);
  const [processLabel, setProcessLabel] = useState('Lua');
  const [processBytes, setProcessBytes] = useState(0);
  const [output, setOutput] = useState<ConsoleOutput | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!running) {
      setProcessStage(0);
      setProcessElapsed(0);
      return;
    }
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      setProcessElapsed(elapsed);
      setProcessStage(
        Math.min(Math.floor(elapsed / 0.25), DEOBF_PROCESS_STAGES.length - 1)
      );
    }, 90);
    return () => window.clearInterval(timer);
  }, [running]);

  const downloadAttachment = (name: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleToggleCommand = async (name: BotCommandName, enabled: boolean) => {
    await fetch('/api/bot/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ toggleCommand: { name, enabled } }),
    });
    onRefresh();
  };

  const handleRunCommand = async (overrideObfuscator?: ObfuscatorHint, sessionId?: string) => {
    setRunning(true);
    setError(null);
    const activeMode: ObfuscatorMode = overrideObfuscator ?? selectedObfuscator;
    const activeLabel = formatShortObfName(
      selectedCmd === 'lph' ? 'Luraph' : activeMode === 'prompt' ? 'Lua' : activeMode,
      selectedCmd === 'lph' ? 'Luraph' : overrideObfuscator
    );
    const estimatedBytes =
      inputMode === 'workbench'
        ? new Blob([workbenchCode]).size
        : inputMode === 'custom'
        ? new Blob([customCode]).size
        : 0;
    setProcessLabel(activeLabel);
    setProcessBytes(estimatedBytes);
    setProcessStage(0);
    setProcessElapsed(0);
    try {
      const payload: Record<string, string | boolean> = { command: selectedCmd };
      if (selectedCmd === 'deobf') {
        if (overrideObfuscator) {
          payload.obfuscator = overrideObfuscator;
          payload.promptOnly = false;
          if (sessionId) {
            payload.sessionId = sessionId;
          }
        } else if (activeMode === 'prompt') {
          payload.promptOnly = true;
        } else {
          payload.obfuscator = activeMode;
          payload.promptOnly = false;
        }
      }
      if (selectedCmd === 'lph') {
        payload.obfuscator = 'Luraph';
        if (lphInputMode === 'version') {
          payload.version = lphVersion;
        } else if (lphInputMode === 'workbench') {
          payload.code = workbenchCode;
        } else {
          payload.code = customCode;
        }
      } else if (selectedCmd === 'get') {
        payload.target = junkieTarget;
        payload.deobfuscate = junkieDeobf;
      } else if (selectedCmd !== 'help' && !sessionId) {
        if (inputMode === 'workbench') {
          if (overrideObfuscator && !workbenchCode.trim()) {
            throw new Error(
              'Workbench input is empty. Paste Lua in the Workbench or switch to GitHub Sample Path / Custom Lua.'
            );
          }
          payload.code = workbenchCode;
        } else if (inputMode === 'custom') {
          if (overrideObfuscator && !customCode.trim()) {
            throw new Error('Custom Lua input is empty. Paste a script before selecting an obfuscator.');
          }
          payload.code = customCode;
        } else {
          payload.samplePath = samplePath;
        }
      }

      const res = await fetch('/api/bot/run-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Command failed');
      setOutput(json);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Execution failed');
    } finally {
      setRunning(false);
    }
  };

  const isModCommand =
    selectedCmd === 'ban' ||
    selectedCmd === 'unban' ||
    selectedCmd === 'kick' ||
    selectedCmd === 'timeout' ||
    selectedCmd === 'untimeout' ||
    selectedCmd === 'purge' ||
    selectedCmd === 'lock' ||
    selectedCmd === 'unlock' ||
    selectedCmd === 'slowmode' ||
    selectedCmd === 'warn' ||
    selectedCmd === 'warnings' ||
    selectedCmd === 'clearwarns';

  const needsCodeInput =
    selectedCmd !== 'help' &&
    selectedCmd !== 'lph' &&
    selectedCmd !== 'get' &&
    !isModCommand;

  return (
    <div className="flex flex-col gap-5">
      {/* Command Registry Table */}
      <div className="border border-slate-800 bg-[#111827] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-100">
              Connected Discord Bot Commands
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              All commands share the live deobfuscation pipeline across Slash (/), Prefix ({botStatus.prefix}), and Console runners.
            </p>
          </div>
          {botStatus.status === 'connected' && (
            <button
              type="button"
              onClick={async () => {
                await fetch('/api/bot/config', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ resyncSlash: true }),
                });
                onRefresh();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#161E2E] hover:bg-slate-800 border border-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Re-sync Slash Commands
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 bg-[#0B0F17] text-slate-400">
                <th className="py-2.5 px-4 font-medium">Command</th>
                <th className="py-2.5 px-4 font-medium">Slash Syntax</th>
                <th className="py-2.5 px-4 font-medium">Description</th>
                <th className="py-2.5 px-4 font-medium text-right">Runs</th>
                <th className="py-2.5 px-4 font-medium text-right">Status</th>
                <th className="py-2.5 px-4 font-medium text-right">Test</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {botStatus.commands.map((cmd) => (
                <tr key={cmd.name} className="hover:bg-slate-900/50">
                  <td className="py-2.5 px-4 font-mono font-semibold text-slate-100 whitespace-nowrap">
                    {botStatus.prefix}{cmd.name}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-slate-400">
                    {cmd.slashSyntax}
                  </td>
                  <td className="py-2.5 px-4 text-slate-300">{cmd.description}</td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-300">
                    {cmd.executions}
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => handleToggleCommand(cmd.name, !cmd.enabled)}
                      className={`px-2.5 py-1 text-xs font-medium rounded border transition-colors cursor-pointer ${
                        cmd.enabled
                          ? 'text-emerald-400 bg-emerald-950/30 border-emerald-900/60 hover:bg-emerald-950/50'
                          : 'text-slate-400 bg-[#0B0F17] border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {cmd.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedCmd(cmd.name)}
                      className="text-blue-400 hover:text-blue-300 font-medium cursor-pointer"
                    >
                      Select
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Interactive Command Runner & Discord Embed Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-5 border border-slate-800 bg-[#111827] rounded-lg p-5 flex flex-col gap-4">
          <div className="flex items-center gap-2">
            <Terminal className="w-4 h-4 text-blue-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              Command Console Runner
            </h3>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Select Connected Command
            </label>
            <select
              value={selectedCmd}
              onChange={(e) => setSelectedCmd(e.target.value as BotCommandName)}
              className="w-full bg-[#0B0F17] border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-blue-500"
            >
              {botStatus.commands.map((c) => (
                <option key={c.name} value={c.name}>
                  {botStatus.prefix}{c.name} (/{c.name})
                </option>
              ))}
            </select>
          </div>

          {isModCommand && (
            <div className="text-xs text-slate-400 border border-slate-800 bg-[#0B0F17] rounded-md p-3">
              Moderation command — run inside a Discord server with <code className="text-slate-200">/{selectedCmd}</code> or <code className="text-slate-200">{botStatus.prefix}{selectedCmd}</code>. Enforces Discord staff permissions and role hierarchy.
            </div>
          )}

          {selectedCmd === 'get' && (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Junkie API URL, Loadstring, or Script ID
                </label>
                <input
                  type="text"
                  value={junkieTarget}
                  onChange={(e) => setJunkieTarget(e.target.value)}
                  placeholder="https://api.jnkie.com/api/v1/luascripts/public/<id>/download or script ID"
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={junkieDeobf}
                  onChange={(e) => setJunkieDeobf(e.target.checked)}
                  className="rounded border-slate-700 bg-[#0B0F17] text-blue-600 focus:ring-blue-500"
                />
                Deobfuscate fetched script automatically
              </label>
            </div>
          )}

          {selectedCmd === 'lph' && (
            <div className="space-y-3">
              <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
                {(
                  [
                    ['version', 'Luraph Version (v1–v14.7)'],
                    ['workbench', 'Workbench Input'],
                    ['custom', 'Custom Lua'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setLphInputMode(m)}
                    className={`flex-1 px-2 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer whitespace-nowrap ${
                      lphInputMode === m
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {lphInputMode === 'version' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Luraph Sample Version (v1 – v14.7)
                  </label>
                  <select
                    value={lphVersion}
                    onChange={(e) => setLphVersion(e.target.value as LuraphVersion)}
                    className="w-full bg-[#0B0F17] border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    {LURAPH_VERSIONS.map((v) => (
                      <option key={v} value={v}>
                        Luraph {v} (.lph {v})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {lphInputMode === 'workbench' && (
                <div className="text-xs text-slate-400 border border-slate-800 bg-[#0B0F17] rounded-md p-3 font-mono">
                  {workbenchCode
                    ? `Using current Workbench script (${workbenchCode.length.toLocaleString()} chars)`
                    : 'Workbench input is currently empty.'}
                </div>
              )}

              {lphInputMode === 'custom' && (
                <textarea
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  rows={5}
                  placeholder="Paste Luraph script (v1 – v14.7) to deobfuscate with .lph..."
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-md p-3 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              )}
            </div>
          )}

          {selectedCmd === 'deobf' && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Obfuscator Mode (Select first or Auto-Detect)
              </label>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedObfuscator('prompt')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selectedObfuscator === 'prompt'
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-100'
                  }`}
                >
                  <ObfuscatorIcon id="prompt" className="w-3.5 h-3.5" />
                  Select with Buttons
                </button>
                {OBFUSCATOR_CHOICES.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setSelectedObfuscator(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      selectedObfuscator === opt.id
                        ? 'bg-blue-600 border-blue-500 text-white'
                        : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <EmoteIcon
                      value={botStatus.emotes?.menuIcons?.[opt.id]}
                      alt={opt.label}
                      className="w-3.5 h-3.5"
                      fallback={<ObfuscatorIcon id={opt.id} className="w-3.5 h-3.5" />}
                    />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {needsCodeInput && (
            <>
              <div className="flex items-center gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-md">
                {(
                  [
                    ['sample', 'GitHub Sample Path'],
                    ['workbench', 'Workbench Input'],
                    ['custom', 'Custom Lua'],
                  ] as const
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setInputMode(m)}
                    className={`flex-1 px-2.5 py-1.5 text-xs font-medium rounded transition-colors cursor-pointer ${
                      inputMode === m
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {inputMode === 'sample' && (
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Sample Repository Path
                  </label>
                  <select
                    value={samplePath}
                    onChange={(e) => setSamplePath(e.target.value)}
                    className="w-full bg-[#0B0F17] border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-100 focus:outline-none focus:border-blue-500"
                  >
                    <option value="Prometheus/WeAreDevs/0003d9e06049f5ed.lua">
                      Prometheus/WeAreDevs/0003d9e06049f5ed.lua
                    </option>
                    <option value="Prometheus/Weak/a3437f4f1d903603.lua">
                      Prometheus/Weak/a3437f4f1d903603.lua
                    </option>
                    <option value="Prometheus/Medium/005c846f519dedbb.lua">
                      Prometheus/Medium/005c846f519dedbb.lua
                    </option>
                    <option value="Prometheus/Strong/018839c8301ad17d.lua">
                      Prometheus/Strong/018839c8301ad17d.lua
                    </option>
                    <option value="Prometheus/unknown/0cb3db9bc3fa57f1.lua">
                      Prometheus/unknown/0cb3db9bc3fa57f1.lua
                    </option>
                    <option value="IronBrew2/0052224cca3e5836.lua">
                      IronBrew2/0052224cca3e5836.lua
                    </option>
                    <option value="IronBrew2/0143e66bae2971fa.lua">
                      IronBrew2/0143e66bae2971fa.lua
                    </option>
                    <option value="IronBrew2/004fb89511a84183.lua">
                      IronBrew2/004fb89511a84183.lua
                    </option>
                    <option value="LuaObfuscator/ChaoticGood/009519f1ac1d6c08.lua">
                      LuaObfuscator/ChaoticGood/009519f1ac1d6c08.lua
                    </option>
                    <option value="LuaObfuscator/ChaoticEvil/17893787171525fa.lua">
                      LuaObfuscator/ChaoticEvil/17893787171525fa.lua
                    </option>
                    <option value="LuaObfuscator/ChaoticEvil/217628cbfd540b39.lua">
                      LuaObfuscator/ChaoticEvil/217628cbfd540b39.lua
                    </option>
                    <option value="MoonVeil/v1.4.5/0194972669a322d2.lua">
                      MoonVeil/v1.4.5/0194972669a322d2.lua (VM)
                    </option>
                    <option value="MoonVeil/v1.4.5/504b1abdd1a90b2b.lua">
                      MoonVeil/v1.4.5/504b1abdd1a90b2b.lua (Light XOR)
                    </option>
                    <option value="MoonVeil/2.0.26/e1602123afa08e6a.lua">
                      MoonVeil/2.0.26/e1602123afa08e6a.lua (Multi-Stage VM)
                    </option>
                    <option value="MoonVeil/2.0.26/b53930425f3c8bab.lua">
                      MoonVeil/2.0.26/b53930425f3c8bab.lua (CFF)
                    </option>
                    <option value="MoonVeil/2.0.26/42a33c22d3fff97e.lua">
                      MoonVeil/2.0.26/42a33c22d3fff97e.lua (Full VM)
                    </option>
                    <option value="MoonSec/V2/0165d0a7afe68fd0.lua">
                      MoonSec/V2/0165d0a7afe68fd0.lua (V2 VM)
                    </option>
                    <option value="MoonSec/V2/016828fd914b203d.lua">
                      MoonSec/V2/016828fd914b203d.lua (V2 Kavo/HttpGet)
                    </option>
                    <option value="MoonSec/V3/000a52d75667a3ad.lua">
                      MoonSec/V3/000a52d75667a3ad.lua (V3 HttpGet)
                    </option>
                    <option value="MoonSec/V3/050ef89140158a89.lua">
                      MoonSec/V3/050ef89140158a89.lua (V3 CFF/VM)
                    </option>
                    <option value="PSU/v4.5A/03c4a7eae0abf041.lua">
                      PSU/v4.5A/03c4a7eae0abf041.lua (PSU 4.5A Roblox)
                    </option>
                    <option value="PSU/v4.5A/00454d06da6e9ad5.lua">
                      PSU/v4.5A/00454d06da6e9ad5.lua (PSU 4.5A FiveM)
                    </option>
                    <option value="PSU/v5.0A/4b2057eb1d6bc0d4.lua">
                      PSU/v5.0A/4b2057eb1d6bc0d4.lua (PSU v5.0A)
                    </option>
                  </select>
                </div>
              )}

              {inputMode === 'workbench' && (
                <div className="text-xs text-slate-400 border border-slate-800 bg-[#0B0F17] rounded-md p-3 font-mono">
                  {workbenchCode
                    ? `Using current Workbench script (${workbenchCode.length.toLocaleString()} chars)`
                    : 'Workbench input is currently empty.'}
                </div>
              )}

              {inputMode === 'custom' && (
                <textarea
                  value={customCode}
                  onChange={(e) => setCustomCode(e.target.value)}
                  rows={5}
                  placeholder="Paste Lua script to pass into the bot command..."
                  className="w-full bg-[#0B0F17] border border-slate-800 rounded-md p-3 text-xs font-mono text-slate-200 placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              )}
            </>
          )}

          {error && (
            <div className="text-xs text-red-300 border border-red-900/60 bg-red-950/30 rounded-md px-3 py-2">
              {error}
            </div>
          )}

          <button
            type="button"
            onClick={() => handleRunCommand()}
            disabled={running}
            className="mt-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-md transition-colors cursor-pointer disabled:opacity-50"
          >
            {running ? <ProcessSpinnerIcon className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {running ? 'Running Command...' : `Run ${botStatus.prefix}${selectedCmd}`}
          </button>
        </div>

        {/* Right: Discord Response Preview */}
        <div className="lg:col-span-7 border border-slate-800 bg-[#111827] rounded-lg p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <h3 className="text-sm font-semibold text-slate-100">
              Discord Bot Response Preview
            </h3>
            {output && (
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {output.durationMs} ms
              </span>
            )}
          </div>

          {running ? (
            <DiscordProcessCard
              obfuscatorLabel={processLabel}
              stageIndex={processStage}
              inputBytes={processBytes}
              elapsedSeconds={processElapsed}
              emotes={botStatus.emotes}
            />
          ) : !output ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-10">
              <p className="text-sm font-medium text-slate-300">
                Run any command to inspect its Discord reply
              </p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">
                The preview renders the live processing menu, Done output embed with icons, and downloadable attachment produced for Discord users.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {output.ok && output.isDoneDeobfMenu ? (
                <DiscordDoneCard
                  obfuscatorLabel={output.obfuscatorShortName || 'Lua'}
                  code={output.attachmentContent || output.previewText || ''}
                  durationMs={output.durationMs}
                  attachmentName={output.attachmentName || 'deobfuscated.lua'}
                  emotes={botStatus.emotes}
                  onDownload={
                    output.attachmentContent && output.attachmentName
                      ? () =>
                          downloadAttachment(
                            output.attachmentName!,
                            output.attachmentContent!
                          )
                      : undefined
                  }
                />
              ) : (
                <div className="border border-slate-800 bg-[#2b2d31] border-l-4 border-l-blue-500 rounded-md p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-100">
                      {output.ok && (
                        <EmoteIcon
                          value={botStatus.emotes?.doneIcon}
                          alt="done"
                          className="w-4 h-4"
                          fallback={<DoneBadgeIcon className="w-4 h-4" />}
                        />
                      )}
                      {output.title}
                    </div>
                    <span
                      className={`text-xs font-medium ${
                        output.ok ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {output.ok ? 'Done' : 'Error'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">{output.summary.replace(/\*\*|`/g, '')}</p>

                  {output.fields.length > 0 && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-700/80">
                      {output.fields.map((f, idx) => (
                        <div key={idx}>
                          <div className="text-xs font-semibold text-slate-200">{f.name}</div>
                          <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap break-all mt-0.5">
                            {f.value.replace(/```lua\n?|```\n?/g, '').replace(/`/g, '')}
                          </pre>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {output.buttons && output.buttons.length > 0 && (
                <div className="border border-slate-800 bg-[#0B0F17] rounded-md p-3">
                  <div className="text-xs text-slate-400 mb-2">
                    Select Obfuscator Menu (Discord Button Icons):
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {output.buttons.map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={running}
                        onClick={() => handleRunCommand(btn.id, output.sessionId)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 ${
                          btn.active
                            ? 'bg-blue-600 border-blue-500 text-white'
                            : btn.id === 'auto'
                            ? 'bg-emerald-950/50 border-emerald-800/70 text-emerald-300 hover:bg-emerald-900/60'
                            : 'bg-[#161E2E] border-slate-800 text-slate-300 hover:bg-slate-800'
                        }`}
                      >
                        <EmoteIcon
                          value={btn.icon || botStatus.emotes?.menuIcons?.[btn.id]}
                          alt={btn.label}
                          className="w-3.5 h-3.5"
                          fallback={<ObfuscatorIcon id={btn.id} className="w-3.5 h-3.5" />}
                        />
                        {btn.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {!output.isDoneDeobfMenu && output.attachmentContent && output.attachmentName && (
                <div className="border border-slate-800 bg-[#0B0F17] rounded-md overflow-hidden">
                  <div className="px-3 py-2 border-b border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-300">
                      Attachment: {output.attachmentName}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAttachment(output.attachmentName!, output.attachmentContent!)
                      }
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                  <pre className="p-3 font-mono text-xs text-slate-300 max-h-56 overflow-auto whitespace-pre-wrap break-words">
                    {output.attachmentContent.slice(0, 3000)}
                  </pre>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
