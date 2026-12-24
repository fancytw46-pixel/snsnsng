/**
 * Token-aware Lua / Luau beautifier.
 * Safely preserves strings, long brackets, and comments while normalizing indentation.
 */

const INDENT_OPEN = new Set(['function', 'then', 'do', 'repeat', '{']);
const INDENT_CLOSE = new Set(['end', 'until', '}']);
const INDENT_MID = new Set(['else', 'elseif']);

function tokenizeLua(input) {
  const src = String(input || '').replace(/\r\n/g, '\n');
  const tokens = [];
  let i = 0;
  const len = src.length;

  while (i < len) {
    const ch = src[i];

    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Comments
    if (ch === '-' && src[i + 1] === '-') {
      const longMatch = src.slice(i + 2).match(/^\[(=*)\[/);
      if (longMatch) {
        const closeTag = `]${longMatch[1]}]`;
        const endIdx = src.indexOf(closeTag, i + 2 + longMatch[0].length);
        const raw = endIdx === -1 ? src.slice(i) : src.slice(i, endIdx + closeTag.length);
        tokens.push({ type: 'comment', value: raw });
        i += raw.length;
        continue;
      }
      const nl = src.indexOf('\n', i);
      const raw = nl === -1 ? src.slice(i) : src.slice(i, nl);
      tokens.push({ type: 'comment', value: raw });
      i += raw.length;
      continue;
    }

    // Long string literal
    if (ch === '[') {
      const longMatch = src.slice(i).match(/^\[(=*)\[/);
      if (longMatch) {
        const closeTag = `]${longMatch[1]}]`;
        const endIdx = src.indexOf(closeTag, i + longMatch[0].length);
        const raw = endIdx === -1 ? src.slice(i) : src.slice(i, endIdx + closeTag.length);
        tokens.push({ type: 'string', value: raw });
        i += raw.length;
        continue;
      }
    }

    // Quoted strings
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
      tokens.push({ type: 'string', value: src.slice(i, j) });
      i = j;
      continue;
    }

    // Numbers
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(src[i + 1] || ''))) {
      const match = src.slice(i).match(/^(?:0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)/);
      const val = match ? match[0] : ch;
      tokens.push({ type: 'number', value: val });
      i += val.length;
      continue;
    }

    // Identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      const match = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
      const val = match ? match[0] : ch;
      tokens.push({ type: 'ident', value: val });
      i += val.length;
      continue;
    }

    // Multi-char operators
    const three = src.slice(i, i + 3);
    if (three === '...' || three === '..=') {
      tokens.push({ type: 'sym', value: three });
      i += 3;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (['==', '~=', '<=', '>=', '..', '+=', '-=', '*=', '/=', '%=', '^=', '//', '::', '->'].includes(two)) {
      tokens.push({ type: 'sym', value: two });
      i += 2;
      continue;
    }

    tokens.push({ type: 'sym', value: ch });
    i += 1;
  }

  return tokens;
}

export function beautifyLua(source) {
  const tokens = tokenizeLua(source);
  if (!tokens.length) return '';

  const lines = [];
  let line = '';
  let indent = 0;

  const pushLine = () => {
    const trimmed = line.trim();
    if (trimmed.length > 0) {
      lines.push(`${'    '.repeat(Math.max(0, indent))}${trimmed}`);
    }
    line = '';
  };

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const prev = tokens[i - 1] || null;
    const next = tokens[i + 1] || null;

    if (tok.type === 'comment') {
      pushLine();
      lines.push(`${'    '.repeat(Math.max(0, indent))}${tok.value}`);
      continue;
    }

    if (INDENT_CLOSE.has(tok.value)) {
      pushLine();
      indent = Math.max(0, indent - 1);
      line = tok.value;
      if (tok.value === '}') {
        if (next && [',', ';', ')', ']'].includes(next.value)) continue;
      }
      pushLine();
      continue;
    }

    if (INDENT_MID.has(tok.value)) {
      pushLine();
      indent = Math.max(0, indent - 1);
      line = tok.value;
      if (tok.value === 'else') {
        pushLine();
        indent += 1;
      }
      continue;
    }

    if (tok.value === ';') {
      pushLine();
      continue;
    }

    if (tok.value === 'local' && prev && ![';', 'then', 'do', 'else', 'repeat', '{', '('].includes(prev.value)) {
      pushLine();
    }

    if (
      tok.value === 'return' &&
      prev &&
      ![';', 'then', 'do', 'else', 'repeat', '(', '=', '{'].includes(prev.value)
    ) {
      pushLine();
    }

    // Decide spacing before token
    const noSpaceBefore = ['.', ':', ',', ';', ')', ']', '}', '('].includes(tok.value);
    const noSpaceAfter = prev && ['.', ':', '(', '[', '{', '#'].includes(prev.value);
    const needsSpace =
      line.length > 0 &&
      !noSpaceBefore &&
      !noSpaceAfter &&
      !(prev?.type === 'ident' && tok.value === '[');

    line += (needsSpace ? ' ' : '') + tok.value;

    if (INDENT_OPEN.has(tok.value)) {
      if (tok.value === 'function') {
        // Indent only after parameter list closes
        continue;
      }
      pushLine();
      indent += 1;
      continue;
    }

    if (tok.value === ')' && isClosingFunctionHeader(tokens, i)) {
      pushLine();
      indent += 1;
    }
  }

  pushLine();
  return `${lines.join('\n')}\n`;
}

function isClosingFunctionHeader(tokens, closeIdx) {
  let depth = 0;
  for (let i = closeIdx; i >= 0; i -= 1) {
    if (tokens[i].value === ')') depth += 1;
    else if (tokens[i].value === '(') {
      depth -= 1;
      if (depth === 0) {
        for (let j = i - 1; j >= Math.max(0, i - 5); j -= 1) {
          if (tokens[j].value === 'function') return true;
          if (['=', ';', ',', 'return', 'end', 'then', 'do'].includes(tokens[j].value)) return false;
        }
        return false;
      }
    }
  }
  return false;
}

export { tokenizeLua };
