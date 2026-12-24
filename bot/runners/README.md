# External Runner Adapters

By default, ShitVirtualize runs its built-in static analysis engine (safe, no untrusted Lua execution).

To attach full **VM devirtualizers** or **dynamic constant dumpers**, place executable scripts inside this directory and enable them in `.env`:

```env
ENABLE_EXTERNAL_RUNNERS=true
RUNNERS_DIR=./runners
RUNNER_TIMEOUT_MS=25000
```

## Naming Convention

- Deobfuscators: `deobf_<id>.(js|py|lua)`
  - `deobf_prometheus.lua` / `.js` / `.py`
  - `deobf_moonveil.lua`
  - `deobf_luaobfuscator.lua`
  - `deobf_ironbrew2.lua`
  - `deobf_moonsec.lua`
  - `deobf_luraph.lua`
- Constant dumpers: `dump_<id>.(js|py|lua)`
  - `dump_luraph.lua`
  - `dump_ironbrew1.lua`
  - `dump_wynfuscate.lua`

## Invocation Contract

The bot invokes the runner with two file path arguments:

```
<runtime> <runner_file> <inputPath> <outputPath>
```

- Read the raw script from `inputPath` (`argv[2]` in Node, `sys.argv[1]` in Python, `arg[1]` in Lua).
- Write the recovered Lua source or constants dump to `outputPath` (or print to stdout).
- Exit with code `0` on success, or non-zero with an error message on stderr.
- The bot cleans up temp files automatically after execution.
