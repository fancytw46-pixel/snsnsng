# ShitVirtualize Discord Bot

Discord bot for Lua/Luau obfuscator detection, static deobfuscation, constant dumping, formatting, identifier renaming, and safe remote script fetching. Built with `discord.js` v14 using **Components V2** containers matching the exact dark card + accent bar layout (with classic embed fallback).

## Supported Names

No version numbers are displayed in buttons, `.help`, or error messages.

### Deobfuscators
- **Prometheus** (`.promdeobf`)
- **MoonVeil** (`.moonveil`)
- **LuaObfuscator** (`.luaobf` / `.chaoticgood`)
- **IronBrew2** (`.ibdeobf`)
- **MoonSec** (`.msdeobf`)
- **Luraph** (`.deobf` auto-detect or button)

### Constant Dumpers
- **Luraph** (`.lph`)
- **IronBrew1** (`.ib1`)
- **wYnFuscate** (`.wyn`)

### Utilities
- `.help` — Tabbed command panel (`Start`, `Deobfuscation`, `Dumping`, `Tools`)
- `.deobf` — Auto-detects supported obfuscators and runs immediately; otherwise opens name-only selection buttons locked to the command author
- `.dump` — Unified constants dumping panel
- `.detect` — Identifies the likely obfuscator name and confidence
- `.get <url> [obfuscator]` — Safely fetches a remote script (SSRF-guarded), shows a 5-line preview, attaches `fetched.lua`, and runs detection (or validates against the optional obfuscator name)
- `.beautify` — Token-aware Lua/Luau source formatter
- `.rename` — Identifier cleanup and renaming
- `.invites` / `.leaderboard` / `.serverinfo` — Server invite tracking and info

## Error Messages

- Wrong or missing obfuscator layer during deobfuscation or `.get`:
  ```
  Unable to complete
  [PROM-102] <Obfuscator Name> was not found.
  ```
- Wrong constant dumper selected:
  ```
  Wrong constants dumper
  ShitVirtualize does not think this file is <Dumper Name>.
  ```
- Another user clicking someone else's buttons:
  ```
  This menu belongs to the command author.
  ```

## Setup

1. **Install dependencies** (requires Node.js 20+):
   ```bash
   npm install
   ```

2. **Create `.env`** from `.env.example`:
   ```bash
   cp .env.example .env
   ```
   Fill in `DISCORD_TOKEN` and `DISCORD_CLIENT_ID`.

3. **Enable Message Content Intent** in the Discord Developer Portal (`Bot -> Privileged Gateway Intents -> Message Content Intent`). Enable `Server Members Intent` if you want full invite/member counts.

4. **Upload the bundled animated emojis** (from `assets/emojis/`):
   ```bash
   npm run upload-emojis
   ```
   This uploads `sv_loading.webp` and `sv_done.webp` directly as your Discord application's emojis and prints the exact `EMOJI_LOADING` and `EMOJI_DONE` strings to paste into `.env`.

5. **Start the bot**:
   ```bash
   npm start
   ```

## Sample Verification (Optional)

You can pull the public sample corpus locally and test detection heuristics without running Discord:

```bash
npm run fetch-samples
npm run test:detect
```

Sample folders targeted by `fetch-samples.js`:
- `Prometheus`
- `MoonVeil/v1.4.5`
- `LuaObfuscator/ChaoticGood`, `LuaObfuscator/ChaoticEvil`
- `IronBrew2`
- `MoonSec/V3`, `MoonSec/V2`
- `Luraph/v14.9`, `Luraph/v14.8`, `Luraph/v14.7`
- `Ironbrew1`
- `wYnFuscate`

## Built-In Pipelines vs. External VM Runners

The built-in Node.js engine performs real static analysis out of the box:
- Structural signature detection for all listed obfuscators (plus Luarmor bootstrapper recognition)
- String literal unescaping (decimal/hex/escape sequences)
- Constant arithmetic folding & redundant parenthesis stripping
- String table extraction and wrapper inspection
- Static constant pool dumping (strings, numbers, hex blobs, identifiers)
- Token-aware Lua/Luau beautifying & identifier renaming

For full **dynamic VM devirtualization** on commercial protectors (Luraph, MoonSec, MoonVeil, IronBrew2, IronBrew1, wYnFuscate), place your verified external lifter/dumper scripts inside `./runners/` and set `ENABLE_EXTERNAL_RUNNERS=true` in `.env`. See `runners/README.md` for the exact stdin/stdout JSON contract.

## Security Notes

- Untrusted Lua code is **never** executed on the host by default (`ENABLE_EXTERNAL_RUNNERS=false`).
- `.get <url>` validates protocol (`http:`/`https:`), blocks loopback/private/link-local IP ranges (SSRF guard), enforces redirect limits, timeout, and max payload size.
- External runner subprocesses run with a strict timeout and buffer cap and pass input via temp files with cleanup.
