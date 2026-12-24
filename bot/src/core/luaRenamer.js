import { tokenizeLua } from './luaBeautifier.js';

const LUA_KEYWORDS = new Set([
  'and', 'break', 'do', 'else', 'elseif', 'end', 'false', 'for', 'function',
  'goto', 'if', 'in', 'local', 'nil', 'not', 'or', 'repeat', 'return',
  'then', 'true', 'until', 'while', 'continue', 'type', 'export',
]);

const LUA_GLOBALS = new Set([
  '_G', '_ENV', '_VERSION', 'assert', 'collectgarbage', 'dofile', 'error',
  'getfenv', 'getmetatable', 'ipairs', 'load', 'loadfile', 'loadstring',
  'module', 'next', 'pairs', 'pcall', 'print', 'rawequal', 'rawget', 'rawlen',
  'rawset', 'require', 'select', 'setfenv', 'setmetatable', 'tonumber',
  'tostring', 'type', 'typeof', 'unpack', 'xpcall', 'string', 'table', 'math',
  'bit', 'bit32', 'os', 'io', 'debug', 'coroutine', 'utf8', 'buffer',
  'game', 'workspace', 'script', 'Instance', 'Vector2', 'Vector3', 'CFrame',
  'Color3', 'UDim', 'UDim2', 'Enum', 'task', 'wait', 'spawn', 'delay',
  'tick', 'time', 'warn', 'shared', 'self',
]);

function looksObfuscatedIdent(name) {
  if (LUA_KEYWORDS.has(name) || LUA_GLOBALS.has(name)) return false;
  if (/^[Il1O0_]{5,}$/.test(name)) return true;
  if (/^_[a-f0-9]{6,}$/i.test(name)) return true;
  if (/^[a-zA-Z]\d{3,}$/.test(name)) return true;
  if (/^v\d{2,}$/.test(name)) return true;
  if (name.length >= 16 && /^[A-Za-z0-9_]+$/.test(name) && (name.match(/[A-Z]/g) || []).length >= 5) {
    return true;
  }
  return false;
}

/**
 * Safely renames obfuscated Lua identifiers outside of strings, comments,
 * and property accessors (`.foo` / `:bar`).
 */
export function renameLuaIdentifiers(source) {
  const src = String(source || '');
  const tokens = tokenizeLua(src);
  const renameMap = new Map();
  let counter = 1;

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const prev = tokens[i - 1];
    if (tok.type !== 'ident') continue;
    if (prev && (prev.value === '.' || prev.value === ':')) continue;
    if (!looksObfuscatedIdent(tok.value)) continue;

    if (!renameMap.has(tok.value)) {
      renameMap.set(tok.value, `var_${counter}`);
      counter += 1;
    }
  }

  if (renameMap.size === 0) {
    return {
      code: src,
      renamedCount: 0,
      map: [],
    };
  }

  // Rewrite using regex over non-string / non-comment spans
  let out = '';
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];

    // Comments
    if (ch === '-' && src[i + 1] === '-') {
      const longMatch = src.slice(i + 2).match(/^\[(=*)\[/);
      if (longMatch) {
        const closeTag = `]${longMatch[1]}]`;
        const endIdx = src.indexOf(closeTag, i + 2 + longMatch[0].length);
        const end = endIdx === -1 ? len : endIdx + closeTag.length;
        out += src.slice(i, end);
        i = end;
        continue;
      }
      const nl = src.indexOf('\n', i);
      const end = nl === -1 ? len : nl;
      out += src.slice(i, end);
      i = end;
      continue;
    }

    // Long string
    if (ch === '[') {
      const longMatch = src.slice(i).match(/^\[(=*)\[/);
      if (longMatch) {
        const closeTag = `]${longMatch[1]}]`;
        const endIdx = src.indexOf(closeTag, i + longMatch[0].length);
        const end = endIdx === -1 ? len : endIdx + closeTag.length;
        out += src.slice(i, end);
        i = end;
        continue;
      }
    }

    // Quoted string
    if (ch === '"' || ch === "'") {
      let j = i + 1;
      while (j < len) {
        if (src[j] === '\\') {
          j += 2;
          continue;
        }
        if (src[j] === ch) {
          j += 1;
          break;
        }
        j += 1;
      }
      out += src.slice(i, j);
      i = j;
      continue;
    }

    // Identifier
    if (/[A-Za-z_]/.test(ch)) {
      const match = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      const ident = match[0];
      const prevChar = i > 0 ? src[i - 1] : '';
      if (prevChar !== '.' && prevChar !== ':' && renameMap.has(ident)) {
        out += renameMap.get(ident);
      } else {
        out += ident;
      }
      i += ident.length;
      continue;
    }

    out += ch;
    i += 1;
  }

  return {
    code: out,
    renamedCount: renameMap.size,
    map: Array.from(renameMap.entries()).slice(0, 50),
  };
}
