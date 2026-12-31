// Keeps a copy of the game on the device, so it opens quickly and works offline.
// VERSION is a hash of the files below. After changing any of them, run
// `npm run stamp`; otherwise people who already have the game keep the old copy.
const VERSION = 'b461794b420b';
const FILES = [
  './',
  'style.css',
  'manifest.webmanifest',
  'src/app.js',
  'src/detail.js',
  'src/dom.js',
  'src/game.js',
  'src/letters.js',
  'src/nudges.js',
  'src/patterns.js',
  'src/progress.js',
  'src/progress-view.js',
  'src/scan.js',
  'src/training.js',
  'src/training-view.js',
  'words/enable1.txt',
  'words/common.txt',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
];
const CACHE = `word-tray-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(FILES.map((file) => new Request(file, { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Other games on the same address have their own caches; only remove ours.
    const old = (await caches.keys()).filter((key) => key.startsWith('word-tray-') && key !== CACHE);
    await Promise.all(old.map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(event.request, { ignoreSearch: true })) ?? fetch(event.request);
  })());
});
