// サカミチア サービスワーカー（PWA）
// 方針：HTML と data/*.json は network-first（毎日更新されるので古いキャッシュを見せ続けない）。
// JS も network-first（2026-11-30変更：stale-while-revalidate だと更新直後の表示で古いプログラムが
// 動き、「直っていない」ように見える事故が続いたため。オフライン時はキャッシュにフォールバック）。
// CSS は stale-while-revalidate のまま（style.css は ?v=N の版番号管理で確実に切り替わる）。
// その他の静的アセット（画像など）は cache-first。対象は同一オリジンの GET のみ。
const VERSION = "v4";
const STATIC_CACHE = "sakamichia-static-" + VERSION;
const RUNTIME_CACHE = "sakamichia-runtime-" + VERSION;

self.addEventListener("install", (e) => {
  e.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((k) => k.startsWith("sakamichia-") && k !== STATIC_CACHE && k !== RUNTIME_CACHE)
        .map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isStaticAsset(url) {
  return url.pathname.startsWith("/assets/")
    || /\.(?:css|js|png|jpe?g|gif|webp|svg|ico|woff2?)$/i.test(url.pathname);
}

function isScript(url) {
  return /\.js$/i.test(url.pathname);
}

function isStyle(url) {
  return /\.css$/i.test(url.pathname);
}

function networkFirst(req, cacheName) {
  return fetch(req)
    .then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(cacheName).then((c) => c.put(req, copy));
      }
      return res;
    })
    .catch(() => caches.match(req, { ignoreSearch: false }));
}

function cacheFirst(req) {
  return caches.match(req).then((hit) => {
    if (hit) return hit;
    return fetch(req).then((res) => {
      if (res && res.ok) {
        const copy = res.clone();
        caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
      }
      return res;
    });
  });
}

// キャッシュがあれば即返し、裏でネットワークから新版を取得してキャッシュを更新する。
// CSS 用（style.css は ?v=N の版番号で切り替わるので、この方式でも古い版が残り続けない）。
function staleWhileRevalidate(req) {
  return caches.open(STATIC_CACHE).then((cache) =>
    cache.match(req).then((hit) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) cache.put(req, res.clone());
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外部ドメイン（オンライン対戦Worker等）には介入しない
  if (url.pathname.startsWith("/data/") || req.mode === "navigate"
      || url.pathname.endsWith(".html") || url.pathname.endsWith("/")) {
    e.respondWith(networkFirst(req, RUNTIME_CACHE));
    return;
  }
  if (isScript(url)) {
    e.respondWith(networkFirst(req, STATIC_CACHE));
    return;
  }
  if (isStyle(url)) {
    e.respondWith(staleWhileRevalidate(req));
    return;
  }
  if (isStaticAsset(url)) {
    e.respondWith(cacheFirst(req));
    return;
  }
  e.respondWith(networkFirst(req, RUNTIME_CACHE));
});
