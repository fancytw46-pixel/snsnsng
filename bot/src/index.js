import 'dotenv/config';
import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import { BOT_NAME, BOT_PREFIX, findDeobfuscator, findDumper } from './config/constants.js';
import { syncBotEmojis } from './config/emojis.js';
import {
  handleBeautifyCommand,
  handleButtonInteraction,
  handleDeobfCommand,
  handleDetectCommand,
  handleDumpCommand,
  handleGetCommand,
  handleHelpCommand,
  handleInvitesCommand,
  handleLeaderboardCommand,
  handleRenameCommand,
  handleServerInfoCommand,
} from './commands/handlers.js';
import { buildErrorPayload } from './ui/panels.js';
import { incrementInvite, syncGuildInvites } from './utils/inviteStore.js';

const token = process.env.DISCORD_TOKEN?.trim();
if (!token || token === 'your_discord_bot_token_here') {
  console.error('[ShitVirtualize] DISCORD_TOKEN is missing in .env. Copy .env.example to .env and add your bot token.');
  process.exit(1);
}

const allowedChannels = new Set(
  String(process.env.ALLOWED_CHANNEL_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
);

const inviteCache = new Map();

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildInvites,
  ],
  partials: [Partials.Message, Partials.Channel],
});

client.once(Events.ClientReady, async (readyClient) => {
  console.log(`[${BOT_NAME}] Logged in as ${readyClient.user.tag} (${readyClient.guilds.cache.size} guilds)`);
  await syncBotEmojis(readyClient, BOT_NAME);
  for (const guild of readyClient.guilds.cache.values()) {
    await syncGuildInvites(guild, inviteCache);
  }
});

client.on(Events.InviteCreate, async (invite) => {
  if (invite.guild) await syncGuildInvites(invite.guild, inviteCache);
});

client.on(Events.InviteDelete, async (invite) => {
  if (invite.guild) await syncGuildInvites(invite.guild, inviteCache);
});

client.on(Events.GuildMemberAdd, async (member) => {
  try {
    const previous = inviteCache.get(member.guild.id);
    const freshInvites = await member.guild.invites.fetch();
    if (previous) {
      for (const inv of freshInvites.values()) {
        const prev = previous.get(inv.code);
        if (prev && (inv.uses || 0) > prev.uses && inv.inviter?.id) {
          incrementInvite(member.guild.id, inv.inviter.id, 1);
          break;
        }
      }
    }
    const nextMap = new Map();
    for (const inv of freshInvites.values()) {
      nextMap.set(inv.code, { uses: inv.uses || 0, inviterId: inv.inviter?.id || null });
    }
    inviteCache.set(member.guild.id, nextMap);
  } catch {
    // Missing Manage Guild permission.
  }
});

client.on(Events.MessageCreate, async (message) => {
  if (message.author.bot) return;
  if (allowedChannels.size > 0 && !allowedChannels.has(message.channelId)) return;

  const content = String(message.content || '');
  if (!content.startsWith(BOT_PREFIX)) return;

  const withoutPrefix = content.slice(BOT_PREFIX.length);
  const firstSpace = withoutPrefix.search(/\s/);
  const command = (firstSpace === -1 ? withoutPrefix : withoutPrefix.slice(0, firstSpace)).toLowerCase();
  const argsText = firstSpace === -1 ? '' : withoutPrefix.slice(firstSpace + 1).trim();

  if (!command) return;

  try {
    switch (command) {
      case 'help':
      case 'commands':
        await handleHelpCommand(message);
        return;

      case 'deobf':
        await handleDeobfCommand(message, argsText, null);
        return;

      case 'promdeobf':
      case 'prom':
      case 'prometheus':
        await handleDeobfCommand(message, argsText, findDeobfuscator('prometheus'));
        return;

      case 'moonveil':
      case 'mv':
        await handleDeobfCommand(message, argsText, findDeobfuscator('moonveil'));
        return;

      case 'luaobf':
      case 'chaoticgood':
      case 'chaoticevil':
        await handleDeobfCommand(message, argsText, findDeobfuscator('luaobfuscator'));
        return;

      case 'ibdeobf':
      case 'ib2':
      case 'ironbrew2':
        await handleDeobfCommand(message, argsText, findDeobfuscator('ironbrew2'));
        return;

      case 'msdeobf':
      case 'ms':
      case 'moonsec':
        await handleDeobfCommand(message, argsText, findDeobfuscator('moonsec'));
        return;

      case 'luraph':
        await handleDeobfCommand(message, argsText, findDeobfuscator('luraph'));
        return;

      case 'dump':
        await handleDumpCommand(message, argsText, null);
        return;

      case 'lph':
        await handleDumpCommand(message, argsText, findDumper('luraph'));
        return;

      case 'ib1':
        await handleDumpCommand(message, argsText, findDumper('ironbrew1'));
        return;

      case 'wyn':
      case 'wynfuscate':
        await handleDumpCommand(message, argsText, findDumper('wynfuscate'));
        return;

      case 'detect':
        await handleDetectCommand(message, argsText);
        return;

      case 'get':
        await handleGetCommand(message, argsText);
        return;

      case 'beautify':
      case 'format':
        await handleBeautifyCommand(message, argsText);
        return;

      case 'rename':
        await handleRenameCommand(message, argsText);
        return;

      case 'invites':
        await handleInvitesCommand(message);
        return;

      case 'leaderboard':
      case 'lb':
        await handleLeaderboardCommand(message);
        return;

      case 'serverinfo':
        await handleServerInfoCommand(message);
        return;

      default:
        return;
    }
  } catch (err) {
    console.error(`[${BOT_NAME}] Command error (${command}):`, err);
    await message
      .reply(buildErrorPayload('Unable to complete', err?.message || 'Unexpected command error.'))
      .catch(() => {});
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isButton()) return;
  try {
    await handleButtonInteraction(interaction);
  } catch (err) {
    console.error(`[${BOT_NAME}] Interaction error:`, err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({ content: 'Unable to process this button interaction.', ephemeral: true })
        .catch(() => {});
    }
  }
});

process.on('unhandledRejection', (reason) => {
  console.error(`[${BOT_NAME}] Unhandled rejection:`, reason);
});

client.login(token);
