#!/usr/bin/env node
import { main } from '../src/cli.js';

main(process.argv.slice(2)).then(
  (code) => { process.exitCode = code; },
  (err) => {
    process.stderr.write(`nogif hit a problem it did not expect: ${err && err.stack ? err.stack : err}\n`);
    process.stderr.write('Please report it at https://github.com/aijacob/nogif/issues\n');
    process.exitCode = 70;
  },
);
