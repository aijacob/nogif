// Pretends to run a test suite.
import { c, print, spin } from './lib.js';

const files = [['tests/cart.test.js', 12], ['tests/checkout.test.js', 8], ['tests/invoice.test.js', 9]];
const total = files.reduce((n, f) => n + f[1], 0);

print(`${c.badge('RUN', 36)} ${files.length} test files`);
print();
for (const [name, count] of files) {
  await spin(c.dim(name), 420, ` ${c.green('\u2713')} ${name.padEnd(24)} ${c.dim(String(count).padStart(2) + ' tests')}`);
}
print();
print(` ${c.dim('Test Files')}  ${c.bold(c.green(files.length + ' passed'))}`);
print(` ${c.dim('     Tests')}  ${c.bold(c.green(total + ' passed'))}`);
