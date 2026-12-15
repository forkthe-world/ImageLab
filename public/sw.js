// ImageLab Offline App Shell Service Worker
// -----------------------------------------
// Caches immutable static studio assets and Atelier icons locally so editing, WebGL2 relighting,
// and .imagelab container I/O run 100% offline. Never intercepts external AI APIs or model downloads.

const CACHE_NAME = 'imagelab-shell-v0.1.0'
const SHELL_PRECACHE = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/logo-app@192.png']

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(CACHE_NAME)
			.then((cache) => cache.addAll(SHELL_PRECACHE))
			.then(() => self.skipWaiting())
			.catch(() => self.skipWaiting())
	)
})

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((k) => k.startsWith('imagelab-shell-') && k !== CACHE_NAME)
						.map((k) => caches.delete(k))
				)
			)
			.then(() => self.clients.claim())
	)
})

self.addEventListener('fetch', (event) => {
	const req = event.request
	if (req.method !== 'GET') return
	const url = new URL(req.url)

	// Only handle same-origin static studio assets (never touch OpenRouter/Gemini/HuggingFace/CDN)
	if (url.origin !== self.location.origin) return

	// Navigation requests: network-first with cached shell fallback for offline launches
	if (req.mode === 'navigate') {
		event.respondWith(
			fetch(req)
				.then((res) => {
					if (res.ok) {
						const copy = res.clone()
						void caches.open(CACHE_NAME).then((c) => c.put('/', copy))
					}
					return res
				})
				.catch(async () => {
					const cached = await caches.match('/')
					return cached ?? Response.error()
				})
		)
		return
	}

	// Hashed Astro bundles, fonts, icons, demos: cache-first with background fill
	if (
		url.pathname.startsWith('/_astro/') ||
		url.pathname.startsWith('/icons/') ||
		url.pathname.startsWith('/demo/') ||
		url.pathname === '/favicon.svg' ||
		url.pathname === '/manifest.webmanifest'
	) {
		event.respondWith(
			caches.match(req).then((cached) => {
				if (cached) return cached
				return fetch(req).then((res) => {
					if (res.ok && res.type === 'basic') {
						const copy = res.clone()
						void caches.open(CACHE_NAME).then((c) => c.put(req, copy))
					}
					return res
				})
			})
		)
	}
})
