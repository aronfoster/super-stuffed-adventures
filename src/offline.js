// The build supplies version and files. The preview lives at the origin root.
const prefix = 'super-stuffed-preview-'
const cacheName = prefix + version

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache =>
    cache.addAll(files.map(path => new Request(path, { cache: 'reload' })))
  ))
})

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(key => key.startsWith(prefix) && key !== cacheName)
      .map(key => caches.delete(key))
  )))
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.search) return
  const path = url.pathname === '/' ? '/index.html' : url.pathname
  if (files.includes(path)) {
    event.respondWith(caches.match(path, { cacheName }).then(hit => hit || fetch(request)))
  }
})
