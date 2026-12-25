// Pretends to put the site online.
import { c, print, spin } from './lib.js';

const target = process.argv[2] || 'production';
await spin('Uploading 3 files', 900, `${c.green('\u2714')} Uploaded 3 files`);
await spin('Checking the pages', 700, `${c.green('\u2714')} All 3 pages answer`);
print();
print(`${c.green('\u25cf')} ${c.bold('old-port-site')} is live on ${c.cyan(target)}`);
