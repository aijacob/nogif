// Small helpers shared by the pretend tools in this folder. They behave the
// way well-made command line programs do: colour and movement in a terminal,
// plain final lines when the output goes to a file or a pipe.

const out = process.stdout;
export const live = Boolean(out.isTTY);
const colour = live || (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0');

const wrap = (open, close) => (s) => (colour ? `\x1b[${open}m${s}\x1b[${close}m` : String(s));
export const c = {
  bold: wrap(1, 22), dim: wrap(2, 22), red: wrap(31, 39), green: wrap(32, 39), yellow: wrap(33, 39),
  blue: wrap(34, 39), magenta: wrap(35, 39), cyan: wrap(36, 39), gray: wrap(90, 39),
  // Swapped colours read well on light and on dark terminals alike.
  badge: (s, fg) => (colour ? `\x1b[1;7;${fg}m ${s} \x1b[0m` : ` ${s} `),
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const print = (line = '') => out.write(line + '\n');

const FRAMES = ['\u280b', '\u2819', '\u2839', '\u2838', '\u283c', '\u2834', '\u2826', '\u2827', '\u2807', '\u280f'];

/** Show a spinner next to a label for a while, then replace the line with `done`. */
export async function spin(label, ms, done) {
  if (live) {
    out.write('\x1b[?25l');
    const until = Date.now() + ms;
    for (let i = 0; Date.now() < until; i++) {
      out.write(`\r\x1b[2K${c.cyan(FRAMES[i % FRAMES.length])} ${label}`);
      await sleep(80);
    }
    out.write('\r\x1b[2K\x1b[?25h');
  }
  print(done);
}

/** Fill a progress bar over a while, then replace the line with `done`. */
export async function progress(label, ms, done, width = 24) {
  if (live) {
    out.write('\x1b[?25l');
    const steps = 30;
    for (let i = 0; i <= steps; i++) {
      const filled = Math.round((i / steps) * width);
      const bar = c.magenta('\u2588'.repeat(filled)) + c.gray('\u2591'.repeat(width - filled));
      out.write(`\r\x1b[2K${label} ${bar} ${String(Math.round((i / steps) * 100)).padStart(3)}%`);
      await sleep(ms / steps);
    }
    out.write('\r\x1b[2K\x1b[?25h');
  }
  print(done);
}
