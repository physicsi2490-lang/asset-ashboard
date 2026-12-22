// 토스 달러 캡처에서 읽은 글 → 환전 거래(매수/매도)와 현재 환율. 기기 안에서 규칙으로만 정리해요 (무료, AI 없음).
// 환율은 모두 1달러당 원. 엔화용(yenocr.js)과 같은 순서로 읽어요.
import { dateOf } from './quick.js?v=202612230210';

const N = s => +String(s).replace(/[^\d.]/g, '') || 0;
const C = '(달러|USD|외화|미국\\s*달러|\\$)';
const BUY = new RegExp(`원화\\s*[→>\\-–]+\\s*(달러|USD|외화)|KRW\\s*[→>\\-–]+\\s*USD|달러\\s*(채우기|충전|받기)|${C}\\s*(로|으로)\\s*(환전|바)|${C}\\s*환전|${C}\\s*(을|를)?\\s*(사기|샀|삼|구매|매수)|샀어요|살\\s*때|매수|원화\\s*출금`, 'i');
const SELL = new RegExp(`(달러|USD|외화)\\s*[→>\\-–]+\\s*(원화|KRW)|원화\\s*(로|으로)\\s*(환전|바|받)|판\\s*(달러|금액|외화)|^\\s*\\+\\s*[\\d,]{5,}\\s*원|${C}\\s*(을|를)?\\s*(팔기|팔았|팜|판매|매도)|팔았어요|팔\\s*때|매도|원화\\s*입금`, 'i');
// 「바꿨어요」는 OCR이 「바 겠어요」처럼 읽기도 해서 「바」까지만 봐요. 「+1,003,603원」처럼 원화가 들어오면 매도
const typeOf = s => { s = String(s); const ln = s.split('\n'); return SELL.test(s) || ln.some(l => SELL.test(l)) ? 'sell' : BUY.test(s) || ln.some(l => BUY.test(l)) ? 'buy' : ''; };
const OK = v => v >= 900 && v <= 2000; // 원·달러 환율로 말이 되는 범위 (2026.12 같은 날짜를 환율로 읽지 않게)

/** 환율 (1달러당 원) 찾기 */
export function rateOf(s) {
  s = String(s).replace(/\s+/g, ' ');
  let m = s.match(/1\s*(달러|USD|\$)\s*[=:당]?\s*(\d{1}[,.]?\d{3}(?:\.\d{1,2})?)/i); if (m) { const v = N(m[2].replace(/,(?=\d{3})/, '')); if (OK(v)) return v; }
  const dec = /(?<![\d,.$])(\d)[,]?(\d{3})\.(\d{1,2})(?![.\d])/g; // 2026.12.17 같은 날짜는 빼요
  // 「환율」이 적힌 줄을 먼저 봐요
  const near = s.match(/환율[^\d]{0,12}([\d,.\s]{4,12})/); if (near) { for (const x of near[1].matchAll(dec)) { const v = +(x[1] + x[2] + '.' + x[3]); if (OK(v)) return v; } const v = N(near[1].replace(/,/g, '')); if (OK(v)) return v; }
  for (const x of s.matchAll(dec)) { const v = +(x[1] + x[2] + '.' + x[3]); if (OK(v)) return v; }
  return 0;
}
/** 달러 수량 (센트까지) */
export function usdOf(s) {
  // OCR이 「680.04」를 「680,04」로 읽기도 해요: 콤마 뒤 숫자가 딱 2개면 소수점으로
  s = String(s).replace(/(\d),(\d{2})(?!\d)/g, '$1.$2');
  const A = '(\\d{1,3}(?:,\\d{3})*(?:\\.\\d{1,2})?|\\d+(?:\\.\\d{1,2})?)', got = [];
  // 「$680.04」「USD 680.04」 (앞 숫자에 붙은 USD는 「680.04 USD」의 꼬리라 빼요)
  for (const m of s.matchAll(new RegExp(`(?<![\\d.]\\s?)(?:US\\$|\\$|USD)\\s?${A}`, 'gi'))) got.push([m.index, m[1]]);
  // 「680.04달러」「680.04 USD」 (1달러당은 빼요)
  for (const m of s.matchAll(new RegExp(`${A}\\s*(?:달러|USD|불)(?!\\s*당)`, 'gi'))) got.push([m.index, m[1]]);
  // 「$」를 S로 잘못 읽은 경우 (센트가 있을 때만)
  for (const m of s.matchAll(/(?<![\w\d])[S§]\s?(\d{1,3}(?:,\d{3})*\.\d{2})(?!\d)/g)) got.push([m.index, m[1]]);
  got.sort((a, b) => a[0] - b[0]);
  for (const [i, v] of got) {
    const n = N(v.replace(/,/g, '')); if (!(n > 1)) continue;
    if (/보유|잔액|잔고|남은|가능/.test(s.slice(Math.max(0, i - 10), i))) continue; // 「보유 달러 0.00달러」 같은 잔액은 빼요
    return n;
  }
  return 0;
}
/** 원화 금액 (환율처럼 소수점 있는 수, 1만원 미만은 빼요) */
export function krwOf(s) {
  for (const x of String(s).matchAll(/(?<![\d.$])(\d{1,3}(?:,\d{3})+|\d{5,})\s*원/g)) { const v = N(x[1]); if (v >= 10000) return v; }
  return 0;
}
const timeOf = s => { const m = String(s).match(/(?<!\d)([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?!\d)/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const lineVal = (lines, re) => { const i = lines.findIndex(l => re.test(l)); if (i < 0) return ''; const rest = lines[i].replace(re, ''); return /\d/.test(rest) ? rest : (lines[i + 1] || ''); };

function finish(t) {
  if (!t.rate && t.usd && t.krw) t.rate = Math.round(t.krw / t.usd * 100) / 100;
  if (!t.usd && t.krw && t.rate) t.usd = Math.round(t.krw / t.rate * 100) / 100;
  if (t.rate && t.usd && t.krw && Math.abs(t.krw / (t.usd * t.rate) - 1) > .2) {
    // 달러 숫자 앞자리가 잘려 읽힌 경우(244,430 → 430): 원화가 맞다고 보고 달러를 다시 계산
    if (t.krw >= 1e5 && t.usd * t.rate < t.krw * .2) t.usd = Math.round(t.krw / t.rate * 100) / 100; else t.krw = 0; // 그 밖엔 원화를 버리고 자동 계산
  }
  return t.rate > 0 && t.usd > 0 ? t : null;
}

// 내 방식: 살 때는 50만·100만원처럼 딱 떨어지는 원화로 사요
export const roundType = krw => krw && krw % 100000 === 0 ? 'buy' : 'sell';

const isHead = l => !!dateOf(l) && !usdOf(l) && !krwOf(l) && !rateOf(l);

/** 한 장의 글 → { rate: 현재 환율|0, list: [{type,date,time,rate,usd,krw}] } */
export function parseToss(text) {
  const lines = String(text).split(/\n+/).map(l => l.replace(/[|]/g, ' ').replace(/\s+/g, ' ').replace(/([가-힣])\s+(?=[가-힣])/g, '$1').trim()).filter(Boolean), all = lines.join('\n');
  // 1) 상세 화면: 「적용 환율」·「거래 외화 금액」·「원화 입금/출금 금액」·「일시」
  if (/적용\s*환율|거래\s*외화|외화\s*금액/.test(all)) {
    const type = /원화\s*입금/.test(all) ? 'sell' : /원화\s*출금/.test(all) ? 'buy' : typeOf(all);
    const when = lineVal(lines, /일시|거래\s*일|날짜/) || all;
    const t = finish({ type, date: dateOf(when) || dateOf(all), time: timeOf(when) || timeOf(all), rate: rateOf(lineVal(lines, /적용\s*환율/)) || rateOf(all),
      usd: usdOf(lineVal(lines, /거래\s*외화\s*금액|외화\s*금액/)) || N(lineVal(lines, /거래\s*외화\s*금액|외화\s*금액/).match(/\d{1,3}(?:,\d{3})+|\d{3,}/)?.[0]) || usdOf(all),
      krw: krwOf(lineVal(lines, /원화\s*(입금|출금)\s*금액|원화\s*금액/)) || krwOf(all) });
    if (t && !t.type) t.type = roundType(t.krw); // 종류를 못 읽으면: 딱 떨어지는 원화면 매수, 아니면 매도
    return { rate: 0, list: t ? [t] : [] };
  }
  // 1-2) 환전 완료 화면: 「보낸(내는) 금액」·「받은(는) 금액」 → 받은 쪽이 원화면 매도, 달러면 매수
  if (/받(은|는)\s*금액|보낸\s*금액|보내는\s*금액|환전\s*(완료|했어요)/.test(all)) {
    const got = lineVal(lines, /받(은|는)\s*금액/), sent = lineVal(lines, /보(낸|내는)\s*금액/);
    let type = typeOf(all);
    if (got) type = usdOf(got) || /달러|USD|\$/.test(got) ? 'buy' : /원/.test(got) ? 'sell' : type;
    const usd = usdOf(got) || usdOf(sent) || usdOf(all), krw = krwOf(got) || krwOf(sent) || krwOf(all);
    const t = finish({ type: type || roundType(krw), date: dateOf(all) || '', time: timeOf(all), rate: rateOf(lineVal(lines, /적용\s*환율|환율/)) || rateOf(all), usd, krw });
    if (t) return { rate: 0, list: [t] };
  }
  // 2) 내역 목록: 거래 종류가 적힌 줄마다 그 아래 몇 줄에서 수량·환율·날짜를 찾아요
  const list = []; let d = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], dl = dateOf(l); if (dl && !typeOf(l)) d = dl;
    const type = typeOf(l); if (!type) continue;
    let j = i + 1; while (j < lines.length && j <= i + 3 && !typeOf(lines[j]) && !isHead(lines[j])) j++;
    const blk = lines.slice(i, j).join(' ');
    const usd = usdOf(blk), big = [...blk.replace(/\$\s?[\d,.]+/g, ' ').matchAll(/\d{1,3}(?:,\d{3}){1,}/g)].map(x => N(x[0])).find(v => v >= 10000 && v !== usd); // 「원」이 깨져 읽혀도 큰 금액은 원화로
    // 날짜·시각 줄이 거래 아래에 따로 있으면 그것도 봐요 (예: 「달러를 샀어요 … 12.17 10:31」)
    // (위에 날짜 머리줄이 없을 때만: 있으면 아래 줄은 다음 거래의 날짜예요)
    const tail = !d && !dateOf(blk) && j < lines.length && isHead(lines[j]) ? lines[j] : '';
    const t = finish({ type, date: dateOf(blk) || d || dateOf(tail), time: timeOf(blk) || timeOf(tail), rate: rateOf(blk), usd, krw: krwOf(blk) || big || 0 });
    if (t) list.push(t); i = j - 1;
  }
  // 3) 종류 글자를 못 읽었어도 날짜·달러·원화가 함께 보이면 한 건으로 (딱 떨어지는 원화면 매수, 아니면 매도)
  // (날짜가 없어도 달러·원화가 보이면 한 건으로: 날짜는 오늘로, 확인 화면에서 고칠 수 있어요)
  if (!list.length) {
    const usd = usdOf(all), krw = krwOf(all), date = dateOf(all) || lines.map(dateOf).find(Boolean) || '';
    const t = usd && krw ? finish({ type: typeOf(all) || roundType(krw), date, time: timeOf(all), rate: rateOf(all), usd, krw }) : null;
    if (t) return { rate: 0, list: [t] };
  }
  // 4) 거래가 없으면 환율 화면으로 보고 현재 환율만
  return { rate: list.length ? 0 : rateOf(all), list };
}
