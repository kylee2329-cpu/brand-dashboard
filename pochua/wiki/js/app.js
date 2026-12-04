/* ===========================================================
   app.js — 포츄아 위키 (브랜드 위키 1호)
   · 읽기 중심 대시보드 + 즉시 검색/복사 + AI 입력창 + 읽기전용 공유
   · 열쇠는 #k= 에만, 서버로 전송 안 함 · private 모드 복원용으로만 localStorage 에 {s,k} 보관(아래 참고)
   =========================================================== */

import { getDoc, getShare, getMeta, submitInbox, getResult, putShare, safeWikiId } from './store.js';
import { newKey, looksLikeKey } from './crypto.js';
import { el, safeUrl, itemCard, kpiRow, asksBlock, historyBlock } from './render.js';

/* ---- URL / 모드 / 자격 복원 --------------------------------
   · private 모드: 명시 URL 자격으로 본문 복호·스키마 확인 성공 후에만
     localStorage('pochua_wiki_auth') 에 {s,k} 저장 · 맨홈/PWA/프래그먼트 제거 시 복원
   · 명시 URL 값이 우선(빈값/불량도 fail-closed, 절대 캐시로 대체 안 함)
   · share=1 은 localStorage 읽기/쓰기 안 함 · 명시 s·k 모두 필요
   · 저장된 열쇠를 URL 에 다시 넣지 않는다 */
const AUTH_STORE = 'pochua_wiki_auth';
const params = new URLSearchParams(location.search);
const SHARE_MODE = params.get('share') === '1';

// '명시' = 값 유효성과 무관하게 URL 에 해당 파라미터가 존재하는지
const S_EXPLICIT = params.has('s');
const S_VAL = params.get('s') || '';
// 해시는 프래그먼트를 쿼리처럼 안전하게 파싱 (비경계 리터럴 k= 오인식·끊김 방지)
const HASH_PARAMS = new URLSearchParams((location.hash || '').replace(/^#/, ''));
const K_EXPLICIT = HASH_PARAMS.has('k');   // '#k' (값 없어도) 존재 = 명시
const K_VAL = HASH_PARAMS.get('k') || '';  // 값 없거나 불량이면 '' → 무효(fail-closed)

// 열쇠 형식: 정확히 base64url 43자 + 32바이트 디코드
function validKey(k) {
  return typeof k === 'string' && /^[A-Za-z0-9_-]{43}$/.test(k) && looksLikeKey(k);
}

function readAuth() {
  // private 모드 전용 · 예외/손상 시 null (크래시 안 됨)
  if (SHARE_MODE) return null;
  try {
    const raw = localStorage.getItem(AUTH_STORE);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o || typeof o !== 'object') return null;
    const s = typeof o.s === 'string' ? o.s : '';
    const k = typeof o.k === 'string' ? o.k : '';
    if (!safeWikiId(s) || !validKey(k)) return null; // 손상·무효 저장은 무시
    return { s, k };
  } catch (e) { return null; }
}
function writeAuth(s, k) {
  if (SHARE_MODE) return;
  try { localStorage.setItem(AUTH_STORE, JSON.stringify({ s, k })); } catch (e) { /* private/quota 무시 */ }
}

// 실제 스키마 확인 (명시 자격 복호 성공 후 저장 게이트)
function isValidDoc(d) {
  return !!(d && typeof d === 'object' && d.brand && typeof d.brand === 'object' && Array.isArray(d.sections));
}

// 사용할 자격 결정 (게이트면 null)
function resolveCreds() {
  if (SHARE_MODE) {
    // localStorage 절대 사용 안 함 · 명시 s·k 모두 필요
    if (S_EXPLICIT && K_EXPLICIT) return { s: S_VAL, k: K_VAL };
    return null;
  }
  const cached = readAuth();
  if (S_EXPLICIT && K_EXPLICIT) {
    // 명시 둘 다 → 그대로 (틀리면 fail-closed, 캐시로 대체 안 함)
    return { s: S_VAL, k: K_VAL };
  }
  if (S_EXPLICIT && !K_EXPLICIT) {
    // 명시 s + 열쇠 없음 → '같은 s' 의 캐시 열쇠만 사용(다른 보관함 열쇠 페어링 금지)
    if (cached && S_VAL && cached.s === S_VAL) return { s: S_VAL, k: cached.k };
    return null;
  }
  if (!S_EXPLICIT && K_EXPLICIT) {
    // 명시 열쇠 + s 없음 → 열쇠가 캐시 열쇠와 일치할 때만 캐시 s 사용(잘못된 보관함 선택 방지)
    if (cached && K_VAL && cached.k === K_VAL) return { s: cached.s, k: K_VAL };
    return null;
  }
  // 둘 다 없음(맨홈/PWA/프래그먼트 제거) → 전체 캐시 복원
  if (cached) return { s: cached.s, k: cached.k };
  return null;
}

const CREDS = resolveCreds();
const WIKI_ID = CREDS ? CREDS.s : '';
const KEY = CREDS ? CREDS.k : '';
const FROM_EXPLICIT = S_EXPLICIT && K_EXPLICIT; // 명시 둘 다일 때만 저장 대상

/* ---- 상태 ------------------------------------------------ */
let doc = null;
let meta = null;
let activeView = null;      // section.id | '__asks' | '__history'
let searchQuery = '';
let docTimer = null;
let resultTimer = null;
let submitting = false;
let composerOpen = false;  // 컴포저 펼침 상태
let refreshing = false;    // 중복 리로드 방지
let updateShown = false;   // 업데이트 버튼 표시 여부
let lastSig = '';          // doc+meta 지문 — 변경 없으면 재그리기 생략
let authSaved = false;     // 명시 페이지 최초 성공 로드 때 딱 한 번만 저장(폴링 재저장 방지)

const $ = (id) => document.getElementById(id);

/* ---- 복사 ------------------------------------------------ */
async function writeClip(text) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (e) { /* fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (e) {
    return false;
  }
}
async function copy(text, label) {
  const ok = await writeClip(String(text == null ? '' : text));
  toast(ok ? '복사됨' : '복사 실패 — 길게 눌러 직접 복사해 주세요');
}

/* ---- 토스트 ---------------------------------------------- */
let toastTimer = null;
function toast(msg) {
  const t = $('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1600);
}

/* ---- 게이트 / 오류 화면 ---------------------------------- */
function showGate(message) {
  hide($('skeleton'));
  hide($('app'));
  const gate = $('gate');
  gate.textContent = '';
  const card = el('div', { class: 'gate-card' }, [
    el('div', { class: 'gate-logo' }, '포'),
    el('h2', {}, '전용 링크로 열어 주세요'),
    el('p', { class: 'gate-sub' }, message || '대표님께 전달된 링크(?s= 와 #k= 포함)를 붙여넣으면 바로 열립니다.'),
  ]);
  const input = el('input', {
    class: 'gate-input', type: 'text', placeholder: '여기에 전용 링크를 붙여넣으세요',
    autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
  });
  const btn = el('button', { class: 'btn btn-primary', type: 'button' }, '열기');
  const go = () => {
    const v = input.value.trim();
    if (!v) return;
    try {
      const u = new URL(v, location.href);
      const sp = new URLSearchParams(u.search);
      const s = sp.get('s');
      const share = sp.get('share') === '1';
      const hp = new URLSearchParams((u.hash || '').replace(/^#/, ''));
      const k = hp.get('k') || '';
      if (s && safeWikiId(s) && validKey(k)) {
        // 같은 출처 + 정규 위키 경로로 재구성 (붙여넣은 링크의 외부 출처/경로로 이동하지 않음)
        const dest = new URL(location.href);
        dest.search = '?s=' + encodeURIComponent(s) + (share ? '&share=1' : '');
        dest.hash = 'k=' + k;
        // 같은 path+query 에 프래그먼트만 다르면 href 변경만으로는 재부팅이 안 되므로 강제 리로드
        if (dest.pathname === location.pathname && dest.search === location.search) {
          location.hash = dest.hash;
          location.reload();
        } else {
          location.href = dest.href;
        }
        return;
      }
    } catch (e) { /* ignore */ }
    toast('이 링크에서 올바른 주소와 열쇠를 찾지 못했어요');
  };
  btn.addEventListener('click', go);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  card.appendChild(el('div', { class: 'gate-row' }, [input, btn]));
  gate.appendChild(card);
  show(gate);
}

function hide(n) { if (n) n.hidden = true; }
function show(n) { if (n) n.hidden = false; }

/* ---- 민감정보 제외 사본 (공유용) ------------------------- */
function stripSensitive(srcDoc) {
  const out = JSON.parse(JSON.stringify(srcDoc || {}));
  if (Array.isArray(out.sections)) {
    out.sections = out.sections.map((sec) => {
      const s = Object.assign({}, sec);
      s.items = (Array.isArray(sec.items) ? sec.items : []).filter((it) => it.sensitive !== true);
      return s;
    });
  }
  return out;
}
function sensitiveItems(srcDoc) {
  const list = [];
  for (const sec of (Array.isArray(srcDoc.sections) ? srcDoc.sections : [])) {
    for (const it of (Array.isArray(sec.items) ? sec.items : [])) {
      if (it.sensitive === true) list.push({ sec: sec.title || sec.id, label: it.label || it.id });
    }
  }
  return list;
}

/* ---- 데이터 로드 ----------------------------------------- */
async function loadData(initial) {
  try {
    if (SHARE_MODE) {
      const shared = await getShare(WIKI_ID, KEY);
      if (!shared) { showGate('공유 사본이 아직 없어요.'); return; }
      // 방어적으로 한 번 더 민감 항목 제거
      doc = stripSensitive(shared);
      meta = null;
    } else {
      const d = await getDoc(WIKI_ID, KEY);
      if (!d) { showGate('이 보관함에는 아직 문서가 없어요.'); return; }
      doc = d;
      // 스키마 확인 후, '명시 자격'의 최초 성공 로드 때 딱 한 번만 저장 (meta 실패와 무관,
      // 폴링 재저장 방지 → 오래된 탭이 새 탭의 선택을 덮어쓰지 않음)
      if (initial && FROM_EXPLICIT && !authSaved && isValidDoc(d)) { writeAuth(WIKI_ID, KEY); authSaved = true; }
      // meta 는 독립적으로 — 실패해도 저장/렌더에 영향 없음
      try { meta = await getMeta(WIKI_ID); } catch (e) { meta = null; }
    }
    // 변경 없으면 재그리기 생략 — 선택된 카드/터치 끈김 방지
    const sig = JSON.stringify({ d: doc, m: meta });
    if (!initial && sig === lastSig) return;
    lastSig = sig;
    paint();
    if (initial) {
      hide($('skeleton'));
      show($('app'));
      // 헤더가 보이고 레이아웃된 뒤 실측값으로 --hh 정렬 (RO 레이스 방지)
      requestAnimationFrame(() => {
        $('app').classList.add('ready');
        applyHeaderHeight();
      });
      setTimeout(applyHeaderHeight, 300);
    }
  } catch (e) {
    if (e && e.code === 'key') {
      showGate(SHARE_MODE ? '이 링크의 열쇠로는 열 수 없어요.' : '이 링크의 열쇠로는 열 수 없어요.');
    } else if (initial) {
      showGate('데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    } else {
      toast('새로고침 실패 — 연결을 확인해 주세요');
    }
  }
}

/* ---- 그리기 ---------------------------------------------- */
function paint() {
  if (!doc) return;
  const brand = doc.brand || {};

  // 헤더
  $('brand-name').textContent = brand.name || '브랜드 위키';
  $('brand-tagline').textContent = brand.tagline || '';
  $('brand-logo').textContent = (brand.name || '포').slice(0, 1);

  // 갱신 시각
  const updatedAt = (meta && meta.updatedAt) || doc.updatedAt || '';
  const updatedBy = (meta && meta.updatedBy) || doc.updatedBy || '';
  $('meta-updated').textContent = updatedAt ? ('갱신 ' + fmtTime(updatedAt)) : '';
  $('foot-meta').textContent = [updatedAt ? ('갱신 ' + fmtTime(updatedAt)) : '', updatedBy]
    .filter(Boolean).join(' · ');

  // 헤더 퀵링크(문서에서 스코프) — 물량·단가 앱은 정적
  paintQuickLinks();

  // KPI
  const kpi = $('kpi');
  kpi.textContent = '';
  kpi.appendChild(kpiRow(brand.hero));

  // 네비(사이드바 + 폰 칩)
  paintNav();

  // 본문
  paintMain();
}

function fmtTime(s) {
  const d = new Date(s);
  if (isNaN(d.getTime())) return String(s);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function paintQuickLinks() {
  const box = $('quick-links');
  box.textContent = '';
  // 정적: 물량·단가 앱 (상대경로) — 툴바용 짧은 라벨 + 전체 설명은 title
  box.appendChild(el('a', {
    class: 'ql', href: '../', rel: 'noopener noreferrer', title: '물량·단가 앱',
  }, '단가'));
  // 문서에서: 슬랙 / 노션 등 link 항목
  const want = [
    { ids: ['slack'], match: /슬랙|slack/i, text: '슬랙', title: '슬랙 #포츄아' },
    { ids: ['notion'], match: /노션|notion/i, text: '노션', title: '노션 S 보드' },
  ];
  const allItems = [];
  for (const sec of (Array.isArray(doc.sections) ? doc.sections : [])) {
    for (const it of (Array.isArray(sec.items) ? sec.items : [])) allItems.push(it);
  }
  for (const w of want) {
    const found = allItems.find((it) =>
      it.url && (w.ids.includes(it.id) || (it.label && w.match.test(it.label))));
    const href = found && safeUrl(found.url);
    if (href) box.appendChild(el('a', { class: 'ql', href, target: '_blank', rel: 'noopener noreferrer', title: w.title || w.text }, w.text));
  }
}

function sectionCount(sec) {
  return (Array.isArray(sec.items) ? sec.items.length : 0);
}

function paintNav() {
  const sections = Array.isArray(doc.sections) ? doc.sections : [];
  if (!activeView || !navViewExists(activeView)) {
    activeView = sections.length ? sections[0].id : '__asks';
  }
  const build = (container, chip) => {
    container.textContent = '';
    for (const sec of sections) {
      // 카테고리 이모지는 쓰지 않는다 — 제목만
      container.appendChild(navBtn(sec.id, (sec.title || sec.id), String(sectionCount(sec)) + '개', chip));
    }
    container.appendChild(navBtn('__asks', '확인 필요', String((doc.asks || []).length), chip));
    container.appendChild(navBtn('__history', '히스토리', String((doc.history || []).length), chip));
  };
  build($('sidebar-nav'), false);
  build($('chip-nav'), true);
}

function navViewExists(id) {
  if (id === '__asks' || id === '__history') return true;
  return (Array.isArray(doc.sections) ? doc.sections : []).some((s) => s.id === id);
}

function navBtn(id, label, count, chip) {
  const active = id === activeView && !searchQuery;
  const btn = el('button', {
    class: (chip ? 'chip' : 'nav-btn') + (active ? ' active' : ''),
    type: 'button',
  }, [
    el('span', { class: 'nav-t' }, label),
    chip ? null : el('span', { class: 'nav-c' }, count),
  ]);
  btn.addEventListener('click', () => {
    activeView = id;
    if (searchQuery) { searchQuery = ''; $('search').value = ''; }
    paintNav();
    paintMain();
  });
  return btn;
}

function paintMain() {
  const main = $('main');
  main.textContent = '';

  if (searchQuery) {
    main.appendChild(searchResults(searchQuery));
    return;
  }
  if (activeView === '__asks') {
    main.appendChild(sectionTitle('확인 필요'));
    main.appendChild(asksBlock(doc.asks, Date.now()));
    return;
  }
  if (activeView === '__history') {
    main.appendChild(sectionTitle('히스토리'));
    main.appendChild(historyBlock(doc.history));
    return;
  }
  const sec = (Array.isArray(doc.sections) ? doc.sections : []).find((s) => s.id === activeView);
  if (!sec) { main.appendChild(el('div', { class: 'empty' }, '섹션이 없어요.')); return; }
  main.appendChild(sectionTitle(sec.title || sec.id));
  const grid = el('div', { class: 'ios-group' });
  const items = Array.isArray(sec.items) ? sec.items : [];
  if (!items.length) grid.appendChild(el('div', { class: 'empty' }, '항목이 없어요.'));
  for (const it of items) grid.appendChild(itemCard(it, copy));
  main.appendChild(grid);
}

function sectionTitle(text) {
  return el('h2', { class: 'sec-title' }, text);
}

function searchResults(q) {
  const needle = q.toLowerCase();
  const hits = [];
  for (const sec of (Array.isArray(doc.sections) ? doc.sections : [])) {
    for (const it of (Array.isArray(sec.items) ? sec.items : [])) {
      const hay = [it.label, it.value, it.note].filter(Boolean).join(' ').toLowerCase();
      if (hay.indexOf(needle) !== -1) hits.push(it);
    }
  }
  const wrap = el('div', {});
  wrap.appendChild(sectionTitle('검색 결과 ' + hits.length + '건'));
  const grid = el('div', { class: 'ios-group' });
  if (!hits.length) grid.appendChild(el('div', { class: 'empty' }, '찾는 내용이 없어요.'));
  for (const it of hits) grid.appendChild(itemCard(it, copy));
  wrap.appendChild(grid);
  return wrap;
}

/* ---- 검색 입력 ------------------------------------------- */
function bindSearch() {
  const input = $('search');
  input.addEventListener('input', () => {
    searchQuery = input.value.trim();
    paintNav();
    paintMain();
  });
}

/* ---- AI 입력창(컴포저) ----------------------------------- */
function openComposer() {
  const c = $('composer');
  if (!c) return;
  c.classList.add('open');
  const trig = $('composer-trigger');
  if (trig) trig.setAttribute('aria-expanded', 'true');
  composerOpen = true;
  const ta = $('inbox-text');
  if (ta) ta.focus();
}
function foldComposer() {
  const c = $('composer');
  if (!c || !composerOpen) return;
  c.classList.remove('open');
  const trig = $('composer-trigger');
  if (trig) { trig.setAttribute('aria-expanded', 'false'); trig.focus(); }
  composerOpen = false;
  // 초안(textarea 값)은 지우지 않고 보존한다
}

function bindComposer() {
  const box = $('composer');
  if (SHARE_MODE) { if (box) box.hidden = true; return; }
  const ta = $('inbox-text');
  const btn = $('inbox-send');
  const status = $('inbox-status');
  const trigger = $('composer-trigger');
  const cancel = $('composer-cancel');

  if (trigger) trigger.addEventListener('click', openComposer);
  if (cancel) cancel.addEventListener('click', foldComposer);
  // Esc: 접고 초안 보존 (전역 핸들러와 중복 방지 위해 전파 중단)
  ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); foldComposer(); } });

  const setOnline = () => {
    const off = !navigator.onLine;
    btn.disabled = off || submitting;
    if (off) status.textContent = '인터넷 연결 후 다시 시도해 주세요.';
    else if (!submitting) status.textContent = '';
  };
  window.addEventListener('online', setOnline);
  window.addEventListener('offline', setOnline);
  setOnline();

  btn.addEventListener('click', async () => {
    const text = ta.value.trim();
    if (!text || submitting) return;
    if (!navigator.onLine) { setOnline(); return; }
    submitting = true;
    btn.disabled = true;
    status.textContent = '레이카가 분류 중…';
    try {
      const pushId = await submitInbox(WIKI_ID, KEY, text);
      ta.value = '';
      pollResult(pushId);
    } catch (e) {
      // 상태 초기화를 먼저 하고, 실패 메시지를 마지막에 썼서 setOnline 에 지워지지 않게
      submitting = false;
      btn.disabled = !navigator.onLine;
      status.textContent = '전송 실패 — 잠시 후 다시 시도해 주세요.';
    }
  });
}

function pollResult(pushId) {
  const status = $('inbox-status');
  const started = Date.now();
  clearInterval(resultTimer);
  resultTimer = setInterval(async () => {
    if (Date.now() - started > 180000) { // 3분
      clearInterval(resultTimer);
      status.textContent = '분류 대기 중이에요 · 결과는 자동으로 반영됩니다.';
      submitting = false;
      $('inbox-send').disabled = !navigator.onLine;
      return;
    }
    try {
      const r = await getResult(WIKI_ID, KEY, pushId);
      if (r) {
        clearInterval(resultTimer);
        submitting = false;
        $('inbox-send').disabled = !navigator.onLine;
        const sum = (r && r.summary) ? String(r.summary) : '반영되었어요.';
        toast(sum);              // 스펙대로 summary 토스트
        status.textContent = sum; // 상태에도 보존
        await loadData(false);
      }
    } catch (e) { /* 다음 주기에 재시도 */ }
  }, 4000); // 4초
}

/* ---- 공유 (읽기전용 · 민감정보 제외) --------------------- */
function bindShare() {
  const btn = $('btn-share');
  if (SHARE_MODE) { if (btn) btn.hidden = true; return; }
  btn.addEventListener('click', openShareModal);
}

function openShareModal() {
  const removed = sensitiveItems(doc);
  const shareDoc = stripSensitive(doc);
  const keptCount = shareDoc.sections
    ? shareDoc.sections.reduce((n, s) => n + (s.items ? s.items.length : 0), 0) : 0;

  const body = el('div', {});
  body.appendChild(el('p', { class: 'modal-lead' },
    '민감 항목을 뺀 읽기 전용 사본을 새 열쇠로 만들어요. 아래 내용을 확인해 주세요.'));
  body.appendChild(el('div', { class: 'modal-stat' }, [
    el('div', { class: 'ms' }, [el('b', {}, String(keptCount)), el('span', {}, '개 포함')]),
    el('div', { class: 'ms' }, [el('b', {}, String(removed.length)), el('span', {}, '개 제외(민감)')]),
  ]));
  if (removed.length) {
    const ul = el('ul', { class: 'modal-removed' });
    for (const r of removed) ul.appendChild(el('li', {}, (r.sec ? r.sec + ' · ' : '') + r.label));
    body.appendChild(el('div', { class: 'modal-sub' }, '제외되는 항목'));
    body.appendChild(ul);
  }

  const confirm = el('button', { class: 'btn btn-primary', type: 'button' }, '공유 링크 만들기');
  const result = el('div', { class: 'modal-result' });
  confirm.addEventListener('click', async () => {
    confirm.disabled = true;
    confirm.textContent = '만드는 중…';
    try {
      const shareKey = newKey();
      await putShare(WIKI_ID, shareKey, shareDoc);
      const u = new URL(location.href);
      u.search = '?s=' + encodeURIComponent(WIKI_ID) + '&share=1';
      u.hash = 'k=' + shareKey;
      result.textContent = '';
      const link = u.href;
      const field = el('input', { class: 'gate-input', type: 'text', readonly: 'true', value: link });
      const copyBtn = el('button', { class: 'btn btn-primary', type: 'button' }, '복사');
      copyBtn.addEventListener('click', () => copy(link, '공유 링크'));
      result.appendChild(el('div', { class: 'modal-sub' }, '공유 링크 (기존 링크는 무효화됩니다)'));
      result.appendChild(el('div', { class: 'gate-row' }, [field, copyBtn]));
      field.focus(); field.select();
    } catch (e) {
      result.textContent = '공유 사본을 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
    } finally {
      confirm.disabled = false;
      confirm.textContent = removed.length ? '다시 만들기(재발급)' : '다시 만들기';
    }
  });

  openModal('공유 (읽기 전용)', [body, confirm, result]);
}

function openModal(title, children) {
  const root = $('modal-root');
  root.textContent = '';
  const panel = el('div', { class: 'modal-panel' });
  const head = el('div', { class: 'modal-head' }, [
    el('h3', {}, title),
    (() => {
      const x = el('button', { class: 'modal-x', type: 'button', 'aria-label': '닫기' }, '✕');
      x.addEventListener('click', closeModal);
      return x;
    })(),
  ]);
  panel.appendChild(head);
  const bodyWrap = el('div', { class: 'modal-body' });
  for (const c of children) if (c) bodyWrap.appendChild(c);
  panel.appendChild(bodyWrap);
  const overlay = el('div', { class: 'modal-overlay' }, [panel]);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });
  root.appendChild(overlay);
  root.hidden = false;
}
function closeModal() {
  const root = $('modal-root');
  root.textContent = '';
  root.hidden = true;
}

/* ---- 폴링(문서 자동 반영) -------------------------------- */
function startDocPolling() {
  if (SHARE_MODE) return; // 공유 모드는 /share GET 만, 자동 폴링 없음
  clearInterval(docTimer);
  docTimer = setInterval(() => {
    if (document.visibilityState === 'visible') loadData(false);
  }, 20000); // 20초
}

/* ---- 전역 바인딩 ----------------------------------------- */
function bindGlobal() {
  const refresh = $('btn-refresh');
  if (refresh) refresh.addEventListener('click', () => loadData(false).then(() => toast('새로고침')));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement && document.activeElement.id !== 'search'
        && (!document.activeElement.tagName || !/INPUT|TEXTAREA/.test(document.activeElement.tagName))) {
      e.preventDefault();
      $('search').focus();
    } else if (e.key === 'Escape') {
      if (!$('modal-root').hidden) { closeModal(); return; }
      if (composerOpen) { foldComposer(); return; }
      const s = $('search');
      if (document.activeElement === s) { s.value = ''; searchQuery = ''; s.blur(); paintNav(); paintMain(); }
    }
  });
}

/* ---- 공유 모드 UI 정리 ----------------------------------- */
function applyShareMode() {
  if (!SHARE_MODE) return;
  document.body.classList.add('share-mode');
  const badge = $('readonly-badge');
  if (badge) badge.hidden = false;
}

/* ---- 부트 ------------------------------------------------ */
function preloadFonts() {
  // 핀 고정 Pretendard Variable 가중치를 명시적으로 로드 (폴백 방지)
  try {
    if (document.fonts && document.fonts.load) {
      document.fonts.load('500 1em "Pretendard Variable"');
      document.fonts.load('600 1em "Pretendard Variable"');
      document.fonts.load('700 1em "Pretendard Variable"');
    }
  } catch (e) { /* 무시 */ }
}

/* 헤더 실제 높이에 사이드바 sticky top/height 를 맞춘다 (quick-link 줄바꿈 등으로 높이 변동 대응)
   · CSS 의 --hh 기본값(65px)은 폴백 · 여기서 실제 높이로 덮어쓴다 */
function applyHeaderHeight() {
  const header = document.querySelector('header.top');
  if (!header) return;
  const h = Math.round(header.getBoundingClientRect().height);
  if (h > 0) document.documentElement.style.setProperty('--hh', h + 'px');
}
function syncHeaderHeight() {
  const header = document.querySelector('header.top');
  if (!header) return;
  applyHeaderHeight();
  if (typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(applyHeaderHeight);
    ro.observe(header);
  }
  // 가드 폴백 + 레이아웃 폭/폰트 변화 대응
  window.addEventListener('resize', applyHeaderHeight);
  window.addEventListener('orientationchange', applyHeaderHeight);
  if (document.fonts && document.fonts.ready && document.fonts.ready.then) {
    document.fonts.ready.then(applyHeaderHeight).catch(() => {});
  }
}

function boot() {
  preloadFonts();
  syncHeaderHeight();
  bindGlobal();
  bindSearch();
  bindComposer();
  bindShare();
  applyShareMode();

  if (!WIKI_ID || !KEY) { showGate(); return; }
  if (!safeWikiId(WIKI_ID) || !looksLikeKey(KEY)) {
    showGate('링크의 주소나 열쇠 형식이 올바르지 않아요.');
    return;
  }
  loadData(true).then(startDocPolling);
}

/* 작업 중(더티 초안·전송 중)인가 — 새 버전 자동 리로드로 더티 초안을 날리지 않기 위해 */
function isBusy() {
  const ta = $('inbox-text');
  const hasDraft = !!(ta && ta.value && ta.value.trim().length > 0);
  return submitting || hasDraft;
}

/* 작업 중일 때만 띄우는 지속 업데이트 버튼 (초안 평문 저장 없이, 사용자가 누를 때만 리로드) */
function showUpdate() {
  if (updateShown) return;
  updateShown = true;
  const b = el('button', { class: 'btn btn-primary', type: 'button' }, '새 버전 적용');
  b.addEventListener('click', () => { refreshing = true; location.reload(); });
  const bar = el('div', { class: 'update-bar', role: 'status' }, [b]);
  document.body.appendChild(bar);
}

/* 서비스워커 등록 — 이 폴더 범위(scope)로만.
   이미 제어되던 페이지에서 새 SW 가 제어권을 가져오면:
   · 평상시 자동 리로드(최신 자산 반영) · 더티 초안/전송 중이면 리로드 대신 버튼 */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // 제어되지 않던 페이지는 최초 claim 때 controllerchange 가 한 번 나온다 — 그 한 번만 소비하고
  // 이후(실제 업데이트)부터 가드 리로드. 이미 제어되던 페이지는 처음부터 업데이트로 처리.
  let settled = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    if (!settled) { settled = true; return; } // 최초 claim 소비
    if (isBusy()) { showUpdate(); return; } // 더티 초안/전송 중 → 리로드 대신 버튼
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
}

registerSW();
boot();
