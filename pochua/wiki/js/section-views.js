/* Display-only projection. Keep document sections/item IDs untouched for edits,
   the classifier and read-only snapshots created before this release. */
const compact = (s) => String(s || '').toLowerCase().replace(/[\s·ㆍ/&,()\[\]_-]+/g, '');
const isLegacy = (s) => /^(마케팅판매채널|마케팅및판매채널|marketingsales)$/.test(compact(s.title || s.id));
const itemsOf = (s) => Array.isArray(s.items) ? s.items : [];

export function isSalesItem(item) {
  const label = String(item.label || '').normalize('NFKC').trim();
  // Use the title, not the long body: a marketing plan may mention stores and vice versa.
  if (/^(?:판매|유통)\s*(?:목표\s*)?채널|^목표\s*판매\s*채널|^입점\s*목표\s*채널/.test(label)) return true;
  const marketing = /광고|콘텐츠|인플루언서|[시씨]딩|체험단|마케팅|프로모션|벤치마킹|리서치|후기|운영안|크리에이터|티저|캠페인|\bSNS\b|\bSEO\b/i;
  if (marketing.test(label)) return false;
  if (item.kind === 'targets' || /^(?:네이버\s*)?스마트\s*스토어|^(?:쿠팡|공식\s*몰|자사\s*몰|브랜드\s*공식몰|오픈\s*마켓|유통)(?=$|[\s·:()／/])|^(?:카카오톡?\s*(?:스토어|선물하기)|딜러(?:·밴드)?\s*공급|해외\s*수출|B2B\s*도매|올리브영|11번가|G마켓|옥션|무신사|컬리|SSG(?:\.COM)?|롯데온|크림)(?=$|[\s·:()／/])/i.test(label)) return true;
  // Store links can carry product names rather than the platform in their title.
  if (item.kind !== 'link' || !item.url) return false;
  try {
    const url = new URL(item.url);
    return /^https?:$/.test(url.protocol) && /(?:^|\.)(?:coupang\.com|smartstore\.naver\.com|brand\.naver\.com|pochua\.com|11st\.co\.kr|gmarket\.co\.kr|auction\.co\.kr|store\.kakao\.com|gift\.kakao\.com)$/.test(url.hostname);
  } catch { return false; }
}

export function wikiSectionViews(sections) {
  return (Array.isArray(sections) ? sections : []).flatMap((sec) => {
    const items = itemsOf(sec);
    const name = compact(sec.title || sec.id);
    const targets = name === '입점목표채널' || items.some((item) => item?.kind === 'targets');
    const view = { id: sec.id, sourceId: sec.id, title: sec.title || sec.id, items, role: targets ? 'targets' : name === '판매채널' ? 'sales' : '' };
    if (!isLegacy(sec)) return [view];
    const marketing = [], sales = [];
    for (const item of items) {
      if (!item) continue;
      (isSalesItem(item) ? sales : marketing).push(item);
    }
    return [
      { ...view, title: '마케팅', items: marketing, role: 'marketing' },
      { ...view, id: '__sales_channels', title: '판매채널', items: sales, role: 'sales' },
    ];
  });
}
