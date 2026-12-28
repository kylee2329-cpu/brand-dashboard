/* ===========================================================
   sw.js — 포츄아 위키 (중첩 서비스워커 · v25)
   · 이 폴더(/pochua/wiki/) 범위에서만 동작 — 루트 SW 와 분리
   · 셸(HTML/JS/manifest/아이콘)만 다룬다 · 엄격한 정적 allowlist
   · 데이터(doc/inbox/share 등 교차 출처)는 가로채지 않는다 → network-only
   · 네트워크 우선: 루트 HTML 은 cache:no-store 로 항상 최신, 스크립트도 최신 →
     최신 HTML 이 오래된 스크립트와 섞이지 않는다. 오프라인이면 저장된 셸로 폴백.
   · 캐시 키에는 쿼리/프래그먼트(?s=, #k=)를 넣지 않는다
   · activate: 자기 네임스페이스의 옛 버전만 삭제 + skipWaiting/clients.claim
   =========================================================== */

const NS = 'pochua-wiki';
const SHELL_CACHE = NS + '-shell-v25';
const ROOT_CACHE = 'sg-dashboard-v1'; // 알려진 루트 캐시(참고 정리용)

const SHELL = [
  './',
  './index.html',
  './manifest.json',
  './js/app.js',
  './js/section-views.js',
  './js/render.js',
  './js/content-report.js',
  './js/store.js',
  './js/crypto.js',
  './data/content-reports.json',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './favicon.png',
];

const scopeURL = new URL('./', self.location);
const scopePath = scopeURL.pathname;                 // /.../pochua/wiki/
const INDEX_KEY = new URL('./index.html', self.location).href;
const ROOT_KEY = new URL('./', self.location).href;  // origin + scopePath
// 엄격한 정적 allowlist (쿼리 없는 절대 경로)
const ALLOW = new Set(SHELL.map((p) => new URL(p, self.location).pathname));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(SHELL_CACHE);
      // cache:'reload' 로 각 셸을 네트워크에서 새로 받아 쿼리 없는 키로 저장 →
      // 버전 없는 precache 가 오래된 HTTP 캐시를 재사용하지 못하게 한다(오프라인 셸).
      await Promise.all(SHELL.map(async (p) => {
        try {
          const u = new URL(p, self.location);
          const res = await fetch(new Request(u.href, { cache: 'reload', credentials: 'same-origin' }));
          if (res && res.ok) await cache.put(keyOf(u), res.clone());
        } catch (e) { /* 개별 실패 무시 */ }
      }));
    } catch (e) { /* 설치 실패해도 런타임 network-first 로 동작 */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // 1) 내 네임스페이스의 옛 버전(v1/v2 등)만 삭제 — 무관한 캐시는 건드리지 않는다
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => k.indexOf(NS + '-') === 0 && k !== SHELL_CACHE)
        .map((k) => caches.delete(k))
    );
    // 2) 루트 캐시에 섞여 들어갔을 수 있는 위키 경로 항목 제거(베스트에포트) —
    //    루트 SW 는 캐시 우선이라, 남겨 두면 옛 셸(직접 DB 접속)이 다시 나올 수 있다.
    try {
      if (await caches.has(ROOT_CACHE)) {
        const root = await caches.open(ROOT_CACHE);
        for (const r of await root.keys()) {
          const u = new URL(r.url);
          if (u.origin === self.location.origin && u.pathname.indexOf(scopePath) === 0) {
            await root.delete(r);
          }
        }
      }
    } catch (e) { /* 베스트에포트 */ }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }

  // 교차 출처(Firebase 등 데이터) · 범위 밖 → 가로채지 않음(네트워크, network-only)
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf(scopePath) !== 0) return;

  const isNav = req.mode === 'navigate';
  // 정규 위키 진입 주소와 등록된 셸 자산만 캐시한다.
  if (isNav ? (url.pathname !== scopePath && url.href.split(/[?#]/)[0] !== INDEX_KEY)
    : !ALLOW.has(url.pathname)) return;

  event.respondWith(networkFirst(req, url, isNav));
});

// 쿼리/프래그먼트를 뺀 캐시 키
function keyOf(url) { return url.origin + url.pathname; }

async function networkFirst(req, url, isNav) {
  const cache = await caches.open(SHELL_CACHE);
  const key = keyOf(url);
  try {
    // 루트 HTML(네비게이션)은 쿼리 없는 정규 URL + cache:no-store 로 항상 최신.
    // 스크립트/자산도 네트워크 우선 → 최신 HTML 이 오래된 스크립트와 섞이지 않는다.
    const netReq = isNav
      ? new Request(key, { cache: 'no-store', credentials: 'same-origin', redirect: 'follow' })
      : req;
    const res = await fetch(netReq, { cache: 'no-store' });
    if (res && res.ok && (res.type === 'basic' || res.type === 'default')) {
      try {
        const writes = [cache.put(key, res.clone())];
        if (isNav && key !== INDEX_KEY) writes.push(cache.put(INDEX_KEY, res.clone()));
        await Promise.all(writes); // 정규 경로만 저장
      } catch (e) { /* 저장이 안 되어도 최신 응답을 표시 */ }
    }
    return res;
  } catch (e) {
    // 오프라인: 저장된 셸로 폴백
    const hit = await cache.match(key)
      || (isNav ? (await cache.match(INDEX_KEY)) || (await cache.match(ROOT_KEY)) : null);
    if (hit) return hit;
    return new Response('', { status: 504, statusText: 'offline' });
  }
}
