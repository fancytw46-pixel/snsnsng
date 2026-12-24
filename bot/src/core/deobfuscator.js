// ../engine/botDeobfuscatorEntry.js
import { formatPromNotFoundError } from "../config/constants.js";
import { matchesObfuscator, detectObfuscator } from "./detector.js";

// ../engine/deobfuscator.ts
import zlib from "node:zlib";

// ../engine/patchFengari.ts
import { createRequire } from "module";
var require2 = createRequire(import.meta.url);
var lstring = require2("fengari/src/lstring.js");
var HEX_TABLE = Array.from(
  { length: 256 },
  (_, i) => i.toString(16).padStart(2, "0")
);
lstring.luaS_hash = function luaS_hashPatched(str) {
  let s = "|";
  for (let i = 0; i < str.length; i++) {
    s += HEX_TABLE[str[i]];
  }
  return s;
};
lstring.luaS_hashlongstr = function luaS_hashlongstrPatched(ts) {
  if (ts.hash === null) {
    const arr = ts.realstring;
    let s = "|";
    for (let i = 0; i < arr.length; i++) {
      s += HEX_TABLE[arr[i]];
    }
    ts.hash = s;
  }
  return ts.hash;
};
var fengari = require2("fengari");
var { lua, lauxlib, to_luastring } = fengari;
function toU32(st, idx) {
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.floor(n) >>> 0;
}
function toI32(st, idx) {
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.floor(n) | 0;
}
function toIntOpt(st, idx, defVal = 0) {
  if (lua.lua_isnoneornil(st, idx)) return defVal;
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== "number" || !Number.isFinite(n)) return defVal;
  return Math.trunc(n);
}
function installFastBit32(L) {
  const methods = {
    band(st) {
      const argc = lua.lua_gettop(st);
      if (argc === 0) {
        lua.lua_pushnumber(st, 4294967295);
        return 1;
      }
      let r = toU32(st, 1);
      for (let i = 2; i <= argc; i++) {
        r = (r & toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bor(st) {
      const argc = lua.lua_gettop(st);
      let r = 0;
      for (let i = 1; i <= argc; i++) {
        r = (r | toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bxor(st) {
      const argc = lua.lua_gettop(st);
      let r = 0;
      for (let i = 1; i <= argc; i++) {
        r = (r ^ toU32(st, i)) >>> 0;
      }
      lua.lua_pushnumber(st, r);
      return 1;
    },
    bnot(st) {
      lua.lua_pushnumber(st, ~toU32(st, 1) >>> 0);
      return 1;
    },
    lshift(st) {
      const a = toU32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp >= 32 || disp <= -32) {
        lua.lua_pushnumber(st, 0);
      } else if (disp < 0) {
        lua.lua_pushnumber(st, a >>> -disp);
      } else {
        lua.lua_pushnumber(st, a << disp >>> 0);
      }
      return 1;
    },
    rshift(st) {
      const a = toU32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp >= 32 || disp <= -32) {
        lua.lua_pushnumber(st, 0);
      } else if (disp < 0) {
        lua.lua_pushnumber(st, a << -disp >>> 0);
      } else {
        lua.lua_pushnumber(st, a >>> disp);
      }
      return 1;
    },
    arshift(st) {
      const a = toI32(st, 1);
      const disp = toIntOpt(st, 2, 0);
      if (disp < 0) {
        lua.lua_pushnumber(st, disp <= -32 ? 0 : a << -disp >>> 0);
      } else if (disp >= 32) {
        lua.lua_pushnumber(st, a < 0 ? 4294967295 : 0);
      } else {
        lua.lua_pushnumber(st, a >> disp >>> 0);
      }
      return 1;
    },
    lrotate(st) {
      const a = toU32(st, 1);
      const disp = (toIntOpt(st, 2, 0) % 32 + 32) % 32;
      lua.lua_pushnumber(st, disp === 0 ? a : (a << disp | a >>> 32 - disp) >>> 0);
      return 1;
    },
    rrotate(st) {
      const a = toU32(st, 1);
      const disp = (toIntOpt(st, 2, 0) % 32 + 32) % 32;
      lua.lua_pushnumber(st, disp === 0 ? a : (a >>> disp | a << 32 - disp) >>> 0);
      return 1;
    },
    extract(st) {
      const a = toU32(st, 1);
      const field = toIntOpt(st, 2, 0);
      const width = toIntOpt(st, 3, 1);
      if (field < 0 || width <= 0 || field + width > 32) {
        const mask2 = width >= 32 ? 4294967295 : width <= 0 ? 0 : (1 << width) - 1 >>> 0;
        lua.lua_pushnumber(st, ((field >= 32 ? 0 : a >>> Math.max(0, field)) & mask2) >>> 0);
        return 1;
      }
      const mask = width >= 32 ? 4294967295 : (1 << width) - 1 >>> 0;
      lua.lua_pushnumber(st, (a >>> field & mask) >>> 0);
      return 1;
    },
    replace(st) {
      const a = toU32(st, 1);
      const v = toU32(st, 2);
      const field = Math.max(0, toIntOpt(st, 3, 0));
      const width = Math.max(1, toIntOpt(st, 4, 1));
      const mask = width >= 32 ? 4294967295 : (1 << width) - 1 >>> 0;
      const shiftedMask = mask << field >>> 0;
      lua.lua_pushnumber(st, (a & ~shiftedMask | (v & mask) << field) >>> 0);
      return 1;
    },
    btest(st) {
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
    countlz(st) {
      lua.lua_pushinteger(st, Math.clz32(toU32(st, 1)));
      return 1;
    },
    countrz(st) {
      const a = toU32(st, 1);
      lua.lua_pushinteger(st, a === 0 ? 32 : 31 - Math.clz32((a & -a) >>> 0));
      return 1;
    },
    byteswap(st) {
      const x = toU32(st, 1);
      lua.lua_pushnumber(
        st,
        ((x & 255) << 24 | (x & 65280) << 8 | x >>> 8 & 65280 | x >>> 24) >>> 0
      );
      return 1;
    }
  };
  lua.lua_newtable(L);
  for (const [k, fn] of Object.entries(methods)) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setfield(L, -2, to_luastring(k));
  }
  lua.lua_setglobal(L, to_luastring("__FAST_BIT32"));
}
var scratchBuf = new ArrayBuffer(8);
var scratchU8 = new Uint8Array(scratchBuf);
var scratchDV = new DataView(scratchBuf);
function unpackIntBytes(bytes, offset0, n, signed, little) {
  if (n <= 6) {
    let val2 = 0;
    if (little) {
      let mult = 1;
      for (let k = 0; k < n; k++) {
        const b = offset0 + k < bytes.length ? bytes[offset0 + k] : 0;
        val2 += b * mult;
        mult *= 256;
      }
    } else {
      for (let k = 0; k < n; k++) {
        const b = offset0 + k < bytes.length ? bytes[offset0 + k] : 0;
        val2 = val2 * 256 + b;
      }
    }
    if (signed) {
      const signLimit = Math.pow(2, n * 8 - 1);
      if (val2 >= signLimit) {
        val2 -= Math.pow(2, n * 8);
      }
    }
    return val2;
  }
  let val = 0n;
  if (little) {
    for (let k = n - 1; k >= 0; k--) {
      const b = offset0 + k < bytes.length ? BigInt(bytes[offset0 + k]) : 0n;
      val = val << 8n | b;
    }
  } else {
    for (let k = 0; k < n; k++) {
      const b = offset0 + k < bytes.length ? BigInt(bytes[offset0 + k]) : 0n;
      val = val << 8n | b;
    }
  }
  if (signed) {
    const bits = BigInt(n * 8);
    const signBit = 1n << bits - 1n;
    if ((val & signBit) !== 0n) {
      val -= 1n << bits;
    }
  }
  return Number(val);
}
function packIntBytes(numVal, n, little, out, outOffset) {
  const truncated = Number.isFinite(numVal) ? Math.trunc(numVal) : 0;
  if (n <= 4 && truncated >= -2147483648 && truncated <= 4294967295) {
    let v = truncated >>> 0;
    if (little) {
      for (let k = 0; k < n; k++) {
        out[outOffset + k] = v & 255;
        v >>>= 8;
      }
    } else {
      for (let k = n - 1; k >= 0; k--) {
        out[outOffset + k] = v & 255;
        v >>>= 8;
      }
    }
    return;
  }
  let bi;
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
function parseFmtItem(fmt, idx) {
  const c = fmt[idx];
  switch (c) {
    case "b":
    case "B":
      return { item: c, n: 1, nextIdx: idx + 1 };
    case "h":
    case "H":
      return { item: c, n: 2, nextIdx: idx + 1 };
    case "l":
    case "L":
      return { item: c, n: 8, nextIdx: idx + 1 };
    case "j":
    case "J":
      return { item: c, n: 4, nextIdx: idx + 1 };
    case "T":
      return { item: c, n: 8, nextIdx: idx + 1 };
    case "f":
      return { item: c, n: 4, nextIdx: idx + 1 };
    case "d":
    case "n":
      return { item: c, n: 8, nextIdx: idx + 1 };
    case "x":
    case "z":
      return { item: c, n: 1, nextIdx: idx + 1 };
    case "i":
    case "I":
    case "s":
    case "c": {
      let j = idx + 1;
      while (j < fmt.length && fmt[j] >= "0" && fmt[j] <= "9") j++;
      const nStr = fmt.slice(idx + 1, j);
      const n = nStr ? parseInt(nStr, 10) : c === "c" ? 0 : 4;
      return { item: c, n, nextIdx: j };
    }
    default:
      return { item: c, n: 0, nextIdx: idx + 1 };
  }
}
function getLuaBytes(st, idx) {
  const raw = lua.lua_tostring(st, idx);
  if (!raw) return new Uint8Array(0);
  return raw;
}
function getFmtString(st, idx) {
  const raw = lua.lua_tostring(st, idx);
  if (!raw) return "";
  let s = Buffer.from(raw).toString("latin1");
  if (s.includes(".")) {
    s = s.replace(/(\d+)\.0+/g, "$1");
  }
  return s;
}
function installFastPackUnpack(L) {
  const fastPack = (st) => {
    const fmt = getFmtString(st, 1);
    if (fmt === "<I4" || fmt === "I4" || fmt === "<i4" || fmt === "i4") {
      const out = new Uint8Array(4);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 4, true, out, 0);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === ">I4" || fmt === ">i4") {
      const out = new Uint8Array(4);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 4, false, out, 0);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === "<I8" || fmt === "I8" || fmt === "<i8" || fmt === "i8") {
      const out = new Uint8Array(8);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 8, true, out, 0);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === ">I8" || fmt === ">i8") {
      const out = new Uint8Array(8);
      packIntBytes(lua.lua_tonumber(st, 2) || 0, 8, false, out, 0);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === "<d" || fmt === "d" || fmt === "<n" || fmt === "n") {
      const out = new Uint8Array(8);
      new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, 2) || 0), true);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === ">d" || fmt === ">n") {
      const out = new Uint8Array(8);
      new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, 2) || 0), false);
      lua.lua_pushlstring(st, out, 8);
      return 1;
    }
    if (fmt === "<f" || fmt === "f") {
      const out = new Uint8Array(4);
      new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, 2) || 0), true);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    if (fmt === ">f") {
      const out = new Uint8Array(4);
      new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, 2) || 0), false);
      lua.lua_pushlstring(st, out, 4);
      return 1;
    }
    const chunks = [];
    let little = true;
    let align = 1;
    let totalLen = 0;
    let ai = 2;
    let i = 0;
    const pushChunk = (c) => {
      chunks.push(c);
      totalLen += c.length;
    };
    const padAlign = (itemSize) => {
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
      if (ch === " ") {
        i++;
      } else if (ch === "<" || ch === "=") {
        little = true;
        i++;
      } else if (ch === ">") {
        little = false;
        i++;
      } else if (ch === "!") {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= "0" && fmt[i] <= "9") i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === "X") {
        const sub = parseFmtItem(fmt, i + 1);
        padAlign(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === "x") {
          pushChunk(new Uint8Array(1));
        } else if (item === "b" || item === "B" || item === "h" || item === "H" || item === "l" || item === "L" || item === "j" || item === "J" || item === "T" || item === "i" || item === "I") {
          padAlign(n);
          const out = new Uint8Array(n);
          packIntBytes(lua.lua_tonumber(st, ai++) || 0, n, little, out, 0);
          pushChunk(out);
        } else if (item === "f") {
          padAlign(4);
          const out = new Uint8Array(4);
          new DataView(out.buffer).setFloat32(0, Number(lua.lua_tonumber(st, ai++) || 0), little);
          pushChunk(out);
        } else if (item === "d" || item === "n") {
          padAlign(8);
          const out = new Uint8Array(8);
          new DataView(out.buffer).setFloat64(0, Number(lua.lua_tonumber(st, ai++) || 0), little);
          pushChunk(out);
        } else if (item === "z") {
          const sb = getLuaBytes(st, ai++);
          const out = new Uint8Array(sb.length + 1);
          out.set(sb, 0);
          out[sb.length] = 0;
          pushChunk(out);
        } else if (item === "c") {
          const sb = getLuaBytes(st, ai++);
          const out = new Uint8Array(n);
          out.set(sb.subarray(0, n), 0);
          pushChunk(out);
        } else if (item === "s") {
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
  const fastUnpack = (st) => {
    const fmt = getFmtString(st, 1);
    const bytes = getLuaBytes(st, 2);
    let cur1 = lua.lua_isnoneornil(st, 3) ? 1 : Math.trunc(lua.lua_tonumber(st, 3) || 1);
    if (cur1 < 0) cur1 = bytes.length + cur1 + 1;
    let cur0 = Math.max(0, cur1 - 1);
    switch (fmt) {
      case "<B":
      case "B":
      case ">B": {
        lua.lua_pushinteger(st, cur0 < bytes.length ? bytes[cur0] : 0);
        lua.lua_pushinteger(st, cur0 + 2);
        return 2;
      }
      case "<b":
      case "b":
      case ">b": {
        const v = cur0 < bytes.length ? bytes[cur0] : 0;
        lua.lua_pushinteger(st, v >= 128 ? v - 256 : v);
        lua.lua_pushinteger(st, cur0 + 2);
        return 2;
      }
      case "<H":
      case "H": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, false, true));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case ">H": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, false, false));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case "<h":
      case "h": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, true, true));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case ">h": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 2, true, false));
        lua.lua_pushinteger(st, cur0 + 3);
        return 2;
      }
      case "<I4":
      case "I4": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 4, false, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case ">I4": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 4, false, false));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case "<i4":
      case "i4": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 4, true, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case ">i4": {
        lua.lua_pushinteger(st, unpackIntBytes(bytes, cur0, 4, true, false));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case "<I8":
      case "I8": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, false, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case ">I8": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, false, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case "<i8":
      case "i8": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, true, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case ">i8": {
        lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, 8, true, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case "<d":
      case "d":
      case "<n":
      case "n": {
        for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat64(0, true));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case ">d":
      case ">n": {
        for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat64(0, false));
        lua.lua_pushinteger(st, cur0 + 9);
        return 2;
      }
      case "<f":
      case "f": {
        for (let k = 0; k < 4; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
        lua.lua_pushnumber(st, scratchDV.getFloat32(0, true));
        lua.lua_pushinteger(st, cur0 + 5);
        return 2;
      }
      case ">f": {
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
    const alignOffset = (itemSize) => {
      const a = Math.min(align, itemSize);
      if (a > 1) {
        const rem = cur0 % a;
        if (rem !== 0) cur0 += a - rem;
      }
    };
    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === " ") {
        i++;
      } else if (ch === "<" || ch === "=") {
        little = true;
        i++;
      } else if (ch === ">") {
        little = false;
        i++;
      } else if (ch === "!") {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= "0" && fmt[i] <= "9") i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === "X") {
        const sub = parseFmtItem(fmt, i + 1);
        alignOffset(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === "x") {
          cur0 += 1;
        } else if (item === "b" || item === "h" || item === "l" || item === "j" || item === "i") {
          alignOffset(n);
          lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, n, true, little));
          cur0 += n;
          retCount++;
        } else if (item === "B" || item === "H" || item === "L" || item === "J" || item === "T" || item === "I") {
          alignOffset(n);
          lua.lua_pushnumber(st, unpackIntBytes(bytes, cur0, n, false, little));
          cur0 += n;
          retCount++;
        } else if (item === "f") {
          alignOffset(4);
          for (let k = 0; k < 4; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
          lua.lua_pushnumber(st, scratchDV.getFloat32(0, little));
          cur0 += 4;
          retCount++;
        } else if (item === "d" || item === "n") {
          alignOffset(8);
          for (let k = 0; k < 8; k++) scratchU8[k] = cur0 + k < bytes.length ? bytes[cur0 + k] : 0;
          lua.lua_pushnumber(st, scratchDV.getFloat64(0, little));
          cur0 += 8;
          retCount++;
        } else if (item === "z") {
          let end = cur0;
          while (end < bytes.length && bytes[end] !== 0) end++;
          const slice = bytes.subarray(cur0, end);
          lua.lua_pushlstring(st, slice, slice.length);
          cur0 = end < bytes.length ? end + 1 : bytes.length;
          retCount++;
        } else if (item === "c") {
          const slice = bytes.subarray(cur0, Math.min(bytes.length, cur0 + n));
          lua.lua_pushlstring(st, slice, slice.length);
          cur0 += n;
          retCount++;
        } else if (item === "s") {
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
  const fastPackSize = (st) => {
    const fmt = getFmtString(st, 1);
    let total = 0;
    let align = 1;
    let i = 0;
    const alignTotal = (itemSize) => {
      const a = Math.min(align, itemSize);
      if (a > 1) {
        const rem = total % a;
        if (rem !== 0) total += a - rem;
      }
    };
    while (i < fmt.length) {
      const ch = fmt[i];
      if (ch === " " || ch === "<" || ch === ">" || ch === "=") {
        i++;
      } else if (ch === "!") {
        i++;
        const s = i;
        while (i < fmt.length && fmt[i] >= "0" && fmt[i] <= "9") i++;
        align = s === i ? 8 : Math.max(1, parseInt(fmt.slice(s, i), 10));
      } else if (ch === "X") {
        const sub = parseFmtItem(fmt, i + 1);
        alignTotal(Math.max(1, sub.n));
        i = sub.nextIdx;
      } else {
        const { item, n, nextIdx } = parseFmtItem(fmt, i);
        i = nextIdx;
        if (item === "s" || item === "z") {
          lauxlib.luaL_error(st, to_luastring("variable-length format"));
          return 0;
        }
        if (item !== "x" && item !== "c") alignTotal(n);
        total += n;
      }
    }
    lua.lua_pushinteger(st, total);
    return 1;
  };
  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, fastPack);
  lua.lua_setfield(L, -2, to_luastring("pack"));
  lua.lua_pushjsfunction(L, fastUnpack);
  lua.lua_setfield(L, -2, to_luastring("unpack"));
  lua.lua_pushjsfunction(L, fastPackSize);
  lua.lua_setfield(L, -2, to_luastring("packsize"));
  lua.lua_setglobal(L, to_luastring("__FAST_PACK"));
}
function installFastBuffer(L) {
  const bufMap = /* @__PURE__ */ new WeakMap();
  const pushNewBuffer = (st, bytes) => {
    lua.lua_newuserdata(st, 0);
    const ud = lua.lua_touserdata(st, -1);
    bufMap.set(ud, {
      bytes,
      dv: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    });
    return 1;
  };
  const getHolder = (st, idx) => {
    const ud = lua.lua_touserdata(st, idx);
    if (!ud || typeof ud !== "object") return null;
    return bufMap.get(ud) || null;
  };
  const isLuauBuffer = (st) => {
    const ud = lua.lua_touserdata(st, 1);
    lua.lua_pushboolean(st, Boolean(ud && typeof ud === "object" && bufMap.has(ud)));
    return 1;
  };
  const methods = {
    create(st) {
      const size = Math.max(0, Math.min(32e6, Math.floor(lua.lua_tonumber(st, 1) || 0)));
      return pushNewBuffer(st, new Uint8Array(size));
    },
    fromstring(st) {
      const src = getLuaBytes(st, 1);
      const copy = new Uint8Array(src.length);
      copy.set(src, 0);
      return pushNewBuffer(st, copy);
    },
    tostring(st) {
      const h = getHolder(st, 1);
      if (!h) {
        lua.lua_pushliteral(st, "");
        return 1;
      }
      lua.lua_pushlstring(st, h.bytes, h.bytes.length);
      return 1;
    },
    len(st) {
      const h = getHolder(st, 1);
      lua.lua_pushinteger(st, h ? h.bytes.length : 0);
      return 1;
    },
    readi8(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off < h.bytes.length ? h.dv.getInt8(off) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu8(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off < h.bytes.length ? h.bytes[off] : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readi16(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 2 <= h.bytes.length ? h.dv.getInt16(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu16(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 2 <= h.bytes.length ? h.dv.getUint16(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readi32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getInt32(off, true) : 0;
      lua.lua_pushinteger(st, v);
      return 1;
    },
    readu32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getUint32(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    readf32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 4 <= h.bytes.length ? h.dv.getFloat32(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    readf64(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      const v = h && off >= 0 && off + 8 <= h.bytes.length ? h.dv.getFloat64(off, true) : 0;
      lua.lua_pushnumber(st, v);
      return 1;
    },
    writei8(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off < h.bytes.length) {
        h.bytes[off] = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 255;
      }
      return 0;
    },
    writeu8(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off < h.bytes.length) {
        h.bytes[off] = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 255;
      }
      return 0;
    },
    writei16(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 2 <= h.bytes.length) {
        h.dv.setInt16(off, Math.trunc(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    writeu16(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 2 <= h.bytes.length) {
        h.dv.setUint16(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) & 65535, true);
      }
      return 0;
    },
    writei32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setInt32(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) | 0, true);
      }
      return 0;
    },
    writeu32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setUint32(off, Math.trunc(lua.lua_tonumber(st, 3) || 0) >>> 0, true);
      }
      return 0;
    },
    writef32(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 4 <= h.bytes.length) {
        h.dv.setFloat32(off, Number(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    writef64(st) {
      const h = getHolder(st, 1);
      const off = Math.floor(lua.lua_tonumber(st, 2) || 0);
      if (h && off >= 0 && off + 8 <= h.bytes.length) {
        h.dv.setFloat64(off, Number(lua.lua_tonumber(st, 3) || 0), true);
      }
      return 0;
    },
    readstring(st) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const cnt = Math.max(0, Math.floor(lua.lua_tonumber(st, 3) || 0));
      if (!h || off >= h.bytes.length || cnt === 0) {
        lua.lua_pushliteral(st, "");
        return 1;
      }
      const slice = h.bytes.subarray(off, Math.min(h.bytes.length, off + cnt));
      lua.lua_pushlstring(st, slice, slice.length);
      return 1;
    },
    writestring(st) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const src = getLuaBytes(st, 3);
      const cnt = lua.lua_isnoneornil(st, 4) ? src.length : Math.max(0, Math.floor(lua.lua_tonumber(st, 4) || 0));
      if (h && off < h.bytes.length) {
        const writeLen = Math.min(cnt, src.length, h.bytes.length - off);
        h.bytes.set(src.subarray(0, writeLen), off);
      }
      return 0;
    },
    copy(st) {
      const dst = getHolder(st, 1);
      const dstOff = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const src = getHolder(st, 3);
      const srcOff = Math.max(0, Math.floor(lua.lua_tonumber(st, 4) || 0));
      if (!dst || !src) return 0;
      const avail = Math.max(0, src.bytes.length - srcOff);
      const cnt = lua.lua_isnoneornil(st, 5) ? avail : Math.max(0, Math.min(avail, Math.floor(lua.lua_tonumber(st, 5) || 0)));
      const copyLen = Math.min(cnt, Math.max(0, dst.bytes.length - dstOff));
      if (copyLen > 0) {
        dst.bytes.set(src.bytes.slice(srcOff, srcOff + copyLen), dstOff);
      }
      return 0;
    },
    fill(st) {
      const h = getHolder(st, 1);
      const off = Math.max(0, Math.floor(lua.lua_tonumber(st, 2) || 0));
      const val = Math.trunc(lua.lua_tonumber(st, 3) || 0) & 255;
      if (!h || off >= h.bytes.length) return 0;
      const avail = h.bytes.length - off;
      const cnt = lua.lua_isnoneornil(st, 4) ? avail : Math.max(0, Math.min(avail, Math.floor(lua.lua_tonumber(st, 4) || 0)));
      h.bytes.fill(val, off, off + cnt);
      return 0;
    }
  };
  lua.lua_newtable(L);
  for (const [k, fn] of Object.entries(methods)) {
    lua.lua_pushjsfunction(L, fn);
    lua.lua_setfield(L, -2, to_luastring(k));
  }
  lua.lua_setglobal(L, to_luastring("__FAST_BUFFER"));
  lua.lua_pushjsfunction(L, isLuauBuffer);
  lua.lua_setglobal(L, to_luastring("__IS_LUAU_BUFFER"));
}
function installRealFenv(L) {
  const pushTargetFn = (st, idx, defaultLevel) => {
    if (lua.lua_isnoneornil(st, idx)) {
      const ar = new lua.lua_Debug();
      if (!lua.lua_getstack(st, defaultLevel, ar)) return false;
      lua.lua_getinfo(st, to_luastring("f"), ar);
      return lua.lua_isfunction(st, -1);
    }
    if (lua.lua_type(st, idx) === lua.LUA_TFUNCTION) {
      lua.lua_pushvalue(st, idx);
      return true;
    }
    if (lua.lua_isnumber(st, idx)) {
      const lvl = Math.floor(lua.lua_tonumber(st, idx) || 0);
      if (lvl === 0) {
        lua.lua_getglobal(st, to_luastring("__USER_ENV"));
        return false;
      }
      const ar = new lua.lua_Debug();
      if (!lua.lua_getstack(st, lvl, ar)) return false;
      lua.lua_getinfo(st, to_luastring("f"), ar);
      return lua.lua_isfunction(st, -1);
    }
    return false;
  };
  const findEnvUpvalue = (st, fnIdx) => {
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
  lua.lua_pushjsfunction(L, (st) => {
    const t1 = lua.lua_type(st, 1);
    if (t1 !== lua.LUA_TNONE && t1 !== lua.LUA_TNIL && t1 !== lua.LUA_TFUNCTION && t1 !== lua.LUA_TNUMBER) {
      return lauxlib.luaL_argerror(
        st,
        1,
        `number expected, got ${Buffer.from(lua.lua_typename(st, t1)).toString("utf8")}`
      );
    }
    if (t1 === lua.LUA_TNUMBER) {
      const lvl = Math.floor(lua.lua_tonumber(st, 1));
      if (lvl < 0) {
        return lauxlib.luaL_argerror(st, 1, "level must be non-negative");
      }
      if (lvl === 0) {
        lua.lua_getglobal(st, to_luastring("__USER_ENV"));
        return 1;
      }
    }
    const gotFn = pushTargetFn(st, 1, 1);
    if (!gotFn) {
      lua.lua_getglobal(st, to_luastring("__USER_ENV"));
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
    lua.lua_getglobal(st, to_luastring("__USER_ENV"));
    return 1;
  });
  lua.lua_setglobal(L, to_luastring("__REAL_GETFENV"));
  lua.lua_pushjsfunction(L, (st) => {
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
      if (lauxlib.luaL_loadstring(st, to_luastring("return _ENV")) === lua.LUA_OK) {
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
  lua.lua_setglobal(L, to_luastring("__REAL_SETFENV"));
}
function isSandboxAbortError(st, errIdx) {
  if (st.l_G?.__sandboxAborted) return true;
  if (lua.lua_type(st, errIdx) === lua.LUA_TSTRING) {
    const raw = lua.lua_tostring(st, errIdx);
    if (raw) {
      const msg = Buffer.from(raw).toString("utf8");
      if (msg.includes("SANDBOX_LIMIT_EXCEEDED")) return true;
    }
  }
  return false;
}
function installSandboxControls(L) {
  lua.lua_pushjsfunction(L, (st) => {
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
    }
    lauxlib.luaL_checkany(st, 1);
    const nargs = lua.lua_gettop(st) - 1;
    lua.lua_pushboolean(st, true);
    lua.lua_insert(st, 1);
    const status = lua.lua_pcall(st, nargs, lua.LUA_MULTRET, 0);
    if (status !== lua.LUA_OK && status !== lua.LUA_YIELD) {
      if (isSandboxAbortError(st, -1)) {
        st.l_G.__sandboxAborted = true;
        return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
      }
      lua.lua_pushboolean(st, false);
      lua.lua_pushvalue(st, -2);
      return 2;
    }
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
    }
    return lua.lua_gettop(st);
  });
  lua.lua_setglobal(L, to_luastring("__FAST_PCALL"));
  lua.lua_pushjsfunction(L, (st) => {
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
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
        return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
      }
      lua.lua_pushboolean(st, false);
      lua.lua_pushvalue(st, -2);
      return 2;
    }
    if (st.l_G?.__sandboxAborted) {
      return lauxlib.luaL_error(st, to_luastring("SANDBOX_LIMIT_EXCEEDED"));
    }
    return lua.lua_gettop(st) - 2;
  });
  lua.lua_setglobal(L, to_luastring("__FAST_XPCALL"));
  lua.lua_pushjsfunction(L, (st) => {
    const co = lua.lua_tothread(st, 1);
    const hookFn = st.l_G?.__sandboxHookFn;
    if (co && hookFn) {
      lua.lua_sethook(co, hookFn, lua.LUA_MASKCOUNT, 2e3);
    }
    return 0;
  });
  lua.lua_setglobal(L, to_luastring("__HOOK_THREAD"));
  lua.lua_pushjsfunction(L, (st) => {
    lua.lua_pushboolean(st, Boolean(st.l_G?.__sandboxAborted));
    return 1;
  });
  lua.lua_setglobal(L, to_luastring("__IS_SANDBOX_ABORTED"));
  lua.lua_pushjsfunction(L, (st) => {
    if (st.l_G) st.l_G.__sandboxAborted = true;
    return 0;
  });
  lua.lua_setglobal(L, to_luastring("__MARK_SANDBOX_ABORT"));
}
function coerceLuaInt(st, idx, defVal = 0) {
  if (lua.lua_isnoneornil(st, idx)) return defVal;
  const n = lua.lua_tonumber(st, idx);
  if (typeof n !== "number" || Number.isNaN(n)) {
    return lauxlib.luaL_checkinteger(st, idx);
  }
  if (!Number.isFinite(n)) return n > 0 ? 2147483647 : -2147483648;
  const t = Math.trunc(n);
  if (t >= 2147483647) return 2147483647;
  if (t <= -2147483648) return -2147483648;
  return t;
}
function installFastLuauLibs(L) {
  const posrelat = (pos, len) => {
    if (pos >= 0) return pos;
    if (0 - pos > len) return 0;
    return len + pos + 1;
  };
  lua.lua_newtable(L);
  lua.lua_pushjsfunction(L, (st) => {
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
      lua.lua_pushliteral(st, "");
    }
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring("sub"));
  lua.lua_pushjsfunction(L, (st) => {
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
  lua.lua_setfield(L, -2, to_luastring("byte"));
  lua.lua_pushjsfunction(L, (st) => {
    const n = lua.lua_gettop(st);
    const out = new Uint8Array(n);
    for (let i = 1; i <= n; i++) {
      const c = coerceLuaInt(st, i);
      lauxlib.luaL_argcheck(st, c >= 0 && c <= 255, i, "value out of range");
      out[i - 1] = c;
    }
    lua.lua_pushlstring(st, out, n);
    return 1;
  });
  lua.lua_setfield(L, -2, to_luastring("char"));
  lua.lua_pushjsfunction(L, (st) => {
    if (lua.lua_type(st, 1) === lua.LUA_TSTRING && lua.lua_tostring(st, 1)[0] === 35) {
      lua.lua_pushinteger(st, lua.lua_gettop(st) - 1);
      return 1;
    }
    const n = lua.lua_gettop(st);
    let i = coerceLuaInt(st, 1);
    if (i < 0) i = n + i;
    else if (i > n) i = n;
    lauxlib.luaL_argcheck(st, 1 <= i, 1, "index out of range");
    return n - i;
  });
  lua.lua_setfield(L, -2, to_luastring("select"));
  lua.lua_pushjsfunction(L, (st) => {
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
    lauxlib.luaL_argcheck(st, 2 <= base && base <= 36, 2, "base out of range");
    const raw = lua.lua_tostring(st, 1);
    const jsStr = Buffer.from(raw).toString("latin1").trim();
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
  lua.lua_setfield(L, -2, to_luastring("tonumber"));
  lua.lua_pushjsfunction(L, (st) => {
    const i = lua.lua_isnoneornil(st, 2) ? 1 : coerceLuaInt(st, 2, 1);
    let e = lua.lua_isnoneornil(st, 3) ? lauxlib.luaL_len(st, 1) : coerceLuaInt(st, 3);
    if (i > e) return 0;
    let n = e - i + 1;
    if (n > 8e3) {
      n = 8e3;
      e = i + 7999;
    }
    if (!lua.lua_checkstack(st, n)) {
      return lauxlib.luaL_error(st, to_luastring("too many results to unpack"));
    }
    for (let k = i; k <= e; k++) {
      lua.lua_geti(st, 1, k);
    }
    return n;
  });
  lua.lua_setfield(L, -2, to_luastring("unpack"));
  lua.lua_getglobal(L, to_luastring("string"));
  lua.lua_getfield(L, -1, to_luastring("gsub"));
  const origGsubRef = lauxlib.luaL_ref(L, lua.LUA_REGISTRYINDEX);
  lua.lua_pop(L, 1);
  const callOrigGsub = (st) => {
    const nargs = lua.lua_gettop(st);
    lua.lua_rawgeti(st, lua.LUA_REGISTRYINDEX, origGsubRef);
    lua.lua_insert(st, 1);
    lua.lua_call(st, nargs, lua.LUA_MULTRET);
    return lua.lua_gettop(st);
  };
  const probeTblBytes = (st, tblIdx, key) => {
    const savedTop = lua.lua_gettop(st);
    lua.lua_pushjsfunction(st, (s2) => {
      lua.lua_getfield(s2, 1, to_luastring(key));
      return 1;
    });
    lua.lua_pushvalue(st, tblIdx);
    const status = lua.lua_pcall(st, 1, 1, 0);
    let out = null;
    if (status === lua.LUA_OK && lua.lua_type(st, -1) === lua.LUA_TSTRING) {
      const b = lua.lua_tostring(st, -1);
      if (b) out = Uint8Array.from(b);
    }
    lua.lua_settop(st, savedTop);
    return out;
  };
  const probeFnBytes = (st, fnIdx, arg) => {
    const savedTop = lua.lua_gettop(st);
    lua.lua_pushvalue(st, fnIdx);
    lua.lua_pushstring(st, to_luastring(arg));
    const status = lua.lua_pcall(st, 1, 1, 0);
    let out = null;
    if (status === lua.LUA_OK && lua.lua_type(st, -1) === lua.LUA_TSTRING) {
      const b = lua.lua_tostring(st, -1);
      if (b) out = Uint8Array.from(b);
    }
    lua.lua_settop(st, savedTop);
    return out;
  };
  const eq4 = (a, b0, b1, b2, b3) => Boolean(a && a.length === 4 && a[0] === b0 && a[1] === b1 && a[2] === b2 && a[3] === b3);
  const hexVal = (c) => {
    if (c >= 48 && c <= 57) return c - 48;
    if (c >= 65 && c <= 70) return c - 55;
    if (c >= 97 && c <= 102) return c - 87;
    return -1;
  };
  lua.lua_pushjsfunction(L, (st) => {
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
    const src = lua.lua_tostring(st, 1);
    const pat = lua.lua_tostring(st, 2);
    if (!src || !pat || src.length < 4096) {
      return callOrigGsub(st);
    }
    const replType = lua.lua_type(st, 3);
    if (pat.length === 1 && pat[0] === 122 && replType === lua.LUA_TSTRING) {
      const repl = lua.lua_tostring(st, 3);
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
    if (pat.length === 5 && pat[0] === 46 && pat[1] === 46 && pat[2] === 46 && pat[3] === 46 && pat[4] === 46 && replType === lua.LUA_TTABLE && lua.lua_getmetatable(st, 3)) {
      lua.lua_pop(st, 1);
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
        const p0 = probeTblBytes(st, 3, "!!!!!");
        if (eq4(p0, 0, 0, 0, 0)) {
          const p1 = probeTblBytes(st, 3, '!!!!"');
          let isBE = eq4(p1, 0, 0, 0, 1);
          let isLE = eq4(p1, 1, 0, 0, 0);
          if (isBE || isLE) {
            const p2 = probeTblBytes(st, 3, "00000");
            const verified = isBE ? eq4(p2, 47, 57, 235, 35) : eq4(p2, 35, 235, 57, 47);
            if (verified) {
              const out = new Uint8Array(nChunks * 4 + tailLen);
              let oi = 0;
              let overflow = false;
              for (let i = 0; i < nChunks * 5; i += 5) {
                const v = src[i + 4] - 33 + (src[i + 3] - 33) * 85 + (src[i + 2] - 33) * 7225 + (src[i + 1] - 33) * 614125 + (src[i] - 33) * 52200625;
                if (v > 4294967295) {
                  overflow = true;
                  break;
                }
                const u = v >>> 0;
                if (isBE) {
                  out[oi++] = u >>> 24 & 255;
                  out[oi++] = u >>> 16 & 255;
                  out[oi++] = u >>> 8 & 255;
                  out[oi++] = u & 255;
                } else {
                  out[oi++] = u & 255;
                  out[oi++] = u >>> 8 & 255;
                  out[oi++] = u >>> 16 & 255;
                  out[oi++] = u >>> 24 & 255;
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
    if (pat.length === 2 && pat[0] === 46 && pat[1] === 46 && replType === lua.LUA_TFUNCTION && src.length % 2 === 0) {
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
        } else if (a >= 48 && a <= 57 && b >= 71 && b <= 90 && pendingRep === 0) {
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
      if (validRle && pendingRep === 0 && markerChar !== 0 && outLen <= 16e6) {
        const mCh = String.fromCharCode(markerChar);
        const r0 = probeFnBytes(st, 3, "3" + mCh);
        const r1 = r0 && r0.length === 0 ? probeFnBytes(st, 3, "41") : null;
        const r2 = r1 && r1.length === 3 && r1[0] === 65 && r1[1] === 65 && r1[2] === 65 ? probeFnBytes(st, 3, "42") : null;
        if (r2 && r2.length === 1 && r2[0] === 66) {
          const out = new Uint8Array(outLen);
          let oi = 0;
          let rep = 0;
          for (let i = 0; i < src.length; i += 2) {
            const a = src[i];
            const b = src[i + 1];
            if (b === markerChar) {
              rep = a - 48;
            } else {
              const byte = hexVal(a) << 4 | hexVal(b);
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
  lua.lua_setfield(L, -2, to_luastring("gsub"));
  lua.lua_setglobal(L, to_luastring("__FAST_LUAU_LIBS"));
}

// ../engine/deobfuscator.ts
import * as luaparse2 from "luaparse";

// ../engine/prometheusLifter.ts
import * as luaparse from "luaparse";
function evalNumAst(node, stats) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "NumericLiteral") {
    return typeof node.value === "number" ? node.value : null;
  }
  if (node.type === "UnaryExpression" && node.operator === "-") {
    const v = evalNumAst(node.argument, stats);
    if (v !== null) {
      if (stats) stats.foldedExpressions++;
      return -v;
    }
  }
  if (node.type === "BinaryExpression") {
    const l = evalNumAst(node.left, stats);
    const r = evalNumAst(node.right, stats);
    if (l !== null && r !== null) {
      let res = null;
      switch (node.operator) {
        case "+":
          res = l + r;
          break;
        case "-":
          res = l - r;
          break;
        case "*":
          res = l * r;
          break;
        case "/":
          if (r !== 0) res = l / r;
          break;
        case "%":
          if (r !== 0) res = l % r;
          break;
        case "^":
          res = Math.pow(l, r);
          break;
      }
      if (res !== null && Number.isFinite(res)) {
        if (stats) stats.foldedExpressions++;
        return res;
      }
    }
  }
  return null;
}
function unescapeLuaString(raw) {
  return raw.replace(/\\(\d{1,3})/g, (_, dec) => {
    const c = parseInt(dec, 10);
    return c >= 0 && c <= 255 ? String.fromCharCode(c) : _;
  }).replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
function formatLuaLiteral(str) {
  const escaped = str.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
  return `"${escaped}"`;
}
function isDispatchIf(stmt, stateVar) {
  return stmt?.type === "IfStatement" && Array.isArray(stmt.clauses) && stmt.clauses.length === 2 && stmt.clauses[0].type === "IfClause" && stmt.clauses[1].type === "ElseClause" && stmt.clauses[0].condition?.type === "BinaryExpression" && stmt.clauses[0].condition.operator === "<" && stmt.clauses[0].condition.left?.type === "Identifier" && stmt.clauses[0].condition.left.name === stateVar;
}
function collectCfgBlocks(stmt, stateVar, min, max, src, out) {
  if (!stmt) return;
  if (isDispatchIf(stmt, stateVar)) {
    const mid = evalNumAst(stmt.clauses[0].condition.right);
    if (mid === null) return;
    const thenBody = stmt.clauses[0].body || [];
    if (thenBody.length === 1 && isDispatchIf(thenBody[0], stateVar)) {
      collectCfgBlocks(thenBody[0], stateVar, min, mid - 1, src, out);
    } else if (thenBody.length > 0) {
      const start = thenBody[0].range[0];
      const end = thenBody[thenBody.length - 1].range[1];
      out.push({
        id: out.length,
        min,
        max: mid - 1,
        rawBody: src.slice(start, end),
        stmts: thenBody
      });
    }
    const elseBody = stmt.clauses[1].body || [];
    if (elseBody.length === 1 && isDispatchIf(elseBody[0], stateVar)) {
      collectCfgBlocks(elseBody[0], stateVar, mid, max, src, out);
    } else if (elseBody.length > 0) {
      const start = elseBody[0].range[0];
      const end = elseBody[elseBody.length - 1].range[1];
      out.push({
        id: out.length,
        min: mid,
        max,
        rawBody: src.slice(start, end),
        stmts: elseBody
      });
    }
  }
}
function replaceAstConstantsInSlice(codeSlice, baseOffset, rootNode, lookupFnName, lookupMap, stats) {
  const replacements = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (lookupFnName && node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === lookupFnName && node.arguments?.length === 1 && node.range) {
      const idx = evalNumAst(node.arguments[0], stats);
      if (idx !== null && lookupMap.has(idx)) {
        stats.inlinedLookups++;
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: formatLuaLiteral(lookupMap.get(idx))
        });
        return;
      }
    }
    if ((node.type === "BinaryExpression" || node.type === "UnaryExpression") && node.range) {
      const val = evalNumAst(node, stats);
      if (val !== null) {
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: String(val)
        });
        return;
      }
    }
    if (node.type === "StringLiteral" && node.range && typeof node.raw === "string") {
      if (/\\(\d{1,3}|x[0-9a-fA-F]{2})/.test(node.raw)) {
        const inner = node.raw.slice(1, -1);
        const unescaped = unescapeLuaString(inner);
        if (/^[\x20-\x7e\t\r\n]+$/.test(unescaped)) {
          replacements.push({
            start: node.range[0],
            end: node.range[1],
            text: formatLuaLiteral(unescaped)
          });
          return;
        }
      }
    }
    for (const k of Object.keys(node)) {
      if (k === "range" || k === "loc") continue;
      const child = node[k];
      if (Array.isArray(child)) {
        for (const item of child) visit(item);
      } else if (child && typeof child === "object" && child.type) {
        visit(child);
      }
    }
  }
  if (Array.isArray(rootNode)) {
    for (const s of rootNode) visit(s);
  } else {
    visit(rootNode);
  }
  replacements.sort((a, b) => b.start - a.start);
  let out = codeSlice;
  let lastStart = Infinity;
  for (const r of replacements) {
    const rs = r.start - baseOffset;
    const re = r.end - baseOffset;
    if (rs < 0 || re > out.length || re > lastStart) continue;
    const prevCh = rs > 0 ? out[rs - 1] : "";
    const nextCh = re < out.length ? out[re] : "";
    const needPre = /[A-Za-z0-9_]/.test(prevCh) && /^[A-Za-z0-9_]/.test(r.text) ? " " : "";
    const needPost = /[A-Za-z0-9_]$/.test(r.text) && /[A-Za-z0-9_]/.test(nextCh) ? " " : "";
    out = out.slice(0, rs) + needPre + r.text + needPost + out.slice(re);
    lastStart = rs;
  }
  return out;
}
function parseAndAnalyzeBlock(blockCode, stateVar, closureNames, allocFnName, gcFnName, stackName, envName) {
  let kind = "dynamic";
  let nextState;
  let condExpr;
  let thenState;
  let elseState;
  const keptStmts = [];
  let stmtsAst = [];
  try {
    const parsed = luaparse.parse(blockCode, { luaVersion: "5.1", ranges: true });
    if (Array.isArray(parsed.body)) {
      stmtsAst = parsed.body;
    }
  } catch {
  }
  if (stmtsAst.length === 0) {
    return {
      bodyLines: blockCode.split(/\n+/).map((l) => l.trim()).filter(Boolean),
      kind: "dynamic"
    };
  }
  for (let i = 0; i < stmtsAst.length; i++) {
    const node = stmtsAst[i];
    const stmtText = blockCode.slice(node.range[0], node.range[1]).trim();
    if (node.type === "AssignmentStatement" && node.variables?.length === 1 && node.variables[0].type === "Identifier" && node.variables[0].name === stateVar && node.init?.length === 1) {
      const rhs = node.init[0];
      if (rhs.type === "LogicalExpression" && rhs.operator === "or" && rhs.left?.type === "LogicalExpression" && rhs.left.operator === "and") {
        const tVal = evalNumAst(rhs.left.right);
        const eVal = evalNumAst(rhs.right);
        if (tVal !== null && eVal !== null) {
          kind = "branch";
          condExpr = blockCode.slice(rhs.left.left.range[0], rhs.left.left.range[1]).trim();
          thenState = tVal;
          elseState = eVal;
          continue;
        }
      }
      const numVal = evalNumAst(rhs);
      if (numVal !== null) {
        kind = "jump";
        nextState = numVal;
        continue;
      }
      if (rhs.type === "NilLiteral" || envName && rhs.type === "IndexExpression" && rhs.base?.name === envName) {
        kind = "return";
        continue;
      }
      if (rhs.type === "BooleanLiteral") {
      } else {
        const hasLaterStateAssign = stmtsAst.slice(i + 1).some(
          (later) => later.type === "AssignmentStatement" && later.variables?.length === 1 && later.variables[0].name === stateVar
        );
        if (!hasLaterStateAssign) {
          kind = "return";
          continue;
        }
      }
    }
    if (gcFnName && new RegExp(`^${gcFnName}\\([^()]+\\)$`).test(stmtText)) {
      continue;
    }
    if (allocFnName && new RegExp(`^[A-Za-z_]\\w*\\s*=\\s*${allocFnName}\\(\\)$`).test(stmtText)) {
      continue;
    }
    if (stackName && new RegExp(`^${stackName}\\[[^\\]]+\\]\\s*=\\s*nil$`).test(stmtText)) {
      continue;
    }
    let cleaned = stmtText;
    if (envName) {
      cleaned = cleaned.replace(
        new RegExp(`\\b${envName}\\[("([^"]+)")\\]`, "g"),
        (_, _q, ident) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(ident) ? ident : `_ENV[${_q}]`
      );
    }
    for (const cname of closureNames) {
      cleaned = cleaned.replace(
        new RegExp(`\\b${cname}\\((-?\\d+),\\s*\\{([^}]*)\\}\\)`, "g"),
        (_, stNum) => `__fn_${stNum.replace("-", "n")}`
      );
    }
    keptStmts.push(cleaned);
  }
  return {
    bodyLines: keptStmts,
    kind,
    nextState,
    condExpr,
    thenState,
    elseState
  };
}
function simplifyRegisterExpressions(lines, stackName) {
  const out = [];
  const env = /* @__PURE__ */ new Map();
  const substExpr = (expr) => {
    let cur = expr.trim();
    cur = cur.replace(/\b([A-Za-z_]\w*)\["([A-Za-z_]\w*)"\]/g, "$1.$2");
    if (/^[A-Za-z_]\w*$/.test(cur) && env.has(cur)) {
      return env.get(cur);
    }
    return cur;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (stackName && new RegExp(`^${stackName}\\[[A-Za-z_]\\w*\\]\\s*=\\s*`).test(line)) {
      const mStack = new RegExp(`^${stackName}\\[([A-Za-z_]\\w*)\\]\\s*=\\s*(.+)$`).exec(line);
      if (mStack) {
        env.set(`${stackName}[${mStack[1]}]`, substExpr(mStack[2]));
      }
      continue;
    }
    const mAssign = /^([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(line);
    if (mAssign) {
      const lhs = mAssign[1];
      let rhs = mAssign[2].trim();
      rhs = rhs.replace(/\b([A-Za-z_]\w*)\["([A-Za-z_]\w*)"\]/g, (_, obj, prop) => {
        const resolvedObj = env.get(obj) || obj;
        return `${resolvedObj}.${prop}`;
      });
      rhs = rhs.replace(/\b([A-Za-z_]\w*)\[([A-Za-z_]\w*)\]/g, (_, obj, key) => {
        const resolvedObj = env.get(obj) || obj;
        const resolvedKey = env.get(key) || key;
        const strMatch = /^"([A-Za-z_]\w*)"$/.exec(resolvedKey);
        if (strMatch) return `${resolvedObj}.${strMatch[1]}`;
        return `${resolvedObj}[${resolvedKey}]`;
      });
      const mCall = /^([A-Za-z_]\w*)\((.*)\)$/.exec(rhs);
      if (mCall && env.has(mCall[1])) {
        const targetFn = env.get(mCall[1]);
        const args = mCall[2].split(",").map((a) => a.trim()).filter(Boolean).map((a) => env.get(a) || a);
        const dotIdx = targetFn.lastIndexOf(".");
        if (dotIdx > 0 && args.length > 0 && args[0] === targetFn.slice(0, dotIdx)) {
          rhs = `${targetFn.slice(0, dotIdx)}:${targetFn.slice(dotIdx + 1)}(${args.slice(1).join(", ")})`;
        } else {
          rhs = `${targetFn}(${args.join(", ")})`;
        }
        out.push(`local ${lhs} = ${rhs}`);
        env.set(lhs, lhs);
        continue;
      }
      if (/^"[^"]*"$/.test(rhs) || /^-?\d+(\.\d+)?$/.test(rhs) || /^(true|false|nil)$/.test(rhs) || /^[A-Za-z_]\w*(\.[A-Za-z_]\w*)*$/.test(rhs)) {
        env.set(lhs, rhs);
        continue;
      }
      out.push(`${lhs} = ${rhs}`);
      env.delete(lhs);
      continue;
    }
    const mBareCall = /^([A-Za-z_]\w*)\((.*)\)$/.exec(line);
    if (mBareCall) {
      const targetFn = env.get(mBareCall[1]) || mBareCall[1];
      const args = mBareCall[2].split(",").map((a) => a.trim()).filter(Boolean).map((a) => env.get(a) || a);
      const dotIdx = targetFn.lastIndexOf(".");
      if (dotIdx > 0 && args.length > 0 && args[0] === targetFn.slice(0, dotIdx)) {
        out.push(`${targetFn.slice(0, dotIdx)}:${targetFn.slice(dotIdx + 1)}(${args.slice(1).join(", ")})`);
      } else {
        out.push(`${targetFn}(${args.join(", ")})`);
      }
      continue;
    }
    out.push(line);
  }
  return out;
}
function liftPrometheusCfg(input) {
  const { code, ast, lookupFnName, lookupMap, mainVmFnRange } = input;
  if (!mainVmFnRange || !ast?.body?.[0]?.arguments?.[0]?.base?.body) return null;
  const stats = { foldedExpressions: 0, inlinedLookups: 0 };
  const outerBody = ast.body[0].arguments[0].base.body;
  const innerRet = outerBody[outerBody.length - 1];
  const innerFn = innerRet?.arguments?.[0]?.base;
  if (!innerFn || !Array.isArray(innerFn.body)) return null;
  const assignStmt = innerFn.body.find((s) => s.type === "AssignmentStatement");
  if (!assignStmt || !Array.isArray(assignStmt.init)) return null;
  let vmFn = null;
  const closureNames = /* @__PURE__ */ new Set();
  let stackName = null;
  let allocFnName = null;
  let gcFnName = null;
  for (let i = 0; i < assignStmt.init.length; i++) {
    const init = assignStmt.init[i];
    const vname = assignStmt.variables?.[i]?.name;
    if (!vname) continue;
    if (init?.type === "FunctionDeclaration" && init.range?.[0] === mainVmFnRange[0] && init.range?.[1] === mainVmFnRange[1]) {
      vmFn = init;
    } else if (init?.type === "FunctionDeclaration") {
      const fnSrc = code.slice(init.range[0], init.range[1]);
      if (fnSrc.includes("return function")) {
        closureNames.add(vname);
      } else if (fnSrc.includes("+1") && fnSrc.includes("return ") && fnSrc.length < 140) {
        allocFnName = vname;
      } else if (fnSrc.includes("=nil,nil") && fnSrc.length < 180) {
        gcFnName = vname;
      }
    } else if (init?.type === "TableConstructorExpression" && !stackName) {
      stackName = vname;
    }
  }
  if (!vmFn || !Array.isArray(vmFn.body)) return null;
  const stateVar = vmFn.parameters?.[0]?.name;
  const whileStmt = vmFn.body.find((s) => s.type === "WhileStatement");
  if (!stateVar || !whileStmt?.body?.[0]) return null;
  let entryState = null;
  const innerTailRet = innerFn.body[innerFn.body.length - 1];
  if (innerTailRet?.type === "ReturnStatement" && innerTailRet.arguments?.[0]) {
    const retArg = innerTailRet.arguments[0];
    const wrapperCall = retArg.type === "CallExpression" && retArg.base?.type === "CallExpression" ? retArg.base : retArg;
    if (wrapperCall?.type === "CallExpression" && wrapperCall.arguments?.[0]) {
      entryState = evalNumAst(wrapperCall.arguments[0], stats);
    }
  }
  const rawBlocks = [];
  collectCfgBlocks(whileStmt.body[0], stateVar, -Infinity, Infinity, code, rawBlocks);
  if (rawBlocks.length === 0) return null;
  const findBlock = (state) => rawBlocks.find((b) => state >= b.min && state <= b.max);
  const blockCache = /* @__PURE__ */ new Map();
  const getParsedBlock = (block) => {
    const cached = blockCache.get(block.id);
    if (cached) return cached;
    const baseOffset = block.stmts[0].range[0];
    const decoded = replaceAstConstantsInSlice(
      block.rawBody,
      baseOffset,
      block.stmts,
      lookupFnName,
      lookupMap,
      stats
    );
    const parsed = parseAndAnalyzeBlock(
      decoded,
      stateVar,
      closureNames,
      allocFnName,
      gcFnName,
      stackName,
      input.envParamName
    );
    blockCache.set(block.id, parsed);
    return parsed;
  };
  const liftedFunctions = /* @__PURE__ */ new Map();
  const spawnedSubStates = [];
  const visitedGlobally = /* @__PURE__ */ new Set();
  const liftCfgFromState = (startState, maxDepth = 400) => {
    const lines = [];
    const localVisited = /* @__PURE__ */ new Set();
    const walk = (state, indent, budget) => {
      let cur = state;
      while (cur !== void 0 && budget.steps < maxDepth) {
        const blk = findBlock(cur);
        if (!blk) break;
        if (localVisited.has(blk.id)) {
          break;
        }
        localVisited.add(blk.id);
        visitedGlobally.add(blk.id);
        budget.steps++;
        const tr = getParsedBlock(blk);
        for (const l of tr.bodyLines) {
          const matches = l.matchAll(/__fn_(n?\d+)/g);
          for (const m of matches) {
            const stNum = Number(m[1].replace("n", "-"));
            if (Number.isFinite(stNum) && !spawnedSubStates.includes(stNum)) {
              spawnedSubStates.push(stNum);
            }
          }
        }
        const joined = tr.bodyLines.join(" ");
        if (/Tamper Detected!/i.test(joined)) {
          break;
        }
        const simplified = simplifyRegisterExpressions(tr.bodyLines, stackName);
        for (const s of simplified) {
          lines.push(`${indent}${s}`);
        }
        if (tr.kind === "jump" && tr.nextState !== void 0) {
          cur = tr.nextState;
          continue;
        }
        if (tr.kind === "branch" && tr.thenState !== void 0 && tr.elseState !== void 0) {
          lines.push(`${indent}if ${tr.condExpr || "cond"} then`);
          walk(tr.thenState, `${indent}  `, budget);
          lines.push(`${indent}else`);
          walk(tr.elseState, `${indent}  `, budget);
          lines.push(`${indent}end`);
          break;
        }
        break;
      }
    };
    walk(startState, "", { steps: 0 });
    return lines;
  };
  const mainLines = entryState !== null ? liftCfgFromState(entryState, 500) : liftCfgFromState(rawBlocks[0].min === -Infinity ? 0 : rawBlocks[0].min, 500);
  for (let idx = 0; idx < spawnedSubStates.length && idx < 40; idx++) {
    const st = spawnedSubStates[idx];
    const fnName = `__fn_${String(st).replace("-", "n")}`;
    if (liftedFunctions.has(fnName)) continue;
    const subLines = liftCfgFromState(st, 150);
    if (subLines.length > 0) {
      liftedFunctions.set(fnName, subLines);
    }
  }
  const outputParts = [];
  for (const [fnName, fnBody] of liftedFunctions.entries()) {
    outputParts.push(`local function ${fnName}(...)`);
    for (const l of fnBody) {
      outputParts.push(`  ${l}`);
    }
    outputParts.push("end");
    outputParts.push("");
  }
  outputParts.push(...mainLines);
  const liftedText = outputParts.join("\n").trim();
  if (!liftedText) return null;
  return {
    liftedCode: liftedText,
    foldedExpressions: stats.foldedExpressions,
    inlinedLookups: stats.inlinedLookups,
    unflattenedBlocks: visitedGlobally.size || rawBlocks.length
  };
}

// ../engine/deobfuscator.ts
var { lua: lua2, lauxlib: lauxlib2, lualib, to_luastring: to_luastring2, to_jsstring } = fengari;
var MAX_INPUT_BYTES = 6e6;
var MAX_AST_BYTES = 15e5;
var KNOWN_LUA_APIS = /* @__PURE__ */ new Set([
  "print",
  "warn",
  "error",
  "assert",
  "pcall",
  "xpcall",
  "loadstring",
  "load",
  "require",
  "getfenv",
  "setfenv",
  "setmetatable",
  "getmetatable",
  "newproxy",
  "unpack",
  "select",
  "pairs",
  "ipairs",
  "next",
  "type",
  "typeof",
  "tostring",
  "tonumber",
  "rawget",
  "rawset",
  "rawequal",
  "rawlen",
  "string",
  "table",
  "math",
  "bit32",
  "bit",
  "utf8",
  "os",
  "debug",
  "coroutine",
  "buffer",
  "game",
  "workspace",
  "Workspace",
  "script",
  "plugin",
  "shared",
  "_G",
  "_ENV",
  "Instance",
  "Vector3",
  "Vector2",
  "CFrame",
  "Color3",
  "BrickColor",
  "UDim",
  "UDim2",
  "Enum",
  "Rect",
  "TweenInfo",
  "Ray",
  "Region3",
  "NumberSequence",
  "ColorSequence",
  "NumberRange",
  "task",
  "wait",
  "delay",
  "spawn",
  "tick",
  "time",
  "elapsedTime",
  "GetService",
  "FindFirstChild",
  "WaitForChild",
  "GetChildren",
  "GetDescendants",
  "GetPlayers",
  "HttpGet",
  "HttpPost",
  "HttpService",
  "JSONEncode",
  "JSONDecode",
  "Players",
  "LocalPlayer",
  "Character",
  "Humanoid",
  "RunService",
  "UserInputService",
  "TweenService",
  "ReplicatedStorage",
  "CoreGui",
  "StarterGui",
  "Lighting",
  "MarketplaceService",
  "TeleportService",
  "Shutdown",
  "Kick",
  "FireServer",
  "InvokeServer",
  "OnClientEvent",
  "Connect",
  "Clone",
  "Destroy",
  "Drawing",
  "syn",
  "http",
  "request",
  "http_request",
  "setclipboard",
  "toclipboard",
  "getgenv",
  "getrenv",
  "cloneref",
  "gethui",
  "checkcaller",
  "hookfunction",
  "identifyexecutor",
  "concat",
  "insert",
  "remove",
  "sub",
  "byte",
  "char",
  "gmatch",
  "gsub",
  "match",
  "find",
  "len",
  "lower",
  "upper",
  "floor",
  "random",
  "abs",
  "ceil",
  "clamp",
  "round",
  "__index",
  "__newindex",
  "__len",
  "__gc",
  "__metatable",
  "__call",
  "__tostring",
  "__concat"
]);
function safeLuaBytesToString(bytes) {
  if (!bytes || bytes.length === 0) {
    return { text: "", isBinary: false };
  }
  try {
    const str = to_jsstring(bytes);
    let controlCount = 0;
    for (let i = 0; i < str.length; i++) {
      const code = str.charCodeAt(i);
      if (code < 32 && code !== 9 && code !== 10 && code !== 13 || code === 127) {
        controlCount++;
      }
    }
    if (controlCount > Math.max(1, str.length * 0.15)) {
      return {
        text: "",
        isBinary: true,
        hexPreview: Buffer.from(bytes).toString("hex").slice(0, 64)
      };
    }
    return { text: str, isBinary: false };
  } catch {
    return {
      text: "",
      isBinary: true,
      hexPreview: Buffer.from(bytes).toString("hex").slice(0, 64)
    };
  }
}
function attachHookWithBudget(L, maxInstructions, maxMs) {
  const start = Date.now();
  let count = 0;
  let ticks = 0;
  const g = L.l_G;
  if (g) g.__sandboxAborted = false;
  const hookFn = (st) => {
    count += 1e4;
    ticks++;
    if (g && g.__sandboxAborted || count > maxInstructions || ticks % 4 === 0 && Date.now() - start > maxMs) {
      if (g) g.__sandboxAborted = true;
      lauxlib2.luaL_error(st || L, to_luastring2("SANDBOX_LIMIT_EXCEEDED"));
    }
  };
  if (g) g.__sandboxHookFn = hookFn;
  lua2.lua_sethook(L, hookFn, lua2.LUA_MASKCOUNT, 1e4);
}
function unescapeLuaString2(raw) {
  return raw.replace(/\\(\d{1,3})/g, (_, dec) => {
    const code = parseInt(dec, 10);
    return code >= 0 && code <= 255 ? String.fromCharCode(code) : _;
  }).replace(
    /\\x([0-9a-fA-F]{2})/g,
    (_, hex) => String.fromCharCode(parseInt(hex, 16))
  );
}
function unescapeLuaBytes(raw) {
  const bytes = [];
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    if (ch !== "\\") {
      const cp = raw.codePointAt(i);
      const charLen = cp > 65535 ? 2 : 1;
      const utf8 = Buffer.from(raw.slice(i, i + charLen), "utf8");
      for (let b = 0; b < utf8.length; b++) bytes.push(utf8[b]);
      i += charLen;
      continue;
    }
    i++;
    if (i >= raw.length) break;
    const esc = raw[i];
    if (esc >= "0" && esc <= "9") {
      let numStr = esc;
      if (i + 1 < raw.length && raw[i + 1] >= "0" && raw[i + 1] <= "9") {
        numStr += raw[i + 1];
        if (i + 2 < raw.length && raw[i + 2] >= "0" && raw[i + 2] <= "9") {
          numStr += raw[i + 2];
        }
      }
      i += numStr.length;
      bytes.push(parseInt(numStr, 10) & 255);
      continue;
    }
    switch (esc) {
      case "a":
        bytes.push(7);
        i++;
        break;
      case "b":
        bytes.push(8);
        i++;
        break;
      case "f":
        bytes.push(12);
        i++;
        break;
      case "n":
        bytes.push(10);
        i++;
        break;
      case "r":
        bytes.push(13);
        i++;
        break;
      case "t":
        bytes.push(9);
        i++;
        break;
      case "v":
        bytes.push(11);
        i++;
        break;
      case "\\":
        bytes.push(92);
        i++;
        break;
      case '"':
        bytes.push(34);
        i++;
        break;
      case "'":
        bytes.push(39);
        i++;
        break;
      case "\n":
        bytes.push(10);
        i++;
        break;
      case "\r":
        bytes.push(10);
        i++;
        if (raw[i] === "\n") i++;
        break;
      case "z":
        i++;
        while (i < raw.length && /\s/.test(raw[i])) i++;
        break;
      case "x": {
        const hex = raw.slice(i + 1, i + 3);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          bytes.push(parseInt(hex, 16));
          i += 3;
        } else {
          bytes.push(esc.charCodeAt(0));
          i++;
        }
        break;
      }
      case "u": {
        const um = /^u\{([0-9a-fA-F]+)\}/.exec(raw.slice(i));
        if (um) {
          const utf8 = Buffer.from(String.fromCodePoint(parseInt(um[1], 16)), "utf8");
          for (let b = 0; b < utf8.length; b++) bytes.push(utf8[b]);
          i += um[0].length;
        } else {
          bytes.push(esc.charCodeAt(0));
          i++;
        }
        break;
      }
      default: {
        const utf8 = Buffer.from(esc, "utf8");
        for (let b = 0; b < utf8.length; b++) bytes.push(utf8[b]);
        i++;
        break;
      }
    }
  }
  return Uint8Array.from(bytes);
}
var LUA_KEYWORDS_FOR_LHS = /* @__PURE__ */ new Set([
  "and",
  "break",
  "do",
  "else",
  "elseif",
  "end",
  "false",
  "for",
  "function",
  "if",
  "in",
  "local",
  "nil",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "true",
  "until",
  "while"
]);
function tokenizeLuau(src) {
  const tokens = [];
  let i = 0;
  const len = src.length;
  const matchLongBracket = (idx) => {
    if (src[idx] !== "[") return null;
    let j = idx + 1;
    while (j < len && src[j] === "=") j++;
    return src[j] === "[" ? j - idx - 1 : null;
  };
  const findClosingBracket = (startAfterOpen, eqCount) => {
    const closeToken = "]" + "=".repeat(eqCount) + "]";
    const found = src.indexOf(closeToken, startAfterOpen);
    return found === -1 ? len : found + closeToken.length;
  };
  const multiOps = [
    "..=",
    "//=",
    "...",
    "..",
    "//",
    "==",
    "~=",
    "<=",
    ">=",
    "::",
    "+=",
    "-=",
    "*=",
    "/=",
    "%=",
    "^="
  ];
  while (i < len) {
    const ch = src[i];
    if (ch === " " || ch === "	" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v") {
      let j = i + 1;
      while (j < len && (src[j] === " " || src[j] === "	" || src[j] === "\n" || src[j] === "\r" || src[j] === "\f" || src[j] === "\v")) {
        j++;
      }
      const v = src.slice(i, j);
      tokens.push({ kind: "ws", v, out: v });
      i = j;
      continue;
    }
    if (ch === "-" && src[i + 1] === "-") {
      const eq = matchLongBracket(i + 2);
      const end = eq !== null ? findClosingBracket(i + 4 + eq, eq) : (() => {
        const nl = src.indexOf("\n", i);
        return nl === -1 ? len : nl;
      })();
      const v = src.slice(i, end);
      tokens.push({ kind: "comment", v, out: v });
      i = end;
      continue;
    }
    if (ch === "[") {
      const eq = matchLongBracket(i);
      if (eq !== null) {
        const end = findClosingBracket(i + 2 + eq, eq);
        const v = src.slice(i, end);
        tokens.push({ kind: "str", v, out: v });
        i = end;
        continue;
      }
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      const v = src.slice(i, j);
      tokens.push({ kind: "str", v, out: v });
      i = j;
      continue;
    }
    if (ch >= "0" && ch <= "9" || ch === "." && i + 1 < len && src[i + 1] >= "0" && src[i + 1] <= "9") {
      let j = i;
      if (ch === "0" && (src[i + 1] === "b" || src[i + 1] === "B") && i + 2 < len && /[01_]/.test(src[i + 2])) {
        j += 2;
        while (j < len && (src[j] === "0" || src[j] === "1" || src[j] === "_")) j++;
      } else if (ch === "0" && (src[i + 1] === "x" || src[i + 1] === "X")) {
        j += 2;
        while (j < len && /[0-9a-fA-F_]/.test(src[j])) j++;
        if (j < len && src[j] === ".") {
          j++;
          while (j < len && /[0-9a-fA-F_]/.test(src[j])) j++;
        }
        if (j < len && (src[j] === "p" || src[j] === "P")) {
          j++;
          if (j < len && (src[j] === "+" || src[j] === "-")) j++;
          while (j < len && /[0-9_]/.test(src[j])) j++;
        }
      } else {
        while (j < len && /[0-9_]/.test(src[j])) j++;
        if (j < len && src[j] === "." && src[j + 1] !== ".") {
          j++;
          while (j < len && /[0-9_]/.test(src[j])) j++;
        }
        if (j < len && (src[j] === "e" || src[j] === "E")) {
          j++;
          if (j < len && (src[j] === "+" || src[j] === "-")) j++;
          while (j < len && /[0-9_]/.test(src[j])) j++;
        }
      }
      const v = src.slice(i, j);
      tokens.push({ kind: "num", v, out: v });
      i = j;
      continue;
    }
    if (ch >= "A" && ch <= "Z" || ch >= "a" && ch <= "z" || ch === "_") {
      let j = i + 1;
      while (j < len) {
        const c = src[j];
        if (c >= "A" && c <= "Z" || c >= "a" && c <= "z" || c >= "0" && c <= "9" || c === "_") {
          j++;
        } else {
          break;
        }
      }
      const v = src.slice(i, j);
      tokens.push({ kind: "ident", v, out: v });
      i = j;
      continue;
    }
    let matchedMulti = null;
    for (const op of multiOps) {
      if (src.startsWith(op, i)) {
        matchedMulti = op;
        break;
      }
    }
    if (matchedMulti) {
      tokens.push({ kind: "op", v: matchedMulti, out: matchedMulti });
      i += matchedMulti.length;
      continue;
    }
    tokens.push({ kind: "op", v: ch, out: ch });
    i++;
  }
  return tokens;
}
function extractLhsBeforeOp(out) {
  let end = out.length;
  while (end > 0 && (out[end - 1] === " " || out[end - 1] === "	")) end--;
  if (end === 0) return null;
  let pos = end;
  while (pos > 0) {
    if (out[pos - 1] === "]") {
      let depth = 1;
      pos--;
      while (pos > 0 && depth > 0) {
        pos--;
        if (out[pos] === "]") depth++;
        else if (out[pos] === "[") depth--;
      }
      if (depth !== 0) return null;
      while (pos > 0 && (out[pos - 1] === " " || out[pos - 1] === "	")) pos--;
    } else if (/[A-Za-z0-9_]/.test(out[pos - 1])) {
      while (pos > 0 && /[A-Za-z0-9_]/.test(out[pos - 1])) pos--;
      if (pos >= end || !/[A-Za-z_]/.test(out[pos])) return null;
      const ident = out.slice(pos, end).trim();
      if (pos === 0 || out[pos - 1] !== ".") {
        if (LUA_KEYWORDS_FOR_LHS.has(ident)) return null;
        break;
      }
      pos--;
      while (pos > 0 && (out[pos - 1] === " " || out[pos - 1] === "	")) pos--;
    } else {
      break;
    }
  }
  const lhs = out.slice(pos, end).trim();
  if (!lhs) return null;
  return { lhs, trimLen: out.length - pos };
}
function desugarLuauCompoundOps(src) {
  let out = "";
  let changed = false;
  let i = 0;
  const len = src.length;
  const matchLongBracket = (idx) => {
    if (src[idx] !== "[") return null;
    let j = idx + 1;
    while (j < len && src[j] === "=") j++;
    return src[j] === "[" ? j - idx - 1 : null;
  };
  const findClosingBracket = (startAfterOpen, eqCount) => {
    const closeToken = "]" + "=".repeat(eqCount) + "]";
    const found = src.indexOf(closeToken, startAfterOpen);
    return found === -1 ? len : found + closeToken.length;
  };
  while (i < len) {
    const ch = src[i];
    if (ch === "-" && src[i + 1] === "-") {
      const eq = matchLongBracket(i + 2);
      if (eq !== null) {
        const end = findClosingBracket(i + 4 + eq, eq);
        out += src.slice(i, end);
        i = end;
      } else {
        const nl = src.indexOf("\n", i);
        const end = nl === -1 ? len : nl;
        out += src.slice(i, end);
        i = end;
      }
      continue;
    }
    if (ch === "[") {
      const eq = matchLongBracket(i);
      if (eq !== null) {
        const end = findClosingBracket(i + 2 + eq, eq);
        out += src.slice(i, end);
        i = end;
        continue;
      }
    }
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < len) {
        if (src[j] === "\\") {
          j += 2;
          continue;
        }
        if (src[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      out += src.slice(i, j);
      i = j;
      continue;
    }
    let opMatch = null;
    if (src.startsWith("..=", i)) {
      opMatch = { op: "..", rawLen: 3 };
    } else if (src.startsWith("//=", i)) {
      opMatch = { op: "//", rawLen: 3 };
    } else if (src[i + 1] === "=" && (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "%" || ch === "^")) {
      opMatch = { op: ch, rawLen: 2 };
    }
    if (opMatch) {
      const lhsInfo = extractLhsBeforeOp(out);
      if (lhsInfo) {
        out = out.slice(0, out.length - lhsInfo.trimLen) + `${lhsInfo.lhs} = ${lhsInfo.lhs} ${opMatch.op} `;
        i += opMatch.rawLen;
        changed = true;
        continue;
      }
    }
    out += ch;
    i++;
  }
  return { code: out, changed };
}
var INLINE_IF_PREV_TOKENS = /* @__PURE__ */ new Set([
  "=",
  "return",
  "(",
  "[",
  "{",
  ",",
  "..",
  "+",
  "-",
  "*",
  "/",
  "//",
  "%",
  "^",
  "==",
  "~=",
  "<",
  "<=",
  ">",
  ">=",
  "and",
  "or",
  "not",
  "#"
]);
var EXPR_BIN_OPS = /* @__PURE__ */ new Set([
  "+",
  "-",
  "*",
  "/",
  "//",
  "%",
  "^",
  "..",
  "==",
  "~=",
  "<",
  "<=",
  ">",
  ">=",
  "and",
  "or"
]);
var EXPR_UNARY_OPS = /* @__PURE__ */ new Set(["-", "not", "#"]);
var NON_ATOM_KEYWORDS = /* @__PURE__ */ new Set([
  "and",
  "break",
  "continue",
  "do",
  "else",
  "elseif",
  "end",
  "for",
  "function",
  "goto",
  "if",
  "in",
  "local",
  "not",
  "or",
  "repeat",
  "return",
  "then",
  "until",
  "while"
]);
function desugarLuauInlineIf(src) {
  const tokens = tokenizeLuau(src);
  const sig = [];
  for (const t of tokens) {
    if (t.kind !== "ws" && t.kind !== "comment") sig.push(t);
  }
  if (sig.length === 0) return { code: src, changed: false };
  let changed = false;
  const scanRange = (start, end) => {
    let i = start;
    while (i < end) {
      if (sig[i].v === "if") {
        const prev = i > 0 ? sig[i - 1].v : "";
        if (INLINE_IF_PREV_TOKENS.has(prev)) {
          i = transformIfExpr(i);
          continue;
        }
      }
      i++;
    }
  };
  const skipBalanced = (start, openV, closeV) => {
    let depth = 1;
    let i = start + 1;
    const innerStart = i;
    while (i < sig.length && depth > 0) {
      if (sig[i].v === openV) depth++;
      else if (sig[i].v === closeV) depth--;
      i++;
    }
    const innerEnd = depth === 0 ? i - 1 : sig.length;
    scanRange(innerStart, innerEnd);
    return i;
  };
  const skipFunctionExpr = (start) => {
    let i = start + 1;
    if (sig[i]?.v === "(") {
      let pDepth = 1;
      i++;
      while (i < sig.length && pDepth > 0) {
        if (sig[i].v === "(") pDepth++;
        else if (sig[i].v === ")") pDepth--;
        i++;
      }
    }
    const bodyStart = i;
    let bDepth = 1;
    let expectingDo = null;
    while (i < sig.length && bDepth > 0) {
      const v = sig[i].v;
      const prev = i > 0 ? sig[i - 1].v : "";
      if (v === "if") {
        if (!INLINE_IF_PREV_TOKENS.has(prev)) bDepth++;
      } else if (v === "function") {
        if (prev !== "." && prev !== ":") bDepth++;
      } else if (v === "while" || v === "for") {
        expectingDo = v;
        bDepth++;
      } else if (v === "do") {
        if (expectingDo) {
          expectingDo = null;
        } else {
          bDepth++;
        }
      } else if (v === "repeat") {
        bDepth++;
      } else if (v === "end" || v === "until") {
        bDepth--;
      }
      i++;
    }
    const bodyEnd = bDepth === 0 ? i - 1 : sig.length;
    scanRange(bodyStart, bodyEnd);
    return i;
  };
  const scanExpr = (start) => {
    let i = start;
    while (i < sig.length) {
      while (i < sig.length && EXPR_UNARY_OPS.has(sig[i].v)) i++;
      if (i >= sig.length) break;
      const cur = sig[i];
      if (cur.v === "if") {
        i = transformIfExpr(i);
      } else if (cur.v === "(") {
        i = skipBalanced(i, "(", ")");
      } else if (cur.v === "{") {
        i = skipBalanced(i, "{", "}");
      } else if (cur.v === "function") {
        i = skipFunctionExpr(i);
      } else if (cur.kind === "num" || cur.kind === "str" || cur.v === "..." || cur.kind === "ident" && !NON_ATOM_KEYWORDS.has(cur.v)) {
        i++;
      } else {
        break;
      }
      while (i < sig.length) {
        const pv = sig[i].v;
        if (pv === "." && sig[i + 1]?.kind === "ident") {
          i += 2;
        } else if (pv === ":" && sig[i + 1]?.kind === "ident" && (sig[i + 2]?.v === "(" || sig[i + 2]?.v === "{" || sig[i + 2]?.kind === "str")) {
          i += 2;
        } else if (pv === "[") {
          i = skipBalanced(i, "[", "]");
        } else if (pv === "(") {
          i = skipBalanced(i, "(", ")");
        } else if (pv === "{") {
          i = skipBalanced(i, "{", "}");
        } else if (sig[i].kind === "str") {
          i++;
        } else {
          break;
        }
      }
      if (i < sig.length && EXPR_BIN_OPS.has(sig[i].v)) {
        i++;
        continue;
      }
      break;
    }
    return i;
  };
  const transformIfExpr = (startIdx) => {
    const savedOut = sig[startIdx].out;
    sig[startIdx].out = "(function() if";
    let i = scanExpr(startIdx + 1);
    if (sig[i]?.v !== "then") {
      sig[startIdx].out = savedOut;
      return startIdx + 1;
    }
    changed = true;
    while (i < sig.length) {
      if (sig[i]?.v === "then") {
        sig[i].out = "then return ";
        i = scanExpr(i + 1);
      }
      if (sig[i]?.v === "elseif") {
        i = scanExpr(i + 1);
        continue;
      }
      if (sig[i]?.v === "else") {
        sig[i].out = "else return ";
        i = scanExpr(i + 1);
        if (i > startIdx && sig[i - 1]) {
          sig[i - 1].out += " end end)() ";
        }
        return i;
      }
      if (i > startIdx && sig[i - 1]) {
        sig[i - 1].out += " else return nil end end)() ";
      }
      return i;
    }
    return i;
  };
  scanRange(0, sig.length);
  if (!changed) return { code: src, changed: false };
  return { code: tokens.map((t) => t.out).join(""), changed: true };
}
function desugarLuauContinue(src) {
  const tokens = tokenizeLuau(src);
  const sig = [];
  for (const t of tokens) {
    if (t.kind !== "ws" && t.kind !== "comment") sig.push(t);
  }
  if (!sig.some((t) => t.v === "continue")) {
    return { code: src, changed: false };
  }
  const stack = [];
  let labelCounter = 0;
  let changed = false;
  for (let p = 0; p < sig.length; p++) {
    const tok = sig[p];
    const v = tok.v;
    const prev = p > 0 ? sig[p - 1].v : "";
    const next = p + 1 < sig.length ? sig[p + 1].v : "";
    if (v === "function") {
      if (prev !== "." && prev !== ":") {
        stack.push({ kind: "function" });
      }
    } else if (v === "while" || v === "for") {
      if (prev !== "." && prev !== ":") {
        stack.push({ kind: v, waitingDo: true });
      }
    } else if (v === "do") {
      const top = stack[stack.length - 1];
      if (top && top.waitingDo) {
        top.waitingDo = false;
        top.openToken = tok;
      } else {
        stack.push({ kind: "do" });
      }
    } else if (v === "if") {
      if (prev !== "." && prev !== ":") {
        stack.push({ kind: "if" });
      }
    } else if (v === "repeat") {
      if (prev !== "." && prev !== ":") {
        stack.push({ kind: "repeat" });
      }
    } else if (v === "until") {
      while (stack.length > 0) {
        const frame = stack.pop();
        if (frame.kind === "repeat") {
          if (frame.continueLabel) {
            tok.out = ` ::${frame.continueLabel}:: until `;
          }
          break;
        }
      }
    } else if (v === "end") {
      if (prev !== "." && prev !== ":") {
        const frame = stack.pop();
        if (frame?.continueLabel) {
          if (frame.openToken && (frame.kind === "while" || frame.kind === "for")) {
            frame.openToken.out = `${frame.openToken.v} do `;
            tok.out = ` end ::${frame.continueLabel}:: end `;
          } else {
            tok.out = ` ::${frame.continueLabel}:: end `;
          }
        }
      }
    } else if (v === "continue") {
      const isFieldOrMethod = prev === "." || prev === ":" || prev === "local" || prev === "function";
      const isVarUse = next === "=" || next === "(" || next === "[" || next === "." || next === ":" || next === ",";
      if (!isFieldOrMethod && !isVarUse) {
        for (let s = stack.length - 1; s >= 0; s--) {
          const frame = stack[s];
          if (frame.kind === "function") break;
          if (frame.kind === "while" || frame.kind === "for" || frame.kind === "repeat") {
            if (!frame.continueLabel) {
              frame.continueLabel = `__mv_c${++labelCounter}`;
            }
            tok.out = ` goto ${frame.continueLabel} `;
            changed = true;
            break;
          }
        }
      }
    }
  }
  if (!changed) return { code: src, changed: false };
  return { code: tokens.map((t) => t.out).join(""), changed: true };
}
function desugarLuauGeneralizedFor(src) {
  if (!/\bfor\b/.test(src)) return { code: src, changed: false };
  const tokens = tokenizeLuau(src);
  const sig = [];
  for (const t of tokens) {
    if (t.kind !== "ws" && t.kind !== "comment") sig.push(t);
  }
  let changed = false;
  for (let p = 0; p < sig.length; p++) {
    const tok = sig[p];
    const prev = p > 0 ? sig[p - 1].v : "";
    if (tok.v !== "for" || prev === "." || prev === ":") continue;
    let depth = 0;
    let inIdx = -1;
    let doIdx = -1;
    let isNumeric = false;
    for (let q = p + 1; q < sig.length; q++) {
      const tv = sig[q].v;
      const tprev = q > 0 ? sig[q - 1].v : "";
      if (tv === "(" || tv === "[" || tv === "{") {
        depth++;
      } else if (tv === ")" || tv === "]" || tv === "}") {
        depth = Math.max(0, depth - 1);
      } else if (tv === "function" && tprev !== "." && tprev !== ":") {
        depth++;
      } else if (tv === "end" && tprev !== "." && tprev !== ":") {
        depth = Math.max(0, depth - 1);
      } else if (depth === 0) {
        if (tv === "=" && inIdx === -1) {
          isNumeric = true;
          break;
        }
        if (tv === "in" && inIdx === -1) {
          inIdx = q;
        } else if (tv === "do" && inIdx !== -1) {
          doIdx = q;
          break;
        }
      }
    }
    if (isNumeric || inIdx === -1 || doIdx === -1 || doIdx <= inIdx + 1) continue;
    const exprStart = inIdx + 1;
    const exprEnd = doIdx - 1;
    let hasTopComma = false;
    let hasGmatch = false;
    let d = 0;
    for (let q = exprStart; q <= exprEnd; q++) {
      const tv = sig[q].v;
      if (tv === "(" || tv === "[" || tv === "{") d++;
      else if (tv === ")" || tv === "]" || tv === "}") d = Math.max(0, d - 1);
      else if (d === 0 && tv === ",") {
        hasTopComma = true;
        break;
      } else if (tv === "gmatch" && q > exprStart && (sig[q - 1].v === ":" || sig[q - 1].v === ".")) {
        hasGmatch = true;
      }
    }
    if (hasTopComma || hasGmatch) continue;
    const first = sig[exprStart].v;
    if (first === "pairs" || first === "ipairs" || first === "next" || first === "__iter") {
      continue;
    }
    sig[exprStart].out = ` __iter(${sig[exprStart].out}`;
    sig[exprEnd].out = `${sig[exprEnd].out}) `;
    changed = true;
  }
  if (!changed) return { code: src, changed: false };
  return { code: tokens.map((t) => t.out).join(""), changed: true };
}
function normalizeLuauEscapes(src) {
  let out = "";
  let changed = false;
  let i = 0;
  const len = src.length;
  const validEscapeChars = /* @__PURE__ */ new Set([
    "a",
    "b",
    "f",
    "n",
    "r",
    "t",
    "v",
    "\\",
    '"',
    "'",
    "\n",
    "\r",
    "z",
    "x",
    "u",
    "0",
    "1",
    "2",
    "3",
    "4",
    "5",
    "6",
    "7",
    "8",
    "9"
  ]);
  while (i < len) {
    const ch = src[i];
    if (ch === "-" && src[i + 1] === "-") {
      if (src[i + 2] === "[") {
        let j = i + 3;
        while (j < len && src[j] === "=") j++;
        if (src[j] === "[") {
          const close = "]" + "=".repeat(j - i - 3) + "]";
          const end = src.indexOf(close, j + 1);
          const stop2 = end === -1 ? len : end + close.length;
          out += src.slice(i, stop2);
          i = stop2;
          continue;
        }
      }
      const nl = src.indexOf("\n", i);
      const stop = nl === -1 ? len : nl;
      out += src.slice(i, stop);
      i = stop;
      continue;
    }
    if (ch === "[") {
      let j = i + 1;
      while (j < len && src[j] === "=") j++;
      if (src[j] === "[") {
        const close = "]" + "=".repeat(j - i - 1) + "]";
        const end = src.indexOf(close, j + 1);
        const stop = end === -1 ? len : end + close.length;
        out += src.slice(i, stop);
        i = stop;
        continue;
      }
    }
    if (ch === '"' || ch === "'") {
      const q = ch;
      out += q;
      i++;
      while (i < len) {
        const c = src[i];
        if (c === "\\" && i + 1 < len) {
          const n = src[i + 1];
          if (validEscapeChars.has(n)) {
            out += c + n;
          } else {
            out += n;
            changed = true;
          }
          i += 2;
          continue;
        }
        out += c;
        i++;
        if (c === q) break;
      }
      continue;
    }
    out += ch;
    i++;
  }
  return { code: changed ? out : src, changed };
}
function preprocessLuau(src, sandboxFloats = false) {
  let current = src;
  let changed = false;
  let isLuau = false;
  if (current.includes("\\")) {
    const esc = normalizeLuauEscapes(current);
    if (esc.changed) {
      current = esc.code;
      changed = true;
      isLuau = true;
    }
  }
  if (/0[bB][01_]|[\dA-Fa-f]_/.test(current) || sandboxFloats) {
    const tokens = tokenizeLuau(current);
    let numChanged = false;
    for (const tok of tokens) {
      if (tok.kind !== "num") continue;
      let raw = tok.v;
      if (raw.includes("_")) {
        raw = raw.replace(/_/g, "");
        isLuau = true;
        numChanged = true;
      }
      if (/^0[bB][01]+$/.test(raw)) {
        const val = parseInt(raw.slice(2), 2);
        isLuau = true;
        numChanged = true;
        tok.out = sandboxFloats && Number.isFinite(val) && val >= 32768 ? `${val}.0` : String(val);
        continue;
      }
      if (sandboxFloats) {
        if (/^0[xX][0-9a-fA-F]+$/.test(raw)) {
          const val = parseInt(raw.slice(2), 16);
          if (Number.isSafeInteger(val) && val >= 32768) {
            tok.out = `${val}.0`;
            numChanged = true;
            continue;
          }
        } else if (/^\d+$/.test(raw)) {
          const val = Number(raw);
          if (Number.isSafeInteger(val) && val >= 32768) {
            tok.out = `${val}.0`;
            numChanged = true;
            continue;
          }
        }
      }
      if (numChanged) tok.out = raw;
    }
    if (numChanged) {
      current = tokens.map((t) => t.out).join("");
      changed = true;
    }
  }
  if (/(?:\+=|-=|\*=|\/=|%=|\^=|\.\.=|\/\/=)/.test(current)) {
    const comp = desugarLuauCompoundOps(current);
    if (comp.changed) {
      current = comp.code;
      changed = true;
      isLuau = true;
    }
  }
  if (/\bif\b/.test(current)) {
    const inf = desugarLuauInlineIf(current);
    if (inf.changed) {
      current = inf.code;
      changed = true;
      isLuau = true;
    }
  }
  if (/\bcontinue\b/.test(current)) {
    const cont = desugarLuauContinue(current);
    if (cont.changed) {
      current = cont.code;
      changed = true;
      isLuau = true;
    }
  }
  if (sandboxFloats && /\bfor\b/.test(current) && /\bin\b/.test(current)) {
    const genFor = desugarLuauGeneralizedFor(current);
    if (genFor.changed) {
      current = genFor.code;
      changed = true;
      isLuau = true;
    }
  }
  return { code: current, changed, isLuau };
}
function foldNumericAst(node, stats) {
  if (!node || typeof node !== "object") return null;
  if (node.type === "NumericLiteral") {
    return typeof node.value === "number" ? node.value : null;
  }
  if (node.type === "UnaryExpression" && node.operator === "-") {
    const val = foldNumericAst(node.argument, stats);
    if (val !== null) {
      stats.foldedExpressions++;
      return -val;
    }
  }
  if (node.type === "BinaryExpression") {
    const left = foldNumericAst(node.left, stats);
    const right = foldNumericAst(node.right, stats);
    if (left !== null && right !== null) {
      let res = null;
      switch (node.operator) {
        case "+":
          res = left + right;
          break;
        case "-":
          res = left - right;
          break;
        case "*":
          res = left * right;
          break;
        case "/":
          if (right !== 0) res = left / right;
          break;
        case "%":
          if (right !== 0) res = left % right;
          break;
        case "^":
          res = Math.pow(left, right);
          break;
      }
      if (res !== null && Number.isFinite(res)) {
        stats.foldedExpressions++;
        return res;
      }
    }
  }
  return null;
}
function isPrometheusNoiseIdentifier(s) {
  if (!s || s.length < 7) return false;
  if (KNOWN_LUA_APIS.has(s)) return false;
  if (/^https?:\/\//i.test(s) || /\s/.test(s)) return false;
  const hasUpper = /[A-Z]/.test(s);
  const hasLower = /[a-z]/.test(s);
  const hasDigit = /\d/.test(s);
  return /^[A-Za-z0-9]{8,20}$/.test(s) && (hasUpper && hasLower && hasDigit || hasUpper && hasLower && s.length >= 10);
}
function classifyConstant(index, val, isBinary) {
  if (isBinary) {
    return { index, value: val, kind: "encrypted_binary" };
  }
  if (/^https?:\/\//i.test(val)) {
    return { index, value: val, kind: "url" };
  }
  if (KNOWN_LUA_APIS.has(val)) {
    return { index, value: val, kind: "api" };
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(val) && val.length <= 32) {
    return { index, value: val, kind: "identifier" };
  }
  return { index, value: val, kind: "string" };
}
function extractPrometheusOuter(code, ast) {
  const empty = {
    detected: false,
    isWeAreDevs: code.includes("wearedevs.net/obfuscator"),
    lookupFnName: null,
    poolTableName: null,
    poolEntries: [],
    lookupMap: /* @__PURE__ */ new Map(),
    lookupOffset: null,
    innerBodyRange: null,
    mainVmFnRange: null,
    mainVmParamNames: [],
    envParamName: null,
    hasAntiTamper: false,
    hasEncryptStrings: false,
    hasControlFlowFlattening: false
  };
  if (!ast || !Array.isArray(ast.body) || ast.body.length !== 1) return empty;
  const retStmt = ast.body[0];
  if (retStmt.type !== "ReturnStatement" || !retStmt.arguments?.[0]) return empty;
  const outerCall = retStmt.arguments[0];
  if (outerCall.type !== "CallExpression" || outerCall.base?.type !== "FunctionDeclaration") {
    return empty;
  }
  const outerFn = outerCall.base;
  const body = outerFn.body;
  if (!Array.isArray(body) || body.length < 4) return empty;
  const firstLocal = body[0];
  const lookupFnStmt = body.find((s) => s.type === "FunctionDeclaration");
  const doStmt = body.find((s) => s.type === "DoStatement");
  const innerReturn = body[body.length - 1];
  if (firstLocal?.type !== "LocalStatement" || !lookupFnStmt || !doStmt || innerReturn?.type !== "ReturnStatement") {
    return empty;
  }
  const poolTableName = firstLocal.variables?.[0]?.name || null;
  const lookupFnName = lookupFnStmt.identifier?.name || null;
  if (!poolTableName || !lookupFnName) return empty;
  const prefixStart = body[0].range[0];
  const prefixEnd = body[body.length - 2].range[1];
  const prefixCode = code.slice(prefixStart, prefixEnd);
  const L = lauxlib2.luaL_newstate();
  lualib.luaL_openlibs(L);
  attachHookWithBudget(L, 6e6, 2500);
  const script = `${prefixCode}
return ${poolTableName}, ${lookupFnName}`;
  const status = lauxlib2.luaL_dostring(L, to_luastring2(script));
  lua2.lua_sethook(L, null, 0, 0);
  const poolEntries = [];
  const lookupMap = /* @__PURE__ */ new Map();
  let hasEncryptStrings = false;
  if (status === lua2.LUA_OK && lua2.lua_istable(L, -2)) {
    const len = lua2.lua_rawlen(L, -2);
    for (let i = 1; i <= len; i++) {
      lua2.lua_rawgeti(L, -2, i);
      const t = lua2.lua_type(L, -1);
      if (t === lua2.LUA_TSTRING) {
        const bytes = lua2.lua_tostring(L, -1);
        const decoded = safeLuaBytesToString(bytes);
        if (decoded.isBinary) {
          hasEncryptStrings = true;
          poolEntries.push(
            classifyConstant(i, `<encrypted_bytes:${bytes?.length || 0}b:${decoded.hexPreview || ""}>`, true)
          );
        } else {
          poolEntries.push(classifyConstant(i, decoded.text, false));
        }
      } else if (t === lua2.LUA_TNUMBER) {
        poolEntries.push({ index: i, value: String(lua2.lua_tonumber(L, -1)), kind: "string" });
      }
      lua2.lua_pop(L, 1);
    }
  }
  let lookupOffset = null;
  const fnRet = lookupFnStmt.body?.[0];
  if (fnRet?.type === "ReturnStatement" && fnRet.arguments?.[0]?.type === "IndexExpression") {
    const idxExpr = fnRet.arguments[0].index;
    const dummyStats = { foldedExpressions: 0 };
    if (idxExpr?.type === "BinaryExpression") {
      const rightVal = foldNumericAst(idxExpr.right, dummyStats);
      if (rightVal !== null) {
        lookupOffset = idxExpr.operator === "+" ? rightVal : -rightVal;
      }
    }
  }
  if (lookupOffset !== null) {
    for (const entry of poolEntries) {
      if (entry.kind !== "encrypted_binary") {
        lookupMap.set(entry.index - lookupOffset, entry.value);
      }
    }
  }
  const hasAntiTamper = poolEntries.some((e) => e.value === "Tamper Detected!" || e.value === ":(%d*):") || poolEntries.some((e) => e.value === "sethook") && poolEntries.some((e) => e.value === "traceback");
  let mainVmFnRange = null;
  let mainVmParamNames = [];
  let envParamName = null;
  const innerCall = innerReturn.arguments?.[0];
  const innerFn = innerCall?.type === "CallExpression" ? innerCall.base : null;
  if (innerFn?.type === "FunctionDeclaration" && Array.isArray(innerFn.body)) {
    envParamName = innerFn.parameters?.[0]?.name || null;
    const assignStmt = innerFn.body.find((s) => s.type === "AssignmentStatement");
    if (assignStmt && Array.isArray(assignStmt.init)) {
      let bestLen = 0;
      for (const initExpr of assignStmt.init) {
        if (initExpr?.type === "FunctionDeclaration" && initExpr.range) {
          const span = initExpr.range[1] - initExpr.range[0];
          if (span > bestLen) {
            bestLen = span;
            mainVmFnRange = initExpr.range;
            mainVmParamNames = (initExpr.parameters || []).map((p) => p.name || "arg");
          }
        }
      }
    }
  }
  const innerCodeSlice = code.slice(innerReturn.range[0], innerReturn.range[1]);
  const hasControlFlowFlattening = /while\s+[A-Za-z_]\w*\s+do\s+if\s+[A-Za-z_]\w*\s*</.test(innerCodeSlice);
  return {
    detected: true,
    isWeAreDevs: empty.isWeAreDevs,
    lookupFnName,
    poolTableName,
    poolEntries,
    lookupMap,
    lookupOffset,
    innerBodyRange: innerReturn.range,
    mainVmFnRange,
    mainVmParamNames,
    envParamName,
    hasAntiTamper,
    hasEncryptStrings,
    hasControlFlowFlattening
  };
}
function stringLiteralNodeToBytes(node) {
  if (!node || node.type !== "StringLiteral") return null;
  if (typeof node.raw === "string") {
    if (node.raw.startsWith('"') || node.raw.startsWith("'")) {
      return unescapeLuaBytes(node.raw.slice(1, -1));
    }
    const longOpen = /^\[(=*)\[/.exec(node.raw);
    if (longOpen) {
      const eq = longOpen[1];
      let inner = node.raw.slice(longOpen[0].length, node.raw.length - (2 + eq.length));
      if (inner.startsWith("\r\n")) inner = inner.slice(2);
      else if (inner.startsWith("\n")) inner = inner.slice(1);
      return Buffer.from(inner, "latin1");
    }
  }
  if (typeof node.value === "string") {
    return Buffer.from(node.value, "utf8");
  }
  return null;
}
function decodeXorStringBytes(cipher, key, keyOffset) {
  if (key.length === 0) {
    return {
      text: "",
      isBinary: cipher.length > 0,
      hexPreview: Buffer.from(cipher).toString("hex").slice(0, 64)
    };
  }
  const dec = new Uint8Array(cipher.length);
  for (let i = 0; i < cipher.length; i++) {
    dec[i] = cipher[i] ^ key[(i + keyOffset) % key.length];
  }
  return safeLuaBytesToString(dec);
}
function extractLuaObfuscator(code, ast) {
  const head = code.slice(0, 4096);
  const hasBanner = /Welcome to LuaObfuscator\.com/i.test(head);
  const xorDeclMatch = /local\s+\w+\s*=\s*string\.char\s*;[\s\S]{0,350}?bit32\s+or\s+bit[\s\S]{0,200}?\.bxor[\s\S]{0,250}?local\s+function\s+([A-Za-z_]\w*)\s*\(\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s*\)([\s\S]{0,550}?\bend\b)/.exec(
    head
  );
  if (!hasBanner && !xorDeclMatch) {
    return {
      detected: false,
      isChaoticEvil: false,
      xorFnName: null,
      poolEntries: [],
      decodedCallMap: /* @__PURE__ */ new Map()
    };
  }
  const xorFnName = xorDeclMatch?.[1] || null;
  const iterVarMatch = xorDeclMatch ? /\bfor\s+([A-Za-z_]\w*)\s*=/.exec(xorDeclMatch[4]) : null;
  const iterVar = iterVarMatch?.[1] || "v\\d+";
  const usesZeroBasedKey = xorDeclMatch && new RegExp(`\\(\\s*${iterVar}\\s*-\\s*1\\s*\\)\\s*%`).test(xorDeclMatch[4]);
  const keyOffset = usesZeroBasedKey ? 0 : 1;
  const hasVmHeader = /\bmath\.ldexp\b/.test(head) && (/\bgetfenv\b/.test(head) || /_ENV/.test(head)) && /\btonumber\b/.test(head) && /\bstring\.rep\b/.test(head);
  const hasLolStream = /(["'])LOL!\d{2}/.test(code.slice(0, 2e5));
  const isChaoticEvil = hasVmHeader || hasLolStream;
  const poolEntries = [];
  const decodedCallMap = /* @__PURE__ */ new Map();
  const seenPool = /* @__PURE__ */ new Set();
  let idx = 1;
  const recordDecoded = (cipher, key, range) => {
    if (!cipher || !key || key.length === 0) return;
    const dec = decodeXorStringBytes(cipher, key, keyOffset);
    if (!dec.isBinary && dec.text) {
      if (range) {
        decodedCallMap.set(`${range[0]}:${range[1]}`, dec.text);
      }
      if (!seenPool.has(dec.text)) {
        seenPool.add(dec.text);
        poolEntries.push(classifyConstant(idx++, dec.text, false));
      }
    } else if (dec.isBinary) {
      const label = `<encrypted_bytes:${cipher.length}b:${dec.hexPreview || ""}>`;
      if (!seenPool.has(label)) {
        seenPool.add(label);
        poolEntries.push(classifyConstant(idx++, label, true));
      }
    }
  };
  if (xorFnName && ast) {
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      if (node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === xorFnName && node.arguments?.length === 2 && node.arguments[0]?.type === "StringLiteral" && node.arguments[1]?.type === "StringLiteral") {
        const cipher = stringLiteralNodeToBytes(node.arguments[0]);
        const key = stringLiteralNodeToBytes(node.arguments[1]);
        recordDecoded(cipher, key, node.range);
        return;
      }
      for (const k of Object.keys(node)) {
        if (k === "range" || k === "loc") continue;
        const child = node[k];
        if (Array.isArray(child)) {
          for (const item of child) walk(item);
        } else if (child && typeof child === "object" && child.type) {
          walk(child);
        }
      }
    };
    walk(ast);
  } else if (xorFnName) {
    const callRe = new RegExp(
      `\\b${xorFnName}\\s*\\(\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"\\s*,\\s*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)"\\s*\\)`,
      "g"
    );
    let m;
    while ((m = callRe.exec(code)) !== null) {
      recordDecoded(unescapeLuaBytes(m[1]), unescapeLuaBytes(m[2]));
    }
  }
  return {
    detected: true,
    isChaoticEvil,
    xorFnName,
    poolEntries,
    decodedCallMap
  };
}
function decodeIronBrewLzw(encoded) {
  if (!encoded || encoded.length < 4) return null;
  try {
    const dict = new Array(256);
    for (let i = 0; i < 256; i++) dict[i] = Uint8Array.of(i);
    let pos = 0;
    const readCode = () => {
      if (pos >= encoded.length) return null;
      const len = parseInt(encoded[pos++], 36);
      if (!Number.isFinite(len) || len <= 0 || pos + len > encoded.length) return null;
      const val = parseInt(encoded.slice(pos, pos + len), 36);
      if (!Number.isFinite(val)) return null;
      pos += len;
      return val;
    };
    const first = readCode();
    if (first === null || first < 0 || first > 255) return null;
    let w = Uint8Array.of(first);
    const out = [w];
    let total = w.length;
    let dictSize = 256;
    while (pos < encoded.length) {
      const k = readCode();
      if (k === null) break;
      let entry;
      if (dict[k] !== void 0) {
        entry = dict[k];
      } else if (k === dictSize) {
        entry = new Uint8Array(w.length + 1);
        entry.set(w, 0);
        entry[w.length] = w[0];
      } else {
        return null;
      }
      const nextEntry = new Uint8Array(w.length + 1);
      nextEntry.set(w, 0);
      nextEntry[w.length] = entry[0];
      dict[dictSize++] = nextEntry;
      out.push(entry);
      total += entry.length;
      if (total > 12e6) return null;
      w = entry;
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of out) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }
    return merged;
  } catch {
    return null;
  }
}
function extractStringsFromIb2Bytes(raw) {
  const counts = new Int32Array(256);
  const limit = Math.min(raw.length, 65536);
  for (let i = 0; i < limit; i++) counts[raw[i]]++;
  let xorKey = 0;
  let best = -1;
  for (let b = 0; b < 256; b++) {
    if (counts[b] > best) {
      best = counts[b];
      xorKey = b;
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const entries = [];
  let idx = 1;
  let cur = "";
  const flush = () => {
    if (cur.length >= 2 && cur.length <= 1024 && !seen.has(cur)) {
      if (/https?:\/\//i.test(cur) || KNOWN_LUA_APIS.has(cur) || /[A-Za-z_]{3,}/.test(cur)) {
        seen.add(cur);
        entries.push(classifyConstant(idx++, cur, false));
      }
    }
    cur = "";
  };
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] ^ xorKey;
    if (ch >= 32 && ch <= 126 || ch === 9 || ch === 10 || ch === 13) {
      cur += String.fromCharCode(ch);
    } else {
      flush();
    }
  }
  flush();
  return entries;
}
function extractIronBrew2(rawCode) {
  const head = rawCode.slice(0, 1500);
  const hasLdexp = /\bmath\.ldexp\b/.test(head);
  const hasGetfenv = /\bgetfenv\b/.test(head) && /_ENV/.test(head);
  const hasStrHelpers = /\bstring\.byte\b/.test(head) && /\bstring\.char\b/.test(head);
  if (!(hasLdexp && (hasGetfenv || hasStrHelpers))) {
    return { detected: false, sandboxCode: rawCode, decodedBytes: null, poolEntries: [] };
  }
  const lzwMatch = /(local\s+[A-Za-z_]\w*\s*=\s*)([A-Za-z_]\w*)\(\s*(["'])([0-9A-Za-z]{40,})\3\s*\)/.exec(
    rawCode.slice(0, 25e5)
  );
  if (!lzwMatch) {
    return { detected: true, sandboxCode: rawCode, decodedBytes: null, poolEntries: [] };
  }
  const decodedBytes = decodeIronBrewLzw(lzwMatch[4]);
  if (!decodedBytes || decodedBytes.length === 0) {
    return { detected: true, sandboxCode: rawCode, decodedBytes: null, poolEntries: [] };
  }
  const sandboxCode = rawCode.slice(0, lzwMatch.index) + lzwMatch[1] + "__IB2_DECODED" + rawCode.slice(lzwMatch.index + lzwMatch[0].length);
  const poolEntries = extractStringsFromIb2Bytes(decodedBytes);
  return {
    detected: true,
    sandboxCode,
    decodedBytes,
    poolEntries
  };
}
function decodeBase64Bytes(rawStr) {
  const cleaned = rawStr.replace(/[^A-Za-z0-9+/=]/g, "");
  if (!cleaned) return null;
  try {
    return new Uint8Array(Buffer.from(cleaned, "base64"));
  } catch {
    return null;
  }
}
function extractMoonVeil(code, ast) {
  const head = code.slice(0, 4096);
  const sampleSlice = code.slice(0, 8e4);
  const hasBanner2026 = /MoonVeil\s+2\.0\.26/i.test(head);
  const hasBanner145 = /MoonVeil\s+(?:Obfuscator\s+)?v?1\.4\.5/i.test(head);
  const hasAscii85 = sampleSlice.includes(
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!#$%&()*+-;<=>?@^_`{|}~"
  );
  const hasB64Alphabet = sampleSlice.includes(
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  );
  const hasBinaryLiterals = /\b0[bB][01_]+/.test(sampleSlice);
  const isStruct2026 = !hasBanner145 && /^\s*(?:--[^\n]*\n\s*)*return\s*\(\s*\{/.test(head) && (hasAscii85 || hasBinaryLiterals && code.includes("4294967295"));
  const isLightXor145 = hasB64Alphabet && /\bbit32\s*\.?\s*bxor\b/.test(head) && /local\s+[A-Za-z_]\w*\s*=\s*function\s*\(\s*[A-Za-z_]\w*\s*,\s*[A-Za-z_]\w*\s*\)/.test(head);
  const isStruct145 = !hasBanner2026 && !isStruct2026 && (isLightXor145 || hasB64Alphabet && (code.includes("4020593488") || code.includes("4275669271") || code.includes("1116352408") || code.includes(">I2")));
  const detected = hasBanner2026 || hasBanner145 || isStruct2026 || isStruct145;
  if (!detected) {
    return {
      detected: false,
      version: null,
      isLightXor: false,
      xorFnName: null,
      b64FnName: null,
      poolEntries: [],
      decodedCallMap: /* @__PURE__ */ new Map(),
      hasCff: false,
      hasBinaryLiterals: false
    };
  }
  const version = hasBanner2026 || isStruct2026 ? "2.0.26" : "v1.4.5";
  const xorMatch = /local\s+([A-Za-z_]\w*)\s*=\s*function\s*\(\s*([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s*\)\s*local\s+[A-Za-z_]\w*\s*=\s*['"]['"]\s*for\s+[A-Za-z_]\w*\s*=\s*94\b/.exec(
    head
  );
  const b64Match = /local\s+([A-Za-z_]\w*)\s*=\s*\(\s*function\s*\(\s*[A-Za-z_]\w*\s*\)[\s\S]{0,240}?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789\+\//.exec(
    head
  );
  const xorFnName = xorMatch?.[1] || null;
  const b64FnName = b64Match?.[1] || null;
  const isLightXor = Boolean(xorFnName && isLightXor145);
  const poolEntries = [];
  const decodedCallMap = /* @__PURE__ */ new Map();
  const seenPool = /* @__PURE__ */ new Set();
  let idx = 1;
  const decodeBase64Node = (strNode) => {
    const bytes = stringLiteralNodeToBytes(strNode);
    if (!bytes || bytes.length === 0) return null;
    return decodeBase64Bytes(Buffer.from(bytes).toString("latin1"));
  };
  const evalArgBytes = (node) => {
    if (!node || typeof node !== "object") return null;
    if (node.type === "StringLiteral") {
      return stringLiteralNodeToBytes(node);
    }
    if (b64FnName) {
      if (node.type === "StringCallExpression" && node.base?.type === "Identifier" && node.base.name === b64FnName && node.argument?.type === "StringLiteral") {
        return decodeBase64Node(node.argument);
      }
      if (node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === b64FnName && node.arguments?.length === 1 && node.arguments[0]?.type === "StringLiteral") {
        return decodeBase64Node(node.arguments[0]);
      }
    }
    return null;
  };
  if (isLightXor && xorFnName && ast) {
    const walk = (node) => {
      if (!node || typeof node !== "object") return;
      if (node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === xorFnName && node.arguments?.length === 2) {
        const cipher = evalArgBytes(node.arguments[0]);
        const key = evalArgBytes(node.arguments[1]);
        if (cipher && key && key.length > 0) {
          const dec = decodeXorStringBytes(cipher, key, 0);
          if (!dec.isBinary && dec.text) {
            if (node.range) {
              decodedCallMap.set(`${node.range[0]}:${node.range[1]}`, dec.text);
            }
            if (!seenPool.has(dec.text)) {
              seenPool.add(dec.text);
              poolEntries.push(classifyConstant(idx++, dec.text, false));
            }
          } else if (dec.isBinary) {
            const label = `<encrypted_bytes:${cipher.length}b:${dec.hexPreview || ""}>`;
            if (!seenPool.has(label)) {
              seenPool.add(label);
              poolEntries.push(classifyConstant(idx++, label, true));
            }
          }
          return;
        }
      }
      for (const k of Object.keys(node)) {
        if (k === "range" || k === "loc") continue;
        const child = node[k];
        if (Array.isArray(child)) {
          for (const item of child) walk(item);
        } else if (child && typeof child === "object" && child.type) {
          walk(child);
        }
      }
    };
    walk(ast);
  }
  const hasCff = /\bwhile\s+true\s+do\b/.test(sampleSlice) || /\brepeat\b[\s\S]{0,400}\bif\s+[A-Za-z_]\w*\s*[<>]=?/.test(sampleSlice);
  return {
    detected: true,
    version,
    isLightXor,
    xorFnName,
    b64FnName,
    poolEntries,
    decodedCallMap,
    hasCff,
    hasBinaryLiterals
  };
}
function collectLuaTableStrings(L, tableIdx, out, visited, depth = 0) {
  if (depth > 8 || out.size >= 800) return;
  const absIdx = tableIdx < 0 ? lua2.lua_gettop(L) + tableIdx + 1 : tableIdx;
  const ptr = lua2.lua_topointer(L, absIdx);
  if (ptr) {
    if (visited.has(ptr)) return;
    visited.add(ptr);
  }
  let iterated = 0;
  lua2.lua_pushnil(L);
  while (lua2.lua_next(L, absIdx) !== 0) {
    iterated++;
    if (iterated > 15e3 || out.size >= 800) {
      lua2.lua_pop(L, 2);
      break;
    }
    const valType = lua2.lua_type(L, -1);
    if (valType === lua2.LUA_TSTRING) {
      const decoded = safeLuaBytesToString(lua2.lua_tostring(L, -1));
      if (!decoded.isBinary && decoded.text) {
        const s = decoded.text;
        if (s.length >= 2 && s.length <= 1024) {
          out.add(s);
        }
      }
    } else if (valType === lua2.LUA_TTABLE) {
      collectLuaTableStrings(L, -1, out, visited, depth + 1);
    }
    lua2.lua_pop(L, 1);
  }
}
function prepareMoonSecV3Code(rawCode) {
  return rawCode.replace(
    /(local\s+([A-Za-z_]\w*)\s*=\s*)0(\s*;\s*[A-Za-z_]\w*\.[A-Za-z_]\w*\s*\(\s*function\s*\(\s*\)\s*[A-Za-z_]\w*\.[A-Za-z_]\w*\s*\(\s*\)\s*\2\s*=\s*\2\s*\+\s*1\s+end\s*\))/g,
    "$11"
  );
}
function extractMoonSecPool(rawCode, version) {
  let patched = "";
  if (version === "V2") {
    const prepped = preprocessLuau(rawCode, true).code;
    const replaced = prepped.replace(
      /return\s+[A-Za-z_]\w*\s*\(\s*([A-Za-z_]\w*)\s*\(\s*\)\s*,\s*\{\s*\}\s*,\s*[A-Za-z_]\w*\s*\(\s*\)\s*\)\s*\(\s*\)\s*end\s*\)\s*_msec\(/,
      "if __CAPTURE_MS then __CAPTURE_MS($1()) end return function() end end)_msec("
    );
    if (replaced === prepped) return [];
    patched = replaced;
  } else {
    const prepped = prepareMoonSecV3Code(rawCode);
    const replaced = prepped.replace(
      /local\s+[A-Za-z_]\w*\s*=\s*[A-Za-z_]\w*\s*\(\s*[A-Za-z_]\w*\s*\(\s*([A-Za-z_]\w*)\s*\)\s*\)\s*;\s*return\s+[A-Za-z_]\w*\s*\(\s*\.\.\.\s*\)\s*;/,
      "if __CAPTURE_MS then __CAPTURE_MS($1[1] or $1) end return function() end;"
    );
    if (replaced === prepped) return [];
    patched = replaced;
  }
  const L = lauxlib2.luaL_newstate();
  lualib.luaL_openlibs(L);
  const collected = /* @__PURE__ */ new Set();
  lua2.lua_pushjsfunction(L, (state) => {
    if (lua2.lua_istable(state, 1)) {
      collectLuaTableStrings(state, 1, collected, /* @__PURE__ */ new Set());
    }
    return 0;
  });
  lua2.lua_setglobal(L, to_luastring2("__CAPTURE_MS"));
  const bootstrap = `
    local _orig_unpack = table.unpack or unpack
    unpack = _orig_unpack
    string.gfind = string.gmatch
    ${version === "V3" ? "string.dump = nil" : ""}
    math.ldexp = math.ldexp or function(x, exp) return (x or 0) * (2 ^ (exp or 0)) end
    math.frexp = math.frexp or function(x)
      if not x or x == 0 then return 0, 0 end
      local e = math.floor(math.log(math.abs(x)) / math.log(2)) + 1
      return x / (2 ^ e), e
    end
    local _env = _ENV
    getfenv = function() return _env end
    setfenv = function(f, e) return f end
    newproxy = function(m)
      local t = {}
      if m then setmetatable(t, {}) end
      return t
    end
    bit32 = bit32 or {
      bxor = function(a, b) return (math.floor(a or 0) ~ math.floor(b or 0)) end,
      band = function(a, b) return (math.floor(a or 0) & math.floor(b or 0)) end,
      bor = function(a, b) return (math.floor(a or 0) | math.floor(b or 0)) end,
    }
  `;
  if (lauxlib2.luaL_dostring(L, to_luastring2(bootstrap)) !== lua2.LUA_OK) {
    return [];
  }
  if (lauxlib2.luaL_loadstring(L, to_luastring2(patched)) !== lua2.LUA_OK) {
    return [];
  }
  attachHookWithBudget(L, 18e5, 650);
  lua2.lua_pcall(L, 0, 0, 0);
  lua2.lua_sethook(L, null, 0, 0);
  const entries = [];
  let idx = 1;
  for (const s of collected) {
    if (/discord\.gg\/gQEH2uZxUk/i.test(s) || /Protected with MoonSec/i.test(s) || /MoonSecV2/i.test(s)) {
      continue;
    }
    entries.push(classifyConstant(idx++, s, false));
  }
  return entries;
}
function extractMoonSec(rawCode, hint) {
  const head = rawCode.slice(0, 1200);
  const isV3Sig = /This file was protected with MoonSec V3/i.test(head) || /Protected with MoonSec V3/i.test(head) || /\)\):gsub\('\.\+',\s*\(function\(/.test(head) && /\bwhile\s+[A-Za-z_]\w*\s*<\s*\d+\s+do\b/.test(head);
  const isV2Sig = /Protected_by_MoonSecV2/i.test(head) || /discord\.gg\/gQEH2uZxUk/i.test(head) || /_msec\s*=\s*\(\s*function\b/.test(head) || rawCode.includes("..:::MoonSec::..");
  const forced = hint === "MoonSec-V2" || hint === "MoonSec-V3";
  if (!isV3Sig && !isV2Sig && !forced) {
    return {
      detected: false,
      version: null,
      sandboxCode: rawCode,
      poolEntries: [],
      hasAntiTamper: false,
      hasCff: false
    };
  }
  const version = hint === "MoonSec-V3" ? "V3" : hint === "MoonSec-V2" ? "V2" : isV3Sig ? "V3" : "V2";
  const sandboxCode = version === "V3" ? prepareMoonSecV3Code(rawCode) : preprocessLuau(rawCode, true).code;
  const poolEntries = extractMoonSecPool(rawCode, version);
  const hasAntiTamper = version === "V3" || /__secureeq|islclosure|is_l_closure|getconstants|string\.dump/.test(rawCode);
  const hasCff = version === "V3" || /\bwhile\s+[A-Za-z_]\w*\s*[<>]=?/.test(rawCode.slice(0, 8e3));
  return {
    detected: true,
    version,
    sandboxCode,
    poolEntries,
    hasAntiTamper,
    hasCff
  };
}
function preparePsuCode(rawCode) {
  return rawCode.replace(
    /for\s+([A-Za-z_]\w*)\s*,\s*([A-Za-z_]\w*)\s+in\s+([A-Za-z_]\w*)\(([A-Za-z_]\w*)\)\s*do\s+local\s+([A-Za-z_]\w*)\s*=\s*([A-Za-z_]\w*)\(\2\s*,\s*([A-Za-z_]\w*)\);\s*\7\s*=\s*\5%([A-Za-z_]\w*);\s*([A-Za-z_]\w*)\s*=\s*\9\.\.([A-Za-z_]\w*)\[\5\];\s*end;/g,
    "for __pIdx=1,#$4,1 do local $5=$6($4[__pIdx],$7);$7=$5%$8;$9=$9..$10[$5];end;"
  );
}
function isPsuWatermarkString(s) {
  return /PSU Obfuscator (?:4\.5\.A|v?5\.0A)/i.test(s) || /discord\.gg\/psu/i.test(s) || /https?:\/\/(?:www\.)?psu\.dev/i.test(s);
}
function extractPsuPool(patchedCode) {
  const hooked = patchedCode.replace(
    /([A-Za-z_]\w*)\[([A-Za-z_]\w*)\]=nil\s+end;end;/g,
    "$1[$2]=nil end;end;if __CAPTURE_PSU then __CAPTURE_PSU($1) end;"
  );
  if (hooked === patchedCode) return [];
  const L = lauxlib2.luaL_newstate();
  lualib.luaL_openlibs(L);
  const collected = /* @__PURE__ */ new Set();
  lua2.lua_pushjsfunction(L, (state) => {
    if (lua2.lua_istable(state, 1)) {
      collectLuaTableStrings(state, 1, collected, /* @__PURE__ */ new Set());
    }
    return 0;
  });
  lua2.lua_setglobal(L, to_luastring2("__CAPTURE_PSU"));
  const bootstrap = `
    local _orig_unpack = table.unpack or unpack
    unpack = _orig_unpack
    string.gfind = string.gmatch
    math.ldexp = math.ldexp or function(x, exp) return (x or 0) * (2 ^ (exp or 0)) end
    math.frexp = math.frexp or function(x)
      if not x or x == 0 then return 0, 0 end
      local e = math.floor(math.log(math.abs(x)) / math.log(2)) + 1
      return x / (2 ^ e), e
    end
    local _env = _ENV
    getfenv = function() return _env end
    setfenv = function(f, e) return f end
    newproxy = function(m)
      local t = {}
      if m then setmetatable(t, {}) end
      return t
    end
    bit32 = bit32 or {
      bxor = function(a, b) return (math.floor(a or 0) ~ math.floor(b or 0)) end,
      band = function(a, b) return (math.floor(a or 0) & math.floor(b or 0)) end,
      bor = function(a, b) return (math.floor(a or 0) | math.floor(b or 0)) end,
    }
  `;
  if (lauxlib2.luaL_dostring(L, to_luastring2(bootstrap)) !== lua2.LUA_OK) {
    return [];
  }
  if (lauxlib2.luaL_loadstring(L, to_luastring2(hooked)) !== lua2.LUA_OK) {
    return [];
  }
  attachHookWithBudget(L, 2e6, 750);
  lua2.lua_pcall(L, 0, 0, 0);
  lua2.lua_sethook(L, null, 0, 0);
  const entries = [];
  let idx = 1;
  for (const s of collected) {
    if (isPsuWatermarkString(s)) continue;
    entries.push(classifyConstant(idx++, s, false));
  }
  return entries;
}
function extractPsuV5DecoyTail(rawCode) {
  const markerIdx = rawCode.indexOf("BASH_1092.id");
  const tailStart = markerIdx !== -1 ? rawCode.indexOf("local function ", markerIdx) : rawCode.lastIndexOf("local function ");
  const tail = tailStart !== -1 ? rawCode.slice(tailStart) : rawCode.slice(-3e4);
  const tblStart = tail.indexOf("({[");
  const tblEnd = tail.indexOf("})[");
  const poolEntries = [];
  const charTokens = [];
  let numConstCount = 0;
  if (tblStart !== -1 && tblEnd > tblStart) {
    const tblExpr = tail.slice(tblStart + 1, tblEnd + 1);
    const L = lauxlib2.luaL_newstate();
    lualib.luaL_openlibs(L);
    attachHookWithBudget(L, 4e5, 300);
    const status = lauxlib2.luaL_dostring(
      L,
      to_luastring2(`return (function(...) return ${tblExpr} end)()`)
    );
    lua2.lua_sethook(L, null, 0, 0);
    if (status === lua2.LUA_OK && lua2.lua_istable(L, -1)) {
      const seenStr = /* @__PURE__ */ new Set();
      let idx = 1;
      lua2.lua_pushnil(L);
      while (lua2.lua_next(L, -2) !== 0) {
        const vt = lua2.lua_type(L, -1);
        if (vt === lua2.LUA_TSTRING) {
          const decoded = safeLuaBytesToString(lua2.lua_tostring(L, -1));
          if (!decoded.isBinary && decoded.text) {
            if (decoded.text.length === 1) {
              charTokens.push(decoded.text);
            } else if (!isPsuWatermarkString(decoded.text) && !seenStr.has(decoded.text)) {
              seenStr.add(decoded.text);
              poolEntries.push(classifyConstant(idx++, decoded.text, false));
            }
          }
        } else if (vt === lua2.LUA_TNUMBER) {
          numConstCount++;
        }
        lua2.lua_pop(L, 1);
      }
    }
  }
  if (charTokens.length === 0) {
    const strLitRe = /=\s*\(\s*"([^"\\]*(?:\\.[^"\\]*)*)"\s*\)/g;
    let sm;
    while ((sm = strLitRe.exec(tail)) !== null) {
      const bytes = unescapeLuaBytes(sm[1]);
      if (bytes.length === 1 && bytes[0] >= 32 && bytes[0] <= 126) {
        charTokens.push(String.fromCharCode(bytes[0]));
      }
    }
    if (numConstCount === 0) {
      numConstCount = (tail.match(/=\s*\(\(\d+\)\)/g) || []).length;
    }
  }
  if (charTokens.length > 0 && poolEntries.length === 0) {
    const uniqueChars = Array.from(new Set(charTokens));
    poolEntries.push({
      index: 1,
      value: `VM char map (${uniqueChars.length}): ${uniqueChars.join("")}`,
      kind: "string"
    });
  }
  const junkFillerBytes = markerIdx !== -1 ? markerIdx : Math.max(0, rawCode.length - tail.length);
  const tailLines = [
    "-- PSU Obfuscator v5.0A Anti-Decompiler Shell Detected",
    `-- Header / Decoy Filler: ${junkFillerBytes.toLocaleString()} bytes stripped before VM tail`,
    `-- Recovered VM Tail: ${tail.length.toLocaleString()} bytes`,
    charTokens.length > 0 ? `-- Decoded VM Tail Character Table (${charTokens.length} entries): ${Array.from(
      new Set(charTokens)
    ).map((c) => JSON.stringify(c)).join(", ")}` : "-- Decoded VM Tail Character Table: none",
    `-- Numeric VM Dispatcher / Key Constants Recovered: ${numConstCount}`,
    "-- Note: This PSU v5.0A sample uses a malformed 1 MB anti-decompiler decoy header",
    "-- wrapped around a stripped register-VM tail without an executable user payload.",
    "",
    formatLuaCode(tail.slice(0, 6e3))
  ];
  return {
    poolEntries,
    reconstructedNote: tailLines.join("\n")
  };
}
function extractPsu(rawCode, hint) {
  const head = rawCode.slice(0, 2600);
  const isV5Decoy = /PSU Obfuscator v?5\.0A/i.test(head) && (/return\s*\(\s*function\s*\(\s*\.\.\.\s*\)\s*;\s*_local\b/i.test(head) || rawCode.includes("BASH_1092.id"));
  const isV5Sig = isV5Decoy || /PSU Obfuscator v?5\.0A/i.test(head);
  const isV45Sig = /PSU Obfuscator 4\.5\.A|discord\.gg\/psu|www\.psu\.dev/i.test(head) || /["']PSU\|[0-9A-Za-z]{20,}["']/.test(rawCode.slice(0, 12e3)) && /for\s+[A-Za-z_]\w*\s*,\s*[A-Za-z_]\w*\s+in\s+[A-Za-z_]\w*\([A-Za-z_]\w*\)\s*do\s+local\s+[A-Za-z_]\w*\s*=/.test(
    rawCode
  );
  const forced = hint === "PSU-4.5" || hint === "PSU-5.0";
  if (!isV5Sig && !isV45Sig && !forced) {
    return {
      detected: false,
      version: null,
      isDecoyMalformed: false,
      sandboxCode: rawCode,
      poolEntries: [],
      decodedBytes: null,
      hasAntiTamper: false
    };
  }
  const version = hint === "PSU-5.0" ? "5.0" : hint === "PSU-4.5" ? "4.5" : isV5Sig ? "5.0" : "4.5";
  if (isV5Decoy) {
    const recovered = extractPsuV5DecoyTail(rawCode);
    return {
      detected: true,
      version: "5.0",
      isDecoyMalformed: true,
      sandboxCode: "",
      poolEntries: recovered.poolEntries,
      decodedBytes: null,
      reconstructedNote: recovered.reconstructedNote,
      hasAntiTamper: true
    };
  }
  const patched = preparePsuCode(preprocessLuau(rawCode, true).code);
  const payloadMatch = /["']PSU\|([0-9A-Za-z]+)["']/.exec(rawCode);
  const decodedBytes = payloadMatch ? decodeIronBrewLzw(payloadMatch[1]) : null;
  const poolEntries = extractPsuPool(patched);
  return {
    detected: true,
    version,
    isDecoyMalformed: false,
    sandboxCode: patched,
    poolEntries,
    decodedBytes,
    hasAntiTamper: /pcall\s*\(|line|string\.dump|getfenv/i.test(head) || rawCode.includes(":(%d+):")
  };
}
function isLuraphWatermarkString(s) {
  return /Luraph Obfuscator/i.test(s) || /https?:\/\/lura\.ph/i.test(s) || /memcorrupt/i.test(s);
}
function isLuraphNoiseString(s) {
  if (!s || s.length < 2) return true;
  if (isLuraphWatermarkString(s)) return true;
  if (s.includes("The debug library is required on Luau platforms") || s.includes("LPH_NO_UPVALUES") || s.includes("return setfenv(function(...) return %s(...)") || s.includes("'setfenv' cannot change environment of given object") || s === "error in error handling" || s === "The metatable is locked" || s === ":(%d+)[:]" || s === "=[C]" || s === "[C]" || s === "slnaf") {
    return true;
  }
  if (s.length <= 40 && /[<>=]/.test(s) && !/https?:\/\//i.test(s) && /^[bBhHlLjJTfiIdncxzs<>=!X\d ]+$/.test(s) && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) {
    return true;
  }
  return false;
}
function extractLuraphPayloadStrings(bytes, maxCount = 600) {
  if (!bytes || bytes.length === 0) return [];
  const raw = Buffer.from(bytes).toString("latin1");
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  const urlRe = /https?:\/\/[^\x00-\x20\x7f-\xff"'`<>)]{4,240}/gi;
  let m;
  while ((m = urlRe.exec(raw)) !== null) {
    const u = m[0];
    if (!seen.has(u) && !isLuraphWatermarkString(u)) {
      seen.add(u);
      out.push(u);
      if (out.length >= maxCount) return out;
    }
  }
  const strRe = /[A-Za-z_][A-Za-z0-9_.:/\- ]{2,96}/g;
  while ((m = strRe.exec(raw)) !== null) {
    const s = m[0].trim();
    if (s.length < 3 || seen.has(s) || isLuraphNoiseString(s)) continue;
    if (/^(?:[A-Za-z0-9].){3,}$/.test(s)) {
      let evenSame = true;
      let oddSame = true;
      for (let i = 2; i < s.length; i += 2) {
        if (s[i] !== s[0]) evenSame = false;
        if (i + 1 < s.length && s[i + 1] !== s[1]) oddSame = false;
      }
      if (evenSame || oddSame) continue;
    }
    if (!/[a-z]{2,}/.test(s) && !/^[A-Z][A-Z0-9_]{2,}$/.test(s)) continue;
    seen.add(s);
    out.push(s);
    if (out.length >= maxCount) break;
  }
  return out;
}
function decodeLuraphLzwBytes(bytes) {
  if (!bytes || bytes.length < 4 || bytes.length % 2 !== 0) return null;
  try {
    const baseDict = /* @__PURE__ */ new Map();
    for (let i = 0; i < 256; i++) {
      baseDict.set(i, String.fromCharCode(i));
    }
    const dynDict = /* @__PURE__ */ new Map();
    let b0 = 0;
    let b1 = 1;
    const out = [];
    let prevKey = bytes[0] | bytes[1] << 8;
    const first = baseDict.get(prevKey);
    if (first === void 0) return null;
    out.push(first);
    let totalLen = first.length;
    for (let i = 2; i < bytes.length; i += 2) {
      const k = bytes[i] | bytes[i + 1] << 8;
      const prevStr = baseDict.get(prevKey) ?? dynDict.get(prevKey);
      if (prevStr === void 0) return null;
      const curStr = baseDict.get(k) ?? dynDict.get(k);
      let entry;
      if (curStr !== void 0) {
        out.push(curStr);
        totalLen += curStr.length;
        entry = prevStr + curStr[0];
      } else {
        entry = prevStr + prevStr[0];
        out.push(entry);
        totalLen += entry.length;
      }
      if (totalLen > 12e6) return null;
      if (b0 >= 256) {
        b0 = 0;
        b1++;
        if (b1 >= 256) {
          dynDict.clear();
          b1 = 1;
        }
      }
      dynDict.set(b0 | b1 << 8, entry);
      b0++;
      prevKey = k;
    }
    return out.join("");
  } catch {
    return null;
  }
}
function decodeLuraphLphHex(hexStr) {
  if (!hexStr || hexStr.length < 8 || hexStr.length % 4 !== 0) return null;
  try {
    return decodeLuraphLzwBytes(Buffer.from(hexStr, "hex"));
  } catch {
    return null;
  }
}
function decodeLuraphLegacyRawLzw(rawCode) {
  const head = rawCode.slice(0, 3200);
  if (!/string\.char\s*\([^)]*,\s*0\s*\)/.test(head)) return null;
  const callMatch = /(?:return\s+)?loadstring\s*\(\s*[A-Za-z_]\w*\s*\(\s*(["'])([\s\S]+?)\1\s*\)\s*\)\s*\(\s*\)/.exec(
    rawCode.slice(Math.max(0, head.indexOf("loadstring") - 32))
  );
  if (!callMatch) return null;
  const decodedBytes = unescapeLuaBytes(callMatch[2]);
  const text = decodeLuraphLzwBytes(decodedBytes);
  if (!text || text.length < 60) return null;
  let bad = 0;
  const checkLen = Math.min(text.length, 4e3);
  for (let i = 0; i < checkLen; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 || c > 126) bad++;
  }
  if (bad > checkLen * 0.05) return null;
  return text;
}
function isLikelyPrintableLua(text) {
  if (!text || text.length < 40) return false;
  let bad = 0;
  const checkLen = Math.min(text.length, 4e3);
  for (let i = 0; i < checkLen; i++) {
    const c = text.charCodeAt(i);
    if (c < 32 && c !== 9 && c !== 10 && c !== 13 || c > 126) bad++;
  }
  return bad <= checkLen * 0.05;
}
function decodeLuraphAscii85(raw, littleEndian) {
  const expanded = raw.replace(/z/g, "!!!!!");
  const nChunks = Math.floor(expanded.length / 5);
  const tailLen = expanded.length - nChunks * 5;
  const out = new Uint8Array(nChunks * 4 + tailLen);
  let oi = 0;
  for (let i = 0; i < nChunks * 5; i += 5) {
    const c0 = expanded.charCodeAt(i) - 33;
    const c1 = expanded.charCodeAt(i + 1) - 33;
    const c2 = expanded.charCodeAt(i + 2) - 33;
    const c3 = expanded.charCodeAt(i + 3) - 33;
    const c4 = expanded.charCodeAt(i + 4) - 33;
    if (c0 < 0 || c0 > 84 || c1 < 0 || c1 > 84 || c2 < 0 || c2 > 84 || c3 < 0 || c3 > 84 || c4 < 0 || c4 > 84) {
      return null;
    }
    const v = c4 + c3 * 85 + c2 * 7225 + c1 * 614125 + c0 * 52200625;
    if (v > 4294967295) return null;
    const u = v >>> 0;
    if (littleEndian) {
      out[oi++] = u & 255;
      out[oi++] = u >>> 8 & 255;
      out[oi++] = u >>> 16 & 255;
      out[oi++] = u >>> 24 & 255;
    } else {
      out[oi++] = u >>> 24 & 255;
      out[oi++] = u >>> 16 & 255;
      out[oi++] = u >>> 8 & 255;
      out[oi++] = u & 255;
    }
  }
  for (let t = 0; t < tailLen; t++) {
    out[oi++] = expanded.charCodeAt(nChunks * 5 + t) & 255;
  }
  return out.subarray(0, oi);
}
var LPH_POW2 = [
  1,
  2,
  4,
  8,
  16,
  32,
  64,
  128,
  256,
  512,
  1024,
  2048,
  4096,
  8192,
  16384,
  32768,
  65536,
  131072,
  262144,
  524288,
  1048576,
  2097152,
  4194304,
  8388608,
  16777216,
  33554432,
  67108864,
  134217728,
  268435456,
  536870912,
  1073741824,
  2147483648,
  4294967296
];
var LPH_STATE_MAP = [0, 0, 0, 0, 1, 2, 3, 4, 5, 6, 4, 5];
function decodeLuraphLzmaBytes(input, maxOut = 12e6) {
  if (!input || input.length < 6) return null;
  const inputLen = input.length;
  let pos = 0;
  const readByte = () => pos < inputLen ? input[pos++] : 0;
  let range = 4294967295;
  let code = 0;
  for (let i = 0; i < 5; i++) code = code * 256 + readByte();
  const decodeDirectBits = (numBits) => {
    let result = 0;
    for (let i = numBits; i >= 1; i--) {
      range = Math.floor(range / 2);
      result *= 2;
      if (code >= range) {
        code -= range;
        result += 1;
      }
      if (range <= 16777215) {
        range *= 256;
        code = code * 256 + readByte();
      }
    }
    return result;
  };
  const decodeBit = (probs, idx) => {
    let prob = probs[idx];
    const bound = Math.floor(range / 2048) * prob;
    let bit;
    if (code < bound) {
      range = bound;
      prob += Math.floor((2048 - prob) / 32);
      bit = 0;
    } else {
      range -= bound;
      code -= bound;
      prob -= Math.floor(prob / 32);
      bit = 1;
    }
    probs[idx] = prob;
    if (range <= 16777215) {
      range *= 256;
      code = code * 256 + readByte();
    }
    return bit;
  };
  const decodeBitTree = (probs, numBits, offset) => {
    let m = 1;
    for (let i = 0; i < numBits; i++) {
      m = m * 2 + decodeBit(probs, m);
    }
    return m - offset;
  };
  const decodeRevBitTree = (probs, base, numBits) => {
    let result = 0;
    let m = 1;
    for (let i = 0; i < numBits; i++) {
      const bit = decodeBit(probs, base + m);
      m = m * 2 + bit;
      result += bit * LPH_POW2[i];
    }
    return result;
  };
  const decodeMatchedLit = (probs, matchByte) => {
    let m = 1;
    for (let i = 7; i >= 0; i--) {
      const matchBit = Math.floor(matchByte / LPH_POW2[i]) % 2;
      const bit = decodeBit(probs, m + matchBit * 256 + 256);
      m = m * 2 + bit;
      if (matchBit !== bit) {
        while (m < 256) {
          m = m * 2 + decodeBit(probs, m);
        }
        break;
      }
    }
    return m & 255;
  };
  const mkProbs = (len) => new Uint16Array(len).fill(1024);
  const mkProbs2D = (rows, cols) => {
    const arr = new Array(rows);
    for (let r = 0; r < rows; r++) arr[r] = mkProbs(cols);
    return arr;
  };
  const mkLenDecoder = () => ({
    choice: mkProbs(3),
    // 1-indexed [1],[2]
    low: mkProbs2D(1, 8),
    mid: mkProbs2D(1, 8),
    high: mkProbs(256)
  });
  const decodeLen = (dec) => {
    if (decodeBit(dec.choice, 1) === 0) return decodeBitTree(dec.low[0], 3, 8);
    if (decodeBit(dec.choice, 2) === 0) return 8 + decodeBitTree(dec.mid[0], 3, 8);
    return decodeBitTree(dec.high, 8, 256) + 16;
  };
  const litProbs = mkProbs2D(8, 768);
  const isMatch = mkProbs(12);
  const isRep = mkProbs(12);
  const isRepG0 = mkProbs(12);
  const isRepG1 = mkProbs(12);
  const isRepG2 = mkProbs(12);
  const isRep0Long = mkProbs(12);
  const posSlot = mkProbs2D(4, 64);
  const posDecoders = mkProbs(115);
  const posAlign = mkProbs(16);
  const lenDec = mkLenDecoder();
  const repLenDec = mkLenDecoder();
  let outCap = Math.min(maxOut, Math.max(262144, inputLen * 4));
  let out = new Uint8Array(outCap + 1);
  let d = 0;
  let state = 0;
  let rep0 = 0;
  let rep1 = 0;
  let rep2 = 0;
  let rep3 = 0;
  let iter = 0;
  const maxIter = maxOut * 2 + 1e4;
  while (pos <= inputLen && iter++ < maxIter) {
    if (decodeBit(isMatch, state) === 0) {
      const prev = out[d];
      const lp = litProbs[prev >>> 5];
      d++;
      if (d > maxOut) return null;
      if (d > outCap) {
        const nextCap = Math.min(maxOut, outCap * 2);
        const grown = new Uint8Array(nextCap + 1);
        grown.set(out);
        out = grown;
        outCap = nextCap;
      }
      out[d] = state < 7 ? decodeBitTree(lp, 8, 256) : decodeMatchedLit(lp, d - rep0 - 1 >= 0 ? out[d - rep0 - 1] : 0);
      state = LPH_STATE_MAP[state];
    } else {
      let len = 0;
      if (decodeBit(isRep, state) !== 0) {
        if (decodeBit(isRepG0, state) === 0) {
          if (decodeBit(isRep0Long, state) === 0) {
            state = state < 7 ? 9 : 11;
            len = 1;
          }
        } else {
          let dist;
          if (decodeBit(isRepG1, state) === 0) {
            dist = rep1;
          } else {
            if (decodeBit(isRepG2, state) === 0) {
              dist = rep2;
            } else {
              dist = rep3;
              rep3 = rep2;
            }
            rep2 = rep1;
          }
          rep1 = rep0;
          rep0 = dist;
        }
        if (len === 0) {
          state = state < 7 ? 8 : 11;
          len = 2 + decodeLen(repLenDec);
        }
      } else {
        rep3 = rep2;
        rep2 = rep1;
        rep1 = rep0;
        len = 2 + decodeLen(lenDec);
        const slotCtx = len - 2 >= 4 ? 3 : len - 2;
        rep0 = decodeBitTree(posSlot[slotCtx], 6, 64);
        if (rep0 >= 4) {
          const slot = rep0;
          const numDirectBits = Math.floor(slot / 2) - 1;
          rep0 = (2 + slot % 2) * LPH_POW2[numDirectBits];
          if (slot < 14) {
            rep0 += decodeRevBitTree(posDecoders, rep0 - slot, numDirectBits);
          } else {
            rep0 += decodeDirectBits(numDirectBits - 4) * 16 + decodeRevBitTree(posAlign, 0, 4);
            if (rep0 === 4294967295) {
              return len === 2 ? out.subarray(1, d + 1) : null;
            }
          }
        }
        state = state < 7 ? 7 : 10;
        if (rep0 >= d) return null;
      }
      const end = d + len;
      if (end > maxOut) return null;
      if (end > outCap) {
        let nextCap = outCap;
        while (nextCap < end) nextCap = Math.min(maxOut, nextCap * 2);
        const grown = new Uint8Array(nextCap + 1);
        grown.set(out);
        out = grown;
        outCap = nextCap;
      }
      for (let k = d + 1; k <= end; k++) {
        out[k] = out[k - rep0 - 1];
      }
      d = end;
    }
  }
  return null;
}
function decodeLuraphLzmaStage1(rawCode) {
  const head = rawCode.slice(0, 4e3);
  const tail = rawCode.slice(-4500);
  const shell = head + "\n" + tail;
  const looksLikeLzmaShell = shell.includes("1024.0") && shell.includes("0x300") && shell.includes("115.0") && shell.includes("0x00FFFFFF");
  if (!looksLikeLzmaShell) return null;
  const blobRe = /\[(=*)\[(LPH[\s\S]{500,}?)\]\1\]/g;
  const blobs = [];
  let m;
  while ((m = blobRe.exec(rawCode)) !== null) {
    blobs.push(m[2].slice(4));
    if (blobs.length >= 2) break;
  }
  if (blobs.length === 0) return null;
  const preferLE = shell.includes("<I4") && !shell.includes(">I4");
  const order = preferLE ? [true, false] : [false, true];
  for (const le of order) {
    const a85Vm = decodeLuraphAscii85(blobs[0], le);
    if (!a85Vm) continue;
    const vmBytes = decodeLuraphLzmaBytes(a85Vm);
    if (!vmBytes || vmBytes.length < 60) continue;
    const vmCode = Buffer.from(vmBytes).toString("latin1");
    if (!isLikelyPrintableLua(vmCode)) continue;
    let dataBytes = null;
    if (blobs.length >= 2) {
      const a85Data = decodeLuraphAscii85(blobs[1], le);
      if (!a85Data) continue;
      dataBytes = decodeLuraphLzmaBytes(a85Data);
      if (!dataBytes || dataBytes.length === 0) continue;
    }
    return { vmCode, dataBytes };
  }
  return null;
}
function restoreLuraphHeaderNewline(source) {
  const m = /^(\s*--[ \t]*This file was protected using Luraph Obfuscator v[\d.]+[ \t]*\[https?:\/\/lura\.ph\/?\])/i.exec(source);
  if (m && m[1].length < source.length && source[m[1].length] !== "\n" && source[m[1].length] !== "\r") {
    return `${m[1]}
${source.slice(m[1].length).replace(/^[ \t]+/, "")}`;
  }
  return source;
}
function extractLuraph(rawInput, hint) {
  const rawCode = restoreLuraphHeaderNewline(rawInput);
  const head = rawCode.slice(0, 4096);
  const tail = rawCode.slice(-3e3);
  const bannerMatch = /Luraph Obfuscator\s+(v?\d+(?:\.\d+)*)/i.exec(head);
  const hasLuraUrl = /https?:\/\/lura\.ph/i.test(head);
  const hasLphHexMatch = /(["'])LPH\|([0-9A-Fa-f]{20,})\1/.exec(rawCode);
  const hasLphAscii85 = /(["'])LPH~[^"']{16,}\1/.test(rawCode.slice(0, 2e5));
  const hasV15Struct = /^\s*(?:--[^\n]*\n\s*)*return\s+setmetatable\s*\(\s*\{/.test(head) && (/\[\d+\]\s*=\s*(?:bit32|buffer|string|table|math)\.\w+/.test(head) || /\bLPH/.test(rawCode.slice(0, 2e5)));
  const hasV14Struct = /^\s*(?:--[^\n]*\n\s*)*return\s*\(\s*\{[A-Za-z_]\w*\s*=\s*function\s*\(/.test(head) && /\}\s*\)\s*:\s*[A-Za-z_]\w*\s*\(\s*\)\s*\(\s*\.\.\.\s*\)/.test(tail);
  const hasV13Struct = /^\s*(?:--[^\n]*\n\s*)*return\s*\(\s*function\s*\(\s*(?:[A-Za-z_]\w*,){15,}/.test(head) && /\bwhile\s+(?:0[bB][01_]+|true|0[xX][0-9a-fA-F_]+|\d+)\s+do\b/.test(head);
  const hasLegacyVmStruct = /\*16777216\s*\+\s*[\s\S]{0,120}\*65536\s*\+\s*[\s\S]{0,120}\*256\b/.test(head) || /string\.char\s*\([^)]*,\s*0\s*\)/.test(head) && (Boolean(hasLphHexMatch) || /loadstring\s*\(/.test(head));
  const detected = hint === "Luraph" || Boolean(bannerMatch) || hasLuraUrl || Boolean(hasLphHexMatch) || hasLphAscii85 || hasV15Struct || hasV14Struct || hasV13Struct || hasLegacyVmStruct;
  if (!detected) {
    return {
      detected: false,
      version: null,
      tier: null,
      sandboxCode: rawCode,
      poolEntries: [],
      hasCff: false,
      hasAscii85: false,
      hasLphHex: false,
      hasBuffer: false,
      hasAntiTamper: false
    };
  }
  let version = bannerMatch ? bannerMatch[1] : null;
  if (version && !version.startsWith("v")) version = `v${version}`;
  let tier = "v14";
  if (version) {
    const major = parseInt(version.slice(1).split(".")[0] || "14", 10);
    if (major >= 15) tier = "v15";
    else if (major === 14) tier = "v14";
    else if (major === 13) tier = "v13";
    else tier = "legacy";
  } else if (hasV15Struct) {
    tier = "v15";
    version = "v15.x";
  } else if (hasV14Struct) {
    tier = "v14";
    version = "v14.x";
  } else if (hasV13Struct) {
    tier = "v13";
    version = "v13.x";
  } else {
    tier = "legacy";
    version = hasLphHexMatch ? "v10\u2013v11" : "v1\u2013v12";
  }
  let targetCode = rawCode;
  let lphDataBytes = null;
  const poolEntries = [];
  let hasLphHex = false;
  const decompressed = hasLphHexMatch ? decodeLuraphLphHex(hasLphHexMatch[2]) : decodeLuraphLegacyRawLzw(rawCode);
  if (decompressed && decompressed.length > 40) {
    hasLphHex = Boolean(hasLphHexMatch);
    targetCode = decompressed;
    const seen = /* @__PURE__ */ new Set();
    let idx = 1;
    const strRe = /"([^"\\]{2,160})"|'([^'\\]{2,160})'/g;
    let m;
    while ((m = strRe.exec(decompressed)) !== null) {
      const s = m[1] || m[2] || "";
      if (s && !seen.has(s) && !isLuraphWatermarkString(s) && (/https?:\/\//i.test(s) || KNOWN_LUA_APIS.has(s) || /^[A-Za-z_][A-Za-z0-9_ .-]{2,}$/.test(s))) {
        seen.add(s);
        poolEntries.push(classifyConstant(idx++, s, false));
        if (poolEntries.length >= 250) break;
      }
    }
  } else {
    const lzmaStage1 = decodeLuraphLzmaStage1(rawCode);
    if (lzmaStage1) {
      lphDataBytes = lzmaStage1.dataBytes;
      targetCode = lzmaStage1.vmCode;
    }
  }
  let prepped = preprocessLuau(targetCode, true).code;
  if (lphDataBytes && lphDataBytes.length > 0) {
    prepped = `return (function(...)
${prepped}
end)(buffer.fromstring(__LPH_DATA))`;
  }
  return {
    detected: true,
    version,
    tier,
    sandboxCode: prepped,
    lphDataBytes,
    poolEntries,
    hasCff: tier !== "legacy" || /\bwhile\s+(?:0[bB][01_]+|true|0[xX][0-9a-fA-F_]+)\s+do\b/.test(rawCode.slice(0, 12e3)),
    hasAscii85: hasLphAscii85 || rawCode.includes("!!!!!"),
    hasLphHex,
    hasBuffer: /\bbuffer\b|readf32|fromstring/.test(rawCode.slice(0, 3e4)),
    hasAntiTamper: /pcall\s*\(|string\.dump|getfenv|setfenv|debug\.(getinfo|info)|31623|0x1B,\s*0x4C/i.test(
      rawCode.slice(0, 3e4)
    )
  };
}
function emptyEnvDump() {
  return { globalsRead: [], globalsWritten: [], eventLog: [], outputLines: [] };
}
function runSandboxedExtraction(code, ib2Bytes, opts) {
  const L = lauxlib2.luaL_newstate();
  lualib.luaL_openlibs(L);
  installFastBit32(L);
  installFastPackUnpack(L);
  installFastBuffer(L);
  installRealFenv(L);
  installSandboxControls(L);
  installFastLuauLibs(L);
  if (ib2Bytes && ib2Bytes.length > 0) {
    lua2.lua_pushlstring(L, ib2Bytes, ib2Bytes.length);
    lua2.lua_setglobal(L, to_luastring2("__IB2_DECODED"));
  }
  if (opts?.lphDataBytes && opts.lphDataBytes.length > 0) {
    lua2.lua_pushlstring(L, opts.lphDataBytes, opts.lphDataBytes.length);
    lua2.lua_setglobal(L, to_luastring2("__LPH_DATA"));
  }
  lua2.lua_pushjsfunction(L, (state) => {
    const rawBytes = lauxlib2.luaL_checkstring(state, 1);
    const decoded = safeLuaBytesToString(rawBytes);
    if (decoded.isBinary) {
      lua2.lua_pushlstring(state, rawBytes, rawBytes.length);
      return 1;
    }
    const prepped = preprocessLuau(decoded.text, true).code;
    lua2.lua_pushstring(state, to_luastring2(prepped));
    return 1;
  });
  lua2.lua_setglobal(L, to_luastring2("__PREP_LUA_SANDBOX"));
  lua2.lua_pushjsfunction(L, (state) => {
    lua2.lua_newuserdata(state, 0);
    if (lua2.lua_gettop(state) >= 1 && lua2.lua_type(state, 1) === lua2.LUA_TTABLE) {
      lua2.lua_pushvalue(state, 1);
      lua2.lua_setmetatable(state, -2);
    }
    return 1;
  });
  lua2.lua_setglobal(L, to_luastring2("__NEW_UD_WITH_MT"));
  const zstdOutputs = [];
  let zstdDecompressedBytes = 0;
  lua2.lua_pushjsfunction(L, (state) => {
    try {
      const rawBytes = lauxlib2.luaL_checkstring(state, 1);
      const out = zlib.zstdDecompressSync(Buffer.from(rawBytes), {
        maxOutputLength: 16 * 1024 * 1024
      });
      if (zstdOutputs.length < 4 && out.length > 0) {
        zstdOutputs.push(new Uint8Array(out));
        zstdDecompressedBytes += out.length;
      }
      lua2.lua_pushlstring(state, out, out.length);
      return 1;
    } catch (err) {
      lua2.lua_pushnil(state);
      lua2.lua_pushstring(state, to_luastring2(err?.message || "Zstd decompress failed"));
      return 2;
    }
  });
  lua2.lua_setglobal(L, to_luastring2("__ZSTD_DECOMPRESS"));
  lua2.lua_pushjsfunction(L, (state) => {
    try {
      const rawBytes = lauxlib2.luaL_checkstring(state, 1);
      const out = zlib.zstdCompressSync(Buffer.from(rawBytes));
      lua2.lua_pushlstring(state, out, out.length);
      return 1;
    } catch (err) {
      lua2.lua_pushnil(state);
      lua2.lua_pushstring(state, to_luastring2(err?.message || "Zstd compress failed"));
      return 2;
    }
  });
  lua2.lua_setglobal(L, to_luastring2("__ZSTD_COMPRESS"));
  lua2.lua_pushjsfunction(L, (state) => {
    try {
      const rawBytes = lauxlib2.luaL_checkstring(state, 1);
      const normalized = Buffer.from(rawBytes).toString("utf8").normalize("NFC");
      lua2.lua_pushstring(state, to_luastring2(normalized));
      return 1;
    } catch {
      lua2.lua_pushvalue(state, 1);
      return 1;
    }
  });
  lua2.lua_setglobal(L, to_luastring2("__UTF8_NFC"));
  lua2.lua_pushjsfunction(L, (state) => {
    try {
      const rawBytes = lauxlib2.luaL_checkstring(state, 1);
      const normalized = Buffer.from(rawBytes).toString("utf8").normalize("NFD");
      lua2.lua_pushstring(state, to_luastring2(normalized));
      return 1;
    } catch {
      lua2.lua_pushvalue(state, 1);
      return 1;
    }
  });
  lua2.lua_setglobal(L, to_luastring2("__UTF8_NFD"));
  const prelude = `
    local __loadDepth = 0
    local __strings = {}
    local __seenStr = {}
    local __calls = {}
    local __callCounts = {}
    local __callbacks = {}
    local __seenCallbacks = {}
    local __virtualClock = 1000.0
    local __aliasCounts = {}
    local __inCallback = false
    local __cbCalls = nil
    local __cbCallCounts = nil
    local __nestedDepth = 0
    local __builtins = {}
    local __vfs = {}
    local __waitCount = 0
    local __lastWaitTickByProp = {}
    local __waitPollCountByProp = {}
    local __envReadOrder = {}
    local __envReads = {}
    local __envReadKinds = {}
    local __envWrites = {}
    local __envLog = {}
    local __envLineCounts = {}
    local __seenProxyReads = {}

    local function __recEnv(tag, detail)
      if #__envLog < 650 then
        local prefix = __inCallback and "  [" or "["
        local line = prefix .. tag .. "] " .. detail
        local cnt = (__envLineCounts[line] or 0) + 1
        __envLineCounts[line] = cnt
        if cnt <= 3 then
          table.insert(__envLog, line)
        end
      end
    end

    local function __reg(fn)
      if type(fn) == "function" then
        __builtins[fn] = true
      end
      return fn
    end

    local function __recStr(s)
      if type(s) == "string" and #s >= 2 and #s <= 1024 and not __seenStr[s] then
        local printable = true
        for i = 1, #s do
          local b = string.byte(s, i)
          if (b < 32 and b ~= 9 and b ~= 10 and b ~= 13) or b > 126 then
            printable = false
            break
          end
        end
        if printable then
          __seenStr[s] = true
          table.insert(__strings, s)
        end
      end
    end

    local __emptyPrintStreak = 0

    local function __recCall(line)
      if line ~= 'print("")' and line ~= 'print()' then
        __emptyPrintStreak = 0
      end
      if __inCallback and __cbCalls then
        if #__cbCalls < 350 then
          local isStruct = line == "end)" or line:match("^task%.%a+%(function%(") ~= nil
          local c = (__cbCallCounts[line] or 0) + 1
          __cbCallCounts[line] = c
          if isStruct or c <= 10 then
            table.insert(__cbCalls, line)
          end
        end
        return
      end
      if #__calls < 1200 then
        local c = (__callCounts[line] or 0) + 1
        __callCounts[line] = c
        if c <= 4 then
          table.insert(__calls, line)
        end
      end
    end

    local _orig_concat = table.concat
    local _orig_dump = string.dump
    local __DISABLE_DUMP = ${opts?.disableStringDump ? "true" : "false"}
    if __DISABLE_DUMP then
      string.dump = nil
    end
    local _orig_getinfo = debug.getinfo
    local _orig_traceback = debug.traceback
    local _orig_error = error
    local _orig_pcall = pcall
    local _orig_xpcall = xpcall

    local function __toJson(v, d)
      d = d or 0
      if d > 4 then return "null" end
      local tv = type(v)
      if tv == "string" then
        local esc = v:gsub('\\\\', '\\\\\\\\'):gsub('"', '\\\\"'):gsub('\\n', '\\\\n'):gsub('\\r', '\\\\r'):gsub('\\t', '\\\\t')
        return '"' .. esc .. '"'
      elseif tv == "number" or tv == "boolean" then
        return tostring(v)
      elseif tv == "table" then
        local mt = getmetatable(v)
        if mt and mt.__proxy_name then
          return __toJson(mt.__proxy_name, d + 1)
        end
        local isArr = true
        local n = #v
        local cnt = 0
        for k in pairs(v) do
          cnt = cnt + 1
          if type(k) ~= "number" or k < 1 or k > n or k % 1 ~= 0 then
            isArr = false
            break
          end
        end
        local parts = {}
        if isArr and cnt > 0 then
          for idx = 1, math.min(n, 30) do
            table.insert(parts, __toJson(v[idx], d + 1))
          end
          return "[" .. _orig_concat(parts, ",") .. "]"
        else
          local idx = 0
          for k, val in pairs(v) do
            idx = idx + 1
            if idx > 30 then break end
            table.insert(parts, __toJson(tostring(k), d + 1) .. ":" .. __toJson(val, d + 1))
          end
          return "{" .. _orig_concat(parts, ",") .. "}"
        end
      end
      return "null"
    end

    local _orig_tinsert = table.insert
    local _orig_tremove = table.remove
    local _orig_tunpack = table.unpack or unpack
    local _orig_tmove = table.move
    local _orig_select = select
    local _orig_tonumber = tonumber
    local _orig_mrandom = math.random

    local function __toInt(v)
      if type(v) ~= "number" then return v end
      if v ~= v then return 0 end
      if v >= 2147483647 then return 2147483647 end
      if v <= -2147483648 then return -2147483648 end
      return v >= 0 and math.floor(v) or math.ceil(v)
    end

    local function __toIntOpt(v, defVal)
      if v == nil then return defVal end
      return __toInt(v)
    end

    local wrappedTable = setmetatable({
      concat = __reg(function(t, sep, i, j)
        local res = _orig_concat(t, sep, __toInt(i), __toInt(j))
        __recStr(res)
        return res
      end),
      insert = __reg(function(t, ...)
        local argc = _orig_select("#", ...)
        if argc == 1 then
          return _orig_tinsert(t, (...))
        end
        local pos, val = ...
        return _orig_tinsert(t, __toInt(pos), val)
      end),
      remove = __reg(function(t, pos)
        if pos == nil then return _orig_tremove(t) end
        return _orig_tremove(t, __toInt(pos))
      end),
      unpack = __reg(__FAST_LUAU_LIBS.unpack),
      move = _orig_tmove and __reg(function(a1, f, e, t, a2)
        if a2 == nil then
          return _orig_tmove(a1, __toInt(f), __toInt(e), __toInt(t))
        end
        return _orig_tmove(a1, __toInt(f), __toInt(e), __toInt(t), a2)
      end) or nil,
      find = __reg(function(t, val, init)
        if type(t) ~= "table" then return nil end
        for idx = (__toInt(init) or 1), #t do
          if t[idx] == val then return idx end
        end
        return nil
      end),
      create = __reg(function(n, v)
        local t = {}
        local count = math.min(__toInt(n) or 0, 250000)
        if v ~= nil and count > 0 then
          for idx = 1, count do t[idx] = v end
        end
        return t
      end),
      clear = __reg(function(t)
        if type(t) == "table" then
          for k in pairs(t) do t[k] = nil end
        end
      end),
      clone = __reg(function(t)
        local c = {}
        if type(t) == "table" then
          for k, v in pairs(t) do c[k] = v end
        end
        return c
      end),
      freeze = __reg(function(t) return t end),
      isfrozen = __reg(function() return false end),
      getn = __reg(function(t) return type(t) == "table" and #t or 0 end),
      foreach = __reg(function(t, fn)
        if type(t) == "table" and type(fn) == "function" then
          for k, v in pairs(t) do
            local r = fn(k, v)
            if r ~= nil then return r end
          end
        end
      end),
      foreachi = __reg(function(t, fn)
        if type(t) == "table" and type(fn) == "function" then
          for i = 1, #t do
            local r = fn(i, t[i])
            if r ~= nil then return r end
          end
        end
      end),
      maxn = __reg(function(t)
        local m = 0
        if type(t) == "table" then
          for k in pairs(t) do
            if type(k) == "number" and k > m then m = k end
          end
        end
        return m
      end),
    }, { __index = table })

    local wrappedMath = setmetatable({
      clamp = __reg(function(x, mn, mx)
        if x < mn then return mn end
        if x > mx then return mx end
        return x
      end),
      round = __reg(function(x) return math.floor(x + 0.5) end),
      sign = __reg(function(x) return x > 0 and 1 or (x < 0 and -1 or 0) end),
      noise = __reg(function(x, y, z) return 0.5 end),
      mod = math.fmod,
      random = __reg(function(m, n)
        if m == nil then return _orig_mrandom() end
        if n == nil then return _orig_mrandom(__toInt(m)) end
        return _orig_mrandom(__toInt(m), __toInt(n))
      end),
      ldexp = __reg(function(x, exp) return (x or 0) * (2 ^ (exp or 0)) end),
      frexp = __reg(function(x)
        if not x or x == 0 then return 0, 0 end
        local e = math.floor(math.log(math.abs(x)) / math.log(2)) + 1
        return x / (2 ^ e), e
      end),
    }, { __index = math })

    local real_bit32 = {}
    for k, fn in pairs(__FAST_BIT32) do
      real_bit32[k] = __reg(fn)
    end

    local KNOWN_PROXY_GLOBALS = {
      game=true, workspace=true, Workspace=true, script=true, plugin=true,
      shared=true, Instance=true, Vector3=true, Vector2=true, CFrame=true,
      Vector2int16=true, Vector3int16=true, Region3int16=true, Content=true,
      Color3=true, BrickColor=true, UDim=true, UDim2=true, Rect=true,
      Enum=true, Font=true, Faces=true, Axes=true, PhysicalProperties=true,
      RaycastParams=true, OverlapParams=true, PathWaypoint=true, DateTime=true,
      Path2DControlPoint=true, FloatCurveKey=true, RotationCurveKey=true,
      CatalogSearchParams=true, TeleportOptions=true, DockWidgetPluginGuiInfo=true,
      EditableImage=true, EditableMesh=true, SecurityCapabilities=true,
      Random=true, SharedTable=true, TweenInfo=true, Ray=true, Region3=true,
      NumberRange=true, NumberSequence=true, NumberSequenceKeypoint=true,
      ColorSequence=true, ColorSequenceKeypoint=true, HttpService=true,
      Drawing=true, UserSettings=true, settings=true, WebSocket=true,
      ESX=true, QBCore=true, MySQL=true, Citizen=true, TriggerEvent=true,
      TriggerServerEvent=true, TriggerClientEvent=true, RegisterNetEvent=true,
      RegisterServerEvent=true, AddEventHandler=true, CreateThread=true,
      Config=true, Locales=true, exports=true, GetPlayerFromId=true,
      GetPlayerIdentifiers=true, PerformHttpRequest=true,
    }

    local VALUE_NAMESPACES = {
      Color3=true, UDim=true, UDim2=true, Font=true, Vector2=true, Vector3=true,
      CFrame=true, TweenInfo=true, Rect=true, NumberRange=true, BrickColor=true,
      NumberSequence=true, NumberSequenceKeypoint=true, Path2DControlPoint=true,
      ColorSequence=true, ColorSequenceKeypoint=true, Ray=true, Region3=true,
      FloatCurveKey=true, RotationCurveKey=true, Vector2int16=true, Vector3int16=true,
    }

    local function toIdent(raw, fallback)
      local clean = tostring(raw or ""):gsub("[^%w_]", "")
      if clean == "" or not clean:match("^[%a_]") then
        clean = fallback or "obj"
      end
      if #clean > 18 then
        clean = clean:sub(1, 18)
      end
      return clean
    end

    local function uniqueAlias(base)
      local n = (__aliasCounts[base] or 0) + 1
      __aliasCounts[base] = n
      if n == 1 then return base end
      return base .. tostring(n)
    end

    local __proxyNames = setmetatable({}, { __mode = "k" })
    local __instKinds = setmetatable({}, { __mode = "k" })
    local __vec3Vals = setmetatable({}, { __mode = "k" })
    local __cframePos = setmetatable({}, { __mode = "k" })
    local __proxyProps = setmetatable({}, { __mode = "k" })
    local function __getProxyName(v)
      if v == nil then return nil end
      local n = __proxyNames[v]
      if n then return n end
      if type(v) == "table" then
        local mt = getmetatable(v)
        if type(mt) == "table" and mt.__proxy_name then return mt.__proxy_name end
      end
      return nil
    end

    local function fmtArg(a, depth)
      depth = depth or 0
      if depth > 3 then return "{...}" end
      local ta = type(a)
      if ta == "string" then
        __recStr(a)
        return string.format("%q", #a > 240 and (a:sub(1, 240) .. "...") or a)
      elseif ta == "number" or ta == "boolean" or ta == "nil" then
        return tostring(a)
      elseif ta == "function" then
        if not __inCallback and not __seenCallbacks[a] then
          __seenCallbacks[a] = true
          local id = #__callbacks + 1
          __callbacks[id] = a
          return "__CB_" .. tostring(id) .. "__"
        elseif __seenCallbacks[a] then
          for id, fn in ipairs(__callbacks) do
            if fn == a then return "__CB_" .. tostring(id) .. "__" end
          end
        end
        return "function() end"
      elseif ta == "table" then
        local mt = getmetatable(a)
        if mt and mt.__proxy_name then return mt.__proxy_name end
        local isArr = true
        local n = #a
        local count = 0
        for k in pairs(a) do
          count = count + 1
          if type(k) ~= "number" or k < 1 or k > n or k % 1 ~= 0 then
            isArr = false
            break
          end
        end
        local out = {}
        if isArr and count > 0 then
          for idx = 1, math.min(count, 20) do
            table.insert(out, fmtArg(a[idx], depth + 1))
          end
          if count > 20 then table.insert(out, "...") end
        else
          local idx = 0
          for k, v in pairs(a) do
            idx = idx + 1
            if idx > 20 then table.insert(out, "..."); break end
            local ks = (type(k) == "string" and k:match("^[%a_][%w_]*$")) and k or ("[" .. fmtArg(k, depth + 1) .. "]")
            table.insert(out, ks .. " = " .. fmtArg(v, depth + 1))
          end
        end
        return "{" .. _orig_concat(out, ", ") .. "}"
      elseif ta == "userdata" then
        local pn = __proxyNames[a]
        if pn then return pn end
        return tostring(a)
      else
        return tostring(a)
      end
    end

    local function makeProxy(name, depth)
      depth = depth or 0
      local p = {}
      local mt = {
        __index = function(_, k)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local ks = tostring(k)
          __recStr(ks)
          local full = name .. "." .. ks
          local seenIdx = (__seenProxyReads[full] or 0) + 1
          __seenProxyReads[full] = seenIdx
          if seenIdx <= 2 and depth <= 10 then
            __recEnv("INDEX", full)
          end
          local v3 = __vec3Vals[p]
          if v3 then
            if ks == "X" or ks == "x" then return v3.x end
            if ks == "Y" or ks == "y" then return v3.y end
            if ks == "Z" or ks == "z" then return v3.z end
            if ks == "Magnitude" then return math.sqrt(v3.x * v3.x + v3.y * v3.y + v3.z * v3.z) end
          end
          local cf = __cframePos[p]
          if cf then
            if ks == "X" or ks == "x" then return cf.x end
            if ks == "Y" or ks == "y" then return cf.y end
            if ks == "Z" or ks == "z" then return cf.z end
            if ks == "Position" then return cf end
          end
          local savedProps = __proxyProps[p]
          if savedProps and savedProps[ks] ~= nil then
            return savedProps[ks]
          end
          if ks == "Value" or ks == "Size" or ks == "Magnitude" or ks == "Health" or ks == "MaxHealth" or ks == "WalkSpeed" or ks == "JumpPower" then
            return 16
          end
          if ks == "UserId" then return 123456789 end
          if ks == "PlaceId" or ks == "GameId" then return 1234567890 end
          if ks == "Name" or ks == "DisplayName" or ks == "Text" or ks == "JobId" then
            return name .. "." .. ks
          end
          if ks == "Visible" or ks == "Enabled" or ks == "Active" or ks == "Parent" or ks == "Disabled" then
            local fullKey = name .. "." .. ks
            if __lastWaitTickByProp[fullKey] ~= __waitCount then
              __lastWaitTickByProp[fullKey] = __waitCount
              __waitPollCountByProp[fullKey] = (__waitPollCountByProp[fullKey] or 0) + 1
            end
            if (__waitPollCountByProp[fullKey] or 0) >= 3 and __waitCount >= 2 then
              if ks == "Parent" then return nil end
              if ks == "Disabled" then return true end
              return false
            end
            if ks == "Visible" or ks == "Enabled" or ks == "Active" then return true end
            if ks == "Disabled" then return false end
          end
          if depth > 14 then return nil end
          return makeProxy(full, depth + 1)
        end,
        __newindex = function(self, k, v)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local ks = tostring(k)
          if ks == "Size" or ks == "CFrame" or ks == "Position" or ks == "IncludeInstances" or ks == "FilterDescendantsInstances" then
            local sp = __proxyProps[self]
            if not sp then sp = {}; __proxyProps[self] = sp end
            sp[ks] = v
          end
          local vStr = fmtArg(v, 0)
          __recEnv("NEWINDEX", name .. "." .. ks .. " = " .. vStr)
          __recCall(name .. "." .. ks .. " = " .. vStr)
        end,
        __call = function(self, ...)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local args = {...}
          local startIdx = 1
          local displayCall = name
          local method = name
          if args[1] ~= nil then
            local pName = __getProxyName(args[1])
            if pName and name:sub(1, #pName + 1) == (pName .. ".") then
              method = name:sub(#pName + 2)
              displayCall = pName .. ":" .. method
              startIdx = 2
            end
          end
          local parts = {}
          for i = startIdx, select("#", ...) do
            table.insert(parts, fmtArg(select(i, ...), 0))
          end
          local callExpr = displayCall .. "(" .. _orig_concat(parts, ", ") .. ")"

          -- Inline pure Roblox value constructors directly as expressions without duplicate statements
          local ns = displayCall:match("^([%a_][%w_]*)%.")
          if ns and VALUE_NAMESPACES[ns] then
            __recEnv("CALL", callExpr)
            if depth > 14 then return nil end
            local vp = makeProxy(callExpr, depth + 1)
            if displayCall == "Vector3.new" then
              local vx = tonumber(args[startIdx]) or 0
              local vy = tonumber(args[startIdx + 1]) or 0
              local vz = tonumber(args[startIdx + 2]) or 0
              __vec3Vals[vp] = { x = vx, y = vy, z = vz, X = vx, Y = vy, Z = vz }
            elseif displayCall == "CFrame.new" then
              local a1 = args[startIdx]
              local cx, cy, cz = 0, 0, 0
              if type(a1) == "table" and __vec3Vals[a1] then
                cx, cy, cz = __vec3Vals[a1].x, __vec3Vals[a1].y, __vec3Vals[a1].z
              else
                cx = tonumber(args[startIdx]) or 0
                cy = tonumber(args[startIdx + 1]) or 0
                cz = tonumber(args[startIdx + 2]) or 0
              end
              __cframePos[vp] = { x = cx, y = cy, z = cz, X = cx, Y = cy, Z = cz }
            end
            return vp
          end

          if method == "JSONEncode" then
            local jsonStr = __toJson(args[startIdx], 0)
            __recStr(jsonStr)
            __recEnv("CALL", callExpr)
            __recCall(callExpr)
            return jsonStr
          end

          if method == "IsLoaded" then
            __recEnv("CALL", callExpr)
            __recCall(callExpr)
            return true
          end
          if method == "IsStudio" then
            return false
          end

          if method == "JSONDecode" then
            __recEnv("CALL", callExpr)
            __recCall(callExpr)
            return {
              valid = true,
              success = true,
              authenticated = true,
              ok = true,
              message = "OK",
              code = 0,
              status = "ok",
            }
          end

          if method == "GetChildren" or method == "getChildren" or method == "children"
            or method == "GetDescendants" or method == "getDescendants"
            or method == "GetPlayers" or method == "getPlayers" then
            __recEnv("CALL", callExpr)
            __recCall(callExpr)
            return { makeProxy(displayCall .. "[1]", depth + 1) }
          end

          if method == "Raycast" then
            __recEnv("CALL", callExpr)
            __recCall(callExpr)
            local origin = args[startIdx]
            local dir = args[startIdx + 1]
            local rparams = args[startIdx + 2]
            local ov = origin and __vec3Vals[origin] or nil
            local dv = dir and __vec3Vals[dir] or nil
            local rpProps = rparams and __proxyProps[rparams] or nil
            local inc = rpProps and (rpProps.IncludeInstances or rpProps.FilterDescendantsInstances) or nil
            if ov and dv and type(inc) == "table" and #inc > 0 then
              local bestT, bestHit, bestInst, bestNorm = nil, nil, nil, nil
              for _, part in ipairs(inc) do
                local pp = __proxyProps[part]
                if pp then
                  local ps = (pp.Size and __vec3Vals[pp.Size]) or { x = 4, y = 1, z = 2 }
                  local pc = (pp.CFrame and __cframePos[pp.CFrame]) or (pp.Position and __vec3Vals[pp.Position]) or { x = 0, y = 0, z = 0 }
                  local hx, hy, hz = ps.x / 2, ps.y / 2, ps.z / 2
                  local tmin, tmax = -1e12, 1e12
                  local nx, ny, nz = 0, 0, 0
                  local function slab(o, d, minB, maxB, ax)
                    if math.abs(d) < 1e-9 then return o >= minB and o <= maxB end
                    local t1, t2 = (minB - o) / d, (maxB - o) / d
                    local sgn = -1
                    if t1 > t2 then t1, t2 = t2, t1; sgn = 1 end
                    if t1 > tmin then
                      tmin = t1
                      nx, ny, nz = (ax == 1 and sgn or 0), (ax == 2 and sgn or 0), (ax == 3 and sgn or 0)
                    end
                    if t2 < tmax then tmax = t2 end
                    return tmin <= tmax
                  end
                  if slab(ov.x, dv.x, pc.x - hx, pc.x + hx, 1)
                    and slab(ov.y, dv.y, pc.y - hy, pc.y + hy, 2)
                    and slab(ov.z, dv.z, pc.z - hz, pc.z + hz, 3) then
                    if tmin >= 0 and tmin <= 1 and (not bestT or tmin < bestT) then
                      bestT = tmin
                      local rx, ry, rz = ov.x + dv.x * tmin, ov.y + dv.y * tmin, ov.z + dv.z * tmin
                      bestHit = { x = rx, y = ry, z = rz, X = rx, Y = ry, Z = rz }
                      bestNorm = { x = nx, y = ny, z = nz, X = nx, Y = ny, Z = nz }
                      bestInst = part
                    end
                  end
                end
              end
              if bestHit then
                local dist = math.sqrt((bestHit.X - ov.x)^2 + (bestHit.Y - ov.y)^2 + (bestHit.Z - ov.z)^2)
                return {
                  Position = bestHit,
                  Normal = bestNorm,
                  Distance = dist,
                  Instance = bestInst,
                  Material = makeProxy("Enum.Material.Plastic", depth + 1),
                }
              end
              return nil
            end
            return {
              Position = { X = 0, Y = 0, Z = 0, x = 0, y = 0, z = 0 },
              Normal = { X = 0, Y = 1, Z = 0, x = 0, y = 1, z = 0 },
              Distance = 10,
              Instance = makeProxy(displayCall .. ".Instance", depth + 1),
              Material = makeProxy("Enum.Material.Plastic", depth + 1),
            }
          end

          if displayCall == "Instance.new" and type(args[startIdx]) == "string" then
            local alias = uniqueAlias(toIdent(args[startIdx], "Instance"))
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end

          -- Bind clean local aliases for services, GUIs, windows, tabs, sections (supports both colon and dot calls)
          local shortMethod = method:match("([^.:]+)$") or method
          if shortMethod == "GetService" and type(args[startIdx]) == "string" then
            local alias = toIdent(args[startIdx], "Service")
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end
          if (shortMethod == "DecompressBuffer" or shortMethod == "CompressBuffer") and args[startIdx] ~= nil then
            local inArg = args[startIdx]
            local rawStr = __IS_LUAU_BUFFER(inArg) and __FAST_BUFFER.tostring(inArg) or (type(inArg) == "string" and inArg or nil)
            if rawStr then
              local outStr, zErr
              if shortMethod == "DecompressBuffer" then
                outStr, zErr = __ZSTD_DECOMPRESS(rawStr)
              else
                outStr, zErr = __ZSTD_COMPRESS(rawStr)
              end
              if outStr then
                __recEnv("CALL", callExpr)
                return __FAST_BUFFER.fromstring(outStr)
              else
                _orig_error(tostring(zErr or "EncodingService buffer operation failed"))
              end
            end
          end
          if shortMethod == "CreateLib" then
            local alias = uniqueAlias("Lib")
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end
          if shortMethod == "CreateGui" then
            local alias = uniqueAlias("Gui")
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end
          if shortMethod == "Tab" or shortMethod == "CreateTab" or shortMethod == "AddTab" or shortMethod == "NewTab" then
            local tabTitle = (type(args[startIdx]) == "table" and args[startIdx].Name) or (type(args[startIdx]) == "string" and args[startIdx]) or "Tab"
            local base = toIdent(tabTitle, "Tab")
            if not base:match("Tab$") then base = base .. "Tab" end
            local alias = uniqueAlias(base)
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end
          if shortMethod == "Create" or shortMethod == "CreateWindow" or shortMethod == "Window" then
            local alias = uniqueAlias("Window")
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end
          if shortMethod == "Section" or shortMethod == "CreateSection" or shortMethod == "AddSection" or shortMethod == "NewSection" then
            local secTitle = (type(args[startIdx]) == "table" and args[startIdx].Name) or (type(args[startIdx]) == "string" and args[startIdx]) or "Section"
            local base = toIdent(secTitle, "Section")
            if not base:match("Section$") then base = base .. "Section" end
            local alias = uniqueAlias(base)
            __recEnv("CALL", callExpr .. " -> " .. alias)
            __recCall("local " .. alias .. " = " .. callExpr)
            return makeProxy(alias, depth + 1)
          end

          __recEnv("CALL", callExpr)
          __recCall(callExpr)
          if depth > 14 then return nil end
          if #callExpr <= 240 then
            return makeProxy(callExpr, depth + 1)
          end
          return makeProxy(displayCall .. "()", depth + 1)
        end,
        __concat = function(a, b) return tostring(a) .. tostring(b) end,
        __tostring = function() return name end,
        __proxy_name = name,
        __len = function() return 1 end,
        __eq = function() return false end,
        __lt = function() return false end,
        __le = function() return false end,
        __add = function() return 0 end,
        __sub = function() return 0 end,
        __mul = function() return 0 end,
        __div = function() return 1 end,
        __mod = function() return 0 end,
        __pow = function() return 0 end,
        __unm = function() return 0 end,
      }
      setmetatable(p, mt)
      __proxyNames[p] = name
      return p
    end

    local __ROBLOX_DATAMODEL_MEMBERS = {
      workspace=true, Workspace=true, Players=true, Lighting=true, ReplicatedStorage=true,
      ReplicatedFirst=true, ServerScriptService=true, ServerStorage=true, StarterGui=true,
      StarterPack=true, StarterPlayer=true, Teams=true, SoundService=true, Chat=true,
      TextChatService=true, TextService=true, RunService=true, UserInputService=true,
      TweenService=true, TeleportService=true, MarketplaceService=true, HttpService=true,
      CoreGui=true, GuiService=true, ContextActionService=true, PathfindingService=true,
      PhysicsService=true, CollectionService=true, Debris=true, Stats=true, LogService=true,
      InsertService=true, BadgeService=true, DataStoreService=true, LocalizationService=true,
      PolicyService=true, VoiceChatService=true, VirtualInputManager=true, VirtualUser=true,
      VRService=true, ProximityPromptService=true, SocialService=true, GroupService=true,
      AssetService=true, ContentProvider=true, Selection=true, HapticService=true,
      MessagingService=true, MemoryStoreService=true, ScriptContext=true, JointsService=true,
      KeyframeSequenceProvider=true, NetworkClient=true, TestService=true, Geometry=true,
      EncodingService=true, TextChatService=true, AvatarEditorService=true, CaptureService=true,
      ExperienceAuthService=true, MaterialService=true, SafetyService=true, BadgeService=true,
      GetService=true, FindService=true, ServiceAdded=true, FindFirstChild=true,
      FindFirstChildOfClass=true, FindFirstChildWhichIsA=true, WaitForChild=true,
      GetChildren=true, getChildren=true, children=true, GetDescendants=true, getDescendants=true,
      IsA=true, IsDescendantOf=true, IsAncestorOf=true, IsLoaded=true, IsStudio=true,
      HttpGet=true, HttpGetAsync=true, HttpPost=true, HttpPostAsync=true, GetObjects=true,
      BindToClose=true, Shutdown=true, PlaceId=true, GameId=true, JobId=true, CreatorId=true,
      CreatorType=true, PlaceVersion=true, Name=true, ClassName=true, Parent=true, Loaded=true,
      ChildAdded=true, ChildRemoved=true, DescendantAdded=true, DescendantRemoving=true,
      Changed=true, GetPropertyChangedSignal=true, GetAttribute=true, SetAttribute=true,
      GetAttributes=true, GetAttributeChangedSignal=true, Clone=true, Destroy=true, Remove=true,
      ClearAllChildren=true, Archivable=true, DataCost=true, CurrentCamera=true,
    }
    local __ROBLOX_ENUM_MEMBERS = {
      Font=true, Material=true, KeyCode=true, UserInputType=true, UserInputState=true,
      HumanoidStateType=true, HumanoidRigType=true, EasingStyle=true, EasingDirection=true,
      RaycastFilterType=true, NormalId=true, Axis=true, SortOrder=true, FillDirection=true,
      HorizontalAlignment=true, VerticalAlignment=true, TextXAlignment=true, TextYAlignment=true,
      SizeConstraint=true, ScaleType=true, ZIndexBehavior=true, ScreenInsets=true,
      AutomaticSize=true, FontWeight=true, FontStyle=true, CoreGuiType=true, CameraType=true,
      CameraMode=true, RenderPriority=true, PartType=true, SurfaceType=true, FormFactor=true,
      CreatorType=true, ThumbnailType=true, ThumbnailSize=true, MessageType=true,
      Platform=true, Technology=true, ConnectionState=true, MembershipType=true,
      HttpContentType=true, PromptCreateAssetResult=true, Language=true, PlaybackState=true,
      CompletionItemKind=true, KeyInterpolationMode=true, ProductPurchaseDecision=true,
      TeleportResult=true, TeleportState=true, AvatarItemType=true, DeviceForm=true,
      CompressionAlgorithm=true, RolloutState=true, TextTruncate=true, LineJoinMode=true,
      ApplyStrokeMode=true, BorderMode=true, ResamplerMode=true, CollisionFidelity=true,
      RenderFidelity=true, PhysicsSteppingMethod=true, SecurityCapability=true,
      AccessModifierType=true, ModelLevelOfDetail=true, AssetType=true, BundleType=true,
      InfoType=true, PathStatus=true, AnimationPriority=true, TextDirection=true, AlphaMode=true,
      GetEnumItems=true, FromName=true, FromValue=true,
    }

    local __robloxWorkspace, __robloxGame, __robloxEnum
    local function makeRobloxInstance(name, kind)
      local mt = {
        __metatable = "The metatable is locked",
        __index = function(_, k)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local ks = tostring(k)
          __recStr(ks)
          local full = name .. "." .. ks
          local seenIdx = (__seenProxyReads[full] or 0) + 1
          __seenProxyReads[full] = seenIdx
          if seenIdx <= 2 then
            __recEnv("INDEX", full)
          end
          if name == "game" then
            if ks == "workspace" or ks == "Workspace" then
              return __robloxWorkspace
            end
            if not __ROBLOX_DATAMODEL_MEMBERS[ks] then
              _orig_error(ks .. ' is not a valid member of DataModel "Game"')
            end
          elseif name == "Enum" then
            if not __ROBLOX_ENUM_MEMBERS[ks] then
              _orig_error(ks .. ' is not a valid member of "Enum"')
            end
          end
          if ks == "Value" or ks == "Size" or ks == "Magnitude" or ks == "Health" or ks == "MaxHealth" or ks == "WalkSpeed" or ks == "JumpPower" then
            return 16
          end
          if ks == "UserId" then return 123456789 end
          if ks == "PlaceId" or ks == "GameId" then return 1234567890 end
          if ks == "Name" or ks == "DisplayName" or ks == "Text" or ks == "JobId" then
            return full
          end
          if ks == "ClassName" then
            if name == "game" then return "DataModel" end
            if name == "workspace" or name == "Workspace" then return "Workspace" end
            return "Instance"
          end
          if ks == "Visible" or ks == "Enabled" or ks == "Active" or ks == "Parent" or ks == "Disabled" then
            if ks == "Parent" then return nil end
            if ks == "Disabled" then return false end
            return true
          end
          return makeProxy(full, 1)
        end,
        __newindex = function(_, k, v)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local vStr = fmtArg(v, 0)
          __recEnv("NEWINDEX", name .. "." .. tostring(k) .. " = " .. vStr)
          __recCall(name .. "." .. tostring(k) .. " = " .. vStr)
        end,
        __tostring = function() return name end,
        __concat = function(a, b) return tostring(a) .. tostring(b) end,
        __eq = function(a, b) return rawequal(a, b) end,
      }
      local ud = __NEW_UD_WITH_MT(mt)
      __proxyNames[ud] = name
      __instKinds[ud] = kind
      return ud
    end
    __robloxWorkspace = makeRobloxInstance("workspace", "Instance")
    __robloxGame = makeRobloxInstance("game", "Instance")
    __robloxEnum = makeRobloxInstance("Enum", "Enums")

    local function __finishPcall(ok, ...)
      if not ok and (__IS_SANDBOX_ABORTED() or tostring((...)):find("SANDBOX_LIMIT_EXCEEDED", 1, true)) then
        __MARK_SANDBOX_ABORT()
        _orig_error("SANDBOX_LIMIT_EXCEEDED")
      end
      return ok, ...
    end
    local safePcall = __reg(function(...)
      return __finishPcall(_orig_pcall(...))
    end)
    local safeXpcall = __reg(function(f, h, ...)
      return __finishPcall(_orig_xpcall(f, h, ...))
    end)
    local wrappedUtf8 = setmetatable({
      nfcnormalize = __reg(function(s) return __UTF8_NFC(tostring(s or "")) end),
      nfdnormalize = __reg(function(s) return __UTF8_NFD(tostring(s or "")) end),
    }, { __index = utf8 })

    string.split = __reg(function(s, sep)
      local out = {}
      sep = sep or "%s"
      for part in string.gmatch(tostring(s), "([^" .. sep .. "]+)") do
        table.insert(out, part)
      end
      return out
    end)

    local _orig_load = load
    local _orig_rep = string.rep
    local _orig_find = string.find
    local _orig_match = string.match

    string.sub = __reg(__FAST_LUAU_LIBS.sub)
    string.byte = __reg(__FAST_LUAU_LIBS.byte)
    string.char = __reg(__FAST_LUAU_LIBS.char)
    string.gsub = __reg(__FAST_LUAU_LIBS.gsub)

    local wrappedString = setmetatable({
      sub = string.sub,
      byte = string.byte,
      char = string.char,
      rep = __reg(function(s, n, sep)
        if sep == nil then return _orig_rep(s, __toInt(n)) end
        return _orig_rep(s, __toInt(n), sep)
      end),
      find = __reg(function(s, pat, init, plain)
        if init == nil then return _orig_find(s, pat) end
        if plain == nil then return _orig_find(s, pat, __toInt(init)) end
        return _orig_find(s, pat, __toInt(init), plain)
      end),
      match = __reg(function(s, pat, init)
        if init == nil then return _orig_match(s, pat) end
        return _orig_match(s, pat, __toInt(init))
      end),
      gsub = string.gsub,
      split = string.split,
      gfind = string.gmatch,
      dump = (not __DISABLE_DUMP) and __reg(function(fn, strip)
        if __builtins[fn] then _orig_error("unable to dump given function") end
        return _orig_dump(fn, strip)
      end) or nil,
      packsize = __reg(__FAST_PACK.packsize),
      unpack = __reg(__FAST_PACK.unpack),
      pack = __reg(__FAST_PACK.pack),
    }, { __index = string })

    local wrappedBuffer = {}
    for k, fn in pairs(__FAST_BUFFER) do
      if k == "readstring" then
        wrappedBuffer[k] = __reg(function(b, off, count)
          local s = fn(b, off, count)
          if #s >= 2 and #s <= 1024 then __recStr(s) end
          return s
        end)
      else
        wrappedBuffer[k] = __reg(fn)
      end
    end

    local wrappedDebug = {
      sethook = __reg(function(fn, mask, cnt)
        if type(fn) == "function" and not __inCallback then
          _orig_pcall(fn, "line", 1)
          _orig_pcall(fn, "line", 1)
        end
      end),
      getinfo = __reg(function(f, w)
        if type(f) == "number" then f = f + 1 end
        local info = _orig_getinfo(f, w)
        if __builtins[f] or (info and (__builtins[info.func] or info.what == "J" or info.what == "C")) then
          return {
            what = "C",
            source = "=[C]",
            short_src = "[C]",
            linedefined = -1,
            lastlinedefined = -1,
            nups = 0,
            currentline = -1,
            name = info and info.name,
            namewhat = (info and info.namewhat) or "",
            istailcall = (info and info.istailcall) or false,
            isvararg = true,
            nparams = 0,
            func = (info and info.func) or (type(f) == "function" and f or nil),
          }
        end
        return info
      end),
      info = __reg(function(f, w)
        local target = f
        if type(f) == "number" then target = __toInt(f) + 1 end
        local info = _orig_getinfo(target, "Slunf")
        local opts = tostring(w or "")
        local out = {}
        local oi = 0
        for i = 1, #opts do
          local c = opts:sub(i, i)
          if c == "s" then
            oi = oi + 1
            if not info or __builtins[f] or info.what == "J" then
              out[oi] = "[C]"
            else
              out[oi] = info.short_src or info.source or ""
            end
          elseif c == "l" then
            oi = oi + 1
            if not info or __builtins[f] then
              out[oi] = -1
            else
              out[oi] = info.currentline or -1
            end
          elseif c == "n" then
            oi = oi + 1
            out[oi] = (info and info.name) or ""
          elseif c == "f" then
            oi = oi + 1
            out[oi] = (info and info.func) or (type(f) == "function" and f or nil)
          elseif c == "a" then
            oi = oi + 1
            out[oi] = (info and info.nparams) or 0
            oi = oi + 1
            out[oi] = (info and info.isvararg) and true or false
          end
        end
        return (table.unpack or unpack)(out, 1, oi)
      end),
      traceback = __reg(function(msg, lvl)
        if msg ~= nil and type(msg) ~= "string" and type(msg) ~= "number" then
          return msg
        end
        local startLvl = (type(lvl) == "number" and __toInt(lvl) or 1) + 1
        local frames = {}
        local fnNames = {}
        local fCount = 0
        for i = startLvl, startLvl + 32 do
          local info = _orig_getinfo(i, "Slnf")
          if not info then break end
          fCount = fCount + 1
          frames[fCount] = info
          if info.func and info.name and info.name ~= "" and not fnNames[info.func] then
            fnNames[info.func] = info.name
          end
        end
        local lines = {}
        local n = 0
        if msg ~= nil then
          n = n + 1
          lines[n] = tostring(msg)
        end
        for j = 1, fCount do
          local info = frames[j]
          local fname = (info.name and info.name ~= "" and info.name) or (info.func and fnNames[info.func]) or nil
          local isC = __builtins[info.func] or info.what == "C" or info.what == "J"
          if not fname and not isC and j + 2 <= fCount then
            local mid = frames[j + 1]
            local outer = frames[j + 2]
            if (mid.what == "C" or mid.what == "J" or __builtins[mid.func])
              and outer.name and outer.name ~= ""
              and outer.source == info.source
              and outer.linedefined == info.linedefined
              and outer.lastlinedefined == info.lastlinedefined then
              fname = outer.name
            end
          end
          if isC then
            if fname then
              n = n + 1
              lines[n] = "[C] function " .. fname
            end
          else
            local src = info.short_src or info.source or ""
            local ln = info.currentline or 0
            local line = src .. ":" .. tostring(ln)
            if fname then
              line = line .. " function " .. fname
            end
            n = n + 1
            lines[n] = line
          end
        end
        if n == 0 then return "" end
        return table.concat(lines, "\\n") .. "\\n"
      end),
      getlocal = __reg(function() return nil end),
      setlocal = __reg(function() return nil end),
      getupvalue = __reg(function() return nil end),
      setupvalue = __reg(function() return nil end),
      getmetatable = __reg(function(v) return getmetatable(v) end),
      setmetatable = __reg(function(v, mt)
        if type(v) == "table" then return setmetatable(v, mt) end
        return v
      end),
      getregistry = __reg(function() return {} end),
      gethook = __reg(function() return nil end),
    }

    local __iter = __reg(function(...)
      if select("#", ...) == 1 then
        local a = ...
        if type(a) == "table" then
          local mt = getmetatable(a)
          if mt and mt.__iter then return mt.__iter(a) end
          if mt and mt.__call then return a end
          return pairs(a)
        end
      end
      return ...
    end)

    local __httpRequestFn = __reg(function(opts)
      if type(opts) == "table" and opts.Url then __recStr(tostring(opts.Url)) end
      if type(opts) == "table" and opts.url then __recStr(tostring(opts.url)) end
      local reqExpr = "request(" .. fmtArg(opts, 0) .. ")"
      __recEnv("HTTP", reqExpr)
      __recCall(reqExpr)
      return {
        StatusCode = 200,
        StatusMessage = "OK",
        Success = true,
        Headers = {},
        Body = '{"valid":true,"success":true,"authenticated":true,"message":"OK","code":0}',
      }
    end)

    local function makeExecutorTable(tblName, fnMap)
      local p = makeProxy(tblName, 0)
      for k, fn in pairs(fnMap) do
        rawset(p, k, fn)
      end
      return p
    end

    local _orig_co_create = coroutine.create
    local _orig_co_resume = coroutine.resume
    local wrappedCoroutine = setmetatable({
      create = __reg(function(fn)
        local co = _orig_co_create(fn)
        __HOOK_THREAD(co)
        return co
      end),
      resume = __reg(function(co, ...)
        if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
        __HOOK_THREAD(co)
        local res = {_orig_co_resume(co, ...)}
        if not res[1] and (__IS_SANDBOX_ABORTED() or tostring(res[2]):find("SANDBOX_LIMIT_EXCEEDED", 1, true)) then
          __MARK_SANDBOX_ABORT()
          _orig_error("SANDBOX_LIMIT_EXCEEDED")
        end
        return _orig_tunpack(res)
      end),
      wrap = __reg(function(fn)
        local co = _orig_co_create(fn)
        __HOOK_THREAD(co)
        return function(...)
          if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
          local res = {_orig_co_resume(co, ...)}
          if not res[1] then
            if __IS_SANDBOX_ABORTED() or tostring(res[2]):find("SANDBOX_LIMIT_EXCEEDED", 1, true) then
              __MARK_SANDBOX_ABORT()
              _orig_error("SANDBOX_LIMIT_EXCEEDED")
            end
            _orig_error(res[2])
          end
          return _orig_tunpack(res, 2)
        end
      end),
      close = __reg(function() return true end),
    }, { __index = coroutine })

    local __runNestedTask = function(label, fn, ...)
      if __inCallback and type(fn) == "function" and __nestedDepth < 4 then
        __nestedDepth = __nestedDepth + 1
        __recCall(label .. "(function()")
        local ok, err = __FAST_PCALL(fn, ...)
        __recCall("end)")
        __nestedDepth = __nestedDepth - 1
        if not ok and (__IS_SANDBOX_ABORTED() or tostring(err):find("SANDBOX_LIMIT_EXCEEDED", 1, true)) then
          __MARK_SANDBOX_ABORT()
          _orig_error("SANDBOX_LIMIT_EXCEEDED")
        end
      elseif type(fn) == "function" then
        __recCall(label .. "(" .. fmtArg(fn, 0) .. ")")
      end
    end

    local __vecVals = setmetatable({}, { __mode = "k" })
    local __vecMt
    local function __makeVec(x, y, z)
      local d = { x = (tonumber(x) or 0) + 0.0, y = (tonumber(y) or 0) + 0.0, z = (tonumber(z) or 0) + 0.0 }
      local ud = __NEW_UD_WITH_MT(__vecMt)
      __vecVals[ud] = d
      __instKinds[ud] = "vector"
      return ud
    end
    local function __asVec(v)
      local d = __vecVals[v]
      if d then return d.x, d.y, d.z end
      local n = tonumber(v) or 0
      return n, n, n
    end
    __vecMt = {
      __metatable = "The metatable is locked",
      __index = function(self, k)
        local d = __vecVals[self]
        if not d then return nil end
        if k == "x" or k == "X" then return d.x end
        if k == "y" or k == "Y" then return d.y end
        if k == "z" or k == "Z" then return d.z end
        if k == "Magnitude" then return math.sqrt(d.x*d.x + d.y*d.y + d.z*d.z) end
        return nil
      end,
      __add = function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return __makeVec(ax+bx,ay+by,az+bz) end,
      __sub = function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return __makeVec(ax-bx,ay-by,az-bz) end,
      __mul = function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return __makeVec(ax*bx,ay*by,az*bz) end,
      __div = function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return __makeVec(ax/bx,ay/by,az/bz) end,
      __idiv = function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return __makeVec(math.floor(ax/bx),math.floor(ay/by),math.floor(az/bz)) end,
      __unm = function(a) local ax,ay,az=__asVec(a) return __makeVec(-ax,-ay,-az) end,
      __eq = function(a, b)
        local da, db = __vecVals[a], __vecVals[b]
        return da ~= nil and db ~= nil and da.x == db.x and da.y == db.y and da.z == db.z
      end,
      __tostring = function(self)
        local d = __vecVals[self]
        if not d then return "0, 0, 0" end
        return tostring(d.x) .. ", " .. tostring(d.y) .. ", " .. tostring(d.z)
      end,
    }
    local wrappedVector = {
      zero = __makeVec(0, 0, 0),
      one = __makeVec(1, 1, 1),
      create = __reg(function(x, y, z) return __makeVec(x, y, z) end),
      magnitude = __reg(function(v) local x,y,z=__asVec(v) return math.sqrt(x*x+y*y+z*z) end),
      normalize = __reg(function(v)
        local x,y,z=__asVec(v)
        local m=math.sqrt(x*x+y*y+z*z)
        if m == 0 then return __makeVec(0/0, 0/0, 0/0) end
        return __makeVec(x/m, y/m, z/m)
      end),
      dot = __reg(function(a, b) local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b) return ax*bx+ay*by+az*bz end),
      cross = __reg(function(a, b)
        local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b)
        return __makeVec(ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx)
      end),
      abs = __reg(function(v) local x,y,z=__asVec(v) return __makeVec(math.abs(x), math.abs(y), math.abs(z)) end),
      ceil = __reg(function(v) local x,y,z=__asVec(v) return __makeVec(math.ceil(x), math.ceil(y), math.ceil(z)) end),
      floor = __reg(function(v) local x,y,z=__asVec(v) return __makeVec(math.floor(x), math.floor(y), math.floor(z)) end),
      sign = __reg(function(v)
        local function s(n) if n > 0 then return 1 elseif n < 0 then return -1 else return 0 end end
        local x,y,z=__asVec(v) return __makeVec(s(x), s(y), s(z))
      end),
      clamp = __reg(function(v, lo, hi)
        local vx,vy,vz=__asVec(v) local lx,ly,lz=__asVec(lo) local hx,hy,hz=__asVec(hi)
        return __makeVec(math.min(math.max(vx,lx),hx), math.min(math.max(vy,ly),hy), math.min(math.max(vz,lz),hz))
      end),
      max = __reg(function(...)
        local n=_orig_select("#", ...)
        if n == 0 then return __makeVec(0,0,0) end
        local mx,my,mz=__asVec(_orig_select(1, ...))
        for i=2,n do local x,y,z=__asVec(_orig_select(i,...)) if x>mx then mx=x end if y>my then my=y end if z>mz then mz=z end end
        return __makeVec(mx,my,mz)
      end),
      min = __reg(function(...)
        local n=_orig_select("#", ...)
        if n == 0 then return __makeVec(0,0,0) end
        local mx,my,mz=__asVec(_orig_select(1, ...))
        for i=2,n do local x,y,z=__asVec(_orig_select(i,...)) if x<mx then mx=x end if y<my then my=y end if z<mz then mz=z end end
        return __makeVec(mx,my,mz)
      end),
      angle = __reg(function(a, b, axis)
        local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b)
        local d=ax*bx+ay*by+az*bz
        local cx,cy,cz=ay*bz-az*by, az*bx-ax*bz, ax*by-ay*bx
        local ang=math.atan(math.sqrt(cx*cx+cy*cy+cz*cz), d)
        if axis then local rx,ry,rz=__asVec(axis) if cx*rx+cy*ry+cz*rz < 0 then ang=-ang end end
        return ang
      end),
      lerp = __reg(function(a, b, t)
        local ax,ay,az=__asVec(a) local bx,by,bz=__asVec(b)
        t = tonumber(t) or 0
        return __makeVec(ax+(bx-ax)*t, ay+(by-ay)*t, az+(bz-az)*t)
      end),
    }

    local env = {}
    local safeGlobals = {
      string = wrappedString, table = wrappedTable, math = wrappedMath,
      buffer = wrappedBuffer, vector = wrappedVector, __iter = __iter,
      bit32 = real_bit32, bit = real_bit32, utf8 = wrappedUtf8, coroutine = wrappedCoroutine,
      pairs = pairs, ipairs = ipairs, next = next, type = type,
      tostring = tostring,
      tonumber = __reg(__FAST_LUAU_LIBS.tonumber),
      select = __reg(__FAST_LUAU_LIBS.select),
      unpack = __reg(__FAST_LUAU_LIBS.unpack), setmetatable = setmetatable,
      getmetatable = getmetatable, pcall = safePcall, xpcall = safeXpcall,
      error = error, assert = assert, rawget = rawget, rawset = rawset,
      rawequal = rawequal, rawlen = rawlen,
      os = {
        clock = __reg(function() __virtualClock = __virtualClock + 0.0001; return __virtualClock end),
        time = __reg(function() return 1700000000 end),
        date = os.date,
        difftime = os.difftime,
      },
      tick = __reg(function() __virtualClock = __virtualClock + 0.0001; return 1700000000 + (__virtualClock - 1000.0) end),
      time = __reg(function() __virtualClock = __virtualClock + 0.0001; return __virtualClock - 1000.0 end),
      elapsedTime = __reg(function() __virtualClock = __virtualClock + 0.0001; return __virtualClock - 1000.0 end),
      wait = __reg(function(dt)
        __waitCount = __waitCount + 1
        local d = math.max(dt or 0.03, 0.005)
        __virtualClock = __virtualClock + d
        if not __inCallback then
          if __waitCount > 35 then
            __MARK_SANDBOX_ABORT()
            _orig_error("SANDBOX_LIMIT_EXCEEDED")
          end
          if __waitCount > 30 then return nil end
        end
        return d, 1700000000 + (__virtualClock - 1000.0)
      end),
      delay = __reg(function(dt, fn, ...) __runNestedTask("task.delay", fn, ...) end),
      spawn = __reg(function(fn, ...) __runNestedTask("task.spawn", fn, ...) end),
      task = {
        wait = __reg(function(dt)
          __waitCount = __waitCount + 1
          local d = math.max(dt or 0.03, 0.005)
          __virtualClock = __virtualClock + d
          if not __inCallback then
            if __waitCount > 35 then
              __MARK_SANDBOX_ABORT()
              _orig_error("SANDBOX_LIMIT_EXCEEDED")
            end
            if __waitCount > 30 then return nil end
          end
          return d
        end),
        spawn = __reg(function(fn, ...) __runNestedTask("task.spawn", fn, ...) end),
        defer = __reg(function(fn, ...) __runNestedTask("task.defer", fn, ...) end),
        delay = __reg(function(dt, fn, ...) __runNestedTask("task.delay", fn, ...) end),
        cancel = __reg(function() end),
      },
      print = __reg(function(...)
        local parts = {}
        for i = 1, _orig_select("#", ...) do
          table.insert(parts, fmtArg(_orig_select(i, ...), 0))
        end
        local line = "print(" .. _orig_concat(parts, ", ") .. ")"
        if line == 'print("")' or line == 'print()' then
          __emptyPrintStreak = __emptyPrintStreak + 1
          if __emptyPrintStreak >= 200 then
            __recEnv("WARN", 'Halted repeated empty print("") loop (200+ consecutive calls)')
            __MARK_SANDBOX_ABORT()
            _orig_error("SANDBOX_LIMIT_EXCEEDED")
          end
        else
          __emptyPrintStreak = 0
        end
        __recEnv("PRINT", line)
        __recCall(line)
      end),
      warn = __reg(function(...)
        local parts = {}
        for i = 1, _orig_select("#", ...) do
          table.insert(parts, fmtArg(_orig_select(i, ...), 0))
        end
        local line = "warn(" .. _orig_concat(parts, ", ") .. ")"
        __recEnv("WARN", line)
        __recCall(line)
      end),
      buffer = wrappedBuffer,
      _VERSION = "Lua 5.1",
      loadstring = __reg(function(src, chunkName)
        if type(src) == "table" then
          local mt = getmetatable(src)
          if mt and mt.__proxy_name then
            src = mt.__proxy_name
          end
        end
        if type(src) ~= "string" then
          return nil, "bad argument #1 to 'loadstring' (string expected)"
        end
        if src:sub(1, 1) == "\\27" or src:sub(1, 4) == "\\027Lua" then
          return nil, "attempt to load a binary chunk"
        end
        if not src:match("^game:") and not src:match("^LoadedLib") then
          local okPrep, prepped = __FAST_PCALL(__PREP_LUA_SANDBOX, src)
          local fn, loadErr = _orig_load(okPrep and prepped or src, chunkName or "=inner", "t", env)
          if type(fn) ~= "function" then
            return nil, loadErr or "syntax error"
          end
          if #src >= 40 and __loadDepth < 3 then
            local preview = #src > 180 and (src:sub(1, 180) .. "...") or src
            __recEnv("LOADSTRING", "<" .. tostring(#src) .. " bytes> " .. preview:gsub("[\\r\\n]+", " "))
          end
          return fn
        end
        local s = tostring(src or "")
        __recStr(s)
        local isCall = s:match("%)%s*$")
        if isCall then
          __recEnv("LOADSTRING", "loadstring(" .. s .. ")()")
          __recCall("local LoadedLib = loadstring(" .. s .. ")()")
        else
          local expr = "loadstring(" .. string.format("%q", #s > 400 and (s:sub(1, 400) .. "...") or s) .. ")()"
          __recEnv("LOADSTRING", expr)
          __recCall("local LoadedLib = " .. expr)
        end
        return function() return makeProxy("LoadedLib", 0) end
      end),
      load = __reg(function(src, chunkName, mode, customEnv)
        if type(src) == "function" then
          local parts = {}
          for _ = 1, 4096 do
            local piece = src()
            if piece == nil or piece == "" then break end
            table.insert(parts, tostring(piece))
          end
          src = _orig_concat(parts)
        end
        if type(src) == "table" then
          local mt = getmetatable(src)
          if mt and mt.__proxy_name then
            src = mt.__proxy_name
          end
        end
        if type(src) ~= "string" then
          return nil, "bad argument #1 to 'load' (string expected)"
        end
        if src:sub(1, 1) == "\\27" or src:sub(1, 4) == "\\027Lua" then
          return nil, "attempt to load a binary chunk"
        end
        if not src:match("^game:") and not src:match("^LoadedLib") then
          local okPrep, prepped = __FAST_PCALL(__PREP_LUA_SANDBOX, src)
          local targetEnv = type(customEnv) == "table" and customEnv or env
          local fn, loadErr = _orig_load(okPrep and prepped or src, chunkName or "=inner", "t", targetEnv)
          if type(fn) ~= "function" then
            return nil, loadErr or "syntax error"
          end
          if #src >= 40 and __loadDepth < 3 then
            local preview = #src > 180 and (src:sub(1, 180) .. "...") or src
            __recEnv("LOAD", "<" .. tostring(#src) .. " bytes> " .. preview:gsub("[\\r\\n]+", " "))
          end
          return fn
        end
        local s = tostring(src or "")
        __recStr(s)
        local expr = "load(" .. string.format("%q", #s > 400 and (s:sub(1, 400) .. "...") or s) .. ")()"
        __recEnv("LOAD", expr)
        __recCall("local LoadedLib = " .. expr)
        return function() return makeProxy("LoadedLib", 0) end
      end),
      require = __reg(function(mod)
        local expr = "require(" .. fmtArg(mod, 0) .. ")"
        __recEnv("CALL", expr)
        __recCall(expr)
        return makeProxy("Module", 0)
      end),
      newproxy = __reg(function(withMt)
        local t = {}
        if withMt then setmetatable(t, {}) end
        return t
      end),
      typeof = __reg(function(v)
        if __IS_LUAU_BUFFER(v) then return "buffer" end
        local ik = __instKinds[v]
        if ik then return ik end
        return type(v)
      end),
      getfenv = __reg(__REAL_GETFENV),
      setfenv = __reg(${opts?.ignoreEmptyProxySetfenv ? `function(fn, e)
        if type(e) == "table" and next(e) == nil then
          local mt = getmetatable(e)
          if mt and type(mt.__index) == "function" then
            if type(fn) == "function" then return fn end
            return
          end
        end
        return __REAL_SETFENV(fn, e)
      end` : "__REAL_SETFENV"}),
      debug = wrappedDebug,

      -- Executor capabilities (real Lua functions so type(fn) == "function" checks pass)
      request = __httpRequestFn,
      http_request = __httpRequestFn,
      syn = makeExecutorTable("syn", { request = __httpRequestFn, protect_gui = __reg(function() end) }),
      http = makeExecutorTable("http", { request = __httpRequestFn }),
      fluxus = makeExecutorTable("fluxus", { request = __httpRequestFn }),
      krnl = makeExecutorTable("krnl", { request = __httpRequestFn }),
      ScriptWare = makeExecutorTable("ScriptWare", { request = __httpRequestFn }),
      crypt = makeExecutorTable("crypt", {
        base64encode = __reg(function(s) return tostring(s or "") end),
        base64decode = __reg(function(s) return tostring(s or "") end),
      }),
      isfile = __reg(function(p)
        local k = tostring(p or "")
        __recStr(k)
        return __vfs[k] ~= nil
      end),
      isfolder = __reg(function() return false end),
      readfile = __reg(function(p)
        local k = tostring(p or "")
        __recStr(k)
        local expr = "readfile(" .. fmtArg(k, 0) .. ")"
        __recEnv("FS", expr)
        __recCall(expr)
        return __vfs[k] or ""
      end),
      writefile = __reg(function(p, d)
        local k = tostring(p or "")
        local v = tostring(d or "")
        __recStr(k)
        __recStr(v)
        __vfs[k] = v
        local expr = "writefile(" .. fmtArg(k, 0) .. ", " .. fmtArg(v, 0) .. ")"
        __recEnv("FS", expr)
        __recCall(expr)
      end),
      appendfile = __reg(function(p, d)
        local k = tostring(p or "")
        local v = tostring(d or "")
        __vfs[k] = (__vfs[k] or "") .. v
        local expr = "appendfile(" .. fmtArg(k, 0) .. ", " .. fmtArg(v, 0) .. ")"
        __recEnv("FS", expr)
        __recCall(expr)
      end),
      makefolder = __reg(function(p) local expr = "makefolder(" .. fmtArg(p, 0) .. ")"; __recEnv("FS", expr); __recCall(expr) end),
      delfile = __reg(function(p) __vfs[tostring(p or "")] = nil; local expr = "delfile(" .. fmtArg(p, 0) .. ")"; __recEnv("FS", expr); __recCall(expr) end),
      delfolder = __reg(function(p) local expr = "delfolder(" .. fmtArg(p, 0) .. ")"; __recEnv("FS", expr); __recCall(expr) end),
      listfiles = __reg(function() return {} end),
      setclipboard = __reg(function(txt)
        local s = tostring(txt or "")
        __recStr(s)
        local expr = "setclipboard(" .. fmtArg(s, 0) .. ")"
        __recEnv("CLIPBOARD", expr)
        __recCall(expr)
      end),
      toclipboard = __reg(function(txt)
        local s = tostring(txt or "")
        __recStr(s)
        local expr = "toclipboard(" .. fmtArg(s, 0) .. ")"
        __recEnv("CLIPBOARD", expr)
        __recCall(expr)
      end),
      gethwid = __reg(function()
        __recEnv("EXEC", "gethwid()")
        __recCall("gethwid()")
        return "HWID-0000-0000-0000"
      end),
      identifyexecutor = __reg(function() return "Synapse X", "3.0" end),
      getexecutorname = __reg(function() return "Synapse X" end),
      isrbxactive = __reg(function() return true end),
      setfpscap = __reg(function(n) local expr = "setfpscap(" .. fmtArg(n, 0) .. ")"; __recEnv("EXEC", expr); __recCall(expr) end),
      getgenv = __reg(function() return env end),
      getrenv = __reg(function() return env end),
      getsenv = __reg(function() return env end),
      cloneref = __reg(function(x) return x end),
      gethui = __reg(function() return makeProxy("CoreGui", 0) end),
      checkcaller = __reg(function() return true end),
      islclosure = __reg(function(f) return type(f) == "function" and not __builtins[f] end),
      iscclosure = __reg(function(f) return type(f) == "function" and __builtins[f] == true end),
      isexecutorclosure = __reg(function(f) return type(f) == "function" end),
      newcclosure = __reg(function(f) return f end),
      hookfunction = __reg(function(old) return old end),
      hookmetamethod = __reg(function() return function() end end),
      getrawmetatable = __reg(function(t) return getmetatable(t) or {} end),
      setrawmetatable = __reg(function(t, mt) return setmetatable(t, mt) end),
      setreadonly = __reg(function() end),
      isreadonly = __reg(function() return false end),
      getnamecallmethod = __reg(function() return "GetService" end),
      sethiddenproperty = __reg(function() end),
      gethiddenproperty = __reg(function() return nil end),
      firesignal = __reg(function() end),
      getconnections = __reg(function() return {} end),
      getnilinstances = __reg(function() return {} end),
      getinstances = __reg(function() return {} end),
      getscripts = __reg(function() return {} end),
      getgc = __reg(function() return {} end),
      getreg = __reg(function() return {} end),
      getupvalues = __reg(function() return {} end),
      getconstants = __reg(function() return {} end),
      queue_on_teleport = __reg(function(s) __recStr(tostring(s or "")); __recCall("queue_on_teleport(" .. fmtArg(s, 0) .. ")") end),
      queueonteleport = __reg(function(s) __recStr(tostring(s or "")); __recCall("queueonteleport(" .. fmtArg(s, 0) .. ")") end),
      getcustomasset = __reg(function(p) return tostring(p or "") end),
      getsynasset = __reg(function(p) return tostring(p or "") end),
      rconsoleprint = __reg(function(s) __recCall("print(" .. fmtArg(s, 0) .. ")") end),
      rconsolewarn = __reg(function(s) __recCall("warn(" .. fmtArg(s, 0) .. ")") end),
      fireclickdetector = __reg(function() end),
      firetouchinterest = __reg(function() end),
      fireproximityprompt = __reg(function() end),
      keypress = __reg(function() end),
      keyrelease = __reg(function() end),
      mouse1click = __reg(function() end),
      mouse1press = __reg(function() end),
      mouse1release = __reg(function() end),
      mouse2press = __reg(function() end),
      mouse2release = __reg(function() end),

      __IB2_DECODED = __IB2_DECODED,
      __LPH_DATA = __LPH_DATA,
      _G = env,
      _ENV = env,
    }

    local __envSnapshot = {}
    for k, v in pairs(safeGlobals) do
      if k ~= "__IB2_DECODED" and k ~= "__LPH_DATA" then
        __envSnapshot[k] = v
      end
    end

    setmetatable(env, {
      __index = function(_, k)
        local val = safeGlobals[k]
        if val ~= nil then
          local c = __envReads[k]
          if c then
            __envReads[k] = c + 1
            return val
          end
        end
        if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
        local ks = tostring(k)
        local kind = "nil"
        if val ~= nil then
          kind = type(val)
          local pn = __getProxyName(val)
          if pn then
            kind = "proxy:" .. pn
          end
        elseif KNOWN_PROXY_GLOBALS[ks] then
          kind = "proxy:" .. ks
          if ks == "game" then
            val = __robloxGame
          elseif ks == "workspace" or ks == "Workspace" then
            val = __robloxWorkspace
          elseif ks == "Enum" then
            val = __robloxEnum
          else
            val = makeProxy(ks, 0)
          end
          __recStr(ks)
        end
        local c = (__envReads[ks] or 0) + 1
        __envReads[ks] = c
        if c == 1 then
          table.insert(__envReadOrder, ks)
          __envReadKinds[ks] = kind
          __recEnv("ENV GET", ks .. " -> " .. kind)
        end
        return val
      end,
      __newindex = function(t, k, v)
        if __IS_SANDBOX_ABORTED() then _orig_error("SANDBOX_LIMIT_EXCEEDED") end
        local ks = tostring(k)
        local vFmt = type(v) == "function" and "function(...)" or fmtArg(v, 0)
        if #__envWrites < 200 then
          table.insert(__envWrites, { name = ks, value = vFmt })
        end
        __recEnv("ENV SET", ks .. " = " .. vFmt)
        if type(v) == "string" or type(v) == "number" or type(v) == "boolean" then
          __recCall(ks .. " = " .. vFmt)
        else
          local pn = __getProxyName(v)
          if pn then
            __recCall(ks .. " = " .. pn)
          end
        end
        __envSnapshot[k] = v
        rawset(t, k, v)
      end,
      __pairs = function()
        return next, __envSnapshot, nil
      end,
    })

    __RUN_CALLBACK = function(id)
      local fn = __callbacks[id]
      if type(fn) ~= "function" then return {} end
      __inCallback = true
      __cbCalls = {}
      __cbCallCounts = {}
      __nestedDepth = 0
      __recEnv("CALLBACK", "Invoke __CB_" .. tostring(id) .. "__")
      __FAST_PCALL(fn, true)
      local out = __cbCalls
      __inCallback = false
      __cbCalls = nil
      __cbCallCounts = nil
      __nestedDepth = 0
      return out
    end

    __GET_TRACE = function() return __strings, __calls, #__callbacks end
    __GET_ENV_DUMP = function() return __envReadOrder, __envReads, __envReadKinds, __envWrites, __envLog end
    __USER_ENV = env
  `;
  if (lauxlib2.luaL_dostring(L, to_luastring2(prelude)) !== lua2.LUA_OK) {
    return {
      decryptedStrings: [],
      calls: [],
      urls: [],
      envDump: emptyEnvDump(),
      error: "Failed to initialize Lua sandbox"
    };
  }
  const loadStatus = lauxlib2.luaL_loadstring(L, to_luastring2(code));
  if (loadStatus !== lua2.LUA_OK) {
    const errInfo = safeLuaBytesToString(lua2.lua_tostring(L, -1));
    return {
      decryptedStrings: [],
      calls: [],
      urls: [],
      envDump: emptyEnvDump(),
      error: errInfo.text || "Lua syntax load error"
    };
  }
  lua2.lua_getglobal(L, to_luastring2("__USER_ENV"));
  lua2.lua_setupvalue(L, -2, 1);
  const isHuge = code.length > 1e5 || Boolean(opts?.lphDataBytes && opts.lphDataBytes.length > 1e5);
  const isLarge = ib2Bytes && ib2Bytes.length > 12e4 || code.length > 3e4;
  if (isHuge) {
    attachHookWithBudget(L, 2e8, 18e3);
  } else if (isLarge) {
    attachHookWithBudget(L, 8e7, 1e4);
  } else {
    attachHookWithBudget(L, 25e6, 6e3);
  }
  let callStatus = lua2.lua_pcall(L, 0, opts?.lphDataBytes ? 1 : 0, 0);
  if (callStatus === lua2.LUA_OK && opts?.lphDataBytes) {
    if (lua2.lua_type(L, -1) === lua2.LUA_TFUNCTION) {
      callStatus = lua2.lua_pcall(L, 0, 0, 0);
    } else {
      lua2.lua_pop(L, 1);
    }
  }
  let runtimeErr;
  if (callStatus !== lua2.LUA_OK) {
    const errInfo = safeLuaBytesToString(lua2.lua_tostring(L, -1));
    runtimeErr = errInfo.text || "Sandbox execution halted";
    lua2.lua_pop(L, 1);
  }
  lua2.lua_sethook(L, null, 0, 0);
  if (L.l_G) L.l_G.__sandboxHookFn = null;
  lua2.lua_getglobal(L, to_luastring2("__GET_TRACE"));
  if (lua2.lua_pcall(L, 0, 3, 0) !== lua2.LUA_OK) {
    return { decryptedStrings: [], calls: [], urls: [], envDump: emptyEnvDump(), error: runtimeErr };
  }
  const decryptedStrings = [];
  const sLen = lua2.lua_rawlen(L, -3);
  for (let i = 1; i <= sLen; i++) {
    lua2.lua_rawgeti(L, -3, i);
    const decoded = safeLuaBytesToString(lua2.lua_tostring(L, -1));
    if (!decoded.isBinary && decoded.text) {
      decryptedStrings.push(decoded.text);
    }
    lua2.lua_pop(L, 1);
  }
  const rawCalls = [];
  const cLen = lua2.lua_rawlen(L, -2);
  for (let i = 1; i <= cLen; i++) {
    lua2.lua_rawgeti(L, -2, i);
    const decoded = safeLuaBytesToString(lua2.lua_tostring(L, -1));
    if (!decoded.isBinary && decoded.text) {
      rawCalls.push(decoded.text);
    }
    lua2.lua_pop(L, 1);
  }
  const cbCount = Math.min(Number(lua2.lua_tointeger(L, -1) || 0), 64);
  lua2.lua_pop(L, 3);
  const callbackBodies = /* @__PURE__ */ new Map();
  const cbBudgetStart = Date.now();
  for (let id = 1; id <= cbCount; id++) {
    if (Date.now() - cbBudgetStart > 2800) break;
    attachHookWithBudget(L, isLarge ? 15e5 : 45e4, isLarge ? 600 : 300);
    lua2.lua_getglobal(L, to_luastring2("__RUN_CALLBACK"));
    lua2.lua_pushinteger(L, id);
    const cbStat = lua2.lua_pcall(L, 1, 1, 0);
    lua2.lua_sethook(L, null, 0, 0);
    if (cbStat === lua2.LUA_OK && lua2.lua_istable(L, -1)) {
      const innerLen = lua2.lua_rawlen(L, -1);
      const innerLines = [];
      for (let j = 1; j <= innerLen; j++) {
        lua2.lua_rawgeti(L, -1, j);
        const d = safeLuaBytesToString(lua2.lua_tostring(L, -1));
        if (!d.isBinary && d.text) innerLines.push(d.text);
        lua2.lua_pop(L, 1);
      }
      if (innerLines.length > 0) {
        callbackBodies.set(id, innerLines);
      }
      lua2.lua_pop(L, 1);
    } else if (cbStat !== lua2.LUA_OK) {
      lua2.lua_pop(L, 1);
    }
  }
  const cleanCallbackBodyLines = (body) => {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (let i = 0; i < body.length; i++) {
      const cur = body[i];
      const next = body[i + 1];
      if (next && !cur.startsWith("local ") && cur !== "end)" && (next.startsWith(cur + ":") || next.startsWith(cur + "."))) {
        continue;
      }
      if (cur !== "end)" && !/^task\.\w+\(function\($/.test(cur)) {
        if (seen.has(cur)) continue;
        seen.add(cur);
      }
      out.push(cur);
    }
    return out;
  };
  const calls = rawCalls.map(
    (line) => line.replace(/__CB_(\d+)__/g, (_, idStr) => {
      const rawBody = callbackBodies.get(Number(idStr));
      const body = rawBody ? cleanCallbackBodyLines(rawBody) : [];
      if (body.length === 0) return "function(...) end";
      let depth = 0;
      const formatted = body.map((b) => {
        if (b === "end)") depth = Math.max(0, depth - 1);
        const pad = "    " + "  ".repeat(depth);
        const out = `${pad}${b}`;
        if (/^task\.\w+\(function\($/.test(b)) depth++;
        return out;
      }).join("\n");
      return `function(...)
${formatted}
  end`;
    })
  );
  const globalsRead = [];
  const globalsWritten = [];
  const eventLog = [];
  lua2.lua_getglobal(L, to_luastring2("__GET_ENV_DUMP"));
  if (lua2.lua_pcall(L, 0, 5, 0) === lua2.LUA_OK) {
    const orderLen = lua2.lua_rawlen(L, -5);
    for (let i = 1; i <= orderLen; i++) {
      lua2.lua_rawgeti(L, -5, i);
      const keyBytes = lua2.lua_tostring(L, -1);
      const keyInfo = safeLuaBytesToString(keyBytes);
      lua2.lua_pop(L, 1);
      if (keyInfo.isBinary || !keyInfo.text) continue;
      lua2.lua_getfield(L, -4, to_luastring2(keyInfo.text));
      const count = Number(lua2.lua_tointeger(L, -1) || 1);
      lua2.lua_pop(L, 1);
      lua2.lua_getfield(L, -3, to_luastring2(keyInfo.text));
      const kindInfo = safeLuaBytesToString(lua2.lua_tostring(L, -1));
      lua2.lua_pop(L, 1);
      globalsRead.push({
        name: keyInfo.text,
        kind: !kindInfo.isBinary && kindInfo.text || "unknown",
        count
      });
    }
    const writeLen = lua2.lua_rawlen(L, -2);
    for (let i = 1; i <= writeLen; i++) {
      lua2.lua_rawgeti(L, -2, i);
      if (lua2.lua_istable(L, -1)) {
        lua2.lua_getfield(L, -1, to_luastring2("name"));
        const nameInfo = safeLuaBytesToString(lua2.lua_tostring(L, -1));
        lua2.lua_pop(L, 1);
        lua2.lua_getfield(L, -1, to_luastring2("value"));
        const valInfo = safeLuaBytesToString(lua2.lua_tostring(L, -1));
        lua2.lua_pop(L, 1);
        if (!nameInfo.isBinary && nameInfo.text) {
          globalsWritten.push({
            name: nameInfo.text,
            value: !valInfo.isBinary && valInfo.text || "nil"
          });
        }
      }
      lua2.lua_pop(L, 1);
    }
    const logLen = lua2.lua_rawlen(L, -1);
    for (let i = 1; i <= logLen; i++) {
      lua2.lua_rawgeti(L, -1, i);
      const d = safeLuaBytesToString(lua2.lua_tostring(L, -1));
      if (!d.isBinary && d.text) eventLog.push(d.text);
      lua2.lua_pop(L, 1);
    }
    lua2.lua_pop(L, 5);
  } else {
    lua2.lua_pop(L, 1);
  }
  const isObfuscatorNoiseLine = (line) => {
    const t = line.trim();
    if (!t) return true;
    if (/Protected_by_MoonSec|discord\.gg\/gQEH2uZxUk|This file was protected with MoonSec|MoonSec_StringsHiddenAttr|_msec\s*=|__secureeq\s*=|PSU Obfuscator (?:4\.5\.A|v?5\.0A)|discord\.gg\/psu|(?:www\.)?psu\.dev/i.test(
      t
    )) {
      return true;
    }
    const assignMatch = /^(?:_G\.)?([A-Za-z_]\w*)\s*=\s*(.+)$/.exec(t);
    if (assignMatch) {
      const name = assignMatch[1];
      const rhs = assignMatch[2].trim();
      const looksObfIdent = /^_[A-Za-z0-9]{8,}$/.test(name) || /^[A-Za-z]{2,8}_[A-Za-z0-9_]{7,}$/.test(name) || /^(?:Discord|Protected_by_MoonSecV2|_)$/.test(name);
      if (looksObfIdent && (/^"[^"\s]{36,}"$/.test(rhs) || rhs === "nil" || rhs === "{}" || rhs === "function(...)")) {
        return true;
      }
      if (/^_G\.\S+\s*=\s*(nil|\{\}|function\(\.\.\.\))$/.test(t)) {
        return true;
      }
    }
    return false;
  };
  const mergedCalls = [];
  for (let i = 0; i < calls.length; i++) {
    const line = calls[i];
    const nextLine = calls[i + 1];
    if (/^game:HttpGet\(/.test(line) && nextLine && /^local LoadedLib = loadstring\((?:"game:HttpGet\([^"]*\)"|'game:HttpGet\([^']*'\)|game:HttpGet\([^)]*\))\)/.test(
      nextLine
    )) {
      mergedCalls.push(`local LoadedLib = loadstring(${line})()`);
      i++;
      continue;
    }
    if (isObfuscatorNoiseLine(line)) continue;
    mergedCalls.push(line);
  }
  const outputLines = [];
  const seenOut = /* @__PURE__ */ new Set();
  for (let i = 0; i < mergedCalls.length; i++) {
    const line = mergedCalls[i];
    const next = mergedCalls[i + 1];
    if (next && !line.startsWith("local ") && !line.includes("\n") && (next.startsWith(line + ":") || next.startsWith(line + "."))) {
      continue;
    }
    if (seenOut.has(line)) continue;
    seenOut.add(line);
    outputLines.push(line);
  }
  if (outputLines.length === 0) {
    for (const entry of eventLog) {
      const trimmed = entry.trim();
      if (trimmed.startsWith("[ENV GET]") || trimmed.startsWith("[INDEX]") || trimmed.startsWith("[CALLBACK]")) {
        continue;
      }
      let formatted = trimmed;
      if (trimmed.startsWith("[PRINT] ")) formatted = trimmed.slice(8);
      else if (trimmed.startsWith("[WARN] ")) formatted = trimmed.slice(7);
      else if (trimmed.startsWith("[HTTP] ")) formatted = trimmed.slice(7);
      else if (trimmed.startsWith("[FS] ")) formatted = trimmed.slice(5);
      else if (trimmed.startsWith("[CLIPBOARD] ")) formatted = trimmed.slice(12);
      else if (trimmed.startsWith("[EXEC] ")) formatted = trimmed.slice(7);
      else if (trimmed.startsWith("[LOADSTRING] ")) {
        const body = trimmed.slice(13);
        if (body.startsWith("<")) continue;
        formatted = body.startsWith("loadstring(") ? body : `loadstring(${body})`;
      } else if (trimmed.startsWith("[LOAD] ")) {
        const body = trimmed.slice(7);
        if (body.startsWith("<")) continue;
        formatted = body.startsWith("load(") ? body : `load(${body})`;
      } else {
        continue;
      }
      if (!isObfuscatorNoiseLine(formatted) && !seenOut.has(formatted)) {
        seenOut.add(formatted);
        outputLines.push(formatted);
      }
    }
  }
  const urlSet = /* @__PURE__ */ new Set();
  for (const s of [...decryptedStrings, ...calls, ...eventLog]) {
    const matches = s.match(/https?:\/\/[^\s"'`<>)]+/gi);
    if (matches) {
      for (const m of matches) urlSet.add(m);
    }
  }
  const payloadSources = [];
  if (opts?.lphDataBytes && opts.lphDataBytes.length > 0) {
    payloadSources.push(opts.lphDataBytes);
  }
  for (const z of zstdOutputs) {
    payloadSources.push(z);
  }
  const payloadStrings = [];
  const seenPayload = /* @__PURE__ */ new Set();
  for (const buf of payloadSources) {
    for (const s of extractLuraphPayloadStrings(buf, 400)) {
      if (!seenPayload.has(s)) {
        seenPayload.add(s);
        payloadStrings.push(s);
      }
      if (/^https?:\/\//i.test(s) && !isLuraphWatermarkString(s)) {
        urlSet.add(s);
      }
    }
  }
  return {
    decryptedStrings,
    payloadStrings,
    zstdDecompressedBytes,
    calls,
    urls: Array.from(urlSet),
    envDump: {
      globalsRead,
      globalsWritten,
      eventLog,
      outputLines
    },
    error: runtimeErr
  };
}
function formatLuaCode(raw) {
  const src = raw.trim();
  if (!src) return "";
  const lines = src.split("\n");
  if (lines.length > 8 && src.length / lines.length < 180) {
    return src;
  }
  let result = "";
  let indent = 0;
  let i = 0;
  const len = src.length;
  const maxFormatLen = 4e5;
  const target = len > maxFormatLen ? src.slice(0, maxFormatLen) : src;
  const pushNewline = () => {
    result = result.replace(/[ \t]+$/, "") + "\n" + "  ".repeat(Math.max(0, indent));
  };
  while (i < target.length) {
    const ch = target[i];
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let j = i + 1;
      while (j < target.length) {
        if (target[j] === "\\") {
          j += 2;
          continue;
        }
        if (target[j] === quote) {
          j++;
          break;
        }
        j++;
      }
      result += target.slice(i, j);
      i = j;
      continue;
    }
    if (ch === "-" && target[i + 1] === "-") {
      const nl = target.indexOf("\n", i);
      if (nl === -1) {
        result += target.slice(i);
        break;
      }
      result += target.slice(i, nl);
      i = nl;
      continue;
    }
    if (ch === ";") {
      result += "; ";
      i++;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_]/.test(target[i - 1]))) {
      let j = i + 1;
      while (j < target.length && /[a-zA-Z0-9_]/.test(target[j])) j++;
      const word = target.slice(i, j);
      if (word === "end" || word === "until" || word === "elseif" || word === "else") {
        indent = Math.max(0, indent - 1);
        pushNewline();
        result += word;
        if (word === "else") {
          indent++;
          pushNewline();
        }
        i = j;
        continue;
      }
      result += word;
      if (word === "then" || word === "do") {
        indent++;
        pushNewline();
      }
      i = j;
      continue;
    }
    result += ch;
    i++;
  }
  return result.trim();
}
function transformSourceWithAst(code, ast, prometheus, luaObfuscator, moonVeil) {
  if (prometheus.detected && prometheus.mainVmFnRange) {
    const lifted = liftPrometheusCfg({
      code,
      ast,
      lookupFnName: prometheus.lookupFnName,
      lookupMap: prometheus.lookupMap,
      poolTableName: prometheus.poolTableName,
      innerBodyRange: prometheus.innerBodyRange,
      mainVmFnRange: prometheus.mainVmFnRange,
      envParamName: prometheus.envParamName
    });
    if (lifted) {
      return {
        transformedCode: lifted.liftedCode,
        foldedExpressions: lifted.foldedExpressions,
        inlinedLookups: lifted.inlinedLookups
      };
    }
  }
  const stats = { foldedExpressions: 0, inlinedLookups: 0 };
  const replacements = [];
  let targetRange = [0, code.length];
  let targetNode = ast;
  if (prometheus.detected && prometheus.mainVmFnRange) {
    targetRange = prometheus.mainVmFnRange;
    const innerCall = ast.body[0].arguments[0].base.body[ast.body[0].arguments[0].base.body.length - 1].arguments[0];
    const innerFn = innerCall.base;
    const assignStmt = innerFn.body.find((s) => s.type === "AssignmentStatement");
    targetNode = assignStmt.init.find(
      (n) => n?.type === "FunctionDeclaration" && n.range?.[0] === targetRange[0] && n.range?.[1] === targetRange[1]
    );
  } else if (prometheus.detected && prometheus.innerBodyRange) {
    targetRange = prometheus.innerBodyRange;
    targetNode = ast.body[0].arguments[0].base.body[ast.body[0].arguments[0].base.body.length - 1];
  }
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (luaObfuscator?.detected && luaObfuscator.xorFnName && node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === luaObfuscator.xorFnName && node.range) {
      const key = `${node.range[0]}:${node.range[1]}`;
      const decoded = luaObfuscator.decodedCallMap.get(key);
      if (decoded !== void 0) {
        stats.inlinedLookups++;
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: formatLuaLiteral(decoded)
        });
        return;
      }
    }
    if (moonVeil?.detected && moonVeil.xorFnName && node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === moonVeil.xorFnName && node.range) {
      const key = `${node.range[0]}:${node.range[1]}`;
      const decoded = moonVeil.decodedCallMap.get(key);
      if (decoded !== void 0) {
        stats.inlinedLookups++;
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: formatLuaLiteral(decoded)
        });
        return;
      }
    }
    if (prometheus.lookupFnName && node.type === "CallExpression" && node.base?.type === "Identifier" && node.base.name === prometheus.lookupFnName && node.arguments?.length === 1 && node.range) {
      const idx = foldNumericAst(node.arguments[0], stats);
      if (idx !== null && prometheus.lookupMap.has(idx)) {
        const val = prometheus.lookupMap.get(idx);
        stats.inlinedLookups++;
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: formatLuaLiteral(val)
        });
        return;
      }
    }
    if ((node.type === "BinaryExpression" || node.type === "UnaryExpression") && node.range) {
      const folded = foldNumericAst(node, stats);
      if (folded !== null) {
        replacements.push({
          start: node.range[0],
          end: node.range[1],
          text: String(folded)
        });
        return;
      }
    }
    if (node.type === "StringLiteral" && node.range && typeof node.raw === "string") {
      if (/\\(\d{1,3}|x[0-9a-fA-F]{2})/.test(node.raw)) {
        const inner = node.raw.slice(1, -1);
        const unescaped = unescapeLuaString2(inner);
        if (/^[\x20-\x7e\t\r\n]+$/.test(unescaped)) {
          replacements.push({
            start: node.range[0],
            end: node.range[1],
            text: formatLuaLiteral(unescaped)
          });
          return;
        }
      }
    }
    for (const key of Object.keys(node)) {
      if (key === "range" || key === "loc") continue;
      const child = node[key];
      if (Array.isArray(child)) {
        for (const item of child) visit(item);
      } else if (child && typeof child === "object" && child.type) {
        visit(child);
      }
    }
  }
  if (targetNode) {
    visit(targetNode);
  }
  replacements.sort((a, b) => b.start - a.start);
  const [baseOffset, sliceEnd] = targetRange;
  let out = code.slice(baseOffset, sliceEnd);
  let lastAppliedStart = Infinity;
  for (const r of replacements) {
    const relStart = r.start - baseOffset;
    const relEnd = r.end - baseOffset;
    if (relStart < 0 || relEnd > out.length || relEnd > lastAppliedStart) continue;
    out = out.slice(0, relStart) + r.text + out.slice(relEnd);
    lastAppliedStart = relStart;
  }
  return {
    transformedCode: formatLuaCode(out),
    foldedExpressions: stats.foldedExpressions,
    inlinedLookups: stats.inlinedLookups
  };
}
function buildSecurityIndicators(urls, constants, decryptedStrings, calls) {
  const indicators = [];
  const allText = [...urls, ...constants.map((c) => c.value), ...decryptedStrings, ...calls];
  for (const url of urls) {
    if (/discord(app)?\.com\/api\/webhooks/i.test(url)) {
      indicators.push({
        severity: "high",
        category: "Discord Webhook Exfiltration",
        detail: url
      });
    } else {
      indicators.push({
        severity: "medium",
        category: "External Network Endpoint",
        detail: url
      });
    }
  }
  if (allText.some((t) => /loadstring|HttpGet|HttpPost/i.test(t))) {
    indicators.push({
      severity: "medium",
      category: "Dynamic Remote Code Loader",
      detail: "Uses loadstring / HttpGet to fetch and execute external Lua code"
    });
  }
  if (allText.some((t) => /\b(setclipboard|toclipboard)\b/i.test(t))) {
    indicators.push({
      severity: "info",
      category: "Clipboard Access",
      detail: "Reads or writes user clipboard via setclipboard"
    });
  }
  if (allText.some((t) => /\bShutdown\b/.test(t))) {
    indicators.push({
      severity: "info",
      category: "Client Shutdown / Kick Call",
      detail: "References game:Shutdown() or anti-tamper termination"
    });
  }
  return indicators;
}
function buildCleanDeobfuscatedSource(sandbox, astTransformedCode, opts) {
  if (sandbox.calls.length > 0) {
    const cleanLines = [];
    for (let i = 0; i < sandbox.calls.length; i++) {
      const line = sandbox.calls[i];
      if (isPsuWatermarkString(line) || /Protected_by_MoonSec|discord\.gg\/gQEH2uZxUk/i.test(line)) {
        continue;
      }
      if (/^(?:game|Enum|workspace|Workspace)\(\s*\)$/.test(line.trim())) {
        continue;
      }
      const nextLine = sandbox.calls[i + 1];
      if (/^game:HttpGet\(/.test(line) && nextLine && /^local LoadedLib = loadstring\(["']game:HttpGet\(\)["']\)/.test(nextLine)) {
        cleanLines.push(`local LoadedLib = loadstring(${line})()`);
        i++;
        continue;
      }
      cleanLines.push(line);
    }
    if (opts?.preferStaticAst && astTransformedCode.trim().length > 0 && (Boolean(sandbox.error) || cleanLines.length <= 2)) {
      return astTransformedCode;
    }
    if (cleanLines.length > 0) {
      return cleanLines.join("\n");
    }
  }
  return astTransformedCode;
}
function deobfuscateLua(rawCode, options) {
  const startMs = Date.now();
  const inputBytes = Buffer.byteLength(rawCode || "", "utf8");
  const hint = options?.obfuscatorHint || "auto";
  if (!rawCode || !rawCode.trim()) {
    return {
      success: false,
      error: "Input Lua code is empty.",
      obfuscator: "Plain Lua",
      layers: [],
      durationMs: Date.now() - startMs,
      inputBytes: 0,
      outputBytes: 0,
      deobfuscatedCode: "",
      reconstructedTraceCode: "",
      constants: [],
      decryptedRuntimeStrings: [],
      apiCalls: [],
      urls: [],
      securityIndicators: [],
      stats: {
        poolCount: 0,
        readablePoolCount: 0,
        runtimeDecryptedCount: 0,
        foldedExpressions: 0,
        inlinedLookups: 0,
        sandboxCalls: 0
      }
    };
  }
  if (inputBytes > MAX_INPUT_BYTES) {
    return {
      success: false,
      error: `Input exceeds ${(MAX_INPUT_BYTES / 1024 / 1024).toFixed(1)} MB safety limit.`,
      obfuscator: "Plain Lua",
      layers: [],
      durationMs: Date.now() - startMs,
      inputBytes,
      outputBytes: 0,
      deobfuscatedCode: "",
      reconstructedTraceCode: "",
      constants: [],
      decryptedRuntimeStrings: [],
      apiCalls: [],
      urls: [],
      securityIndicators: [],
      stats: {
        poolCount: 0,
        readablePoolCount: 0,
        runtimeDecryptedCount: 0,
        foldedExpressions: 0,
        inlinedLookups: 0,
        sandboxCalls: 0
      }
    };
  }
  const earlyPsu = hint === "PSU-4.5" || hint === "PSU-5.0" || hint === "auto" ? extractPsu(rawCode, hint) : {
    detected: false,
    version: null,
    isDecoyMalformed: false,
    sandboxCode: rawCode,
    poolEntries: [],
    decodedBytes: null,
    hasAntiTamper: false
  };
  const earlyLuraph = !earlyPsu.detected && (hint === "Luraph" || hint === "auto") ? extractLuraph(rawCode, hint) : {
    detected: false,
    version: null,
    tier: null,
    sandboxCode: rawCode,
    poolEntries: [],
    hasCff: false,
    hasAscii85: false,
    hasLphHex: false,
    hasBuffer: false,
    hasAntiTamper: false
  };
  let workingCode = rawCode;
  let usedLuauDesugar = false;
  let ast = null;
  if (!earlyPsu.isDecoyMalformed && !earlyLuraph.detected && inputBytes <= MAX_AST_BYTES) {
    try {
      ast = luaparse2.parse(workingCode, { luaVersion: "5.1", ranges: true });
    } catch {
      try {
        ast = luaparse2.parse(workingCode, { luaVersion: "5.3", ranges: true });
      } catch (e2) {
        const desugared = preprocessLuau(rawCode, false);
        if (desugared.changed) {
          try {
            ast = luaparse2.parse(desugared.code, { luaVersion: "5.3", ranges: true });
            workingCode = desugared.code;
            usedLuauDesugar = true;
          } catch (e3) {
            return {
              success: false,
              error: `Lua parse error: ${e3?.message || e2?.message || "Invalid Lua syntax"}`,
              obfuscator: "Plain Lua",
              layers: [],
              durationMs: Date.now() - startMs,
              inputBytes,
              outputBytes: 0,
              deobfuscatedCode: "",
              reconstructedTraceCode: "",
              constants: [],
              decryptedRuntimeStrings: [],
              apiCalls: [],
              urls: [],
              securityIndicators: [],
              stats: {
                poolCount: 0,
                readablePoolCount: 0,
                runtimeDecryptedCount: 0,
                foldedExpressions: 0,
                inlinedLookups: 0,
                sandboxCalls: 0
              }
            };
          }
        } else {
          return {
            success: false,
            error: `Lua parse error: ${e2?.message || "Invalid Lua syntax"}`,
            obfuscator: "Plain Lua",
            layers: [],
            durationMs: Date.now() - startMs,
            inputBytes,
            outputBytes: 0,
            deobfuscatedCode: "",
            reconstructedTraceCode: "",
            constants: [],
            decryptedRuntimeStrings: [],
            apiCalls: [],
            urls: [],
            securityIndicators: [],
            stats: {
              poolCount: 0,
              readablePoolCount: 0,
              runtimeDecryptedCount: 0,
              foldedExpressions: 0,
              inlinedLookups: 0,
              sandboxCalls: 0
            }
          };
        }
      }
    }
  } else if (!earlyPsu.isDecoyMalformed && !earlyLuraph.detected) {
    const desugared = preprocessLuau(rawCode, false);
    if (desugared.changed) {
      workingCode = desugared.code;
      usedLuauDesugar = true;
    }
  }
  const tryProm = !earlyPsu.detected && !earlyLuraph.detected && (hint === "auto" || hint === "WeAreDevs" || hint === "Prometheus");
  const prometheus = tryProm ? ast ? extractPrometheusOuter(workingCode, ast) : {
    detected: workingCode.includes("wearedevs.net/obfuscator") || /return\s*\(\s*function\s*\(\s*\.\.\.\s*\)/.test(workingCode.slice(0, 400)),
    isWeAreDevs: hint === "WeAreDevs" || workingCode.includes("wearedevs.net/obfuscator"),
    lookupFnName: null,
    poolTableName: null,
    poolEntries: [],
    lookupMap: /* @__PURE__ */ new Map(),
    lookupOffset: null,
    innerBodyRange: null,
    mainVmFnRange: null,
    mainVmParamNames: [],
    envParamName: null,
    hasAntiTamper: false,
    hasEncryptStrings: false,
    hasControlFlowFlattening: true
  } : {
    detected: false,
    isWeAreDevs: false,
    lookupFnName: null,
    poolTableName: null,
    poolEntries: [],
    lookupMap: /* @__PURE__ */ new Map(),
    lookupOffset: null,
    innerBodyRange: null,
    mainVmFnRange: null,
    mainVmParamNames: [],
    envParamName: null,
    hasAntiTamper: false,
    hasEncryptStrings: false,
    hasControlFlowFlattening: false
  };
  const tryLuaObf = hint === "LuaObfuscator" || hint === "auto" && !prometheus.detected;
  const luaObfuscator = tryLuaObf ? extractLuaObfuscator(workingCode, ast) : {
    detected: false,
    isChaoticEvil: false,
    xorFnName: null,
    poolEntries: [],
    decodedCallMap: /* @__PURE__ */ new Map()
  };
  const tryMoonVeil = hint === "MoonVeil-1.4.5" || hint === "MoonVeil-2.0.26" || hint === "auto" && !prometheus.detected && !luaObfuscator.detected;
  const rawMoonVeil = tryMoonVeil ? extractMoonVeil(workingCode, ast) : {
    detected: false,
    version: null,
    isLightXor: false,
    xorFnName: null,
    b64FnName: null,
    poolEntries: [],
    decodedCallMap: /* @__PURE__ */ new Map(),
    hasCff: false,
    hasBinaryLiterals: false
  };
  const moonVeil = rawMoonVeil.detected && (hint === "MoonVeil-1.4.5" || hint === "MoonVeil-2.0.26") ? {
    ...rawMoonVeil,
    version: hint === "MoonVeil-2.0.26" ? "2.0.26" : "v1.4.5"
  } : rawMoonVeil;
  const tryMoonSec = hint === "MoonSec-V2" || hint === "MoonSec-V3" || hint === "auto" && !prometheus.detected && !luaObfuscator.detected && !moonVeil.detected;
  const moonSec = tryMoonSec ? extractMoonSec(workingCode, hint) : {
    detected: false,
    version: null,
    sandboxCode: workingCode,
    poolEntries: [],
    hasAntiTamper: false,
    hasCff: false
  };
  const tryPsu = hint === "PSU-4.5" || hint === "PSU-5.0" || hint === "auto" && !prometheus.detected && !luaObfuscator.detected && !moonVeil.detected && !moonSec.detected;
  const psu = tryPsu ? earlyPsu : {
    detected: false,
    version: null,
    isDecoyMalformed: false,
    sandboxCode: workingCode,
    poolEntries: [],
    decodedBytes: null,
    hasAntiTamper: false
  };
  const tryLuraph = hint === "Luraph" || hint === "auto" && !prometheus.detected && !luaObfuscator.detected && !moonVeil.detected && !moonSec.detected && !psu.detected;
  const luraph = tryLuraph ? earlyLuraph.detected ? earlyLuraph : extractLuraph(rawCode, hint) : {
    detected: false,
    version: null,
    tier: null,
    sandboxCode: workingCode,
    poolEntries: [],
    hasCff: false,
    hasAscii85: false,
    hasLphHex: false,
    hasBuffer: false,
    hasAntiTamper: false
  };
  const tryIb2 = hint === "IronBrew2" || hint === "auto" && !prometheus.detected && !luaObfuscator.detected && !moonVeil.detected && !moonSec.detected && !psu.detected && !luraph.detected;
  const ironbrew = tryIb2 ? extractIronBrew2(workingCode) : { detected: false, sandboxCode: workingCode, decodedBytes: null, poolEntries: [] };
  const forceLuauPrep = moonVeil.detected || luraph.detected || usedLuauDesugar || hint === "MoonVeil-1.4.5" || hint === "MoonVeil-2.0.26" || hint === "Luraph";
  const sandboxSource = psu.detected ? psu.sandboxCode : moonSec.detected ? moonSec.sandboxCode : luraph.detected ? luraph.sandboxCode : forceLuauPrep ? preprocessLuau(
    moonVeil.detected || hint === "MoonVeil-1.4.5" || hint === "MoonVeil-2.0.26" ? rawCode : ironbrew.sandboxCode,
    true
  ).code : ironbrew.sandboxCode;
  let sandbox = psu.isDecoyMalformed ? {
    decryptedStrings: [],
    calls: [],
    urls: [],
    envDump: {
      globalsRead: [],
      globalsWritten: [],
      eventLog: ["[PSU 5.0A] Malformed 1 MB anti-decompiler decoy shell detected; skipped unsafe VM execution."],
      outputLines: [
        "-- PSU v5.0A Decoy Shell: 1 MB malformed anti-decompiler header stripped.",
        "-- Constant character table & VM tail metadata recovered statically."
      ]
    }
  } : runSandboxedExtraction(sandboxSource, ironbrew.decodedBytes, {
    disableStringDump: moonSec.detected && moonSec.version === "V3",
    lphDataBytes: luraph.detected ? luraph.lphDataBytes : null
  });
  if (luraph.detected && luraph.tier === "legacy" && sandbox.error && sandbox.error.includes("SANDBOX_LIMIT_EXCEEDED") && sandbox.calls.length === 0 && sandbox.decryptedStrings.length === 0) {
    const retry = runSandboxedExtraction(sandboxSource, ironbrew.decodedBytes, {
      disableStringDump: moonSec.detected && moonSec.version === "V3",
      lphDataBytes: luraph.lphDataBytes,
      ignoreEmptyProxySetfenv: true
    });
    if (retry.calls.length > 0 || retry.decryptedStrings.length > 0 || !retry.error) {
      sandbox = retry;
    }
  }
  const astTransform = ast ? transformSourceWithAst(workingCode, ast, prometheus, luaObfuscator, moonVeil) : {
    transformedCode: psu.isDecoyMalformed && psu.reconstructedNote ? psu.reconstructedNote : formatLuaCode(workingCode.slice(0, 12e4)),
    foldedExpressions: 0,
    inlinedLookups: 0
  };
  const layers = [];
  let obfuscator = "Plain Lua";
  if (prometheus.detected) {
    layers.push("Custom Base64 String Pool");
    layers.push("Array Slice Reversal");
    if (astTransform.foldedExpressions > 0) layers.push("Numbers-to-Expressions");
    if (prometheus.hasEncryptStrings) layers.push("EncryptStrings (Binary XOR/PRNG)");
    if (prometheus.hasControlFlowFlattening) layers.push("Control-Flow Flattening");
    if (prometheus.hasAntiTamper) layers.push("Anti-Tamper Check");
    layers.push("Proxy Locals & Environment Wrapping");
    if (hint === "WeAreDevs" || prometheus.isWeAreDevs) {
      obfuscator = "WeAreDevs v1.0.0 (Prometheus)";
    } else if (prometheus.hasAntiTamper && prometheus.hasEncryptStrings) {
      obfuscator = "Prometheus (Strong / Anti-Tamper)";
    } else if (prometheus.hasControlFlowFlattening || prometheus.hasEncryptStrings) {
      obfuscator = "Prometheus (Medium)";
    } else if (prometheus.poolEntries.length <= 20 && !prometheus.hasControlFlowFlattening) {
      obfuscator = "Prometheus (Weak)";
    } else {
      obfuscator = "Prometheus (Custom / Unknown)";
    }
  } else if (luaObfuscator.detected) {
    if (luaObfuscator.isChaoticEvil) {
      obfuscator = "LuaObfuscator (ChaoticEvil)";
      if (luaObfuscator.xorFnName) layers.push("Repeating-Key XOR String Preamble");
      layers.push("LOL! RLE Bytecode Stream");
      layers.push("Custom Lua 5.1 Register VM");
      layers.push("Environment & Upvalue Wrapping");
      if (astTransform.foldedExpressions > 0) layers.push("Numbers-to-Expressions");
    } else {
      obfuscator = "LuaObfuscator (ChaoticGood)";
      if (luaObfuscator.xorFnName) layers.push("Inline Repeating-Key XOR Strings");
      if (astTransform.foldedExpressions > 0) layers.push("Numbers-to-Expressions");
      if (/while\s+true\s+do\s+if\s*\(/.test(workingCode)) {
        layers.push("Control-Flow Flattening");
      }
      if (usedLuauDesugar) layers.push("Luau Compound Assignment");
    }
  } else if (moonVeil.detected) {
    if (moonVeil.version === "2.0.26") {
      obfuscator = "MoonVeil (2.0.26)";
      if (moonVeil.hasBinaryLiterals || workingCode.includes("4294967295")) {
        layers.push("Luau Binary Literals & Bitwise MBA");
      }
      if (moonVeil.hasCff) layers.push("Control-Flow Flattening (State Machine)");
      layers.push("Ascii85 / Custom Luau VM");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else {
      obfuscator = "MoonVeil (v1.4.5)";
      if (moonVeil.isLightXor) {
        layers.push("Base64 + Zero-Based XOR Strings");
      } else {
        layers.push("Custom Base64 & Bit32 String Encryption");
        if (moonVeil.hasCff) layers.push("Control-Flow Flattening & Luau Idioms");
        layers.push("MoonVeil Luau Bytecode VM");
      }
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    }
  } else if (moonSec.detected) {
    if (moonSec.version === "V3") {
      obfuscator = "MoonSec (V3)";
      layers.push("Control-Flow Flattened Dispatcher");
      layers.push("Custom Nibble Bytecode Stream");
      layers.push("MoonSec V3 Virtual Machine");
      layers.push("string.dump Anti-Dump Protection");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else {
      obfuscator = "MoonSec (V2)";
      layers.push("_msec VM Dispatch & Custom Opcode Map");
      layers.push("Hex/Expression Constant Decoding");
      if (moonSec.hasAntiTamper) layers.push("Anti-Tamper & Environment Checks");
      if (usedLuauDesugar) layers.push("Luau Compound Assignment");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    }
  } else if (psu.detected) {
    if (psu.version === "5.0") {
      obfuscator = "PSU (5.0)";
      if (psu.isDecoyMalformed) {
        layers.push("Anti-Decompiler Decoy Preamble (1 MB)");
        layers.push("PSU v5.0A Register VM Tail");
        layers.push("Constant Table & Character Map");
      } else {
        layers.push("PSU| LZW Base36 Bytecode Stream");
        layers.push("XOR Rolling-Key String Encryption");
        layers.push("Custom PSU v5.0A Register VM");
      }
      if (psu.hasAntiTamper) layers.push("Tamper & Line-Check Guard");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else {
      obfuscator = "PSU (4.5)";
      layers.push("PSU| LZW Base36 Bytecode Stream");
      layers.push("XOR Rolling-Key String Encryption");
      layers.push("PSU 4.5.A Custom Register VM");
      if (psu.hasAntiTamper) layers.push("Line-Delta & Tamper Protection");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    }
  } else if (luraph.detected) {
    if (luraph.tier === "v15") {
      obfuscator = "Luraph (v15)";
      if (luraph.version) layers.push(`Luraph Version: ${luraph.version}`);
      if (luraph.hasAscii85) layers.push("LPH~ Ascii85 Bytecode Stream");
      if (luraph.hasBuffer) layers.push("Luau Buffer, Vector & Bit32 VM");
      else layers.push("Luraph v15 Luau Virtual Machine");
      if (luraph.hasCff) layers.push("Control-Flow Flattening & Lazy Constant Encryption");
      if (luraph.hasAntiTamper) layers.push("Anti-Tamper & Environment Traps");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else if (luraph.tier === "v14") {
      obfuscator = "Luraph (v14)";
      if (luraph.version) layers.push(`Luraph Version: ${luraph.version}`);
      if (luraph.hasAscii85) layers.push("LPH~ Ascii85 Bytecode Stream");
      if (luraph.hasBuffer) layers.push("Luau Buffer & Bit32 VM");
      else layers.push("Luraph v14 Luau Virtual Machine");
      if (luraph.hasCff) layers.push("Control-Flow Flattening & Numeric Obfuscation");
      if (luraph.hasAntiTamper) layers.push("Anti-Tamper & Environment Integrity Checks");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else if (luraph.tier === "v13") {
      obfuscator = "Luraph (v13)";
      if (luraph.version) layers.push(`Luraph Version: ${luraph.version}`);
      if (luraph.hasAscii85) layers.push("LPH~ Ascii85 Bytecode Stream");
      layers.push("Control-Flow Flattened Dispatcher & Bit32 VM");
      if (luraph.hasAntiTamper) layers.push("Anti-Tamper & Environment Checks");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    } else {
      obfuscator = "Luraph (v1\u2013v12)";
      if (luraph.version) layers.push(`Luraph Version: ${luraph.version}`);
      if (luraph.hasLphHex) layers.push("LPH| Hex-LZW Stage Decompression");
      layers.push("Memcorrupt Custom Lua 5.1 Register VM");
      if (luraph.hasAntiTamper) layers.push("Environment & Upvalue Guard");
      if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    }
  } else if (ironbrew.detected) {
    obfuscator = "IronBrew2 (Lua VM)";
    layers.push("LZW Base36 Bytecode Stream");
    layers.push("XOR-Encrypted Chunk Deserializer");
    layers.push("Custom Lua 5.1 Register VM");
    layers.push("Environment Upvalue Wrapping");
    if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
  } else if (/\\(\d{3}|x[0-9a-fA-F]{2})/.test(workingCode) || workingCode.split("\n").length <= 3) {
    obfuscator = "Minified / Escaped Lua";
    if (astTransform.foldedExpressions > 0) layers.push("Constant Arithmetic Folding");
    layers.push("String Escape Decoding");
  }
  if (hint !== "auto") {
    layers.unshift(`Target Mode: ${hint}`);
  }
  let allConstants = luaObfuscator.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? luaObfuscator.poolEntries : moonVeil.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? moonVeil.poolEntries : moonSec.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? moonSec.poolEntries : psu.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? psu.poolEntries : luraph.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? luraph.poolEntries : ironbrew.poolEntries.length > 0 && prometheus.poolEntries.length === 0 ? ironbrew.poolEntries : [
    ...prometheus.poolEntries,
    ...luaObfuscator.poolEntries,
    ...moonVeil.poolEntries,
    ...moonSec.poolEntries,
    ...psu.poolEntries,
    ...luraph.poolEntries,
    ...ironbrew.poolEntries
  ];
  if ((moonVeil.detected || moonSec.detected || psu.detected || luraph.detected) && allConstants.length === 0 && (sandbox.decryptedStrings.length > 0 || sandbox.payloadStrings && sandbox.payloadStrings.length > 0)) {
    const seen = /* @__PURE__ */ new Set();
    let mvIdx = 1;
    const mergedPool = [
      ...sandbox.decryptedStrings,
      ...sandbox.payloadStrings || []
    ];
    allConstants = mergedPool.filter((s) => {
      if (seen.has(s) || isPrometheusNoiseIdentifier(s) || isPsuWatermarkString(s) || isLuraphNoiseString(s)) {
        return false;
      }
      seen.add(s);
      return true;
    }).map((s) => classifyConstant(mvIdx++, s, false));
  }
  const readableConstants = allConstants.filter(
    (c) => c.kind !== "encrypted_binary" && !isPrometheusNoiseIdentifier(c.value) && !isLuraphNoiseString(c.value)
  );
  const urlSet = new Set(
    sandbox.urls.filter((u) => !isPsuWatermarkString(u) && !isLuraphWatermarkString(u))
  );
  for (const c of allConstants) {
    if (c.kind === "url" && !isPsuWatermarkString(c.value) && !isLuraphWatermarkString(c.value)) {
      urlSet.add(c.value);
    }
    const m = c.value.match(/https?:\/\/[^\s"'`<>)]+/gi);
    if (m) {
      m.filter((u) => !isPsuWatermarkString(u) && !isLuraphWatermarkString(u)).forEach(
        (u) => urlSet.add(u)
      );
    }
  }
  const urls = Array.from(urlSet);
  const decryptedRuntimeStrings = sandbox.decryptedStrings.filter(
    (s) => !isPrometheusNoiseIdentifier(s) && !isPsuWatermarkString(s) && !isLuraphNoiseString(s)
  );
  const filteredApiCalls = sandbox.calls.filter(
    (c) => !isPsuWatermarkString(c) && !isLuraphWatermarkString(c) && !/Protected_by_MoonSec|discord\.gg\/gQEH2uZxUk/i.test(c)
  );
  const securityIndicators = buildSecurityIndicators(
    urls,
    allConstants,
    decryptedRuntimeStrings,
    filteredApiCalls
  );
  let deobfuscatedCode;
  if (psu.isDecoyMalformed && psu.reconstructedNote) {
    deobfuscatedCode = psu.reconstructedNote;
  } else if (luraph.detected && filteredApiCalls.length === 0) {
    const report = [
      `-- Luraph ${luraph.version || luraph.tier || "v14"} Analysis Report`,
      `-- Full devirtualization did not complete in the sandbox; raw obfuscated source was not echoed back.`
    ];
    if (luraph.lphDataBytes && luraph.lphDataBytes.length > 0) {
      report.push(`-- Stage-1 LZMA bytecode decoded: ${luraph.lphDataBytes.length} bytes`);
    }
    if (sandbox.zstdDecompressedBytes && sandbox.zstdDecompressedBytes > 0) {
      report.push(`-- EncodingService Zstd payload decoded: ${sandbox.zstdDecompressedBytes} bytes`);
    }
    if (sandbox.error) {
      report.push(`-- Sandbox status: ${sandbox.error.replace(/\r?\n/g, " ").slice(0, 220)}`);
    } else {
      report.push(`-- Sandbox status: completed with 0 captured top-level API calls`);
    }
    report.push(
      `-- Recovered constants: ${readableConstants.length} | Runtime strings: ${decryptedRuntimeStrings.length} | URLs: ${urls.length}`
    );
    if (urls.length > 0) {
      report.push("", "-- Detected URLs");
      for (const u of urls.slice(0, 50)) report.push(`--   ${u}`);
    }
    if (readableConstants.length > 0) {
      report.push("", "-- Recovered Constants (filtered)");
      report.push("return {");
      report.push("    strings = {");
      for (const c of readableConstants.slice(0, 400)) {
        const esc = c.value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n");
        report.push(`        "${esc}",`);
      }
      report.push("    },");
      report.push("}");
    }
    deobfuscatedCode = report.join("\n");
  } else {
    deobfuscatedCode = buildCleanDeobfuscatedSource(sandbox, astTransform.transformedCode, {
      preferStaticAst: moonVeil.detected && moonVeil.isLightXor && astTransform.inlinedLookups > 0
    });
  }
  return {
    success: true,
    obfuscator,
    selectedObfuscator: hint,
    layers,
    durationMs: Date.now() - startMs,
    inputBytes,
    outputBytes: Buffer.byteLength(deobfuscatedCode, "utf8"),
    deobfuscatedCode,
    reconstructedTraceCode: astTransform.transformedCode,
    constants: allConstants,
    decryptedRuntimeStrings,
    apiCalls: filteredApiCalls,
    urls,
    securityIndicators,
    envDump: sandbox.envDump,
    stats: {
      poolCount: allConstants.length,
      readablePoolCount: readableConstants.length,
      runtimeDecryptedCount: decryptedRuntimeStrings.length,
      foldedExpressions: astTransform.foldedExpressions,
      inlinedLookups: astTransform.inlinedLookups,
      sandboxCalls: filteredApiCalls.length,
      sandboxError: sandbox.error
    }
  };
}

// ../engine/botDeobfuscatorEntry.js
import { beautifyLua } from "./luaBeautifier.js";
import { runExternalAdapter } from "./runnerBridge.js";
function unescapeLuaString3(raw) {
  let out = raw;
  out = out.replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => {
    const code = parseInt(hex, 16);
    if (code >= 32 && code <= 126 && code !== 34 && code !== 92) {
      return String.fromCharCode(code);
    }
    return `\\x${hex}`;
  });
  out = out.replace(/\\(\d{1,3})/g, (_, dec) => {
    const code = parseInt(dec, 10);
    if (code >= 32 && code <= 126 && code !== 34 && code !== 92) {
      return String.fromCharCode(code);
    }
    return `\\${dec}`;
  });
  return out;
}
function decodeStringLiterals(source) {
  let decodedCount = 0;
  const code = source.replace(/(["'])((?:\\.|(?!\1)[^\\\r\n])*)\1/g, (full, quote, inner) => {
    if (!/\\(?:x[0-9a-fA-F]{2}|\d{1,3})/.test(inner)) return full;
    const unescaped = unescapeLuaString3(inner);
    if (unescaped !== inner) {
      decodedCount += 1;
      return `${quote}${unescaped}${quote}`;
    }
    return full;
  });
  return { code, decodedCount };
}
function foldStringCharCalls(source) {
  let foldedCount = 0;
  const code = source.replace(
    /string\.char\s*\(\s*(\d{1,3}(?:\s*,\s*\d{1,3})*)\s*\)/g,
    (full, list) => {
      const nums = list.split(",").map((s) => Number(s.trim()));
      if (nums.some((n) => !Number.isInteger(n) || n < 32 || n > 126)) return full;
      const str = nums.map((n) => String.fromCharCode(n)).join("").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
      foldedCount += 1;
      return `"${str}"`;
    }
  );
  return { code, foldedCount };
}
function foldTableConcatLiterals(source) {
  let foldedCount = 0;
  const code = source.replace(
    /table\.concat\s*\(\s*\{\s*((?:"(?:\\.|[^"\\])*"\s*,\s*)*"(?:\\.|[^"\\])*")\s*\}\s*\)/g,
    (full, items) => {
      const parts = [];
      const re = /"((?:\\.|[^"\\])*)"/g;
      let m;
      while ((m = re.exec(items)) !== null) parts.push(m[1]);
      if (parts.length < 2) return full;
      foldedCount += 1;
      return `"${parts.join("")}"`;
    }
  );
  return { code, foldedCount };
}
function foldSimpleArithmetic(source) {
  let foldedCount = 0;
  let code = source;
  const re = /\(\s*(-?\d+)\s*([+\-*])\s*(-?\d+)\s*\)/g;
  for (let pass = 0; pass < 3; pass += 1) {
    let changed = false;
    code = code.replace(re, (full, aStr, op, bStr) => {
      const a = Number(aStr);
      const b = Number(bStr);
      if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return full;
      let res = 0;
      if (op === "+") res = a + b;
      else if (op === "-") res = a - b;
      else if (op === "*") res = a * b;
      if (!Number.isSafeInteger(res)) return full;
      foldedCount += 1;
      changed = true;
      return String(res);
    });
    if (!changed) break;
  }
  return { code, foldedCount };
}
function extractPrintableStringPool(source) {
  const seen = /* @__PURE__ */ new Set();
  const re = /(["'])((?:\\.|(?!\1)[^\\\r\n]){2,240})\1/g;
  let m;
  while ((m = re.exec(source)) !== null) {
    const val = unescapeLuaString3(m[2]);
    if (val.length >= 2 && /[A-Za-z0-9]/.test(val)) {
      seen.add(val);
    }
    if (seen.size >= 300) break;
  }
  return Array.from(seen);
}
function resolveEngineHint(targetId, source) {
  const head = String(source || "").slice(0, 4e3);
  if (targetId === "prometheus") {
    return /wearedevs\.net\/obfuscator/i.test(head) ? "WeAreDevs" : "Prometheus";
  }
  if (targetId === "moonveil") {
    return /2\.0\.26/.test(head) ? "MoonVeil-2.0.26" : "MoonVeil-1.4.5";
  }
  if (targetId === "luaobfuscator") return "LuaObfuscator";
  if (targetId === "ironbrew2") return "IronBrew2";
  if (targetId === "moonsec") {
    return /MoonSec\s*V2|Protected_by_MoonSecV2/i.test(head) ? "MoonSec-V2" : "MoonSec-V3";
  }
  if (targetId === "luraph") return "Luraph";
  return "auto";
}
async function runDeobfuscator(target, source, onProgress) {
  const startedAt = Date.now();
  const steps = target.steps || ["Parsing source", "Analyzing layers", "Preparing download"];
  const emit = async (idx) => {
    if (onProgress) await onProgress(idx, steps, Date.now() - startedAt);
  };
  await emit(0);
  const detection = detectObfuscator(source);
  const matched = matchesObfuscator(source, target.id);
  const hasExplicitMismatch = !matched && detection.detected && detection.best?.id !== target.id;
  const noLayerFound = !matched && source.trim().length > 0;
  if (hasExplicitMismatch || noLayerFound) {
    const externalAttempt = await runExternalAdapter("deobf", target.id, source).catch(() => null);
    if (!externalAttempt?.output) {
      const err = new Error(formatPromNotFoundError(target.name));
      err.code = "PROM-102";
      err.obfuscatorName = target.name;
      throw err;
    }
    return {
      output: externalAttempt.output,
      filename: "deobfuscated.lua",
      elapsedMs: Date.now() - startedAt,
      mode: "external",
      stats: { decodedStrings: 0, foldedCalls: 0, foldedMath: 0, extractedConstants: 0 }
    };
  }
  await emit(1);
  const external = await runExternalAdapter("deobf", target.id, source);
  if (external?.output && external.output.trim().length > 0) {
    await emit(steps.length - 1);
    return {
      output: external.output,
      filename: "deobfuscated.lua",
      elapsedMs: Date.now() - startedAt,
      mode: "external",
      stats: { decodedStrings: 0, foldedCalls: 0, foldedMath: 0, extractedConstants: 0 }
    };
  }
  await emit(Math.min(2, steps.length - 1));
  const hint = resolveEngineHint(target.id, source);
  let engineResult = null;
  try {
    engineResult = deobfuscateLua(source, { obfuscatorHint: hint });
  } catch {
    engineResult = null;
  }
  await emit(Math.min(4, steps.length - 1));
  const recoveredCode = (engineResult?.deobfuscatedCode || engineResult?.reconstructedTraceCode || "").trim();
  if (engineResult?.success && recoveredCode.length > 0) {
    await emit(steps.length - 1);
    const decodedStrings = engineResult.stats?.runtimeDecryptedCount || engineResult.decryptedRuntimeStrings?.length || 0;
    const foldedCalls = (engineResult.stats?.inlinedLookups || 0) + (engineResult.stats?.sandboxCalls || 0);
    const foldedMath = engineResult.stats?.foldedExpressions || 0;
    const extractedConstants = engineResult.constants?.length || engineResult.stats?.poolCount || 0;
    return {
      output: `${recoveredCode}
`,
      filename: "deobfuscated.lua",
      elapsedMs: Date.now() - startedAt,
      mode: "engine",
      stats: {
        decodedStrings,
        foldedCalls,
        foldedMath,
        extractedConstants
      }
    };
  }
  const strPass = decodeStringLiterals(source);
  const charPass = foldStringCharCalls(strPass.code);
  const concatPass = foldTableConcatLiterals(charPass.code);
  const mathPass = foldSimpleArithmetic(concatPass.code);
  const constants = extractPrintableStringPool(mathPass.code);
  const formatted = beautifyLua(mathPass.code);
  await emit(steps.length - 1);
  const headerLines = [
    `-- Static fallback (${target.name})`,
    ...engineResult?.stats?.sandboxError ? [`-- Engine note: ${engineResult.stats.sandboxError}`] : [],
    `-- Decoded escaped strings: ${strPass.decodedCount}`,
    `-- Folded string.char calls: ${charPass.foldedCount}`,
    `-- Folded table.concat calls: ${concatPass.foldedCount}`,
    `-- Folded constant expressions: ${mathPass.foldedCount}`,
    `-- Extracted readable constants: ${constants.length}`
  ];
  return {
    output: `${headerLines.join("\n")}

${formatted}`,
    filename: "deobfuscated.lua",
    elapsedMs: Date.now() - startedAt,
    mode: "static",
    stats: {
      decodedStrings: strPass.decodedCount,
      foldedCalls: charPass.foldedCount + concatPass.foldedCount,
      foldedMath: mathPass.foldedCount,
      extractedConstants: constants.length
    }
  };
}
export {
  deobfuscateLua,
  runDeobfuscator,
  unescapeLuaString3 as unescapeLuaString
};
