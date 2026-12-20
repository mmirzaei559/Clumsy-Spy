const CACHE_NAME = 'jasoos-web-v1.2.10';
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./styles/base.css",
  "./styles/setup.css",
  "./styles/game.css",
  "./src/app.js",
  "./src/icons.js",
  "./src/store.js",
  "./src/words.js",
  "./src/clues.js",
  "./src/clues-data/food.js",
  "./src/clues-data/object.js",
  "./src/clues-data/animal.js",
  "./src/clues-data/person.js",
  "./src/clues-data/nature.js",
  "./src/clues-data/place.js",
  "./src/clues-data/body.js",
  "./src/clues-data/concept.js",
  "./src/clues-data/activity.js",
  "./src/clues-data/clothing.js",
  "./src/clues-data/fun.js",
  "./src/clues-data/vehicle.js",
  "./src/data/beginner.js",
  "./src/data/intermediate.js",
  "./src/data/expert-a.js",
  "./src/data/expert-b.js",
  "./src/i18n/index.js",
  "./src/i18n/languages.js",
  "./src/i18n/messages.js",
  "./src/i18n/locales/ar.json",
  "./src/i18n/locales/bg.json",
  "./src/i18n/locales/bn.json",
  "./src/i18n/locales/ca.json",
  "./src/i18n/locales/cs.json",
  "./src/i18n/locales/da.json",
  "./src/i18n/locales/de.json",
  "./src/i18n/locales/el.json",
  "./src/i18n/locales/en.json",
  "./src/i18n/locales/es.json",
  "./src/i18n/locales/fi.json",
  "./src/i18n/locales/fil.json",
  "./src/i18n/locales/fr.json",
  "./src/i18n/locales/ha.json",
  "./src/i18n/locales/hi.json",
  "./src/i18n/locales/hr.json",
  "./src/i18n/locales/hu.json",
  "./src/i18n/locales/hy.json",
  "./src/i18n/locales/id.json",
  "./src/i18n/locales/it.json",
  "./src/i18n/locales/ja.json",
  "./src/i18n/locales/ko.json",
  "./src/i18n/locales/lt.json",
  "./src/i18n/locales/ms.json",
  "./src/i18n/locales/nb.json",
  "./src/i18n/locales/nl.json",
  "./src/i18n/locales/pl.json",
  "./src/i18n/locales/ps.json",
  "./src/i18n/locales/pt-BR.json",
  "./src/i18n/locales/ro.json",
  "./src/i18n/locales/ru.json",
  "./src/i18n/locales/sk.json",
  "./src/i18n/locales/sr.json",
  "./src/i18n/locales/sv.json",
  "./src/i18n/locales/sw.json",
  "./src/i18n/locales/th.json",
  "./src/i18n/locales/tr.json",
  "./src/i18n/locales/uk.json",
  "./src/i18n/locales/ur.json",
  "./src/i18n/locales/vi.json",
  "./src/i18n/locales/zh-Hans.json",
  "./assets/fonts/Vazirmatn-Variable.woff2",
  "./assets/icons/icon.svg",
  "./assets/icons/icon-192.png",
  "./assets/icons/icon-512.png",
  "./assets/icons/icon-maskable-512.png"
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return (await caches.match('./index.html')) || Response.error();
        }
        return Response.error();
      }),
  );
});
