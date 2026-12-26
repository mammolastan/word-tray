// Sets VERSION in sw.js from the contents of the files it caches.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const read = (name) => readFileSync(new URL(name, root));

export function expectedVersion() {
  const list = read('sw.js').toString().match(/const FILES = \[([^\]]*)\]/)[1];
  const files = [...list.matchAll(/'([^']+)'/g)].map((m) => (m[1] === './' ? 'index.html' : m[1]));
  const hash = createHash('sha256').update(list);
  for (const file of files) hash.update(file).update(read(file));
  return hash.digest('hex').slice(0, 12);
}

export const currentVersion = () => read('sw.js').toString().match(/const VERSION = '([^']*)'/)[1];

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = expectedVersion();
  writeFileSync(new URL('sw.js', root), read('sw.js').toString().replace(/const VERSION = '[^']*'/, `const VERSION = '${version}'`));
  console.log(`sw.js is at version ${version}`);
}
