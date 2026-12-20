import fs from 'node:fs';
import path from 'node:path';
import {
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  type Message,
  type PermissionResolvable,
  type TextChannel,
  type NewsChannel,
} from 'discord.js';
import type { BotCommandConfig, BotCommandName } from '../src/types/deobfuscator.ts';

export type ModerationCommandName =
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

export const MODERATION_COMMAND_NAMES = new Set<string>([
  'ban',
  'unban',
  'kick',
  'timeout',
  'untimeout',
  'purge',
  'lock',
  'unlock',
  'slowmode',
  'warn',
  'warnings',
  'clearwarns',
]);

export function isModerationCommand(name: string): name is ModerationCommandName {
  return MODERATION_COMMAND_NAMES.has(name);
}

export const MODERATION_DEFAULT_COMMANDS: BotCommandConfig[] = [
  {
    name: 'ban',
    description: 'Ban a member or user ID from the server (optional message purge days)',
    usage: 'ban <@user | user_id> [reason]',
    slashSyntax: '/ban user:<user> [reason] [delete_days:0-7]',
    prefixSyntax: '.ban <@user|id> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'unban',
    description: 'Remove a ban for a user ID in this server',
    usage: 'unban <user_id> [reason]',
    slashSyntax: '/unban user_id:<id> [reason]',
    prefixSyntax: '.unban <user_id> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'kick',
    description: 'Kick a member from the server',
    usage: 'kick <@user | user_id> [reason]',
    slashSyntax: '/kick user:<member> [reason]',
    prefixSyntax: '.kick <@user|id> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'timeout',
    description: 'Timeout (mute) a member for a duration (e.g. 10m, 2h, 7d, max 28d)',
    usage: 'timeout <@user | user_id> <duration> [reason]',
    slashSyntax: '/timeout user:<member> duration:<10m|2h|7d> [reason]',
    prefixSyntax: '.timeout <@user|id> <duration> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'untimeout',
    description: 'Clear an active timeout on a member',
    usage: 'untimeout <@user | user_id> [reason]',
    slashSyntax: '/untimeout user:<member> [reason]',
    prefixSyntax: '.untimeout <@user|id> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'purge',
    description: 'Bulk-delete 1–100 recent messages (optionally filtered to one user)',
    usage: 'purge <1-100> [@user]',
    slashSyntax: '/purge amount:<1-100> [user]',
    prefixSyntax: '.purge <1-100> [@user]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'lock',
    description: 'Lock the current channel so @everyone cannot send messages',
    usage: 'lock [reason]',
    slashSyntax: '/lock [reason]',
    prefixSyntax: '.lock [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'unlock',
    description: 'Unlock the current channel (restore @everyone Send Messages)',
    usage: 'unlock [reason]',
    slashSyntax: '/unlock [reason]',
    prefixSyntax: '.unlock [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'slowmode',
    description: 'Set channel slowmode (0–21600s, e.g. 10s, 2m, or off)',
    usage: 'slowmode <seconds | duration | off> [reason]',
    slashSyntax: '/slowmode duration:<seconds|off> [reason]',
    prefixSyntax: '.slowmode <seconds|off> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'warn',
    description: 'Issue and save a moderation warning for a member',
    usage: 'warn <@user | user_id> [reason]',
    slashSyntax: '/warn user:<member> [reason]',
    prefixSyntax: '.warn <@user|id> [reason]',
    enabled: true,
    executions: 0,
  },
  {
    name: 'warnings',
    description: 'View saved moderation warnings for a user in this server',
    usage: 'warnings <@user | user_id>',
    slashSyntax: '/warnings user:<user>',
    prefixSyntax: '.warnings <@user|id>',
    enabled: true,
    executions: 0,
  },
  {
    name: 'clearwarns',
    description: 'Clear all saved moderation warnings for a user in this server',
    usage: 'clearwarns <@user | user_id>',
    slashSyntax: '/clearwarns user:<user>',
    prefixSyntax: '.clearwarns <@user|id>',
    enabled: true,
    executions: 0,
  },
];

export function buildModerationSlashCommands() {
  return [
    new SlashCommandBuilder()
      .setName('ban')
      .setDescription('Ban a member or user ID from the server')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Member or user to ban').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for the ban').setRequired(false)
      )
      .addIntegerOption((opt) =>
        opt
          .setName('delete_days')
          .setDescription('Delete recent messages from this user (0–7 days)')
          .setMinValue(0)
          .setMaxValue(7)
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('unban')
      .setDescription('Unban a user by Discord ID')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
      .addStringOption((opt) =>
        opt.setName('user_id').setDescription('Discord user ID (17–20 digits)').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for the unban').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('kick')
      .setDescription('Kick a member from the server')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Member to kick').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for the kick').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('timeout')
      .setDescription('Timeout a member for a duration (max 28d; use 0/off to clear)')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Member to timeout').setRequired(true)
      )
      .addStringOption((opt) =>
        opt
          .setName('duration')
          .setDescription('e.g. 30s, 10m, 2h, 7d, or off to clear')
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for the timeout').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('untimeout')
      .setDescription('Remove an active timeout from a member')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Member to untimeout').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for removing the timeout').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('purge')
      .setDescription('Bulk-delete 1–100 recent messages in this channel')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
      .addIntegerOption((opt) =>
        opt
          .setName('amount')
          .setDescription('Number of messages to delete (1–100)')
          .setMinValue(1)
          .setMaxValue(100)
          .setRequired(true)
      )
      .addUserOption((opt) =>
        opt
          .setName('user')
          .setDescription('Only delete messages sent by this user')
          .setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('lock')
      .setDescription('Lock the current channel for @everyone')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for locking the channel').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('unlock')
      .setDescription('Unlock the current channel for @everyone')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for unlocking the channel').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('slowmode')
      .setDescription('Set channel slowmode (0–21600s, e.g. 10s, 5m, or off)')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .addStringOption((opt) =>
        opt
          .setName('duration')
          .setDescription('Seconds or duration (e.g. 10s, 2m, 1h, off)')
          .setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for changing slowmode').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('warn')
      .setDescription('Warn a member and record the warning')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('Member to warn').setRequired(true)
      )
      .addStringOption((opt) =>
        opt.setName('reason').setDescription('Reason for the warning').setRequired(false)
      ),
    new SlashCommandBuilder()
      .setName('warnings')
      .setDescription('List saved warnings for a user')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('User to inspect').setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName('clearwarns')
      .setDescription('Clear all saved warnings for a user')
      .setContexts(InteractionContextType.Guild)
      .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
      .addUserOption((opt) =>
        opt.setName('user').setDescription('User whose warnings to clear').setRequired(true)
      ),
  ].map((cmd) => cmd.toJSON());
}

export interface ModerationActionResult {
  ok: boolean;
  command: BotCommandName;
  title: string;
  summary: string;
  fields: Array<{ name: string; value: string }>;
  durationMs: number;
  ephemeral?: boolean;
  /** Optional short auto-delete delay (ms) for prefix purge confirmation notices. */
  autoDeleteMs?: number;
}

interface StoredWarning {
  id: string;
  reason: string;
  moderatorId: string;
  moderatorTag: string;
  createdAt: string;
}

type GuildWarningsMap = Record<string, Record<string, StoredWarning[]>>;

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000;
const MAX_SLOWMODE_SECONDS = 21_600;
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_WARNINGS_PER_USER = 100;
const MOD_STORE_PATH = path.resolve(process.cwd(), 'data', 'bot-mod.json');

class WarningStore {
  private data: GuildWarningsMap = {};
  private loaded = false;

  private ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (!fs.existsSync(MOD_STORE_PATH)) return;
      const parsed = JSON.parse(fs.readFileSync(MOD_STORE_PATH, 'utf8'));
      if (parsed && typeof parsed === 'object' && parsed.warnings && typeof parsed.warnings === 'object') {
        this.data = parsed.warnings as GuildWarningsMap;
      }
    } catch {
      this.data = {};
    }
  }

  private persist() {
    try {
      fs.mkdirSync(path.dirname(MOD_STORE_PATH), { recursive: true });
      fs.writeFileSync(MOD_STORE_PATH, JSON.stringify({ warnings: this.data }, null, 2), 'utf8');
    } catch {
      // Ignore ephemeral filesystem errors
    }
  }

  add(guildId: string, userId: string, entry: Omit<StoredWarning, 'id' | 'createdAt'>): StoredWarning {
    this.ensureLoaded();
    if (!this.data[guildId]) this.data[guildId] = {};
    const list = this.data[guildId][userId] || [];
    const warning: StoredWarning = {
      id: `W-${Date.now().toString(36).toUpperCase().slice(-5)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
      reason: entry.reason,
      moderatorId: entry.moderatorId,
      moderatorTag: entry.moderatorTag,
      createdAt: new Date().toISOString(),
    };
    list.push(warning);
    if (list.length > MAX_WARNINGS_PER_USER) {
      list.splice(0, list.length - MAX_WARNINGS_PER_USER);
    }
    this.data[guildId][userId] = list;
    this.persist();
    return warning;
  }

  list(guildId: string, userId: string): StoredWarning[] {
    this.ensureLoaded();
    return [...(this.data[guildId]?.[userId] || [])];
  }

  clear(guildId: string, userId: string): number {
    this.ensureLoaded();
    const list = this.data[guildId]?.[userId];
    if (!list || list.length === 0) return 0;
    const count = list.length;
    delete this.data[guildId][userId];
    if (Object.keys(this.data[guildId]).length === 0) {
      delete this.data[guildId];
    }
    this.persist();
    return count;
  }
}

const warningStore = new WarningStore();

function parseUserId(raw: string): string | null {
  const trimmed = raw.trim();
  const mention = trimmed.match(/^<@!?(\d{17,20})>$/);
  if (mention) return mention[1];
  if (/^\d{17,20}$/.test(trimmed)) return trimmed;
  return null;
}

function sanitizeReason(raw: string | null | undefined, fallback = 'No reason provided'): string {
  const cleaned = (raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return fallback;
  return cleaned.slice(0, 450);
}

function buildAuditReason(modTag: string, modId: string, reason: string): string {
  return `by ${modTag} (${modId}): ${reason}`.slice(0, 512);
}

/**
 * Parse a Discord timeout duration (ms). Returns:
 * - `0` when the user asks to clear the timeout (`0`, `off`, `clear`, `none`)
 * - positive ms clamped to `[1000, MAX_TIMEOUT_MS]`
 * - `null` when invalid
 */
export function parseDurationMs(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === '0' || s === 'off' || s === 'clear' || s === 'none' || s === 'remove') {
    return 0;
  }
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)?$/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = m[2] || 'm';
  let mult = 60_000;
  if (unit.startsWith('s')) mult = 1_000;
  else if (unit.startsWith('m')) mult = 60_000;
  else if (unit.startsWith('h')) mult = 3_600_000;
  else if (unit.startsWith('d')) mult = 86_400_000;
  else if (unit.startsWith('w')) mult = 7 * 86_400_000;
  const ms = Math.round(val * mult);
  if (!Number.isFinite(ms) || ms < 1_000) return null;
  return Math.min(ms, MAX_TIMEOUT_MS);
}

export function parseSlowmodeSeconds(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === '0' || s === 'off' || s === 'clear' || s === 'none' || s === 'disable') {
    return 0;
  }
  const m = s.match(/^(\d+)\s*(s|sec|secs|m|min|mins|h|hr|hrs)?$/);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val < 0) return null;
  const unit = m[2] || 's';
  let mult = 1;
  if (unit.startsWith('m')) mult = 60;
  else if (unit.startsWith('h')) mult = 3600;
  const seconds = val * mult;
  return Math.min(seconds, MAX_SLOWMODE_SECONDS);
}

function formatDuration(ms: number): string {
  if (ms <= 0) return '0s';
  const totalSec = Math.round(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (s && parts.length < 2) parts.push(`${s}s`);
  return parts.join(' ') || '1s';
}

function fail(
  command: BotCommandName,
  start: number,
  title: string,
  summary: string,
  ephemeral = true
): ModerationActionResult {
  return {
    ok: false,
    command,
    title,
    summary,
    fields: [],
    durationMs: Date.now() - start,
    ephemeral,
  };
}

function isLockableChannel(channel: unknown): channel is TextChannel | NewsChannel {
  return (
    Boolean(channel) &&
    typeof channel === 'object' &&
    'permissionOverwrites' in (channel as object) &&
    'setRateLimitPerUser' in (channel as object) &&
    !(channel as { isThread?: () => boolean }).isThread?.()
  );
}

async function resolveMembers(
  guild: Guild,
  callerId: string
): Promise<{ caller: GuildMember; me: GuildMember } | null> {
  const caller = await guild.members.fetch(callerId).catch(() => null);
  const me = guild.members.me || (await guild.members.fetchMe().catch(() => null));
  if (!caller || !me) return null;
  return { caller, me };
}

function checkPerm(
  caller: GuildMember,
  me: GuildMember,
  perm: PermissionResolvable,
  permLabel: string,
  command: BotCommandName,
  start: number,
  requireBotPerm = true
): ModerationActionResult | null {
  if (!caller.permissions.has(perm)) {
    return fail(command, start, 'Missing Permission', `You need the **${permLabel}** permission to use \`${command}\`.`);
  }
  if (requireBotPerm && !me.permissions.has(perm)) {
    return fail(command, start, 'Bot Missing Permission', `I need the **${permLabel}** permission to run \`${command}\`.`);
  }
  return null;
}

function checkHierarchy(
  guild: Guild,
  caller: GuildMember,
  me: GuildMember,
  target: GuildMember,
  command: BotCommandName,
  start: number
): ModerationActionResult | null {
  if (target.id === caller.id) {
    return fail(command, start, 'Invalid Target', 'You cannot target yourself.');
  }
  if (target.id === me.id) {
    return fail(command, start, 'Invalid Target', 'I cannot target myself.');
  }
  if (target.id === guild.ownerId) {
    return fail(command, start, 'Protected Target', 'Cannot moderate the server owner.');
  }
  if (caller.id !== guild.ownerId && caller.roles.highest.position <= target.roles.highest.position) {
    return fail(
      command,
      start,
      'Role Hierarchy Blocked',
      `Your highest role must be above <@${target.id}>'s highest role.`
    );
  }
  if (me.roles.highest.position <= target.roles.highest.position) {
    return fail(
      command,
      start,
      'Bot Role Too Low',
      `Move my highest role above <@${target.id}>'s highest role in Server Settings.`
    );
  }
  return null;
}

interface ModContext {
  guild: Guild;
  channel: GuildTextBasedChannel | null;
  callerId: string;
  callerTag: string;
  cmd: ModerationCommandName;
  targetUserId?: string | null;
  durationRaw?: string;
  amount?: number | null;
  deleteDays?: number;
  reason?: string;
  prefixMessage?: Message;
}

async function runModerationAction(ctx: ModContext): Promise<ModerationActionResult> {
  const start = Date.now();
  const { guild, cmd } = ctx;
  const members = await resolveMembers(guild, ctx.callerId);
  if (!members) {
    return fail(cmd, start, 'Member Lookup Failed', 'Could not fetch caller or bot member record in this server.');
  }
  const { caller, me } = members;
  const reason = sanitizeReason(ctx.reason);
  const auditReason = buildAuditReason(ctx.callerTag, ctx.callerId, reason);

  if (cmd === 'ban') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.BanMembers, 'Ban Members', cmd, start);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid User', 'Provide a valid `@user` mention or Discord user ID (17–20 digits).');
    }
    if (targetId === caller.id) return fail(cmd, start, 'Invalid Target', 'You cannot ban yourself.');
    if (targetId === me.id) return fail(cmd, start, 'Invalid Target', 'I cannot ban myself.');
    if (targetId === guild.ownerId) return fail(cmd, start, 'Protected Target', 'Cannot ban the server owner.');

    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (targetMember) {
      const hErr = checkHierarchy(guild, caller, me, targetMember, cmd, start);
      if (hErr) return hErr;
      if (!targetMember.bannable) {
        return fail(cmd, start, 'Cannot Ban Member', `Discord prevented banning <@${targetId}>. Check role hierarchy.`);
      }
    }

    const deleteDays = Math.min(Math.max(Math.floor(ctx.deleteDays || 0), 0), 7);
    const deleteMessageSeconds = deleteDays * 86_400;
    await guild.members.ban(targetId, { deleteMessageSeconds, reason: auditReason });

    const label = targetMember ? `${targetMember.user.tag} (<@${targetId}>)` : `<@${targetId}> (\`${targetId}\`)`;
    return {
      ok: true,
      command: cmd,
      title: 'User Banned',
      summary: `Banned ${label} from **${guild.name}**.`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
        ...(deleteDays > 0 ? [{ name: 'Messages Deleted', value: `Last ${deleteDays} day(s)` }] : []),
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'unban') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.BanMembers, 'Ban Members', cmd, start);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid User ID', 'Provide a valid Discord user ID (17–20 digits) to unban.');
    }
    const existingBan = await guild.bans.fetch(targetId).catch(() => null);
    if (!existingBan) {
      return fail(cmd, start, 'Not Banned', `User ID \`${targetId}\` is not currently banned in this server.`);
    }
    await guild.bans.remove(targetId, auditReason);
    return {
      ok: true,
      command: cmd,
      title: 'User Unbanned',
      summary: `Removed ban for **${existingBan.user.tag}** (\`${targetId}\`).`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'kick') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.KickMembers, 'Kick Members', cmd, start);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid Member', 'Provide a valid `@user` mention or Discord user ID.');
    }
    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (!targetMember) {
      return fail(cmd, start, 'Member Not Found', `User \`${targetId}\` is not in this server.`);
    }
    const hErr = checkHierarchy(guild, caller, me, targetMember, cmd, start);
    if (hErr) return hErr;
    if (!targetMember.kickable) {
      return fail(cmd, start, 'Cannot Kick Member', `Discord prevented kicking <@${targetId}>. Check role hierarchy.`);
    }
    await targetMember.kick(auditReason);
    return {
      ok: true,
      command: cmd,
      title: 'Member Kicked',
      summary: `Kicked **${targetMember.user.tag}** (<@${targetId}>) from **${guild.name}**.`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'timeout') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ModerateMembers, 'Moderate Members', cmd, start);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid Member', 'Provide a valid `@user` mention or Discord user ID.');
    }
    const durationMs = parseDurationMs(ctx.durationRaw || '');
    if (durationMs === null) {
      return fail(
        cmd,
        start,
        'Invalid Duration',
        'Use a duration like `30s`, `10m`, `2h`, `7d` (max `28d`), or `off` to clear.'
      );
    }
    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (!targetMember) {
      return fail(cmd, start, 'Member Not Found', `User \`${targetId}\` is not in this server.`);
    }
    const hErr = checkHierarchy(guild, caller, me, targetMember, cmd, start);
    if (hErr) return hErr;
    if (!targetMember.moderatable) {
      return fail(cmd, start, 'Cannot Timeout Member', `Discord prevented timing out <@${targetId}>.`);
    }
    await targetMember.timeout(durationMs === 0 ? null : durationMs, auditReason);
    if (durationMs === 0) {
      return {
        ok: true,
        command: cmd,
        title: 'Timeout Cleared',
        summary: `Cleared active timeout for **${targetMember.user.tag}** (<@${targetId}>).`,
        fields: [
          { name: 'Reason', value: reason },
          { name: 'Moderator', value: `<@${ctx.callerId}>` },
        ],
        durationMs: Date.now() - start,
      };
    }
    const untilSec = Math.floor((Date.now() + durationMs) / 1000);
    return {
      ok: true,
      command: cmd,
      title: 'Member Timed Out',
      summary: `Timed out **${targetMember.user.tag}** (<@${targetId}>) for **${formatDuration(durationMs)}**.`,
      fields: [
        { name: 'Expires', value: `<t:${untilSec}:R>` },
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'untimeout') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ModerateMembers, 'Moderate Members', cmd, start);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid Member', 'Provide a valid `@user` mention or Discord user ID.');
    }
    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (!targetMember) {
      return fail(cmd, start, 'Member Not Found', `User \`${targetId}\` is not in this server.`);
    }
    const hErr = checkHierarchy(guild, caller, me, targetMember, cmd, start);
    if (hErr) return hErr;
    if (!targetMember.moderatable) {
      return fail(cmd, start, 'Cannot Modify Timeout', `Discord prevented modifying <@${targetId}>'s timeout.`);
    }
    await targetMember.timeout(null, auditReason);
    return {
      ok: true,
      command: cmd,
      title: 'Timeout Removed',
      summary: `Removed timeout from **${targetMember.user.tag}** (<@${targetId}>).`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'purge') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ManageMessages, 'Manage Messages', cmd, start);
    if (permErr) return permErr;
    const channel = ctx.channel;
    if (!channel || !('bulkDelete' in channel)) {
      return fail(cmd, start, 'Unsupported Channel', 'Bulk message deletion is not supported in this channel.');
    }
    const botChanPerms = channel.permissionsFor(me);
    if (!botChanPerms?.has(PermissionFlagsBits.ManageMessages)) {
      return fail(cmd, start, 'Bot Missing Channel Permission', 'I need **Manage Messages** in this channel.');
    }
    const amount = ctx.amount;
    if (!amount || !Number.isInteger(amount) || amount < 1 || amount > 100) {
      return fail(cmd, start, 'Invalid Count', 'Provide a whole number between **1** and **100**.');
    }

    if (ctx.prefixMessage) {
      await ctx.prefixMessage.delete().catch(() => {});
    }

    let deletedCount = 0;
    let skippedOld = 0;
    if (ctx.targetUserId) {
      const fetched = await channel.messages.fetch({ limit: 100 });
      const now = Date.now();
      const matching = [...fetched.values()].filter((m) => m.author.id === ctx.targetUserId);
      const recent = matching.filter((m) => now - m.createdTimestamp < FOURTEEN_DAYS_MS).slice(0, amount);
      skippedOld = Math.max(0, Math.min(matching.length, amount) - recent.length);
      if (recent.length > 0) {
        const res = await channel.bulkDelete(recent, true);
        deletedCount = res.size;
      }
    } else {
      const fetched = await channel.messages.fetch({ limit: amount });
      const now = Date.now();
      const recent = fetched.filter((m) => now - m.createdTimestamp < FOURTEEN_DAYS_MS);
      skippedOld = fetched.size - recent.size;
      if (recent.size > 0) {
        const res = await channel.bulkDelete(recent, true);
        deletedCount = res.size;
      }
    }

    const filterNote = ctx.targetUserId ? ` from <@${ctx.targetUserId}>` : '';
    const oldNote = skippedOld > 0 ? ` (${skippedOld} skipped — older than 14 days)` : '';
    return {
      ok: true,
      command: cmd,
      title: 'Messages Purged',
      summary: `Deleted **${deletedCount}** message(s)${filterNote}${oldNote}.`,
      fields: [{ name: 'Moderator', value: `<@${ctx.callerId}>` }],
      durationMs: Date.now() - start,
      ephemeral: true,
      autoDeleteMs: 5000,
    };
  }

  if (cmd === 'lock' || cmd === 'unlock') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ManageChannels, 'Manage Channels', cmd, start);
    if (permErr) return permErr;
    const channel = ctx.channel;
    if (!isLockableChannel(channel)) {
      return fail(cmd, start, 'Unsupported Channel', 'Run this command inside a standard text or announcement channel.');
    }
    const botChanPerms = channel.permissionsFor(me);
    if (!botChanPerms?.has(PermissionFlagsBits.ManageChannels)) {
      return fail(cmd, start, 'Bot Missing Channel Permission', 'I need **Manage Channels** in this channel.');
    }
    const locking = cmd === 'lock';
    await channel.permissionOverwrites.edit(
      guild.roles.everyone,
      { SendMessages: locking ? false : null },
      { reason: auditReason }
    );
    return {
      ok: true,
      command: cmd,
      title: locking ? 'Channel Locked' : 'Channel Unlocked',
      summary: locking
        ? `Locked <#${channel.id}> — \`@everyone\` can no longer send messages.`
        : `Unlocked <#${channel.id}> — restored default \`Send Messages\` permission for \`@everyone\`.`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'slowmode') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ManageChannels, 'Manage Channels', cmd, start);
    if (permErr) return permErr;
    const channel = ctx.channel;
    if (!isLockableChannel(channel)) {
      return fail(cmd, start, 'Unsupported Channel', 'Run this command inside a standard text or announcement channel.');
    }
    const botChanPerms = channel.permissionsFor(me);
    if (!botChanPerms?.has(PermissionFlagsBits.ManageChannels)) {
      return fail(cmd, start, 'Bot Missing Channel Permission', 'I need **Manage Channels** in this channel.');
    }
    const seconds = parseSlowmodeSeconds(ctx.durationRaw || '');
    if (seconds === null) {
      return fail(cmd, start, 'Invalid Slowmode', 'Provide seconds or duration between `0` and `21600` (e.g. `10s`, `2m`, `1h`, or `off`).');
    }
    await channel.setRateLimitPerUser(seconds, auditReason);
    return {
      ok: true,
      command: cmd,
      title: seconds === 0 ? 'Slowmode Disabled' : 'Slowmode Updated',
      summary:
        seconds === 0
          ? `Disabled slowmode in <#${channel.id}>.`
          : `Set slowmode in <#${channel.id}> to **${formatDuration(seconds * 1000)}** (\`${seconds}s\`).`,
      fields: [
        { name: 'Reason', value: reason },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'warn') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ModerateMembers, 'Moderate Members', cmd, start, false);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid Member', 'Provide a valid `@user` mention or Discord user ID.');
    }
    const targetMember = await guild.members.fetch(targetId).catch(() => null);
    if (!targetMember) {
      return fail(cmd, start, 'Member Not Found', `User \`${targetId}\` is not in this server.`);
    }
    if (targetMember.id === caller.id) return fail(cmd, start, 'Invalid Target', 'You cannot warn yourself.');
    if (targetMember.id === me.id) return fail(cmd, start, 'Invalid Target', 'I cannot warn myself.');
    if (targetMember.id === guild.ownerId) return fail(cmd, start, 'Protected Target', 'Cannot warn the server owner.');
    if (caller.id !== guild.ownerId && caller.roles.highest.position <= targetMember.roles.highest.position) {
      return fail(
        cmd,
        start,
        'Role Hierarchy Blocked',
        `Your highest role must be above <@${targetId}>'s highest role.`
      );
    }

    const entry = warningStore.add(guild.id, targetId, {
      reason,
      moderatorId: ctx.callerId,
      moderatorTag: ctx.callerTag,
    });
    const total = warningStore.list(guild.id, targetId).length;

    let dmSent = false;
    try {
      await targetMember.send(`You were warned in **${guild.name}** (ID: \`${entry.id}\`).\nReason: ${reason}`);
      dmSent = true;
    } catch {
      dmSent = false;
    }

    return {
      ok: true,
      command: cmd,
      title: 'Member Warned',
      summary: `Warned **${targetMember.user.tag}** (<@${targetId}>). Total warnings: **${total}**.`,
      fields: [
        { name: 'Warning ID', value: `\`${entry.id}\`` },
        { name: 'Reason', value: reason },
        { name: 'DM Notice', value: dmSent ? 'Sent' : 'Could not DM user (DMs closed)' },
        { name: 'Moderator', value: `<@${ctx.callerId}>` },
      ],
      durationMs: Date.now() - start,
    };
  }

  if (cmd === 'warnings') {
    const permErr = checkPerm(caller, me, PermissionFlagsBits.ModerateMembers, 'Moderate Members', cmd, start, false);
    if (permErr) return permErr;
    const targetId = ctx.targetUserId;
    if (!targetId) {
      return fail(cmd, start, 'Invalid User', 'Provide a valid `@user` mention or Discord user ID.');
    }
    const list = warningStore.list(guild.id, targetId);
    if (list.length === 0) {
      return {
        ok: true,
        command: cmd,
        title: 'No Warnings',
        summary: `<@${targetId}> has **0** recorded warnings in **${guild.name}**.`,
        fields: [],
        durationMs: Date.now() - start,
        ephemeral: true,
      };
    }
    const recent = list.slice(-10).reverse();
    const lines = recent.map((w) => {
      const ts = Math.floor(new Date(w.createdAt).getTime() / 1000);
      return `\`${w.id}\` · <t:${ts}:R> · by <@${w.moderatorId}>\n${w.reason}`;
    });
    return {
      ok: true,
      command: cmd,
      title: `Warnings (${list.length})`,
      summary: `Showing ${recent.length} most recent warning(s) for <@${targetId}>.`,
      fields: [{ name: 'History', value: lines.join('\n\n').slice(0, 1024) }],
      durationMs: Date.now() - start,
      ephemeral: true,
    };
  }

  // clearwarns
  const permErr = checkPerm(caller, me, PermissionFlagsBits.ModerateMembers, 'Moderate Members', cmd, start, false);
  if (permErr) return permErr;
  const targetId = ctx.targetUserId;
  if (!targetId) {
    return fail(cmd, start, 'Invalid User', 'Provide a valid `@user` mention or Discord user ID.');
  }
  const cleared = warningStore.clear(guild.id, targetId);
  return {
    ok: true,
    command: cmd,
    title: 'Warnings Cleared',
    summary: `Cleared **${cleared}** warning(s) for <@${targetId}> in **${guild.name}**.`,
    fields: [{ name: 'Moderator', value: `<@${ctx.callerId}>` }],
    durationMs: Date.now() - start,
  };
}

export async function executeModerationSlash(
  interaction: ChatInputCommandInteraction,
  cmd: ModerationCommandName
): Promise<ModerationActionResult> {
  if (!interaction.guild) {
    return fail(cmd, Date.now(), 'Server Only', 'Moderation commands can only be used inside a Discord server.');
  }

  const userOpt = interaction.options.getUser('user');
  const userIdOpt = interaction.options.getString('user_id');
  const targetUserId = userOpt?.id || (userIdOpt ? parseUserId(userIdOpt) : null);

  return runModerationAction({
    guild: interaction.guild,
    channel: interaction.channel && 'guild' in interaction.channel ? (interaction.channel as GuildTextBasedChannel) : null,
    callerId: interaction.user.id,
    callerTag: interaction.user.tag,
    cmd,
    targetUserId,
    durationRaw: interaction.options.getString('duration') || undefined,
    amount: interaction.options.getInteger('amount'),
    deleteDays: interaction.options.getInteger('delete_days') ?? 0,
    reason: interaction.options.getString('reason') || undefined,
  });
}

export async function executeModerationPrefix(
  message: Message,
  cmd: ModerationCommandName,
  rawArgs: string
): Promise<ModerationActionResult> {
  if (!message.guild) {
    return fail(cmd, Date.now(), 'Server Only', 'Moderation commands can only be used inside a Discord server.');
  }

  const tokens = rawArgs.trim().split(/\s+/).filter(Boolean);
  let targetUserId: string | null = null;
  let durationRaw: string | undefined;
  let amount: number | null = null;
  let reason: string | undefined;

  if (cmd === 'ban' || cmd === 'unban' || cmd === 'kick' || cmd === 'untimeout' || cmd === 'warn' || cmd === 'warnings' || cmd === 'clearwarns') {
    if (tokens[0]) targetUserId = parseUserId(tokens[0]);
    if (tokens.length > 1) reason = tokens.slice(1).join(' ');
    if (!targetUserId && message.reference?.messageId) {
      const ref = await message.fetchReference().catch(() => null);
      if (ref?.author?.id) {
        targetUserId = ref.author.id;
        reason = rawArgs.trim() || undefined;
      }
    }
  } else if (cmd === 'timeout') {
    if (tokens[0]) targetUserId = parseUserId(tokens[0]);
    durationRaw = tokens[1];
    if (tokens.length > 2) reason = tokens.slice(2).join(' ');
  } else if (cmd === 'purge') {
    const parsedNum = Number(tokens[0]);
    amount = Number.isInteger(parsedNum) ? parsedNum : null;
    if (tokens[1]) targetUserId = parseUserId(tokens[1]);
  } else if (cmd === 'slowmode') {
    durationRaw = tokens[0];
    if (tokens.length > 1) reason = tokens.slice(1).join(' ');
  } else if (cmd === 'lock' || cmd === 'unlock') {
    reason = rawArgs.trim() || undefined;
  }

  return runModerationAction({
    guild: message.guild,
    channel: message.channel && 'guild' in message.channel ? (message.channel as GuildTextBasedChannel) : null,
    callerId: message.author.id,
    callerTag: message.author.tag,
    cmd,
    targetUserId,
    durationRaw,
    amount,
    reason,
    prefixMessage: cmd === 'purge' ? message : undefined,
  });
}

export const EPHEMERAL_REPLY_FLAGS = MessageFlags.Ephemeral;
