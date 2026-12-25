import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Terminal } from '../src/term.js';

/** A new empty folder that is removed when the test ends. */
export function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'nogif-test-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  return dir;
}

/** What the screen reads as once a recording has played to the end. */
export function finalScreen(recording, rows = 50) {
  const term = new Terminal({ cols: recording.cols, rows });
  for (const e of [...recording.events].sort((a, b) => a.t - b.t)) if (e.type === 'o') term.write(e.data);
  return term;
}
