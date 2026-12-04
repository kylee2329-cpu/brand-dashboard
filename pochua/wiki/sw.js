/* ===========================================================
   sw.js — 포츄아 위키 (중첩 서비스워커)
   · 이 폴더(/pochua/wiki/) 범위에서만 동작 — 루트 SW 와 분리
   · 앱 껍데기(HTML/CSS/JS/아이콘)만 캐시 · 데이터(doc/inbox/share)는 절대 캐시 안 함
   · 캐시 네임스페이스는 전용 접두사 · 캐시 키에 URL ID(?s=, #k=)를 넣지 않는다
   · activate 때 자기 네임스페이스만 정리 — 루트 캐시의 비위키 자산은 건드리지 않는다
   =========================================================== */

const NS = 'pochua-wiki';
const SHELL_CACHE = NS + '-shell-v2';
const ROOT_CACHE = 'sg-dashboard-v1'; // 알려진 루트 캐시 이름(참고용 정리 대상)

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './js/app.js',
  './js/render.js',
  './js/store.js',
  './js/crypto.js',
  './icon-192.png',
  './icon-512.png',
];

const scopePath = new URL('./', self.location).pathname; // /.../pochua/wiki/

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 1) 내 네임스페이스의 옛 버전만 삭제
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((k) => k.indexOf(NS + '-') === 0 && k !== SHELL_CACHE)
        .map((k) => caches.delete(k))
    );
    // 2) 루트 캐시에 (SW 활성화 전) 섞여 들어갔을 수 있는 '위키 경로 + 쿼리' 항목만 제거.
    //    루트 캐시의 비위키 자산은 절대 지우지 않는다.
    try {
      if (await caches.has(ROOT_CACHE)) {
        const root = await caches.open(ROOT_CACHE);
        const reqs = await root.keys();
        for (const r of reqs) {
          const u = new URL(r.url);
          if (u.origin === self.location.origin && u.pathname.indexOf(scopePath) === 0 && u.search) {
            await root.delete(r);
          }
        }
      }
    } catch (e) { /* 정리는 베스트에포트 */ }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 교차 출처(Firebase 등)는 가로채지 않는다 → 항상 네트워크(network-only)
  if (url.origin !== self.location.origin) return;
  // 이 폴더 범위 밖은 건드리지 않는다
  if (url.pathname.indexOf(scopePath) !== 0) return;

  // 캐시 키에서 쿼리/프래그먼트 제거 → URL ID 가 키에 남지 않게
  const keyUrl = url.origin + url.pathname;

  event.respondWith((async () => {
    const cache = await caches.open(SHELL_CACHE);

    // 네비게이션은 항상 앱 껍데기(index.html)로
    if (req.mode === 'navigate') {
      const shell = (await cache.match('./index.html')) || (await cache.match('./'));
      if (shell) return shell;
    }

    const hit = await cache.match(keyUrl);
    if (hit) return hit;

    try {
      const res = await fetch(req);
      // 같은 출처의 정적 응답만, 쿼리 없는 키로 캐시
      if (res && res.ok && res.type === 'basic') {
        cache.put(keyUrl, res.clone());
      }
      return res;
    } catch (e) {
      const fallback = await cache.match('./index.html');
      if (fallback) return fallback;
      return new Response('', { status: 504, statusText: 'offline' });
    }
  })());
});
