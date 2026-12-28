// Keeps private details out of a demo: the path of your home folder and
// anything that looks like a key or token. A recording is published, so this
// is on unless you turn it off.

import os from 'node:os';

const MASK = '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';

const SECRETS = [
  /\bgh[pousr]_[A-Za-z0-9]{30,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/g,
  /\bsk-[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
  /\bwhsec_[A-Za-z0-9+/]{20,}/g,
  /\bglpat-[A-Za-z0-9_-]{20,}/g,
  /\bhf_[A-Za-z0-9]{30,}\b/g,
  /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g,
  /\bGOCSPX-[A-Za-z0-9_-]{20,}/g,
  /\bA(?:KIA|SIA)[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\bxapp-[A-Za-z0-9-]{10,}\b/g,
  /\bnpm_[A-Za-z0-9]{30,}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}\b/g,
];

// name = value pairs where the name says the value is secret
const NAMED = /\b((?:[A-Za-z0-9]+[_-])*(?:password|passwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key)\b["']?\s*[=:]\s*["']?)([^\s"'\x1b,;]{6,})/gi;

// Secrets known by what stands in front of them. That part stays readable.
const AFTER = [
  // the password in scheme://user:password@host
  /\b([a-z][a-z0-9+.-]{0,30}:\/\/[^\s/:@"'\x1b]*:)(?![$<{])[^\s/@"'\x1b]+(?=@)/gi,
  // the header that signs a request, and a bearer token on its own
  /\b(authorization["']?\s*[:=]\s*["']?(?:bearer|basic|token)\s+)(?![$<{])[^\s"'\x1b,;]{8,}/gi,
  /\b(bearer\s+)(?=[A-Za-z._~+/-]*\d)[A-Za-z0-9._~+/=-]{16,}/gi,
  // the private end of a Slack webhook address
  /\b(hooks\.slack\.com\/(?:services|workflows|triggers)\/)[A-Za-z0-9/_-]{10,}/g,
];

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The rules used when redaction is on. Each is { re, to }. */
export function defaultRules({ home = os.homedir() } = {}) {
  const rules = [];
  if (home && home.length > 3) {
    const variants = new Set([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')]);
    for (const v of variants) rules.push({ re: new RegExp(escapeRe(v), process.platform === 'win32' ? 'gi' : 'g'), to: '~' });
  }
  for (const re of SECRETS) rules.push({ re, to: MASK });
  for (const re of AFTER) rules.push({ re, to: (m, before) => before + MASK });
  rules.push({ re: NAMED, to: (m, name) => name + MASK });
  return rules;
}

/** Turn the @replace lines of a tape into rules. */
export function userRules(list = []) {
  return list.map((r) => ({
    re: r.regex ? new RegExp(r.pattern, r.flags.replace(/g/g, '') + 'g') : new RegExp(escapeRe(r.pattern), 'g'),
    to: r.regex ? r.to : () => r.to,
  }));
}

/**
 * Apply rules to timed chunks of output. A match may span several chunks,
 * so the text is joined first and split again at the same moments.
 * @param {{t:number,data:string}[]} chunks
 */
export function replaceInChunks(chunks, rules) {
  let cur = chunks;
  for (const rule of rules) cur = applyRule(cur, rule);
  return cur.filter((c) => c.data.length > 0);
}

function applyRule(chunks, rule) {
  const joined = chunks.map((c) => c.data).join('');
  const matches = [];
  rule.re.lastIndex = 0;
  for (const m of joined.matchAll(rule.re)) {
    if (m[0].length === 0) continue;
    const to = typeof rule.to === 'function' ? rule.to(...m) : m[0].replace(new RegExp(rule.re.source, rule.re.flags.replace(/g/g, '')), rule.to);
    matches.push({ start: m.index, end: m.index + m[0].length, to: String(to) });
  }
  if (!matches.length) return chunks;
  const out = [];
  let pos = 0; // where the current chunk starts in the joined text
  let done = 0; // everything before this index has been written
  let mi = 0;
  for (const c of chunks) {
    const end = pos + c.data.length;
    let text = '';
    let at = Math.max(pos, done);
    while (mi < matches.length && matches[mi].start < end) {
      const m = matches[mi++];
      text += joined.slice(at, m.start) + m.to;
      at = m.end;
    }
    if (at < end) { text += joined.slice(at, end); at = end; }
    done = Math.max(done, at);
    out.push({ t: c.t, data: text });
    pos = end;
  }
  return out;
}

/** Apply rules to a plain string. */
export function replaceInText(text, rules) {
  return replaceInChunks([{ t: 0, data: text }], rules).map((c) => c.data).join('');
}
