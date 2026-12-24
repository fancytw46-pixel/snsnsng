import { createRequire } from 'module';

const require = createRequire(import.meta.url);

// Patch Fengari's TString hash function BEFORE any lua_State is created.
// Upstream fengari/src/lstring.js concatenates `str[i].toString(16)` without
// zero-padding, causing hash collisions in Lua tables between binary strings
// like string.char(17, 1) ("|111") and string.char(1, 17) ("|111").
// This broke Luraph v7–v14 LZW dictionaries and bytecode tables.
const lstring = require('fengari/src/lstring.js');
const HEX_TABLE: string[] = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, '0')
);

lstring.luaS_hash = function luaS_hashPatched(str: Uint8Array): string {
  let s = '|';
  for (let i = 0; i < str.length; i++) {
    s += HEX_TABLE[str[i]];
  }
  return s;
};

lstring.luaS_hashlongstr = function luaS_hashlongstrPatched(ts: {
  hash: string | null;
  realstring: Uint8Array;
}): string {
  if (ts.hash === null) {
    const arr = ts.realstring;
    let s = '|';
    for (let i = 0; i < arr.length; i++) {
      s += HEX_TABLE[arr[i]];
    }
    ts.hash = s;
  }
  return ts.hash;
};

const fengari = require('fengari');
export { fengari };

const { lua, lauxlib, to_luastring } = fengari;

function toU32(st: any, idx: number): number {
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  return Math.floor(n) >>> 0;
}

function toI32(st: any, idx: number): number {
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== 'number' || !Number.isFinite(n)) return 0;
  return Math.floor(n) | 0;
}

function toIntOpt(st: any, idx: number, defVal = 0): number {
  if (lua.lua_isnoneornil(st, idx)) return defVal;
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== 'number' || !Number.isFinite(n)) return defVal;
  return Math.trunc(n);
}

export function installFastBit32(L: any): void {
  const methods: Record<string, (st: any) => number> = {
    band(st: any) {
      const argc = lua.lua_gettop(st);
      if (argc === 0) {
        lua.lua_pushnumber(st, 0xffffffff);
        return 1;
      }
      let r = toU32(st, 1);
      for (let i = 2; i <= argc; i++) {
        r = (r & toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bor(st: any) {
      const argc = lua.lua_gettop(st);
      let r = 0;
      for (let i = 1; i <= argc; i++) {
        r = (r | toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bxor(st: any) {
      const argc = lua.lua_gettop(st);
      let r = 0;
      for (let i = 1; i <= argc; i++) {
        r = (r ^ toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bnot(st: any) {
      lua.lua_pushnumber(st, (~toU32(st, 1)) >>> 0);
      return 1;
    },
    lshift(st: any) {
      const a = toU32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp >= 32 || disp <= -32) {
        lua.lua_pushnumber(st, 0);
      } else if (disp < 0) {
        lua.lua_pushnumber(st, a >>> -disp);
      } else {
        lua.lua_pushnumber(st, (a << disp) >>> 0);
      }
      return 1;
    },
    rshift(st: any) {
      const a = toU32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp >= 32 || disp <= -32) {
        lua.lua_pushnumber(st, 0);
      } else if (disp < 0) {
        lua.lua_pushnumber(st, (a << -disp) >>> 0);
      } else {
        lua.lua_pushnumber(st, a >>> disp);
      }
      return 1;
    },
    arshift(st: any) {
      const a = toI32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp < 0) {
        lua.lua_pushnumber(st, disp <= -32 ? 0 : (a << -disp) >>> 0);
      } else if (disp >= 32) {
        lua.lua_pushnumber(st, a < 0 ? 0xffffffff : 0);
      } else {
        lua.lua_pushnumber(st, (a >> disp) >>> 0);
      }
      return 1;
    },
    lrotate(st: any) {
      const a = toU32(st, 1);
      const disp = ((toIntOpt(st, 2, 0) % 32) + 32) % 32;
      lua.lua_pushnumber(st, disp === 0 ? a : ((a << disp) | (a >>> (32 - disp))) >>> 0);
      return 1;
    },
    rrotate(st: any) {
      const a = toU32(st, 1);
      const disp = ((toIntOpt(st, 2, 0) % 32) + 32) % 32;
      lua.lua_pushnumber(st, disp === 0 ? a : ((a >>> disp) | (a << (32 - disp))) >>> 0);
      return 1;
    },
    extract(st: any) {
      const a = toU32(st, 1);
      const field = toIntOpt(st, 2, 0);
      const width = toIntOpt(st, 3, 1);
      if (field < 0 || width <= 0 || field + width > 32) {
        const mask = width >= 32 ? 0xffffffff : width <= 0 ? 0 : ((1 << width) - 1) >>> 0;
        lua.lua_pushnumber(st, ((field >= 32 ? 0 : a >>> Math.max(0, field)) & mask) >>> 0);
        return 1;
      }
      const mask = width >= 32 ? 0xffffffff : ((1 << width) - 1) >>> 0;
      lua.lua_pushnumber(st, ((a >>> field) & mask) >>> 0);
      return 1;
    },
    replace(st: any) {
      const a = toU32(st, 1);
      const v = toU32(st, 2);
      const field = Math.max(0, toIntOpt(st, 3, 0));
      const width = Math.max(1, toIntOpt(st, 4, 1));
      const mask = width >= 32 ? 0xffffffff : ((1 << width) - 1) >>> 0;
      const shiftedMask = (mask << field) >>> 0;
      lua.lua_pushnumber(st, ((a & ~shiftedMask) | ((v & mask) << field)) >>> 0);
      return 1;
    },
    btest(st: any) {
      const argc = lua.lua_gettop(st);
      if (argc === 0) {
        lua.lua_pushboolean(st, true);
        return 1;
      }
      let r = toU32(st, 1);
      for (let i = 2; i <= argc; i++) {
        r = (r & toU32(st, i)) >>> 0;
      }
      lua.lua_pushboolean(st, r !== 0);
      return 1;
    },
    countlz(st: any) {
      lua.lua_pushinteger(st, Math.clz32(toU32(st, 1)));
      return 1;
    },
    countrz(st: any) {
      const a = toU32(st, 1);
      lua.lua_pushinteger(st, a === 0 ? 32 : 31 - Math.clz32((a & -a) >>> 0));
      return 1;
    },
    byteswap(st: any) {
      const x = toU32(st, 1);
      lua.lua_pushnumber(
        st,
        (((x & 0xff) << 24) | ((x & 0xff00) << 8) | ((x >>> 8) & 0xff00) | (x >>> 24)) >>> 0
      );
      return 1;
    },
  };

  lua.lua_newtable(L);
  for (const [k, fn] of Object.entries(methods)) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setfield(L, -2, to_luastring(k));
  }
  lua.lua_setglobal(L, to_luastring('__FAST_BIT32'));
}

const scratchBuf = new ArrayBuffer(8);
const scratchU8 = new Uint8Array(scratchBuf);
const scratchDV = new DataView(scratchBuf);

function unpackIntBytes(
  bytes: Uint8Array,
  offset0: number,
  n: number,
  signed: boolean,
  little: boolean
): number {
  if (n <= 6) {
    let val = 0;
    if (little) {
      let mult = 1;
      for (let k = 0; k < n; k++) {
        const b = offset0 + k < bytes.length ? bytes[offset0 + k] : 0;
        val += b * mult;
        mult *= 256;
      }
    } else {
      for (let k = 0; k < n; k++) {
        const b = offset0 + k < bytes.length ? bytes[offset0 + k] : 0;
        val = val * 256 + b;
      }
    }
    if (signed) {
      const signLimit = Math.pow(2, n * 8 - 1);
      if (val >= signLimit) {
        val -= Math.pow(2, n * 8);
      }
    }
    return val;
  }

  let val = 0n;
  if (little) {
    for (let k = n - 1; k >= 0; k--) {
      const b = offset0 + k < bytes.length ? BigInt(bytes[offset0 + k]) : 0n;
      val = (val << 8n) | b;
    }
  } else {
    for (let k = 0; k < n; k++) {
      const b = offset0 + k < bytes.length ? BigInt(bytes[offset0 + k]) : 0n;
      val = (val << 8n) | b;
    }
  }
  if (signed) {
    const bits = BigInt(n * 8);
    const signBit = 1n << (bits - 1n);
    if ((val & signBit) !== 0n) {
      val -= 1n << bits;
    }
  }
  return Number(val);
}

function packIntBytes(
  numVal: number,
  n: number,
  little: boolean,
  out: Uint8Array,
  outOffset: number
): void {
  const truncated = Number.isFinite(numVal) ? Math.trunc(numVal) : 0;
  if (n <= 4 && truncated >= -2147483648 && truncated <= 4294967295) {
    let v = truncated >>> 0;
    if (little) {
      for (let k = 0; k < n; k++) {
        out[outOffset + k] = v & 0xff;
        v >>>= 8;
      }
    } else {
      for (let k = n - 1; k >= 0; k--) {
        out[outOffset + k] = v & 0xff;
        v >>>= 8;
      }
    }
    return;
  }

  let bi: bigint;
  try {
    bi = BigInt(truncated);
  } catch {
    bi = 0n;
  }
  if (little) {
    for (let k = 0; k < n; k++) {
      out[outOffset + k] = Number(bi & 0xffn);
      bi >>= 8n;
    }
  } else {
    for (let k = n - 1; k >= 0; k--) {
      out[outOffset + k] = Number(bi & 0xffn);
      bi >>= 8n;
    }
  }
}

function parseFmtItem(fmt: string, idx: number): { item: string; n: number; nextIdx: number } {
  const c = fmt[idx];
  switch (c) {
    case 'b':
    case 'B':
      return { item: c, n: 1, nextIdx: idx + 1 };
    case 'h':
    case 'H':
      return { item: c, n: 2, nextIdx: idx + 1 };
    case 'l':
    case 'L':
      return { item: c, n: 8, nextIdx: idx + 1 };
    case 'j':
    case 'J':
      return { item: c, n: 4, nextIdx: idx + 1 };
    case 'T':
      return { item: c, n: 8, nextIdx: idx + 1 };
    case 'f':
      return { item: c, n: 4, nextIdx: idx + 1 };
    case 'd':
    case 'n':
      return { item: c, n: 8, nextIdx: idx + 1 };
    case 'x':
    case 'z':
      return { item: c, n: 1, nextIdx: idx + 1 };
    case 'i':
    case 'I':
    case 's':
    case 'c': {
      let j = idx + 1;
      while (j < fmt.length && fmt[j] >= '0' && fmt[j] <= '9') j++;
      const nStr = fmt.slice(idx + 1, j);
      const n = nStr ? parseInt(nStr, 10) : c === 'c' ? 0 : 4;
      return { item: c, n, nextIdx: j };
    }
    default:
      return { item: c, n: 0, nextIdx: idx + 1 };
  }
}

function getLuaBytes(st: any, idx: number): Uint8Array {
  const raw = lua.lua_tostring(st, idx);
  if (!raw) return new Uint8Array(0);
  return raw;
}

function getFmtString(st: any, idx: number): string {
  const raw = lua.lua_tostring(st, idx);
  if (!raw) return '';
  let s = Buffer.from(raw).toString('latin1');
  if (s.includes('.')) {
    s = s.replace(/(\d+)\.0+/g, '$1');
  }
  return s;
}

export function installFastPackUnpack(L: any): void {
  const fastPack = (st: any): number => {
    const fmt = getFmtString(st, 1);

    // Hot single-item fast paths (Luraph Ascii85/VM uses "<I4", "<d", "<i8", etc. heavily)
    if (fmt === '<I4' || fmt === 'I4' || fmt === '<i4' || fmt === 'i4') {
      const out = new Uint8Array(4);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 4, true, out, 0);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === '>I4' || fmt === '>i4') {
      const out = new Uint8Array(4);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 4, false, out, 0);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === '<I8' || fmt === 'I8' || fmt === '<i8' || fmt === 'i8') {
      const out = new Uint8Array(8);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 8, true, out, 0);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === '>I8' || fmt === '>i8') {
      const out = new Uint8Array(8);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 8, false, out, 0);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === '<d' || fmt === 'd' || fmt === '<n' || fmt === 'n') {
      const out = new Uint8Array(8);
      new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, 2) || 0), true);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === '>d' || fmt === '>n') {
      const out = new Uint8Array(8);
      new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, 2) || 0), false);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === '<f' || fmt === 'f') {
      const out = new Uint8Array(4);
      new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, 2) || 0), true);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === '>f') {
      const out = new Uint8Array(4);
      new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, 2) || 0), false);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }

    const chunks: Uint8Array[] = [];
    let little = true;
    let align = 1;
    let totalLen = 0;
    let ai = 2;
    let i = 0;

    const pushChunk = (c: Uint8Array) => {
      chunks.push(c);
      totalLen += c.length;
    };

    const padAlign = (itemSize: number) => {
      const a = Math.min(align, itemSize);
      if (a > 1) {
        const rem = totalLen % a;
        if (rem !== 0) {
          pushChunk(new Uint8Array(a - rem));
        }
      }
    };

    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === ' ') {
        i++;
      } else if (ch === '<' || ch === '=') {
        little = true;
        i++;
      } else if (ch === '>') {
        little = false;
        i++;
      } else if (ch === '!') {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= '0' && fmt[i] <= '9') i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === 'X') {
        const sub = parseFmtItem(fmt, i + 1);
        padAlign(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === 'x') {
          pushChunk(new Uint8Array(1));
        } else if (
          item === 'b' ||
          item === 'B' ||
          item === 'h' ||
          item === 'H' ||
          item === 'l' ||
          item === 'L' ||
          item === 'j' ||
          item === 'J' ||
          item === 'T' ||
          item === 'i' ||
          item === 'I'
        ) {
          padAlign(n);
          const out = new Uint8Array(n);
          packIntBytes(lua.lua_tonumber(st, ai++) || 0, n, little, out, 0);
          pushChunk(out);
        } else if (item === 'f') {
          padAlign(4);
          const out = new Uint8Array(4);
          new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, ai++) || 0), little);
          pushChunk(out);
        } else if (item === 'd' || item === 'n') {
          padAlign(8);
          const out = new Uint8Array(8);
          new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, ai++) || 0), little);
          pushChunk(out);
        } else if (item === 'z') {
          const sb = getLuaBytes(st, ai++);
          const out = new Uint8Array(sb.length + 1);
          out.set(sb, 0);
          out[sb.length] = 0;
          pushChunk(out);
        } else if (item === 'c') {
          const sb = getLuaBytes(st, ai++);
          const out = new Uint8Array(n);
          out.set(sb.subarray(0, n), 0);
          pushChunk(out);
        } else if (item === 's') {
          padAlign(n);
          const sb = getLuaBytes(st, ai++);
          const lenBuf = new Uint8Array(n);
          packIntBytes(sb.length, n, little, lenBuf, 0);
          pushChunk(lenBuf);
          pushChunk(sb);
        }
      }
    }

    const combined = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      combined.set(c, pos);
      pos += c.length;
    }
    lua.lua_pushlstring(st, combined, combined.length);
    return 1;
  };

  const fastUnpack = (st: any): number => {
    const fmt = getFmtString(st, 1);
    const bytes = getLuaBytes(st, 2);
    let cur1 = lua.lua_isnoneornil(st, 3) ? 1 : Math.trunc(lua.lua_tonumber(st, 3) || 1);
    if (cur1 < 0) cur1 = bytes.length + cur1 + 1;
    let cur0 = Math.max(0, cur1 - 1);

    // Hot single-item fast paths
    switch (fmt) {
      case '<B':
      case 'B':
      case '>B': {
        lua.lua_pushinteger(st, cur0 < bytes.length ? bytes[cur0] : 0);
        lua.lua_pushinteger(st, cur0 + 2);
        return 2;
      }
      case '<b':
      case 'b':
      case '>b': {
        const v = cur0 < bytes.length ? bytes[cur0] : 0;
        lua.lua_pushinteger(st, v >= 128 ? v - 256 : v);
        lua.lua_pushinteger(st, cur0 + 2);
        return 2;
      }
      case '<H':
      case 'H': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, false, true));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case '>H': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, false, false));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case '<h':
      case 'h': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, true, true));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case '>h': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, true, false));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case '<I4':
      case 'I4': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 4, false, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case '>I4': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 4, false, false));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case '<i4':
      case 'i4': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 4, true, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case '>i4': {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 4, true, false));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case '<I8':
      case 'I8': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, false, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '>I8': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, false, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '<i8':
      case 'i8': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, true, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '>i8': {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, true, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '<d':
      case 'd':
      case '<n':
      case 'n': {
        for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat64(0, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '>d':
      case '>n': {
        for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat64(0, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case '<f':
      case 'f': {
        for (let k = 0; k < 4; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat32(0, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case '>f': {
        for (let k = 0; k < 4; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat32(0, false));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
    }

    let little = true;
    let align = 1;
    let retCount = 0;
    let i = 0;

    const alignOffset = (itemSize: number) => {
      const a = Math.min(align, itemSize);
      if (a > 1) {
        const rem = cur0 % a;
        if (rem !== 0) cur0 += a - rem;
      }
    };

    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === ' ') {
        i++;
      } else if (ch === '<' || ch === '=') {
        little = true;
        i++;
      } else if (ch === '>') {
        little = false;
        i++;
      } else if (ch === '!') {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= '0' && fmt[i] <= '9') i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === 'X') {
        const sub = parseFmtItem(fmt, i + 1);
        alignOffset(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === 'x') {
          cur0 += 1;
        } else if (
          item === 'b' ||
          item === 'h' ||
          item === 'l' ||
          item === 'j' ||
          item === 'i'
        ) {
          alignOffset(n);
          lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, n, true, little));
          cur0 += n;
          retCount++;
        } else if (
          item === 'B' ||
          item === 'H' ||
          item === 'L' ||
          item === 'J' ||
          item === 'T' ||
          item === 'I'
        ) {
          alignOffset(n);
          lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, n, false, little));
          cur0 += n;
          retCount++;
        } else if (item === 'f') {
          alignOffset(4);
          for (let k = 0; k < 4; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
          lua.lua_pushnumber(st, scratchDV.getFloat32(0, little));
          cur0 += 4;
          retCount++;
        } else if (item === 'd' || item === 'n') {
          alignOffset(8);
          for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
          lua.lua_pushnumber(st, scratchDV.getFloat64(0, little));
          cur0 += 8;
          retCount++;
        } else if (item === 'z') {
          let end = cur0;
          while (end < bytes.length && bytes[end] !== 0) end++;
          const slice = bytes.subarray(cur0, end);
          lua.lua_pushlstring(st, slice, slice.length);
          cur0 = end < bytes.length ? end + 1 : bytes.length;
          retCount++;
        } else if (item === 'c') {
          const slice = bytes.subarray(cur0, Math.min(bytes.length, cur0 + n));
          lua.lua_pushlstring(st, slice, slice.length);
          cur0 += n;
          retCount++;
        } else if (item === 's') {
          alignOffset(n);
          const strLen = unpackIntBytes(bytes, cur0, n, false, little);
          cur0 += n;
          const slice = bytes.subarray(cur0, Math.min(bytes.length, cur0 + strLen));
          lua.lua_pushlstring(st, slice, slice.length);
          cur0 += strLen;
          retCount++;
        }
      }
    }

    lua.lua_pushinteger(st, cur0 + 1);
    return retCount + 1;
  };

  const fastPackSize = (st: any): number => {
    const fmt = getFmtString(st, 1);
    let total = 0;
    let align = 1;
    let i = 0;
    const alignTotal = (itemSize: number) => {
      const a = Math.min(align, itemSize);
      if (a > 1) {
        const rem = total % a;
        if (rem !== 0) total += a - rem;
      }
    };
    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === ' ' || ch === '<' || ch === '>' || ch === '=') {
        i++;
      } else if (ch === '!') {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= '0' && fmt[i] <= '9') i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === 'X') {
        const sub = parseFmtItem(fmt, i + 1);
        alignTotal(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === 's' || item === 'z') {
          lauxlib.luaL_error(st, to_luastring('variable-length format'));
          return 0;
        }
        if (item !== 'x' && item !== 'c') alignTotal(n);
        total += n;
      }
    }
    lua.lua_pushinteger(st, total);
    return 1;
  };

  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, fastPack);
  lua.lua_setfield(L, -2, to_luastring('pack'));
  lua.lua_pushjsfunction(L, fastUnpack);
  lua.lua_setfield(L, -2, to_luastring('unpack'));
  lua.lua_pushjsfunction(L, fastPackSize);
  lua.lua_setfield(L, -2, to_luastring('packsize'));
  lua.lua_setglobal(L, to_luastring('__FAST_PACK'));
}

interface LuauBufHolder {
  bytes: Uint8Array;
  dv: DataView;
}

export function installFastBuffer(L: any): void {
  const bufMap = new WeakMap<object, LuauBufHolder>();

  const pushNewBuffer = (st: any, bytes: Uint8Array): number => {
    lua.lua_newuserdata(st, 0);
    const ud = lua.lua_touserdata(st, -1);
    bufMap.set(ud, {
      bytes,
      dv: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    });
    return 1;
  };

  const getHolder = (st: any, idx: number): LuauBufHolder | null => {
    const ud = lua.lua_touserdata(st, idx);
    if (!ud || typeof ud !== 'object') return null;
    return bufMap.get(ud) || null;
  };

  const isLuauBuffer = (st: any): number => {
    const ud = lua.lua_touserdata(st, 1);
    lua.lua_pushboolean(st, Boolean(ud && typeof ud === 'object' && bufMap.has(ud)));
    return 1;
  };

  const methods: Record<string, (st: any) => number> = {
    create(st: any) {
      const size = Math.max(0, Math.min(32_000_000, Math.floor(lua.lua_tonumber(st, 1) || 0)));
      return pushNewBuffer(st, new Uint8Array(size));
    },
    fromstring(st: any) {
      const src = getLuaBytes(st, 1);
      const copy = new Uint8Array(src.length);
      copy.set(src, 0);
      return pushNewBuffer(st, copy);
    },
    tostring(st: any) {
      const h = getHolder(st, 1);
      if (!h) {
        lua.lua_pushliteral(st, '');
        return 1;
      }
      lua.lua_pushlstring(st, h.bytes, h.bytes.length);
      return 1;
    },
    len(st: any) {
      const h = getHolder(st, 1);
      lua.lua_pushinteger(st, h ? h.bytes.length : 0);
      return 1;
    },
    readi8(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off < h.bytes.length ? h.dv.getInt8(off) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu8(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off < h.bytes.length ? h.bytes[off] : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readi16(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 2 <= h.bytes.length ? h.dv.getInt16(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu16(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 2 <= h.bytes.length ? h.dv.getUint16(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readi32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getInt32(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getUint32(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    readf32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getFloat32(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    readf64(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 8 <= h.bytes.length ? h.dv.getFloat64(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    writei8(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off < h.bytes.length) {
        h.bytes[off] = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 0xff;
      }
      return 0;
    },
    writeu8(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off < h.bytes.length) {
        h.bytes[off] = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 0xff;
      }
      return 0;
    },
    writei16(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 2 <= h.bytes.length) {
        h.dv.setInt16(off, Math.trunc(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    writeu16(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 2 <= h.bytes.length) {
        h.dv.setUint16(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) & 0xffff, true);
      }
      return 0;
    },
    writei32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setInt32(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) | 0, true);
      }
      return 0;
    },
    writeu32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setUint32(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) >>> 0, true);
      }
      return 0;
    },
    writef32(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setFloat32(off, Number(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    writef64(st: any) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 8 <= h.bytes.length) {
        h.dv.setFloat64(off, Number(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    readstring(st: any) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const cnt = Math.max(0, Math.floor(lua.lua_tonumber(st, 3) || 0));
      if (!h || off >= h.bytes.length || cnt === 0) {
        lua.lua_pushliteral(st, '');
        return 1;
      }
      const slice = h.bytes.subarray(off, Math.min(h.bytes.length, off + cnt));
      lua.lua_pushlstring(st, slice, slice.length);
      return 1;
    },
    writestring(st: any) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const src = getLuaBytes(st, 3);
      const cnt = lua.lua_isnoneornil(st, 4)
        ? src.length
        : Math.max(0, Math.floor(lua.lua_tonumber(st, 4) || 0));
      if (h && off < h.bytes.length) {
        const writeLen = Math.min(cnt, src.length, h.bytes.length - off);
        h.bytes.set(src.subarray(0, writeLen), off);
      }
      return 0;
    },
    copy(st: any) {
      const dst = getHolder(st, 1);
      const dstOff = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const src = getHolder(st, 3);
      const srcOff = Math.max(0, Math.floor(lua.lua_tonumber(st, 4) || 0));
      if (!dst || !src) return 0;
      const avail = Math.max(0, src.bytes.length - srcOff);
      const cnt = lua.lua_isnoneornil(st, 5)
        ? avail
        : Math.max(0, Math.min(avail, Math.floor(lua.lua_tonumber(st, 5) || 0)));
      const copyLen = Math.min(cnt, Math.max(0, dst.bytes.length - dstOff));
      if (copyLen > 0) {
        dst.bytes.set(src.bytes.slice(srcOff, srcOff + copyLen), dstOff);
      }
      return 0;
    },
    fill(st: any) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const val = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 0xff;
      if (!h || off >= h.bytes.length) return 0;
      const avail = h.bytes.length - off;
      const cnt = lua.lua_isnoneornil(st, 4)
        ? avail
        : Math.max(0, Math.min(avail, Math.floor(lua.lua_tonumber(st, 4) || 0)));
      h.bytes.fill(val, off, off + cnt);
      return 0;
    },
  };

  lua.lua_newtable(L);
  for (const [k, fn] of Object.entries(methods)) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setfield(L, -2, to_luastring(k));
  }
  lua.lua_setglobal(L, to_luastring('__FAST_BUFFER'));

  lua.lua_pushjsfunction(L, isLuauBuffer);
  lua.lua_setglobal(L, to_luastring('__IS_LUAU_BUFFER'));
}

export function installRealFenv(L: any): void {
  const pushTargetFn = (st: any, idx: number, defaultLevel: number): boolean => {
    if (lua.lua_isnoneornil(st, idx)) {
      const ar = new lua.lua_Debug();
      if (!lua.lua_getstack(st, defaultLevel, ar)) return false;
      lua.lua_getinfo(st, to_luastring('f'), ar);
      return lua.lua_isfunction(st, -1);
    }
    if (lua.lua_type(st, idx) === lua.LUA_TFUNCTION) {
      lua.lua_pushvalue(st, idx);
      return true;
    }
    if (lua.lua_isnumber(st, idx)) {
      const lvl = Math.floor(lua.lua_tonumber(st, idx) || 0);
      if (lvl === 0) {
        lua.lua_getglobal(st, to_luastring('__USER_ENV'));
        return false;
      }
      const ar = new lua.lua_Debug();
      if (!lua.lua_getstack(st, lvl, ar)) return false;
      lua.lua_getinfo(st, to_luastring('f'), ar);
      return lua.lua_isfunction(st, -1);
    }
    return false;
  };

  const findEnvUpvalue = (st: any, fnIdx: number): number => {
    let n = 1;
    while (true) {
      const name = lua.lua_getupvalue(st, fnIdx, n);
      if (!name) break;
      lua.lua_pop(st, 1);
      if (name.length === 4 && name[0] === 95 && name[1] === 69 && name[2] === 78 && name[3] === 86) {
        return n;
      }
      n++;
    }
    return -1;
  };

  lua.lua_pushjsfunction(L, (st: any) => {
    const t1 = lua.lua_type(st, 1);
    if (t1 !== lua.LUA_TNONE && t1 !== lua.LUA_TNIL && t1 !== lua.LUA_TFUNCTION && t1 !== lua.LUA_TNUMBER) {
      return lauxlib.luaL_argerror(
        st,
        1,
        `number expected, got ${Buffer.from(lua.lua_typename(st, t1)).toString('utf8')}`
      );
    }
    if (t1 === lua.LUA_TNUMBER) {
      const lvl = Math.floor(lua.lua_tonumber(st, 1));
      if (lvl < 0) {
        return lauxlib.luaL_argerror(st, 1, 'level must be non-negative');
      }
      if (lvl === 0) {
        lua.lua_getglobal(st, to_luastring('__USER_ENV'));
        return 1;
      }
    }
    const gotFn = pushTargetFn(st, 1, 1);
    if (!gotFn) {
      lua.lua_getglobal(st, to_luastring('__USER_ENV'));
      return 1;
    }
    const fnIdx = lua.lua_gettop(st);
    const upIdx = findEnvUpvalue(st, fnIdx);
    if (upIdx > 0) {
      lua.lua_getupvalue(st, fnIdx, upIdx);
      if (lua.lua_istable(st, -1)) {
        return 1;
      }
      lua.lua_pop(st, 1);
    }
    lua.lua_getglobal(st, to_luastring('__USER_ENV'));
    return 1;
  });
  lua.lua_setglobal(L, to_luastring('__REAL_GETFENV'));

  lua.lua_pushjsfunction(L, (st: any) => {
    if (!lua.lua_istable(st, 2)) {
      if (lua.lua_isfunction(st, 1)) {
        lua.lua_pushvalue(st, 1);
        return 1;
      }
      return 0;
    }
    if (lua.lua_isnumber(st, 1) && Math.floor(lua.lua_tonumber(st, 1)) === 0) {
      return 0;
    }
    const gotFn = pushTargetFn(st, 1, 1);
    if (!gotFn) {
      return 0;
    }
    const fnIdx = lua.lua_gettop(st);
    const upIdx = findEnvUpvalue(st, fnIdx);
    if (upIdx > 0) {
      if (lauxlib.luaL_loadstring(st, to_luastring('return _ENV')) === lua.LUA_OK) {
        lua.lua_upvaluejoin(st, fnIdx, upIdx, -1, 1);
      }
      lua.lua_pop(st, 1);
      lua.lua_pushvalue(st, 2);
      lua.lua_setupvalue(st, fnIdx, upIdx);
    }
    if (lua.lua_isfunction(st, 1)) {
      lua.lua_pushvalue(st, 1);
      return 1;
    }
    return 0;
  });
  lua.lua_setglobal(L, to_luastring('__REAL_SETFENV'));
}

function isSandboxAbortError(st: any, errIdx: number): boolean {
  if (st.l_G?.__sandboxAborted) return true;
  if (lua.lua_type(st, errIdx) === lua.LUA_TSTRING) {
    const raw = lua.lua_tostring(st, errIdx);
    if (raw) {
      const msg = Buffer.from(raw).toString('utf8');
      if (msg.includes('SANDBOX_LIMIT_EXCEEDED')) return true;
    }
  }
  return false;
}

export function installSandboxControls(L: any): void {
  lua.lua_pushjsfunction(L, (st: any) => {
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
    }
    lauxlib.luaL_checkany(st, 1);
    const nargs = lua.lua_gettop(st) - 1;
    lua.lua_pushboolean(st, true);
    lua.lua_insert(st, 1);
    const status = lua.lua_pcall(st, nargs, lua.LUA_MULTRET, 0);
    if (status !== lua.LUA_OK && status !== lua.LUA_YIELD) {
      if (isSandboxAbortError(st, -1)) {
        st.l_G.__sandboxAborted = true;
        return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
      }
      lua.lua_pushboolean(st, false);
      lua.lua_pushvalue(st, -2);
      return 2;
    }
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
    }
    return lua.lua_gettop(st);
  });
  lua.lua_setglobal(L, to_luastring('__FAST_PCALL'));

  lua.lua_pushjsfunction(L, (st: any) => {
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
    }
    const n = lua.lua_gettop(st);
    lauxlib.luaL_checktype(st, 2, lua.LUA_TFUNCTION);
    lua.lua_pushboolean(st, true);
    lua.lua_pushvalue(st, 1);
    lua.lua_rotate(st, 3, 2);
    const status = lua.lua_pcall(st, n - 2, lua.LUA_MULTRET, 2);
    if (status !== lua.LUA_OK && status !== lua.LUA_YIELD) {
      if (isSandboxAbortError(st, -1)) {
        st.l_G.__sandboxAborted = true;
        return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
      }
      lua.lua_pushboolean(st, false);
      lua.lua_pushvalue(st, -2);
      return 2;
    }
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring('SANDBOX_LIMIT_EXCEEDED'));
    }
    return lua.lua_gettop(st) - 2;
  });
  lua.lua_setglobal(L, to_luastring('__FAST_XPCALL'));

  lua.lua_pushjsfunction(L, (st: any) => {
    const co = lua.lua_tothread(st, 1);
    const hookFn = st.l_G?.__sandboxHookFn;
    if (co && hookFn) {
      lua.lua_sethook(co, hookFn, lua.LUA_MASKCOUNT, 2000);
    }
    return 0;
  });
  lua.lua_setglobal(L, to_luastring('__HOOK_THREAD'));

  lua.lua_pushjsfunction(L, (st: any) => {
    lua.lua_pushboolean(st, Boolean(st.l_G?.__sandboxAborted));
    return 1;
  });
  lua.lua_setglobal(L, to_luastring('__IS_SANDBOX_ABORTED'));

  lua.lua_pushjsfunction(L, (st: any) => {
    if (st.l_G) st.l_G.__sandboxAborted = true;
    return 0;
  });
  lua.lua_setglobal(L, to_luastring('__MARK_SANDBOX_ABORT'));
}

function coerceLuaInt(st: any, idx: number, defVal = 0): number {
  if (lua.lua_isnoneornil(st, idx)) return defVal;
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== 'number' || Number.isNaN(n)) {
    return lauxlib.luaL_checkinteger(st, idx);
  }
  if (!Number.isFinite(n)) return n > 0 ? 2147483647 : -2147483648;
  const t = Math.trunc(n);
  if (t >= 2147483647) return 2147483647;
  if (t <= -2147483648) return -2147483648;
  return t;
}

export function installFastLuauLibs(L: any): void {
  const posrelat = (pos: number, len: number): number => {
    if (pos >= 0) return pos;
    if (0 - pos > len) return 0;
    return len + pos + 1;
  };

  lua.lua_newtable(L);

  lua.lua_pushjsfunction(L, (st: any) => {
    const s = lauxlib.luaL_checklstring(st, 1);
    const l = s.length;
    let start = posrelat(coerceLuaInt(st, 2), l);
    let end = posrelat(coerceLuaInt(st, 3, -1), l);
    if (start < 1) start = 1;
    if (end > l) end = l;
    if (start <= end) {
      const sub = s.subarray(start - 1, end);
      lua.lua_pushlstring(st, sub, sub.length);
    } else {
      lua.lua_pushliteral(st, '');
    }
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('sub'));

  lua.lua_pushjsfunction(L, (st: any) => {
    const s = lauxlib.luaL_checklstring(st, 1);
    const l = s.length;
    let posi = posrelat(coerceLuaInt(st, 2, 1), l);
    let pose = posrelat(lua.lua_isnoneornil(st, 3) ? posi : coerceLuaInt(st, 3, posi), l);
    if (posi < 1) posi = 1;
    if (pose > l) pose = l;
    if (posi > pose) return 0;
    const n = pose - posi + 1;
    lua.lua_checkstack(st, n);
    for (let k = 0; k < n; k++) {
      lua.lua_pushinteger(st, s[posi - 1 + k]);
    }
    return n;
  });
  lua.lua_setfield(L, -2, to_luastring('byte'));

  lua.lua_pushjsfunction(L, (st: any) => {
    const n = lua.lua_gettop(st);
    const out = new Uint8Array(n);
    for (let i = 1; i <= n; i++) {
      const c = coerceLuaInt(st, i);
      lauxlib.luaL_argcheck(st, c >= 0 && c <= 255, i, 'value out of range');
      out[i - 1] = c;
    }
    lua.lua_pushlstring(st, out, n);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('char'));

  lua.lua_pushjsfunction(L, (st: any) => {
    if (lua.lua_type(st, 1) === lua.LUA_TSTRING && lua.lua_tostring(st, 1)[0] === 35 /* '#' */) {
      lua.lua_pushinteger(st, lua.lua_gettop(st) - 1);
      return 1;
    }
    const n = lua.lua_gettop(st);
    let i = coerceLuaInt(st, 1);
    if (i < 0) i = n + i;
    else if (i > n) i = n;
    lauxlib.luaL_argcheck(st, 1 <= i, 1, 'index out of range');
    return n - i;
  });
  lua.lua_setfield(L, -2, to_luastring('select'));

  lua.lua_pushjsfunction(L, (st: any) => {
    if (lua.lua_type(st, 2) <= 0) {
      lauxlib.luaL_checkany(st, 1);
      if (lua.lua_type(st, 1) === lua.LUA_TNUMBER) {
        lua.lua_settop(st, 1);
        return 1;
      }
      const s = lua.lua_tostring(st, 1);
      if (s !== null && lua.lua_stringtonumber(st, s) === s.length + 1) {
        return 1;
      }
      lua.lua_pushnil(st);
      return 1;
    }
    const base = coerceLuaInt(st, 2);
    lauxlib.luaL_checktype(st, 1, lua.LUA_TSTRING);
    lauxlib.luaL_argcheck(st, 2 <= base && base <= 36, 2, 'base out of range');
    const raw = lua.lua_tostring(st, 1);
    const jsStr = Buffer.from(raw).toString('latin1').trim();
    const m = /^([+-]?)([0-9A-Za-z]+)$/.exec(jsStr);
    if (m) {
      const parsed = parseInt(m[1] + m[2], base);
      if (!Number.isNaN(parsed) && Number.isFinite(parsed)) {
        if (Number.isSafeInteger(parsed) && parsed >= -2147483648 && parsed <= 2147483647) {
          lua.lua_pushinteger(st, parsed);
        } else {
          lua.lua_pushnumber(st, parsed);
        }
        return 1;
      }
    }
    lua.lua_pushnil(st);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring('tonumber'));

  lua.lua_pushjsfunction(L, (st: any) => {
    const i = lua.lua_isnoneornil(st, 2) ? 1 : coerceLuaInt(st, 2, 1);
    let e = lua.lua_isnoneornil(st, 3) ? lauxlib.luaL_len(st, 1) : coerceLuaInt(st, 3);
    if (i > e) return 0;
    let n = e - i + 1;
    if (n > 8000) {
      n = 8000;
      e = i + 7999;
    }
    if (!lua.lua_checkstack(st, n)) {
      return lauxlib.luaL_error(st, to_luastring('too many results to unpack'));
    }
    for (let k = i; k <= e; k++) {
      lua.lua_geti(st, 1, k);
    }
    return n;
  });
  lua.lua_setfield(L, -2, to_luastring('unpack'));

  // Capture original string.gsub for safe fallback when fast paths don't apply
  lua.lua_getglobal(L, to_luastring('string'));
  lua.lua_getfield(L, -1, to_luastring('gsub'));
  const origGsubRef = lauxlib.luaL_ref(L, lua.LUA_REGISTRYINDEX);
  lua.lua_pop(L, 1);

  const callOrigGsub = (st: any): number => {
    const nargs = lua.lua_gettop(st);
    lua.lua_rawgeti(st, lua.LUA_REGISTRYINDEX, origGsubRef);
    lua.lua_insert(st, 1);
    lua.lua_call(st, nargs, lua.LUA_MULTRET);
    return lua.lua_gettop(st);
  };

  const probeTblBytes = (st: any, tblIdx: number, key: string): Uint8Array | null => {
    const savedTop = lua.lua_gettop(st);
    lua.lua_pushjsfunction(st, (s2: any) => {
      lua.lua_getfield(s2, 1, to_luastring(key));
      return 1;
    });
    lua.lua_pushvalue(st, tblIdx);
    const status = lua.lua_pcall(st, 1, 1, 0);
    let out: Uint8Array | null = null;
    if (status === lua.LUA_OK && lua.lua_type(st, -1) === lua.LUA_TSTRING) {
      const b = lua.lua_tostring(st, -1);
      if (b) out = Uint8Array.from(b);
    }
    lua.lua_settop(st, savedTop);
    return out;
  };

  const probeFnBytes = (st: any, fnIdx: number, arg: string): Uint8Array | null => {
    const savedTop = lua.lua_gettop(st);
    lua.lua_pushvalue(st, fnIdx);
    lua.lua_pushstring(st, to_luastring(arg));
    const status = lua.lua_pcall(st, 1, 1, 0);
    let out: Uint8Array | null = null;
    if (status === lua.LUA_OK && lua.lua_type(st, -1) === lua.LUA_TSTRING) {
      const b = lua.lua_tostring(st, -1);
      if (b) out = Uint8Array.from(b);
    }
    lua.lua_settop(st, savedTop);
    return out;
  };

  const eq4 = (a: Uint8Array | null, b0: number, b1: number, b2: number, b3: number): boolean =>
    Boolean(a && a.length === 4 && a[0] === b0 && a[1] === b1 && a[2] === b2 && a[3] === b3);

  const hexVal = (c: number): number => {
    if (c >= 48 && c <= 57) return c - 48;
    if (c >= 65 && c <= 70) return c - 55;
    if (c >= 97 && c <= 102) return c - 87;
    return -1;
  };

  lua.lua_pushjsfunction(L, (st: any) => {
    const argc = lua.lua_gettop(st);
    if (argc < 3) {
      return callOrigGsub(st);
    }
    if (argc >= 4 && !lua.lua_isnoneornil(st, 4)) {
      if (lua.lua_type(st, 4) === lua.LUA_TNUMBER) {
        lua.lua_pushinteger(st, coerceLuaInt(st, 4));
        lua.lua_replace(st, 4);
      }
      return callOrigGsub(st);
    }
    const strType = lua.lua_type(st, 1);
    const patType = lua.lua_type(st, 2);
    if (strType !== lua.LUA_TSTRING || patType !== lua.LUA_TSTRING) {
      return callOrigGsub(st);
    }
    const src = lua.lua_tostring(st, 1) as Uint8Array;
    const pat = lua.lua_tostring(st, 2) as Uint8Array;
    if (!src || !pat || src.length < 4096) {
      return callOrigGsub(st);
    }

    const replType = lua.lua_type(st, 3);

    // Fast path 1: gsub(s, "z", "!!!!!") (Ascii85 zero-block expansion)
    if (pat.length === 1 && pat[0] === 122 /* 'z' */ && replType === lua.LUA_TSTRING) {
      const repl = lua.lua_tostring(st, 3) as Uint8Array;
      if (repl && repl.length === 5) {
        let zCount = 0;
        for (let i = 0; i < src.length; i++) {
          if (src[i] === 122) zCount++;
        }
        if (zCount === 0) {
          lua.lua_pushvalue(st, 1);
          lua.lua_pushinteger(st, 0);
          return 2;
        }
        const out = new Uint8Array(src.length + zCount * 4);
        const r0 = repl[0], r1 = repl[1], r2 = repl[2], r3 = repl[3], r4 = repl[4];
        let oi = 0;
        for (let i = 0; i < src.length; i++) {
          const c = src[i];
          if (c === 122) {
            out[oi++] = r0;
            out[oi++] = r1;
            out[oi++] = r2;
            out[oi++] = r3;
            out[oi++] = r4;
          } else {
            out[oi++] = c;
          }
        }
        lua.lua_pushlstring(st, out, out.length);
        lua.lua_pushinteger(st, zCount);
        return 2;
      }
      return callOrigGsub(st);
    }

    // Fast path 2: gsub(s, ".....", ascii85_mt_table) (BE >I4 or LE <I4)
    if (
      pat.length === 5 &&
      pat[0] === 46 && pat[1] === 46 && pat[2] === 46 && pat[3] === 46 && pat[4] === 46 &&
      replType === lua.LUA_TTABLE &&
      lua.lua_getmetatable(st, 3)
    ) {
      lua.lua_pop(st, 1);
      // Verify all chunks are valid Ascii85 bytes (33..117) and no overflow
      const nChunks = Math.floor(src.length / 5);
      const tailLen = src.length - nChunks * 5;
      let validA85 = true;
      for (let i = 0; i < nChunks * 5; i++) {
        const b = src[i];
        if (b < 33 || b > 117) {
          validA85 = false;
          break;
        }
      }
      if (validA85) {
        const p0 = probeTblBytes(st, 3, '!!!!!');
        if (eq4(p0, 0, 0, 0, 0)) {
          const p1 = probeTblBytes(st, 3, '!!!!"');
          let isBE = eq4(p1, 0, 0, 0, 1);
          let isLE = eq4(p1, 1, 0, 0, 0);
          if (isBE || isLE) {
            // Confirm with a non-trivial 5-char key: "00000" -> 15 * (1+85+7225+614125+52200625) = 792330915 = 0x2F39EB23
            const p2 = probeTblBytes(st, 3, '00000');
            const verified = isBE
              ? eq4(p2, 0x2f, 0x39, 0xeb, 0x23)
              : eq4(p2, 0x23, 0xeb, 0x39, 0x2f);
            if (verified) {
              const out = new Uint8Array(nChunks * 4 + tailLen);
              let oi = 0;
              let overflow = false;
              for (let i = 0; i < nChunks * 5; i += 5) {
                const v =
                  (src[i + 4] - 33) +
                  (src[i + 3] - 33) * 85 +
                  (src[i + 2] - 33) * 7225 +
                  (src[i + 1] - 33) * 614125 +
                  (src[i] - 33) * 52200625;
                if (v > 0xffffffff) {
                  overflow = true;
                  break;
                }
                const u = v >>> 0;
                if (isBE) {
                  out[oi++] = (u >>> 24) & 0xff;
                  out[oi++] = (u >>> 16) & 0xff;
                  out[oi++] = (u >>> 8) & 0xff;
                  out[oi++] = u & 0xff;
                } else {
                  out[oi++] = u & 0xff;
                  out[oi++] = (u >>> 8) & 0xff;
                  out[oi++] = (u >>> 16) & 0xff;
                  out[oi++] = (u >>> 24) & 0xff;
                }
              }
              if (!overflow) {
                for (let t = 0; t < tailLen; t++) {
                  out[oi++] = src[nChunks * 5 + t];
                }
                lua.lua_pushlstring(st, out, oi);
                lua.lua_pushinteger(st, nChunks);
                return 2;
              }
            }
          }
        }
      }
      return callOrigGsub(st);
    }

    // Fast path 3: gsub(s, "..", rle_hex_decoder_fn) (Luraph v10-v13.6 RLE hex)
    if (
      pat.length === 2 &&
      pat[0] === 46 && pat[1] === 46 &&
      replType === lua.LUA_TFUNCTION &&
      src.length % 2 === 0
    ) {
      let markerChar = 0;
      let validRle = true;
      let outLen = 0;
      let pendingRep = 0;
      for (let i = 0; i < src.length; i += 2) {
        const a = src[i];
        const b = src[i + 1];
        const ha = hexVal(a);
        const hb = hexVal(b);
        if (ha >= 0 && hb >= 0) {
          if (pendingRep > 0) {
            outLen += pendingRep;
            pendingRep = 0;
          } else {
            outLen += 1;
          }
        } else if (a >= 48 && a <= 57 && b >= 71 && b <= 90 /* 'G'..'Z' */ && pendingRep === 0) {
          if (markerChar === 0) markerChar = b;
          else if (markerChar !== b) {
            validRle = false;
            break;
          }
          pendingRep = a - 48;
          if (pendingRep === 0) {
            validRle = false;
            break;
          }
        } else {
          validRle = false;
          break;
        }
      }
      if (validRle && pendingRep === 0 && markerChar !== 0 && outLen <= 16_000_000) {
        const mCh = String.fromCharCode(markerChar);
        const r0 = probeFnBytes(st, 3, '3' + mCh);
        const r1 = r0 && r0.length === 0 ? probeFnBytes(st, 3, '41') : null;
        const r2 =
          r1 && r1.length === 3 && r1[0] === 0x41 && r1[1] === 0x41 && r1[2] === 0x41
            ? probeFnBytes(st, 3, '42')
            : null;
        if (r2 && r2.length === 1 && r2[0] === 0x42) {
          const out = new Uint8Array(outLen);
          let oi = 0;
          let rep = 0;
          for (let i = 0; i < src.length; i += 2) {
            const a = src[i];
            const b = src[i + 1];
            if (b === markerChar) {
              rep = a - 48;
            } else {
              const byte = (hexVal(a) << 4) | hexVal(b);
              if (rep > 0) {
                for (let r = 0; r < rep; r++) out[oi++] = byte;
                rep = 0;
              } else {
                out[oi++] = byte;
              }
            }
          }
          lua.lua_pushlstring(st, out, oi);
          lua.lua_pushinteger(st, src.length / 2);
          return 2;
        }
      }
      return callOrigGsub(st);
    }

    return callOrigGsub(st);
  });
  lua.lua_setfield(L, -2, to_luastring('gsub'));

  lua.lua_setglobal(L, to_luastring('__FAST_LUAU_LIBS'));
}


