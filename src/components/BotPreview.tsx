import { useState } from 'react';

type HelpTab = 'start' | 'deobf' | 'dump' | 'tools';

const HELP_TABS: Record<HelpTab, { title: string; items: { cmd: string; desc: string }[] }> = {
  start: {
    title: 'ShitVirtualize',
    items: [
      { cmd: '.deobf', desc: 'Unified Deobfuscation Panel' },
      { cmd: '.dump', desc: 'Unified Constants Dumping Panel' },
      { cmd: '.detect', desc: 'Identify the likely obfuscator' },
      { cmd: '.rename', desc: 'Rename Lua/Luau identifiers' },
      { cmd: '.get <url>', desc: 'Fetch a script' },
    ],
  },
  deobf: {
    title: 'Deobfuscation',
    items: [
      { cmd: '.deobf', desc: 'Unified Deobfuscation Panel' },
      { cmd: '.promdeobf', desc: 'Prometheus' },
      { cmd: '.moonveil', desc: 'MoonVeil' },
      { cmd: '.luaobf', desc: 'LuaObfuscator' },
      { cmd: '.ibdeobf', desc: 'IronBrew2' },
      { cmd: '.msdeobf', desc: 'MoonSec' },
      { cmd: '.deobf on a Luraph file', desc: 'Luraph' },
    ],
  },
  dump: {
    title: 'Constants dumping',
    items: [
      { cmd: '.dump', desc: 'Unified Constants Dumping Panel' },
      { cmd: '.lph', desc: 'Luraph constants dumper' },
      { cmd: '.ib1', desc: 'IronBrew1 constants dumper' },
      { cmd: '.wyn', desc: 'wYnFuscate constants dumper' },
    ],
  },
  tools: {
    title: 'Tools',
    items: [
      { cmd: '.beautify', desc: 'Format Lua/Luau source' },
      { cmd: '.invites', desc: 'Your invite count' },
      { cmd: '.leaderboard', desc: 'Invite leaderboard' },
      { cmd: '.serverinfo', desc: 'Server information' },
    ],
  },
};

export function BotPreview() {
  const [tab, setTab] = useState<HelpTab>('deobf');
  const active = HELP_TABS[tab];

  return (
    <div className="bg-[#161923] border border-[#252A38] rounded-xl p-5 flex flex-col gap-5 h-full">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-[#9AA3B5]">Discord .help preview</span>
        <span className="text-xs text-[#6E778B]">Name-only labels</span>
      </div>

      {/* Authentic Discord Components V2 container preview */}
      <div className="bg-[#1E2026] border border-[#323642] rounded-lg p-4 flex flex-col gap-3">
        <h3 className="text-lg font-semibold text-white tracking-tight">{active.title}</h3>
        <div className="flex flex-col gap-1 text-sm text-[#DBDEE1] leading-relaxed">
          {active.items.map((item) => (
            <p key={`${tab}-${item.cmd}`}>
              <span className="font-semibold text-white font-mono text-[13px]">{item.cmd}</span>
              <span className="text-[#949BA4]"> - </span>
              <span>{item.desc}</span>
            </p>
          ))}
        </div>

        <div className="border-t border-[#323642] pt-3 flex flex-wrap gap-2">
          {(
            [
              { id: 'start', label: 'Start' },
              { id: 'deobf', label: 'Deobfuscation' },
              { id: 'dump', label: 'Dumping' },
              { id: 'tools', label: 'Tools' },
            ] as { id: HelpTab; label: string }[]
          ).map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setTab(btn.id)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === btn.id
                  ? 'bg-[#248046] text-white'
                  : 'bg-[#3A3D47] text-[#E0E3E8] hover:bg-[#4A4E5A]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <p className="text-xs text-[#949BA4] leading-snug">
          Attach a .lua/.luau/.txt file, paste code, provide a URL, or reply to a sample.
        </p>
      </div>

      {/* Exact error preview strip */}
      <div className="bg-[#1E2026] border border-[#ED4245]/40 rounded-lg px-4 py-3 flex flex-col gap-1 mt-auto">
        <div className="flex items-center gap-2">
          <img
            src="/assets/aistudio/1530485612354998293_1cb9e52e.webp"
            alt="Loading emoji preview"
            referrerPolicy="no-referrer"
            className="w-4 h-4 object-contain"
          />
          <span className="text-sm font-semibold text-white">Unable to complete</span>
        </div>
        <p className="text-[13px] text-[#DBDEE1] font-mono">[PROM-102] Prometheus was not found.</p>
      </div>
    </div>
  );
}
