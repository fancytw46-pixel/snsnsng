import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  EmbedBuilder,
  FileBuilder,
  MessageFlags,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} from 'discord.js';
import {
  ACCENT_COLORS,
  BOT_INVITE_LABEL,
  BOT_NAME,
  BOT_PREFIX,
  DEOBFUSCATORS,
  DUMPERS,
} from '../config/constants.js';
import { EMOJIS, renderStepLine } from '../config/emojis.js';
import { formatBytes, formatElapsed } from '../utils/format.js';

function useV2() {
  return String(process.env.USE_COMPONENTS_V2 ?? 'true').toLowerCase() !== 'false';
}

function makeContainer(accentColor, builderFn) {
  const container = new ContainerBuilder();
  if (accentColor !== undefined && accentColor !== null) {
    container.setAccentColor(accentColor);
  }
  builderFn(container);
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
    allowedMentions: { repliedUser: false },
  };
}

function helpTabContent(tab) {
  const p = BOT_PREFIX;
  if (tab === 'deobf') {
    return {
      title: 'Deobfuscation',
      lines: [
        `**${p}deobf** - Unified Deobfuscation Panel`,
        `**${p}promdeobf** - Prometheus`,
        `**${p}moonveil** - MoonVeil`,
        `**${p}luaobf** - LuaObfuscator`,
        `**${p}ibdeobf** - IronBrew2`,
        `**${p}msdeobf** - MoonSec`,
        `**${p}deobf** on a Luraph file - Luraph`,
      ],
    };
  }
  if (tab === 'dump') {
    return {
      title: 'Constants dumping',
      lines: [
        `**${p}dump** - Unified Constants Dumping Panel`,
        `**${p}lph** - Luraph constants dumper`,
        `**${p}ib1** - IronBrew1 constants dumper`,
        `**${p}wyn** - wYnFuscate constants dumper`,
      ],
    };
  }
  if (tab === 'tools') {
    return {
      title: 'Tools',
      lines: [
        `**${p}beautify** - Format Lua/Luau source`,
        `**${p}invites** - Your invite count`,
        `**${p}leaderboard** - Invite leaderboard`,
        `**${p}serverinfo** - Server information`,
      ],
    };
  }
  return {
    title: BOT_NAME,
    lines: [
      `**${p}deobf** - Unified Deobfuscation Panel`,
      `**${p}dump** - Unified Constants Dumping Panel`,
      `**${p}detect** - Identify the likely obfuscator`,
      `**${p}rename** - Rename Lua/Luau identifiers`,
      `**${p}get <url>** - Fetch a script`,
    ],
  };
}

export function buildHelpPayload(activeTab, authorId) {
  const content = helpTabContent(activeTab);
  const tabs = [
    { id: 'start', label: 'Start' },
    { id: 'deobf', label: 'Deobfuscation' },
    { id: 'dump', label: 'Dumping' },
    { id: 'tools', label: 'Tools' },
  ];

  const row = new ActionRowBuilder().addComponents(
    ...tabs.map((t) =>
      new ButtonBuilder()
        .setCustomId(`sv:help:${t.id}:${authorId}`)
        .setLabel(t.label)
        .setStyle(t.id === activeTab ? ButtonStyle.Success : ButtonStyle.Secondary)
    )
  );

  if (useV2()) {
    return makeContainer(ACCENT_COLORS.neutral, (c) => {
      c.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## ${content.title}\n${content.lines.join('\n')}`)
      );
      c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
      c.addActionRowComponents(row);
      c.addTextDisplayComponents(
        new TextDisplayBuilder().setContent('-# Attach a .lua/.luau/.txt file, paste code, provide a URL, or reply to a sample.')
      );
    });
  }

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(ACCENT_COLORS.neutral)
        .setTitle(content.title)
        .setDescription(content.lines.join('\n'))
        .setFooter({ text: 'Attach a .lua/.luau/.txt file, paste code, provide a URL, or reply to a sample.' }),
    ],
    components: [row],
    allowedMentions: { repliedUser: false },
  };
}

export function buildProgressPayload({ title, subtitle = 'Working on your sample.', steps, activeIndex, metaText }) {
  const stepLines = steps.map((label, idx) => {
    const state = idx < activeIndex ? 'done' : idx === activeIndex ? 'active' : 'pending';
    return renderStepLine(label, state);
  });

  const footer = metaText ? `-# ${metaText}` : null;

  if (useV2()) {
    return makeContainer(ACCENT_COLORS.working, (c) => {
      c.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## ${EMOJIS.loading} ${title}\n${subtitle}`)
      );
      c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
      c.addTextDisplayComponents(
        new TextDisplayBuilder().setContent(stepLines.join('\n'))
      );
      if (footer) {
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(footer));
      }
    });
  }

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(ACCENT_COLORS.working)
        .setTitle(`${EMOJIS.loading} ${title}`)
        .setDescription(`${subtitle}\n\n${stepLines.join('\n')}${metaText ? `\n\n${metaText}` : ''}`),
    ],
    components: [],
    allowedMentions: { repliedUser: false },
  };
}

export function buildDeobfChooserPayload(sessionId, authorId, detection) {
  const desc = detection?.detected
    ? `This looks like **${detection.best.name}** (${detection.best.confidencePct}). It is not supported automatically for this sample, but you can still try a deobfuscator below.`
    : `Could not identify the obfuscator. Choose a deobfuscator below.`;

  // Strictly obfuscator names only — zero version numbers.
  const row1 = new ActionRowBuilder().addComponents(
    ...DEOBFUSCATORS.slice(0, 3).map((d) =>
      new ButtonBuilder()
        .setCustomId(`sv:deobf:${sessionId}:${d.id}:${authorId}`)
        .setLabel(d.name)
        .setStyle(ButtonStyle.Secondary)
    )
  );
  const row2 = new ActionRowBuilder().addComponents(
    ...DEOBFUSCATORS.slice(3, 6).map((d) =>
      new ButtonBuilder()
        .setCustomId(`sv:deobf:${sessionId}:${d.id}:${authorId}`)
        .setLabel(d.name)
        .setStyle(ButtonStyle.Secondary)
    )
  );

  if (useV2()) {
    return makeContainer(ACCENT_COLORS.neutral, (c) => {
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Choose a deobfuscator\n${desc}`));
      c.addActionRowComponents(row1);
      c.addActionRowComponents(row2);
    });
  }

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(ACCENT_COLORS.neutral)
        .setTitle('Choose a deobfuscator')
        .setDescription(desc),
    ],
    components: [row1, row2],
    allowedMentions: { repliedUser: false },
  };
}

export function buildDumperChooserPayload(sessionId, authorId, detection) {
  const desc = detection?.detected
    ? `Detected **${detection.best.name}** (${detection.best.confidencePct}). Select a constants dumper below.`
    : `Choose a constants dumper below.`;

  const row = new ActionRowBuilder().addComponents(
    ...DUMPERS.map((d) =>
      new ButtonBuilder()
        .setCustomId(`sv:dump:${sessionId}:${d.id}:${authorId}`)
        .setLabel(d.name)
        .setStyle(ButtonStyle.Secondary)
    )
  );

  if (useV2()) {
    return makeContainer(ACCENT_COLORS.neutral, (c) => {
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Choose a constants dumper\n${desc}`));
      c.addActionRowComponents(row);
    });
  }

  return {
    embeds: [
      new EmbedBuilder()
        .setColor(ACCENT_COLORS.neutral)
        .setTitle('Choose a constants dumper')
        .setDescription(desc),
    ],
    components: [row],
    allowedMentions: { repliedUser: false },
  };
}

export function buildFileSuccessPayload({ title, bodyLines, elapsedMs, filename, bytes, verb = 'Generated', detection }) {
  const footerLine = `-# ${verb} in ${formatElapsed(elapsedMs)} at ${BOT_INVITE_LABEL}`;
  const fileAttachment = new FileBuilder().setURL(`attachment://${filename}`);

  if (useV2()) {
    return makeContainer(ACCENT_COLORS.success, (c) => {
      const header = title ? `## ${EMOJIS.done} ${title}` : `## ${EMOJIS.done} Complete`;
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(header));
      if (bodyLines?.length) {
        c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
        c.addTextDisplayComponents(new TextDisplayBuilder().setContent(bodyLines.join('\n')));
      }
      c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(footerLine));
      c.addFileComponents(fileAttachment);

      if (detection) {
        c.addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true));
        if (detection.detected) {
          const statusText = detection.best.supportedDeobf || detection.best.supportedDump
            ? `**Status:** Supported (${detection.best.name})`
            : `**Status:** ${detection.best.name} is not supported yet.`;
          c.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
              `## Detection complete\n${BOT_NAME} thinks this file is **${detection.best.name}**.\n**Profile:** ${detection.profile}\n**Confidence:** ${detection.best.confidencePct}\n\n${statusText}`
            )
          );
        } else {
          c.addTextDisplayComponents(
            new TextDisplayBuilder().setContent(
              `## Detection complete\n${BOT_NAME} could not identify a supported obfuscator for this file.`
            )
          );
        }
      }
    });
  }

  const embed = new EmbedBuilder()
    .setColor(ACCENT_COLORS.success)
    .setTitle(`${EMOJIS.done} ${title || 'Complete'}`)
    .setDescription(bodyLines?.length ? bodyLines.join('\n') : `${filename} (${formatBytes(bytes)})`)
    .setFooter({ text: `${verb} in ${formatElapsed(elapsedMs)} at ${BOT_INVITE_LABEL}` });

  return { embeds: [embed], components: [], allowedMentions: { repliedUser: false } };
}

export function buildDetectionPayload(detection) {
  let body;
  if (detection.detected) {
    const supported = detection.best.supportedDeobf || detection.best.supportedDump;
    const status = supported
      ? `**Status:** ${detection.best.name} is supported.`
      : `**Status:** ${detection.best.name} is not supported yet.`;
    body = [
      `${BOT_NAME} thinks this file is **${detection.best.name}**.`,
      `**Profile:** ${detection.profile}`,
      `**Confidence:** ${detection.best.confidencePct}`,
      '',
      status,
    ].join('\n');
  } else {
    body = `${BOT_NAME} could not match this file to a known obfuscator.`;
  }

  const color = detection.detected ? ACCENT_COLORS.neutral : ACCENT_COLORS.warning;
  if (useV2()) {
    return makeContainer(color, (c) => {
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## Detection complete\n${body}`));
    });
  }
  return {
    embeds: [new EmbedBuilder().setColor(color).setTitle('Detection complete').setDescription(body)],
    components: [],
    allowedMentions: { repliedUser: false },
  };
}

export function buildErrorPayload(title, message) {
  if (useV2()) {
    return makeContainer(ACCENT_COLORS.error, (c) => {
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\n${message}`));
    });
  }
  return {
    embeds: [new EmbedBuilder().setColor(ACCENT_COLORS.error).setTitle(title).setDescription(message)],
    components: [],
    allowedMentions: { repliedUser: false },
  };
}

export function buildInfoPayload(title, lines, color = ACCENT_COLORS.neutral) {
  if (useV2()) {
    return makeContainer(color, (c) => {
      c.addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${title}\n${lines.join('\n')}`));
    });
  }
  return {
    embeds: [new EmbedBuilder().setColor(color).setTitle(title).setDescription(lines.join('\n'))],
    components: [],
    allowedMentions: { repliedUser: false },
  };
}
