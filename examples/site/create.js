// Pretends to set up a new project by asking two questions.
import readline from 'node:readline';
import { c, print, spin } from './tools/lib.js';

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
const lines = rl[Symbol.asyncIterator]();
const ask = async (question) => {
  process.stdout.write(`${c.cyan('?')} ${c.bold(question)} `);
  const { value } = await lines.next();
  return (value || '').trim();
};

const name = (await ask('Project name:')) || 'my-site';
const tests = /^y/i.test(await ask('Add a test setup? (y/n)'));
rl.close();
await spin('Creating files', 800, `${c.green('\u2714')} Created ${c.bold(name)}${tests ? ' with tests' : ''}`);
print(c.dim(`  Next: cd ${name} && npm install`));
