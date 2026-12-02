/* ABYSS Cross-Origin Isolation Service Worker
 * Injects COOP/COEP headers on static hosts (e.g., GitHub Pages) so
 * SharedArrayBuffer lock-free AudioWorklet DSP works without custom server headers.
 */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;

  // Workaround for Chromium DevTools "only-if-cached" bug on cross-origin requests
  if (request.cache === 'only-if-cached' && request.mode !== 'same-origin') {
    return;
  }

  // Only rewrite http(s) requests
  if (!request.url.startsWith('http://') && !request.url.startsWith('https://')) {
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        // Leave opaque responses and redirects untouched so browser navigation/redirects stay intact
        if (
          response.status === 0 ||
          response.type === 'opaqueredirect' ||
          (response.status >= 300 && response.status < 400)
        ) {
          return response;
        }

        const headers = new Headers(response.headers);
        headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
        headers.set('Cross-Origin-Opener-Policy', 'same-origin');

        const isSameOrigin = new URL(request.url).origin === self.location.origin;
        if (isSameOrigin && !headers.has('Cross-Origin-Resource-Policy')) {
          headers.set('Cross-Origin-Resource-Policy', 'same-origin');
        }

        const hasNullBody =
          response.status === 204 || response.status === 205 || response.status === 304;

        return new Response(hasNullBody ? null : response.body, {
          status: response.status,
          statusText: response.statusText,
          headers,
        });
      })
      .catch((err) => {
        console.error('[ABYSS COI SW] Fetch failed:', request.url, err);
        throw err;
      }),
  );
});
