// Reads and writes asciinema recordings (.cast files), versions 1, 2 and 3.

/**
 * @param {string} text contents of a .cast file
 * @param {object} opts { speed, maxIdle, markers }
 * @returns recording { cols, rows, title, events, duration }
 */
export function fromCast(text, opts = {}) {
  const speed = opts.speed > 0 ? opts.speed : 1;
  const trimmed = String(text).replace(/^\ufeff/, '').trim();
  if (!trimmed) throw castError('The recording is empty.');
  let header;
  let raw = [];
  let relative = false;

  let whole = null;
  if (trimmed[0] === '{' && !trimmed.includes('\n[')) {
    try { whole = JSON.parse(trimmed); } catch { whole = null; }
  }
  if (whole && Array.isArray(whole.stdout)) {
    // Version 1: one JSON object, delays between frames.
    header = whole;
    relative = true;
    raw = whole.stdout.map((f) => [f[0], 'o', f[1]]);
  } else {
    const lines = trimmed.split(/\r?\n/);
    try { header = JSON.parse(lines[0]); } catch { throw castError('This does not look like an asciinema recording: the first line is not its header.'); }
    if (!header || typeof header !== 'object' || Array.isArray(header)) throw castError('This does not look like an asciinema recording: the first line is not its header.');
    relative = header.version === 3;
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line[0] === '#') continue;
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      if (Array.isArray(ev) && ev.length >= 3 && typeof ev[0] === 'number') raw.push(ev);
    }
  }

  const term = header.term && typeof header.term === 'object' ? header.term : {};
  const cols = Number(term.cols || header.width) || 80;
  const rows = Number(term.rows || header.height) || 24;
  const maxIdle = opts.maxIdle ?? (Number(header.idle_time_limit) > 0 ? Number(header.idle_time_limit) : 2);

  const events = [];
  let clock = 0; // time in the file
  let t = 0; // time in the demo
  let prev = 0;
  for (const [time, code, data] of raw) {
    clock = relative ? clock + Math.max(0, time) : Math.max(clock, time);
    const gap = Math.min(Math.max(0, clock - prev), maxIdle);
    prev = clock;
    t += gap / speed;
    if (code === 'o' && typeof data === 'string') events.push({ t, type: 'o', data });
    else if (code === 'm' && opts.markers && typeof data === 'string') events.push({ t, type: 'caption', text: data });
  }
  if (!events.some((e) => e.type === 'o')) throw castError('The recording has no terminal output in it.');
  return {
    cols: clampInt(cols, 20, 300, 80),
    rows: clampInt(rows, 2, 100, 24),
    captureRows: clampInt(rows, 2, 100, 24),
    title: typeof header.title === 'string' ? header.title : '',
    events,
    duration: t + (opts.hold ?? 2.5),
    commands: [],
  };
}

/** Write a recording as an asciinema version 2 file. Captions become markers. */
export function toCast(rec) {
  const header = { version: 2, width: rec.cols, height: Number(rec.rows) > 0 ? Number(rec.rows) : rec.captureRows || 24 };
  if (rec.title) header.title = rec.title;
  const lines = [JSON.stringify(header)];
  const events = rec.events.slice().sort((a, b) => a.t - b.t);
  for (const e of events) {
    const t = Math.round(e.t * 1000) / 1000;
    if (e.type === 'o') lines.push(JSON.stringify([t, 'o', e.data]));
    else if (e.type === 'caption' && e.text) lines.push(JSON.stringify([t, 'm', e.text]));
  }
  return lines.join('\n') + '\n';
}

function clampInt(v, lo, hi, def) {
  const n = Math.trunc(Number(v));
  if (!Number.isFinite(n)) return def;
  return Math.max(lo, Math.min(hi, n));
}

function castError(message) {
  return Object.assign(new Error(message), { userFacing: true });
}
