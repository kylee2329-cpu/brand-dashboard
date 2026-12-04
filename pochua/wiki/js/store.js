/* ===========================================================
   store.js — 브랜드 위키 동기화 (Firebase RTDB · REST 어댑터)
   · 경로: /brandwiki/<wikiId>/...  (회의록 앱과 경로가 달라 별도 래퍼)
   · 암호는 crypto.js(seal/unseal)를 그대로 재사용한다 — 원본은 수정하지 않음
   · #k= 열쇠는 링크 프래그먼트에만 있고 서버로 전송되지 않는다
   · 데이터 노드에는 암호문만 올라간다(예외: meta/pending/done/inbox.at — 짧은 평문)
   =========================================================== */

import { seal, unseal } from './crypto.js';

const RTDB = 'https://pickle-office-c7e87-default-rtdb.firebaseio.com';
const TIMEOUT = 15000;

/** Firebase 키로 안전한 형태인지 — 경로 주입 방지 */
export function safeWikiId(id) {
  return /^[A-Za-z0-9_-]{1,128}$/.test(String(id || ''));
}
function safePushId(id) {
  return /^[A-Za-z0-9_-]{1,160}$/.test(String(id || ''));
}

export function base(wikiId) {
  if (!safeWikiId(wikiId)) throw new Error('보관함 주소 형식이 올바르지 않아요');
  return `${RTDB}/brandwiki/${encodeURIComponent(wikiId)}`;
}

async function req(url, opts = {}, timeout = TIMEOUT) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      ...opts,
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const err = new Error(`동기화 서버 오류 (${res.status})`);
      err.status = res.status;
      throw err;
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  } finally {
    clearTimeout(timer);
  }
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
  const box = await req(`${base(wikiId)}/doc.json`);
  if (!box) return null;
  const doc = await unseal(key, box);
  if (!doc) throw keyError();
  return doc;
}

/** 공유 사본 읽기 — 공유 모드 전용. /share 만 읽는다 */
export async function getShare(wikiId, key) {
  const box = await req(`${base(wikiId)}/share.json`);
  if (!box) return null;
  const doc = await unseal(key, box);
  if (!doc) throw keyError();
  return doc;
}

/** 갱신 표시용 평문 메타 */
export async function getMeta(wikiId) {
  return req(`${base(wikiId)}/meta.json`);
}

/**
 * AI 입력창 제출.
 * 1) inbox/<pushId> ← {v,iv,ct, at} 한 번의 PATCH (암호문 + 평문 at 만)
 * 2) pending/<pushId> ← 1 (PUT) — 순서: inbox 먼저, pending 나중
 * 원문 외 평문은 at(ms)만 올린다.
 */
export async function submitInbox(wikiId, key, text) {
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
  const box = await req(`${base(wikiId)}/inbox/${encodeURIComponent(pushId)}/result.json`);
  if (!box) return null;
  return unseal(key, box);
}

/** 공유 사본 올리기 — 새 shareKey 로 봉인한 (민감정보 제외) 문서를 /share 에 PUT */
export async function putShare(wikiId, shareKey, shareDoc) {
  const box = await seal(shareKey, shareDoc);
  await req(`${base(wikiId)}/share.json`, jsonBody('PUT', box));
  return true;
}
