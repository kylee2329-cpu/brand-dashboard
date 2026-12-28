/* ===========================================================
   app.js — 포츄아 위키 (브랜드 위키 1호)
   · 읽기 중심 대시보드 + 즉시 검색/복사 + AI 입력창 + 읽기전용 공유
   · 열쇠는 #k= 에만, 서버로 전송 안 함 · private 모드 복원용으로만 localStorage 에 {s,k} 보관(아래 참고)
   =========================================================== */

import {
  getDoc, getShare, getMeta, submitInbox, getResult, putShare, safeWikiId, commitEdit,
  allowAuthPrompt, isAuthError, isAuthBlocked, hasAccessToken, isAccessPromptOpen,
  registerLinkKey, forgetAccessToken,
} from './store.js?v=25';
import { newKey, looksLikeKey, seal, unseal, toB64url } from './crypto.js';
import {
  el, safeUrl, itemCard, kpiRow, asksBlock, historyBlock,
  svgIcon, collectChannels, APP_ICON, vendorsToText, vendorsFromText, allocToText, allocFromText,
  accountsToText, targetsToText,
} from './render.js';
import { contentReportsView, reportsBadge } from './content-report.js';
import { wikiSectionViews } from './section-views.js';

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
const CAN_EDIT = !SHARE_MODE;                    // 공유 모드엔 수정 UI/커밋 없음 (private 전용)

/* ---- 상태 ------------------------------------------------ */
let doc = null;
let meta = null;
let activeView = null;      // view ID; a split view can share a stored section ID
let sectionViews = [];       // display-only; never serialized or used as a write target
let searchQuery = '';
let docTimer = null;
let resultTimer = null;
let submitting = false;
let composerOpen = false;  // 컴포저 펼침 상태
let refreshing = false;    // 중복 리로드 방지
let updateShown = false;   // 업데이트 버튼 표시 여부
let lastSig = '';          // doc+meta 지문 — 변경 없으면 재그리기 생략
let authSaved = false;     // 명시 페이지 최초 성공 로드 때 딱 한 번만 저장(폴링 재저장 방지)
let editing = null;        // 수정 창 열림 상태 — 폴링/새로고침이 더티 편집을 덮지 않게
let editPending = false;   // 저장 요청 진행 중 (취소/내비 잠금)
let editEl = null;         // 인라인 폼 DOM
let editHidden = [];       // 폼 노출 위해 숨긴 노드(복원용)
let editReturnFocus = null;// 닫을 때 포커스 되돌릴 연필
let contentReports = null;  // data/content-reports.json — 콘텐츠 보고서 탭 (주간 누적)
let contentReportsErr = false;
let contentReportsLoading = false;

/** 콘텐츠 보고서 데이터(정적 JSON) 불러오기 — 실패해도 위키 본문에는 영향 없음 */
async function loadContentReports() {
  if (contentReportsLoading) return;
  contentReportsLoading = true;
  contentReportsErr = false;
  try {
    const res = await fetch('./data/content-reports.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    contentReports = await res.json();
  } catch (e) {
    contentReportsErr = true;
  } finally {
    contentReportsLoading = false;
  }
  if (doc) {
    paintNav();
    if (activeView === '__content' && !searchQuery && !editing) paintMain();
  }
}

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

/* 접근 열쇠를 취소했거나 틀렸을 때 — 버튼을 눌러야만 다시 묻는다 */
function showAuthGate(message) {
  hide($('skeleton'));
  hide($('app'));
  const gate = $('gate');
  gate.textContent = '';
  const btn = el('button', { class: 'btn btn-primary', type: 'button' }, '접근 열쇠 입력');
  btn.addEventListener('click', () => {
    hide(gate);
    show($('skeleton'));
    allowAuthPrompt();
    loadData(true);
  });
  gate.appendChild(el('div', { class: 'gate-card' }, [
    el('div', { class: 'gate-logo' }, '포'),
    el('h2', {}, '접근 열쇠가 필요해요'),
    el('p', { class: 'gate-sub' }, message),
    el('div', { class: 'gate-row' }, [btn]),
  ]));
  show(gate);
}

function hide(n) { if (n) n.hidden = true; }
function show(n) { if (n) n.hidden = false; }

/* ---- 민감정보 제외 사본 (공유용) ------------------------- */
function stripSensitive(srcDoc) {
  const out = JSON.parse(JSON.stringify(srcDoc || {}));
  delete out.trash; // 삭제 보관함은 공유 사본에 넣지 않는다(민감 항목 포함 가능)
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
  if (!initial && editing) return; // 수정 중엔 폴링/새로고침이 더티 편집을 덮지 않는다
  try {
    if (SHARE_MODE) {
      const shared = await getShare(WIKI_ID, KEY);
      if (!shared) { showGate('공유 사본이 아직 없어요.'); return; }
      // 방어적으로 한 번 더 민감 항목 제거
      doc = stripSensitive(shared);
      meta = null;
    } else {
      // meta 를 먼저 읽는다 — 읽는 사이에 저장이 끼어도 다음 meta 확인에서 다시 받는다.
      // 인증 취소·거절 외의 meta 실패는 저장/렌더에 영향 없음.
      let nextMeta = null;
      try { nextMeta = await getMeta(WIKI_ID); } catch (e) { if (isAuthError(e)) throw e; }
      const d = await getDoc(WIKI_ID, KEY);
      if (!d) { showGate('이 보관함에는 아직 문서가 없어요.'); return; }
      doc = d;
      meta = nextMeta;
      // 스키마 확인 후, '명시 자격'의 최초 성공 로드 때 딱 한 번만 저장 (meta 실패와 무관,
      // 폴링 재저장 방지 → 오래된 탭이 새 탭의 선택을 덮어쓰지 않음)
      if (initial && FROM_EXPLICIT && !authSaved && isValidDoc(d)) { writeAuth(WIKI_ID, KEY); authSaved = true; }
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
    if (isAuthError(e)) {
      if (initial) showAuthGate(e.message);
      else toast(e.message);
    } else if (e && e.code === 'key') {
      showGate(SHARE_MODE ? '이 링크의 열쇠로는 열 수 없어요.' : '이 링크의 열쇠로는 열 수 없어요.');
    } else if (initial) {
      showGate('데이터를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
    } else {
      toast('새로고침 실패 — 연결을 확인해 주세요');
    }
    return false;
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
  kpi.appendChild(kpiRow(brand.hero, CAN_EDIT ? ((i) => (btn) => openHeroEditor(i, btn)) : null));

  // 네비(사이드바 + 폰 칩) — 기존 공유 사본과 편집 원본에 같은 화면 분류 적용
  sectionViews = wikiSectionViews(doc.sections);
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

/* 툴바 채널 버튼 — 주소가 있으면 새 창 열기, 없으면 안내(toast) 버튼 */
const QL_MISSING = {
  blog: '네이버 블로그 주소가 아직 등록되지 않았어요',
  youtube: '유튜브 채널 주소가 아직 등록되지 않았어요',
};
function qlNode(ch) {
  if (ch.href) {
    return el('a', {
      class: 'ql', href: ch.href, target: '_blank', rel: 'noopener noreferrer',
      title: ch.action,
    }, [svgIcon(ch.shapes), ch.label]);
  }
  const btn = el('button', {
    class: 'ql ql-off', type: 'button',
    title: QL_MISSING[ch.key] || (ch.label + ' 주소가 아직 등록되지 않았어요'),
    'aria-label': ch.label + ' — 주소 미등록',
  }, [svgIcon(ch.shapes), ch.label]);
  btn.addEventListener('click', () => toast(QL_MISSING[ch.key] || (ch.label + ' 주소가 아직 등록되지 않았어요')));
  return btn;
}

function paintQuickLinks() {
  const box = $('quick-links');
  box.textContent = '';
  // 정적: 물량·단가 앱 (상대경로) — 툴바용 짧은 라벨 + 전체 설명은 title
  box.appendChild(el('a', {
    class: 'ql', href: '../', rel: 'noopener noreferrer', title: '물량·단가 앱',
  }, [svgIcon(APP_ICON), '단가']));

  // 문서에서 인식한 공식 채널 (주소 없으면 기본값/안내)
  const channels = collectChannels(doc);
  const find = (k) => channels.find((c) => c.key === k) || null;

  // 공식 채널: 인스타 · 스레드 · 블로그
  for (const ch of [find('instagram'), find('threads'), find('blog')]) {
    if (ch) box.appendChild(qlNode(ch));
  }
  // 협업·판매: 슬랙 · 스마트스토어 (문서에 주소가 있을 때만) — 노션은 툴바에서 제외(대표님 지시 12/14)
  for (const k of ['slack', 'smartstore']) {
    const ch = find(k);
    if (ch && ch.href) box.appendChild(qlNode(ch));
  }
}

function sectionCount(sec) {
  return (Array.isArray(sec.items) ? sec.items.length : 0);
}

function paintNav() {
  const sections = sectionViews;
  if (!activeView || !navViewExists(activeView)) {
    activeView = sections.length ? sections[0].id : '__asks';
  }
  const build = (container, chip) => {
    container.textContent = '';
    for (const sec of sections) {
      // 카테고리 이모지는 쓰지 않는다 — 제목만
      container.appendChild(navBtn(sec.id, (sec.title || sec.id), String(sectionCount(sec)) + '개', chip));
    }
    container.appendChild(navBtn('__content', '콘텐츠 보고서', contentReports ? reportsBadge(contentReports) : (contentReportsErr ? '' : '…'), chip));
    container.appendChild(navBtn('__asks', '확인 필요', String((doc.asks || []).length + flaggedItems().length), chip));
    container.appendChild(navBtn('__history', '히스토리', String((doc.history || []).length), chip));
  };
  build($('sidebar-nav'), false);
  build($('chip-nav'), true);
}

function navViewExists(id) {
  if (id === '__asks' || id === '__history' || id === '__content') return true;
  return sectionViews.some((s) => s.id === id);
}

function selectView(id) {
  if (editing) { if (editPending) return false; closeInlineEdit(false); }
  activeView = id;
  if (searchQuery) { searchQuery = ''; $('search').value = ''; }
  paintNav();
  paintMain();
  return true;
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
  if (active) btn.setAttribute('aria-current', 'page');
  btn.addEventListener('click', () => selectView(id));
  return btn;
}

function sectionLinks(sec, channels) {
  const links = [];
  if (sec.role === 'sales') {
    const store = channels.find((ch) => ch.key === 'smartstore' && ch.href);
    if (store) links.push(qlNode(store));
    links.push(el('a', {
      class: 'ql', href: 'https://pochua.com/', target: '_blank', rel: 'noopener noreferrer',
    }, '공식몰 보기'));
  }
  const related = sec.role === 'sales' ? 'targets' : sec.role === 'targets' ? 'sales' : '';
  const other = related && sectionViews.find((s) => s.role === related);
  if (other) {
    const jump = el('button', { class: 'ql', type: 'button' }, other.title + ' 보기');
    jump.addEventListener('click', () => {
      if (selectView(other.id)) {
        const heading = $('main').querySelector('.sec-title');
        if (heading) { heading.tabIndex = -1; heading.focus(); }
      }
    });
    links.push(jump);
  }
  return links.length ? el('div', { class: 'v-link-btns section-channels' }, links) : null;
}

function paintMain() {
  const main = $('main');
  main.textContent = '';

  if (searchQuery) {
    main.appendChild(searchResults(searchQuery));
    return;
  }
  if (activeView === '__content') {
    main.appendChild(sectionTitle('콘텐츠 보고서'));
    if (contentReports) main.appendChild(contentReportsView(contentReports));
    else if (contentReportsErr) main.appendChild(el('div', { class: 'empty' }, '콘텐츠 보고서 데이터를 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.'));
    else main.appendChild(el('div', { class: 'empty' }, '콘텐츠 보고서를 불러오는 중…'));
    return;
  }
  if (activeView === '__asks') {
    main.appendChild(sectionTitle('확인 필요'));
    main.appendChild(asksBlock(doc.asks, Date.now(), CAN_EDIT ? ((id) => (btn) => openAskEditor(id, btn)) : null,
      doc.asksDone, CAN_EDIT ? ((id) => (btn) => reopenAsk(id, btn)) : null,
      CAN_EDIT ? ((id) => (btn) => deleteAsk(id, btn)) : null));
    // 카테고리 항목 중 배지가 '확인필요'인 것 — 배지를 '확정'으로 바꾸면 여기서 빠진다
    const flagged = flaggedItems();
    if (flagged.length) {
      main.appendChild(el('h3', { class: 'sub-title' }, '항목 중 확인필요 ' + flagged.length + '건'));
      const g = el('div', { class: 'ios-group' });
      const chs = collectChannels(doc);
      for (const f of flagged) g.appendChild(cardFor(f.it, f.secId, chs, f.secName));
      main.appendChild(g);
    }
    return;
  }
  if (activeView === '__history') {
    main.appendChild(sectionTitle('히스토리'));
    main.appendChild(historyBlock(doc.history));
    return;
  }
  const sec = sectionViews.find((s) => s.id === activeView);
  if (!sec) { main.appendChild(el('div', { class: 'empty' }, '섹션이 없어요.')); return; }
  main.appendChild(sectionTitle(sec.title));
  const channels = collectChannels(doc);
  const links = sectionLinks(sec, channels);
  if (links) main.appendChild(links);
  const grid = el('div', { class: 'ios-group' });
  if (!sec.items.length) grid.appendChild(el('div', { class: 'empty' }, '항목이 없어요.'));
  for (const it of sec.items) grid.appendChild(cardFor(it, sec.sourceId, channels));
  main.appendChild(grid);
}

function findAllocRows() {
  for (const s of (doc && Array.isArray(doc.sections) ? doc.sections : [])) {
    for (const x of (Array.isArray(s.items) ? s.items : [])) if (x && x.kind === 'alloc' && Array.isArray(x.rows)) return x.rows;
  }
  return [];
}
function cardFor(it0, secId, channels, secName) {
  const it = (it0 && it0.kind === 'stock') ? Object.assign({}, it0, { _alloc: findAllocRows() }) : it0; // 화면용 사본(저장 안 됨)
  const can = CAN_EDIT && it.id;
  return itemCard(it, copy,
    (can && it.kind !== 'stock' && it.kind !== 'calendar' && it.kind !== 'chars' && it.kind !== 'accounts' && it.kind !== 'targets') ? (btn) => openItemEditor(secId, it.id, btn) : null, channels, missingChannel,
    can ? (btn) => deleteItem(secId, it.id, btn) : null,
    can ? (btn) => openTagPicker(secId, it.id, btn) : null,
    secName || null,
    (can && it.kind === 'alloc') ? allocQtyHandler(secId, it.id)
      : (can && it.kind === 'stock') ? stockHandler(secId, it.id)
      : (can && it.kind === 'calendar') ? calHandler(secId, it.id)
      : (can && it.kind === 'chars') ? charsHandler(secId, it.id)
      : (can && it.kind === 'accounts') ? accountsHandler(secId, it.id)
      : (can && it.kind === 'targets') ? targetsHandler(secId, it.id) : null);
}

/* ---- 일정 달력: 목록 칸 수정·일정 추가·삭제 → 바로 저장 */
const CAL_KEY_KO = { d: '시작', end: '끝', cat: '분류', t: '내용' };
function calHandler(secId, itemId) {
  const loc = (d) => stockLocate(d, secId, itemId);
  const hist = (d, note) => { if (!Array.isArray(d.history)) d.history = []; d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note }); };
  return {
    focus() { allocFocus = true; if (!editing) editing = { type: 'alloc' }; },
    blur() { allocFocus = false; setTimeout(allocSettle, 0); },
    saveRow(id, key, ov, nv) {
      allocFocus = false;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const row = loc(d).rows.find((r) => r && r.id === id);
        if (!row || String(row[key] == null ? '' : row[key]).trim() !== ov) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
        if (nv === '' && key !== 'd' && key !== 't') delete row[key]; else row[key] = nv;
        hist(d, '일정 · ' + (row.t || '') + ' ' + (CAL_KEY_KO[key] || key));
        return d;
      };
      stockQueue(apply, `[직접 수정] 일정 · ${CAL_KEY_KO[key] || key} ${ov} → ${nv}`, '저장했어요');
    },
    addRow(btn) {
      if (btn) btn.disabled = true;
      const nid = 'cal' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        loc(d).rows.push({ id: nid, d: todayStr(), t: '새 일정', cat: '기타' });
        hist(d, '일정 · 추가');
        return d;
      };
      calFocusId = nid;
      stockQueue(apply, '[직접 수정] 일정 추가', '일정을 추가했어요 — 날짜와 내용을 고쳐 주세요');
    },
    delRow(id, row, btn) {
      const label = [row.d, row.t].filter(Boolean).join(' ');
      if (!confirm('이 일정을 삭제할까요?\n' + label)) return;
      if (btn) btn.disabled = true;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const it = loc(d);
        const i = it.rows.findIndex((r) => r && r.id === id);
        if (i === -1) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
        const [rm] = it.rows.splice(i, 1);
        pushTrash(d, { type: 'calRow', secId, itemId, index: i, item: rm });
        hist(d, '일정 · 삭제 ' + label);
        return d;
      };
      stockQueue(apply, `[직접 수정] 일정 삭제: ${label}`, '삭제했어요');
    },
  };
}
let calFocusId = null;
function focusNewCalRow() {
  if (!calFocusId) return;
  calFocusId = null;
  const ins = [...document.querySelectorAll('.cal .cal-t')].filter((x) => x.value === '새 일정');
  const last = ins[ins.length - 1];
  if (last) { last.focus(); last.select(); }
}

/* ---- 캐릭터 후보 보드: 후보 추가·수정·삭제(창에서) → 바로 저장 · 이미지는 작은 썸네일로 줄여 문서에 보관 */
const CHAR_STATUS_LIST = ['확정', '잠정 확정', '유력', '검토 중', '보류', '지난 후보'];
async function shrinkImage(file, max) {
  // Decode the selected bytes directly. Blob image URLs are not allowed by the wiki's CSP.
  let im;
  try { im = await createImageBitmap(file); }
  catch { throw new Error('이미지를 읽지 못했어요'); }
  try {
    const scale = Math.min(1, max / Math.max(im.width, im.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(im.width * scale));
    canvas.height = Math.max(1, Math.round(im.height * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(im, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL('image/webp', 0.72);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.75);
  } finally { im.close(); }
}
function charsHandler(secId, itemId) {
  const loc = (d) => stockLocate(d, secId, itemId);
  const hist = (d, note) => { if (!Array.isArray(d.history)) d.history = []; d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note }); };
  const commit = (apply, notif, okMsg) => {
    editPending = true;
    return commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif })
      .then(() => { editPending = false; closeModal(); toast(okMsg); loadData(false); })
      .catch((e) => { editPending = false; toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀌었어요. 새로고침 후 다시 해 주세요.' : ((e && e.message) || '저장하지 못했어요.')); throw e; });
  };
  function form(r) {
    if (editing && editing.type !== 'chars') return;
    const isNew = !r;
    r = r || { name: '', by: '', date: todayStr(), round: '', status: '검토 중', desc: '', link: '' };
    editing = { type: 'chars' };
    const rounds = [...new Set(((loc(JSON.parse(JSON.stringify(doc))).rows) || []).map((x) => x && x.round).filter(Boolean))];
    const dl = el('datalist', { id: 'ch-rounds' }, rounds.map((x) => el('option', { value: x })));
    const c = {
      name: einput(r.name, { placeholder: '캐릭터 이름(가칭 가능)' }),
      by: einput(r.by, { placeholder: '제안자 예: 아이카' }),
      date: einput(r.date, { type: 'date' }),
      round: einput(r.round, { placeholder: '묶음 예: 12/14 츄아 v2' }),
      status: el('select', { class: 'edit-select' }, CHAR_STATUS_LIST.map((s) => { const o = el('option', { value: s }, s); if ((r.status || '검토 중') === s) o.selected = true; return o; })),
      desc: etextarea(r.desc, '설정·특징·의견 (짧게)'),
      link: einput(r.link, { type: 'url', placeholder: '원본 주소(슬랙 등, 선택)' }),
    };
    c.round.setAttribute('list', 'ch-rounds');
    let img = r.img || '';
    const prev = el('div', { class: 'ch-edit-prev' });
    const drawPrev = () => { prev.textContent = ''; if (img) prev.appendChild(el('img', { src: img, alt: '미리보기' })); else prev.appendChild(el('span', {}, '이미지 없음 — 파일을 고르거나 여기에 붙여넣기(Ctrl+V)')); };
    drawPrev();
    const file = el('input', { type: 'file', accept: 'image/*', class: 'ch-file' });
    const takeFile = (f) => { if (!f || !/^image\//.test(f.type)) return; shrinkImage(f, 360).then((u) => { img = u; drawPrev(); }).catch((e) => toast(e.message)); };
    file.addEventListener('change', () => takeFile(file.files && file.files[0]));
    const rmImg = el('button', { class: 'btn btn-ghost', type: 'button' }, '이미지 빼기');
    rmImg.addEventListener('click', () => { img = ''; drawPrev(); });
    const paste = (e) => { const it = [...((e.clipboardData && e.clipboardData.items) || [])].find((x) => /^image\//.test(x.type)); if (it) { e.preventDefault(); takeFile(it.getAsFile()); } };
    const save = el('button', { class: 'btn btn-primary', type: 'button' }, isNew ? '추가' : '저장');
    const kids = [dl, efield('이미지', file), prev, el('div', { class: 'edit-actions' }, [rmImg]),
      efield('이름', c.name), efield('제안자', c.by), efield('제안일', c.date), efield('묶음(라운드)', c.round), efield('상태', c.status), efield('설명', c.desc), efield('원본 링크', c.link)];
    const acts = [save];
    if (!isNew) {
      const del = el('button', { class: 'btn btn-ghost ch-del', type: 'button' }, '삭제');
      del.addEventListener('click', () => {
        if (!confirm('이 후보를 삭제할까요?\n' + (r.name || ''))) return;
        del.disabled = true;
        commit((cur) => {
          const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
          const i = it.rows.findIndex((x) => x && x.id === r.id);
          if (i === -1) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
          const [rm] = it.rows.splice(i, 1);
          pushTrash(d, { type: 'charRow', secId, itemId, index: i, item: rm });
          hist(d, '캐릭터 후보 · 삭제 ' + (r.name || ''));
          return d;
        }, '[직접 수정] 캐릭터 후보 삭제: ' + (r.name || ''), '삭제했어요').catch(() => { del.disabled = false; });
      });
      acts.push(del);
    }
    kids.push(el('div', { class: 'edit-actions' }, acts));
    openModal(isNew ? '캐릭터 후보 추가' : '캐릭터 후보 수정', kids);
    const panel = document.querySelector('#modal-root .modal-panel');
    if (panel) panel.addEventListener('paste', paste);
    save.addEventListener('click', () => {
      const nv = { name: c.name.value.trim(), by: c.by.value.trim(), date: c.date.value.trim(), round: c.round.value.trim(), status: c.status.value, desc: c.desc.value.trim(), link: c.link.value.trim() };
      if (!nv.name) { toast('이름을 적어 주세요'); c.name.focus(); return; }
      save.disabled = true;
      const id = r.id || ('ch' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      commit((cur) => {
        const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
        let row = it.rows.find((x) => x && x.id === id);
        if (!row) { if (!isNew) { const e = new Error('conflict'); e.code = 'conflict'; throw e; } row = { id }; it.rows.push(row); }
        for (const [k, v] of Object.entries(nv)) { if (v) row[k] = v; else delete row[k]; }
        if (img) row.img = img; else delete row.img;
        hist(d, '캐릭터 후보 · ' + (isNew ? '추가 ' : '수정 ') + nv.name);
        return d;
      }, '[직접 수정] 캐릭터 후보 ' + (isNew ? '추가: ' : '수정: ') + nv.name, isNew ? '후보를 추가했어요' : '저장했어요').catch(() => { save.disabled = false; });
    });
    setTimeout(() => (isNew ? c.name : c.desc).focus(), 30);
  }
  return { edit: (r) => form(r), add: () => form(null) };
}
/* ---- 계정 목록(kind: 'accounts'): 계정 추가·수정·삭제(창에서) → 바로 저장 ----
   · 비밀번호·인증번호 등 보안 정보는 넣지 않는다(아이디·URL·상태만) */
function accountRowHandler(secId, itemId) {
  const loc = (d) => {
    const s = (d.sections || []).find((x) => x.id === secId);
    const it = s && (s.items || []).find((x) => x.id === itemId);
    if (!it) { const e = new Error('목록을 찾지 못했어요.'); e.code = 'conflict'; throw e; }
    if (!Array.isArray(it.rows)) it.rows = [];
    return it;
  };
  const hist = (d, note) => { if (!Array.isArray(d.history)) d.history = []; d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note }); };
  const commit = (apply, notif, okMsg) => {
    editPending = true;
    return commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif })
      .then(() => { editPending = false; closeModal(); toast(okMsg); loadData(false); })
      .catch((e) => { editPending = false; toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀌었어요. 새로고침 후 다시 해 주세요.' : ((e && e.message) || '저장하지 못했어요.')); throw e; });
  };
  const normUrl = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    return safeUrl(/^[a-z]+:\/\//i.test(s) ? s : ('https://' + s));
  };
  function form(r) {
    if (editing && editing.type !== 'accounts') return;
    const isNew = !r;
    r = r || { name: '', handle: '', email: '', status: '', url: '', url2: '', url2Label: '', note: '' };
    editing = { type: 'accounts' };
    const c = {
      name: einput(r.name, { placeholder: '서비스 이름 예: Instagram' }),
      handle: einput(r.handle, { placeholder: '아이디·핸들 예: @pochua_official' }),
      email: einput(r.email, { placeholder: '가입·관리 이메일' }),
      status: einput(r.status, { placeholder: '상태 예: 운영 중 / 심사 대기' }),
      url: einput(r.url, { type: 'url', placeholder: 'https://' }),
      url2: einput(r.url2, { type: 'url', placeholder: '관리자센터 등 보조 주소 (선택)' }),
      url2Label: einput(r.url2Label, { placeholder: '보조 주소 버튼 이름 (기본: 관리자센터)' }),
      note: etextarea(r.note, '비고 (스페이스 번호 등 — 비밀번호·인증번호는 적지 마세요)'),
    };
    const save = el('button', { class: 'btn btn-primary', type: 'button' }, isNew ? '추가' : '저장');
    const kids = [
      efield('서비스·계정 이름', c.name), efield('아이디·핸들', c.handle), efield('이메일', c.email),
      efield('상태', c.status), efield('대표 주소 (URL)', c.url), efield('보조 주소 (URL)', c.url2),
      efield('보조 주소 이름', c.url2Label), efield('비고', c.note),
    ];
    const acts = [save];
    if (!isNew) {
      const del = el('button', { class: 'btn btn-ghost ch-del', type: 'button' }, '삭제');
      del.addEventListener('click', () => {
        if (!confirm('이 계정을 삭제할까요?\n' + (r.name || ''))) return;
        del.disabled = true;
        commit((cur) => {
          const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
          const i = it.rows.findIndex((x) => x && x.id === r.id);
          if (i === -1) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
          const [rm] = it.rows.splice(i, 1);
          pushTrash(d, { type: 'acctRow', secId, itemId, index: i, item: rm });
          hist(d, '계정 · 삭제 ' + (r.name || ''));
          return d;
        }, '[직접 수정] 계정 삭제: ' + (r.name || ''), '삭제했어요').catch(() => { del.disabled = false; });
      });
      acts.push(del);
    }
    kids.push(el('div', { class: 'edit-actions' }, acts));
    openModal(isNew ? '계정 추가' : '계정 수정', kids);
    save.addEventListener('click', () => {
      const su = normUrl(c.url.value);
      if (su === null) { toast('대표 주소가 올바르지 않아요 (http/https)'); c.url.focus(); return; }
      const su2 = normUrl(c.url2.value);
      if (su2 === null) { toast('보조 주소가 올바르지 않아요 (http/https)'); c.url2.focus(); return; }
      const nv = {
        name: c.name.value.trim(), handle: c.handle.value.trim(), email: c.email.value.trim(), status: c.status.value.trim(),
        url: su, url2: su2, url2Label: c.url2Label.value.trim(), note: c.note.value.trim(),
      };
      if (!nv.name) { toast('이름을 적어 주세요'); c.name.focus(); return; }
      save.disabled = true;
      const id = r.id || ('acc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      commit((cur) => {
        const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
        let row = it.rows.find((x) => x && x.id === id);
        if (!row) { if (!isNew) { const e = new Error('conflict'); e.code = 'conflict'; throw e; } row = { id }; it.rows.push(row); }
        for (const [k, v] of Object.entries(nv)) { if (v) row[k] = v; else delete row[k]; }
        hist(d, '계정 · ' + (isNew ? '추가 ' : '수정 ') + nv.name);
        return d;
      }, '[직접 수정] 계정 ' + (isNew ? '추가: ' : '수정: ') + nv.name, isNew ? '계정을 추가했어요' : '저장했어요').catch(() => { save.disabled = false; });
    });
    setTimeout(() => (isNew ? c.name : c.handle || c.name).focus(), 30);
  }
  return { edit: (r) => form(r), add: () => form(null) };
}
function accountsHandler(secId, itemId) { return accountRowHandler(secId, itemId); }

/* ---- 입점 목표 채널 보드(kind: 'targets'): 채널 추가·수정·삭제(창에서) → 바로 저장 ---- */
const TARGET_STATUS_LIST = ['준비중', '심사중', '입점완료', '보류'];
function targetRowHandler(secId, itemId) {
  const loc = (d) => {
    const s = (d.sections || []).find((x) => x.id === secId);
    const it = s && (s.items || []).find((x) => x.id === itemId);
    if (!it) { const e = new Error('목록을 찾지 못했어요.'); e.code = 'conflict'; throw e; }
    if (!Array.isArray(it.rows)) it.rows = [];
    return it;
  };
  const hist = (d, note) => { if (!Array.isArray(d.history)) d.history = []; d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note }); };
  const commit = (apply, notif, okMsg) => {
    editPending = true;
    return commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif })
      .then(() => { editPending = false; closeModal(); toast(okMsg); loadData(false); })
      .catch((e) => { editPending = false; toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀌었어요. 새로고침 후 다시 해 주세요.' : ((e && e.message) || '저장하지 못했어요.')); throw e; });
  };
  function form(r) {
    if (editing && editing.type !== 'targets') return;
    const isNew = !r;
    r = r || { name: '', status: '준비중', need: '', when: '', link: '' };
    editing = { type: 'targets' };
    const statusOpts = TARGET_STATUS_LIST.slice();
    if (r.status && !statusOpts.includes(r.status)) statusOpts.push(r.status);
    const c = {
      name: einput(r.name, { placeholder: '예: 카카오톡 스토어' }),
      status: el('select', { class: 'edit-select' }, statusOpts.map((s) => { const o = el('option', { value: s }, s); if ((r.status || '준비중') === s) o.selected = true; return o; })),
      need: etextarea(r.need, '필요 조건·비고'),
      when: einput(r.when, { placeholder: '예정 시점 예: 2026-01 / 미정' }),
      link: einput(r.link, { type: 'url', placeholder: '관련 링크 주소(선택)' }),
    };
    const save = el('button', { class: 'btn btn-primary', type: 'button' }, isNew ? '추가' : '저장');
    const kids = [
      efield('채널 이름', c.name), efield('상태', c.status), efield('필요 조건·비고', c.need),
      efield('예정 시점', c.when), efield('관련 링크 (URL)', c.link),
    ];
    const acts = [save];
    if (!isNew) {
      const del = el('button', { class: 'btn btn-ghost ch-del', type: 'button' }, '삭제');
      del.addEventListener('click', () => {
        if (!confirm('이 목표 채널을 삭제할까요?\n' + (r.name || ''))) return;
        del.disabled = true;
        commit((cur) => {
          const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
          const i = it.rows.findIndex((x) => x && x.id === r.id);
          if (i === -1) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
          const [rm] = it.rows.splice(i, 1);
          pushTrash(d, { type: 'targetRow', secId, itemId, index: i, item: rm });
          hist(d, '입점 목표 채널 · 삭제 ' + (r.name || ''));
          return d;
        }, '[직접 수정] 입점 목표 채널 삭제: ' + (r.name || ''), '삭제했어요').catch(() => { del.disabled = false; });
      });
      acts.push(del);
    }
    kids.push(el('div', { class: 'edit-actions' }, acts));
    openModal(isNew ? '입점 목표 채널 추가' : '입점 목표 채널 수정', kids);
    save.addEventListener('click', () => {
      let u = c.link.value.trim();
      if (u) { const su = safeUrl(/^[a-z]+:\/\//i.test(u) ? u : ('https://' + u)); if (!su) { toast('링크 주소가 올바르지 않아요 (http/https)'); c.link.focus(); return; } u = su; }
      const nv = { name: c.name.value.trim(), status: c.status.value, need: c.need.value.trim(), when: c.when.value.trim(), link: u };
      if (!nv.name) { toast('채널 이름을 적어 주세요'); c.name.focus(); return; }
      save.disabled = true;
      const id = r.id || ('tg' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6));
      commit((cur) => {
        const d = JSON.parse(JSON.stringify(cur)); const it = loc(d);
        let row = it.rows.find((x) => x && x.id === id);
        if (!row) { if (!isNew) { const e = new Error('conflict'); e.code = 'conflict'; throw e; } row = { id }; it.rows.push(row); }
        for (const [k, v] of Object.entries(nv)) { if (v) row[k] = v; else delete row[k]; }
        hist(d, '입점 목표 채널 · ' + (isNew ? '추가 ' : '수정 ') + nv.name);
        return d;
      }, '[직접 수정] 입점 목표 채널 ' + (isNew ? '추가: ' : '수정: ') + nv.name, isNew ? '목표 채널을 추가했어요' : '저장했어요').catch(() => { save.disabled = false; });
    });
    setTimeout(() => (isNew ? c.name : c.need).focus(), 30);
  }
  return { edit: (r) => form(r), add: () => form(null) };
}
function targetsHandler(secId, itemId) { return targetRowHandler(secId, itemId); }
/* ---- 재고 관리: 칸 수정·줄 추가·줄 삭제 → 바로 저장 (배분표와 같은 큐 사용) */
function stockQueue(apply, notif, okMsg) {
  allocPendingN++;
  if (!editing) editing = { type: 'alloc' };
  allocQueue = allocQueue.then(() => commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif })
    .then(() => { if (okMsg) toast(okMsg); })
    .catch((e) => toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀐어요. 새로고침 후 다시 해 주세요.' : ((e && e.message) || '저장하지 못했어요.')))
    .finally(() => { allocPendingN--; allocSettle(); }));
}
function stockLocate(d, secId, itemId) {
  const s = (d.sections || []).find((x) => x.id === secId);
  const it = s && (s.items || []).find((x) => x.id === itemId);
  if (!it) { const e = new Error('재고 표를 찾지 못했어요.'); e.code = 'conflict'; throw e; }
  if (!Array.isArray(it.rows)) it.rows = [];
  return it;
}
const STOCK_KEY_KO = { d: '날짜', type: '구분', name: '품목', qty: '수량', who: '거래처', memo: '메모' };
function findAllocRef(d) {
  for (const s of (d && Array.isArray(d.sections) ? d.sections : [])) {
    for (const x of (Array.isArray(s.items) ? s.items : [])) if (x && x.kind === 'alloc' && Array.isArray(x.rows)) return { s, it: x };
  }
  return null;
}
// 배분 항목 편집(재고 탭에서): 물량 배분 표의 rows 를 직접 고친다
function allocEditor(stockSecId, stockItemId) {
  const num = (v) => Number(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')) || 0;
  const getRow = (d, i, name) => {
    const ref = findAllocRef(d);
    const row = ref && ref.it.rows[i];
    if (!row || String(row[1] || '').trim() !== name) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
    return { ref, row };
  };
  const hist = (d, note) => { if (!Array.isArray(d.history)) d.history = []; d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note }); };
  return {
    setQty(i, name, ov, nv) {
      allocFocus = false;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const { row } = getRow(d, i, name);
        if (num(row[2]) !== ov) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
        row[2] = String(nv);
        hist(d, '물량 배분 · ' + name + ' 배정 수량');
        return d;
      };
      stockQueue(apply, `[직접 수정] 물량 배분 · ${name}: 배정 ${ov} → ${nv}`, name + ' 배정 ' + nv.toLocaleString('ko-KR') + '개로 저장했어요');
    },
    rename(i, name, nv) {
      allocFocus = false;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const { ref, row } = getRow(d, i, name);
        if (ref.it.rows.some((r, j) => j !== i && String(r[1] || '').trim() === nv)) { const e = new Error('같은 이름의 배분 항목이 이미 있어요.'); throw e; }
        row[1] = nv;
        // 재고 출고 내역의 거래처·채널도 같이 바꿔 연결 유지
        const ss = (d.sections || []).find((x) => x.id === stockSecId);
        const st = ss && (ss.items || []).find((x) => x.id === stockItemId);
        for (const r of (st && Array.isArray(st.rows) ? st.rows : [])) if (r && String(r.who || '').trim() === name) r.who = nv;
        hist(d, '물량 배분 · ' + name + ' → ' + nv + ' (이름 변경)');
        return d;
      };
      stockQueue(apply, `[직접 수정] 물량 배분 항목 이름: ${name} → ${nv}`, '항목 이름을 바꿨어요');
    },
    add(group, btn) {
      if (btn) btn.disabled = true;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const ref = findAllocRef(d);
        if (!ref) throw new Error('물량 배분 표를 찾지 못했어요.');
        const rows = ref.it.rows;
        let name = '새 항목'; let k = 2;
        while (rows.some((r) => String(r[1] || '').trim() === name)) name = '새 항목 ' + (k++);
        let at = -1; rows.forEach((r, j) => { if (String(r[0] || '') === group) at = j; });
        rows.splice(at === -1 ? rows.length : at + 1, 0, [group, name, '0', '', '']);
        hist(d, '물량 배분 · ' + group + ' 항목 추가');
        return d;
      };
      stockQueue(apply, `[직접 수정] 물량 배분 · ${group} 항목 추가`, group + ' 항목을 추가했어요 — 이름과 수량을 고쳐 주세요');
    },
    del(i, name, outQty, btn) {
      if (!confirm('배분 항목 "' + name + '"을(를) 삭제할까요?' + (outQty ? '\n이 항목으로 나간 출고 ' + outQty + '개는 ‘배분 항목 없는 출고’로 옮겨져요.' : ''))) return;
      if (btn) btn.disabled = true;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const { ref } = getRow(d, i, name);
        const [rm] = ref.it.rows.splice(i, 1);
        pushTrash(d, { type: 'allocRow', secId: ref.s.id, itemId: ref.it.id, index: i, item: rm });
        hist(d, '물량 배분 · ' + name + ' 삭제');
        return d;
      };
      stockQueue(apply, `[직접 수정] 물량 배분 항목 삭제: ${name}`, '삭제했어요');
    },
  };
}
function stockHandler(secId, itemId) {
  const norm = (k, v) => k === 'qty' ? String(Number(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')) || 0) : String(v == null ? '' : v).trim();
  return {
    alloc: allocEditor(secId, itemId),
    focus() { allocFocus = true; if (!editing) editing = { type: 'alloc' }; },
    blur() { allocFocus = false; setTimeout(allocSettle, 0); },
    saveRow(id, key, ov, nv) {
      allocFocus = false;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const it = stockLocate(d, secId, itemId);
        const row = it.rows.find((r) => r && r.id === id);
        if (!row || norm(key, row[key]) !== norm(key, ov)) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
        if (nv === '' && key !== 'qty') delete row[key]; else row[key] = nv;
        if (!Array.isArray(d.history)) d.history = [];
        d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note: '재고 관리 · ' + (row.name || '') + ' ' + (STOCK_KEY_KO[key] || key) });
        return d;
      };
      stockQueue(apply, `[직접 수정] 재고 관리 · ${STOCK_KEY_KO[key] || key} ${ov} → ${nv}`, '저장했어요');
    },
    addRow(btn) {
      if (btn) btn.disabled = true;
      const nid = 'st' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const it = stockLocate(d, secId, itemId);
        const last = it.rows[it.rows.length - 1];
        it.rows.push({ id: nid, d: todayStr(), type: '입고', name: (last && last.name) || '포츄아 러브 츄 립에센스', qty: '0' });
        if (!Array.isArray(d.history)) d.history = [];
        d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note: '재고 관리 · 줄 추가' });
        return d;
      };
      stockFocusId = nid;
      stockQueue(apply, '[직접 수정] 재고 관리 · 줄 추가', '줄을 추가했어요 — 수량을 입력하세요');
    },
    delRow(id, row, btn) {
      const label = [row.d, row.type, row.name, row.qty].filter(Boolean).join(' ');
      if (!confirm('이 줄을 삭제할까요?\n' + label)) return;
      if (btn) btn.disabled = true;
      const apply = (cur) => {
        const d = JSON.parse(JSON.stringify(cur));
        const it = stockLocate(d, secId, itemId);
        const i = it.rows.findIndex((r) => r && r.id === id);
        if (i === -1) { const e = new Error('conflict'); e.code = 'conflict'; throw e; }
        const [rm] = it.rows.splice(i, 1);
        pushTrash(d, { type: 'stockRow', secId, itemId, index: i, item: rm });
        if (!Array.isArray(d.history)) d.history = [];
        d.history.push({ d: todayStr(), t: '삭제', by: '직접 수정', note: '재고 관리 · ' + label });
        return d;
      };
      stockQueue(apply, `[직접 수정] 재고 관리 · 줄 삭제: ${label}`, '삭제했어요');
    },
  };
}
let stockFocusId = null;
function focusNewStockRow() {
  if (!stockFocusId) return;
  const ins = document.querySelectorAll('.stock .st-qty');
  const last = ins[ins.length - 1];
  stockFocusId = null;
  if (last) { last.focus(); }
}

/* ---- 물량 배분표: 수량 칸 바로 수정 → 자동 저장 ----------------
   · 입력 중에는 폴링 재그리기를 막고(editing), 칸을 떠나면 그 한 줄만 저장
   · 저장은 순서대로(큐) — 다른 곳에서 먼저 바뀐 수량이면 덮어쓰지 않음 */
let allocFocus = false;
let allocQueue = Promise.resolve();
let allocPendingN = 0;
function allocSettle() {
  if (!allocFocus && allocPendingN === 0 && editing && editing.type === 'alloc') {
    editing = null;
    loadData(false).then(() => { focusNewStockRow(); focusNewCalRow(); });
  }
}
function allocQtyHandler(secId, itemId) {
  return {
    focus() { allocFocus = true; if (!editing) editing = { type: 'alloc' }; },
    blur() { allocFocus = false; setTimeout(allocSettle, 0); },
    commit(i, ov, nv, name) {
      allocFocus = false;
      allocPendingN++;
      const sec = (doc.sections || []).find((s) => s.id === secId);
      const histNote = (sec ? (sec.title || secId) : secId) + ' · 물량 배분 · ' + name;
      const apply = (curDoc) => {
        const d = JSON.parse(JSON.stringify(curDoc));
        const s = (d.sections || []).find((x) => x.id === secId);
        const it = s && (s.items || []).find((x) => x.id === itemId);
        const row = it && Array.isArray(it.rows) ? it.rows[i] : null;
        if (!row || String(row[1]) !== name || Number(String(row[2]).replace(/[^0-9.-]/g, '')) !== ov) {
          const e = new Error('다른 곳에서 먼저 바뀐 수량이에요. 새로고침 후 다시 입력해 주세요.'); e.code = 'conflict'; throw e;
        }
        row[2] = String(nv);
        if (!Array.isArray(d.history)) d.history = [];
        d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note: histNote });
        return d;
      };
      allocQueue = allocQueue.then(() => commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif: `[직접 수정] ${histNote}: 수량 ${ov} → ${nv}` })
        .then(() => toast(name + ' ' + nv.toLocaleString('ko-KR') + '개로 저장했어요'))
        .catch((e) => toast((e && e.message) || '저장하지 못했어요.'))
        .finally(() => { allocPendingN--; allocSettle(); }));
    },
  };
}
function flaggedItems() {
  const out = [];
  for (const sec of sectionViews) {
    for (const it of sec.items) {
      if (it && it.tag === '확인필요') out.push({ it, secId: sec.sourceId, secName: sec.title });
    }
  }
  return out;
}

/* ---- 배지 빠른 선택 (확정 / 확인필요 / 미정 / 없음) ---------- */
let tagMenu = null;
function closeTagMenu() {
  if (tagMenu && tagMenu.parentNode) tagMenu.parentNode.removeChild(tagMenu);
  tagMenu = null;
  document.removeEventListener('click', onDocClickTag, true);
}
function onDocClickTag(e) { if (tagMenu && !tagMenu.contains(e.target)) closeTagMenu(); }
function openTagPicker(secId, itemId, btn) {
  if (!CAN_EDIT || !doc || editing) return;
  if (tagMenu) { closeTagMenu(); return; }
  const sec = (doc.sections || []).find((s) => s.id === secId);
  const item = sec && (sec.items || []).find((it) => it.id === itemId);
  if (!item) { toast('항목을 찾지 못했어요'); return; }
  const cur = item.tag || '';
  const menu = el('div', { class: 'tag-menu', role: 'menu' });
  for (const o of TAG_OPTS) {
    const b = el('button', { class: 'tag-opt' + (o.v === cur ? ' on' : ''), type: 'button', role: 'menuitemradio', 'aria-checked': o.v === cur ? 'true' : 'false' }, o.v ? o.t : '배지 없음');
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      closeTagMenu();
      if (o.v === cur) return;
      setItemTag(secId, itemId, item.label || itemId, sec.title || secId, cur, o.v, btn);
    });
    menu.appendChild(b);
  }
  menu.addEventListener('click', (e) => e.stopPropagation());
  menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeTagMenu(); btn.focus(); } });
  btn.parentNode.insertBefore(menu, btn.nextSibling);
  tagMenu = menu;
  setTimeout(() => document.addEventListener('click', onDocClickTag, true), 0);
  const first = menu.querySelector('.tag-opt'); if (first) first.focus();
}
function setItemTag(secId, itemId, name, secName, oldTag, newTag, btn) {
  const histNote = secName + ' · ' + name;
  const apply = (curDoc) => {
    const d = JSON.parse(JSON.stringify(curDoc));
    const s = (d.sections || []).find((x) => x.id === secId);
    const it = s && (s.items || []).find((x) => x.id === itemId);
    if (!it || (it.tag || '') !== oldTag) { const e = new Error('다른 곳에서 먼저 바뀐어요.'); e.code = 'conflict'; throw e; }
    if (newTag) it.tag = newTag; else delete it.tag;
    if (!Array.isArray(d.history)) d.history = [];
    d.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note: histNote });
    return d;
  };
  runSimpleCommit(btn, apply, `[직접 수정] ${histNote}: 배지 ${newTag || '없음'}`, '배지를 ‘' + (newTag || '없음') + '’(으)로 바꿨어요', itemId);
}

function sectionTitle(text) {
  return el('h2', { class: 'sec-title' }, text);
}

function searchResults(q) {
  const needle = q.toLowerCase();
  const hits = [];
  for (const sec of sectionViews) {
    for (const it of sec.items) {
      const hay = [it.label, it.value, it.note,
        it.kind === 'vendors' ? vendorsToText(it.rows) : '',
        it.kind === 'accounts' ? accountsToText(it.rows) : '',
        it.kind === 'targets' ? targetsToText(it.rows) : '',
      ].filter(Boolean).join(' ').toLowerCase();
      if (hay.indexOf(needle) !== -1) hits.push({ it, secId: sec.sourceId, secName: sec.title });
    }
  }
  const wrap = el('div', {});
  wrap.appendChild(sectionTitle('검색 결과 ' + hits.length + '건'));
  const grid = el('div', { class: 'ios-group' });
  const channels = collectChannels(doc);
  if (!hits.length) grid.appendChild(el('div', { class: 'empty' }, '찾는 내용이 없어요.'));
  for (const h of hits) grid.appendChild(cardFor(h.it, h.secId, channels, h.secName));
  wrap.appendChild(grid);
  return wrap;
}

/** 채널 주소가 아직 없을 때 카드에서 누르면 안내만 (링크 이동 없음) */
function missingChannel(msg) {
  toast(msg || '주소가 아직 등록되지 않았어요');
}

/* ---- 검색 입력 ------------------------------------------- */
function bindSearch() {
  const input = $('search');
  input.addEventListener('input', () => {
    if (editing) { if (editPending) return; closeInlineEdit(false); }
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
      status.textContent = isAuthError(e) ? e.message : '전송 실패 — 잠시 후 다시 시도해 주세요.';
    }
  });
}

function pollResult(pushId) {
  const DELAYS = [4000, 6000, 9000, 14000, 20000, 30000]; // 점점 느리게, 최대 30초
  const LIMIT = 180000; // 3분
  const status = $('inbox-status');
  const started = Date.now();
  let step = 0;
  const finish = (message) => {
    submitting = false;
    $('inbox-send').disabled = !navigator.onLine;
    status.textContent = message;
  };
  const schedule = () => {
    resultTimer = setTimeout(tick, DELAYS[Math.min(step, DELAYS.length - 1)]);
  };
  const tick = async () => {
    if (Date.now() - started >= LIMIT) { finish('분류 대기 중이에요 · 결과는 자동으로 반영됩니다.'); return; }
    if (document.visibilityState === 'hidden') { schedule(); return; } // 숨김 탭에서는 호출 안 함
    step += 1;
    try {
      const r = await getResult(WIKI_ID, KEY, pushId); // 이 한 건의 result 만 조회
      if (r) {
        const sum = r.summary ? String(r.summary) : '반영되었어요.';
        finish(sum);  // 상태에도 보존
        toast(sum);   // 스펙대로 summary 토스트
        await loadData(false);
        return;
      }
    } catch (e) {
      if (isAuthError(e)) { finish(e.message); return; }
      /* 그 밖의 오류는 다음 주기에 재시도 */
    }
    schedule();
  };
  clearTimeout(resultTimer);
  schedule();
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
      result.textContent = isAuthError(e) ? e.message : '공유 사본을 만들지 못했어요. 잠시 후 다시 시도해 주세요.';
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
  editing = null; // 수정 창 닫힘(취소/Esc/오버레이) → 폴링 재개 허용 (취소엔 쓰기 없음)
}

/* ===== 인라인 수정 (private 전용) ========================
   · 연필 → 폼(모달) → 저장/취소 · 구조화 타입 보존 · 안전 링크
   · 필드 단위 낙관적 동시성: 바꿈 필드만 검사·적용(다른 필드는 서버값 보존)
   · 무변경/취소/오류엔 커밋 안 함 → history/inbox 없음
   =================================================================== */
function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function sameVal(a, b) { return JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b); }
function truncate(s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
const ARR_KEYS = new Set(['rows', 'columns']);
const OPTIONAL_STR = new Set(['tag', 'note', 'url', 'who', 'sub', 'due']);
function normField(k, v) {
  if (ARR_KEYS.has(k)) return Array.isArray(v) ? v : [];
  return v == null ? '' : String(v);
}
function setField(target, k, v) {
  if (ARR_KEYS.has(k)) { target[k] = Array.isArray(v) ? v : []; return; }
  if (OPTIONAL_STR.has(k)) { if (v) target[k] = String(v); else delete target[k]; return; }
  target[k] = String(v == null ? '' : v);
}

let efSeq = 0;
function efield(labelText, control) {
  const id = 'ef' + (++efSeq);
  control.id = id;
  return el('div', { class: 'edit-field' }, [el('label', { class: 'edit-label', for: id }, labelText), control]);
}
function einput(value, opts) {
  opts = opts || {};
  return el('input', { class: 'edit-input', type: opts.type || 'text', value: value == null ? '' : String(value), inputmode: opts.inputmode || null, placeholder: opts.placeholder || null, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
}
function etextarea(value, placeholder) {
  const ta = el('textarea', { class: 'edit-textarea', placeholder: placeholder || '', autocapitalize: 'off', spellcheck: 'false' });
  ta.value = value == null ? '' : String(value);
  return ta;
}
function eselect(value, options) {
  const sel = el('select', { class: 'edit-select' });
  for (const o of options) { const op = el('option', { value: o.v }, o.t); if (o.v === value) op.selected = true; sel.appendChild(op); }
  return sel;
}
const TAG_OPTS = [{ v: '', t: '(없음)' }, { v: '확정', t: '확정' }, { v: '확인필요', t: '확인필요' }, { v: '미정', t: '미정' }];

function listFmt(rows) { return (Array.isArray(rows) ? rows : []).join('\n'); }
function listParse(t) { return String(t || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== ''); }
function tlFmt(rows) { return (Array.isArray(rows) ? rows : []).map((r) => Array.isArray(r) ? r.join(' | ') : String(r)).join('\n'); }
function tlParse(t) {
  return String(t || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s !== '').map((line) => {
    const i = line.indexOf('|');
    return i === -1 ? [line.trim(), ''] : [line.slice(0, i).trim(), line.slice(i + 1).trim()];
  });
}
function tableFmt(cols, rows) {
  const lines = [(Array.isArray(cols) ? cols : []).join(' | ')];
  for (const r of (Array.isArray(rows) ? rows : [])) lines.push((Array.isArray(r) ? r : [r]).join(' | '));
  return lines.join('\n');
}
function tableParse(t) {
  const lines = String(t || '').split(/\r?\n/).map((s) => s.trim());
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  const columns = lines.length ? lines[0].split('|').map((s) => s.trim()).filter((c) => c !== '') : [];
  const rows = lines.slice(1).filter((l) => l !== '').map((l) => l.split('|').map((s) => s.trim()));
  return { columns, rows };
}

function closeInlineEdit(restoreFocus) {
  if (editPending) return; // 저장 진행 중엔 닫지 않음
  if (editEl && editEl.parentNode) editEl.parentNode.removeChild(editEl);
  editEl = null;
  for (const n of editHidden) { if (n) n.hidden = false; }
  editHidden = [];
  editing = null;
  const rf = editReturnFocus; editReturnFocus = null;
  if (restoreFocus && rf && document.contains(rf)) { try { rf.focus(); } catch (e) { /* ignore */ } }
}

// 그 자리 인라인 폼 장착: item/ask 는 행을 숨기고 바로 뒤에, kpi 는 타일 그리드 아래 full-width
function mountInlineForm(mode, anchorRow, pencilBtn, title, fields, onSave) {
  const errBox = el('div', { class: 'edit-err', role: 'alert', 'aria-live': 'assertive' });
  const save = el('button', { class: 'btn btn-primary', type: 'button' }, '저장');
  const cancel = el('button', { class: 'btn btn-ghost', type: 'button' }, '취소');
  cancel.addEventListener('click', () => closeInlineEdit(true));
  save.addEventListener('click', () => onSave(save, cancel, errBox));
  const form = el('div', { class: 'edit-inline', role: 'group', 'aria-label': title }, [
    el('div', { class: 'edit-inline-title' }, title),
    el('div', { class: 'edit-form' }, fields),
    errBox,
    el('div', { class: 'edit-actions' }, [cancel, save]),
  ]);
  form.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeInlineEdit(true); } });
  if (mode === 'kpi') {
    $('kpi').appendChild(form);
  } else if (anchorRow && anchorRow.parentNode) {
    anchorRow.hidden = true; editHidden.push(anchorRow);
    anchorRow.parentNode.insertBefore(form, anchorRow.nextSibling);
  } else {
    $('main').insertBefore(form, $('main').firstChild); // 폴백
  }
  editEl = form; editReturnFocus = pencilBtn || null;
  const first = form.querySelector('.edit-input, .edit-select, .edit-textarea');
  if (first) first.focus();
}

function runInlineCommit({ locate, oldParsed, nv, changed, sectionName, itemName, notifSummary, save, cancel, errBox, post, histT, okMsg }) {
  const by = '직접 수정';
  const notif = `[직접 수정] ${sectionName} · ${itemName}: ${notifSummary}`; // 봉투 안에 실제 값 전체
  const histNote = `${sectionName} · ${itemName}`; // 값 없음 — 공유 스냅샷 누출 방지(history 는 stripSensitive 대상 아님)
  const apply = (curDoc) => {
    const d = JSON.parse(JSON.stringify(curDoc)); // unknown 필드·스키마 보존
    const target = locate(d);
    if (!target || typeof target !== 'object') { const e = new Error('대상이 바뀜어요.'); e.code = 'conflict'; throw e; }
    for (const k of changed) {
      if (!sameVal(normField(k, target[k]), oldParsed[k])) { const e = new Error('다른 곳에서 먼저 바뀐 필드'); e.code = 'conflict'; throw e; }
      setField(target, k, nv[k]);
    }
    if (post) post(d, target);
    if (!Array.isArray(d.history)) d.history = [];
    d.history.push({ d: todayStr(), t: histT || '직접 수정', by, note: histNote });
    return d;
  };
  editPending = true;
  save.disabled = true; cancel.disabled = true; const prev = save.textContent; save.textContent = '저장 중…';
  commitEdit(WIKI_ID, KEY, { apply, by, notif }).then((r) => {
    editPending = false;
    if (editEl && editEl.parentNode) editEl.parentNode.removeChild(editEl);
    editEl = null; for (const n of editHidden) { if (n) n.hidden = false; } editHidden = []; editing = null; editReturnFocus = null;
    toast(r && r.idempotent ? '이미 반영돼 있어요' : (okMsg || '저장했어요'));
    loadData(false);
  }).catch((e) => {
    editPending = false;
    save.disabled = false; cancel.disabled = false; save.textContent = prev;
    errBox.textContent = (e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀐어요. 취소 후 새로고침해 주세요.'
      : (e && e.code === 'no_etag') ? '안전하게 저장할 수 없어요(조건부 저장 미지원).'
      : (e && e.message) || '저장하지 못했어요.';
  });
}

function openItemEditor(secId, itemId, pencilBtn) {
  if (!CAN_EDIT || !doc || editing) return;
  const sec = (doc.sections || []).find((s) => s.id === secId);
  const item = sec && (sec.items || []).find((it) => it.id === itemId);
  if (!item) { toast('항목을 찾지 못했어요'); return; }
  editing = { type: 'item', secId, itemId };
  const kind = item.kind || 'text';
  const fields = [];
  const ctl = {};        // key -> control
  const parseOf = {};    // key -> (rawStr) => value
  const oldParsed = {};  // key -> 원본 구조값(충돌 기준)
  function add(key, control, label, parse) { ctl[key] = control; parseOf[key] = parse; oldParsed[key] = normField(key, item[key]); fields.push(efield(label, control)); }
  if (kind === 'link') {
    add('value', einput(item.value, { placeholder: '표시 값' }), '값', (s) => s.trim());
    add('url', einput(item.url, { type: 'url', placeholder: 'https://' }), '링크 주소 (https://)', (s) => s.trim());
  } else if (kind === 'long') {
    add('value', etextarea(item.value, '여러 줄 내용'), '내용', (s) => s);
  } else if (kind === 'list') {
    add('rows', etextarea(listFmt(item.rows), '한 줄에 하나씩'), '목록 (한 줄에 하나)', (s) => listParse(s));
  } else if (kind === 'timeline') {
    add('rows', etextarea(tlFmt(item.rows), '날짜 | 내용'), '일정 (날짜 | 내용, 한 줄에 하나)', (s) => tlParse(s));
  } else if (kind === 'alloc') {
    add('value', einput(item.value, { inputmode: 'numeric', placeholder: '예: 5000' }), '초도 생산 수량 (배분 합계와 비교)', (s) => String(s).replace(/[^0-9]/g, ''));
    const ta = etextarea(allocToText(item), '판매용 | 스마트스토어 | 100 | 8900 | 메모');
    ta.rows = 18;
    add('rows', ta, '배분 목록 (구분 | 항목 | 수량 | 판매가 | 메모, 한 줄에 하나 · 판매가 비우면 매출 없음)', (s) => allocFromText(s));
  } else if (kind === 'vendors') {
    const ta = etextarea(vendorsToText(item.rows), '업체: …\n수량: …\n비용: …\n기간: …');
    ta.rows = 18;
    add('rows', ta, '업체 블록 (업체마다 빈 줄로 구분 · "업체/내용/상태/수량/비용/비용 내역/기간/메모: 값", 그 밖의 "이름: 값"은 세부 줄)', (s) => vendorsFromText(s));
  } else if (kind === 'table') {
    add('rows', etextarea(tableFmt(item.columns, item.rows), '열1 | 열2\n값 | 값'), '표 (첫 줄=머리글, 셀은 | 로 구분)', (s) => s);
    oldParsed.columns = normField('columns', item.columns);
  } else {
    add('value', einput(item.value, { inputmode: kind === 'number' ? 'decimal' : null }), kind === 'number' ? '값(숫자)' : '값', (s) => s.trim());
  }
  const tagOpts = TAG_OPTS.slice();
  if (item.tag && !tagOpts.some((o) => o.v === item.tag)) tagOpts.push({ v: item.tag, t: item.tag + ' (기존)' }); // 미지의 태그 보존
  add('tag', eselect(item.tag || '', tagOpts), '배지', (s) => s);
  add('note', einput(item.note, { placeholder: '메모(선택)' }), '메모', (s) => s.trim());

  const rawInit = {}; for (const k of Object.keys(ctl)) rawInit[k] = ctl[k].value; // 파싱 전 원문 초기값
  const sectionName = sec.title || secId;
  const itemName = item.label || itemId;
  const locate = (d) => { const s = (d.sections || []).find((x) => x.id === secId); return s && (s.items || []).find((x) => x.id === itemId); };

  mountInlineForm('row', pencilBtn && pencilBtn.closest('.ios-row'), pencilBtn, '항목 수정', fields, (save, cancel, errBox) => {
    errBox.textContent = '';
    const touched = Object.keys(ctl).filter((k) => ctl[k].value !== rawInit[k]); // raw 비교 — 안 건드린 필드 정규화 방지
    if (!touched.length) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    const nv = {}; const changed = []; const parts = [];
    for (const k of touched) {
      if (k === 'rows' && kind === 'table') {
        const p = tableParse(ctl.rows.value); nv.columns = p.columns; nv.rows = p.rows;
        changed.push('columns', 'rows');
        parts.push('표 ' + [p.columns.join('|')].concat(p.rows.map((r) => r.join('|'))).join(' / '));
      } else if (k === 'url') {
        const raw = ctl.url.value.trim(); let u = '';
        if (raw) { const su = safeUrl(/^[a-z]+:\/\//i.test(raw) ? raw : ('https://' + raw)); if (!su) { errBox.textContent = '링크 주소가 올바르지 않아요 (http/https).'; return; } u = su; }
        nv.url = u; changed.push('url'); parts.push('링크 ' + (u || '없음'));
      } else {
        const v = parseOf[k](ctl[k].value); nv[k] = v; changed.push(k);
        if (k === 'rows' && kind === 'list') parts.push('목록 ' + v.join(' / '));
        else if (k === 'rows' && kind === 'alloc') parts.push('배분 ' + v.map((r) => r[1] + ' ' + r[2]).join(' / '));
        else if (k === 'rows' && kind === 'vendors') parts.push('업체 블록 ' + v.map((r) => r.name).join(' / '));
        else if (k === 'rows' && kind === 'timeline') parts.push('일정 ' + v.map((r) => r.join(' ')).join(' / '));
        else if (k === 'tag') parts.push('배지 ' + (v || '없음'));
        else if (k === 'note') parts.push('메모 ' + (v || '없음'));
        else parts.push('값 ' + v);
      }
    }
    const realChanged = changed.filter((k) => !sameVal(oldParsed[k], nv[k])); // raw 는 바뀜도 파싱 결과 동일이면 제외
    if (!realChanged.length) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    runInlineCommit({ locate, oldParsed, nv, changed: realChanged, sectionName, itemName, notifSummary: parts.join('; '), save, cancel, errBox });
  });
}

function openHeroEditor(index, pencilBtn) {
  if (!CAN_EDIT || !doc || !doc.brand || editing) return;
  const hero = Array.isArray(doc.brand.hero) ? doc.brand.hero[index] : null;
  if (!hero) { toast('지표를 찾지 못했어요'); return; }
  editing = { type: 'hero', index };
  const ctl = {
    label: einput(hero.label, { placeholder: '라벨' }),
    value: einput(hero.value, { placeholder: '값' }),
    sub: einput(hero.sub, { placeholder: '보조 설명(선택)' }),
  };
  const fields = [efield('라벨', ctl.label), efield('값', ctl.value), efield('보조', ctl.sub)];
  const oldParsed = { label: normField('label', hero.label), value: normField('value', hero.value), sub: normField('sub', hero.sub) };
  const rawInit = { label: ctl.label.value, value: ctl.value.value, sub: ctl.sub.value };
  const origLabel = normField('label', hero.label);
  const itemName = hero.label || ('지표 ' + (index + 1));
  // 정체성: 라벨로 찾는다(재정렬 안전) · 모호하면 index 폴백, 그리도 안 맞으면 충돌
  const locate = (d) => {
    const arr = (d.brand && Array.isArray(d.brand.hero)) ? d.brand.hero : [];
    const byLabel = arr.filter((h) => h && normField('label', h.label) === origLabel);
    if (byLabel.length === 1) return byLabel[0];
    if (arr[index] && normField('label', arr[index].label) === origLabel) return arr[index];
    return null;
  };
  mountInlineForm('kpi', null, pencilBtn, 'KPI 수정', fields, (save, cancel, errBox) => {
    errBox.textContent = '';
    const touched = Object.keys(ctl).filter((k) => ctl[k].value !== rawInit[k]);
    if (!touched.length) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    const nv = {}; const parts = [];
    for (const k of touched) { nv[k] = ctl[k].value.trim(); parts.push((k === 'label' ? '라벨 ' : k === 'value' ? '값 ' : '보조 ') + (nv[k] || '없음')); }
    const changed = touched.filter((k) => !sameVal(oldParsed[k], nv[k]));
    if (!changed.length) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    runInlineCommit({ locate, oldParsed, nv, changed, sectionName: '핵심 지표', itemName, notifSummary: parts.join('; '), save, cancel, errBox });
  });
}

function openAskEditor(askId, pencilBtn) {
  if (!CAN_EDIT || !doc || editing) return;
  const ask = (doc.asks || []).find((a) => a.id === askId);
  if (!ask) { toast('항목을 찾지 못했어요'); return; }
  editing = { type: 'ask', askId };
  const isoDue = /^\d{4}-\d{2}-\d{2}$/.test(String(ask.due || '')) ? ask.due : ''; // date 입력은 ISO 만 표현 가능
  const ctl = {
    t: einput(ask.t, { placeholder: '할 일' }),
    due: einput(isoDue, { type: 'date' }),
    who: einput(ask.who, { placeholder: '담당(선택)' }),
  };
  const fields = [efield('내용', ctl.t), efield('기한' + (ask.due && !isoDue ? ' (현재: ' + ask.due + ')' : ''), ctl.due), efield('담당', ctl.who)];
  // 확인 완료 체크 → 저장 시 확인 필요 목록에서 빠지고 '확인 완료' 묶음으로 이동
  const doneBox = el('input', { type: 'checkbox', class: 'edit-check' });
  fields.push(el('label', { class: 'edit-done' }, [doneBox, el('span', {}, '확인 완료 — 저장하면 확인 필요 목록에서 빠져요')]));
  const oldParsed = { t: normField('t', ask.t), due: normField('due', ask.due), who: normField('who', ask.who) };
  const rawInit = { t: ctl.t.value, due: ctl.due.value, who: ctl.who.value }; // due rawInit 는 isoDue(비ISO 원본은 '' ) → 안 건드리면 원본 유지
  const anchor = pencilBtn && pencilBtn.closest('.ask-row');
  const locate = (d) => (Array.isArray(d.asks) ? d.asks : []).find((a) => a.id === askId);
  mountInlineForm('row', anchor, pencilBtn, '확인 필요 수정', fields, (save, cancel, errBox) => {
    errBox.textContent = '';
    const touched = Object.keys(ctl).filter((k) => ctl[k].value !== rawInit[k]);
    const markDone = doneBox.checked;
    if (!touched.length && !markDone) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    const nv = {}; const parts = [];
    for (const k of touched) { nv[k] = ctl[k].value.trim(); parts.push((k === 't' ? '내용 ' : k === 'due' ? '기한 ' : '담당 ') + (nv[k] || '없음')); }
    const changed = touched.filter((k) => !sameVal(oldParsed[k], nv[k]));
    if (!changed.length && !markDone) { toast('변경 내용이 없어요'); closeInlineEdit(true); return; }
    if (markDone) parts.push('확인 완료');
    const itemName = (changed.includes('t') ? nv.t : ask.t) || askId;
    runInlineCommit({
      locate, oldParsed, nv, changed, sectionName: '확인 필요', itemName, notifSummary: parts.join('; '), save, cancel, errBox,
      post: markDone ? (d, target) => moveAskToDone(d, target) : null,
      histT: markDone ? '확인 완료' : null,
      okMsg: markDone ? '확인 완료 — 목록에서 뺐어요' : null,
    });
  });
}

/* ---- 확인 완료 이동 / 되돌리기 ---------------------------- */
// 핵심 지표 중 '확인' 개수 KPI 가 기존 목록 수와 같을 때만 새 개수로 맞춘다(수동 값은 건드리지 않음)
function syncAskKpi(d, before) {
  const hero = d.brand && Array.isArray(d.brand.hero) ? d.brand.hero : [];
  const after = (Array.isArray(d.asks) ? d.asks : []).length;
  for (const h of hero) {
    if (h && /확인/.test(String(h.label || '')) && String(h.value).trim() === String(before)) h.value = String(after);
  }
}
function moveAskToDone(d, target) {
  const arr = Array.isArray(d.asks) ? d.asks : [];
  const before = arr.length;
  const i = arr.indexOf(target);
  if (i === -1) { const e = new Error('대상이 바뀜어요.'); e.code = 'conflict'; throw e; }
  arr.splice(i, 1);
  if (!Array.isArray(d.asksDone)) d.asksDone = [];
  d.asksDone.push(Object.assign({}, target, { doneAt: todayStr() }));
  syncAskKpi(d, before);
}
function reopenAsk(askId, btn) {
  if (!CAN_EDIT || !doc || editing) return;
  const done = (doc.asksDone || []).find((a) => a.id === askId);
  if (!done) { toast('항목을 찾지 못했어요'); return; }
  if (!confirm('"' + (done.t || askId) + '" 항목을 확인 필요 목록으로 되돌릴까요?')) return;
  editing = { type: 'reopen', askId };
  editPending = true; if (btn) btn.disabled = true;
  const by = '직접 수정';
  const histNote = '확인 필요 · ' + (done.t || askId);
  const apply = (curDoc) => {
    const d = JSON.parse(JSON.stringify(curDoc));
    const list = Array.isArray(d.asksDone) ? d.asksDone : [];
    const i = list.findIndex((a) => a.id === askId);
    if (i === -1) { const e = new Error('대상이 바뀜어요.'); e.code = 'conflict'; throw e; }
    const [a] = list.splice(i, 1);
    delete a.doneAt;
    if (!Array.isArray(d.asks)) d.asks = [];
    const before = d.asks.length;
    d.asks.push(a);
    syncAskKpi(d, before);
    if (!Array.isArray(d.history)) d.history = [];
    d.history.push({ d: todayStr(), t: '확인 되돌림', by, note: histNote });
    return d;
  };
  commitEdit(WIKI_ID, KEY, { apply, by, notif: `[직접 수정] ${histNote}: 확인 되돌림` }).then(() => {
    editPending = false; editing = null; toast('확인 필요로 되돌렸어요'); loadData(false);
  }).catch((e) => {
    editPending = false; editing = null; if (btn) btn.disabled = false;
    toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀐어요. 새로고침해 주세요.' : ((e && e.message) || '저장하지 못했어요.'));
  });
}

/* ---- 삭제 (휴지통 버튼) ----------------------------------
   · 화면에서는 사라지고, 원본은 문서 안 trash 에 보관(필요 시 복구 가능)
   · 히스토리에는 섹션·항목명만 남김 */
function runSimpleCommit(btn, apply, notif, okMsg, key) {
  editing = { type: 'delete', key };
  editPending = true; if (btn) btn.disabled = true;
  commitEdit(WIKI_ID, KEY, { apply, by: '직접 수정', notif }).then(() => {
    editPending = false; editing = null; toast(okMsg); loadData(false);
  }).catch((e) => {
    editPending = false; editing = null; if (btn) btn.disabled = false;
    toast((e && e.code === 'conflict') ? '다른 곳에서 먼저 바뀐어요. 새로고침해 주세요.' : ((e && e.message) || '저장하지 못했어요.'));
  });
}
function pushTrash(d, entry) {
  if (!Array.isArray(d.trash)) d.trash = [];
  d.trash.push(Object.assign({ at: todayStr() }, entry));
}
function deleteItem(secId, itemId, btn) {
  if (!CAN_EDIT || !doc || editing) return;
  const sec = (doc.sections || []).find((s) => s.id === secId);
  const item = sec && (sec.items || []).find((it) => it.id === itemId);
  if (!item) { toast('항목을 찾지 못했어요'); return; }
  const name = item.label || itemId;
  if (!confirm('"' + name + '" 항목을 삭제할까요?')) return;
  const histNote = (sec.title || secId) + ' · ' + name;
  const apply = (curDoc) => {
    const d = JSON.parse(JSON.stringify(curDoc));
    const s = (d.sections || []).find((x) => x.id === secId);
    const list = s && Array.isArray(s.items) ? s.items : [];
    const i = list.findIndex((x) => x.id === itemId);
    if (i === -1) { const e = new Error('이미 삭제됐거나 바뀐 항목이에요.'); e.code = 'conflict'; throw e; }
    const [removed] = list.splice(i, 1);
    pushTrash(d, { type: 'item', secId, index: i, item: removed });
    if (!Array.isArray(d.history)) d.history = [];
    d.history.push({ d: todayStr(), t: '삭제', by: '직접 수정', note: histNote });
    return d;
  };
  runSimpleCommit(btn, apply, `[직접 수정] ${histNote}: 삭제`, '삭제했어요', itemId);
}
function deleteAsk(askId, btn) {
  if (!CAN_EDIT || !doc || editing) return;
  const ask = (doc.asks || []).find((a) => a.id === askId);
  if (!ask) { toast('항목을 찾지 못했어요'); return; }
  const name = ask.t || askId;
  if (!confirm('"' + name + '" 항목을 삭제할까요?\n(확인이 끝난 항목이면 연필 → "확인 완료"를 쓰면 기록이 남아요)')) return;
  const histNote = '확인 필요 · ' + name;
  const apply = (curDoc) => {
    const d = JSON.parse(JSON.stringify(curDoc));
    const list = Array.isArray(d.asks) ? d.asks : [];
    const before = list.length;
    const i = list.findIndex((a) => a.id === askId);
    if (i === -1) { const e = new Error('이미 삭제됐거나 바뀐 항목이에요.'); e.code = 'conflict'; throw e; }
    const [removed] = list.splice(i, 1);
    pushTrash(d, { type: 'ask', index: i, item: removed });
    syncAskKpi(d, before);
    if (!Array.isArray(d.history)) d.history = [];
    d.history.push({ d: todayStr(), t: '삭제', by: '직접 수정', note: histNote });
    return d;
  };
  runSimpleCommit(btn, apply, `[직접 수정] ${histNote}: 삭제`, '삭제했어요', askId);
}

/* ---- 변경 확인 (meta 만 폴링) ----------------------------
   문서 전체는 주기적으로 받지 않는다. 작은 meta 가 바뀐 때에만 한 번 다시 읽는다. */
const metaSig = (m) => (m ? JSON.stringify([m.rev, m.updatedAt, m.updatedBy]) : '');
let checkingMeta = false;
async function checkMeta() {
  if (checkingMeta || !doc || editing || isAuthBlocked() || document.visibilityState !== 'visible') return;
  checkingMeta = true;
  try {
    const next = await getMeta(WIKI_ID);
    if (next && metaSig(next) !== metaSig(meta)) await loadData(false);
  } catch (e) {
    if (isAuthError(e)) toast(e.message); // 그 밖의 오류는 다음 주기에 다시
  } finally {
    checkingMeta = false;
  }
}
function startDocPolling() {
  if (SHARE_MODE) return; // 공유 모드는 /share GET 만, 자동 폴링 없음
  clearInterval(docTimer);
  docTimer = setInterval(checkMeta, 20000); // 20초 · 숨김 탭에서는 호출 안 함
  document.addEventListener('visibilitychange', checkMeta);
}

/* ---- 전역 바인딩 ----------------------------------------- */
function bindGlobal() {
  const forget = $('btn-forget-access');
  if (!SHARE_MODE && forget) forget.addEventListener('click', () => {
    if (isBusy()) { toast('작성·수정을 끝낸 뒤 열쇠를 지워 주세요.'); return; }
    if (!forgetAccessToken()) {
      showAuthGate('열쇠가 지워졌는지 확인하지 못했어요. 공용 PC라면 브라우저에서 이 사이트의 데이터를 삭제해 주세요.');
      return;
    }
    refreshing = true;
    location.reload();
  });
  const refresh = $('btn-refresh');
  if (refresh) refresh.addEventListener('click', () => {
    allowAuthPrompt();
    loadData(false).then((ok) => { loadContentReports(); if (ok !== false) toast('새로고침'); });
  });
  document.addEventListener('keydown', (e) => {
    if (isAccessPromptOpen()) return;
    if (e.key === '/' && document.activeElement && document.activeElement.id !== 'search'
        && (!document.activeElement.tagName || !/INPUT|TEXTAREA/.test(document.activeElement.tagName))) {
      e.preventDefault();
      $('search').focus();
    } else if (e.key === 'Escape') {
      if (editing && editing.type === 'chars') { if (!editPending) closeModal(); return; }
      if (editing) { if (!editPending) closeInlineEdit(true); return; } // 인라인 수정 취소 + 포커스 복원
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

/* 차후 출시 시안 등록. 공개 정적 자산에는 시안 원문/원본을 넣지 않는다. */
function bindFutureConcept() {
  if (!CAN_EDIT || !KEY || !safeWikiId(WIKI_ID)) return;
  const trigger = $('composer-trigger');
  if (!trigger) return;
  const open = el('button', { class: 'btn btn-ghost', type: 'button' }, '출시 시안 등록');
  trigger.after(open);
  open.addEventListener('click', () => {
    if (!doc || editing || editPending) return;
    editing = { type: 'future-concept' };
    const name = einput('', { placeholder: '제품 시안 제목' });
    name.maxLength = 150;
    const date = einput(todayStr(), { type: 'date' });
    const author = einput('', { placeholder: '시안 제안자' });
    author.maxLength = 80;
    const desc = etextarea('', '구성, 라인업, 확정 전 검수 메모');
    desc.maxLength = 3000;
    const file = el('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp' });
    const save = el('button', { type: 'button', class: 'btn btn-primary' }, '검토 시안 저장');
    const result = el('div', { role: 'status' });
    openModal('차후 출시아이템 등록', [
      efield('시안 제목', name), efield('시안 날짜', date), efield('제안자', author),
      efield('시안 설명과 검수 메모', desc), efield('시안 원본 이미지', file),
      el('div', {}, '상태: 검토 중 / 미확정'), el('div', { class: 'edit-actions' }, [save]), result,
    ]);
    save.addEventListener('click', async () => {
      const original = file.files?.[0];
      const entry = { id: 'future-' + crypto.randomUUID(), name: name.value.trim(), by: author.value.trim(),
        date: date.value, desc: desc.value.trim(), status: '검토 중', round: '제품 시안' };
      if (!entry.name || !entry.date || !entry.desc) { result.textContent = '시안 제목·날짜·설명을 입력해 주세요.'; return; }
      if (!original || !/^image\/(jpeg|png|webp)$/.test(original.type) || original.size > 8 * 1024 * 1024) {
        result.textContent = '8MB 이하 JPEG, PNG 또는 WebP 원본을 선택해 주세요.'; return;
      }
      editPending = true; save.disabled = true;
      result.textContent = '시안을 저장하고 있습니다.';
      try {
        entry.img = await shrinkImage(original, 1100);
        const bytes = new Uint8Array(await original.arrayBuffer());
        const payload = { filename: original.name, type: original.type, data: toB64url(bytes) };
        const envelope = await seal(KEY, payload);
        const verified = await unseal(KEY, envelope);
        if (!verified || verified.data !== payload.data || verified.type !== payload.type || verified.filename !== payload.filename) {
          throw new Error('원본 백업 검증에 실패했어요.');
        }
        const backup = el('a', { class: 'btn btn-ghost', download: 'wiki-image-' + entry.date + '.sealed.json',
          href: 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify({ format: 'pochua-wiki-image-backup-v1', envelope })) },
        '암호화한 원본 백업 내려받기');
        const normalize = s => String(s || '').normalize('NFKC').replace(/\s/g, '');
        await commitEdit(WIKI_ID, KEY, { by: '직접 수정', notif: '[직접 수정] 차후 출시아이템 · ' + entry.name, apply: (current) => {
          const next = structuredClone(current);
          const title = '차후 출시아이템';
          let section = next.sections.find(s => normalize(s.title) === normalize(title));
          if (!section) {
            if (next.sections.some(s => s.id === 'future-launch-items')) throw new Error('카테고리 ID 충돌로 저장을 멈췄어요.');
            section = { id: 'future-launch-items', title, items: [] };
            next.sections.push(section);
          }
          if (!Array.isArray(section.items)) throw new Error('카테고리 구조를 확인해 주세요.');
          const repeated = section.items.some(item => normalize(item.label) === normalize(entry.name) ||
            (Array.isArray(item.rows) && item.rows.some(r => normalize(r?.name) === normalize(entry.name) && r?.date === entry.date)));
          if (repeated) throw new Error('이 제목과 날짜의 시안이 이미 있어요.');
          const board = { id: 'future-concept-' + entry.id, kind: 'chars', label: '검토 시안', rows: [entry] };
          section.items.push(board);
          if (!Array.isArray(next.history)) next.history = [];
          next.history.push({ d: todayStr(), t: '직접 수정', by: '직접 수정', note: title + ' · ' + entry.name + ' (검토 중 / 미확정)' });
          return next;
        } });
        result.textContent = '위키에 저장했습니다. 공개 저장소에는 암호화 백업만 올려 주세요. ';
        result.appendChild(backup);
        const savedView = el('button', { class: 'btn btn-ghost', type: 'button' }, '저장된 시안 보기');
        savedView.addEventListener('click', async () => {
          closeModal(); await loadData(false);
          const view = sectionViews.find(s => normalize(s.title) === normalize('차후 출시아이템'));
          if (view) selectView(view.id);
        });
        result.appendChild(savedView);
      } catch (e) {
        result.textContent = e.message || '시안을 저장하지 못했어요.';
        save.disabled = false;
      } finally { editPending = false; }
    });
  });
}

function boot() {
  preloadFonts();
  syncHeaderHeight();
  bindGlobal();
  bindSearch();
  bindComposer();
  bindFutureConcept();
  bindShare();
  applyShareMode();

  if (!WIKI_ID || !KEY) { showGate(); return; }
  if (!safeWikiId(WIKI_ID) || !looksLikeKey(KEY)) {
    showGate('링크의 주소나 열쇠 형식이 올바르지 않아요.');
    return;
  }
  // 메타가 본문보다 먼저 인증을 요청하므로 링크 열쇠를 여기서 등록한다.
  if (!SHARE_MODE) registerLinkKey(KEY);
  loadContentReports();
  loadData(true).then(startDocPolling);
}

/* 작업 중(더티 초안·전송 중)인가 — 새 버전 자동 리로드로 더티 초안을 날리지 않기 위해 */
function isBusy() {
  const ta = $('inbox-text');
  const hasDraft = !!(ta && ta.value && ta.value.trim().length > 0);
  return submitting || hasDraft || !!editing; // 수정 중엔 SW 자동 리로드 보류(버튼만)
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
    // 입력 중인 모달과 현재 세션을 새 서비스워커가 끊지 않게 한다.
    if (isBusy() || hasAccessToken() || isAccessPromptOpen()) { showUpdate(); return; } // 더티 초안/전송 중 → 리로드 대신 버튼
    refreshing = true;
    location.reload();
  });
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
}

registerSW();
boot();
