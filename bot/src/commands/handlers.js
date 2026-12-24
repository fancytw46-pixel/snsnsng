import { AttachmentBuilder, MessageFlags } from 'discord.js';
import {
  BOT_NAME,
  findDeobfuscator,
  findDumper,
  formatPromNotFoundError,
} from '../config/constants.js';
import { runDeobfuscator } from '../core/deobfuscator.js';
import { detectObfuscator } from '../core/detector.js';
import { runConstantDumper } from '../core/dumper.js';
import { fetchScriptFromUrl } from '../core/fetcher.js';
import { beautifyLua } from '../core/luaBeautifier.js';
import { renameLuaIdentifiers } from '../core/luaRenamer.js';
import {
  buildDeobfChooserPayload,
  buildDetectionPayload,
  buildDumperChooserPayload,
  buildErrorPayload,
  buildFileSuccessPayload,
  buildHelpPayload,
  buildInfoPayload,
  buildProgressPayload,
} from '../ui/panels.js';
import { extractPreview, formatBytes, formatElapsed } from '../utils/format.js';
import { resolveSampleInput } from '../utils/inputResolver.js';
import { getInviteCount, getLeaderboard } from '../utils/inviteStore.js';
import { createSession, getSession } from '../utils/sessionStore.js';

async function executeDeobfFlow(replyMessage, target, sample) {
  const startedAt = Date.now();
  const sizeLabel = formatBytes(sample.bytes);

  const onProgress = async (activeIndex, steps, elapsedMs) => {
    const payload = buildProgressPayload({
      title: `Running ${target.name} Deobfuscator`,
      steps,
      activeIndex,
      metaText: `${sizeLabel} input • ${formatElapsed(elapsedMs, 1)} elapsed`,
    });
    await replyMessage.edit(payload).catch(() => {});
  };

  try {
    const result = await runDeobfuscator(target, sample.source, onProgress);
    const buf = Buffer.from(result.output, 'utf8');
    const attachment = new AttachmentBuilder(buf, { name: result.filename });
    const normalizedLines = result.output.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n');
    const preview = extractPreview(result.output, 5, 680);
    const remainingLines = Math.max(0, normalizedLines.length - 5);
    const previewBlock = remainingLines > 0 ? `${preview}\n\n... and ${remainingLines} more!` : preview;
    const bodyLines = [
      '**Preview (first 5 lines):**',
      `\`\`\`lua\n${previewBlock}\n\`\`\``,
    ];

    await replyMessage.edit({
      ...buildFileSuccessPayload({
        title: `${target.name} Deobfuscated!`,
        bodyLines,
        elapsedMs: result.elapsedMs || Date.now() - startedAt,
        filename: result.filename,
        bytes: buf.byteLength,
        verb: 'This file was generated',
      }),
      files: [attachment],
    });
  } catch (err) {
    const msg =
      err?.code === 'PROM-102'
        ? err.message
        : formatPromNotFoundError(target.name);
    await replyMessage.edit({
      ...buildErrorPayload('Unable to complete', msg),
      files: [],
    });
  }
}

async function executeDumpFlow(replyMessage, dumper, sample) {
  const startedAt = Date.now();
  const sizeLabel = formatBytes(sample.bytes);

  const onProgress = async (activeIndex, steps, elapsedMs) => {
    const payload = buildProgressPayload({
      title: `Dumping ${dumper.name} constants`,
      steps,
      activeIndex,
      metaText: `${sizeLabel} input • ${formatElapsed(elapsedMs, 1)} elapsed`,
    });
    await replyMessage.edit(payload).catch(() => {});
  };

  try {
    const result = await runConstantDumper(dumper, sample.source, onProgress);
    const buf = Buffer.from(result.output, 'utf8');
    const attachment = new AttachmentBuilder(buf, { name: result.filename });
    const bodyLines = result.counts
      ? [
          `Extracted **${result.counts.strings}** strings, **${result.counts.numbers}** numbers, **${result.counts.urls}** URLs from **${dumper.name}**.`,
        ]
      : [`Dumped constants via **${dumper.name}** runner.`];

    await replyMessage.edit({
      ...buildFileSuccessPayload({
        title: 'Constants dumped',
        bodyLines,
        elapsedMs: result.elapsedMs || Date.now() - startedAt,
        filename: result.filename,
        bytes: buf.byteLength,
        verb: 'Generated',
      }),
      files: [attachment],
    });
  } catch (err) {
    if (err?.code === 'WRONG_DUMPER') {
      await replyMessage.edit({
        ...buildErrorPayload('Wrong constants dumper', err.message),
        files: [],
      });
      return;
    }
    await replyMessage.edit({
      ...buildErrorPayload('Unable to complete', err?.message || 'Unexpected error while dumping constants.'),
      files: [],
    });
  }
}

export async function handleHelpCommand(message) {
  await message.reply(buildHelpPayload('start', message.author.id));
}

export async function handleDeobfCommand(message, argsText, forcedTarget = null) {
  const initial = await message.reply(
    buildProgressPayload({
      title: 'Analyzing sample',
      steps: ['Reading sample', 'Detecting obfuscator', 'Preparing choices'],
      activeIndex: 0,
      metaText: '0.0s elapsed',
    })
  );

  let sample;
  try {
    sample = await resolveSampleInput(message, argsText);
  } catch (err) {
    await initial.edit(buildErrorPayload('Unable to complete', err.message));
    return;
  }

  if (!sample) {
    await initial.edit(
      buildInfoPayload('Add a sample', [
        'Attach a `.lua`, `.luau`, or `.txt` file, provide a URL/loadstring, paste a code block, or reply to a sample.',
      ])
    );
    return;
  }

  if (forcedTarget) {
    await executeDeobfFlow(initial, forcedTarget, sample);
    return;
  }

  await initial.edit(
    buildProgressPayload({
      title: 'Analyzing sample',
      steps: ['Reading sample', 'Detecting obfuscator', 'Preparing choices'],
      activeIndex: 1,
      metaText: `${formatBytes(sample.bytes)} input`,
    })
  );

  const detection = detectObfuscator(sample.source);

  // Automatically run when the detected obfuscator is supported & above threshold
  if (detection.autoRunnable && detection.best) {
    const autoTarget = findDeobfuscator(detection.best.id);
    if (autoTarget) {
      await executeDeobfFlow(initial, autoTarget, sample);
      return;
    }
  }

  // Otherwise present name-only selection buttons (no versions)
  const sessionId = createSession({
    kind: 'deobf',
    authorId: message.author.id,
    sample,
  });
  await initial.edit(buildDeobfChooserPayload(sessionId, message.author.id, detection));
}

export async function handleDumpCommand(message, argsText, forcedDumper = null) {
  const initial = await message.reply(
    buildProgressPayload({
      title: 'Analyzing sample',
      steps: ['Reading sample', 'Detecting obfuscator', 'Preparing dumpers'],
      activeIndex: 0,
      metaText: '0.0s elapsed',
    })
  );

  let sample;
  try {
    sample = await resolveSampleInput(message, argsText);
  } catch (err) {
    await initial.edit(buildErrorPayload('Unable to complete', err.message));
    return;
  }

  if (!sample) {
    await initial.edit(
      buildInfoPayload('Add a sample', [
        'Attach a `.lua`, `.luau`, or `.txt` file, provide a URL/loadstring, paste a code block, or reply to a sample.',
      ])
    );
    return;
  }

  if (forcedDumper) {
    await executeDumpFlow(initial, forcedDumper, sample);
    return;
  }

  const detection = detectObfuscator(sample.source);
  if (detection.detected && detection.best?.supportedDump && detection.best.confidence >= 0.72) {
    const autoDumper = findDumper(detection.best.id);
    if (autoDumper) {
      await executeDumpFlow(initial, autoDumper, sample);
      return;
    }
  }

  const sessionId = createSession({
    kind: 'dump',
    authorId: message.author.id,
    sample,
  });
  await initial.edit(buildDumperChooserPayload(sessionId, message.author.id, detection));
}

export async function handleDetectCommand(message, argsText) {
  let sample;
  try {
    sample = await resolveSampleInput(message, argsText);
  } catch (err) {
    await message.reply(buildErrorPayload('Unable to complete', err.message));
    return;
  }

  if (!sample) {
    await message.reply(
      buildInfoPayload('Add a sample', [
        'Attach a `.lua`, `.luau`, or `.txt` file, provide a URL/loadstring, paste a code block, or reply to a sample.',
      ])
    );
    return;
  }

  const detection = detectObfuscator(sample.source);
  await message.reply(buildDetectionPayload(detection));
}

export async function handleGetCommand(message, argsText) {
  const parts = String(argsText || '').trim().split(/\s+/).filter(Boolean);
  let url = parts[0] && /^https?:\/\//i.test(parts[0]) ? parts[0] : '';
  const expectedObfArg = (url ? parts.slice(1) : parts).join(' ').trim();

  const extractUrlFromText = (text) => {
    const match = String(text || '').match(/https?:\/\/[^\s<>)"']+/i);
    return match ? match[0] : '';
  };

  if (!url && message.messageSnapshots?.size) {
    for (const snap of message.messageSnapshots.values()) {
      const found = extractUrlFromText(snap.content);
      if (found) {
        url = found;
        break;
      }
    }
  }

  if (!url && message.reference?.messageId) {
    const replied = await message.fetchReference().catch(() => null);
    if (replied) {
      url = extractUrlFromText(replied.content);
      if (!url && replied.messageSnapshots?.size) {
        for (const snap of replied.messageSnapshots.values()) {
          const found = extractUrlFromText(snap.content);
          if (found) {
            url = found;
            break;
          }
        }
      }
    }
  }

  if (!url) {
    await message.reply(
      buildInfoPayload('Add a URL', [
        'Provide a public URL, reply to one, or forward a message containing one.',
      ])
    );
    return;
  }

  const steps = ['Validating URL', 'Downloading content', 'Detecting obfuscator', 'Preparing download'];
  const startedAt = Date.now();
  const statusMsg = await message.reply(
    buildProgressPayload({
      title: 'Fetching script',
      steps,
      activeIndex: 0,
      metaText: '0.0s elapsed',
    })
  );

  let fetched;
  try {
    fetched = await fetchScriptFromUrl(url, async (stage) => {
      const idx = stage === 'validate' ? 0 : 1;
      await statusMsg
        .edit(
          buildProgressPayload({
            title: 'Fetching script',
            steps,
            activeIndex: idx,
            metaText: `${formatElapsed(Date.now() - startedAt, 1)} elapsed`,
          })
        )
        .catch(() => {});
    });
  } catch (err) {
    const label = expectedObfArg
      ? findDeobfuscator(expectedObfArg)?.name || expectedObfArg
      : 'Requested script';
    await statusMsg.edit(
      buildErrorPayload('Unable to complete', `${formatPromNotFoundError(label)}\n-# ${err.message}`)
    );
    return;
  }

  await statusMsg
    .edit(
      buildProgressPayload({
        title: 'Fetching script',
        steps,
        activeIndex: 2,
        metaText: `${formatElapsed(Date.now() - startedAt, 1)} elapsed`,
      })
    )
    .catch(() => {});

  const detection = detectObfuscator(fetched.content);

  // If user specified an expected obfuscator name with .get <url> <obfuscator>,
  // verify it strictly and emit exact [PROM-102] "<name>" was not found.
  if (expectedObfArg) {
    const expectedTarget = findDeobfuscator(expectedObfArg) || findDumper(expectedObfArg);
    const displayName = expectedTarget ? expectedTarget.name : expectedObfArg;
    const isMatch =
      expectedTarget &&
      (detection.best?.id === expectedTarget.id ||
        detection.candidates.some((c) => c.id === expectedTarget.id));

    if (!isMatch) {
      await statusMsg.edit({
        ...buildErrorPayload('Unable to complete', formatPromNotFoundError(displayName)),
        files: [],
      });
      return;
    }
  }

  const preview = extractPreview(fetched.content, 5, 680);
  const buf = Buffer.from(fetched.content, 'utf8');
  const attachment = new AttachmentBuilder(buf, { name: fetched.filename });

  await statusMsg.edit({
    ...buildFileSuccessPayload({
      title: 'Script fetched',
      bodyLines: [
        `Downloaded from **${fetched.provider}**.`,
        '',
        '**Preview (first 5 lines):**',
        `\`\`\`lua\n${preview}\n\`\`\``,
      ],
      elapsedMs: Date.now() - startedAt,
      filename: fetched.filename,
      bytes: buf.byteLength,
      verb: 'Fetched',
      detection,
    }),
    files: [attachment],
  });
}

export async function handleBeautifyCommand(message, argsText) {
  const startedAt = Date.now();
  let sample;
  try {
    sample = await resolveSampleInput(message, argsText);
  } catch (err) {
    await message.reply(buildErrorPayload('Unable to complete', err.message));
    return;
  }
  if (!sample) {
    await message.reply(
      buildInfoPayload('Add a sample', [
        'Attach a `.lua`, `.luau`, or `.txt` file, provide a URL/loadstring, paste a code block, or reply to a sample.',
      ])
    );
    return;
  }

  const formatted = beautifyLua(sample.source);
  const buf = Buffer.from(formatted, 'utf8');
  const attachment = new AttachmentBuilder(buf, { name: 'beautified.lua' });
  await message.reply({
    ...buildFileSuccessPayload({
      title: 'Source formatted',
      bodyLines: [`Beautified **${formatBytes(sample.bytes)}** of Lua/Luau source.`],
      elapsedMs: Date.now() - startedAt,
      filename: 'beautified.lua',
      bytes: buf.byteLength,
      verb: 'Generated',
    }),
    files: [attachment],
  });
}

export async function handleRenameCommand(message, argsText) {
  const startedAt = Date.now();
  let sample;
  try {
    sample = await resolveSampleInput(message, argsText);
  } catch (err) {
    await message.reply(buildErrorPayload('Unable to complete', err.message));
    return;
  }
  if (!sample) {
    await message.reply(
      buildInfoPayload('Add a sample', [
        'Attach a `.lua`, `.luau`, or `.txt` file, provide a URL/loadstring, paste a code block, or reply to a sample.',
      ])
    );
    return;
  }

  const result = renameLuaIdentifiers(sample.source);
  const buf = Buffer.from(result.code, 'utf8');
  const attachment = new AttachmentBuilder(buf, { name: 'renamed.lua' });
  await message.reply({
    ...buildFileSuccessPayload({
      title: 'Identifiers renamed',
      bodyLines: [`Renamed **${result.renamedCount}** obfuscated identifier(s).`],
      elapsedMs: Date.now() - startedAt,
      filename: 'renamed.lua',
      bytes: buf.byteLength,
      verb: 'Generated',
    }),
    files: [attachment],
  });
}

export async function handleInvitesCommand(message) {
  if (!message.guild) {
    await message.reply(buildErrorPayload('Server only', 'Run this command inside a Discord server.'));
    return;
  }
  const count = getInviteCount(message.guild.id, message.author.id);
  await message.reply(
    buildInfoPayload('Invites', [`<@${message.author.id}> has **${count}** tracked invite(s).`])
  );
}

export async function handleLeaderboardCommand(message) {
  if (!message.guild) {
    await message.reply(buildErrorPayload('Server only', 'Run this command inside a Discord server.'));
    return;
  }
  const rows = getLeaderboard(message.guild.id, 10);
  const lines = rows.length
    ? rows.map((r, i) => `**${i + 1}.** <@${r.userId}> — **${r.count}**`)
    : ['No invites recorded yet.'];
  await message.reply(buildInfoPayload('Invite Leaderboard', lines));
}

export async function handleServerInfoCommand(message) {
  const g = message.guild;
  if (!g) {
    await message.reply(buildErrorPayload('Server only', 'Run this command inside a Discord server.'));
    return;
  }
  const lines = [
    `**Name:** ${g.name}`,
    `**Members:** ${g.memberCount}`,
    `**Channels:** ${g.channels.cache.size}`,
    `**Created:** <t:${Math.floor(g.createdTimestamp / 1000)}:R>`,
    `**Bot:** ${BOT_NAME}`,
  ];
  await message.reply(buildInfoPayload('Server information', lines));
}

export async function handleButtonInteraction(interaction) {
  const customId = interaction.customId || '';
  if (!customId.startsWith('sv:')) return;

  const parts = customId.split(':');
  const action = parts[1];

  // Tabbed .help menu
  if (action === 'help') {
    const [, , tab, authorId] = parts;
    if (interaction.user.id !== authorId) {
      await interaction.reply({
        content: 'This menu belongs to the command author.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.update(buildHelpPayload(tab, authorId));
    return;
  }

  // Deobfuscator picker button
  if (action === 'deobf') {
    const [, , sessionId, targetId, authorId] = parts;
    if (interaction.user.id !== authorId) {
      await interaction.reply({
        content: 'This menu belongs to the command author.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const session = getSession(sessionId);
    if (!session) {
      await interaction.reply({
        content: 'This menu has expired. Run `.deobf` again.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const target = findDeobfuscator(targetId);
    if (!target) {
      await interaction.reply({
        content: formatPromNotFoundError(targetId),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferUpdate();
    await executeDeobfFlow(interaction.message, target, session.sample);
    return;
  }

  // Constant dumper picker button
  if (action === 'dump') {
    const [, , sessionId, dumperId, authorId] = parts;
    if (interaction.user.id !== authorId) {
      await interaction.reply({
        content: 'This menu belongs to the command author.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const session = getSession(sessionId);
    if (!session) {
      await interaction.reply({
        content: 'This menu has expired. Run `.dump` again.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    const dumper = findDumper(dumperId);
    if (!dumper) {
      await interaction.reply({
        content: formatPromNotFoundError(dumperId),
        flags: MessageFlags.Ephemeral,
      });
      return;
    }
    await interaction.deferUpdate();
    await executeDumpFlow(interaction.message, dumper, session.sample);
  }
}
