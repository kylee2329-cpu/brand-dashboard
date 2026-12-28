/* ===========================================================
   store.js — 브랜드 위키 동기화 (Worker API · Firebase RTDB 호환 REST)
   · 경로: /brandwiki/<wikiId>/...  (회의록 앱과 경로가 달라 별도 래퍼)
   · 암호는 crypto.js(seal/unseal)를 그대로 재사용한다 — 원본은 수정하지 않음
   · #k= 열쇠는 링크 프래그먼트에만 있고 서버로 전송되지 않는다
   · 접근 열쇠(Bearer)는 #k 와 별개 · 이 탭의 메모리에만 두고 저장하지 않는다
   · 익명 요청은 공유 사본 GET /share.json 하나뿐
   · 데이터 노드에는 암호문만 올라간다(예외: meta/pending/done/inbox.at — 짧은 평문)
   =========================================================== */

import { seal, unseal } from './crypto.js';

const API_ORIGIN = 'https://api.pochua-wiki.workers.dev'; // index.html 의 connect-src 와 함께 바꾼다
const TIMEOUT = 15000;

/* ---- 접근 열쇠 (메모리 전용) ------------------------------ */
let accessToken = '';
let authBlocked = false;      // 취소·실패 뒤에는 사용자가 다시 시도할 때까지 묻지 않는다
const linkKeys = new Set();   // #k 열쇠를 접근 열쇠 칸에 잘못 넣어도 전송하지 않기 위한 목록

const ASK_FIRST = '브랜드 위키 접근 열쇠를 입력해 주세요.\n(전용 링크의 #k= 열쇠와는 다른 값이에요. 이 탭에서만 기억하고 저장하지 않아요.)';
const ASK_WRONG = '접근 열쇠가 맞지 않아요. 한 번 더 입력해 주세요.';
const ASK_FORMAT = '접근 열쇠 형식이 아니에요. 링크나 #k= 값이 아닌 접근 열쇠를 입력해 주세요.';

function authError(code, message) {
  const e = new Error(message);
  e.code = code; // 'auth' | 'auth_cancelled'
  return e;
}
export const isAuthError = (e) => !!e && (e.code === 'auth' || e.code === 'auth_cancelled');
export const isAuthBlocked = () => authBlocked;
export const hasAccessToken = () => accessToken !== '';
/** 사용자가 직접 누른 동작에서만 호출 — 취소 뒤 다시 물을 수 있게 한다 */
export function allowAuthPrompt() { authBlocked = false; }

function cancelled() {
  authBlocked = true;
  return authError('auth_cancelled', '접근 열쇠를 입력하지 않아 중단했어요. 다시 시도하면 입력창이 열려요.');
}
function rejected() {
  accessToken = '';
  authBlocked = true;
  return authError('auth', '접근 열쇠가 맞지 않아요. 다시 시도해 주세요.');
}

function validToken(t) {
  if (!/^[\x21-\x7e]{1,512}$/.test(t)) return false; // 헤더에 넣을 수 없는 값 차단(오류 문구 노출 방지)
  if (t.includes('#') || t.includes('://') || t.startsWith('k=')) return false;
  for (const k of linkKeys) if (k && t.includes(k)) return false;
  return true;
}

function requireToken(message = ASK_FIRST) {
  if (accessToken && validToken(accessToken)) return accessToken;
  accessToken = '';
  if (authBlocked) throw cancelled();
  let ask = message;
  for (let i = 0; i < 2; i++) {
    let v = null;
    try { v = globalThis.prompt(ask, ''); } catch (e) { v = null; }
    const t = String(v == null ? '' : v).trim();
    if (!t) throw cancelled();
    if (validToken(t)) { accessToken = t; return t; }
    ask = ASK_FORMAT;
  }
  throw rejected();
}

/**
 * 공통 요청. auth=true 면 Bearer 를 붙이고, 401 이면 다시 물어 딱 한 번만 재시도한다.
 * 시간 제한은 입력창을 닫은 뒤부터 잰다. read(res) 까지 같은 제한 안에서 처리한다.
 */
async function apiFetch(url, init, read, { auth = true, timeout = TIMEOUT } = {}) {
  let token = auth ? requireToken() : '';
  for (let retried = false; ; retried = true) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const headers = { ...(init.headers || {}) };
      if (auth) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(url, {
        ...init,
        headers,
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        redirect: 'error',
        signal: ctrl.signal,
      });
      if (!(auth && res.status === 401)) return await read(res);
    } finally {
      clearTimeout(timer);
    }
    // 401 — 다른 요청이 이미 새 열쇠를 받았다면 그것을 쓰고 다시 묻지 않는다
    if (accessToken === token) accessToken = '';
    if (retried) throw rejected();
    token = requireToken(ASK_WRONG);
  }
}

/** Firebase 키로 안전한 형태인지 — 경로 주입 방지 */
export function safeWikiId(id) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(String(id || ''));
}
function safePushId(id) {
  return /^[A-Za-z0-9_-]{1,160}$/.test(String(id || ''));
}

export function base(wikiId) {
  if (!safeWikiId(wikiId)) throw new Error('보관함 주소 형식이 올바르지 않아요');
  return `${API_ORIGIN}/brandwiki/${encodeURIComponent(wikiId)}`;
}

async function req(url, opts = {}, options) {
  return apiFetch(url, opts, async (res) => {
    if (!res.ok) {
      const err = new Error(`동기화 서버 오류 (${res.status})`);
      err.status = res.status;
      throw err;
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }, options);
}

const jsonBody = (method, body) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

function keyError() {
  const e = new Error('이 링크의 열쇠로는 열 수 없어요');
  e.code = 'key';
  return e;
}

/** 무작위 4자(소문자+숫자) */
function rand4() {
  const buf = new Uint8Array(3);
  crypto.getRandomValues(buf);
  return Array.from(buf).map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 4);
}

/** 본 문서 읽기 → 평문 객체 · 없으면 null · 열쇠 틀리면 code:'key' */
export async function getDoc(wikiId, key) {
  linkKeys.add(key);
  const box = await req(`${base(wikiId)}/doc.json`);
  if (!box) return null;
  const doc = await unseal(key, box);
  if (!doc) throw keyError();
  return doc;
}

/** 공유 사본 읽기 — 공유 모드 전용. /share 만 읽는다 */
export async function getShare(wikiId, key) {
  const box = await req(`${base(wikiId)}/share.json`, {}, { auth: false });
  if (!box) return null;
  const doc = await unseal(key, box);
  if (!doc) throw keyError();
  return doc;
}

/** 갱신 표시용 작은 평문 메타. 변경 없으면 304, 본 문서는 가져오지 않는다. */
const metaCache = new Map();
export async function getMeta(wikiId) {
  const cached = metaCache.get(wikiId);
  const headers = cached ? { 'If-None-Match': cached.etag } : {};
  return apiFetch(`${base(wikiId)}/meta.json`, { headers }, async (res) => {
    if (res.status === 304 && cached) return cached.body;
    if (!res.ok) {
      const e = new Error(`동기화 서버 오류 (${res.status})`);
      e.status = res.status; throw e;
    }
    const text = await res.text();
    const body = text ? JSON.parse(text) : null;
    const etag = res.headers.get('ETag');
    if (etag) metaCache.set(wikiId, { etag, body });
    else metaCache.delete(wikiId);
    return body;
  });
}

/**
 * AI 입력창 제출.
 * 1) inbox/<pushId> ← {v,iv,ct, at} 한 번의 PATCH (암호문 + 평문 at 만)
 * 2) pending/<pushId> ← 1 (PUT) — 순서: inbox 먼저, pending 나중
 * 원문 외 평문은 at(ms)만 올린다.
 */
export async function submitInbox(wikiId, key, text) {
  linkKeys.add(key);
  allowAuthPrompt();
  const pushId = 'p' + Date.now() + rand4();
  const at = Date.now();
  const box = await seal(key, { text: String(text), at });
  await req(`${base(wikiId)}/inbox/${pushId}.json`, jsonBody('PATCH', { ...box, at }));
  await req(`${base(wikiId)}/pending/${pushId}.json`, jsonBody('PUT', 1));
  return pushId;
}

/** 처리 결과 폴링 — inbox/<pushId>/result 복호화 · 없으면 null */
export async function getResult(wikiId, key, pushId) {
  if (!safePushId(pushId)) return null;
  linkKeys.add(key);
  const box = await req(`${base(wikiId)}/inbox/${encodeURIComponent(pushId)}/result.json`);
  if (!box) return null;
  return unseal(key, box);
}

/** 공유 사본 올리기 — 새 shareKey 로 봉인한 (민감정보 제외) 문서를 /share 에 PUT */
export async function putShare(wikiId, shareKey, shareDoc) {
  linkKeys.add(shareKey);
  allowAuthPrompt();
  const box = await seal(shareKey, shareDoc);
  await req(`${base(wikiId)}/share.json`, jsonBody('PUT', box));
  return true;
}

/* ===========================================================
   직접 수정(inline edit) — 원자적 조건부 커밋
   · /brandwiki/<id>.json 에 X-Firebase-ETag:true 로 GET → ETag 확보
   · doc(암호문) + meta{updatedAt,updatedBy,rev} + inbox/<id>(봉인 1건) + pending/<id>=1 을
     한 번의 If-Match PUT 으로 원자 커밋. 손대지 않은 자식은 그대로 보존.
   · 412 충돌 시 안전한 경우에만 제한 재시도. ETag 없으면 비안전 폴백 없이 중단.
   · pushId 를 한 번만 생성 → 응답 유실 시 멱등(중복 알림 없음)
   =========================================================== */

async function getNodeWithEtag(url) {
  return apiFetch(url, { method: 'GET', headers: { 'X-Firebase-ETag': 'true' } }, async (res) => {
    if (!res.ok) { const e = new Error(`읽기 실패 (${res.status})`); e.status = res.status; throw e; }
    const etag = res.headers.get('ETag');
    const text = await res.text();
    const node = text ? JSON.parse(text) : null;
    return { node, etag };
  });
}

async function putIfMatch(url, etag, body) {
  return apiFetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': etag },
    body: JSON.stringify(body),
  }, (res) => res);
}

function conflictError(msg) {
  const e = new Error(msg || '다른 곳에서 먼저 저장돼 충돌했어요. 새로고침 후 다시 시도해 주세요.');
  e.code = 'conflict';
  return e;
}

/**
 * 직접 수정 커밋.
 * @param apply (curDoc) => newDoc  — 필드 충돌 시 throw {code:'conflict'}, 무변경이면 null
 * @param by     meta.updatedBy / history.by 값
 * @param notif  봉인 inbox 이벤트 텍스트 '[직접 수정] ...' (암호문에만)
 */
export async function commitEdit(wikiId, key, { apply, by, notif }) {
  linkKeys.add(key);
  allowAuthPrompt();
  const url = `${base(wikiId)}.json`;
  const pushId = 'p' + Date.now() + rand4(); // 기존 인박스와 동일한 p 접두사 · 한 번만 생성(멱등성)
  const at = Date.now();
  const MAX = 4;
  let lastErr = null;
  for (let attempt = 0; attempt < MAX; attempt++) {
    const { node, etag } = await getNodeWithEtag(url);
    if (!etag) { const e = new Error('조건부 저장(ETag)을 쓸 수 없어 안전하게 저장할 수 없어요.'); e.code = 'no_etag'; throw e; }
    // 멱등: 이미 커밋됨(응답 유실 후 재시도) → 중복 쓰기/알림 없이 성공 처리
    if (node && ((node.inbox && node.inbox[pushId]) || (node.pending && node.pending[pushId]) || (node.done && node.done[pushId]))) {
      return { ok: true, idempotent: true, pushId };
    }
    const curBox = node && node.doc;
    const curDoc = curBox ? await unseal(key, curBox) : null;
    if (!curDoc) throw keyError();
    const nextDoc = apply(curDoc); // throw conflict / null(no-op)
    if (!nextDoc) { const e = new Error('변경할 내용이 없어요.'); e.code = 'noop'; throw e; }
    const sealedDoc = await seal(key, nextDoc);
    const prevMeta = (node && node.meta && typeof node.meta === 'object') ? node.meta : {};
    const meta = { ...prevMeta, updatedAt: new Date(at).toISOString(), updatedBy: by, rev: (Number(prevMeta.rev) || 0) + 1 };
    const eventBox = await seal(key, { text: notif, at }); // 기존 형식 그대로 {text,at} (암호문에만)
    const newNode = {
      ...(node || {}),
      doc: sealedDoc,
      meta,
      inbox: { ...((node && node.inbox) || {}), [pushId]: { ...eventBox, at } },
      pending: { ...((node && node.pending) || {}), [pushId]: 1 },
    };
    let res;
    try {
      res = await putIfMatch(url, etag, newNode);
    } catch (e) {
      if (isAuthError(e)) throw e; // 인증 취소·거절은 재시도하지 않는다
      // 네트워크 오류 — 썼는지 모름 → 다음 루프 GET 에서 idempotency 로 확인
      lastErr = e; continue;
    }
    if (res.status === 412) { lastErr = conflictError(); continue; } // 충돌 → 재시도
    if (!res.ok) { const e = new Error(`저장 실패 (${res.status})`); e.status = res.status; throw e; }
    return { ok: true, rev: meta.rev, pushId };
  }
  throw lastErr || conflictError();
}
