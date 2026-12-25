// Reads a tape: a small script that says which commands the demo runs and how
// it should look. One instruction per line.
//
//   $ npm test          type the command, run it for real, show what it prints
//   > some text         print a line without running anything
//   @pause 2            everything starting with @ is a setting or an action
//   # a comment

const SETTINGS = {
  title: 'string', output: 'string', theme: 'string', window: 'string',
  cols: 'int', rows: 'rows', 'font-size': 'number', padding: 'number',
  hold: 'number', loop: 'bool', progress: 'bool', cursor: 'bool',
  pty: 'string', redact: 'bool', 'end-prompt': 'bool', 'max-rows': 'int',
};

// Settings that can change part of the way through a tape.
const STATEFUL = {
  prompt: 'string', 'prompt-color': 'string', typing: 'typing', speed: 'number',
  'max-idle': 'number', shell: 'string', cwd: 'string', timeout: 'number', gap: 'int',
};

const ACTIONS = ['pause', 'caption', 'highlight', 'clear', 'hide', 'show', 'type', 'wait', 'send', 'key', 'sleep', 'env', 'replace', 'volatile', 'size'];

const KEYS = {
  enter: '\r', return: '\r', tab: '\t', space: ' ', esc: '\x1b', escape: '\x1b', backspace: '\x7f',
  up: '\x1b[A', down: '\x1b[B', right: '\x1b[C', left: '\x1b[D', home: '\x1b[H', end: '\x1b[F',
  delete: '\x1b[3~', pageup: '\x1b[5~', pagedown: '\x1b[6~',
};

export class TapeError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message);
    this.name = 'TapeError';
    this.line = line;
  }
}

// VHS, the GIF recorder, also keeps its scripts in .tape files. Its lines
// start with a word such as Output, Set or Type, which no nogif line does.
const VHS_LINE = /^\s*(?:Output|Require|Set|Type(?:@\S+)?|Sleep|Enter|Hide|Show|Env|Source|Wait(?:\+\w+)?(?:@\S+)?|Screenshot|Copy|Paste|Backspace|Delete|Insert|Tab|Space|Escape|Up|Down|Left|Right|PageUp|PageDown|Home|End|Ctrl\+\S+|Alt\+\S+|Shift\+\S+)(?:\s|$)/;

/** True when the text is a tape for VHS, not for nogif. */
export function isVhsTape(text) {
  for (const line of String(text).replace(/^\ufeff/, '').split(/\r?\n/)) {
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;
    return VHS_LINE.test(line);
  }
  return false;
}

/** Turn escapes such as \e, \x1b, \033, \t and \n into the real characters. */
export function unescape(s) {
  return s.replace(/\\(e|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|0[0-7]{2}|[nrt\\"'])/g, (m, c) => {
    if (c === 'e') return '\x1b';
    if (c === 'n') return '\n';
    if (c === 'r') return '\r';
    if (c === 't') return '\t';
    if (c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16));
    if (c[0] === 'u') return String.fromCharCode(parseInt(c.slice(1), 16));
    if (c[0] === '0') return String.fromCharCode(parseInt(c, 8));
    return c;
  });
}

function value(raw) {
  const s = raw.trim();
  if (s.length >= 2 && ((s[0] === '"' && s.endsWith('"')) || (s[0] === "'" && s.endsWith("'")))) return unescape(s.slice(1, -1));
  return s;
}

function bool(v, line, name) {
  const s = v.toLowerCase();
  if (['', 'on', 'yes', 'true', '1'].includes(s)) return true;
  if (['off', 'no', 'false', '0'].includes(s)) return false;
  throw new TapeError(`@${name} takes on or off, not "${v}"`, line);
}

function number(v, line, name, min = 0, max = 100000) {
  if (v.trim() === '') throw new TapeError(`@${name} needs a number`, line);
  const n = Number(v.replace(/(ms|s)$/i, (u) => (u.toLowerCase() === 'ms' ? 'e-3' : '')));
  if (!Number.isFinite(n) || n < min || n > max) throw new TapeError(`@${name} needs a number between ${min} and ${max}, not "${v}"`, line);
  return n;
}

/** Parse "/regex/flags" or plain text into { pattern, regex, flags }. */
export function parsePattern(raw, line) {
  const s = raw.trim();
  const m = /^\/(.+)\/([a-z]*)$/s.exec(s);
  if (m) {
    try {
      new RegExp(m[1], m[2].replace(/[^imsu]/g, ''));
    } catch (e) {
      throw new TapeError(`that is not a valid pattern: ${e.message}`, line);
    }
    return { pattern: m[1], regex: true, flags: m[2].replace(/[^imsu]/g, '') };
  }
  return { pattern: value(s), regex: false, flags: '' };
}

/**
 * @param {string} text the tape
 * @returns {{ settings: object, steps: object[] }}
 */
export function parseTape(text) {
  const settings = {};
  const steps = [];
  const rawLines = String(text).replace(/^\ufeff/, '').split(/\r?\n/);
  let lastCommand = null;
  if (isVhsTape(text)) {
    throw new TapeError('This is a tape for VHS. nogif tapes are written differently: each command sits on a line of its own after a $ sign. Run "nogif init" to see one.');
  }

  for (let i = 0; i < rawLines.length; i++) {
    const lineNo = i + 1;
    let line = rawLines[i];
    if (/^\s*$/.test(line) || /^\s*#/.test(line)) continue;

    if (/^\s*\$/.test(line)) {
      let cmd = line.replace(/^\s*\$\s?/, '');
      while (cmd.endsWith('\\') && i + 1 < rawLines.length) {
        cmd = cmd.slice(0, -1).trimEnd() + ' ' + rawLines[++i].trim();
      }
      cmd = cmd.trim();
      if (!cmd) throw new TapeError('a $ line needs a command after it', lineNo);
      lastCommand = { type: 'cmd', command: cmd, script: [], line: lineNo };
      steps.push(lastCommand);
      continue;
    }

    if (/^\s*>/.test(line)) {
      steps.push({ type: 'out', text: unescape(line.replace(/^\s*> ?/, '')), line: lineNo });
      lastCommand = null;
      continue;
    }

    const m = /^\s*@([A-Za-z][\w-]*)(?:\s+(.*))?$/.exec(line);
    if (!m) throw new TapeError(`lines start with $, >, @ or #. Got: ${line.trim().slice(0, 40)}`, lineNo);
    const name = m[1].toLowerCase().replace(/_/g, '-');
    const rest = (m[2] || '').trim();

    if (name in SETTINGS) {
      settings[camel(name)] = typed(SETTINGS[name], rest, lineNo, name);
      continue;
    }
    if (name in STATEFUL) {
      steps.push({ type: 'set', key: camel(name), value: typed(STATEFUL[name], rest, lineNo, name), line: lineNo });
      continue;
    }

    switch (name) {
      case 'size': {
        const s = /^(\d+)\s*[x×]\s*(\d+|auto)$/i.exec(rest);
        if (!s) throw new TapeError('@size looks like 80x24 or 80xauto', lineNo);
        settings.cols = typed('int', s[1], lineNo, 'size');
        settings.rows = typed('rows', s[2], lineNo, 'size');
        break;
      }
      case 'pause':
        steps.push({ type: 'pause', seconds: number(rest, lineNo, 'pause', 0, 120), line: lineNo });
        lastCommand = null;
        break;
      case 'sleep':
        if (!lastCommand) throw new TapeError('@sleep belongs right after a $ command. Use @pause between commands', lineNo);
        lastCommand.script.push({ do: 'sleep', seconds: number(rest, lineNo, 'sleep', 0, 120) });
        break;
      case 'wait':
        if (!lastCommand) throw new TapeError('@wait belongs right after a $ command', lineNo);
        if (!rest) throw new TapeError('@wait needs the text to wait for', lineNo);
        lastCommand.script.push({ do: 'wait', ...parsePattern(rest, lineNo) });
        break;
      case 'send':
        if (!lastCommand) throw new TapeError('@send belongs right after a $ command', lineNo);
        lastCommand.script.push({ do: 'send', text: value(rest) });
        break;
      case 'key': {
        if (!lastCommand) throw new TapeError('@key belongs right after a $ command', lineNo);
        if (!rest) throw new TapeError('@key needs a key name, such as enter or down', lineNo);
        for (const part of rest.split(/\s+/)) lastCommand.script.push({ do: 'key', data: keyData(part, lineNo), name: part });
        break;
      }
      case 'caption':
        steps.push({ type: 'caption', text: ['', 'off', 'none'].includes(rest.toLowerCase()) ? '' : value(rest), line: lineNo });
        break;
      case 'highlight':
        if (!rest) throw new TapeError('@highlight needs the text to point at', lineNo);
        steps.push({ type: 'highlight', ...parsePattern(rest, lineNo), line: lineNo });
        break;
      case 'clear': steps.push({ type: 'clear', line: lineNo }); lastCommand = null; break;
      case 'hide': steps.push({ type: 'hide', line: lineNo }); lastCommand = null; break;
      case 'show': steps.push({ type: 'show', line: lineNo }); lastCommand = null; break;
      case 'type':
        if (!rest) throw new TapeError('@type needs the text to type', lineNo);
        steps.push({ type: 'type', text: value(rest), line: lineNo });
        lastCommand = null;
        break;
      case 'env': {
        const e = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s.exec(rest);
        if (!e) throw new TapeError('@env looks like NAME=value', lineNo);
        steps.push({ type: 'env', name: e[1], value: value(e[2]), line: lineNo });
        break;
      }
      case 'replace': {
        const r = /^(\/.+\/[a-z]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+)(?:\s+(.*))?$/s.exec(rest);
        if (!r) throw new TapeError('@replace looks like: @replace /pattern/ new text', lineNo);
        (settings.replace ||= []).push({ ...parsePattern(r[1], lineNo), to: value(r[2] || '') });
        break;
      }
      case 'volatile':
        if (!rest) throw new TapeError('@volatile needs a pattern, or one of: durations, dates, hashes', lineNo);
        (settings.volatile ||= []).push(['durations', 'dates', 'hashes'].includes(rest.toLowerCase()) ? { preset: rest.toLowerCase() } : parsePattern(rest, lineNo));
        break;
      default:
        throw new TapeError(`unknown instruction @${name}.${suggest(name)}`, lineNo);
    }
  }
  return { settings, steps };
}

function camel(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

function typed(kind, rest, line, name) {
  switch (kind) {
    case 'string': return value(rest);
    case 'bool': return bool(rest, line, name);
    case 'number': return number(rest, line, name);
    case 'int': {
      const n = number(rest, line, name);
      if (!Number.isInteger(n)) throw new TapeError(`@${name} needs a whole number`, line);
      return n;
    }
    case 'rows': return rest.toLowerCase() === 'auto' || rest === '' ? 'auto' : typed('int', rest, line, name);
    case 'typing': {
      if (['instant', 'off', '0'].includes(rest.toLowerCase())) return 0;
      const n = number(rest, line, name, 0, 2000);
      // A bare number is milliseconds per key; "0.05s" style values arrive in seconds.
      return /s$/i.test(rest) && !/ms$/i.test(rest) ? n * 1000 : /ms$/i.test(rest) ? n * 1000 : n;
    }
    default: return rest;
  }
}

function keyData(name, line) {
  const lower = name.toLowerCase();
  if (KEYS[lower] !== undefined) return KEYS[lower];
  const ctrl = /^(?:ctrl|control|\^)[+-]?([a-z])$/i.exec(name);
  if (ctrl) return String.fromCharCode(ctrl[1].toLowerCase().charCodeAt(0) - 96);
  if ([...name].length === 1) return name;
  throw new TapeError(`unknown key "${name}". Try enter, tab, space, up, down, left, right, esc, backspace or ctrl+c`, line);
}

function suggest(name) {
  const all = [...Object.keys(SETTINGS), ...Object.keys(STATEFUL), ...ACTIONS];
  let best = null;
  let bestD = 3;
  for (const cand of all) {
    const d = distance(name, cand);
    if (d < bestD) { best = cand; bestD = d; }
  }
  return best ? ` Did you mean @${best}?` : '';
}

function distance(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return dp[a.length][b.length];
}

export const TAPE_WORDS = { settings: Object.keys(SETTINGS), stateful: Object.keys(STATEFUL), actions: ACTIONS };
