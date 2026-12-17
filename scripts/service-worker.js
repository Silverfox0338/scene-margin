// Copyright (c) 2026 Silverfox0338. Source-available under the Scene Margin License: see LICENSE.
// The service worker, which lets Scene Margin open while its server is down or the computer is offline.
// The build fills in the file list and version (see vite.config.ts) and serves this as sw.js.
/* global self, caches, fetch, URL, Request, Response */
const files = __FILES__
const version = __VERSION__
const prefix = 'scenemargin-'
const current = `${prefix}${version}`
const home = new URL('./', self.registration.scope).href
const api = new URL('./api/', self.registration.scope).href

// Every file of this build is stored when it installs, so the app opens complete even if a part was never loaded online.
self.addEventListener('install', event => {
  event.waitUntil(caches.open(current)
    .then(cache => cache.addAll([home, ...files].map(file => new Request(new URL(file, self.registration.scope), { cache: 'reload' }))))
    .then(() => self.skipWaiting()))
})

// The previous build is kept too, so a page still open on it can load the parts it hasn't needed yet.
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(names => {
    const ours = names.filter(name => name.startsWith(prefix) && name !== current)
    return Promise.all(ours.slice(0, -1).map(name => caches.delete(name)))
  }).then(() => self.clients.claim()))
})

self.addEventListener('fetch', event => {
  const { request } = event
  // Scripts and sign-ins always go to the server.
  if (request.method !== 'GET' || !request.url.startsWith(home) || request.url.startsWith(api)) return
  if (request.mode === 'navigate') {
    // The server's page when it answers, so an update shows at once. This build's page when it doesn't.
    event.respondWith(fetch(request).catch(() => caches.open(current).then(cache => cache.match(home, { ignoreVary: true }))
      .then(page => page ?? new Response('Scene Margin is offline.', { status: 503, headers: { 'Content-Type': 'text/plain' } }))))
    return
  }
  // Each file is stored once, however it's asked for, so headers such as Origin don't decide whether it matches.
  // This build's copy first, then the previous build's, for a page still open on it.
  event.respondWith(caches.open(current).then(cache => cache.match(request, { ignoreVary: true }))
    .then(stored => stored ?? caches.match(request, { ignoreVary: true }))
    .then(stored => stored ?? fetch(request)))
})
