export type ObfuscatorFamily =
  | 'WeAreDevs v1.0.0 (Prometheus)'
  | 'Prometheus (Weak)'
  | 'Prometheus (Medium)'
  | 'Prometheus (Strong / Anti-Tamper)'
  | 'Prometheus (Custom / Unknown)'
  | 'IronBrew2 (Lua VM)'
  | 'LuaObfuscator (ChaoticGood)'
  | 'LuaObfuscator (ChaoticEvil)'
  | 'MoonVeil (v1.4.5)'
  | 'MoonVeil (2.0.26)'
  | 'MoonSec (V2)'
  | 'MoonSec (V3)'
  | 'PSU (4.5)'
  | 'PSU (5.0)'
  | 'Luraph (v1–v12)'
  | 'Luraph (v13)'
  | 'Luraph (v14)'
  | 'Luraph (v15)'
  | 'Minified / Escaped Lua'
  | 'Plain Lua';

export interface SecurityIndicator {
  severity: 'high' | 'medium' | 'info';
  category: string;
  detail: string;
}

export interface ConstantPoolEntry {
  index: number;
  value: string;
  kind: 'string' | 'url' | 'api' | 'encrypted_binary' | 'identifier';
}

export type ObfuscatorHint =
  | 'auto'
  | 'WeAreDevs'
  | 'Prometheus'
  | 'MoonVeil-1.4.5'
  | 'MoonVeil-2.0.26'
  | 'MoonSec-V2'
  | 'MoonSec-V3'
  | 'PSU-4.5'
  | 'PSU-5.0'
  | 'IronBrew2'
  | 'LuaObfuscator'
  | 'Luraph';

export interface EnvDumpGlobalRead {
  name: string;
  kind: string;
  count: number;
}

export interface EnvDumpGlobalWrite {
  name: string;
  value: string;
}

export interface EnvDumpResult {
  globalsRead: EnvDumpGlobalRead[];
  globalsWritten: EnvDumpGlobalWrite[];
  eventLog: string[];
  outputLines: string[];
}

export interface DeobfuscateResult {
  success: boolean;
  error?: string;
  obfuscator: ObfuscatorFamily;
  selectedObfuscator?: ObfuscatorHint;
  layers: string[];
  durationMs: number;
  inputBytes: number;
  outputBytes: number;
  deobfuscatedCode: string;
  reconstructedTraceCode: string;
  constants: ConstantPoolEntry[];
  decryptedRuntimeStrings: string[];
  apiCalls: string[];
  urls: string[];
  securityIndicators: SecurityIndicator[];
  envDump?: EnvDumpResult;
  stats: {
    poolCount: number;
    readablePoolCount: number;
    runtimeDecryptedCount: number;
    foldedExpressions: number;
    inlinedLookups: number;
    sandboxCalls: number;
    sandboxError?: string;
  };
}

export const LURAPH_VERSIONS = [
  'v1',
  'v2',
  'v3',
  'v4',
  'v5.1',
  'v6.3',
  'v7.2.3',
  'v8.0',
  'v9.2',
  'v10.2',
  'v11.1',
  'v11.3',
  'v11.5',
  'v11.6',
  'v11.8.1',
  'v12.2',
  'v13.2.1',
  'v13.4.3',
  'v13.4.5',
  'v13.5.3',
  'v13.5.4',
  'v13.5.6',
  'v13.5.8',
  'v13.5.9',
  'v13.6.6',
  'v13.6.7',
  'v13.7',
  'v13.8',
  'v13.8.1',
  'v14.0.2',
  'v14.0.3',
  'v14.1',
  'v14.2',
  'v14.3',
  'v14.4',
  'v14.4.1',
  'v14.4.2',
  'v14.5',
  'v14.5.1',
  'v14.5.2',
  'v14.6',
  'v14.6.0',
  'v14.6.2',
  'v14.7',
] as const;

export type LuraphVersion = (typeof LURAPH_VERSIONS)[number];
export type LuraphSampleFolderName = `Luraph-${LuraphVersion}`;

export type SampleFolderName =
  | 'WeAreDevs'
  | 'Weak'
  | 'Medium'
  | 'Strong'
  | 'unknown'
  | 'IronBrew2'
  | 'ChaoticGood'
  | 'ChaoticEvil'
  | 'MoonVeil-1.4.5'
  | 'MoonVeil-2.0.26'
  | 'MoonSec-V2'
  | 'MoonSec-V3'
  | 'PSU-4.5'
  | 'PSU-5.0'
  | LuraphSampleFolderName;

export interface SampleFolder {
  name: SampleFolderName;
  description: string;
  count: number;
}

export interface SampleFileItem {
  name: string;
  path: string;
  size: number;
  folder: string;
  downloadUrl: string;
  htmlUrl: string;
}

export type BotCommandName =
  | 'deobf'
  | 'lph'
  | 'l'
  | 'detect'
  | 'get'
  | 'help'
  | 'ban'
  | 'unban'
  | 'kick'
  | 'timeout'
  | 'untimeout'
  | 'purge'
  | 'lock'
  | 'unlock'
  | 'slowmode'
  | 'warn'
  | 'warnings'
  | 'clearwarns';

export interface BotCommandConfig {
  name: BotCommandName;
  description: string;
  usage: string;
  slashSyntax: string;
  prefixSyntax: string;
  enabled: boolean;
  executions: number;
}

export interface BotLogEntry {
  id: string;
  timestamp: string;
  level: 'info' | 'success' | 'warn' | 'error' | 'command';
  source: 'gateway' | 'slash' | 'prefix' | 'console' | 'system';
  message: string;
  detail?: string;
  userTag?: string;
  guildName?: string;
  command?: string;
  durationMs?: number;
}

export interface BotGuildInfo {
  id: string;
  name: string;
  memberCount: number;
  iconUrl: string | null;
}

export const DEOBF_PROCESS_STAGES = [
  'Analyzing protection profile',
  'Recovering protected control flow',
  'Reconstructing bytecode',
  'Decompiling',
  'Cleaning and formatting source',
  'Validating Luau',
  'Preparing download',
] as const;

export interface BotEmoteConfig {
  doneIcon: string;
  loadingIcon: string;
  stepDoneIcon: string;
  pendingIcon: string;
  menuIcons: Partial<Record<ObfuscatorHint, string>>;
}

export interface BotStatusSnapshot {
  status: 'disconnected' | 'connecting' | 'connected' | 'error';
  error?: string;
  hasEnvToken: boolean;
  botUser: {
    id: string;
    username: string;
    tag: string;
    avatarUrl: string | null;
  } | null;
  prefix: string;
  slashSynced: boolean;
  slashCommandCount: number;
  pingMs: number | null;
  uptimeSeconds: number;
  connectedAt: string | null;
  guilds: BotGuildInfo[];
  commands: BotCommandConfig[];
  emotes: BotEmoteConfig;
  logs: BotLogEntry[];
}

