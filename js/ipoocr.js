// 공모주 캡처(증권사 앱 화면)에서 읽은 글 → 청약 / 배정 / 매도 내용. 기기 안에서 규칙으로만 정리해요 (무료, AI 없음).
import { dateOf } from './quick.js?v=202612151640b';

const N = s => +String(s ?? '').replace(/[^\d]/g, '') || 0;
const nmK = s => String(s || '').replace(/\(주\)|㈜|주식회사|\(.*?\)|[\s·.,\-_]/g, '').toLowerCase();

// 증권사 이름 (앱 이름·줄임말 포함)
const BROKERS = [
  ['한국투자증권', /한국투자|한투|뱅키스/], ['미래에셋증권', /미래에셋|m-?stock/i], ['NH투자증권', /NH투자|NH증권|나무증권|NAMUH/i], ['KB증권', /KB증권|KB\s*M-?able|마블|국민/i],
  ['삼성증권', /삼성증권|mPOP|엠팝/i], ['신한투자증권', /신한/], ['키움증권', /키움|영웅문/], ['대신증권', /대신|크레온|CREON/i], ['하나증권', /하나증권|하나원큐/],
  ['유안타증권', /유안타|티레이더/], ['DB증권', /DB증권|DB금융|디비/i], ['신영증권', /신영/], ['IBK투자증권', /IBK|기업은행/i], ['교보증권', /교보증권/], ['iM증권', /iM증권|하이투자/i],
  ['SK증권', /SK증권/i], ['유진투자증권', /유진/], ['한화투자증권', /한화/], ['현대차증권', /현대차/], ['LS증권', /LS증권|이베스트/i], ['상상인증권', /상상인/],
  ['BNK투자증권', /BNK/i], ['다올투자증권', /다올/], ['케이프투자증권', /케이프/], ['토스증권', /토스/],
];
export const brokerOf = t => (BROKERS.find(([, re]) => re.test(t)) || [''])[0];

// 글자 읽기가 자주 틀리는 글자도 받아 줘요 (수량→수랑, 단가→단기 등)
const Q = '수[량랑양]', G = '금[액엑]', D = '단[가기]';
const NUM = /\d{1,3}(?:,\d{3})+|\d+/;
/** 라벨이 있는 줄에서 숫자 (같은 줄 뒤쪽, 없으면 다음 줄) */
function val(lines, re, unit = '') {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re); if (!m) continue;
    for (const s of [lines[i].slice(m.index + m[0].length), lines[i + 1] || '']) {
      const u = unit ? s.match(new RegExp('(' + NUM.source + ')\\s*' + unit)) : null;
      const x = u ? u[1] : s.match(NUM)?.[0];
      if (x && !/^\s*[:：]?\s*\d{1,2}[./:]\d{1,2}/.test(s)) return N(x);
    }
  }
  return 0;
}

/**
 * 한 장의 글 → { stage: 'sub'|'alloc'|'sell'|'', broker, date, shares, amount, dep, fee, alloc, allocAmt, refundAmt, sellQty, sellPrice, sellAmt, sellCost, profit }
 * stage: 청약(신청) / 배정(결과) / 매도(체결)
 */
export function parseIpo(text) {
  const lines = String(text || '').split(/\n+/).map(l => l.replace(/[|]/g, ' ').replace(/\s+/g, ' ').replace(/([가-힣])\s+(?=[가-힣])/g, '$1').trim()).filter(Boolean);
  const all = lines.join('\n');
  const o = { broker: brokerOf(all), date: dateOf(all) || '' };
  const sell = /매도|실현손익|정산금액/.test(all) || (/체결/.test(all) && /단가|체결가/.test(all) && !/청약/.test(all));
  const alloc = /배정/.test(all);
  o.stage = sell ? 'sell' : alloc ? 'alloc' : /청약|증거금/.test(all) ? 'sub' : '';
  if (o.stage === 'sub' || o.stage === 'alloc') {
    const sq = new RegExp(`(청약|신청)\\s*(${Q}|주수)`);
    o.shares = val(lines, sq, '주') || val(lines, sq);
    o.amount = val(lines, new RegExp(`(청약|신청)\\s*${G}`));
    o.dep = val(lines, /(청약\s*)?증거금(?!\s*률|\s*율)/);
    o.fee = val(lines, /(청약\s*)?수수료/);
  }
  if (o.stage === 'alloc') {
    const aq = new RegExp(`배정\\s*(${Q}|주수|주식\\s*수)|최종\\s*배정`);
    o.alloc = val(lines, aq, '주') || val(lines, aq) || undefined;
    o.allocAmt = val(lines, new RegExp(`배정\\s*${G}`));
    o.refundAmt = val(lines, new RegExp(`(환불|반환)\\s*(${G}|금)`));
    if (!o.alloc && new RegExp(`배정\\s*(${Q}|주수)?\\s*[:：]?\\s*0\\s*주`).test(all)) o.alloc = 0;
  }
  if (o.stage === 'sell') {
    o.sellQty = val(lines, new RegExp(`(체결|매도)\\s*(${Q}|주수)`), '주') || val(lines, new RegExp(`(체결|매도)\\s*(${Q}|주수)|${Q}`));
    o.sellPrice = val(lines, new RegExp(`(체결|매도|평균)\\s*(${D}|가격|가)(?!\\s*${G})|${D}`));
    o.sellAmt = val(lines, new RegExp(`(체결|매도|거래)\\s*${G}`));
    const fee = val(lines, /(매도\s*)?수수료/), tax = val(lines, /제세금|거래세|세금|농특세/);
    o.sellCost = fee + tax || 0; o.sellCostRead = !!(fee || tax);
    o.profit = val(lines, /실현\s*손익|매매\s*손익|손익\s*금액/);
    if (o.profit && /실현\s*손익[^\n]*[-−]|손익[^\n]*[-−]\s*\d/.test(all)) o.profit = -o.profit;
    if (!o.sellPrice && o.sellAmt && o.sellQty) o.sellPrice = Math.round(o.sellAmt / o.sellQty);
    if (o.sellPrice && o.sellQty && o.sellAmt && Math.abs(o.sellPrice * o.sellQty / o.sellAmt - 1) > .1) o.sellPrice = Math.round(o.sellAmt / o.sellQty); // 서로 안 맞으면 금액÷수량
  }
  if (o.stage === 'sub' && !o.shares && o.amount && o.dep && o.dep < o.amount) { /* 수량을 못 읽으면 앱에서 공모가로 계산 */ }
  return o;
}

/** 여러 장 합치기 (앞에서 읽은 값을 뒤에서 비어 있지 않은 값으로 채움) */
export function mergeIpo(list) {
  const order = { sub: 1, alloc: 2, sell: 3 }, out = {};
  for (const o of list.filter(o => o.stage).sort((a, b) => order[a.stage] - order[b.stage])) {
    for (const [k, v] of Object.entries(o)) if (v || (k === 'alloc' && v === 0 && out.alloc == null)) out[k] = v;
  }
  return out;
}

/** 글 속에 이름이 나오는 종목 찾기 */
export function stockOf(texts, items) {
  const t = nmK(texts.join(' '));
  const hit = items.map(i => ({ i, k: nmK(i.name) })).filter(x => x.k.length >= 2 && t.includes(x.k)).sort((a, b) => b.k.length - a.k.length)[0];
  return hit ? hit.i : null;
}
