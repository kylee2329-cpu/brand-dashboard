/* ===========================================================
   render.js — 문서 스키마 → DOM (안전 렌더)
   · 문서 데이터는 절대 innerHTML 로 넣지 않는다(textContent / createElement 만)
   · 링크는 http/https 만 허용(safeUrl)
   · 7종 kind: text · link · number · long · table · list · timeline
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

const TAG_CLASS = { '확정': 'good', '확인필요': 'warn', '미정': 'muted' };

function tagBadge(tag) {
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
  // 복사는 카드 우상단 아이콘이 담당 — 여기엔 '열기'만
  const href = safeUrl(item.url);
  const wrap = el('div', { class: 'v-link' }, [
    el('div', { class: 'v-text' }, String(item.value == null ? '' : item.value)),
  ]);
  if (href) {
    const open = el('a', {
      class: 'btn btn-open',
      href,
      target: '_blank',
      rel: 'noopener noreferrer',
    }, '열기');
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

const SVG_NS = 'http://www.w3.org/2000/svg';
function iconEl(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const defs = name === 'check'
    ? [['polyline', { points: '20 6 9 17 4 12' }]]
    : name === 'pencil'
    ? [['path', { d: 'M12 20h9' }],
       ['path', { d: 'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z' }]]
    : [['rect', { x: '9', y: '9', width: '13', height: '13', rx: '2' }],
       ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }]];
  for (const [tag, attrs] of defs) {
    const n = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    svg.appendChild(n);
  }
  const wrap = document.createElement('span');
  wrap.className = 'cb-icon';
  wrap.appendChild(svg);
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

function valueBlock(item, copy) {
  switch (item.kind) {
    case 'link': return valLink(item);
    case 'number': return valNumber(item);
    case 'long': return valLong(item);
    case 'table': return valTable(item);
    case 'list': return valList(item);
    case 'timeline': return valTimeline(item);
    case 'text':
    default: return valText(item);
  }
}

/** 항목 카드 — 탭/길게 누르면 복사(copy 콜백) · onEdit 있으면 연필 노출(private) */
export function itemCard(item, copy, onEdit) {
  const isTable = item.kind === 'table';
  const card = el('div', { class: 'ios-row' + (isTable ? ' ios-row--table' : ''), dataset: { kind: item.kind || 'text' } });

  // 머리: 왼쪽 라벨+배지, 우상단 연필(수정)+조용한 복사 아이콘
  const headLeft = el('div', { class: 'item-head-left' }, [
    el('span', { class: 'item-label' }, String(item.label || '')),
    tagBadge(item.tag),
  ]);
  const headKids = [headLeft];
  if (onEdit) headKids.push(editBtn(onEdit, '항목 수정'));
  headKids.push(copyBtn(item, copy));
  card.appendChild(el('div', { class: 'item-head' + (onEdit ? ' has-edit' : '') }, headKids));
  card.appendChild(el('div', { class: 'item-body' }, [valueBlock(item, copy)]));
  if (item.note) {
    card.appendChild(el('div', { class: 'item-note' }, String(item.note)));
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
export function asksBlock(asks, now, onEditFor) {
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
