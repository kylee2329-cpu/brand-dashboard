/* ===========================================================
   render.js — 문서 스키마 → DOM (안전 렌더)
   · 문서 데이터는 절대 innerHTML 로 넣지 않는다(textContent / createElement 만)
   · 링크는 http/https 만 허용(safeUrl)
   · 7종 kind: text · link · number · long · table · list · timeline
   · 공식 채널(인스타·스레드·블로그·유튜브·스마트스토어·슬랙·노션)은
     인라인 SVG 아이콘 + 바로 열기 버튼으로 노출 (CSP: 외부 이미지 없음)
   =========================================================== */

/** 가벼운 DOM 빌더 — 문자열 자식은 textContent 로만 들어간다 */
export function el(tag, props, children) {
  const node = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null) continue;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'dataset') for (const [dk, dv] of Object.entries(v)) node.dataset[dk] = dv;
      else node.setAttribute(k, v);
    }
  }
  if (children != null) {
    const list = Array.isArray(children) ? children : [children];
    for (const c of list) {
      if (c == null) continue;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    }
  }
  return node;
}

/** http/https 절대 URL 만 통과 — 상대/프래그먼트/위험 스킴은 null
    (base 없이 파싱해 현재 위키 주소·쿼리가 재방출되지 않게 한다) */
export function safeUrl(u) {
  if (!u) return null;
  try {
    const p = new URL(String(u));
    return (p.protocol === 'https:' || p.protocol === 'http:') ? p.href : null;
  } catch {
    return null;
  }
}

/* ===========================================================
   인라인 SVG 아이콘 — createElementNS 만 사용(인라인 스크립트·외부 이미지 없음)
   도형은 [tag, attrs] 목록. 기본은 stroke(currentColor) 이고, 채움 도형은
   attrs 에 fill:'currentColor', stroke:'none' 을 준다.
   =========================================================== */
const SVG_NS = 'http://www.w3.org/2000/svg';

export function svgIcon(shapes) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  for (const [tag, attrs] of (Array.isArray(shapes) ? shapes : [])) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
    svg.appendChild(n);
  }
  return svg;
}

/* 아이콘 도형 모음 */
const ICON = {
  instagram: [
    ['rect', { x: '3.4', y: '3.4', width: '17.2', height: '17.2', rx: '5' }],
    ['circle', { cx: '12', cy: '12', r: '4.1' }],
    ['circle', { cx: '17.2', cy: '6.8', r: '0.95', fill: 'currentColor', stroke: 'none' }],
  ],
  threads: [
    // @ 모양 — 바깥 고리(오른쪽 열림) + 안쪽 고리와 오른쪽 기둥
    ['path', { d: 'M12 3.7a8.3 8.3 0 1 0 8.3 8.3' }],
    ['path', { d: 'M12 7.9a4.1 4.1 0 1 0 4.1 4.1V7.1' }],
  ],
  blog: [
    // 네이버 블로그 — N 자
    ['path', { d: 'M7 18V6l10 12V6' }],
  ],
  youtube: [
    ['rect', { x: '2.7', y: '5.7', width: '18.6', height: '12.6', rx: '4' }],
    ['path', { d: 'M10.4 9.3l5 2.7-5 2.7z', fill: 'currentColor', stroke: 'none' }],
  ],
  smartstore: [
    ['path', { d: 'M5.6 8.3h12.8l-1 10.3a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8z' }],
    ['path', { d: 'M9.2 8.3V6.7a2.8 2.8 0 0 1 5.6 0v1.6' }],
  ],
  slack: [
    // 핀휠 4개 막대
    ['rect', { x: '9.3', y: '3.5', width: '2.4', height: '7.4', rx: '1.2' }],
    ['rect', { x: '13.1', y: '9.3', width: '7.4', height: '2.4', rx: '1.2' }],
    ['rect', { x: '12.3', y: '13.1', width: '2.4', height: '7.4', rx: '1.2' }],
    ['rect', { x: '3.5', y: '12.3', width: '7.4', height: '2.4', rx: '1.2' }],
  ],
  notion: [
    ['rect', { x: '3.6', y: '3.6', width: '16.8', height: '16.8', rx: '4.2' }],
    ['path', { d: 'M8.9 16.3V7.7l6.2 8.6V7.7' }],
  ],
  link: [
    ['path', { d: 'M13.6 4.4h6v6' }],
    ['path', { d: 'M19.6 4.4l-8.4 8.4' }],
    ['path', { d: 'M17.4 13.7v4.5a2 2 0 0 1-2 2H5.7a2 2 0 0 1-2-2V8.4a2 2 0 0 1 2-2H10' }],
  ],
  app: [
    // 물량·단가 앱 — 프레임 + 막대
    ['rect', { x: '3.6', y: '3.6', width: '16.8', height: '16.8', rx: '4.2' }],
    ['path', { d: 'M8.1 15.6v-3.1M12 15.6V8.4M15.9 15.6v-1.9' }],
  ],
};

/** 물량·단가 앱(상대경로) 아이콘 */
export const APP_ICON = ICON.app;
/** 서비스 판별이 안 되는 링크의 기본 아이콘 */
export const LINK_ICON = ICON.link;

/* ===========================================================
   공식 채널 정의 — host / 항목 id / 라벨 로 인식한다.
   fallback 은 위키 문서에 아직 주소가 없을 때 쓰는 기본값(인스타·스레드).
   =========================================================== */
const CHANNEL_DEFS = [
  {
    key: 'instagram', label: '인스타', action: '인스타 열기',
    names: ['인스타그램', '인스타', 'instagram'],
    host: /(^|\.)instagram\.com$/i,
    idRe: /(^|_)insta(gram)?($|_)/i,
    fallback: 'https://www.instagram.com/pochua_official/',
    shapes: ICON.instagram,
  },
  {
    key: 'threads', label: '스레드', action: '스레드 열기',
    names: ['스레드', 'threads'],
    host: /(^|\.)threads\.(com|net)$/i,
    idRe: /(^|_)threads($|_)/i,
    fallback: 'https://www.threads.net/@pochua_official',
    shapes: ICON.threads,
  },
  {
    key: 'blog', label: '블로그', action: '블로그 열기',
    names: ['네이버 블로그', '블로그', 'blog'],
    host: /(^|\.)blog\.naver\.com$/i,
    idRe: /(^|_)(naver_)?blog($|_)/i,
    fallback: null,
    shapes: ICON.blog,
  },
  {
    key: 'youtube', label: '유튜브', action: '유튜브 열기',
    names: ['유튜브', 'youtube', '쇼츠', 'shorts'],
    host: /(^|\.)(youtube\.com|youtu\.be)$/i,
    idRe: /(^|_)(youtube|shorts)($|_)/i,
    fallback: null,
    shapes: ICON.youtube,
  },
  {
    key: 'smartstore', label: '스마트스토어', action: '스마트스토어 열기',
    names: ['네이버 스마트스토어', '스마트스토어', 'smartstore'],
    host: /(^|\.)smartstore\.naver\.com$/i,
    idRe: /(^|_)(smartstore|store)($|_)/i,
    fallback: null,
    shapes: ICON.smartstore,
  },
  {
    key: 'slack', label: '슬랙', action: '슬랙 열기',
    names: ['슬랙', 'slack'],
    host: /(^|\.)slack\.com$/i,
    idRe: /(^|_)slack($|_)/i,
    fallback: null,
    shapes: ICON.slack,
  },
  {
    key: 'notion', label: '노션', action: '노션 열기',
    names: ['노션', 'notion'],
    host: /(^|\.)notion\.(com|so)$/i,
    idRe: /(^|_)notion($|_)/i,
    fallback: null,
    shapes: ICON.notion,
  },
];

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const altOf = (def) => def.names.map(escRe).join('|');
// 라벨에 채널 이름이 들어있는가 (예: '인스타그램', '네이버 블로그')
const labelRe = (def) => new RegExp('(?:' + altOf(def) + ')', 'i');
// 줄이 채널 이름으로 시작하는가 (예: '2) Instagram @pochua_official: …', '· 스레드 …')
const lineRe = (def) => new RegExp('^\\s*(?:[·•\\-*]|\\d+[).])?\\s*(?:' + altOf(def) + ')', 'i');

function hostOf(url) {
  try { return new URL(String(url)).hostname; } catch { return ''; }
}

/** 본문 줄 목록 — 라벨·값·목록·타임라인·표(설명 note 는 제외: 해설문) */
function bodyLines(item) {
  if (!item || typeof item !== 'object') return [];
  const out = [];
  const push = (v) => {
    if (v == null || v === '') return;
    for (const l of String(v).split(/\r?\n/)) { if (l.trim()) out.push(l); }
  };
  push(item.label);
  push(item.value);
  if (Array.isArray(item.columns)) push(item.columns.join(' | '));
  if (Array.isArray(item.rows)) {
    for (const r of item.rows) {
      if (Array.isArray(r)) push(r.join(' | '));
      else push(r);
    }
  }
  return out;
}

/** 링크 항목 하나가 어느 채널인지 (host → id → 라벨 순) */
function channelOfItem(item) {
  if (!item) return null;
  const url = safeUrl(item.url);
  const host = url ? hostOf(url) : '';
  for (const d of CHANNEL_DEFS) {
    if (host && d.host.test(host)) return d;
  }
  for (const d of CHANNEL_DEFS) {
    if (url && d.idRe.test(String(item.id || ''))) return d;
  }
  for (const d of CHANNEL_DEFS) {
    if (url && labelRe(d).test(String(item.label || ''))) return d;
  }
  return null;
}

/**
 * 문서에서 공식 채널 주소를 모은다.
 * · 문서의 링크 항목(url)을 host/id/라벨로 인식
 * · 없으면 fallback(인스타·스레드 기본 주소)
 * · 반환: [{ key, label, action, href|null, shapes }]
 */
export function collectChannels(doc) {
  const items = [];
  for (const sec of (Array.isArray(doc && doc.sections) ? doc.sections : [])) {
    for (const it of (Array.isArray(sec.items) ? sec.items : [])) items.push(it);
  }
  const out = [];
  for (const d of CHANNEL_DEFS) {
    let href = null;
    for (const it of items) {
      const u = safeUrl(it && it.url);
      if (!u) continue;
      const host = hostOf(u);
      const hit = (host && d.host.test(host))
        || d.idRe.test(String(it.id || ''))
        || labelRe(d).test(String(it.label || ''));
      if (hit) { href = u; break; }
    }
    if (!href && d.fallback) href = safeUrl(d.fallback);
    out.push({ key: d.key, label: d.label, action: d.action, href, shapes: d.shapes });
  }
  return out;
}

/** 링크 하나에 대한 아이콘(SVG) */
export function channelIconOf(href, label) {
  const host = href ? hostOf(href) : '';
  for (const d of CHANNEL_DEFS) {
    if (host && d.host.test(host)) return svgIcon(d.shapes);
    if (!host && label && labelRe(d).test(String(label))) return svgIcon(d.shapes);
  }
  return svgIcon(ICON.link);
}

const TAG_CLASS = { '확정': 'good', '확인필요': 'warn', '미정': 'muted' };

function tagBadge(tag, onTag) {
  if (onTag) {
    // 편집 모드: 배지를 누르면 확정/확인필요/미정 중 고를 수 있다
    const b = el('button', {
      class: 'tag tag-pick ' + (tag ? (TAG_CLASS[tag] || 'muted') : 'empty-tag'), type: 'button',
      'aria-label': '상태 배지 선택 (현재: ' + (tag || '없음') + ')',
    }, (tag || '상태 선택') + ' ▾');
    b.addEventListener('click', (e) => { e.stopPropagation(); onTag(b); });
    return b;
  }
  if (!tag) return null;
  return el('span', { class: 'tag ' + (TAG_CLASS[tag] || 'muted') }, tag);
}

/** kind 별 복사 대상 문자열 */
export function copyTextOf(item) {
  switch (item.kind) {
    case 'table': {
      const cols = Array.isArray(item.columns) ? item.columns : [];
      const rows = Array.isArray(item.rows) ? item.rows : [];
      const head = cols.length ? [cols.join('\t')] : [];
      const body = rows.map((r) => (Array.isArray(r) ? r : [r]).join('\t'));
      return head.concat(body).join('\n');
    }
    case 'vendors':
      return vendorsToText(item.rows);
    case 'alloc':
      return allocToText(item);
    case 'stock':
      return stockToText(item.rows);
    case 'calendar':
      return calToText(item.rows);
    case 'chars':
      return charsToText(item.rows);
    case 'accounts':
      return accountsToText(item.rows);
    case 'targets':
      return targetsToText(item.rows);
    case 'list':
      return (Array.isArray(item.rows) ? item.rows : []).join('\n');
    case 'timeline':
      return (Array.isArray(item.rows) ? item.rows : [])
        .map((r) => (Array.isArray(r) ? r.join('\t') : String(r))).join('\n');
    case 'link': {
      // 채널 주소를 그대로 전달 — 안전한 URL 이면 전체 URL, 없으면 표시값
      const su = safeUrl(item.url);
      return su || String(item.value == null ? '' : item.value);
    }
    default:
      return String(item.value == null ? '' : item.value);
  }
}

/* ---- kind 별 값 블록 ------------------------------------- */

function valText(item) {
  return el('div', { class: 'v-text' }, String(item.value == null ? '' : item.value));
}

function valNumber(item) {
  return el('div', { class: 'v-number' }, String(item.value == null ? '' : item.value));
}

function valLink(item) {
  // 복사는 카드 우상단 아이콘이 담당 — 여기엔 '열기'만 (서비스 아이콘 + 이름)
  const href = safeUrl(item.url);
  const wrap = el('div', { class: 'v-link' }, [
    el('div', { class: 'v-text' }, String(item.value == null ? '' : item.value)),
  ]);
  if (href) {
    const def = channelOfItem(item);
    const label = def ? (def.label + ' 열기') : '열기';
    const open = el('a', {
      class: 'btn btn-open',
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: href,
      'aria-label': label + ' (새 창)',
    }, [def ? svgIcon(def.shapes) : svgIcon(ICON.link), label]);
    wrap.appendChild(el('div', { class: 'v-link-btns' }, [open]));
  }
  return wrap;
}

function valLong(item) {
  const block = el('pre', { class: 'v-long collapsed' }, String(item.value == null ? '' : item.value));
  const toggle = el('button', { class: 'v-long-toggle', type: 'button' }, '펼치기');
  toggle.addEventListener('click', () => {
    const collapsed = block.classList.toggle('collapsed');
    toggle.textContent = collapsed ? '펼치기' : '접기';
  });
  return el('div', {}, [block, toggle]);
}

/* ---- 물량 배분 자동 계산 (kind: 'alloc') ----------------------
   value: 초도 생산 수량 · rows: [[구분, 항목, 수량, 판매가, 메모]]
   소계·합계·비중·예상매출(세별도 = 수량×판매가÷1.1)은 화면에서 자동 계산 */
const toNum = (v) => { const n = Number(String(v == null ? '' : v).replace(/[^0-9.-]/g, '')); return isFinite(n) ? n : 0; };
const fmt = (n) => Math.round(n).toLocaleString('ko-KR');
export function allocToText(item) {
  const rows = Array.isArray(item.rows) ? item.rows : [];
  return rows.map((r) => (Array.isArray(r) ? r : []).map((c) => String(c == null ? '' : c)).join(' | ')).join('\n');
}
export function allocFromText(t) {
  return String(t || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean).map((line) => {
    const c = line.split('|').map((s) => s.trim());
    while (c.length < 5) c.push('');
    c[2] = String(toNum(c[2]));
    c[3] = c[3] ? String(toNum(c[3])) : '';
    return c.slice(0, 5);
  });
}
export function allocCompute(rows, total) {
  const groups = [];
  for (const [i, r] of (Array.isArray(rows) ? rows : []).entries()) {
    const g = String((r && r[0]) || '기타');
    let grp = groups.find((x) => x.name === g);
    if (!grp) { grp = { name: g, rows: [], qty: 0, rev: 0 }; groups.push(grp); }
    const qty = toNum(r[2]); const price = toNum(r[3]);
    const rev = price ? qty * price / 1.1 : 0;
    grp.rows.push({ i, name: String(r[1] || ''), qty, price, rev, note: String(r[4] || '') });
    grp.qty += qty; grp.rev += rev;
  }
  const sum = groups.reduce((a, g) => a + g.qty, 0);
  const rev = groups.reduce((a, g) => a + g.rev, 0);
  const plan = toNum(total);
  return { groups, sum, rev, plan, diff: plan ? plan - sum : 0 };
}
function valAlloc(item, onQty) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).map((r) => (Array.isArray(r) ? r.slice() : []));
  const wrap = el('div', { class: 'alloc' });
  const summary = el('div', { class: 'al-sum' });
  const tableWrap = el('div', { class: 'v-table-wrap al-wrap', tabindex: '0', role: 'region', 'aria-label': (item.label || '') + ' 표' });
  wrap.appendChild(summary); wrap.appendChild(tableWrap);
  const inputs = [];
  function paintSummary(c) {
    summary.textContent = '';
    const tile = (l, v, cls) => el('div', { class: 'al-tile' + (cls ? ' ' + cls : '') }, [el('div', { class: 'al-tile-l' }, l), el('div', { class: 'al-tile-v' }, v)]);
    if (c.plan) summary.appendChild(tile('초도 생산', fmt(c.plan) + '개'));
    summary.appendChild(tile('배분 합계', fmt(c.sum) + '개'));
    if (c.plan) {
      const d = c.diff;
      summary.appendChild(tile(d === 0 ? '차이' : d > 0 ? '미배정' : '초과', d === 0 ? '딱 맞음' : fmt(Math.abs(d)) + '개', d === 0 ? 'ok' : 'bad'));
    }
    for (const g of c.groups) summary.appendChild(tile(g.name, fmt(g.qty) + '개' + (c.plan ? ' · ' + Math.round(g.qty / c.plan * 1000) / 10 + '%' : '')));
    if (c.rev) summary.appendChild(tile('예상매출(세별도)', fmt(c.rev) + '원'));
  }
  function paintTable() {
    const c = allocCompute(rows, item.value);
    const base = c.plan || c.sum || 1;
    tableWrap.textContent = '';
    inputs.length = 0;
    const table = el('table', { class: 'v-table al-table' });
    table.appendChild(el('thead', {}, [el('tr', {}, ['항목', '수량', '비중', '판매가', '예상매출(세별도)'].map((h) => el('th', {}, h)))]));
    const tb = el('tbody');
    for (const g of c.groups) {
      tb.appendChild(el('tr', { class: 'al-group' }, [el('td', { colspan: '5' }, g.name)]));
      for (const r of g.rows) {
        let qtyCell;
        if (onQty) {
          const inp = el('input', { class: 'al-qty', type: 'text', inputmode: 'numeric', value: fmt(r.qty), 'aria-label': r.name + ' 수량' });
          inp.dataset.i = String(r.i); inp.dataset.orig = String(r.qty);
          inp.addEventListener('click', (e) => e.stopPropagation());
          inp.addEventListener('focus', () => { inp.value = String(toNum(inp.value)); inp.select(); onQty.focus(); });
          inp.addEventListener('input', () => { rows[r.i][2] = String(toNum(inp.value)); repaintNumbers(); });
          const done = () => {
            const nv = toNum(inp.value); const ov = toNum(inp.dataset.orig);
            inp.value = fmt(nv);
            if (nv !== ov) { inp.dataset.orig = String(nv); onQty.commit(r.i, ov, nv, r.name); }
            else onQty.blur();
          };
          inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } if (e.key === 'Escape') { inp.value = inp.dataset.orig; rows[r.i][2] = inp.dataset.orig; repaintNumbers(); inp.blur(); } });
          inp.addEventListener('blur', done);
          inputs.push(inp);
          qtyCell = el('td', { class: 'num' }, inp);
        } else qtyCell = el('td', { class: 'num' }, fmt(r.qty));
        tb.appendChild(el('tr', {}, [
          el('td', {}, [el('div', {}, r.name), r.note ? el('div', { class: 'al-note' }, r.note) : null]),
          qtyCell,
          el('td', { class: 'num al-pct', dataset: { i: String(r.i) } }, Math.round(r.qty / base * 1000) / 10 + '%'),
          el('td', { class: 'num' }, r.price ? fmt(r.price) : '-'),
          el('td', { class: 'num al-rev', dataset: { i: String(r.i) } }, r.price ? fmt(r.rev) : '-'),
        ]));
      }
      tb.appendChild(el('tr', { class: 'al-subtotal' }, [
        el('td', {}, g.name + ' 소계'), el('td', { class: 'num' }, fmt(g.qty)),
        el('td', { class: 'num' }, Math.round(g.qty / base * 1000) / 10 + '%'), el('td', {}, ''),
        el('td', { class: 'num' }, g.rev ? fmt(g.rev) : '-'),
      ]));
    }
    tb.appendChild(el('tr', { class: 'al-total' }, [
      el('td', {}, '배분 합계'), el('td', { class: 'num' }, fmt(c.sum)),
      el('td', { class: 'num' }, Math.round(c.sum / base * 1000) / 10 + '%'), el('td', {}, ''),
      el('td', { class: 'num' }, c.rev ? fmt(c.rev) : '-'),
    ]));
    table.appendChild(tb);
    tableWrap.appendChild(table);
    paintSummary(c);
  }
  // 입력 중에는 포커스를 잃지 않도록 숫자 칸만 다시 계산
  function repaintNumbers() {
    const c = allocCompute(rows, item.value);
    const base = c.plan || c.sum || 1;
    const byI = {}; for (const g of c.groups) for (const r of g.rows) byI[r.i] = r;
    tableWrap.querySelectorAll('.al-pct').forEach((td) => { const r = byI[td.dataset.i]; if (r) td.textContent = Math.round(r.qty / base * 1000) / 10 + '%'; });
    tableWrap.querySelectorAll('.al-rev').forEach((td) => { const r = byI[td.dataset.i]; if (r) td.textContent = r.price ? fmt(r.rev) : '-'; });
    const subs = tableWrap.querySelectorAll('.al-subtotal');
    c.groups.forEach((g, gi) => { const tds = subs[gi] && subs[gi].children; if (tds) { tds[1].textContent = fmt(g.qty); tds[2].textContent = Math.round(g.qty / base * 1000) / 10 + '%'; tds[4].textContent = g.rev ? fmt(g.rev) : '-'; } });
    const tot = tableWrap.querySelector('.al-total'); if (tot) { tot.children[1].textContent = fmt(c.sum); tot.children[2].textContent = Math.round(c.sum / base * 1000) / 10 + '%'; tot.children[4].textContent = c.rev ? fmt(c.rev) : '-'; }
    paintSummary(c);
  }
  paintTable();
  return wrap;
}

/* ---- 재고 관리 (kind: 'stock') ---------------------------------
   rows: [{ id, d, type('입고'|'출고'|'조정'), name, qty, who, memo }]
   현재고 = 입고 − 출고 + 조정(±) — 품목별·전체 자동 합산
   편집 모드: 모든 칸 바로 수정(칸을 떠나면 저장) · 줄 추가 · 줄 삭제 */
export const STOCK_TYPES = ['입고', '출고', '조정'];
export function stockCompute(rows) {
  const by = new Map();
  let tin = 0, tout = 0, tadj = 0;
  for (const r of (Array.isArray(rows) ? rows : [])) {
    if (!r || typeof r !== 'object') continue;
    const name = String(r.name || '').trim() || '(품목 없음)';
    const q = toNum(r.qty);
    if (!by.has(name)) by.set(name, { name, inQ: 0, outQ: 0, adj: 0 });
    const g = by.get(name);
    if (r.type === '출고') { g.outQ += q; tout += q; }
    else if (r.type === '조정') { g.adj += q; tadj += q; }
    else { g.inQ += q; tin += q; }
  }
  const items = [...by.values()].map((g) => Object.assign(g, { now: g.inQ - g.outQ + g.adj }));
  return { items, tin, tout, tadj, now: tin - tout + tadj };
}
export function stockToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => [r.d, r.type, r.name, r.qty, r.who, r.memo].map((c) => String(c == null ? '' : c)).join('\t')).join('\n');
}
function valStock(item, h) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).filter((r) => r && typeof r === 'object').map((r) => Object.assign({}, r));
  const wrap = el('div', { class: 'stock' });
  const sum = el('div', { class: 'al-sum' });
  const byItem = el('div', { class: 'st-items' });
  // 물량 배분 플랜과 연결: 배분 항목별 배정 − 그 항목으로 나간 출고 = 남은 수량
  const alloc = Array.isArray(item._alloc) ? item._alloc : [];
  const byAlloc = el('div', { class: 'st-alloc' });
  wrap.appendChild(sum); wrap.appendChild(byAlloc); wrap.appendChild(byItem);
  let dl = null;
  if (h && alloc.length) {
    dl = el('datalist', { id: 'st-alloc-names' });
    for (const a of alloc) dl.appendChild(el('option', { value: String(a[1] || '') }));
    wrap.appendChild(dl);
  }
  function paintAlloc() {
    byAlloc.textContent = '';
    if (!alloc.length) return;
    const outBy = new Map(); let unmatched = 0;
    const names = new Set(alloc.map((a) => String(a[1] || '').trim()));
    for (const r of rows) {
      if (r.type !== '출고') continue;
      const w = String(r.who || '').trim(); const q = toNum(r.qty);
      if (names.has(w)) outBy.set(w, (outBy.get(w) || 0) + q); else unmatched += q;
    }
    byAlloc.appendChild(el('div', { class: 'st-sub' }, '배분별 재고 (물량 배분 플랜 기준)'));
    const t = el('table', { class: 'v-table al-table' });
    t.appendChild(el('thead', {}, [el('tr', {}, ['배분 항목', '배정', '출고', '남은 수량'].map((x) => el('th', {}, x)))]));
    const tb = el('tbody');
    const groups = [];
    alloc.forEach((a, ai) => { const g = String(a[0] || '기타'); let G = groups.find((x) => x.name === g); if (!G) { G = { name: g, rows: [] }; groups.push(G); } G.rows.push({ a, ai }); });
    const ah = h && h.alloc; // 배분 항목 편집(이름·배정 수량·추가·삭제)
    const aInput = (val, cls, label, onDone) => {
      const i = el('input', { type: 'text', class: 'st-in ' + cls, autocomplete: 'off', 'aria-label': label });
      i.value = val;
      const orig = val;
      i.addEventListener('click', (e) => e.stopPropagation());
      i.addEventListener('focus', () => h.focus());
      i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); i.blur(); } if (e.key === 'Escape') { i.value = orig; i.blur(); } });
      i.addEventListener('blur', () => { const v = i.value.trim(); if (v !== orig) onDone(v); else h.blur(); });
      return i;
    };
    let tA = 0, tO = 0;
    for (const G of groups) {
      tb.appendChild(el('tr', { class: 'al-group' }, [el('td', { colspan: '4' }, G.name)]));
      let gA = 0, gO = 0;
      for (const { a, ai } of G.rows) {
        const n = String(a[1] || '').trim(); const q = toNum(a[2]); const o = outBy.get(n) || 0; const left = q - o;
        gA += q; gO += o;
        let nameCell, qtyCell;
        if (ah) {
          const del = el('button', { class: 'ebtn dbtn st-del', type: 'button', 'aria-label': n + ' 배분 항목 삭제' }, [iconEl('trash')]);
          del.addEventListener('click', (e) => { e.stopPropagation(); ah.del(ai, n, o, del); });
          nameCell = el('td', {}, el('div', { class: 'st-aname' }, [del, aInput(n, 'st-aname-in', '배분 항목 이름', (v) => { if (!v) { h.blur(); return; } ah.rename(ai, n, v); })]));
          qtyCell = el('td', { class: 'num' }, aInput(fmt(q), 'st-qty', n + ' 배정 수량', (v) => ah.setQty(ai, n, q, toNum(v))));
        } else { nameCell = el('td', {}, n); qtyCell = el('td', { class: 'num' }, fmt(q)); }
        tb.appendChild(el('tr', {}, [nameCell, qtyCell, el('td', { class: 'num' }, o ? fmt(o) : '-'), el('td', { class: 'num st-now' + (left < 0 ? ' neg' : '') }, fmt(left))]));
      }
      if (ah) {
        const add = el('button', { class: 'btn btn-ghost st-add-alloc', type: 'button' }, '+ ' + G.name + ' 항목 추가');
        add.addEventListener('click', (e) => { e.stopPropagation(); ah.add(G.name, add); });
        tb.appendChild(el('tr', { class: 'st-add-row' }, [el('td', { colspan: '4' }, add)]));
      }
      tb.appendChild(el('tr', { class: 'al-subtotal' }, [el('td', {}, G.name + ' 소계'), el('td', { class: 'num' }, fmt(gA)), el('td', { class: 'num' }, gO ? fmt(gO) : '-'), el('td', { class: 'num' }, fmt(gA - gO))]));
      tA += gA; tO += gO;
    }
    if (unmatched) tb.appendChild(el('tr', {}, [el('td', {}, [el('div', {}, '배분 항목 없는 출고'), el('div', { class: 'al-note' }, '거래처·채널을 배분 항목 이름으로 고르면 위 줄에서 빠져요')]), el('td', {}, ''), el('td', { class: 'num' }, fmt(unmatched)), el('td', {}, '')]));
    tb.appendChild(el('tr', { class: 'al-total' }, [el('td', {}, '배분 합계'), el('td', { class: 'num' }, fmt(tA)), el('td', { class: 'num' }, tO ? fmt(tO) : '-'), el('td', { class: 'num st-now' }, fmt(tA - tO))]));
    t.appendChild(tb);
    byAlloc.appendChild(el('div', { class: 'v-table-wrap al-wrap' }, t));
  }
  function paintSum() {
    paintAlloc();
    const c = stockCompute(rows);
    sum.textContent = '';
    const tile = (l, v, cls) => el('div', { class: 'al-tile' + (cls ? ' ' + cls : '') }, [el('div', { class: 'al-tile-l' }, l), el('div', { class: 'al-tile-v' }, v)]);
    sum.appendChild(tile('현재고 합계', fmt(c.now) + '개', c.now < 0 ? 'bad' : 'ok'));
    sum.appendChild(tile('입고 합계', fmt(c.tin) + '개'));
    sum.appendChild(tile('출고 합계', fmt(c.tout) + '개'));
    if (c.tadj) sum.appendChild(tile('조정', (c.tadj > 0 ? '+' : '') + fmt(c.tadj) + '개'));
    byItem.textContent = '';
    if (c.items.length) {
      const t = el('table', { class: 'v-table al-table st-sum' });
      t.appendChild(el('thead', {}, [el('tr', {}, ['품목', '입고', '출고', '조정', '현재고'].map((x) => el('th', {}, x)))]));
      const tb = el('tbody');
      for (const g of c.items) tb.appendChild(el('tr', {}, [el('td', {}, g.name), el('td', { class: 'num' }, fmt(g.inQ)), el('td', { class: 'num' }, fmt(g.outQ)), el('td', { class: 'num' }, g.adj ? (g.adj > 0 ? '+' : '') + fmt(g.adj) : '-'), el('td', { class: 'num st-now' + (g.now < 0 ? ' neg' : '') }, fmt(g.now))]));
      tb.appendChild(el('tr', { class: 'al-total' }, [el('td', {}, '합계'), el('td', { class: 'num' }, fmt(c.tin)), el('td', { class: 'num' }, fmt(c.tout)), el('td', { class: 'num' }, c.tadj ? (c.tadj > 0 ? '+' : '') + fmt(c.tadj) : '-'), el('td', { class: 'num st-now' + (c.now < 0 ? ' neg' : '') }, fmt(c.now))]));
      t.appendChild(tb);
      byItem.appendChild(el('div', { class: 'v-table-wrap al-wrap' }, t));
    }
  }
  // 입출고 내역
  const ledger = el('div', { class: 'v-table-wrap al-wrap st-ledger' });
  wrap.appendChild(el('div', { class: 'st-sub' }, '입·출고 내역'));
  wrap.appendChild(ledger);
  const t = el('table', { class: 'v-table al-table' });
  t.appendChild(el('thead', {}, [el('tr', {}, [h ? '' : null, '날짜', '구분', '품목', '수량', '거래처·채널', '메모'].filter((x) => x !== null).map((x) => el('th', {}, x)))]));
  const tb = el('tbody');
  t.appendChild(tb); ledger.appendChild(t);
  if (!rows.length) tb.appendChild(el('tr', {}, [el('td', { colspan: h ? '7' : '6', class: 'st-empty' }, h ? '아직 내역이 없어요. 아래 “+ 줄 추가”로 입고부터 적어 주세요.' : '아직 내역이 없어요.')]));
  for (const r of rows) {
    if (!h) {
      tb.appendChild(el('tr', {}, [el('td', {}, String(r.d || '')), el('td', {}, String(r.type || '')), el('td', {}, String(r.name || '')), el('td', { class: 'num' }, fmt(toNum(r.qty))), el('td', {}, String(r.who || '')), el('td', {}, String(r.memo || ''))]));
      continue;
    }
    const cell = (key, ctl) => {
      ctl.classList.add('st-in', 'st-' + key);
      ctl.setAttribute('aria-label', key);
      ctl.addEventListener('click', (e) => e.stopPropagation());
      ctl.addEventListener('focus', () => h.focus());
      const orig = { v: ctl.value };
      const read = () => key === 'qty' ? String(toNum(ctl.value)) : ctl.value.trim();
      ctl.addEventListener('input', () => { r[key] = read(); paintSum(); });
      const done = () => {
        const nv = read();
        if (key === 'qty') ctl.value = fmt(toNum(nv));
        if (nv !== (key === 'qty' ? String(toNum(orig.v)) : String(orig.v).trim())) { const ov = orig.v; orig.v = nv; h.saveRow(r.id, key, key === 'qty' ? String(toNum(ov)) : String(ov).trim(), nv); }
        else h.blur();
      };
      if (ctl.tagName === 'SELECT') ctl.addEventListener('change', () => { r[key] = read(); paintSum(); h.focus(); done(); });
      ctl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ctl.tagName !== 'SELECT') { e.preventDefault(); ctl.blur(); } });
      ctl.addEventListener('blur', done);
      return el('td', { class: key === 'qty' ? 'num' : null }, ctl);
    };
    const sel = el('select', {});
    for (const ty of STOCK_TYPES) { const o = el('option', { value: ty }, ty); if ((r.type || '입고') === ty) o.selected = true; sel.appendChild(o); }
    const inp = (v, attrs) => { const i = el('input', Object.assign({ type: 'text', autocomplete: 'off' }, attrs || {})); i.value = v == null ? '' : String(v); return i; };
    const del = el('button', { class: 'ebtn dbtn st-del', type: 'button', 'aria-label': '이 줄 삭제' }, [iconEl('trash')]);
    del.addEventListener('click', (e) => { e.stopPropagation(); h.delRow(r.id, r, del); });
    tb.appendChild(el('tr', {}, [
      el('td', { class: 'st-del-td' }, del),
      cell('d', inp(r.d, { type: 'date' })),
      cell('type', sel),
      cell('name', inp(r.name, { placeholder: '품목' })),
      cell('qty', inp(fmt(toNum(r.qty)), { inputmode: 'numeric' })),
      cell('who', inp(r.who, { placeholder: dl ? '배분 항목 선택/입력' : '거래처·채널', list: dl ? 'st-alloc-names' : null })),
      cell('memo', inp(r.memo, { placeholder: '메모' })),
    ]));
  }
  if (h) {
    const add = el('button', { class: 'btn btn-ghost st-add', type: 'button' }, '+ 줄 추가');
    add.addEventListener('click', (e) => { e.stopPropagation(); h.addRow(add); });
    wrap.appendChild(add);
  }
  paintSum();
  return wrap;
}

/* ---- 일정 달력 (kind: 'calendar') ------------------------------
   rows: [{ id, d:'YYYY-MM-DD', end?:'YYYY-MM-DD', t, cat }]
   월별 달력(기간 일정은 매일 표시) + 날짜순 목록. 편집 모드: 목록에서 바로 수정·추가·삭제 */
export const CAL_CATS = ['생산·출고', '오픈·행정', '시딩', '콘텐츠', '판매', '마케팅', '기타'];
const CAL_CLASS = { '생산·출고': 'c1', '오픈·행정': 'c2', '시딩': 'c3', '콘텐츠': 'c4', '판매': 'c5', '마케팅': 'c6', '기타': 'c7' };
const isoOk = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const dParse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const dIso = (dt) => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
const WD = ['일', '월', '화', '수', '목', '금', '토'];
function mdLabel(s) { if (!isoOk(s)) return String(s || ''); const d = dParse(s); return (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')'; }
export function calToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => [r.d, r.end || '', r.cat || '', r.t || ''].join('\t')).join('\n');
}
function valCalendar(item, h) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).filter((r) => r && typeof r === 'object');
  const sorted = rows.slice().sort((a, b) => String(a.d).localeCompare(String(b.d)) || String(a.end || a.d).localeCompare(String(b.end || b.d)));
  const wrap = el('div', { class: 'cal' });
  // 범례
  const legend = el('div', { class: 'cal-legend' });
  for (const c of CAL_CATS) if (rows.some((r) => (r.cat || '기타') === c)) legend.appendChild(el('span', { class: 'cal-chip ' + CAL_CLASS[c] }, c));
  wrap.appendChild(legend);
  // 날짜별 일정 모음
  const byDay = new Map();
  let minD = null, maxD = null;
  for (const r of sorted) {
    if (!isoOk(r.d)) continue;
    const s = dParse(r.d); const e = isoOk(r.end) && r.end >= r.d ? dParse(r.end) : s;
    if (!minD || s < minD) minD = s; if (!maxD || e > maxD) maxD = e;
    for (let x = new Date(s); x <= e; x.setDate(x.getDate() + 1)) {
      const k = dIso(x); if (!byDay.has(k)) byDay.set(k, []);
      byDay.get(k).push({ r, first: dIso(x) === r.d, last: dIso(x) === dIso(e), multi: e > s });
    }
  }
  const today = dIso(new Date());
  if (minD) {
    for (let m = new Date(minD.getFullYear(), minD.getMonth(), 1); m <= maxD; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const box = el('div', { class: 'cal-month' });
      box.appendChild(el('div', { class: 'cal-mtitle' }, m.getFullYear() + '년 ' + (m.getMonth() + 1) + '월'));
      const grid = el('div', { class: 'cal-grid' });
      for (const w of WD) grid.appendChild(el('div', { class: 'cal-wd' + (w === '일' ? ' sun' : w === '토' ? ' sat' : '') }, w));
      for (let i = 0; i < m.getDay(); i++) grid.appendChild(el('div', { class: 'cal-cell empty' }));
      const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const dt = new Date(m.getFullYear(), m.getMonth(), d); const k = dIso(dt);
        const evs = byDay.get(k) || [];
        const cell = el('div', { class: 'cal-cell' + (k === today ? ' today' : '') + (dt.getDay() === 0 ? ' sun' : dt.getDay() === 6 ? ' sat' : '') + (evs.length ? ' has' : '') });
        cell.appendChild(el('div', { class: 'cal-dn' }, String(d)));
        for (const ev of evs) {
          const cls = 'cal-ev ' + (CAL_CLASS[ev.r.cat] || 'c7') + (ev.multi ? ' multi' : '') + (ev.multi && !ev.first ? ' cont' : '');
          cell.appendChild(el('div', { class: cls, title: (ev.r.end && ev.r.end !== ev.r.d ? mdLabel(ev.r.d) + '~' + mdLabel(ev.r.end) + ' ' : mdLabel(ev.r.d) + ' ') + (ev.r.t || '') }, String(ev.r.t || '')));
        }
        grid.appendChild(cell);
      }
      box.appendChild(grid);
      wrap.appendChild(box);
    }
  } else wrap.appendChild(el('div', { class: 'empty' }, '날짜가 있는 일정이 없어요.'));
  // 목록 (편집 모드: 바로 수정)
  wrap.appendChild(el('div', { class: 'st-sub' }, '일정 목록'));
  const t = el('table', { class: 'v-table al-table cal-list' });
  t.appendChild(el('thead', {}, [el('tr', {}, [h ? '' : null, '시작', '끝(기간일 때)', '분류', '내용'].filter((x) => x !== null).map((x) => el('th', {}, x)))]));
  const tb = el('tbody');
  for (const r of sorted) {
    if (!h) {
      tb.appendChild(el('tr', { class: r.d < today && (r.end || r.d) < today ? 'past' : '' }, [el('td', {}, mdLabel(r.d)), el('td', {}, r.end ? mdLabel(r.end) : ''), el('td', {}, el('span', { class: 'cal-chip ' + (CAL_CLASS[r.cat] || 'c7') }, r.cat || '기타')), el('td', {}, String(r.t || ''))]));
      continue;
    }
    const cell = (key, ctl) => {
      ctl.classList.add('st-in', 'cal-' + key);
      ctl.setAttribute('aria-label', '일정 ' + key);
      ctl.addEventListener('click', (e) => e.stopPropagation());
      ctl.addEventListener('focus', () => h.focus());
      const orig = { v: ctl.value };
      const done = () => { const nv = ctl.value.trim(); if (nv !== String(orig.v).trim()) { const ov = orig.v; orig.v = nv; h.saveRow(r.id, key, String(ov).trim(), nv); } else h.blur(); };
      if (ctl.tagName === 'SELECT') ctl.addEventListener('change', () => { h.focus(); done(); });
      else { ctl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ctl.blur(); } }); ctl.addEventListener('blur', done); }
      if (ctl.tagName === 'SELECT') ctl.addEventListener('blur', () => h.blur());
      return el('td', {}, ctl);
    };
    const inp = (v, attrs) => { const i = el('input', Object.assign({ type: 'text', autocomplete: 'off' }, attrs || {})); i.value = v == null ? '' : String(v); return i; };
    const sel = el('select', {});
    for (const c of CAL_CATS) { const o = el('option', { value: c }, c); if ((r.cat || '기타') === c) o.selected = true; sel.appendChild(o); }
    const del = el('button', { class: 'ebtn dbtn st-del', type: 'button', 'aria-label': '일정 삭제' }, [iconEl('trash')]);
    del.addEventListener('click', (e) => { e.stopPropagation(); h.delRow(r.id, r, del); });
    tb.appendChild(el('tr', {}, [el('td', { class: 'st-del-td' }, del), cell('d', inp(r.d, { type: 'date' })), cell('end', inp(r.end, { type: 'date' })), cell('cat', sel), cell('t', inp(r.t, { placeholder: '일정 내용' }))]));
  }
  t.appendChild(tb);
  wrap.appendChild(el('div', { class: 'v-table-wrap al-wrap st-ledger' }, t));
  if (h) {
    const add = el('button', { class: 'btn btn-ghost st-add', type: 'button' }, '+ 일정 추가');
    add.addEventListener('click', (e) => { e.stopPropagation(); h.addRow(add); });
    wrap.appendChild(add);
  }
  return wrap;
}

/* ---- 캐릭터 후보 보드 (kind: 'chars') ---------------------------
   rows: [{ id, name, by, date:'YYYY-MM-DD', round, status, desc, img:'data:image/...', link }]
   라운드(제안 묶음)별 카드 갤러리 · 상태 필터 · 카드 누르면 크게 보기 · 편집 모드: 수정·추가 */
export const CHAR_STATUS = ['확정', '잠정 확정', '유력', '검토 중', '보류', '지난 후보'];
const CHAR_CLASS = { '확정': 'c3', '잠정 확정': 'c2', '유력': 'c5', '검토 중': 'c6', '보류': 'c7', '지난 후보': 'c7' };
let charFilter = '전체';
export function charsToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => [r.date || '', r.round || '', r.name || '', r.by || '', r.status || '', r.desc || '', r.link || ''].join('\t')).join('\n');
}
function charImg(r, cls) {
  const src = typeof r.img === 'string' && /^data:image\/(png|jpe?g|webp|gif);base64,/.test(r.img) ? r.img : null;
  if (src) return el('img', { class: cls, src, alt: String(r.name || '캐릭터 후보'), loading: 'lazy', decoding: 'async' });
  return el('div', { class: cls + ' ch-noimg' }, String(r.name || '?').slice(0, 2));
}
function openCharView(r, h) {
  const old = document.querySelector('.ch-view'); if (old) old.remove();
  const close = () => { ov.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  const meta = [r.by, mdLabel(r.date), r.round].filter(Boolean).join(' · ');
  const link = safeUrl(r.link);
  const acts = el('div', { class: 'ch-view-acts' }, [
    link ? el('a', { class: 'btn btn-ghost', href: link, target: '_blank', rel: 'noopener noreferrer' }, '원본 보기') : null,
    h ? (() => { const b = el('button', { class: 'btn btn-primary', type: 'button' }, '수정'); b.addEventListener('click', () => { close(); h.edit(r); }); return b; })() : null,
    (() => { const b = el('button', { class: 'btn btn-ghost', type: 'button' }, '닫기'); b.addEventListener('click', close); return b; })(),
  ]);
  const panel = el('div', { class: 'ch-view-panel', role: 'dialog', 'aria-label': String(r.name || '캐릭터 후보') }, [
    charImg(r, 'ch-view-img'),
    el('div', { class: 'ch-view-text' }, [
      el('div', { class: 'ch-view-name' }, [String(r.name || ''), ' ', el('span', { class: 'cal-chip ' + (CHAR_CLASS[r.status] || 'c6') }, r.status || '검토 중')]),
      meta ? el('div', { class: 'ch-meta' }, meta) : null,
      r.desc ? el('div', { class: 'ch-view-desc' }, String(r.desc)) : null,
    ]),
    acts,
  ]);
  const ov = el('div', { class: 'modal-overlay ch-view' }, [panel]);
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  document.addEventListener('keydown', onKey, true);
  document.body.appendChild(ov);
}
function valChars(item, h) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).filter((r) => r && typeof r === 'object');
  const wrap = el('div', { class: 'chars' });
  // 상태별 개수 + 필터
  const counts = { '전체': rows.length };
  for (const r of rows) { const s = r.status || '검토 중'; counts[s] = (counts[s] || 0) + 1; }
  const opts = ['전체'].concat(CHAR_STATUS.filter((s) => counts[s]));
  if (!opts.includes(charFilter)) charFilter = '전체';
  const bar = el('div', { class: 'ch-filter', role: 'tablist' });
  const gallery = el('div', { class: 'ch-gallery' });
  const draw = () => {
    gallery.textContent = '';
    for (const b of bar.children) b.classList.toggle('on', b.dataset.s === charFilter);
    const list = rows.filter((r) => charFilter === '전체' || (r.status || '검토 중') === charFilter)
      .slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    // 라운드별 묶음(최근 라운드 먼저)
    const groups = new Map();
    for (const r of list) { const k = r.round || '기타'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); }
    if (!list.length) gallery.appendChild(el('div', { class: 'empty' }, h ? '아직 후보가 없어요. 아래 + 후보 추가로 넣어 주세요.' : '해당하는 후보가 없어요.'));
    for (const [round, rs] of groups) {
      gallery.appendChild(el('div', { class: 'ch-round' }, [round, el('span', { class: 'ch-round-n' }, rs.length + '안')]));
      const grid = el('div', { class: 'ch-grid' });
      for (const r of rs) {
        const card = el('button', { class: 'ch-card' + ((r.status === '지난 후보' || r.status === '보류') ? ' dim' : ''), type: 'button', 'aria-label': String(r.name || '') + ' 크게 보기' }, [
          charImg(r, 'ch-thumb'),
          el('span', { class: 'cal-chip ch-st ' + (CHAR_CLASS[r.status] || 'c6') }, r.status || '검토 중'),
          el('span', { class: 'ch-name' }, String(r.name || '')),
          el('span', { class: 'ch-meta' }, [r.by, mdLabel(r.date)].filter(Boolean).join(' · ')),
          r.desc ? el('span', { class: 'ch-desc' }, String(r.desc)) : null,
        ]);
        card.addEventListener('click', (e) => { e.stopPropagation(); openCharView(r, h); });
        grid.appendChild(card);
      }
      gallery.appendChild(grid);
    }
  };
  for (const s of opts) {
    const b = el('button', { class: 'ch-fbtn', type: 'button', dataset: { s } }, [s, el('span', { class: 'ch-fn' }, String(counts[s] || 0))]);
    b.addEventListener('click', (e) => { e.stopPropagation(); charFilter = s; draw(); });
    bar.appendChild(b);
  }
  wrap.appendChild(bar);
  wrap.appendChild(gallery);
  draw();
  if (h) {
    const add = el('button', { class: 'btn btn-ghost st-add', type: 'button' }, '+ 후보 추가');
    add.addEventListener('click', (e) => { e.stopPropagation(); h.add(); });
    wrap.appendChild(add);
  }
  return wrap;
}

/* ---- 계정 목록 (kind: 'accounts') ------------------------------
   rows: [{ id, name, handle, email, status, url, url2, url2Label, note }]
   · 비밀번호·인증번호 등 보안 정보는 넣지 않는다 (아이디·URL·상태만)
   · 값 줄을 누르면 그 값만 복사 · 주소는 바로 열기 버튼
   · 편집 모드: 계정 추가·수정·삭제 (창에서) */
const ACCT_STATUS_CLASS = (s) => /완료|승인|운영|사용/.test(String(s)) ? 'c3' : /대기|확인|심사/.test(String(s)) ? 'c5' : 'c6';
export function accountsToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => [
    String(r.name || ''), String(r.handle || ''), String(r.email || ''), String(r.status || ''),
    String(r.url || ''), String(r.url2 || ''), String(r.note || ''),
  ].join('\t')).join('\n');
}
function valAccounts(item, h, copy) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).filter((r) => r && typeof r === 'object');
  const wrap = el('div', { class: 'acct-list' });
  if (!rows.length) wrap.appendChild(el('div', { class: 'empty' }, h ? '아직 계정이 없어요. 아래 + 계정 추가로 넣어 주세요.' : '등록된 계정이 없어요.'));
  for (const r of rows) {
    const card = el('div', { class: 'acct' });
    const head = el('div', { class: 'acct-head' }, [
      el('span', { class: 'acct-name' }, String(r.name || '')),
      r.status ? el('span', { class: 'cal-chip ' + ACCT_STATUS_CLASS(r.status) }, String(r.status)) : null,
    ]);
    if (h) {
      const b = el('button', { class: 'ebtn', type: 'button', 'aria-label': String(r.name || '') + ' 계정 수정' }, [iconEl('pencil')]);
      b.addEventListener('click', (e) => { e.stopPropagation(); h.edit(r); });
      head.appendChild(b);
    }
    card.appendChild(head);
    const grid = el('div', { class: 'acct-grid' });
    const kv = (k, v, cp) => {
      if (!v) return;
      const line = el('div', { class: 'acct-kv' + (cp ? ' copyable' : ''), title: cp ? '눌러서 복사' : null, role: cp ? 'button' : null, tabindex: cp ? '0' : null }, [
        el('span', { class: 'acct-k' }, k),
        el('span', { class: 'acct-v' }, String(v)),
      ]);
      if (cp) {
        const doCopy = (e) => { e.stopPropagation(); if (typeof copy === 'function') copy(String(v), k); };
        line.addEventListener('click', doCopy);
        line.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); doCopy(e); } });
      }
      grid.appendChild(line);
    };
    kv('아이디', r.handle, true);
    kv('이메일', r.email, true);
    kv('주소', r.url, true);
    kv('보조 주소', r.url2, true);
    kv('비고', r.note, false);
    if (grid.childNodes.length) card.appendChild(grid);
    const acts = [];
    const u = safeUrl(r.url);
    const u2 = safeUrl(r.url2);
    if (u) {
      const def = channelOfItem({ url: u, label: r.name });
      const lbl = def ? (def.label + ' 열기') : '열기';
      acts.push(el('a', { class: 'btn btn-open', href: u, target: '_blank', rel: 'noopener noreferrer', title: u, 'aria-label': lbl + ' (새 창)' }, [def ? svgIcon(def.shapes) : svgIcon(ICON.link), lbl]));
    }
    if (u2) {
      const lbl = String(r.url2Label || '관리자센터') + ' 열기';
      acts.push(el('a', { class: 'btn btn-open', href: u2, target: '_blank', rel: 'noopener noreferrer', title: u2, 'aria-label': lbl + ' (새 창)' }, [svgIcon(ICON.link), lbl]));
    }
    if (acts.length) card.appendChild(el('div', { class: 'acct-acts' }, acts));
    wrap.appendChild(card);
  }
  if (h) {
    const add = el('button', { class: 'btn btn-ghost tg-add', type: 'button' }, '+ 계정 추가');
    add.addEventListener('click', (e) => { e.stopPropagation(); h.add(); });
    wrap.appendChild(add);
  }
  return wrap;
}

/* ---- 입점 목표 채널 보드 (kind: 'targets') ---------------------
   rows: [{ id, name, status, need, when, link }]
   · 상태(준비중·심사중·입점완료·보류)별 필터 · 필요 조건·예정 시점 추적
   · 편집 모드: 채널 추가·수정·삭제 (창에서) */
export const TARGET_STATUS = ['준비중', '심사중', '입점완료', '보류'];
const TARGET_CLASS = { '준비중': 'c5', '심사중': 'c6', '입점완료': 'c3', '보류': 'c7' };
let targetFilter = '전체';
export function targetsToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((r) => [
    String(r.name || ''), String(r.status || ''), String(r.when || ''), String(r.need || ''), String(r.link || ''),
  ].join('\t')).join('\n');
}
function valTargets(item, h) {
  const rows = (Array.isArray(item.rows) ? item.rows : []).filter((r) => r && typeof r === 'object');
  const wrap = el('div', { class: 'targets' });
  const counts = { '전체': rows.length };
  for (const r of rows) { const s = r.status || '준비중'; counts[s] = (counts[s] || 0) + 1; }
  const opts = ['전체'].concat(TARGET_STATUS.filter((s) => counts[s]));
  for (const s of Object.keys(counts)) { if (s !== '전체' && !opts.includes(s)) opts.push(s); }
  if (!opts.includes(targetFilter)) targetFilter = '전체';
  const bar = el('div', { class: 'ch-filter', role: 'tablist' });
  const list = el('div', { class: 'tg-list' });
  const draw = () => {
    list.textContent = '';
    for (const b of bar.children) b.classList.toggle('on', b.dataset.s === targetFilter);
    const shown = rows.filter((r) => targetFilter === '전체' || (r.status || '준비중') === targetFilter);
    if (!shown.length) list.appendChild(el('div', { class: 'empty' }, h ? '아직 목표 채널이 없어요. 아래 + 채널 추가로 넣어 주세요.' : '해당하는 목표 채널이 없어요.'));
    for (const r of shown) {
      const card = el('div', { class: 'tg-card' });
      const head = el('div', { class: 'tg-head' }, [
        el('span', { class: 'tg-name' }, String(r.name || '')),
        el('span', { class: 'cal-chip ' + (TARGET_CLASS[r.status] || 'c6') }, String(r.status || '준비중')),
      ]);
      if (h) {
        const b = el('button', { class: 'ebtn', type: 'button', 'aria-label': String(r.name || '') + ' 수정' }, [iconEl('pencil')]);
        b.addEventListener('click', (e) => { e.stopPropagation(); h.edit(r); });
        head.appendChild(b);
      }
      card.appendChild(head);
      const kv = (k, v) => {
        if (!v) return;
        card.appendChild(el('div', { class: 'tg-kv' }, [
          el('div', { class: 'tg-k' }, k),
          el('div', { class: 'tg-v' }, String(v)),
        ]));
      };
      kv('필요 조건', r.need);
      kv('예정 시점', r.when);
      const u = safeUrl(r.link);
      if (u) {
        const def = channelOfItem({ url: u, label: r.name });
        const lbl = def ? (def.label + ' 열기') : '열기';
        card.appendChild(el('div', { class: 'tg-acts' }, [
          el('a', { class: 'btn btn-open', href: u, target: '_blank', rel: 'noopener noreferrer', title: u, 'aria-label': lbl + ' (새 창)' }, [def ? svgIcon(def.shapes) : svgIcon(ICON.link), lbl]),
        ]));
      }
      list.appendChild(card);
    }
  };
  for (const s of opts) {
    const b = el('button', { class: 'ch-fbtn', type: 'button', dataset: { s } }, [s, el('span', { class: 'ch-fn' }, String(counts[s] || 0))]);
    b.addEventListener('click', (e) => { e.stopPropagation(); targetFilter = s; draw(); });
    bar.appendChild(b);
  }
  wrap.appendChild(bar);
  wrap.appendChild(list);
  draw();
  if (h) {
    const add = el('button', { class: 'btn btn-ghost tg-add', type: 'button' }, '+ 채널 추가');
    add.addEventListener('click', (e) => { e.stopPropagation(); h.add(); });
    wrap.appendChild(add);
  }
  return wrap;
}
/* ---- 업체별 블록 (kind: 'vendors') ---------------------------
   rows: [{ name, desc, status, qty, cost, costNote, period, details:[[k,v]], note }]
   수량·비용·기간을 큰 글씨로 한눈에, 나머지는 아래 작은 줄로 */
export const VENDOR_KEYS = [
  ['name', '업체'], ['desc', '내용'], ['status', '상태'], ['qty', '수량'],
  ['cost', '비용'], ['costNote', '비용 내역'], ['period', '기간'], ['note', '메모'],
];
export function vendorsToText(rows) {
  return (Array.isArray(rows) ? rows : []).map((v) => {
    const lines = [];
    for (const [k, ko] of VENDOR_KEYS) {
      if (k === 'note') continue;
      if (v && v[k]) lines.push(ko + ': ' + v[k]);
    }
    for (const d of (v && Array.isArray(v.details) ? v.details : [])) lines.push(String(d[0]) + ': ' + String(d[1] || ''));
    if (v && v.note) lines.push('메모: ' + v.note);
    return lines.join('\n');
  }).join('\n\n');
}
export function vendorsFromText(t) {
  const blocks = String(t || '').split(/\r?\n\s*\r?\n/).map((b) => b.trim()).filter(Boolean);
  const byKo = {}; for (const [k, ko] of VENDOR_KEYS) byKo[ko] = k;
  return blocks.map((b) => {
    const v = { details: [] };
    for (const raw of b.split(/\r?\n/)) {
      const line = raw.trim(); if (!line) continue;
      const i = line.indexOf(':');
      if (i === -1) { v.desc = v.desc ? v.desc + ' ' + line : line; continue; }
      const key = line.slice(0, i).trim(); const val = line.slice(i + 1).trim();
      if (byKo[key]) v[byKo[key]] = val; else v.details.push([key, val]);
    }
    if (!v.details.length) delete v.details;
    return v;
  }).filter((v) => v.name);
}
const VSTATUS_CLASS = (s) => /확정|완료|승인 완료/.test(s) ? 'good' : /대기|확인|승인 전|보류/.test(s) ? 'warn' : 'muted';
function valVendors(item) {
  const rows = Array.isArray(item.rows) ? item.rows : [];
  const grid = el('div', { class: 'vendors' });
  for (const v of rows) {
    if (!v || typeof v !== 'object') continue;
    const isTotal = /합계|총계/.test(String(v.name || ''));
    const stat = (lbl, val, sub) => el('div', { class: 'vd-stat' }, [
      el('div', { class: 'vd-stat-l' }, lbl),
      el('div', { class: 'vd-stat-v' }, String(val || '—')),
      sub ? el('div', { class: 'vd-stat-s' }, String(sub)) : null,
    ]);
    const block = el('div', { class: 'vd' + (isTotal ? ' vd-total' : '') }, [
      el('div', { class: 'vd-head' }, [
        el('div', { class: 'vd-name' }, String(v.name || '')),
        v.status ? el('span', { class: 'tag ' + VSTATUS_CLASS(String(v.status)) }, String(v.status)) : null,
      ]),
      v.desc ? el('div', { class: 'vd-desc' }, String(v.desc)) : null,
      el('div', { class: 'vd-stats' }, [
        stat('수량', v.qty),
        stat('비용', v.cost, v.costNote),
        stat('기간', v.period),
      ]),
    ]);
    const det = Array.isArray(v.details) ? v.details : [];
    if (det.length) {
      const dl = el('div', { class: 'vd-dets' });
      for (const d of det) dl.appendChild(el('div', { class: 'vd-det' }, [el('span', { class: 'vd-det-k' }, String(d[0] || '')), el('span', { class: 'vd-det-v' }, String(d[1] || ''))]));
      block.appendChild(dl);
    }
    if (v.note) block.appendChild(el('div', { class: 'vd-note' }, String(v.note)));
    grid.appendChild(block);
  }
  if (!grid.childNodes.length) grid.appendChild(el('div', { class: 'empty' }, '업체가 없어요.'));
  return grid;
}

function valTable(item) {
  const cols = Array.isArray(item.columns) ? item.columns : [];
  const rows = Array.isArray(item.rows) ? item.rows : [];
  const table = el('table', { class: 'v-table' });
  if (cols.length) {
    const thead = el('thead');
    const tr = el('tr');
    for (const c of cols) tr.appendChild(el('th', {}, String(c)));
    thead.appendChild(tr);
    table.appendChild(thead);
  }
  const tbody = el('tbody');
  for (const r of rows) {
    const tr = el('tr');
    const cells = Array.isArray(r) ? r : [r];
    for (const c of cells) tr.appendChild(el('td', {}, String(c)));
    tbody.appendChild(tr);
  }
  table.appendChild(tbody);
  // 긴 표는 로컬 세로 스크롤 영역(스티키 헤딩) · 키보드 스크롤 가능하게 tabindex
  return el('div', {
    class: 'v-table-wrap', tabindex: '0', role: 'region',
    'aria-label': (item.label ? item.label + ' ' : '') + '표',
  }, table);
}

function valList(item) {
  const ul = el('ul', { class: 'v-list' });
  for (const r of (Array.isArray(item.rows) ? item.rows : [])) {
    ul.appendChild(el('li', {}, String(r)));
  }
  return ul;
}

function valTimeline(item) {
  const wrap = el('div', { class: 'v-timeline' });
  for (const r of (Array.isArray(item.rows) ? item.rows : [])) {
    const cells = Array.isArray(r) ? r : [r];
    const row = el('div', { class: 'v-tl-row' }, [
      el('span', { class: 'v-tl-dot', 'aria-hidden': 'true' }),
      el('div', { class: 'v-tl-date' }, String(cells[0] == null ? '' : cells[0])),
      el('div', { class: 'v-tl-text' }, String(cells[1] == null ? '' : cells[1])),
    ]);
    wrap.appendChild(row);
  }
  return wrap;
}

function iconEl(name) {
  const defs = name === 'check'
    ? [['polyline', { points: '20 6 9 17 4 12' }]]
    : name === 'pencil'
    ? [['path', { d: 'M12 20h9' }],
       ['path', { d: 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z' }]]
    : name === 'trash'
    ? [['polyline', { points: '3 6 5 6 21 6' }],
       ['path', { d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' }],
       ['path', { d: 'M10 11v6' }], ['path', { d: 'M14 11v6' }],
       ['path', { d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }]]
    : [['rect', { x: '9', y: '9', width: '13', height: '13', rx: '2' }],
       ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }]];
  const wrap = document.createElement('span');
  wrap.className = 'cb-icon';
  wrap.appendChild(svgIcon(defs));
  return wrap;
}

// 조용한 복사 버튼 — 아이콘 + 라벨, 복사하면 체크로 잠깐 바뀜(토스트와 별개)
function copyBtn(item, copy) {
  const label = el('span', { class: 'cb-label' }, '복사');
  const btn = el('button', { class: 'cbtn', type: 'button', 'aria-label': '복사' }, [iconEl('copy'), label]);
  let tmr;
  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    await copy(copyTextOf(item), item.label || '');
    btn.classList.add('done');
    label.textContent = '복사됨';
    btn.replaceChild(iconEl('check'), btn.firstChild);
    clearTimeout(tmr);
    tmr = setTimeout(() => {
      btn.classList.remove('done');
      label.textContent = '복사';
      btn.replaceChild(iconEl('copy'), btn.firstChild);
    }, 1400);
  });
  return btn;
}

// 연필(수정) 버튼 — onEdit 가 있을 때만(=private 모드). 클릭 전파 중단(카드 복사 방지)
function editBtn(onEdit, aria) {
  const b = el('button', { class: 'ebtn', type: 'button', 'aria-label': aria || '수정' }, [iconEl('pencil')]);
  b.addEventListener('click', (e) => { e.stopPropagation(); onEdit(b); }); // 앵커·포커스 복원용 버튼 전달
  return b;
}

// 휴지통(삭제) 버튼 — onDelete 가 있을 때만(=private 모드). 클릭 전파 중단(카드 복사 방지)
function delBtn(onDelete, aria) {
  const b = el('button', { class: 'ebtn dbtn', type: 'button', 'aria-label': aria || '삭제' }, [iconEl('trash')]);
  b.addEventListener('click', (e) => { e.stopPropagation(); onDelete(b); });
  return b;
}

function valueBlock(item, copy, onQty) {
  switch (item.kind) {
    case 'link': return valLink(item);
    case 'number': return valNumber(item);
    case 'long': return valLong(item);
    case 'table': return valTable(item);
    case 'vendors': return valVendors(item);
    case 'alloc': return valAlloc(item, onQty);
    case 'stock': return valStock(item, onQty);
    case 'calendar': return valCalendar(item, onQty);
    case 'chars': return valChars(item, onQty);
    case 'accounts': return valAccounts(item, onQty, copy);
    case 'targets': return valTargets(item, onQty);
    case 'list': return valList(item);
    case 'timeline': return valTimeline(item);
    case 'text':
    default: return valText(item);
  }
}

/**
 * 카드 본문 아래에 붙는 채널 바로가기 버튼들.
 * 셀룰 기준 — (a) 카드 라벨이 채널을 가리키는 경우(예: '인스타그램'),
 * (b) 본문 줄이 채널 이름으로 시작하는 경우(예: '· 스레드 @pochua_official: …').
 * 해설(메모)만으로는 붙이지 않아 카드가 지저분해지지 않는다.
 * · 자기 자신의 링크는 제외 · 주소가 없으면 '아직 등록되지 않음' 안내 버튼(블로그만)
 */
function channelChips(item, channels, onMissing) {
  if (!Array.isArray(channels) || !channels.length) return [];
  const lines = bodyLines(item);
  if (!lines.length) return [];
  const own = channelOfItem(item);
  const ownKey = own ? own.key : '';
  const isChannelCard = lines.some((l) => CHANNEL_DEFS.some((d) => lineRe(d).test(l)));
  const out = [];
  for (const ch of channels) {
    if (ch.key === ownKey) continue;
    const def = CHANNEL_DEFS.find((d) => d.key === ch.key);
    if (!def) continue;
    const lre = labelRe(def);
    const sre = lineRe(def);
    const mentioned = lines.some((l) => sre.test(l))
      || (isChannelCard && lre.test(String(item.note || '')));
    if (!mentioned) continue;
    if (ch.href) {
      const a = el('a', {
        class: 'btn btn-open',
        href: ch.href,
        target: '_blank',
        rel: 'noopener noreferrer',
        title: ch.href,
        'aria-label': ch.action + ' (새 창)',
      }, [svgIcon(ch.shapes), ch.action]);
      out.push(a);
    } else if (ch.key === 'blog') {
      const b = el('button', {
        class: 'btn btn-open is-off', type: 'button',
        title: '네이버 블로그 주소가 아직 등록되지 않았어요',
        'aria-label': '네이버 블로그 — 주소 미등록',
      }, [svgIcon(ch.shapes), '블로그']);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        if (typeof onMissing === 'function') onMissing('네이버 블로그 주소가 아직 등록되지 않았어요');
      });
      out.push(b);
    }
  }
  return out;
}

/** 항목 카드 — 탭/길게 누르면 복사(copy 콜백) · onEdit 있으면 연필 노출(private)
    channels: collectChannels(doc) 결과 · onMissing: 주소 미등록 안내(toast) */
export function itemCard(item, copy, onEdit, channels, onMissing, onDelete, onTag, secName, onQty) {
  const isTable = item.kind === 'table';
  const card = el('div', { class: 'ios-row' + (isTable ? ' ios-row--table' : ''), dataset: { kind: item.kind || 'text' } });

  // 머리: 왼쪽 라벨+배지, 우상단 연필(수정)+조용한 복사 아이콘
  const headLeft = el('div', { class: 'item-head-left' }, [
    secName ? el('span', { class: 'item-sec' }, String(secName)) : null,
    el('span', { class: 'item-label' }, String(item.label || '')),
    tagBadge(item.tag, onTag),
  ]);
  const headKids = [headLeft];
  if (onEdit) headKids.push(editBtn(onEdit, '항목 수정'));
  if (onDelete) headKids.push(delBtn(onDelete, '항목 삭제'));
  headKids.push(copyBtn(item, copy));
  card.appendChild(el('div', { class: 'item-head' + (onEdit ? ' has-edit' : '') }, headKids));
  const body = el('div', { class: 'item-body' }, [valueBlock(item, copy, onQty)]);
  card.appendChild(body);

  // 본문이 언급한 공식 채널 — 아이콘 클릭 한 번에 바로 열기
  const chips = channelChips(item, channels, onMissing);
  if (chips.length) card.appendChild(el('div', { class: 'v-link-btns channels' }, chips));

  let noteEl = null;
  if (item.note) {
    noteEl = el('div', { class: 'item-note' }, String(item.note));
    card.appendChild(noteEl);
  }

  // 긴 목록·표·일정·업체 블록은 기본 접힘(앞부분만) — 펼침 상태는 이 기기에 기억
  const nRows = Array.isArray(item.rows) ? item.rows.length : 0;
  const foldable = (item.kind === 'list' && nRows > 3) || (item.kind === 'timeline' && nRows > 3)
    || (item.kind === 'table' && nRows > 4) || (item.kind === 'vendors' && nRows > 1);
  if (foldable) {
    const key = 'pochua_wiki_open:' + (item.id || item.label || '');
    let open = false;
    try { open = localStorage.getItem(key) === '1'; } catch (e) { /* ignore */ }
    const unit = item.kind === 'vendors' ? '개 업체' : '줄';
    const tg = el('button', { class: 'v-long-toggle fold-toggle', type: 'button' });
    const apply = () => {
      body.classList.toggle('folded', !open);
      if (noteEl) noteEl.hidden = !open;
      tg.textContent = open ? '접기 ▴' : '펼치기 ▾ (전체 ' + nRows + unit + ')';
      tg.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    tg.addEventListener('click', (e) => {
      e.stopPropagation();
      open = !open;
      try { if (open) localStorage.setItem(key, '1'); else localStorage.removeItem(key); } catch (er) { /* ignore */ }
      apply();
      if (!open) { const r = card.getBoundingClientRect(); if (r.top < 0) card.scrollIntoView({ block: 'start' }); }
    });
    apply();
    card.insertBefore(tg, noteEl || null);
    if (noteEl) card.appendChild(noteEl);
  }

  // 카드 탭 → 복사 (버튼/링크/펼치기 제외) — 폰에서도 유지
  card.addEventListener('click', (e) => {
    const t = e.target;
    if (t.closest('.cbtn') || t.closest('.btn') || t.closest('a') || t.closest('.v-long-toggle')) return;
    if (window.getSelection && String(window.getSelection())) return;
    copy(copyTextOf(item), item.label || '');
  });

  return card;
}

/** KPI 줄 (brand.hero) · onEditFor(i) => handler|null */
export function kpiRow(hero, onEditFor) {
  const grid = el('div', { class: 'kpi-grid' });
  (Array.isArray(hero) ? hero : []).forEach((h, i) => {
    const tile = el('div', { class: 'kpi' }, [
      el('div', { class: 'kpi-lbl' }, String(h.label || '')),
      el('div', { class: 'kpi-val' }, String(h.value == null ? '' : h.value)),
      h.sub ? el('div', { class: 'kpi-sub' }, String(h.sub)) : null,
    ]);
    const handler = onEditFor && onEditFor(i);
    if (handler) tile.appendChild(editBtn(handler, 'KPI 수정'));
    grid.appendChild(tile);
  });
  return grid;
}

/** 확인 필요(asks) — due 오름차순, 지난 날짜(빨강) 위, 날짜 없음 맨 아래. 원본 보존 */
export function asksBlock(asks, now, onEditFor, asksDone, onReopenFor, onDeleteFor) {
  const outer = el('div', {});
  outer.appendChild(openAsksBlock(asks, now, onEditFor, onDeleteFor));
  const done = Array.isArray(asksDone) ? asksDone : [];
  if (done.length) {
    // 확인 완료 묶음 — 기본 접힘, 최근 완료가 위
    const det = el('details', { class: 'asks-done' });
    det.appendChild(el('summary', {}, '확인 완료 ' + done.length + '건'));
    const box = el('div', { class: 'asks' });
    for (const a of done.slice().reverse()) {
      const right = el('div', { class: 'ask-right' });
      if (a.doneAt) right.appendChild(el('span', { class: 'ask-dday muted' }, String(a.doneAt) + ' 완료'));
      const h = onReopenFor && a.id ? onReopenFor(a.id) : null;
      if (h) {
        const b = el('button', { class: 'btn btn-ghost ask-reopen', type: 'button', 'aria-label': '확인 필요로 되돌리기' }, '되돌리기');
        b.addEventListener('click', () => h(b));
        right.appendChild(b);
      }
      box.appendChild(el('div', { class: 'ask-row is-done' }, [
        el('div', { class: 'ask-left' }, [
          el('div', { class: 'ask-t' }, String(a.t || '')),
          a.who ? el('div', { class: 'ask-who' }, String(a.who)) : null,
        ]),
        right,
      ]));
    }
    det.appendChild(box);
    outer.appendChild(det);
  }
  return outer;
}

function openAsksBlock(asks, now, onEditFor, onDeleteFor) {
  const src = Array.isArray(asks) ? asks : [];
  const wrap = el('div', { class: 'asks' });
  if (!src.length) {
    wrap.appendChild(el('div', { class: 'empty' }, '확인이 필요한 항목이 없어요.'));
    return wrap;
  }
  const list = src
    .map((a, i) => ({ a, i, t: parseDueMs(a.due) }))
    .sort((x, y) => {
      const xn = x.t == null, yn = y.t == null;
      if (xn && yn) return x.i - y.i;   // 날짜 없음끼리는 원래 순서
      if (xn) return 1;                 // 날짜 없음 맨 뒤로
      if (yn) return -1;
      if (x.t !== y.t) return x.t - y.t; // due 오름차순 (지난 날짜가 위)
      return x.i - y.i;
    })
    .map((o) => o.a);
  for (const a of list) {
    const row = el('div', { class: 'ask-row' });
    const left = el('div', { class: 'ask-left' }, [
      el('div', { class: 'ask-t' }, String(a.t || '')),
      a.who ? el('div', { class: 'ask-who' }, String(a.who)) : null,
    ]);
    row.appendChild(left);
    const right = el('div', { class: 'ask-right' });
    const dd = ddayText(a.due, now);
    if (dd) right.appendChild(el('span', { class: 'ask-dday ' + dd.cls }, dd.label));
    const handler = onEditFor && a.id ? onEditFor(a.id) : null;
    if (handler) right.appendChild(editBtn(handler, '확인 필요 수정'));
    const dh = onDeleteFor && a.id ? onDeleteFor(a.id) : null;
    if (dh) right.appendChild(delBtn(dh, '확인 필요 삭제'));
    row.appendChild(right);
    wrap.appendChild(row);
  }
  return wrap;
}

function parseDueMs(due) {
  if (!due) return null;
  const d = new Date(String(due) + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

function ddayText(due, now) {
  if (!due) return null;
  const d = new Date(String(due) + 'T00:00:00');
  if (isNaN(d.getTime())) return null;
  const base = new Date(now || Date.now());
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const b = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate());
  const diff = Math.round((a - b) / 86400000);
  if (diff === 0) return { label: 'D-DAY', cls: 'warn' };
  if (diff > 0) return { label: 'D-' + diff, cls: diff <= 3 ? 'warn' : 'muted' };
  return { label: 'D+' + (-diff), cls: 'bad' };
}

/** 히스토리 — 최신순 카드 (d 내림차순, 동률이면 원래 순서 역순) */
export function historyBlock(history) {
  const src = Array.isArray(history) ? history.slice() : [];
  const list = src
    .map((h, i) => ({ h, i }))
    .sort((a, b) => {
      const da = String(a.h.d || '');
      const db = String(b.h.d || '');
      if (da === db) return b.i - a.i;
      return da < db ? 1 : -1;
    })
    .map((x) => x.h);
  const wrap = el('div', { class: 'history' });
  if (!list.length) {
    wrap.appendChild(el('div', { class: 'empty' }, '기록이 아직 없어요.'));
    return wrap;
  }
  for (const h of list) {
    wrap.appendChild(el('div', { class: 'hist-card' }, [
      el('div', { class: 'hist-top' }, [
        el('span', { class: 'hist-d' }, String(h.d || '')),
        h.by ? el('span', { class: 'hist-by' }, String(h.by)) : null,
      ]),
      el('div', { class: 'hist-t' }, String(h.t || '')),
      h.note ? el('div', { class: 'hist-note' }, String(h.note)) : null,
    ]));
  }
  return wrap;
}
