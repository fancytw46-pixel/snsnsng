export interface BotFileEntry {
  path: string;
  size: number;
  binary: boolean;
  category: string;
}

export interface BotManifest {
  archiveName: string;
  rootFolder: string;
  fileCount: number;
  totalBytes: number;
  files: BotFileEntry[];
}

export interface BotFileContent {
  path: string;
  size: number;
  lines: number;
  content: string;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

export interface LiveBotLogEntry {
  id: number;
  timestamp: string;
  stream: 'stdout' | 'stderr' | 'system';
  line: string;
}

export interface LiveBotStatus {
  status: 'stopped' | 'starting' | 'online' | 'error';
  prefix: '.';
  hasEnvToken: boolean;
  botTag: string | null;
  guildCount: number | null;
  startedAt: string | null;
  uptimeSeconds: number;
  lastError: string | null;
  logs: LiveBotLogEntry[];
}

