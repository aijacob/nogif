// Sets the scene for the "check" demo: a folder with two small demos, one of
// which no longer matches what its command prints, because a flag was renamed.
// Run with --clean to remove the folder again.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { main } from '../../../src/cli.js';

const work = fileURLToPath(new URL('../../.work/', import.meta.url));
fs.rmSync(work, { recursive: true, force: true });
if (!process.argv.includes('--clean')) {
  const write = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(work, name)), { recursive: true });
    fs.writeFileSync(path.join(work, name), text);
  };
  const cli = (flag) => `console.log('Usage: deploy [${flag} <name>] [--dry-run]');\n`;
  write('deploy.js', cli('--target'));
  write('version.js', "console.log('old-port-site 1.0.0');\n");
  write('docs/usage.tape', '@title old-port-site\n$ node ../deploy.js --help\n');
  write('docs/install.tape', '@title old-port-site\n$ node ../version.js\n');
  const quiet = { cwd: work, stdout: { write() {} }, stderr: process.stderr };
  for (const tape of ['docs/usage.tape', 'docs/install.tape']) {
    const code = await main([tape, '-q'], quiet);
    if (code !== 0) process.exit(code);
  }
  // The flag gets a new name. Nobody remembers the picture in the README.
  write('deploy.js', cli('--to'));
}
