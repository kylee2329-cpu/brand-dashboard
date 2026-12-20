/* ===========================================================
   content-report.js — 포츄아 위키 「콘텐츠 보고서」 탭
   · 데이터: ./data/content-reports.json (reports 배열에 주차별 누적)
   · 회차(주차) 선택 · 핵심 KPI · 누적 추이 인터랙티브 SVG 차트 · 일간 상세
   · CSP: 인라인 스크립트·외부 라이브러리 없이 createElement / createElementNS 만 사용
   · 텍스트는 textContent 로만 들어간다 (데이터는 신뢰하지 않는 값으로 취급)
   =========================================================== */

import { el } from './render.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const WD = ['일', '월', '화', '수', '목', '금', '토'];

/* ---------- 작은 도우미 ---------- */
function svgEl(tag, attrs, children) {
  const node = document.createElementNS(SVG_NS, tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) { if (v != null) node.setAttribute(k, v); }
  if (children != null) {
    for (const c of (Array.isArray(children) ? children : [children])) {
      if (c == null) continue;
      node.appendChild((typeof c === 'string' || typeof c === 'number') ? document.createTextNode(String(c)) : c);
    }
  }
  return node;
}
const num = (v) => (v == null || v === '' || isNaN(Number(v))) ? null : Number(v);
const fmtNum = (v) => { const n = num(v); return n == null ? '–' : n.toLocaleString('ko-KR'); };
const signed = (v) => { const n = Number(v); if (!isFinite(n)) return ''; return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toLocaleString('ko-KR'); };
const signedPct = (v) => { const n = Number(v); if (!isFinite(n)) return ''; return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(1) + '%'; };
const fmtAxis = (v) => Number.isInteger(v) ? v.toLocaleString('ko-KR') : String(Math.round(v * 10) / 10);

function dParse(iso) {
  const p = String(iso || '').split('-').map(Number);
  if (p.length < 3 || !p[0] || !p[1] || !p[2]) return null;
  return new Date(p[0], p[1] - 1, p[2]);
}
function mdLabel(iso) { const d = dParse(iso); return d ? (d.getMonth() + 1) + '/' + d.getDate() : String(iso || ''); }
function mdWdLabel(iso) { const d = dParse(iso); return d ? (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')' : String(iso || ''); }
function weekLabel(rep) { return mdLabel(rep.weekStart) + ' ~ ' + mdLabel(rep.weekEnd); }
function weekWdLabel(rep) { return mdWdLabel(rep.weekStart) + ' ~ ' + mdWdLabel(rep.weekEnd); }
function fmtKst(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/.exec(String(iso || ''));
  if (!m) return String(iso || '');
  return m[1] + '-' + m[2] + '-' + m[3] + ' ' + m[4] + ':' + m[5] + ' KST';
}
function ymdDot(iso) { return String(iso || '').replace(/-/g, '.'); }

/* ---------- 채널 아이콘 (인라인 SVG · render.js 와 같은 모양) ---------- */
const ICONS = {
  threads: [
    ['path', { d: 'M12 3.7a8.3 8.3 0 1 0 8.3 8.3' }],
    ['path', { d: 'M12 7.9a4.1 4.1 0 1 0 4.1 4.1V7.1' }],
  ],
  instagram: [
    ['rect', { x: '3.4', y: '3.4', width: '17.2', height: '17.2', rx: '5' }],
    ['circle', { cx: '12', cy: '12', r: '4.1' }],
    ['circle', { cx: '17.2', cy: '6.8', r: '0.95', fill: 'currentColor', stroke: 'none' }],
  ],
};
function icon(name) {
  const svg = svgEl('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8',
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  });
  for (const [tag, attrs] of (ICONS[name] || [])) svg.appendChild(svgEl(tag, attrs));
  return svg;
}
const CH_LABEL = { threads: 'Threads', instagram: 'Instagram' };

/* ---------- 데이터 정리 ---------- */
function sortedReports(data) {
  const list = (data && Array.isArray(data.reports)) ? data.reports.slice() : [];
  list.sort((a, b) => String(a.weekStart || a.id || '').localeCompare(String(b.weekStart || b.id || '')));
  return list;
}
function byDate(rows) {
  const m = new Map();
  for (const r of (Array.isArray(rows) ? rows : [])) if (r && r.date) m.set(r.date, r);
  return m;
}
/** 모든 회차의 daily 를 날짜 기준으로 합친다 — 같은 날짜는 나중 회차 값이 우선 */
function mergedDaily(data, key) {
  const map = new Map();
  for (const rep of sortedReports(data)) {
    const rows = (rep.daily && Array.isArray(rep.daily[key])) ? rep.daily[key] : [];
    for (const r of rows) if (r && r.date) map.set(r.date, Object.assign({}, map.get(r.date) || {}, r));
  }
  return [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}
function weekRows(rows, rep) {
  const a = String(rep.weekStart || '');
  const b = String(rep.weekEnd || '');
  return (Array.isArray(rows) ? rows : []).filter((r) => r && r.date && (!a || r.date >= a) && (!b || r.date <= b));
}

/** 내비 카운트 라벨 — "1회차" */
export function reportsBadge(data) {
  const n = sortedReports(data).length;
  return n ? n + '회차' : '';
}

/* ===========================================================
   차트 엔진 — 가벼운 SVG 라인/막대 차트 + 호버·탭 툴팁 + 범례 토글
   =========================================================== */
const RO = (typeof ResizeObserver === 'function') ? new ResizeObserver((entries) => {
  for (const ent of entries) {
    const t = ent.target;
    if (!t.isConnected) { RO.unobserve(t); roMap.delete(t); continue; }
    const fn = roMap.get(t);
    if (fn) fn();
  }
}) : null;
const roMap = new WeakMap();

function chartCard(spec) {
  const hidden = new Set();
  const card = el('section', { class: 'cr-chart-card' });
  card.appendChild(el('div', { class: 'cr-chart-head' }, [
    el('div', { class: 'cr-chart-title' }, String(spec.title || '')),
    spec.subtitle ? el('div', { class: 'cr-chart-sub' }, String(spec.subtitle)) : null,
  ]));

  if (spec.series.length > 1) {
    const legend = el('div', { class: 'cr-legend' });
    for (const se of spec.series) {
      const btn = el('button', {
        class: 'cr-lg', type: 'button', 'aria-pressed': 'true',
        title: '누르면 그래프에서 숨기거나 다시 표시해요',
      }, [el('span', { class: 'cr-sw ' + se.color }), String(se.name)]);
      btn.addEventListener('click', () => {
        if (hidden.has(se.key)) hidden.delete(se.key); else hidden.add(se.key);
        if (spec.series.every((x) => hidden.has(x.key))) hidden.delete(se.key); // 모두 숨김 방지
        btn.classList.toggle('off', hidden.has(se.key));
        btn.setAttribute('aria-pressed', hidden.has(se.key) ? 'false' : 'true');
        draw();
      });
      legend.appendChild(btn);
    }
    card.appendChild(legend);
  }

  const chartEl = el('div', { class: 'cr-chart' });
  const tip = el('div', { class: 'cr-tip', 'aria-hidden': 'true' });
  chartEl.appendChild(tip);
  card.appendChild(chartEl);

  let geo = null;
  let cursor = null;
  let lastIdx = -1;
  let rafPending = false;

  function hideTip() {
    lastIdx = -1;
    tip.classList.remove('show');
    if (cursor) cursor.setAttribute('visibility', 'hidden');
  }

  function showTip(idx, clientX) {
    if (!geo) return;
    const n = geo.n;
    if (!n) return;
    const i = Math.max(0, Math.min(n - 1, idx));
    lastIdx = i;
    const cx = geo.xAt(i);
    if (cursor) {
      cursor.setAttribute('visibility', 'visible');
      const line = cursor.querySelector('line');
      if (line) {
        line.setAttribute('x1', cx); line.setAttribute('x2', cx);
        line.setAttribute('y1', geo.padT); line.setAttribute('y2', geo.padT + geo.plotH);
      }
    }
    const rows = spec.series.filter((se) => !hidden.has(se.key));
    tip.textContent = '';
    tip.appendChild(el('div', { class: 'cr-tip-t' }, spec.tipTitle ? String(spec.tipTitle(i)) : String(spec.labels[i])));
    for (const se of rows) {
      const v = se.values[i];
      const row = spec.rows ? spec.rows[i] : null;
      const txt = (v == null) ? '–' : (se.tip ? String(se.tip(v, row, i)) : (fmtNum(v) + (se.unit || '')));
      tip.appendChild(el('div', { class: 'cr-tip-row' }, [
        el('span', { class: 'cr-tip-sw ' + se.color }),
        el('span', {}, String(se.name)),
        el('b', {}, txt),
      ]));
    }
    if (spec.tipExtra) {
      for (const line of (spec.tipExtra(i) || [])) tip.appendChild(el('div', { class: 'cr-tip-x' }, String(line)));
    }
    tip.classList.add('show');
    const rect = chartEl.getBoundingClientRect();
    const px = (clientX != null) ? (clientX - rect.left) : (cx * (rect.width / geo.W));
    const tw = tip.offsetWidth || 140;
    const left = Math.max(tw / 2 + 2, Math.min(rect.width - tw / 2 - 2, px));
    tip.style.left = left + 'px';
  }

  function draw() {
    const W = Math.max(280, Math.round(chartEl.clientWidth || 560));
    const H = W < 480 ? Number(spec.heightMobile || 220) : Number(spec.height || 250);
    const old = chartEl.querySelector('svg');
    if (old) old.remove();

    const n = spec.labels.length;
    const isBar = spec.kind === 'bar';
    const visible = spec.series.filter((se) => !hidden.has(se.key));
    const hasR = !isBar && visible.some((se) => se.axis === 'r');
    const padL = 44, padR = hasR ? 44 : 12, padT = 18, padB = 26;
    const plotW = W - padL - padR, plotH = H - padT - padB;

    const svg = svgEl('svg', {
      viewBox: '0 0 ' + W + ' ' + H, width: W, height: H, role: 'img',
      'aria-label': spec.ariaLabel || spec.title || '차트',
    });
    const clipId = 'crclip' + Math.random().toString(36).slice(2, 8);
    svg.appendChild(svgEl('defs', null, [
      svgEl('clipPath', { id: clipId }, [svgEl('rect', { x: padL - 2, y: padT - 2, width: plotW + 4, height: plotH + 4 })]),
    ]));

    // 축 스케일 (0 기준 · 4칸 nice)
    const scaleFor = (axis) => {
      let m = 0;
      for (const se of visible) {
        if (isBar) {
          if (spec.stacked) { for (let i = 0; i < n; i++) { let sum = 0; for (const s2 of visible) sum += Number(s2.values[i]) || 0; if (sum > m) m = sum; } break; }
        } else if ((se.axis || 'l') === axis) {
          for (const v of se.values) { const x = num(v); if (x != null && x > m) m = x; }
        }
        if (isBar && !spec.stacked) { for (const v of se.values) { const x = num(v); if (x != null && x > m) m = x; } }
      }
      if (!m) m = 1;
      const base = m / 4;
      const pow = Math.pow(10, Math.floor(Math.log10(base || 1)));
      const nice = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((k) => k >= base) || base;
      const step = Math.max(1, Math.ceil(nice));
      const max = Math.ceil(m / step) * step || 1;
      const ticks = [];
      for (let t = 0; t <= max + 1e-9; t += step) ticks.push(t);
      if (ticks.length < 2) ticks.push(max);
      return { max, ticks };
    };
    const scaleL = scaleFor('l');
    const scaleR = hasR ? scaleFor('r') : null;
    const yL = (v) => padT + plotH - (plotH * (Number(v) || 0) / scaleL.max);
    const yR = (v) => padT + plotH - (plotH * (Number(v) || 0) / (scaleR ? scaleR.max : 1));

    let xAt, bandStart, bandW;
    if (isBar) {
      bandW = plotW / Math.max(1, n);
      xAt = (i) => padL + bandW * (i + 0.5);
      bandStart = (i) => padL + bandW * i;
    } else {
      const stepX = n > 1 ? plotW / (n - 1) : 0;
      xAt = (i) => padL + (n > 1 ? stepX * i : plotW / 2);
      bandStart = () => padL;
      bandW = n > 1 ? stepX : plotW;
    }
    geo = { W, H, padL, padR, padT, plotH, plotW, n, xAt, bandStart, bandW };

    // 그리드 + 축 라벨
    const grid = svgEl('g', { class: 'cr-grid' });
    for (const t of scaleL.ticks) {
      const y = yL(t);
      grid.appendChild(svgEl('line', { class: t === 0 ? 'cr-base-l' : 'cr-grid-l', x1: padL, x2: padL + plotW, y1: y, y2: y }));
      grid.appendChild(svgEl('text', { class: 'cr-ax-t', x: padL - 6, y: y + 3.5, 'text-anchor': 'end' }, fmtAxis(t)));
    }
    if (hasR) {
      for (const t of scaleR.ticks) {
        const y = yR(t);
        grid.appendChild(svgEl('text', { class: 'cr-ax-t', x: padL + plotW + 6, y: y + 3.5, 'text-anchor': 'start' }, fmtAxis(t)));
      }
    }
    const maxLabels = Math.max(2, Math.floor(plotW / 42));
    const stepLabel = Math.max(1, Math.ceil(n / maxLabels));
    for (let i = 0; i < n; i++) {
      const edge = i === 0 || i === n - 1;
      if (!edge && !(i % stepLabel === 0 && (n - 1 - i) >= Math.ceil(stepLabel / 2))) continue;
      grid.appendChild(svgEl('text', { class: 'cr-ax-t', x: xAt(i), y: padT + plotH + 16, 'text-anchor': i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle') }, spec.labels[i]));
    }
    svg.appendChild(grid);

    // 시리즈
    const plot = svgEl('g', { 'clip-path': 'url(#' + clipId + ')' });
    if (isBar) {
      if (spec.stacked) {
        const totalW = Math.min(bandW * 0.62, 34);
        for (let i = 0; i < n; i++) {
          let acc = 0, drew = 0;
          visible.forEach((se) => {
            const v = Number(se.values[i]) || 0;
            if (v <= 0) return;
            const y0 = yL(acc), y1 = yL(acc + v);
            plot.appendChild(svgEl('rect', {
              x: xAt(i) - totalW / 2, y: y1, width: totalW, height: Math.max(0, y0 - y1),
              rx: 2, fill: 'var(--cr-' + se.color + ')', opacity: 0.9,
            }));
            acc += v; drew += 1;
          });
          if (drew && bandW >= 30) {
            plot.appendChild(svgEl('text', { class: 'cr-ax-t cr-ax-strong', x: xAt(i), y: yL(acc) - 5, 'text-anchor': 'middle' }, fmtAxis(acc)));
          }
        }
      } else {
        const k = visible.length || 1;
        const inner = Math.min(bandW * 0.74, 46);
        const gap = k > 1 ? 2.5 : 0;
        const bw = Math.max(3, (inner - gap * (k - 1)) / k);
        for (let i = 0; i < n; i++) {
          const x0 = xAt(i) - inner / 2;
          visible.forEach((se, j) => {
            const v = Number(se.values[i]) || 0;
            const y = yL(v);
            plot.appendChild(svgEl('rect', {
              x: x0 + j * (bw + gap), y, width: bw, height: Math.max(0, padT + plotH - y),
              rx: Math.min(3, bw / 2), fill: 'var(--cr-' + se.color + ')', opacity: 0.88,
            }));
          });
        }
      }
    } else {
      for (const se of visible) {
        const useR = se.axis === 'r';
        const yy = useR ? yR : yL;
        const pts = se.values.map((v, i) => { const x = num(v); return x == null ? null : [xAt(i), yy(x)]; });
        if (se.area) {
          let seg = [];
          const flush = () => {
            if (seg.length > 1) {
              const d = 'M' + seg[0][0].toFixed(1) + ',' + (padT + plotH)
                + 'L' + seg.map((p) => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join('L')
                + 'L' + seg[seg.length - 1][0].toFixed(1) + ',' + (padT + plotH) + 'Z';
              plot.appendChild(svgEl('path', { d, fill: 'var(--cr-' + se.color + ')', opacity: 0.1, stroke: 'none' }));
            }
            seg = [];
          };
          pts.forEach((p) => { if (p) seg.push(p); else flush(); });
          flush();
        }
        let d = '', pen = false;
        pts.forEach((p) => {
          if (!p) { pen = false; return; }
          d += (pen ? 'L' : 'M') + p[0].toFixed(1) + ',' + p[1].toFixed(1);
          pen = true;
        });
        if (d) {
          plot.appendChild(svgEl('path', {
            d, fill: 'none', stroke: 'var(--cr-' + se.color + ')', 'stroke-width': 2.4,
            'stroke-linejoin': 'round', 'stroke-linecap': 'round', 'stroke-dasharray': se.dashed ? '5 4' : null,
          }));
        }
        const c = 'var(--cr-' + se.color + ')';
        pts.forEach((p) => {
          if (!p) return;
          if (se.marker === 'square') plot.appendChild(svgEl('rect', { x: p[0] - 3.2, y: p[1] - 3.2, width: 6.4, height: 6.4, rx: 1, fill: c }));
          else if (se.marker === 'triangle') plot.appendChild(svgEl('path', { d: 'M' + p[0].toFixed(1) + ',' + (p[1] - 4.2).toFixed(1) + 'L' + (p[0] + 3.8).toFixed(1) + ',' + (p[1] + 3.2).toFixed(1) + 'L' + (p[0] - 3.8).toFixed(1) + ',' + (p[1] + 3.2).toFixed(1) + 'Z', fill: c }));
          else plot.appendChild(svgEl('circle', { cx: p[0], cy: p[1], r: 3.2, fill: c, stroke: 'var(--card)', 'stroke-width': 1.2 }));
        });
        if (spec.lastLabel !== false) {
          let li = -1;
          for (let i = pts.length - 1; i >= 0; i--) if (pts[i]) { li = i; break; }
          if (li >= 0) {
            const p = pts[li];
            const above = useR ? false : ((p[1] - padT) > 16);
            plot.appendChild(svgEl('text', {
              class: 'cr-ax-t cr-ax-val', x: p[0], y: above ? p[1] - 8 : p[1] + 15,
              'text-anchor': li >= n - 1 ? 'end' : 'middle',
              fill: 'var(--cr-' + se.color + ')', style: 'fill: var(--cr-' + se.color + ')'},
            }, se.fmtLast ? se.fmtLast(se.values[li]) : fmtNum(se.values[li])));
          }
        }
      }
    }
    svg.appendChild(plot);

    cursor = svgEl('g', { class: 'cr-cursor', visibility: 'hidden' }, [
      svgEl('line', { x1: 0, x2: 0, y1: padT, y2: padT + plotH }),
    ]);
    svg.appendChild(cursor);

    const hit = svgEl('rect', {
      class: 'cr-hit', x: padL, y: padT, width: Math.max(1, plotW), height: Math.max(1, plotH), fill: 'transparent',
    });
    svg.appendChild(hit);

    chartEl.insertBefore(svg, tip);

    const idxFromEvent = (e) => {
      const rect = svg.getBoundingClientRect();
      const px = (e.clientX - rect.left) * (W / (rect.width || W));
      if (isBar) return Math.max(0, Math.min(n - 1, Math.floor((px - padL) / bandW)));
      const stepX = n > 1 ? plotW / (n - 1) : 1;
      return Math.max(0, Math.min(n - 1, Math.round((px - padL) / stepX)));
    };
    hit.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') showTip(idxFromEvent(e), e.clientX); });
    hit.addEventListener('pointerdown', (e) => { showTip(idxFromEvent(e), e.clientX); });
    hit.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hideTip(); });

    if (lastIdx >= 0 && lastIdx < n) showTip(lastIdx, null);
    else if (cursor) cursor.setAttribute('visibility', 'hidden');
  }

  function scheduleDraw() {
    if (rafPending) return;
    rafPending = true;
    requestAnimationFrame(() => { rafPending = false; draw(); });
  }

  if (RO) { roMap.set(chartEl, scheduleDraw); RO.observe(chartEl); }
  draw();
  return card;
}

/* ===========================================================
   보고서 조각들
   =========================================================== */
function metaCard(rep, reports) {
  const rows = [];
  const weekV = el('div', { class: 'cr-meta-v' }, [
    weekWdLabel(rep),
    ' ',
    el('span', { class: 'tag ' + (rep.status === 'confirmed' ? 'good' : 'warn') }, String(rep.statusLabel || (rep.status === 'confirmed' ? '확정' : '시안'))),
  ]);
  if (reports.length > 1) weekV.appendChild(el('div', { class: 'cr-meta-note' }, '전체 ' + reports.length + '회차 중 ' + (sortedReports({ reports }).findIndex((r) => r.id === rep.id) + 1) + '회차'));
  rows.push(row('주차', weekV));
  rows.push(row('작성 기준', el('div', { class: 'cr-meta-v' }, fmtKst(rep.generatedAt))));
  const cumTxt = rep.cumulativeFrom
    ? ymdDot(rep.cumulativeFrom) + ' ~ ' + ymdDot(rep.weekEnd)
    : ymdDot(rep.weekEnd);
  rows.push(row('누적 기간', el('div', { class: 'cr-meta-v' }, cumTxt)));
  if (rep.source) rows.push(row('출처', el('div', { class: 'cr-meta-v' }, String(rep.source))));
  return el('div', { class: 'ios-group cr-meta' }, rows);
  function row(k, v) {
    return el('div', { class: 'cr-meta-row' }, [el('div', { class: 'cr-meta-k' }, k), v]);
  }
}

function tile(label, value, sub) {
  return el('div', { class: 'cr-tile' }, [
    el('div', { class: 'cr-tile-l' }, label),
    el('div', { class: 'cr-tile-v' }, value),
    sub ? el('div', { class: 'cr-tile-s' }, sub) : null,
  ]);
}

function channelCard(ch, m) {
  if (!m) return null;
  const prev = m.prev || {}, week = m.week || {}, month = m.month || {};
  const card = el('div', { class: 'cr-chan' });
  card.appendChild(el('div', { class: 'cr-chan-head' }, [
    icon(ch), CH_LABEL[ch],
    el('span', { class: 'cr-chan-handle' }, '@pochua_official'),
  ]));

  if (ch === 'threads') {
    const sub = [
      prev.views30d != null ? '전주 ' + fmtNum(prev.views30d) + '회 →' : null,
      week.views30dDelta != null ? signed(week.views30dDelta) + '회' : null,
      week.views30dPct != null ? '(' + signedPct(week.views30dPct) + ')' : null,
    ].filter(Boolean).join(' ');
    card.appendChild(el('div', { class: 'cr-chan-hero' }, [
      el('div', { class: 'cr-chan-lbl' }, '최근 30일 조회수'),
      el('div', { class: 'cr-chan-val' }, fmtNum(week.views30d) + '회'),
      sub ? el('div', { class: 'cr-chan-sub' }, sub) : null,
    ]));
    card.appendChild(el('div', { class: 'cr-tiles' }, [
      tile('누적 반응', fmtNum(week.reactions) + '건',
        (week.reactionsDelta != null ? signed(week.reactionsDelta) + '건 ' : '') + (week.reactionsPct != null ? '(' + signedPct(week.reactionsPct) + ')' : '')),
      tile('팔로워', fmtNum(week.followers) + '명',
        (prev.followers != null ? '전주 ' + fmtNum(prev.followers) + '명 ' : '') + (week.followersDelta != null ? signed(week.followersDelta) + '명' : '')),
      tile('신규 게시물', fmtNum(week.posts) + '건', prev.posts != null ? '전주 ' + fmtNum(prev.posts) + '건' : ''),
      tile('워밍업 댓글 · 좋아요', fmtNum(week.comments) + ' · ' + fmtNum(week.likes), '전주 ' + fmtNum(prev.comments) + ' · ' + fmtNum(prev.likes)),
    ]));
    card.appendChild(el('div', { class: 'cr-chan-foot' }, [
      el('b', {}, '12월 누적 ' + (month.period ? '(' + month.period + ')' : '')),
      ' · 게시물 ' + fmtNum(month.posts) + '건' + (month.postsNote ? '(' + month.postsNote + ')' : '')
        + ' · 댓글 ' + fmtNum(month.comments) + ' · 좋아요 ' + fmtNum(month.likes)
        + ' · 30일 조회 ' + fmtNum(month.views30d) + '회 · 반응 ' + fmtNum(month.reactions) + ' · 팔로워 ' + fmtNum(month.followers) + '명',
    ]));
  } else {
    const sub = (prev.feed != null)
      ? '전주 피드 ' + fmtNum(prev.feed) + ' · 릴스 ' + fmtNum(prev.reels) + ' → 누적 피드 ' + fmtNum(week.feed) + ' · 릴스 ' + fmtNum(week.reels)
      : '';
    card.appendChild(el('div', { class: 'cr-chan-hero' }, [
      el('div', { class: 'cr-chan-lbl' }, '프로필 피드 · 릴스'),
      el('div', { class: 'cr-chan-val' }, fmtNum(week.feed) + '칸 · ' + fmtNum(week.reels) + '건'),
      sub ? el('div', { class: 'cr-chan-sub' }, sub) : null,
    ]));
    card.appendChild(el('div', { class: 'cr-tiles' }, [
      tile('팔로워', fmtNum(week.followers) + '명',
        (prev.followers != null ? '전주 ' + fmtNum(prev.followers) + '명 ' : '') + (week.followersDelta != null ? signed(week.followersDelta) + '명' : '')),
      tile('팔로우', fmtNum(week.following),
        (prev.following != null ? '전주 ' + fmtNum(prev.following) + ' ' : '') + (week.followingDelta != null ? signed(week.followingDelta) : '')),
      tile('워밍업 좋아요 · 저장', fmtNum(week.likes) + ' · ' + fmtNum(week.saves), '전주 ' + fmtNum(prev.likes) + ' · ' + fmtNum(prev.saves)),
      tile('워밍업 공개 댓글', fmtNum(week.comments) + '건', prev.comments != null ? '전주 ' + fmtNum(prev.comments) + '건' : ''),
    ]));
    card.appendChild(el('div', { class: 'cr-chan-foot' }, [
      el('b', {}, '12월 누적 ' + (month.period ? '(' + month.period + ')' : '')),
      ' · 피드 ' + fmtNum(month.feed) + '칸 · 릴스 ' + fmtNum(month.reels) + '건'
        + ' · 좋아요 ' + fmtNum(month.likes) + ' · 저장 ' + fmtNum(month.saves) + ' · 댓글 ' + fmtNum(month.comments)
        + ' · 팔로워 ' + fmtNum(month.followers) + ' · 팔로우 ' + fmtNum(month.following),
    ]));
    const reach = [week.reachNote, month.reachNote].filter(Boolean).join(' · ');
    if (reach) card.appendChild(el('div', { class: 'cr-chan-foot' }, [el('b', {}, '7일 도달 · 프로필 방문'), ' — ' + reach]));
  }
  return card;
}

function cumulativeTable(rep) {
  const th = (rep.metrics && rep.metrics.threads) || {};
  const ig = (rep.metrics && rep.metrics.instagram) || {};
  const T = { p: th.prev || {}, w: th.week || {}, m: th.month || {} };
  const I = { p: ig.prev || {}, w: ig.week || {}, m: ig.month || {} };
  const wrap = el('div', { class: 'v-table-wrap cr-table-wrap' });
  const table = el('table', { class: 'v-table cr-table' });
  table.appendChild(el('thead', null, [el('tr', null, [
    el('th', {}, '지표'),
    el('th', { class: 'num' }, '전주 마감' + (T.p.period ? ' (' + T.p.period + ')' : '')),
    el('th', { class: 'num' }, '금주 실적' + (T.w.period ? ' (' + T.w.period + ')' : '')),
    el('th', { class: 'num' }, '12월 누적' + (T.m.period ? ' (' + T.m.period + ')' : '')),
  ])]));
  const tb = el('tbody');
  const addGroup = (name) => tb.appendChild(el('tr', { class: 'cr-grp' }, [el('td', { colspan: '4' }, name)]));
  const addRow = (label, a, b, c) => tb.appendChild(el('tr', null, [el('td', {}, label), el('td', { class: 'num' }, a), el('td', { class: 'num' }, b), el('td', { class: 'num' }, c)]));

  addGroup('Threads');
  addRow('신규 게시물', fmtNum(T.p.posts) + '건', fmtNum(T.w.posts) + '건', fmtNum(T.m.posts) + '건' + (T.m.postsNote ? ' (' + T.m.postsNote + ')' : ''));
  addRow('워밍업 댓글 / 좋아요',
    '댓글 ' + fmtNum(T.p.comments) + ' / 좋아요 ' + fmtNum(T.p.likes),
    '댓글 ' + fmtNum(T.w.comments) + ' / 좋아요 ' + fmtNum(T.w.likes),
    '댓글 ' + fmtNum(T.m.comments) + ' / 좋아요 ' + fmtNum(T.m.likes));
  addRow('최근 30일 조회수',
    fmtNum(T.p.views30d) + '회',
    fmtNum(T.w.views30d) + '회' + (T.w.views30dDelta != null ? ' (' + signed(T.w.views30dDelta) + ')' : ''),
    fmtNum(T.m.views30d) + '회');
  addRow('누적 반응 / 팔로워',
    '반응 ' + fmtNum(T.p.reactions) + ' / 팔로워 ' + fmtNum(T.p.followers) + '명',
    '반응 ' + fmtNum(T.w.reactions) + (T.w.reactionsDelta != null ? '(' + signed(T.w.reactionsDelta) + ')' : '') + ' / 팔로워 ' + fmtNum(T.w.followers) + '명' + (T.w.followersDelta != null ? '(' + signed(T.w.followersDelta) + ')' : ''),
    '반응 ' + fmtNum(T.m.reactions) + ' / 팔로워 ' + fmtNum(T.m.followers) + '명');

  addGroup('Instagram');
  addRow('프로필 피드 / 릴스',
    '피드 ' + fmtNum(I.p.feed) + ' / 릴스 ' + fmtNum(I.p.reels),
    '피드 ' + fmtNum(I.w.feed) + ' / 릴스 ' + fmtNum(I.w.reels),
    '피드 ' + fmtNum(I.m.feed) + '칸 / 릴스 ' + fmtNum(I.m.reels) + '건');
  addRow('워밍업 좋아요 / 저장 / 댓글',
    '좋아요 ' + fmtNum(I.p.likes) + ' / 저장 ' + fmtNum(I.p.saves) + ' / 댓글 ' + fmtNum(I.p.comments),
    '좋아요 ' + fmtNum(I.w.likes) + ' / 저장 ' + fmtNum(I.w.saves) + ' / 댓글 ' + fmtNum(I.w.comments),
    '좋아요 ' + fmtNum(I.m.likes) + ' / 저장 ' + fmtNum(I.m.saves) + ' / 댓글 ' + fmtNum(I.m.comments));
  addRow('팔로워 / 팔로우',
    '팔로워 ' + fmtNum(I.p.followers) + ' / 팔로우 ' + fmtNum(I.p.following),
    '팔로워 ' + fmtNum(I.w.followers) + (I.w.followersDelta != null ? '(' + signed(I.w.followersDelta) + ')' : '') + ' / 팔로우 ' + fmtNum(I.w.following) + (I.w.followingDelta != null ? '(' + signed(I.w.followingDelta) + ')' : ''),
    '팔로워 ' + fmtNum(I.m.followers) + ' / 팔로우 ' + fmtNum(I.m.following));
  addRow('7일 도달 · 프로필 방문',
    String(I.p.reachNote || I.p.reach || '미확인'),
    String(I.w.reachNote || I.w.reach || '미확인'),
    String(I.m.reachNote || I.m.reach || '–'));

  table.appendChild(tb);
  wrap.appendChild(table);
  return el('details', { class: 'cr-details' }, [
    el('summary', {}, '주간 · 월간 누적 표 — 전주 마감 / 금주 실적 / 12월 누적'),
    el('div', { class: 'cr-details-body' }, wrap),
  ]);
}

function summaryGroup(rep) {
  const sum = rep.summary || {};
  const grp = el('div', { class: 'ios-group' });
  let any = false;
  for (const ch of ['threads', 'instagram']) {
    const list = Array.isArray(sum[ch]) ? sum[ch] : [];
    if (!list.length) continue;
    any = true;
    const ul = el('ul', { class: 'cr-bullets' }, list.map((t) => el('li', {}, String(t))));
    grp.appendChild(el('div', { class: 'cr-sum' }, [
      el('div', { class: 'cr-group-h' }, [icon(ch), CH_LABEL[ch] + ' 요약']),
      ul,
    ]));
  }
  return any ? grp : null;
}

function dailyDetails(rep) {
  const out = [];
  const thRows = weekRows(rep.daily && rep.daily.threads, rep).filter((r) => r.posts != null || r.comments != null || r.likes != null || r.views30d != null);
  if (thRows.length) {
    const table = el('table', { class: 'v-table cr-table' });
    table.appendChild(el('thead', null, [el('tr', null, [
      el('th', {}, '날짜'), el('th', { class: 'num' }, '게시물'), el('th', { class: 'num' }, '댓글'), el('th', { class: 'num' }, '좋아요'),
      el('th', { class: 'num' }, '30일 조회수 (일 증감)'), el('th', { class: 'num' }, '반응 (누적)'), el('th', { class: 'num' }, '팔로워'), el('th', {}, '특이사항'),
    ])]));
    const tb = el('tbody');
    for (const r of thRows) {
      tb.appendChild(el('tr', null, [
        el('td', {}, mdWdLabel(r.date)),
        el('td', { class: 'num' }, r.posts != null ? r.posts + '건' : '–'),
        el('td', { class: 'num' }, r.comments != null ? fmtNum(r.comments) : '–'),
        el('td', { class: 'num' }, r.likes != null ? fmtNum(r.likes) : '–'),
        el('td', { class: 'num' }, r.views30d != null ? fmtNum(r.views30d) + (r.views30dDelta != null ? ' (' + signed(r.views30dDelta) + ')' : '') : '–'),
        el('td', { class: 'num' }, r.reactions != null ? fmtNum(r.reactions) + (r.reactionsDelta != null ? ' (' + signed(r.reactionsDelta) + ')' : '') : '–'),
        el('td', { class: 'num' }, r.followers != null ? r.followers + '명' + (r.followersDelta ? '(' + signed(r.followersDelta) + ')' : '') : '–'),
        el('td', { class: 'cr-wrap' }, String(r.note || '')),
      ]));
    }
    table.appendChild(tb);
    out.push(el('details', { class: 'cr-details' }, [
      el('summary', {}, 'Threads 일간 상세 (' + weekLabel(rep) + ')'),
      el('div', { class: 'cr-details-body' }, el('div', { class: 'v-table-wrap cr-table-wrap' }, table)),
    ]));
  }
  const igRows = weekRows(rep.daily && rep.daily.instagram, rep).filter((r) => r.feed != null || r.reels != null || r.likes != null);
  if (igRows.length) {
    const table = el('table', { class: 'v-table cr-table' });
    table.appendChild(el('thead', null, [el('tr', null, [
      el('th', {}, '날짜'), el('th', { class: 'num' }, '피드'), el('th', { class: 'num' }, '릴스'), el('th', { class: 'num' }, '좋아요'),
      el('th', { class: 'num' }, '저장'), el('th', { class: 'num' }, '댓글'), el('th', { class: 'num' }, '팔로워 / 팔로우'), el('th', {}, '주요 반응 및 메모'),
    ])]));
    const tb = el('tbody');
    for (const r of igRows) {
      tb.appendChild(el('tr', null, [
        el('td', {}, mdWdLabel(r.date)),
        el('td', { class: 'num' }, r.feed != null ? r.feed + '칸' : '–'),
        el('td', { class: 'num' }, r.reels != null ? r.reels + '건' : '–'),
        el('td', { class: 'num' }, r.likes != null ? fmtNum(r.likes) : '–'),
        el('td', { class: 'num' }, r.saves != null ? fmtNum(r.saves) : '–'),
        el('td', { class: 'num' }, r.comments != null ? fmtNum(r.comments) : '–'),
        el('td', { class: 'num' }, (r.followers != null ? r.followers + '명' : '–') + ' / ' + (r.following != null ? r.following : '–')),
        el('td', { class: 'cr-wrap' }, String(r.note || '')),
      ]));
    }
    table.appendChild(tb);
    out.push(el('details', { class: 'cr-details' }, [
      el('summary', {}, 'Instagram 일간 상세 (' + weekLabel(rep) + ')'),
      el('div', { class: 'cr-details-body' }, el('div', { class: 'v-table-wrap cr-table-wrap' }, table)),
    ]));
  }
  return out;
}

function highlightsGroup(rep) {
  const list = Array.isArray(rep.highlights) ? rep.highlights : [];
  const steps = Array.isArray(rep.nextSteps) ? rep.nextSteps : [];
  if (!list.length && !steps.length) return null;
  const wrap = el('div', {});
  if (list.length) {
    const grp = el('div', { class: 'ios-group' });
    for (const h of list) {
      const ch = h.channel === 'instagram' ? 'Instagram' : (h.channel === 'threads' ? 'Threads' : String(h.channel || ''));
      grp.appendChild(el('div', { class: 'cr-hl' }, [
        el('div', { class: 'cr-hl-head' }, [
          ch ? el('span', { class: 'cr-hl-ch' }, ch) : null,
          el('span', { class: 'cr-hl-t' }, String(h.title || '')),
          h.metric ? el('span', { class: 'cr-hl-metric' }, String(h.metric)) : null,
        ]),
        h.text ? el('div', { class: 'cr-hl-text' }, String(h.text)) : null,
      ]));
    }
    wrap.appendChild(grp);
  }
  if (steps.length) {
    const grp = el('div', { class: 'ios-group' });
    steps.forEach((t, i) => {
      grp.appendChild(el('div', { class: 'cr-next' }, [
        el('div', { class: 'cr-next-n' }, String(i + 1)),
        el('div', {}, String(t)),
      ]));
    });
    wrap.appendChild(grp);
  }
  return wrap;
}

/* ---------- 차트 4종 ---------- */
function trendCharts(data, rep) {
  const out = [];
  const thAll = mergedDaily(data, 'threads');
  const igAll = mergedDaily(data, 'instagram');
  const thMap = byDate(thAll);
  const igMap = byDate(igAll);
  const dates = [...new Set([...thAll.map((r) => r.date), ...igAll.map((r) => r.date)])].sort();
  const labels = dates.map(mdLabel);
  const range = (arr) => arr.length ? mdLabel(arr[0].date) + ' ~ ' + mdLabel(arr[arr.length - 1].date) : '';

  // 1) Threads 30일 조회수 · 누적 반응 (이중 축)
  if (thAll.some((r) => r.views30d != null)) {
    const rows = dates.map((d) => thMap.get(d) || {});
    out.push(chartCard({
      title: 'Threads 30일 조회수 · 누적 반응 추이',
      subtitle: range(thAll),
      ariaLabel: 'Threads 최근 30일 조회수와 누적 반응 추이, ' + range(thAll),
      labels, rows, kind: 'line', height: 260, heightMobile: 230,
      tipTitle: (i) => mdWdLabel(dates[i]),
      series: [
        {
          key: 'views30d', name: '30일 조회수 (좌)', color: 'c1', axis: 'l', area: true, marker: 'circle',
          values: rows.map((r) => num(r.views30d)),
          tip: (v, row) => fmtNum(v) + '회' + (row && row.views30dDelta != null ? ' (' + signed(row.views30dDelta) + ')' : ''),
          fmtLast: (v) => fmtNum(v),
        },
        {
          key: 'reactions', name: '누적 반응 (우)', color: 'c2', axis: 'r', dashed: true, marker: 'square',
          values: rows.map((r) => num(r.reactions)),
          tip: (v, row) => fmtNum(v) + '건' + (row && row.reactionsDelta != null ? ' (' + signed(row.reactionsDelta) + ')' : ''),
          fmtLast: (v) => fmtNum(v),
        },
      ],
    }));
  }

  // 2) 채널별 팔로워 누적 추이
  if (thAll.some((r) => r.followers != null) || igAll.some((r) => r.followers != null)) {
    const trows = dates.map((d) => thMap.get(d) || {});
    const irows = dates.map((d) => igMap.get(d) || {});
    out.push(chartCard({
      title: '채널별 팔로워 누적 추이 (명)',
      subtitle: range(thAll.length >= igAll.length ? thAll : igAll),
      ariaLabel: 'Threads와 Instagram 팔로워 누적 추이',
      labels, kind: 'line', height: 230, heightMobile: 210,
      tipTitle: (i) => mdWdLabel(dates[i]),
      series: [
        {
          key: 'th_followers', name: 'Threads 팔로워', color: 'c1', axis: 'l', marker: 'circle',
          values: trows.map((r) => num(r.followers)),
          tip: (v) => fmtNum(v) + '명', fmtLast: (v) => fmtNum(v) + '명',
        },
        {
          key: 'ig_followers', name: 'Instagram 팔로워', color: 'c3', axis: 'l', marker: 'triangle',
          values: irows.map((r) => num(r.followers)),
          tip: (v) => fmtNum(v) + '명', fmtLast: (v) => fmtNum(v) + '명',
        },
      ],
    }));
  }

  // 3) 지난주 일간 워밍업 실행량 (선택 회차 주간)
  const wDates = [...new Set([
    ...weekRows(rep.daily && rep.daily.threads, rep).filter((r) => r.comments != null || r.likes != null).map((r) => r.date),
    ...weekRows(rep.daily && rep.daily.instagram, rep).filter((r) => r.likes != null || r.saves != null || r.comments != null).map((r) => r.date),
  ])].sort();
  if (wDates.length) {
    const wt = byDate(weekRows(rep.daily && rep.daily.threads, rep));
    const wi = byDate(weekRows(rep.daily && rep.daily.instagram, rep));
    const rows = wDates.map((d) => ({ t: wt.get(d) || {}, g: wi.get(d) || {} }));
    const igTotal = (g) => (g.likes == null && g.saves == null && g.comments == null) ? null : (Number(g.likes) || 0) + (Number(g.saves) || 0) + (Number(g.comments) || 0);
    out.push(chartCard({
      title: '일간 워밍업 실행량',
      subtitle: weekLabel(rep),
      ariaLabel: '주간 일간 워밍업 실행량: Threads 댓글 수와 Instagram 좋아요·저장·댓글 합계',
      labels: wDates.map(mdLabel), kind: 'bar', height: 240, heightMobile: 220, stacked: false,
      tipTitle: (i) => mdWdLabel(wDates[i]),
      tipExtra: (i) => {
        const t = rows[i].t, g = rows[i].g, arr = [];
        if (t.likes != null) arr.push('Threads 좋아요 ' + fmtNum(t.likes));
        if (g.likes != null || g.saves != null || g.comments != null) arr.push('Instagram 좋아요 ' + fmtNum(g.likes) + ' · 저장 ' + fmtNum(g.saves) + ' · 댓글 ' + fmtNum(g.comments));
        return arr;
      },
      series: [
        {
          key: 'th_comments', name: 'Threads 댓글', color: 'c1',
          values: rows.map((r) => num(r.t.comments)),
          tip: (v, row) => fmtNum(v) + '건' + (row && row.t.likes != null ? ' (좋아요 ' + fmtNum(row.t.likes) + ')' : ''),
        },
        {
          key: 'ig_actions', name: 'Instagram 총 액션', color: 'c3', stacked: true,
          values: rows.map((r) => igTotal(r.g)),
          tip: (v, row) => fmtNum(v) + '회' + (row ? ' (' + fmtNum(row.g.likes) + '·' + fmtNum(row.g.saves) + '·' + fmtNum(row.g.comments) + ')' : ''),
        },
      ],
    }));
  }

  // 4) Instagram 누적 피드 · 릴스 추이 (누적 막대)
  if (igAll.some((r) => r.feed != null || r.reels != null)) {
    const rows = igAll;
    out.push(chartCard({
      title: 'Instagram 누적 게시물 · 릴스 추이',
      subtitle: range(igAll),
      ariaLabel: 'Instagram 누적 피드 게시물 수와 릴스 수 추이',
      labels: rows.map((r) => mdLabel(r.date)), kind: 'bar', stacked: true, height: 240, heightMobile: 220,
      tipTitle: (i) => mdWdLabel(rows[i].date),
      series: [
        {
          key: 'feed', name: '누적 피드 게시물', color: 'c1',
          values: rows.map((r) => num(r.feed)),
          tip: (v) => fmtNum(v) + '칸',
        },
        {
          key: 'reels', name: '누적 릴스', color: 'c4',
          values: rows.map((r) => num(r.reels)),
          tip: (v) => fmtNum(v) + '건',
        },
      ],
    }));
  }
  return out;
}

/* ===========================================================
   보고서 본문
   =========================================================== */
function buildReport(data, rep, reports, container, repaint) {
  // 회차 선택 칩 (2회차 이상부터)
  if (reports.length > 1) {
    const chips = el('div', { class: 'cr-weeks', role: 'tablist', 'aria-label': '콘텐츠 보고서 회차 선택' });
    for (const r of reports.slice().reverse()) {
      const on = r.id === rep.id;
      const b = el('button', { class: 'cr-week' + (on ? ' active' : ''), type: 'button', role: 'tab', 'aria-selected': on ? 'true' : 'false' }, [
        weekLabel(r),
        el('span', { class: 'cr-week-st' }, String(r.statusLabel || '')),
      ]);
      b.addEventListener('click', () => { selectedId = r.id; repaint(); });
      chips.appendChild(b);
    }
    container.appendChild(chips);
  }

  // 시안 안내
  if (rep.status !== 'confirmed' && rep.note) {
    container.appendChild(el('div', { class: 'cr-notice' }, [
      el('span', { class: 'cr-notice-tag' }, String(rep.statusLabel || '시안')),
      el('span', {}, String(rep.note)),
    ]));
  }

  container.appendChild(metaCard(rep, reports));

  // 핵심 KPI
  container.appendChild(el('h3', { class: 'sub-title' }, '핵심 KPI 요약 · 주간 / 월간 누적'));
  const kpis = el('div', { class: 'cr-kpis' }, [
    channelCard('threads', rep.metrics && rep.metrics.threads),
    channelCard('instagram', rep.metrics && rep.metrics.instagram),
  ]);
  container.appendChild(kpis);

  container.appendChild(cumulativeTable(rep));

  const sum = summaryGroup(rep);
  if (sum) container.appendChild(sum);

  // 누적 추이 그래프
  container.appendChild(el('h3', { class: 'sub-title' }, '누적 추이 그래프 · 기간 누르면 값 표시'));
  const charts = el('div', { class: 'cr-charts' }, trendCharts(data, rep));
  container.appendChild(charts);

  // 일간 상세
  const daily = dailyDetails(rep);
  if (daily.length) {
    container.appendChild(el('h3', { class: 'sub-title' }, '일간 상세 (' + weekLabel(rep) + ')'));
    for (const d of daily) container.appendChild(d);
  }

  // 인기 콘텐츠 & 다음 주
  const hl = highlightsGroup(rep);
  if (hl) {
    container.appendChild(el('h3', { class: 'sub-title' }, '인기 콘텐츠 · 다음 주 실행 포인트'));
    container.appendChild(hl);
  }

  container.appendChild(el('div', { class: 'cr-hint' }, [
    '매주 월요일 새 회차를 누적하면 이 탭의 추이 그래프가 자동으로 이어집니다. 데이터는 ',
    el('code', {}, 'data/content-reports.json'),
    ' 의 ',
    el('code', {}, 'reports'),
    ' 배열에 추가하고, 같은 날짜 값은 최신 회차가 우선합니다.',
  ]));
}

let selectedId = null;

/** 콘텐츠 보고서 탭 본문 — data: content-reports.json 객체 */
export function contentReportsView(data) {
  const reports = sortedReports(data);
  const root = el('div', { class: 'cr' });
  if (!reports.length) {
    root.appendChild(el('div', { class: 'empty' }, '아직 등록된 콘텐츠 보고서가 없어요.'));
    return root;
  }
  if (!selectedId || !reports.some((r) => r.id === selectedId)) selectedId = reports[reports.length - 1].id;

  const body = el('div', {});
  const paint = () => {
    const rep = reports.find((r) => r.id === selectedId) || reports[reports.length - 1];
    body.textContent = '';
    try {
      buildReport(data, rep, reports, body, paint);
    } catch (e) {
      body.appendChild(el('div', { class: 'empty' }, '콘텐츠 보고서를 표시하는 중 문제가 생겼어요.'));
    }
  };
  root.appendChild(body);
  paint();
  return root;
}
