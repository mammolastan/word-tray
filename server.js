// Tiny static file server: the browser needs http:// to load modules and the word lists.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = Number(process.env.PORT) || 4173;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8',
};
// Only the files the game uses are served.
const allowed = /^\/(index\.html|style\.css|sw\.js|manifest\.webmanifest|icons\/[\w-]+\.png|src\/[\w-]+\.js|words\/[\w-]+\.txt)$/;

createServer(async (req, res) => {
  let path = req.url.split('?')[0];
  if (path === '/') path = '/index.html';
  try {
    if (!allowed.test(path)) throw new Error('not served');
    const body = await readFile(fileURLToPath(new URL('.' + path, import.meta.url)));
    res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`Word Tray: http://localhost:${port}`);
});
