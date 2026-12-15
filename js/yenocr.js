// 토스 엔화 캡처에서 읽은 글 → 환전 거래(매수/매도)와 현재 환율. 기기 안에서 규칙으로만 정리해요 (무료, AI 없음).
// 환율은 모두 100엔당 원. 1엔당(9.05원)으로 적힌 것은 100을 곱해요.
import { dateOf } from './quick.js?v=202612151645b';

const N = s => +String(s).replace(/[^\d.]/g, '') || 0;
const BUY = /원화\s*[→>\-–]+\s*(엔화|JPY|외화)|KRW\s*[→>\-–]+\s*JPY|엔화\s*(채우기|충전|받기)|(엔화|JPY|외화|일본\s*엔)\s*(로|으로)?\s*환전|(엔화|외화|JPY|엔)\s*(을|를)?\s*(사기|샀|삼|구매|매수)|샀어요|살\s*때|매수|원화\s*출금/i;
const SELL = /(엔화|JPY|외화)\s*[→>\-–]+\s*(원화|KRW)|원화\s*(로|으로)\s*(환전|바꾸|바꿈|받기)|(엔화|외화|JPY|엔)\s*(을|를)?\s*(팔기|팔았|팜|판매|매도)|팔았어요|팔\s*때|매도|원화\s*입금/i;
const typeOf = s => (SELL.test(s) ? 'sell' : BUY.test(s) ? 'buy' : '');

/** 환율 (100엔당 원) 찾기 */
export function rateOf(s) {
  s = String(s).replace(/\s+/g, ' ');
  let m = s.match(/100\s*(엔|JPY|¥)\s*[=:당]?\s*(\d{3,4}(?:[.,]\d{1,2})?)/i); if (m) return N(m[2].replace(',', '.'));
  m = s.match(/1\s*(엔|JPY|¥)\s*[=:당]?\s*(\d{1,2}[.,]\d{1,4})/i); if (m) return Math.round(N(m[2].replace(',', '.')) * 1e4) / 100;
  for (const x of s.matchAll(/(?<![\d,.])(\d{3,4})[.,](\d{1,2})(?!\d)/g)) { const v = +(x[1] + '.' + x[2]); if (v >= 600 && v <= 1500) return v; }
  for (const x of s.matchAll(/(?<![\d,.])(\d{1,2})[.,](\d{2,4})\s*원/g)) { const v = +(x[1] + '.' + x[2]); if (v >= 6 && v <= 15) return Math.round(v * 1e4) / 100; }
  return 0;
}
/** 엔화 수량 */
export function yenOf(s) {
  s = String(s);
  let m = s.match(/[¥￥Y]\s?(\d{1,3}(?:[,.]\s?\d{3})+|\d{3,})/); if (m) return N(m[1].replace(/[.\s]/g, ''));
  m = s.match(/(\d{1,3}(?:,\s?\d{3})+|\d{3,})\s*(엔|JPY)(?!\s*당)/i); if (m && N(m[1]) !== 100) return N(m[1]);
  return 0;
}
/** 원화 금액 (환율처럼 소수점 있는 수는 빼요) */
export function krwOf(s) {
  for (const x of String(s).matchAll(/(?<![\d.¥￥Y])(\d{1,3}(?:,\d{3})+|\d{4,})\s*원/g)) { const v = N(x[1]); if (v >= 1000) return v; }
  return 0;
}
const timeOf = s => { const m = String(s).match(/(?<!\d)([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?!\d)/); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const lineVal = (lines, re) => { const i = lines.findIndex(l => re.test(l)); if (i < 0) return ''; const rest = lines[i].replace(re, ''); return /\d/.test(rest) ? rest : (lines[i + 1] || ''); };

function finish(t) {
  if (!t.rate && t.yen && t.krw) t.rate = Math.round(t.krw / t.yen * 1e4) / 100;
  if (!t.yen && t.krw && t.rate) t.yen = Math.round(t.krw * 100 / t.rate);
  if (t.rate && t.yen && t.krw && Math.abs(t.krw / (t.yen * t.rate / 100) - 1) > .2) {
    // 엔화 숫자 앞자리가 잘려 읽힌 경우(244,430 → 430): 원화가 맞다고 보고 엔화를 다시 계산
    if (t.krw >= 1e5 && t.yen * t.rate / 100 < t.krw * .2) t.yen = Math.round(t.krw * 100 / t.rate); else t.krw = 0; // 그 밖엔 원화를 버리고 자동 계산
  }
  return t.rate > 0 && t.yen > 0 ? t : null;
}

// 내 방식: 살 때는 50만·100만원처럼 딱 떨어지는 원화로 사요
export const roundType = krw => krw && krw % 100000 === 0 ? 'buy' : 'sell';

const isHead = l => !!dateOf(l) && !yenOf(l) && !krwOf(l) && !rateOf(l);

/** 한 장의 글 → { rate: 현재 환율|0, list: [{type,date,time,rate,yen,krw}] } */
export function parseToss(text) {
  const lines = String(text).split(/\n+/).map(l => l.replace(/[|]/g, ' ').replace(/\s+/g, ' ').replace(/([가-힣])\s+(?=[가-힣])/g, '$1').trim()).filter(Boolean), all = lines.join('\n');
  // 1) 상세 화면: 「적용 환율」·「거래 외화 금액」·「원화 입금/출금 금액」·「일시」
  if (/적용\s*환율|거래\s*외화|외화\s*금액/.test(all)) {
    const type = /원화\s*입금/.test(all) ? 'sell' : /원화\s*출금/.test(all) ? 'buy' : typeOf(all) || 'buy';
    const when = lineVal(lines, /일시|거래\s*일|날짜/) || all;
    const t = finish({ type, date: dateOf(when) || dateOf(all), time: timeOf(when) || timeOf(all), rate: rateOf(lineVal(lines, /적용\s*환율/)) || rateOf(all),
      yen: yenOf(lineVal(lines, /거래\s*외화\s*금액|외화\s*금액/)) || N(lineVal(lines, /거래\s*외화\s*금액|외화\s*금액/).match(/\d{1,3}(?:,\d{3})+|\d{3,}/)?.[0]) || yenOf(all),
      krw: krwOf(lineVal(lines, /원화\s*(입금|출금)\s*금액|원화\s*금액/)) || krwOf(all) });
    return { rate: 0, list: t ? [t] : [] };
  }
  // 1-2) 환전 완료 화면: 「보낸(내는) 금액」·「받은(는) 금액」 → 받은 쪽이 원화면 매도, 엔화면 매수
  if (/받(은|는)\s*금액|보낸\s*금액|보내는\s*금액|환전\s*(완료|했어요)/.test(all)) {
    const got = lineVal(lines, /받(은|는)\s*금액/), sent = lineVal(lines, /보(낸|내는)\s*금액/);
    let type = typeOf(all);
    if (got) type = yenOf(got) || /엔|JPY|¥/.test(got) ? 'buy' : /원/.test(got) ? 'sell' : type;
    const yen = yenOf(got) || yenOf(sent) || yenOf(all), krw = krwOf(got) || krwOf(sent) || krwOf(all);
    const t = finish({ type: type || roundType(krw), date: dateOf(all) || '', time: timeOf(all), rate: rateOf(lineVal(lines, /적용\s*환율|환율/)) || rateOf(all), yen, krw });
    if (t) return { rate: 0, list: [t] };
  }
  // 2) 내역 목록: 거래 종류가 적힌 줄마다 그 아래 몇 줄에서 수량·환율·날짜를 찾아요
  const list = []; let d = '';
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], dl = dateOf(l); if (dl && !typeOf(l)) d = dl;
    const type = typeOf(l); if (!type) continue;
    let j = i + 1; while (j < lines.length && j <= i + 3 && !typeOf(lines[j]) && !isHead(lines[j])) j++;
    const blk = lines.slice(i, j).join(' ');
    const yen = yenOf(blk), big = [...blk.replace(/[¥￥Y]\s?[\d,]+/g, ' ').matchAll(/\d{1,3}(?:,\d{3}){1,}/g)].map(x => N(x[0])).find(v => v >= 10000 && v !== yen); // 「원」이 깨져 읽혀도 큰 금액은 원화로
    const t = finish({ type, date: dateOf(blk) || d, time: timeOf(blk), rate: rateOf(blk), yen, krw: krwOf(blk) || big || 0 });
    if (t) list.push(t); i = j - 1;
  }
  // 3) 종류 글자를 못 읽었어도 날짜·엔화·원화가 함께 보이면 한 건으로 (딱 떨어지는 원화면 매수, 아니면 매도)
  if (!list.length && dateOf(all)) {
    const yen = yenOf(all), krw = krwOf(all), t = yen && krw ? finish({ type: typeOf(all) || roundType(krw), date: dateOf(all), time: timeOf(all), rate: rateOf(all), yen, krw }) : null;
    if (t) return { rate: 0, list: [t] };
  }
  // 4) 거래가 없으면 환율 화면으로 보고 현재 환율만
  return { rate: list.length ? 0 : rateOf(all), list };
}
