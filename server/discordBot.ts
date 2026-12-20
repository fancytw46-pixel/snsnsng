import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Events,
  ModalBuilder,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type ChatInputCommandInteraction,
  type Message,
  type ModalSubmitInteraction,
} from 'discord.js';
import type {
  BotCommandConfig,
  BotCommandName,
  BotEmoteConfig,
  BotGuildInfo,
  BotLogEntry,
  BotStatusSnapshot,
  DeobfuscateResult,
  ObfuscatorHint,
} from '../src/types/deobfuscator.ts';
import { DEOBF_PROCESS_STAGES, LURAPH_VERSIONS } from '../src/types/deobfuscator.ts';
import { deobfuscateLua } from './deobfuscator.ts';
import {
  extractEmotelyId,
  getEmotelyDirectUrl,
  resolveEmotelyMedia,
  uploadEmotelyToApplicationEmoji,
  type DiscordEmojiSyncResult,
} from './emotely.ts';
import {
  fetchJunkieScript,
  fetchSampleSource,
  listSamplesInFolder,
  normalizeLuraphVersion,
  resolveJunkieScriptUrl,
  validateAllowedGitHubRawUrl,
  validateSamplePath,
} from './samples.ts';
import {
  EPHEMERAL_REPLY_FLAGS,
  MODERATION_DEFAULT_COMMANDS,
  buildModerationSlashCommands,
  executeModerationPrefix,
  executeModerationSlash,
  isModerationCommand,
} from './moderation.ts';

const DEFAULT_COMMANDS: BotCommandConfig[] = [
  {
    name: 'l',
    description: 'Environment dump: run script in sandbox and return runtime output only',
    usage: 'l [code | .lua attachment | sample_path | jnkie URL]',
    slashSyntax: '/l [code] [file] [sample_path]',
    prefixSyntax: '.l <lua code / attachment / url>',
    enabled: true,
    executions: 0,
  },
  {
    name: 'deobf',
    description: 'Deobfuscate Lua scripts with obfuscator selector & Auto-Detect buttons',
    usage: 'deobf [code | .lua attachment | sample_path | jnkie URL]',
    slashSyntax: '/deobf [code] [file] [obfuscator]',
    prefixSyntax: '.deobf [lua code / attachment / url]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'detect',
    description: 'Detect obfuscator family and protection layers on any script',
    usage: 'detect [code | .lua attachment | sample_path | jnkie URL]',
    slashSyntax: '/detect [code] [file] [sample_path]',
    prefixSyntax: '.detect <lua code / attachment / url>',
    enabled: true,
    executions: 0,
  },
  {
    name: 'get',
    description: 'Fetch a Lua script from Junkie (api.jnkie.com / junkie-development.de) by URL or script ID',
    usage: 'get <jnkie_url | loadstring | script_id>',
    slashSyntax: '/get target:<url_or_id> [deobfuscate:false]',
    prefixSyntax: '.get <jnkie URL / loadstring / script_id>',
    enabled: true,
    executions: 0,
  },
  {
    name: 'lph',
    description: 'Deobfuscate Luraph scripts (v1 – v14.7) or load a live Luraph version sample',
    usage: 'lph [v1..v14.7 | code | .lua attachment | sample_path | jnkie URL]',
    slashSyntax: '/lph [code] [file] [version] [sample_path]',
    prefixSyntax: '.lph <v1..v14.7 | lua code / attachment / url>',
    enabled: true,
    executions: 0,
  },
  {
    name: 'help',
    description: 'Show available bot commands (deobfuscator & moderation)',
    usage: 'help',
    slashSyntax: '/help',
    prefixSyntax: '.help',
    enabled: true,
    executions: 0,
  },
  ...MODERATION_DEFAULT_COMMANDS,
];

function isAllowedDiscordAttachmentUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    return (
      u.protocol === 'https:' &&
      (u.hostname === 'cdn.discordapp.com' || u.hostname === 'media.discordapp.net')
    );
  } catch {
    return false;
  }
}

async function fetchDiscordAttachmentText(urlStr: string, size?: number): Promise<string> {
  if (!isAllowedDiscordAttachmentUrl(urlStr)) {
    throw new Error('Attachment URL must be hosted on Discord CDN.');
  }
  if (size && size > 6_000_000) {
    throw new Error('Attachment exceeds 6.0 MB limit.');
  }
  const res = await fetch(urlStr);
  if (!res.ok) {
    throw new Error(`Failed to download attachment (HTTP ${res.status})`);
  }
  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > 6_000_000) {
    throw new Error('Attachment exceeds 6.0 MB limit.');
  }
  return text;
}

function extractCodeBlockOrInline(raw: string): string {
  const trimmed = raw.trim();
  const blockMatch = /```(?:lua|luau)?\s*\n?([\s\S]*?)```/i.exec(trimmed);
  if (blockMatch) {
    return blockMatch[1].trim();
  }
  const inlineMatch = /^`([^`\r\n]+)`$/.exec(trimmed);
  if (inlineMatch) {
    return inlineMatch[1].trim();
  }
  return trimmed;
}

function pickScriptAttachment<T extends { name: string }>(attachments: {
  find: (fn: (att: T) => boolean) => T | undefined;
  first: () => T | undefined;
}): T | undefined {
  return (
    attachments.find((att) => /\.(?:lua|luau|txt)$/i.test(att.name)) ||
    attachments.first()
  );
}


const OBFUSCATOR_OPTIONS: Array<{ id: ObfuscatorHint; label: string }> = [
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

function normalizeObfuscatorHint(raw?: string | null): ObfuscatorHint {
  const val = (raw || '').trim().toLowerCase();
  if (!val || val === 'auto' || val === 'auto-detect') return 'auto';
  if (val === 'wearedevs' || val === 'wad') return 'WeAreDevs';
  if (val === 'prometheus' || val === 'prom') return 'Prometheus';
  if (val === 'moonveil-1.4.5' || val === 'moonveil 1.4.5' || val === '1.4.5') return 'MoonVeil-1.4.5';
  if (val === 'moonveil-2.0.26' || val === 'moonveil 2.0.26' || val === '2.0.26') return 'MoonVeil-2.0.26';
  if (val === 'moonsec-v2' || val === 'moonsec v2' || val === 'moonsecv2' || val === 'v2') return 'MoonSec-V2';
  if (val === 'moonsec-v3' || val === 'moonsec v3' || val === 'moonsecv3' || val === 'moonsec' || val === 'v3') return 'MoonSec-V3';
  if (val === 'psu-4.5' || val === 'psu 4.5' || val === 'psu4.5' || val === 'v4.5a' || val === '4.5' || val === 'psu') return 'PSU-4.5';
  if (val === 'psu-5.0' || val === 'psu 5.0' || val === 'psu5.0' || val === 'v5.0a' || val === '5.0') return 'PSU-5.0';
  if (val === 'luraph' || val === 'lph') return 'Luraph';
  if (val === 'ironbrew2' || val === 'ironbrew' || val === 'ib2') return 'IronBrew2';
  if (val === 'luaobfuscator') return 'LuaObfuscator';
  return 'auto';
}

const DEFAULT_SYNCED_EMOTES: Record<string, string> = {
  b04a4909dfe12b4d62fe18d4da0845deeff61bb09db81482869e6cb88435751f:
    '<a:animated_connecting_idle:1583898352729456780>',
};

const DEFAULT_EMOTES: BotEmoteConfig = {
  doneIcon: 'https://emotely.bot/media/79c450a2209c26d7911ba0df8f259eb6bdeaa3f281f521b3e95415d1d2764363',
  loadingIcon: '<a:loading:1583884834269298939>',
  stepDoneIcon: '<a:done:1583886273309843616>',
  pendingIcon: 'https://emotely.bot/media/b04a4909dfe12b4d62fe18d4da0845deeff61bb09db81482869e6cb88435751f',
  menuIcons: {
    auto: '<a:amestick:1583893981446668434>',
    WeAreDevs: '<a:clown:1583893987432071500>',
    Prometheus: '<a:clown:1583893987432071500>',
    'MoonVeil-1.4.5': '<a:moon:1583893993140523058>',
    'MoonVeil-2.0.26': '<a:fire_purple:1583893997787811870>',
    'MoonSec-V2': '<a:bronyahacking:1583894002913247435>',
    'MoonSec-V3': '<a:gojo_wave:1583894017660166196>',
    'PSU-4.5': '<a:cute_catdance:1583894013075914902>',
    'PSU-5.0': '<a:gojo_wave:1583894017660166196>',
    Luraph: '<:rose:1583894021795745843>',
    IronBrew2: '<a:cauldron:1583894027982344192>',
    LuaObfuscator: '<a:kagaminerin_screen:1583894033032290465>',
  },
};

function sanitizeEmoteString(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim().slice(0, 220);
  return trimmed || fallback;
}

function resolveDiscordTextEmote(
  raw: string | undefined,
  fallbackUnicode: string,
  syncedMap?: Map<string, string>
): string {
  if (!raw) return fallbackUnicode;
  const trimmed = raw.trim();
  if (!trimmed) return fallbackUnicode;
  const emotelyId = extractEmotelyId(trimmed);
  if (emotelyId) {
    return syncedMap?.get(emotelyId) || fallbackUnicode;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return fallbackUnicode;
  }
  return trimmed;
}

function parseDiscordButtonEmoji(
  raw?: string,
  syncedMap?: Map<string, string>
): string | { id: string; name: string; animated?: boolean } | null {
  if (!raw) return null;
  let trimmed = raw.trim();
  if (!trimmed) return null;
  const emotelyId = extractEmotelyId(trimmed);
  if (emotelyId) {
    const synced = syncedMap?.get(emotelyId);
    if (!synced) return null;
    trimmed = synced;
  }
  const customMatch = /^<(a?):([a-zA-Z0-9_~]+):(\d{15,22})>$/.exec(trimmed);
  if (customMatch) {
    return {
      animated: customMatch[1] === 'a',
      name: customMatch[2],
      id: customMatch[3],
    };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return null;
  }
  return trimmed.slice(0, 8);
}

function formatShortObfuscatorLabel(rawName?: string, hint?: ObfuscatorHint): string {
  if (hint && hint !== 'auto') {
    if (hint.startsWith('MoonVeil')) return 'MoonVeil';
    if (hint.startsWith('MoonSec')) return 'MoonSec';
    if (hint.startsWith('PSU')) return 'PSU';
    return hint;
  }
  const source = (rawName || '').trim();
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

function buildDeobfActionRows(
  sessionId: string | null,
  activeHint?: ObfuscatorHint,
  emotes: BotEmoteConfig = DEFAULT_EMOTES,
  syncedMap?: Map<string, string>
): ActionRowBuilder<ButtonBuilder>[] {
  const makeBtn = (opt: { id: ObfuscatorHint; label: string }) => {
    const isActive = activeHint !== undefined && opt.id === activeHint;
    const customId = sessionId
      ? `deobf_run:${sessionId}:${opt.id}`
      : `deobf_pick:${opt.id}`;
    const btn = new ButtonBuilder()
      .setCustomId(customId)
      .setLabel(opt.label)
      .setStyle(
        isActive
          ? ButtonStyle.Primary
          : opt.id === 'auto'
          ? ButtonStyle.Success
          : ButtonStyle.Secondary
      );
    const rawIcon = emotes.menuIcons[opt.id] || DEFAULT_EMOTES.menuIcons[opt.id];
    const emoji =
      parseDiscordButtonEmoji(rawIcon, syncedMap) ||
      parseDiscordButtonEmoji(DEFAULT_EMOTES.menuIcons[opt.id]);
    if (emoji) {
      try {
        btn.setEmoji(emoji);
      } catch {
        // Ignore invalid emoji payload
      }
    }
    return btn;
  };

  const rows: ActionRowBuilder<ButtonBuilder>[] = [];
  for (let i = 0; i < OBFUSCATOR_OPTIONS.length; i += 5) {
    rows.push(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        OBFUSCATOR_OPTIONS.slice(i, i + 5).map(makeBtn)
      )
    );
  }
  return rows;
}

function buildProcessingEmbed(
  obfLabel: string,
  stageIndex: number,
  inputBytes: number,
  elapsedMs: number,
  emotes: BotEmoteConfig,
  syncedMap?: Map<string, string>
): EmbedBuilder {
  const stepDoneText = resolveDiscordTextEmote(emotes.stepDoneIcon, '✓', syncedMap);
  const loadText = resolveDiscordTextEmote(emotes.loadingIcon, '🔄', syncedMap);
  const pendText = resolveDiscordTextEmote(emotes.pendingIcon, '▫️', syncedMap);
  const clamped = Math.max(0, Math.min(stageIndex, DEOBF_PROCESS_STAGES.length - 1));
  const lines = DEOBF_PROCESS_STAGES.map((stage, idx) => {
    if (idx < clamped) return `${stepDoneText} ${stage}`;
    if (idx === clamped) return `${loadText} **${stage}**`;
    return `${pendText} ${stage}`;
  });
  const kb = (Math.max(inputBytes, 0) / 1024).toFixed(1);
  const elapsed = (Math.max(elapsedMs, 0) / 1000).toFixed(1);

  const loadingDirectUrl = getEmotelyDirectUrl(emotes.loadingIcon);
  const embed = new EmbedBuilder()
    .setColor(0x2b2d31)
    .setDescription(
      [
        'Working on your sample.',
        '────────────────────────',
        ...lines,
        '────────────────────────',
        `${kb} KB input • ${elapsed}s elapsed`,
      ].join('\n').slice(0, 4096)
    );

  if (loadingDirectUrl && !syncedMap?.get(extractEmotelyId(emotes.loadingIcon) || '')) {
    embed.setAuthor({ name: `Running ${obfLabel}`.slice(0, 256), iconURL: loadingDirectUrl });
  } else {
    embed.setTitle(`${loadText} Running ${obfLabel}`.slice(0, 256));
  }
  return embed;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildSlashCommandDefinitions() {
  const obfChoices = [
    { name: 'Auto-Detect (Recommended)', value: 'auto' },
    { name: 'WeAreDevs', value: 'WeAreDevs' },
    { name: 'Prometheus', value: 'Prometheus' },
    { name: 'MoonVeil 1.4.5', value: 'MoonVeil-1.4.5' },
    { name: 'MoonVeil 2.0.26', value: 'MoonVeil-2.0.26' },
    { name: 'MoonSec V2', value: 'MoonSec-V2' },
    { name: 'MoonSec V3', value: 'MoonSec-V3' },
    { name: 'PSU 4.5', value: 'PSU-4.5' },
    { name: 'PSU 5.0', value: 'PSU-5.0' },
    { name: 'Luraph (v1–v14.7)', value: 'Luraph' },
    { name: 'IronBrew2', value: 'IronBrew2' },
    { name: 'LuaObfuscator', value: 'LuaObfuscator' },
  ];

  return [
    new SlashCommandBuilder()
      .setName('deobf')
      .setDescription('Deobfuscate Prometheus, IronBrew2, LuaObfuscator, MoonVeil, MoonSec, PSU, or Luraph scripts')
      .addAttachmentOption((opt) =>
        opt.setName('file').setDescription('Obfuscated .lua or .txt script').setRequired(false)
      )
      .addStringOption((opt) =>
        opt.setName('code').setDescription('Inline obfuscated Lua code').setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('obfuscator')
          .setDescription('Select obfuscator (or Auto-Detect if unsure)')
          .setRequired(false)
          .addChoices(...obfChoices)
      )
      .addStringOption((opt) =>
        opt
          .setName('sample_path')
          .setDescription('Sample path e.g. Luraph/v14.7/... or MoonVeil/2.0.26/...')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('lph')
      .setDescription('Deobfuscate Luraph scripts (v1–v14.7) or load & deobfuscate a Luraph version sample')
      .addAttachmentOption((opt) =>
        opt.setName('file').setDescription('Luraph-obfuscated .lua or .txt script').setRequired(false)
      )
      .addStringOption((opt) =>
        opt.setName('code').setDescription('Inline Luraph-obfuscated Lua code').setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('version')
          .setDescription('Fetch & deobfuscate a Luraph sample version (v1 through v14.7), e.g. v14.7')
          .setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('sample_path')
          .setDescription('Exact path e.g. Luraph/v14.7/<file>.lua')
          .setRequired(false)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('deobfuscate')
          .setDescription('Deobfuscate fetched sample (default true)')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('l')
      .setDescription('Environment Dump: run script in sandbox and return runtime output only')
      .addAttachmentOption((opt) =>
        opt.setName('file').setDescription('Obfuscated or plain .lua / .txt script').setRequired(false)
      )
      .addStringOption((opt) =>
        opt.setName('code').setDescription('Inline Lua code').setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('sample_path')
          .setDescription('Sample path e.g. MoonVeil/v1.4.5/... or Prometheus/WeAreDevs/...')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('detect')
      .setDescription('Detect the obfuscator family and protection layers in a Lua script')
      .addAttachmentOption((opt) =>
        opt.setName('file').setDescription('Obfuscated .lua or .txt script').setRequired(false)
      )
      .addStringOption((opt) =>
        opt.setName('code').setDescription('Inline obfuscated Lua code').setRequired(false)
      )
      .addStringOption((opt) =>
        opt
          .setName('sample_path')
          .setDescription('Sample path e.g. MoonVeil/2.0.26/... or LuaObfuscator/ChaoticEvil/...')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('get')
      .setDescription('Fetch a Lua script from Junkie API (api.jnkie.com / junkie-development.de)')
      .addStringOption((opt) =>
        opt
          .setName('target')
          .setDescription('Junkie API URL, loadstring snippet, or script ID')
          .setRequired(true)
      )
      .addBooleanOption((opt) =>
        opt
          .setName('deobfuscate')
          .setDescription('Deobfuscate the fetched script immediately (default false)')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('help')
      .setDescription('Show available commands (deobfuscator & moderation)'),
  ]
    .map((cmd) => cmd.toJSON())
    .concat(buildModerationSlashCommands());
}

export interface ConsoleCommandOutput {
  ok: boolean;
  command: BotCommandName;
  title: string;
  summary: string;
  fields: Array<{ name: string; value: string }>;
  attachmentName?: string;
  attachmentContent?: string;
  deobfResult?: DeobfuscateResult;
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

class DiscordBotManager extends EventEmitter {
  private client: Client | null = null;
  private status: BotStatusSnapshot['status'] = 'disconnected';
  private errorMessage: string | undefined;
  private prefix = '.';
  private slashSynced = false;
  private slashCommandCount = 0;
  private connectedAt: Date | null = null;
  private commands: BotCommandConfig[] = DEFAULT_COMMANDS.map((c) => ({ ...c }));
  private emotes: BotEmoteConfig = {
    doneIcon: DEFAULT_EMOTES.doneIcon,
    loadingIcon: DEFAULT_EMOTES.loadingIcon,
    stepDoneIcon: DEFAULT_EMOTES.stepDoneIcon,
    pendingIcon: DEFAULT_EMOTES.pendingIcon,
    menuIcons: { ...DEFAULT_EMOTES.menuIcons },
  };
  private syncedEmoteMap = new Map<string, string>(Object.entries(DEFAULT_SYNCED_EMOTES));
  private readonly emotesFilePath = path.resolve(process.cwd(), 'data', 'bot-emotes.json');
  private logs: BotLogEntry[] = [];
  private logCounter = 0;
  private pendingDeobfInputs = new Map<string, { code: string; label: string }>();
  private sessionCounter = 0;

  constructor() {
    super();
    this.loadPersistedEmotes();
    this.addLog('info', 'system', 'Bot manager initialized. Ready to connect a Discord bot token.');
  }

  private loadPersistedEmotes() {
    try {
      if (!fs.existsSync(this.emotesFilePath)) return;
      const raw = JSON.parse(fs.readFileSync(this.emotesFilePath, 'utf8'));
      if (raw?.emotes && typeof raw.emotes === 'object') {
        if (typeof raw.emotes.doneIcon === 'string') {
          this.emotes.doneIcon = sanitizeEmoteString(raw.emotes.doneIcon, DEFAULT_EMOTES.doneIcon);
        }
        if (typeof raw.emotes.loadingIcon === 'string') {
          this.emotes.loadingIcon = sanitizeEmoteString(raw.emotes.loadingIcon, DEFAULT_EMOTES.loadingIcon);
        }
        if (typeof raw.emotes.stepDoneIcon === 'string') {
          this.emotes.stepDoneIcon = sanitizeEmoteString(raw.emotes.stepDoneIcon, DEFAULT_EMOTES.stepDoneIcon);
        }
        if (typeof raw.emotes.pendingIcon === 'string') {
          this.emotes.pendingIcon = sanitizeEmoteString(raw.emotes.pendingIcon, DEFAULT_EMOTES.pendingIcon);
        }
        if (raw.emotes.menuIcons && typeof raw.emotes.menuIcons === 'object') {
          for (const opt of OBFUSCATOR_OPTIONS) {
            if (typeof raw.emotes.menuIcons[opt.id] === 'string') {
              this.emotes.menuIcons[opt.id] = sanitizeEmoteString(
                raw.emotes.menuIcons[opt.id],
                DEFAULT_EMOTES.menuIcons[opt.id] || ''
              );
            }
          }
        }
      }
      if (raw?.synced && typeof raw.synced === 'object') {
        for (const [k, v] of Object.entries(raw.synced)) {
          if (typeof v === 'string') this.syncedEmoteMap.set(k, v);
        }
      }
    } catch {
      // Ignore corrupt persisted file and keep defaults
    }
  }

  private persistEmotes() {
    try {
      const dir = path.dirname(this.emotesFilePath);
      fs.mkdirSync(dir, { recursive: true });
      const payload = {
        emotes: this.emotes,
        synced: Object.fromEntries(this.syncedEmoteMap.entries()),
      };
      fs.writeFileSync(this.emotesFilePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch {
      // Ignore ephemeral fs write errors
    }
  }

  private addLog(
    level: BotLogEntry['level'],
    source: BotLogEntry['source'],
    message: string,
    extra?: Partial<BotLogEntry>
  ) {
    const entry: BotLogEntry = {
      id: `log-${Date.now()}-${++this.logCounter}`,
      timestamp: new Date().toISOString(),
      level,
      source,
      message,
      ...extra,
    };
    this.logs.unshift(entry);
    if (this.logs.length > 120) {
      this.logs.length = 120;
    }
    this.emit('update', this.getSnapshot());
  }

  public getSnapshot(): BotStatusSnapshot {
    const user = this.client?.user;
    const guilds: BotGuildInfo[] = this.client
      ? Array.from(this.client.guilds.cache.values()).map((g) => ({
          id: g.id,
          name: g.name,
          memberCount: g.memberCount || 0,
          iconUrl: g.iconURL({ size: 64 }),
        }))
      : [];

    const uptimeSeconds =
      this.connectedAt && this.status === 'connected'
        ? Math.floor((Date.now() - this.connectedAt.getTime()) / 1000)
        : 0;

    return {
      status: this.status,
      error: this.errorMessage,
      hasEnvToken: Boolean(process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_BOT_TOKEN.trim()),
      botUser: user
        ? {
            id: user.id,
            username: user.username,
            tag: user.tag,
            avatarUrl: user.displayAvatarURL({ size: 128 }),
          }
        : null,
      prefix: this.prefix,
      slashSynced: this.slashSynced,
      slashCommandCount: this.slashCommandCount,
      pingMs:
        this.status === 'connected' && this.client?.ws?.ping !== undefined && this.client.ws.ping >= 0
          ? Math.round(this.client.ws.ping)
          : null,
      uptimeSeconds,
      connectedAt: this.connectedAt ? this.connectedAt.toISOString() : null,
      guilds,
      commands: this.commands.map((c) => ({ ...c })),
      emotes: {
        doneIcon: this.emotes.doneIcon,
        loadingIcon: this.emotes.loadingIcon,
        stepDoneIcon: this.emotes.stepDoneIcon,
        pendingIcon: this.emotes.pendingIcon,
        menuIcons: { ...this.emotes.menuIcons },
      },
      logs: this.logs.slice(0, 60),
    };
  }

  private incrementCommandExecution(name: BotCommandName) {
    const cmd = this.commands.find((c) => c.name === name);
    if (cmd) cmd.executions += 1;
  }

  private isCommandEnabled(name: BotCommandName): boolean {
    const cmd = this.commands.find((c) => c.name === name);
    return cmd ? cmd.enabled : false;
  }

  public async connect(options: {
    token?: string;
    useEnvToken?: boolean;
    prefix?: string;
    autoSyncSlash?: boolean;
  }): Promise<BotStatusSnapshot> {
    const rawToken = options.useEnvToken
      ? process.env.DISCORD_BOT_TOKEN || ''
      : options.token || '';
    const token = rawToken.trim();

    if (!token) {
      throw new Error(
        options.useEnvToken
          ? 'DISCORD_BOT_TOKEN environment secret is not configured.'
          : 'Please provide a valid Discord Bot Token.'
      );
    }

    if (options.prefix && options.prefix.trim()) {
      this.prefix = options.prefix.trim().slice(0, 5);
    }

    await this.disconnect(true);

    this.status = 'connecting';
    this.errorMessage = undefined;
    this.slashSynced = false;
    this.addLog('info', 'gateway', 'Connecting to Discord Gateway...');

    const tryLogin = async (withMessageContent: boolean): Promise<void> => {
      const intents = withMessageContent
        ? [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.MessageContent,
            GatewayIntentBits.DirectMessages,
          ]
        : [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages];

      const client = new Client({ intents });
      this.client = client;
      this.attachClientHandlers(client, withMessageContent, options.autoSyncSlash !== false);

      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => {
          reject(new Error('Discord Gateway connection timed out after 15s.'));
        }, 15_000);

        client.once(Events.ClientReady, () => {
          clearTimeout(timeout);
          resolve();
        });

        client.login(token).catch((err) => {
          clearTimeout(timeout);
          reject(err);
        });
      });
    };

    try {
      try {
        await tryLogin(true);
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (/disallowed intent/i.test(msg)) {
          this.addLog(
            'warn',
            'gateway',
            'Message Content Intent is disabled in your Discord Developer Portal. Reconnecting with Slash Command intents only (enable Message Content Intent for !prefix commands).'
          );
          if (this.client) {
            await this.client.destroy().catch(() => {});
            this.client = null;
          }
          await tryLogin(false);
        } else {
          throw err;
        }
      }

      if (options.autoSyncSlash !== false && this.client?.user) {
        await this.syncSlashCommands(token, this.client.user.id);
      }

      if (this.client?.user) {
        void this.syncEmotelyIcons(true).catch(() => {});
      }

      return this.getSnapshot();
    } catch (err: any) {
      this.status = 'error';
      const safeErr =
        /token/i.test(String(err?.message)) && /invalid/i.test(String(err?.message))
          ? 'Invalid Discord bot token rejected by Discord Gateway.'
          : err?.message || 'Failed to connect Discord bot.';
      this.errorMessage = safeErr;
      if (this.client) {
        await this.client.destroy().catch(() => {});
        this.client = null;
      }
      this.addLog('error', 'gateway', safeErr);
      throw new Error(safeErr);
    }
  }

  private async syncSlashCommands(token: string, clientId: string) {
    try {
      const rest = new REST({ version: '10' }).setToken(token);
      const defs = buildSlashCommandDefinitions();
      await rest.put(Routes.applicationCommands(clientId), { body: defs });
      this.slashSynced = true;
      this.slashCommandCount = defs.length;
      this.addLog(
        'success',
        'gateway',
        `Registered ${defs.length} slash commands globally with Discord REST API (/l, /deobf, /detect, /get, /lph, /help).`
      );
    } catch (err: any) {
      this.slashSynced = false;
      this.addLog(
        'warn',
        'gateway',
        `Connected, but slash command registration failed: ${err?.message || 'Unknown REST error'}`
      );
    }
  }

  private attachClientHandlers(
    client: Client,
    messageContentEnabled: boolean,
    _autoSync: boolean
  ) {
    client.once(Events.ClientReady, (readyClient) => {
      this.status = 'connected';
      this.connectedAt = new Date();
      this.errorMessage = undefined;
      this.addLog(
        'success',
        'gateway',
        `Connected live as ${readyClient.user.tag} across ${readyClient.guilds.cache.size} server(s).${
          messageContentEnabled ? ` Prefix "${this.prefix}" and Slash commands active.` : ' Slash commands active.'
        }`
      );
    });

    client.on(Events.GuildCreate, (guild) => {
      this.addLog('info', 'gateway', `Joined server: ${guild.name} (${guild.memberCount} members)`, {
        guildName: guild.name,
      });
    });

    client.on(Events.GuildDelete, (guild) => {
      this.addLog('info', 'gateway', `Removed from server: ${guild.name}`, {
        guildName: guild.name,
      });
    });

    client.on(Events.Error, (err) => {
      this.addLog('error', 'gateway', `Gateway error: ${err.message}`);
    });

    client.on(Events.InteractionCreate, async (interaction) => {
      if (interaction.isChatInputCommand()) {
        await this.handleSlashInteraction(interaction);
        return;
      }
      if (interaction.isButton()) {
        await this.handleButtonInteraction(interaction);
        return;
      }
      if (interaction.isModalSubmit()) {
        await this.handleModalSubmit(interaction);
      }
    });

    client.on(Events.MessageCreate, async (message) => {
      if (message.author.bot) return;
      await this.handlePrefixMessage(message);
    });
  }

  private saveDeobfSession(code: string, label: string): string {
    const id = `${Date.now().toString(36)}${(++this.sessionCounter).toString(36)}`;
    this.pendingDeobfInputs.set(id, { code, label });
    if (this.pendingDeobfInputs.size > 100) {
      const oldestKey = this.pendingDeobfInputs.keys().next().value;
      if (oldestKey) this.pendingDeobfInputs.delete(oldestKey);
    }
    return id;
  }

  private async handleButtonInteraction(interaction: ButtonInteraction) {
    const id = interaction.customId;
    try {
      if (id.startsWith('deobf_pick:')) {
        const hint = normalizeObfuscatorHint(id.slice('deobf_pick:'.length));
        const label = OBFUSCATOR_OPTIONS.find((o) => o.id === hint)?.label || 'Auto-Detect';
        const modal = new ModalBuilder()
          .setCustomId(`deobf_modal:${hint}`)
          .setTitle(`Deobfuscate (${label})`.slice(0, 45));

        const scriptInput = new TextInputBuilder()
          .setCustomId('script_input')
          .setLabel('Paste Lua script, Junkie URL, or sample path')
          .setStyle(TextInputStyle.Paragraph)
          .setRequired(true)
          .setPlaceholder('print("hello") or https://api.jnkie.com/...');

        modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(scriptInput));
        await interaction.showModal(modal);
        return;
      }

      if (id.startsWith('deobf_run:')) {
        await interaction.deferUpdate();
        const parts = id.split(':');
        const sessionId = parts[1] || '';
        const hint = normalizeObfuscatorHint(parts.slice(2).join(':'));
        const saved = this.pendingDeobfInputs.get(sessionId);
        if (!saved) {
          await interaction.followUp({
            content: 'This deobfuscation session expired. Run `.deobf` or `/deobf` with your script again.',
            ephemeral: true,
          });
          return;
        }

        const start = Date.now();
        const obfLabel = formatShortObfuscatorLabel(undefined, hint);
        const inputBytes = Buffer.byteLength(saved.code, 'utf8');

        await interaction
          .editReply({
            embeds: [buildProcessingEmbed(obfLabel, 0, inputBytes, 0, this.emotes, this.syncedEmoteMap)],
            components: [],
            files: [],
          })
          .catch(() => {});

        const res = deobfuscateLua(saved.code, { obfuscatorHint: hint });
        await sleepMs(180);
        await interaction
          .editReply({
            embeds: [buildProcessingEmbed(formatShortObfuscatorLabel(res.obfuscator, hint), 3, inputBytes, Date.now() - start, this.emotes, this.syncedEmoteMap)],
          })
          .catch(() => {});
        await sleepMs(180);
        await interaction
          .editReply({
            embeds: [buildProcessingEmbed(formatShortObfuscatorLabel(res.obfuscator, hint), 6, inputBytes, Date.now() - start, this.emotes, this.syncedEmoteMap)],
          })
          .catch(() => {});

        const formatted = this.formatDeobfCommandOutput('deobf', saved.label, res, start, hint, sessionId);
        const embed = this.buildDiscordEmbed(formatted);
        const components = buildDeobfActionRows(sessionId, hint, this.emotes, this.syncedEmoteMap);
        const files: AttachmentBuilder[] = [];
        if (formatted.attachmentContent && formatted.attachmentName) {
          files.push(
            new AttachmentBuilder(Buffer.from(formatted.attachmentContent, 'utf8'), {
              name: formatted.attachmentName,
            })
          );
        }

        await interaction.editReply({ embeds: [embed], files, components });
        this.addLog('command', 'slash', `Button deobf -> ${hint}`, {
          command: `/deobf (${hint})`,
          userTag: interaction.user.tag,
          guildName: interaction.guild?.name || 'DM',
          durationMs: Date.now() - start,
          detail: formatted.summary,
        });
      }
    } catch (err: any) {
      const msg = err?.message || 'Button interaction failed';
      this.addLog('error', 'slash', `Button failed (${id}): ${msg}`);
      if (!interaction.replied && !interaction.deferred) {
        await interaction.reply({ content: `Error: ${msg}`, ephemeral: true }).catch(() => {});
      } else {
        await interaction.followUp({ content: `Error: ${msg}`, ephemeral: true }).catch(() => {});
      }
    }
  }

  private async handleModalSubmit(interaction: ModalSubmitInteraction) {
    if (!interaction.customId.startsWith('deobf_modal:')) return;
    const hint = normalizeObfuscatorHint(interaction.customId.slice('deobf_modal:'.length));
    const rawInput = interaction.fields.getTextInputValue('script_input').trim();

    await interaction.deferReply();
    const start = Date.now();
    try {
      let sourceCode = extractCodeBlockOrInline(rawInput);
      let sourceLabel = 'modal input';
      const samplePathMatch = validateSamplePath(rawInput);
      const ghUrl = validateAllowedGitHubRawUrl(rawInput);
      const jnkieUrl = resolveJunkieScriptUrl(rawInput);
      if (samplePathMatch) {
        sourceCode = await fetchSampleSource(rawInput);
        sourceLabel = rawInput;
      } else if (ghUrl) {
        const pathPart = new URL(ghUrl).pathname.replace(/^\/terrorlua\/obfuscator-samples\/main\//, '');
        sourceCode = await fetchSampleSource(pathPart);
        sourceLabel = pathPart;
      } else if (jnkieUrl && /^https?:\/\//i.test(rawInput)) {
        const fetched = await fetchJunkieScript(rawInput);
        sourceCode = fetched.code;
        sourceLabel = fetched.url;
      }

      const result = await this.executeCommandCore('deobf', {
        code: sourceCode,
        sourceLabel,
        obfuscatorHint: hint,
      });

      const embed = this.buildDiscordEmbed(result);
      const files: AttachmentBuilder[] = [];
      if (result.attachmentContent && result.attachmentName) {
        files.push(
          new AttachmentBuilder(Buffer.from(result.attachmentContent, 'utf8'), {
            name: result.attachmentName,
          })
        );
      }
      const components = result.buttons
        ? buildDeobfActionRows(result.sessionId || null, result.selectedObfuscator || hint, this.emotes, this.syncedEmoteMap)
        : [];
      await interaction.editReply({ embeds: [embed], files, components });
    } catch (err: any) {
      await interaction.editReply({ content: `Error: ${err?.message || 'Deobfuscation failed'}` }).catch(() => {});
    }
  }

  private buildDiscordEmbed(result: ConsoleCommandOutput): EmbedBuilder {
    if (result.ok && result.isDoneDeobfMenu) {
      const obfName = result.obfuscatorShortName || 'Lua';
      const previewBlock = result.previewText || '-- Empty output';
      const moreLine =
        result.remainingLines && result.remainingLines > 0
          ? `\n\n... and ${result.remainingLines.toLocaleString()} more!`
          : '';
      const genSeconds =
        result.generatedSeconds || (Math.max(result.durationMs, 0) / 1000).toFixed(4);

      const doneText = resolveDiscordTextEmote(this.emotes.doneIcon, '✅', this.syncedEmoteMap);
      const doneDirectUrl = getEmotelyDirectUrl(this.emotes.doneIcon);
      const doneSynced = this.syncedEmoteMap.get(extractEmotelyId(this.emotes.doneIcon) || '');

      const doneEmbed = new EmbedBuilder()
        .setDescription(
          [
            '**Preview (first 5 lines):**',
            '```lua',
            previewBlock + moreLine,
            '```',
            '────────────────────────',
            `This file was generated in ${genSeconds}s · The Devirtualizer`,
          ]
            .join('\n')
            .slice(0, 4096)
        )
        .setColor(0x22c55e)
        .setTimestamp();

      if (doneDirectUrl && !doneSynced) {
        doneEmbed.setAuthor({
          name: `${obfName} Deobfuscated!`.slice(0, 256),
          iconURL: doneDirectUrl,
        });
      } else {
        doneEmbed.setTitle(`${doneText} ${obfName} Deobfuscated!`.slice(0, 256));
      }
      return doneEmbed;
    }

    const embed = new EmbedBuilder()
      .setTitle(result.title)
      .setDescription(result.summary)
      .setColor(result.ok ? 0x3b82f6 : 0xdc2626)
      .setFooter({ text: `The Devirtualizer · ${result.durationMs}ms` })
      .setTimestamp();

    for (const f of result.fields.slice(0, 8)) {
      embed.addFields({
        name: f.name.slice(0, 256),
        value: f.value.slice(0, 1024) || '—',
        inline: false,
      });
    }
    return embed;
  }

  private async handleSlashInteraction(interaction: ChatInputCommandInteraction) {
    const cmdName = interaction.commandName as BotCommandName;
    if (!this.commands.some((c) => c.name === cmdName)) return;

    if (!this.isCommandEnabled(cmdName)) {
      await interaction.reply({
        content: `Command \`/${cmdName}\` is currently disabled in The Devirtualizer dashboard.`,
        ephemeral: true,
      });
      return;
    }

    if (isModerationCommand(cmdName)) {
      const startMod = Date.now();
      try {
        this.incrementCommandExecution(cmdName);
        const res = await executeModerationSlash(interaction, cmdName);
        const embed = this.buildDiscordEmbed(res);
        await interaction.reply({
          embeds: [embed],
          flags: res.ephemeral || !res.ok ? EPHEMERAL_REPLY_FLAGS : undefined,
        });
        this.addLog(res.ok ? 'command' : 'warn', 'slash', `/${cmdName} ${res.ok ? 'executed' : 'blocked'}`, {
          command: `/${cmdName}`,
          userTag: interaction.user.tag,
          guildName: interaction.guild?.name || 'DM',
          durationMs: Date.now() - startMod,
          detail: res.summary,
        });
      } catch (err: any) {
        const msg = err?.message || 'Moderation command failed';
        await interaction.reply({ content: `Error: ${msg}`, flags: EPHEMERAL_REPLY_FLAGS }).catch(() => {});
        this.addLog('error', 'slash', `/${cmdName} failed: ${msg}`, {
          command: `/${cmdName}`,
          userTag: interaction.user.tag,
          guildName: interaction.guild?.name || 'DM',
        });
      }
      return;
    }

    await interaction.deferReply();
    const start = Date.now();

    try {
      const attachment = interaction.options.getAttachment('file');
      const inlineCode = interaction.options.getString('code') || '';
      const samplePath = interaction.options.getString('sample_path') || '';
      const category = interaction.options.getString('category') || '';
      const version = interaction.options.getString('version') || '';
      const target = interaction.options.getString('target') || '';
      const obfuscatorRaw = interaction.options.getString('obfuscator');
      const obfuscatorHint: ObfuscatorHint =
        cmdName === 'lph' ? 'Luraph' : normalizeObfuscatorHint(obfuscatorRaw);
      const deobfFlag = interaction.options.getBoolean('deobfuscate');

      let sourceCode = '';
      let sourceLabel = '';

      if (attachment) {
        sourceCode = await fetchDiscordAttachmentText(attachment.url, attachment.size);
        sourceLabel = attachment.name;
      } else if (samplePath) {
        sourceCode = await fetchSampleSource(samplePath);
        sourceLabel = samplePath;
      } else if (inlineCode) {
        sourceCode = extractCodeBlockOrInline(inlineCode);
        sourceLabel = 'inline input';
      }

      const shouldPromptFirst =
        cmdName === 'deobf' &&
        !obfuscatorRaw &&
        Boolean(sourceCode.trim());

      if ((cmdName === 'deobf' || cmdName === 'lph') && !shouldPromptFirst && sourceCode.trim()) {
        const procLabel = formatShortObfuscatorLabel(undefined, obfuscatorHint);
        const inBytes = Buffer.byteLength(sourceCode, 'utf8');
        await interaction
          .editReply({ embeds: [buildProcessingEmbed(procLabel, 0, inBytes, Date.now() - start, this.emotes, this.syncedEmoteMap)] })
          .catch(() => {});
      }

      const result = await this.executeCommandCore(cmdName, {
        code: sourceCode,
        sourceLabel,
        category,
        version,
        target,
        obfuscatorHint,
        promptBeforeDeobf: shouldPromptFirst,
        deobfuscateSample: cmdName === 'get' ? Boolean(deobfFlag) : deobfFlag !== false,
      });

      const embed = this.buildDiscordEmbed(result);

      const files: AttachmentBuilder[] = [];
      if (result.attachmentContent && result.attachmentName) {
        files.push(
          new AttachmentBuilder(Buffer.from(result.attachmentContent, 'utf8'), {
            name: result.attachmentName,
          })
        );
      }

      const components = result.buttons
        ? buildDeobfActionRows(result.sessionId || null, result.selectedObfuscator, this.emotes, this.syncedEmoteMap)
        : [];

      await interaction.editReply({ embeds: [embed], files, components });

      this.addLog('command', 'slash', `/${cmdName} executed`, {
        command: `/${cmdName}`,
        userTag: interaction.user.tag,
        guildName: interaction.guild?.name || 'DM',
        durationMs: Date.now() - start,
        detail: result.summary,
      });
    } catch (err: any) {
      const msg = err?.message || 'Command failed';
      await interaction.editReply({ content: `Error: ${msg}` }).catch(() => {});
      this.addLog('error', 'slash', `/${cmdName} failed: ${msg}`, {
        command: `/${cmdName}`,
        userTag: interaction.user.tag,
        guildName: interaction.guild?.name || 'DM',
      });
    }
  }

  private async handlePrefixMessage(message: Message) {
    const usedPrefix = message.content.startsWith(this.prefix)
      ? this.prefix
      : message.content.startsWith('.')
      ? '.'
      : null;
    if (!usedPrefix) return;

    const withoutPrefix = message.content.slice(usedPrefix.length).trim();
    if (!withoutPrefix) return;

    const firstSpace = withoutPrefix.search(/\s/);
    const cmdRaw = (firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace)).toLowerCase();
    const rest = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace + 1).trim();

    if (!this.commands.some((c) => c.name === cmdRaw)) return;
    const cmdName = cmdRaw as BotCommandName;

    if (!this.isCommandEnabled(cmdName)) {
      await message.reply(`Command \`${usedPrefix}${cmdName}\` is currently disabled in the dashboard.`);
      return;
    }

    if (isModerationCommand(cmdName)) {
      const startMod = Date.now();
      try {
        this.incrementCommandExecution(cmdName);
        const res = await executeModerationPrefix(message, cmdName, rest);
        const embed = this.buildDiscordEmbed(res);
        if (cmdName === 'purge' && res.ok && message.channel && 'send' in message.channel) {
          const notice = await message.channel.send({ embeds: [embed] }).catch(() => null);
          if (notice && res.autoDeleteMs) {
            setTimeout(() => notice.delete().catch(() => {}), res.autoDeleteMs);
          }
        } else {
          await message.reply({ embeds: [embed] }).catch(() => {});
        }
        this.addLog(res.ok ? 'command' : 'warn', 'prefix', `${usedPrefix}${cmdName} ${res.ok ? 'executed' : 'blocked'}`, {
          command: `${usedPrefix}${cmdName}`,
          userTag: message.author.tag,
          guildName: message.guild?.name || 'DM',
          durationMs: Date.now() - startMod,
          detail: res.summary,
        });
      } catch (err: any) {
        const msg = err?.message || 'Moderation command failed';
        await message.reply(`Error: ${msg}`).catch(() => {});
        this.addLog('error', 'prefix', `${usedPrefix}${cmdName} failed: ${msg}`, {
          command: `${usedPrefix}${cmdName}`,
          userTag: message.author.tag,
          guildName: message.guild?.name || 'DM',
        });
      }
      return;
    }

    const start = Date.now();
    try {
      let sourceCode = '';
      let sourceLabel = '';
      let category = '';
      let version = '';
      let target = '';
      let autoDeobfOnGet = false;
      let deobfFlagPrefix = true;

      const resolveInputFromText = async (
        rawText: string,
        fallbackLabel: string
      ): Promise<{ code: string; label: string }> => {
        const samplePathMatch = validateSamplePath(rawText);
        const ghUrl = validateAllowedGitHubRawUrl(rawText);
        const jnkieUrl = resolveJunkieScriptUrl(rawText);
        if (samplePathMatch) {
          return { code: await fetchSampleSource(rawText), label: rawText };
        }
        if (ghUrl) {
          const pathPart = new URL(ghUrl).pathname.replace(/^\/terrorlua\/obfuscator-samples\/main\//, '');
          return { code: await fetchSampleSource(pathPart), label: pathPart };
        }
        if (jnkieUrl && /^https?:\/\//i.test(rawText.trim())) {
          const fetched = await fetchJunkieScript(rawText);
          return { code: fetched.code, label: fetched.url };
        }
        return { code: extractCodeBlockOrInline(rawText), label: fallbackLabel };
      };

      const attachment = pickScriptAttachment(message.attachments);
      if (attachment) {
        sourceCode = await fetchDiscordAttachmentText(attachment.url, attachment.size);
        sourceLabel = attachment.name;
      } else if (cmdName === 'get') {
        const parts = rest.split(/\s+/).filter(Boolean);
        if (parts[0] === '--deobf' || parts[0] === 'deobf') {
          autoDeobfOnGet = true;
          target = parts.slice(1).join(' ');
        } else {
          target = rest;
        }
      } else if (cmdName === 'lph' && rest) {
        const parts = rest.split(/\s+/).filter(Boolean);
        const rawFlag = parts.includes('--raw') || parts.includes('raw');
        const filteredParts = parts.filter((p) => p !== '--raw' && p !== 'raw' && p !== 'sample');
        const maybeVer = filteredParts.length <= 2 ? normalizeLuraphVersion(filteredParts.join(' ')) : null;
        const isPureTarget =
          Boolean(validateSamplePath(rest)) ||
          Boolean(validateAllowedGitHubRawUrl(rest)) ||
          Boolean(resolveJunkieScriptUrl(rest) && /^https?:\/\//i.test(rest.trim()));

        if (!isPureTarget && maybeVer && !rest.includes('\n') && !rest.includes('(') && !rest.includes('=')) {
          version = maybeVer;
          deobfFlagPrefix = !rawFlag;
        } else {
          const resolved = await resolveInputFromText(rest, 'message code');
          sourceCode = resolved.code;
          sourceLabel = resolved.label;
        }
      } else if (rest) {
        const resolved = await resolveInputFromText(rest, 'message code');
        sourceCode = resolved.code;
        sourceLabel = resolved.label;
      }

      if (!sourceCode.trim() && !version && !target && message.reference?.messageId) {
        const repliedMsg = await message.fetchReference().catch(() => null);
        if (repliedMsg) {
          const repliedAttachment = pickScriptAttachment(repliedMsg.attachments);
          if (repliedAttachment) {
            sourceCode = await fetchDiscordAttachmentText(
              repliedAttachment.url,
              repliedAttachment.size
            );
            sourceLabel = repliedAttachment.name;
          } else if (repliedMsg.content?.trim()) {
            if (cmdName === 'get') {
              target = repliedMsg.content.trim();
            } else {
              const resolved = await resolveInputFromText(
                repliedMsg.content.trim(),
                'replied message'
              );
              sourceCode = resolved.code;
              sourceLabel = resolved.label;
            }
          }
        }
      }

      const shouldShowProcess =
        (cmdName === 'lph' && (Boolean(sourceCode.trim()) || Boolean(version))) ||
        (cmdName === 'get' && autoDeobfOnGet && Boolean(target));

      let statusMsg: Message | null = null;
      if (shouldShowProcess) {
        const procLabel = cmdName === 'lph' ? 'Luraph' : 'Lua';
        const inBytes = sourceCode ? Buffer.byteLength(sourceCode, 'utf8') : 0;
        statusMsg = await message
          .reply({ embeds: [buildProcessingEmbed(procLabel, 0, inBytes, 0, this.emotes, this.syncedEmoteMap)] })
          .catch(() => null);
      }

      const result = await this.executeCommandCore(cmdName, {
        code: sourceCode,
        sourceLabel,
        category,
        version,
        target,
        obfuscatorHint: cmdName === 'lph' ? 'Luraph' : 'auto',
        promptBeforeDeobf: cmdName === 'deobf' && Boolean(sourceCode.trim()),
        deobfuscateSample: cmdName === 'get' ? autoDeobfOnGet : deobfFlagPrefix,
      });

      const embed = this.buildDiscordEmbed(result);

      const files: AttachmentBuilder[] = [];
      if (result.attachmentContent && result.attachmentName) {
        files.push(
          new AttachmentBuilder(Buffer.from(result.attachmentContent, 'utf8'), {
            name: result.attachmentName,
          })
        );
      }

      const components = result.buttons
        ? buildDeobfActionRows(result.sessionId || null, result.selectedObfuscator, this.emotes, this.syncedEmoteMap)
        : [];

      if (statusMsg) {
        await statusMsg.edit({ embeds: [embed], files, components }).catch(async () => {
          await message.reply({ embeds: [embed], files, components });
        });
      } else {
        await message.reply({ embeds: [embed], files, components });
      }

      this.addLog('command', 'prefix', `${usedPrefix}${cmdName} executed`, {
        command: `${usedPrefix}${cmdName}`,
        userTag: message.author.tag,
        guildName: message.guild?.name || 'DM',
        durationMs: Date.now() - start,
        detail: result.summary,
      });
    } catch (err: any) {
      const msg = err?.message || 'Command failed';
      await message.reply(`Error: ${msg}`).catch(() => {});
      this.addLog('error', 'prefix', `${usedPrefix}${cmdName} failed: ${msg}`, {
        command: `${usedPrefix}${cmdName}`,
        userTag: message.author.tag,
        guildName: message.guild?.name || 'DM',
      });
    }
  }

  public async runConsoleCommand(input: {
    command: BotCommandName;
    code?: string;
    samplePath?: string;
    category?: string;
    version?: string;
    target?: string;
    deobfuscate?: boolean;
    obfuscator?: ObfuscatorHint;
    sessionId?: string;
    promptOnly?: boolean;
  }): Promise<ConsoleCommandOutput> {
    if (!this.isCommandEnabled(input.command)) {
      throw new Error(`Command "${input.command}" is currently disabled.`);
    }

    let sourceCode = input.code || '';
    let sourceLabel = input.samplePath || input.target || 'workbench input';

    if (!sourceCode && input.sessionId) {
      const saved = this.pendingDeobfInputs.get(input.sessionId);
      if (saved) {
        sourceCode = saved.code;
        sourceLabel = saved.label;
      }
    }

    if (!sourceCode && input.samplePath) {
      sourceCode = await fetchSampleSource(input.samplePath);
    }

    const effectiveHint: ObfuscatorHint =
      input.command === 'lph' ? 'Luraph' : input.obfuscator || 'auto';

    const result = await this.executeCommandCore(input.command, {
      code: sourceCode,
      sourceLabel,
      category: input.category || 'WeAreDevs',
      version: input.version,
      target: input.target,
      obfuscatorHint: effectiveHint,
      promptBeforeDeobf: Boolean(input.promptOnly) && Boolean(sourceCode.trim()),
      deobfuscateSample:
        input.command === 'get'
          ? Boolean(input.deobfuscate)
          : input.deobfuscate !== undefined
          ? Boolean(input.deobfuscate)
          : true,
    });

    this.addLog('command', 'console', `Ran ${this.prefix}${input.command} from web console`, {
      command: `${this.prefix}${input.command}`,
      durationMs: result.durationMs,
      detail: result.summary,
    });

    return result;
  }

  private async executeCommandCore(
    cmd: BotCommandName,
    ctx: {
      code: string;
      sourceLabel?: string;
      category?: string;
      version?: string;
      target?: string;
      deobfuscateSample?: boolean;
      obfuscatorHint?: ObfuscatorHint;
      promptBeforeDeobf?: boolean;
    }
  ): Promise<ConsoleCommandOutput> {
    const start = Date.now();
    this.incrementCommandExecution(cmd);
    const hint: ObfuscatorHint = ctx.obfuscatorHint || 'auto';

    if (cmd === 'help') {
      const p = this.prefix || '.';
      return {
        ok: true,
        command: 'help',
        title: 'Commands',
        summary: `Available deobfuscator & moderation commands (prefix \`${p}\` or \`/\`).`,
        fields: [
          {
            name: 'Deobfuscator',
            value: [
              `\`${p}l <script | message | reply>\` — Environment dump (runtime output only)`,
              `\`${p}deobf <script | reply>\` — Deobfuscate Lua (choose obfuscator or Auto-Detect)`,
              `\`${p}detect <script | reply>\` — Auto-detect obfuscator & layers`,
              `\`${p}get <url/id>\` — Fetch script from Junkie`,
              `\`${p}lph <script | reply | v1..v14.7>\` — Deobfuscate Luraph (v1 – v14.7) or load version sample`,
            ].join('\n'),
          },
          {
            name: 'Moderation (Server Staff)',
            value: [
              `\`${p}ban <@user|id> [reason]\` · \`${p}unban <id> [reason]\` · \`${p}kick <@user|id> [reason]\``,
              `\`${p}timeout <@user|id> <10m|2h|7d|off> [reason]\` · \`${p}untimeout <@user|id> [reason]\``,
              `\`${p}purge <1-100> [@user]\` · \`${p}lock [reason]\` · \`${p}unlock [reason]\` · \`${p}slowmode <sec|off>\``,
              `\`${p}warn <@user|id> [reason]\` · \`${p}warnings <@user|id>\` · \`${p}clearwarns <@user|id>\``,
            ].join('\n'),
          },
        ],
        durationMs: Date.now() - start,
      };
    }

    if (isModerationCommand(cmd)) {
      const p = this.prefix || '.';
      const meta = MODERATION_DEFAULT_COMMANDS.find((m) => m.name === cmd);
      return {
        ok: false,
        command: cmd,
        title: 'Discord Server Command',
        summary: `\`${p}${cmd}\` / \`/${cmd}\` executes live inside a Discord server and enforces Discord role permissions.`,
        fields: meta
          ? [
              { name: 'Slash Usage', value: `\`${meta.slashSyntax}\`` },
              { name: 'Prefix Usage', value: `\`${meta.prefixSyntax}\`` },
            ]
          : [],
        durationMs: Date.now() - start,
      };
    }

    if (cmd === 'get') {
      const rawTarget = (ctx.target || ctx.code || '').trim();
      if (!rawTarget) {
        return {
          ok: false,
          command: 'get',
          title: 'Missing Junkie Target',
          summary: `Provide a \`jnkie.com\` / \`junkie-development.de\` script URL, loadstring snippet, or script ID (e.g. \`${this.prefix}get https://api.jnkie.com/api/v1/luascripts/public/<id>/download\`).`,
          fields: [],
          durationMs: Date.now() - start,
        };
      }

      const fetched = await fetchJunkieScript(rawTarget);
      const deobf = deobfuscateLua(fetched.code);

      if (ctx.deobfuscateSample) {
        return this.formatDeobfCommandOutput('get', fetched.url, deobf, start);
      }

      const previewBody =
        fetched.code.length > 900
          ? fetched.code.slice(0, 900) + '\n-- ... full script attached in jnkie_script.lua'
          : fetched.code;

      return {
        ok: true,
        command: 'get',
        title: 'Fetched Junkie API Script',
        summary: `Downloaded \`${fetched.bytes.toLocaleString()} B\` from \`${fetched.url}\` · Detected: **${deobf.obfuscator}**`,
        fields: [
          {
            name: 'Fetched Lua Source',
            value: '```lua\n' + (previewBody || '-- Empty script') + '\n```',
          },
          {
            name: 'Detected Protection',
            value:
              deobf.layers.length > 0
                ? deobf.layers.join(', ')
                : deobf.obfuscator,
          },
        ],
        attachmentName: 'jnkie_script.lua',
        attachmentContent: fetched.code,
        deobfResult: deobf,
        durationMs: Date.now() - start,
      };
    }

    if (cmd === 'lph') {
      const p = this.prefix || '.';
      if (!ctx.code.trim() && ctx.version) {
        const ver = normalizeLuraphVersion(ctx.version);
        if (!ver) {
          return {
            ok: false,
            command: 'lph',
            title: 'Unsupported Luraph Version',
            summary: `Version \`${ctx.version}\` was not recognized. Supported range: **v1** to **v14.7**.`,
            fields: [
              {
                name: 'Available Versions (v1 – v14.7)',
                value: LURAPH_VERSIONS.join(', '),
              },
            ],
            durationMs: Date.now() - start,
          };
        }

        const folder = `Luraph-${ver}`;
        const list = await listSamplesInFolder(folder);
        const smaller = list.items.filter((i) => i.size > 0 && i.size < 180_000);
        const pool = smaller.length > 0 ? smaller : list.items;
        if (pool.length === 0) {
          throw new Error(`No Luraph ${ver} samples found in terrorlua/obfuscator-samples.`);
        }
        const chosen = pool[Math.floor(Math.random() * Math.min(pool.length, 25))];
        const raw = await fetchSampleSource(chosen.path);

        if (ctx.deobfuscateSample === false) {
          return {
            ok: true,
            command: 'lph',
            title: `Luraph ${ver} Sample: ${chosen.name}`,
            summary: `Fetched \`${chosen.path}\` (${chosen.size || Buffer.byteLength(raw, 'utf8')} bytes) from \`terrorlua/obfuscator-samples\`.`,
            fields: [
              { name: 'Luraph Version', value: ver },
              { name: 'GitHub Path', value: chosen.htmlUrl },
            ],
            attachmentName: chosen.name,
            attachmentContent: raw,
            durationMs: Date.now() - start,
          };
        }

        const res = deobfuscateLua(raw, { obfuscatorHint: 'Luraph' });
        return this.formatDeobfCommandOutput('lph', chosen.path, res, start, 'Luraph');
      }

      if (!ctx.code.trim()) {
        return {
          ok: true,
          command: 'lph',
          title: 'Luraph Deobfuscator (.lph · v1 – v14.7)',
          summary: `Attach a Luraph \`.lua\` file, paste code, pass a Junkie URL, or fetch any version sample with \`${p}lph <version>\`.`,
          fields: [
            {
              name: 'Usage Examples',
              value: [
                `\`${p}lph <lua code / .lua file>\` — Deobfuscate pasted or attached Luraph script`,
                `\`${p}lph v14.7\` — Fetch & deobfuscate a live Luraph v14.7 sample`,
                `\`${p}lph v13.8\` / \`${p}lph v10.2\` / \`${p}lph v1\` — Test legacy or modern Luraph tiers`,
              ].join('\n'),
            },
            {
              name: `Supported Luraph Versions (${LURAPH_VERSIONS.length})`,
              value: LURAPH_VERSIONS.join(', '),
            },
          ],
          durationMs: Date.now() - start,
        };
      }

      const res = deobfuscateLua(ctx.code, { obfuscatorHint: 'Luraph' });
      return this.formatDeobfCommandOutput(
        'lph',
        ctx.sourceLabel || 'luraph_script.lua',
        res,
        start,
        'Luraph'
      );
    }

    if (!ctx.code || !ctx.code.trim()) {
      if (cmd === 'deobf') {
        const p = this.prefix || '.';
        return {
          ok: true,
          command: cmd,
          title: 'Select Obfuscator to Deobfuscate',
          summary: `Choose an obfuscator below (or click **Auto-Detect** if unsure) to paste your script, or run \`${p}deobf <code / .lua file / url>\`.`,
          fields: [],
          buttons: OBFUSCATOR_OPTIONS.map((o) => ({
            id: o.id,
            label: o.label,
            active: false,
            icon: this.emotes.menuIcons[o.id] || DEFAULT_EMOTES.menuIcons[o.id],
          })),
          durationMs: Date.now() - start,
        };
      }
      return {
        ok: false,
        command: cmd,
        title: `Missing Lua Input for ${cmd}`,
        summary: 'Attach a `.lua` / `.txt` file, paste Lua code, or pass a Junkie / sample path.',
        fields: [],
        durationMs: Date.now() - start,
      };
    }

    if (cmd === 'deobf' && ctx.promptBeforeDeobf) {
      const sessionId = this.saveDeobfSession(ctx.code, ctx.sourceLabel || 'script.lua');
      const bytes = Buffer.byteLength(ctx.code, 'utf8');
      return {
        ok: true,
        command: cmd,
        title: 'Select Obfuscator to Deobfuscate',
        summary: `Script ready (\`${ctx.sourceLabel || 'script.lua'}\` · ${bytes.toLocaleString()} B). Click an obfuscator below, or click **Auto-Detect** if you don't know.`,
        fields: [],
        sessionId,
        buttons: OBFUSCATOR_OPTIONS.map((o) => ({
          id: o.id,
          label: o.label,
          active: false,
          icon: this.emotes.menuIcons[o.id] || DEFAULT_EMOTES.menuIcons[o.id],
        })),
        durationMs: Date.now() - start,
      };
    }

    const res = deobfuscateLua(ctx.code, { obfuscatorHint: hint });
    const sessionId =
      cmd === 'deobf'
        ? this.saveDeobfSession(ctx.code, ctx.sourceLabel || 'script.lua')
        : undefined;
    return this.formatDeobfCommandOutput(
      cmd,
      ctx.sourceLabel || 'script.lua',
      res,
      start,
      hint,
      sessionId
    );
  }

  private formatDeobfCommandOutput(
    cmd: BotCommandName,
    label: string,
    res: DeobfuscateResult,
    start: number,
    hint: ObfuscatorHint = 'auto',
    sessionId?: string
  ): ConsoleCommandOutput {
    if (!res.success) {
      return {
        ok: false,
        command: cmd,
        title: `Failed to parse ${label}`,
        summary: res.error || 'Unknown deobfuscation error.',
        fields: [],
        deobfResult: res,
        durationMs: Date.now() - start,
      };
    }

    if (cmd === 'l') {
      const outputLines = res.envDump?.outputLines || [];
      const outputText =
        outputLines.length > 0 ? outputLines.join('\n') : '-- No runtime output emitted';
      const preview =
        outputText.length > 940
          ? outputText.slice(0, 940) + '\n-- ... full output attached in env_output.txt'
          : outputText;

      return {
        ok: true,
        command: cmd,
        title: 'Environment Output',
        summary: `\`${label}\` · ${res.obfuscator} · ${res.durationMs}ms`,
        fields: [
          {
            name: 'Output',
            value: '```lua\n' + preview + '\n```',
          },
        ],
        ...(outputLines.length > 0
          ? {
              attachmentName: 'env_output.txt',
              attachmentContent: outputText,
            }
          : {}),
        deobfResult: res,
        durationMs: Date.now() - start,
      };
    }

    if (cmd === 'detect') {
      return {
        ok: true,
        command: cmd,
        title: `Obfuscator Detected: ${res.obfuscator}`,
        summary: `Scanned \`${label}\` (${res.inputBytes.toLocaleString()} bytes) in ${res.durationMs}ms.`,
        fields: [
          {
            name: 'Detected Protection Layers',
            value: res.layers.length > 0 ? res.layers.map((l) => `• ${l}`).join('\n') : 'None detected',
          },
          {
            name: 'Constants & Expressions',
            value: `Pool entries: ${res.stats.poolCount} · Folded math: ${res.stats.foldedExpressions} · Inlined lookups: ${res.stats.inlinedLookups}`,
          },
          ...(res.urls.length > 0
            ? [{ name: 'Detected URLs', value: res.urls.slice(0, 6).join('\n') }]
            : []),
        ],
        deobfResult: res,
        durationMs: Date.now() - start,
      };
    }

    // deobf / lph / get -> clean Deobfuscated Output menu matching Discord screenshot
    const sourceText = res.deobfuscatedCode || '';
    const allLines = sourceText.replace(/\r\n/g, '\n').trimEnd().split('\n');
    const previewLines = sourceText.trim() ? allLines.slice(0, 5) : ['-- Empty output'];
    const remainingLines = sourceText.trim() ? Math.max(allLines.length - previewLines.length, 0) : 0;
    const previewText = previewLines.join('\n').slice(0, 900);
    const shortName = formatShortObfuscatorLabel(res.obfuscator, hint);
    const totalMs = Math.max(Date.now() - start, res.durationMs);
    const generatedSeconds = (totalMs / 1000).toFixed(4);

    const showButtons = cmd === 'deobf';
    const modeLabel =
      hint === 'auto'
        ? 'Auto-Detect'
        : OBFUSCATOR_OPTIONS.find((o) => o.id === hint)?.label || hint;

    return {
      ok: true,
      command: cmd,
      title: `${shortName} Deobfuscated!`,
      summary: `\`${label}\` · Mode: **${modeLabel}** · ${res.inputBytes.toLocaleString()} B → ${res.outputBytes.toLocaleString()} B · ${generatedSeconds}s`,
      fields: [
        {
          name: 'Preview (first 5 lines):',
          value:
            '```lua\n' +
            previewText +
            (remainingLines > 0 ? `\n\n... and ${remainingLines.toLocaleString()} more!` : '') +
            '\n```',
        },
      ],
      attachmentName: 'deobfuscated.lua',
      attachmentContent: sourceText,
      deobfResult: res,
      isDoneDeobfMenu: true,
      obfuscatorShortName: shortName,
      previewText,
      remainingLines,
      generatedSeconds,
      ...(showButtons
        ? {
            sessionId,
            selectedObfuscator: hint,
            buttons: OBFUSCATOR_OPTIONS.map((o) => ({
              id: o.id,
              label: o.label,
              active: o.id === hint,
              icon: this.emotes.menuIcons[o.id] || DEFAULT_EMOTES.menuIcons[o.id],
            })),
          }
        : {}),
      durationMs: totalMs,
    };
  }

  public async updateConfig(opts: {
    prefix?: string;
    toggleCommand?: { name: BotCommandName; enabled: boolean };
    resyncSlash?: boolean;
    emotes?: Partial<BotEmoteConfig>;
  }): Promise<BotStatusSnapshot> {
    if (opts.prefix && opts.prefix.trim()) {
      this.prefix = opts.prefix.trim().slice(0, 5);
      this.addLog('info', 'system', `Updated command prefix to "${this.prefix}".`);
    }

    if (opts.emotes) {
      if (opts.emotes.doneIcon !== undefined) {
        this.emotes.doneIcon = sanitizeEmoteString(opts.emotes.doneIcon, DEFAULT_EMOTES.doneIcon);
      }
      if (opts.emotes.loadingIcon !== undefined) {
        this.emotes.loadingIcon = sanitizeEmoteString(opts.emotes.loadingIcon, DEFAULT_EMOTES.loadingIcon);
      }
      if (opts.emotes.stepDoneIcon !== undefined) {
        this.emotes.stepDoneIcon = sanitizeEmoteString(opts.emotes.stepDoneIcon, DEFAULT_EMOTES.stepDoneIcon);
      }
      if (opts.emotes.pendingIcon !== undefined) {
        this.emotes.pendingIcon = sanitizeEmoteString(opts.emotes.pendingIcon, DEFAULT_EMOTES.pendingIcon);
      }
      if (opts.emotes.menuIcons && typeof opts.emotes.menuIcons === 'object') {
        for (const opt of OBFUSCATOR_OPTIONS) {
          const val = opts.emotes.menuIcons[opt.id];
          if (typeof val === 'string') {
            this.emotes.menuIcons[opt.id] = sanitizeEmoteString(
              val,
              DEFAULT_EMOTES.menuIcons[opt.id] || ''
            );
          }
        }
      }
      this.persistEmotes();
      this.addLog('info', 'system', 'Updated Discord bot icons & menu emotes.');
    }

    if (opts.toggleCommand) {
      const target = this.commands.find((c) => c.name === opts.toggleCommand!.name);
      if (target) {
        target.enabled = opts.toggleCommand.enabled;
        this.addLog(
          'info',
          'system',
          `Command "${target.name}" ${target.enabled ? 'enabled' : 'disabled'}.`
        );
      }
    }

    if (opts.resyncSlash) {
      if (this.status === 'connected' && this.client?.user && this.client.token) {
        await this.syncSlashCommands(this.client.token, this.client.user.id);
      } else {
        throw new Error('Connect the bot before re-syncing Discord slash commands.');
      }
    }

    this.emit('update', this.getSnapshot());
    return this.getSnapshot();
  }

  public async syncEmotelyIcons(onlyUnsynced = false): Promise<{
    results: DiscordEmojiSyncResult[];
    snapshot: BotStatusSnapshot;
  }> {
    if (this.status !== 'connected' || !this.client?.user || !this.client.token) {
      throw new Error('Connect your Discord bot first to upload Emotely links as Application Emojis.');
    }

    const token = this.client.token;
    const appId = this.client.user.id;
    const entries: Array<{ key: string; url: string }> = [];

    if (extractEmotelyId(this.emotes.doneIcon)) {
      entries.push({ key: 'doneIcon', url: this.emotes.doneIcon });
    }
    if (extractEmotelyId(this.emotes.loadingIcon)) {
      entries.push({ key: 'loadingIcon', url: this.emotes.loadingIcon });
    }
    if (extractEmotelyId(this.emotes.stepDoneIcon)) {
      entries.push({ key: 'stepDoneIcon', url: this.emotes.stepDoneIcon });
    }
    if (extractEmotelyId(this.emotes.pendingIcon)) {
      entries.push({ key: 'pendingIcon', url: this.emotes.pendingIcon });
    }
    for (const opt of OBFUSCATOR_OPTIONS) {
      const val = this.emotes.menuIcons[opt.id];
      if (val && extractEmotelyId(val)) {
        entries.push({ key: `menu:${opt.id}`, url: val });
      }
    }

    const toSync: Array<{ key: string; url: string }> = [];
    for (const entry of entries) {
      if (!onlyUnsynced) {
        toSync.push(entry);
        continue;
      }
      const id = extractEmotelyId(entry.url);
      if (!id) continue;
      const existing = this.syncedEmoteMap.get(id);
      if (!existing) {
        toSync.push(entry);
      } else if (!existing.startsWith('<a:')) {
        try {
          const info = await resolveEmotelyMedia(entry.url);
          if (info.animated) toSync.push(entry);
        } catch {
          // Keep existing synced emoji
        }
      }
    }

    const results: DiscordEmojiSyncResult[] = [];
    for (const entry of toSync) {
      const id = extractEmotelyId(entry.url);
      const res = await uploadEmotelyToApplicationEmoji(token, appId, entry.key, entry.url);
      results.push(res);
      if (res.ok && res.emojiString && id) {
        this.syncedEmoteMap.set(id, res.emojiString);
      } else if (!res.ok && res.error) {
        this.addLog('warn', 'gateway', `Emote sync (${entry.key}): ${res.error}`);
      }
    }

    const okCount = results.filter((r) => r.ok).length;
    if (okCount > 0) {
      this.persistEmotes();
      this.emit('update', this.getSnapshot());
    }
    if (toSync.length > 0) {
      this.addLog(
        okCount === toSync.length ? 'success' : 'warn',
        'gateway',
        `Synced ${okCount}/${toSync.length} Emotely link(s) to Discord Application Emojis.`
      );
    }

    return { results, snapshot: this.getSnapshot() };
  }

  public async disconnect(silent = false): Promise<BotStatusSnapshot> {
    if (this.client) {
      await this.client.destroy().catch(() => {});
      this.client = null;
    }
    this.status = 'disconnected';
    this.connectedAt = null;
    this.slashSynced = false;
    this.errorMessage = undefined;
    if (!silent) {
      this.addLog('info', 'gateway', 'Disconnected from Discord Gateway.');
    } else {
      this.emit('update', this.getSnapshot());
    }
    return this.getSnapshot();
  }
}

export const discordBotManager = new DiscordBotManager();
