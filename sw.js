/* SG 브랜드 핵심 현황판 — 최소 오프라인 캐시 */
const VERSION = "sg-dashboard-v1";
const COST_PATHS = new Set(['./pochua/', './pochua/index.html'].map((p) => new URL(p, self.location.href).pathname));
const SHELL = [
  "./",
  "./index.html",
  "./data.json",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      // 자신(sg-dashboard-*)의 이전 버전만 정리 — 무관한 wiki/PWA 캐시는 절대 지우지 않는다
      .then((keys) => Promise.all(
        keys.filter((k) => k.indexOf("sg-dashboard-") === 0 && k !== VERSION)
            .map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);

  // 데이터는 항상 최신을 먼저 시도하고, 실패하면 캐시로 연다.
  if (url.pathname.endsWith("/data.json")) {
    event.respondWith(
      fetch(req, { cache: "no-store" })
        .then((res) => {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("./data.json")))
    );
    return;
  }

  // 단가·물량(cost) 앱 셸은 네트워크 우선(no-store) — 정확히 /pochua/ 와 /pochua/index.html 네비게이션만.
  // 캐시 키는 쿼리 없는 canonical 로만 저장(열쇠·쿼리 영구 저장 방지). 오프라인일 때만 저장된 최신 셸로 폴백.
  if (
    req.mode === "navigate" &&
    url.origin === location.origin &&
    COST_PATHS.has(url.pathname)
  ) {
    const canonical = url.origin + url.pathname; // 쿼리/프래그먼트 제거
    event.respondWith(
      fetch(new Request(canonical, { cache: "no-store" }))
        .then(async (res) => {
          if (res && res.ok && res.type === "basic") {
            try { await (await caches.open(VERSION)).put(canonical, res.clone()); } catch (_) {}
          }
          return res;
        })
        .catch(async () => (await caches.match(canonical)) || new Response("오프라인입니다.", {
          status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
        }))
    );
    return;
  }

  // 그 밖의 화면·아이콘은 캐시 우선, 없으면 네트워크.
  if (url.origin === location.origin) {
    event.respondWith(
      caches.match(req).then((hit) => {
        if (hit) return hit;
        return fetch(req).then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            caches.open(VERSION).then((cache) => cache.put(req, copy));
          }
          return res;
        }).catch(() => caches.match("./index.html"));
      })
    );
  }
});
