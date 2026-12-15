// 주식 계좌: 보유 종목(코드·수량·평균단가) + 예수금. 시세는 예약 작업이 shared/prices/items 에 넣어 줍니다.
import * as db from './db.js?v=202612151600b';
import { esc, num } from './util.js?v=202612151600b';

export const isKR = c => /^\d[0-9A-Z]{5}$/.test(c);
export const norm = c => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
// 자주 쓰는 국내 종목은 이름으로 넣어도 코드로 바꿔 줘요 (그 밖의 종목은 시세가 한 번 들어온 이름도 알아봐요)
const NAMES = { 삼성전자: '005930', 삼성전자우: '005935', SK하이닉스: '000660', LG에너지솔루션: '373220', 삼성바이오로직스: '207940', 현대차: '005380', 현대자동차: '005380', 기아: '000270',
  셀트리온: '068270', NAVER: '035420', 네이버: '035420', 카카오: '035720', 카카오뱅크: '323410', POSCO홀딩스: '005490', 포스코홀딩스: '005490', LG화학: '051910', 삼성SDI: '006400',
  KB금융: '105560', 신한지주: '055550', 하나금융지주: '086790', 우리금융지주: '316140', 삼성물산: '028260', 현대모비스: '012330', 한국전력: '015760', SK텔레콤: '017670', KT: '030200',
  LG전자: '066570', HMM: '011200', 삼성생명: '032830', 삼성화재: '000810', 크래프톤: '259960', 에코프로비엠: '247540', 에코프로: '086520', 한화에어로스페이스: '012450',
  HD현대중공업: '329180', 두산에너빌리티: '034020', 포스코퓨처엠: '003670', 알테오젠: '196170', KODEX200: '069500', KODEX레버리지: '122630', 'TIGER미국S&P500': '360750', 'TIGERS&P500': '360750', 'TIGER미국나스닥100': '133690' };
const CODE_NAME = Object.fromEntries(Object.entries(NAMES).reverse().map(([n, c]) => [c, n]));
/** 보여 줄 종목 이름: 시세에 들어온 이름 → 입력한 이름 → 아는 이름 → (모르면) 코드 */
export const nameOf = h => { const c = resolve(h.code) || h.code, p = db.get('prices', c); return p?.name || h.name || CODE_NAME[c] || (isName(h.code) ? h.code : '') || c; };
let LIST = [], BYNAME = new Map();
/** 종목 목록을 불러와 이름 찾기·자동완성에 써요 */
export async function loadList() { if (LIST.length) return; const l = await db.stockList(); if (l.length) { LIST = l; BYNAME = new Map(l.map(([c, n]) => [norm(n), c])); } }
/** 자동완성: 입력한 글자가 들어간 종목 (앞부분이 맞는 것 먼저) */
export function suggest(q) {
  const k = norm(q); if (!k) return [];
  const pool = new Map(LIST.map(([c, n]) => [c, n]));
  for (const [n, c] of Object.entries(NAMES)) if (!pool.has(c)) pool.set(c, n);
  for (const p of db.all('prices')) if (p.code && isKR(p.code) && p.name && !pool.has(p.code)) pool.set(p.code, p.name);
  const out = [];
  for (const [c, n] of pool) { const nn = norm(n); const i = nn.indexOf(k); if (i >= 0 || c.startsWith(k)) out.push([c, n, i === 0 || c.startsWith(k) ? 0 : 1, nn.length]); }
  return out.sort((a, b) => a[2] - b[2] || a[3] - b[3]).slice(0, 8);
}
const okCode = c => /^[0-9A-Z.\-]{1,12}$/.test(c);
// 국내 ETF 브랜드로 시작하거나 한글·&가 있으면 국내 종목 이름으로 봐요 (예: TIGERS&P500, KODEX200)
export const KR_ETF = /^(KODEX|TIGER|SOL|ACE|RISE|KBSTAR|HANARO|ARIRANG|PLUS|KIWOOM|KOSEF|TIMEFOLIO|WON|BNK|UNICORN|1Q|TRUSTON|HK|FOCUS|마이다스)/;
export const isName = c => /[가-힣&]/.test(c) || (KR_ETF.test(c) && !isKR(c));
/** 입력한 코드·티커·이름을 시세용 키로. 모르는 이름은 이름 그대로(예약 작업이 코드를 찾아 그 이름으로 시세를 넣어 줘요). 12자 넘는 이름은 null */
export function resolve(input) {
  const c = norm(input); if (!c) return '';
  if (NAMES[c]) return NAMES[c];
  if (okCode(c) && !isName(c)) return c;
  if (BYNAME.has(c)) return BYNAME.get(c);
  if (db.get('prices', c)) return c;
  const hit = db.all('prices').find(p => p.id && isKR(p.id) && norm(p.name) === c);
  if (hit) return hit.id;
  return c.length <= 12 ? c : null;
}
const fx = () => db.get('prices', 'USDKRW')?.price || 0;

/** 한 종목의 원화 평가: { price(현지), krw(평가금액), cost(원화 매입금액), name, live(시세 있음), chg(전일 대비 %) } */
export function quote(h) {
  const code = resolve(h.code) || h.code, p = db.get('prices', code), kr = p?.currency ? p.currency === 'KRW' : isKR(code) || isName(code), r = kr ? 1 : (fx() || 0);
  const price = p?.price || num(h.avg) || 0, qty = num(h.qty);
  const toKrw = v => kr ? v : r ? v * r : 0;
  return {
    name: nameOf(h), price, live: !!p?.price, kr,
    krw: toKrw(price * qty), cost: toKrw(num(h.avg) * qty), hasAvg: num(h.avg) > 0,
    chg: p?.price && p?.prev ? (p.price / p.prev - 1) * 100 : null, at: p?.at || 0,
  };
}
export const isStockAcct = a => a.cat === 'stock' && Array.isArray(a.holdings) && a.holdings.length > 0;
/** 계좌 평가금액(원). 주식 계좌에 종목이 있으면 시세로 계산, 아니면 직접 넣은 금액 */
export function acctValue(a) {
  if (!isStockAcct(a)) return num(a.value);
  return Math.round(num(a.cash) + a.holdings.reduce((s, h) => s + quote(h).krw, 0));
}
export function acctSummary(a) {
  // 평균단가를 넣은 종목만 손익에 넣어요 (평균단가는 선택)
  const qs = a.holdings.map(quote), wa = qs.filter(q => q.hasAvg), cost = wa.reduce((s, q) => s + q.cost, 0), val = wa.reduce((s, q) => s + q.krw, 0);
  const at = Math.max(0, ...qs.map(q => q.at)), waiting = qs.filter(q => !q.live).length;
  return { pl: val - cost, pct: cost ? (val / cost - 1) * 100 : 0, hasPl: cost > 0, at, waiting, n: qs.length };
}
const ago = t => { if (!t) return ''; const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const w = n => Math.round(n).toLocaleString('ko-KR');
const sg = n => (n > 0 ? '+' : n < 0 ? '−' : '') + w(Math.abs(n));
const pc = n => (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n).toFixed(2) + '%';
const cls = n => n > 0 ? 'up' : n < 0 ? 'dn' : ''; // 국내 증권 앱처럼 오르면 빨강, 내리면 파랑

/** 펼친 계좌 (화면을 다시 그려도 유지) */
export const open = new Set();
/** 자산 탭: 계좌 아래 보유 종목 줄 (계좌를 누르면 펼쳐져요) */
export function holdingsHtml(a) {
  const s = acctSummary(a);
  return `<div class="holds" data-holds="${esc(a.id)}"${open.has(a.id) ? '' : ' hidden'}>${a.holdings.map(h => { const q = quote(h), pl = q.krw - q.cost, pr = q.price ? (q.kr ? w(q.price) + '원' : '$' + q.price.toFixed(2)) : ''; return `<div class="hold"><span class="t"><b>${esc(q.name)}</b><small>${num(h.qty).toLocaleString('ko-KR')}주${pr ? ' · ' + pr : ''}${q.chg != null ? ` <span class="${cls(q.chg)}">${pc(q.chg)}</span>` : q.live ? '' : ' · 시세 대기'}</small></span><span class="a"><b class="num">${q.krw || q.live ? w(q.krw) : '—'}</b>${q.hasAvg && q.live ? `<small class="num ${cls(pl)}">${sg(pl)}</small>` : ''}</span></div>`; }).join('')}
    <div class="hold foot"><small class="mut">${num(a.cash) ? `예수금 ${w(num(a.cash))}원 · ` : ''}${s.hasPl ? `평가손익 <b class="${cls(s.pl)}">${sg(s.pl)}원 (${pc(s.pct)})</b>` : '시세 자동 반영'}${s.at ? ` · ${ago(s.at)} 시세` : ''}${s.waiting ? ` · ${s.waiting}종목 시세 대기(다음 자동 업데이트 때 채워져요)` : ''}</small><button class="txt" data-act="editAcct" data-id="${esc(a.id)}">계좌 수정</button></div></div>`;
}

/** 입력 시트: 종목 줄 */
export const holdRow = (h = {}) => `<div class="row hrow"><label class="grow">종목 (코드·이름·티커)<input name="h_code" value="${esc(h.code ? (h.name || CODE_NAME[h.code] || h.code) : '')}" placeholder="005930·삼성전자·AAPL" autocapitalize="characters" autocomplete="off" maxlength="40"><div class="sugg" hidden></div></label>
  <label style="width:6.5em">수량<input name="h_qty" inputmode="decimal" value="${h.qty ?? ''}"></label>
  <label style="width:8em">평균단가(선택)<input name="h_avg" inputmode="decimal" value="${h.avg ?? ''}" placeholder="원 / $"></label>
  <button type="button" class="txt dan" data-act="holdRm" aria-label="종목 빼기">×</button></div>`;
export function stockSection(a) {
  return `<div class="stockbox"${a.cat === 'stock' ? '' : ' hidden'}><p class="sub">보유 종목</p><p class="mut sm">종목 이름(예: 삼성전자)이나 종목코드(005930), 해외 티커(AAPL)와 수량만 넣으면 총 금액은 시세로 자동 계산돼요. 평균단가를 넣으면 수익률도 보여 드려요. 종목 칸에 이름 첫 글자를 넣으면 맞는 종목이 떠요. 눌러서 고르세요.</p>
    <div id="holdRows">${(a.holdings?.length ? a.holdings : [{}]).map(holdRow).join('')}</div>
    <div class="row"><button type="button" data-act="holdAdd">+ 종목 추가</button></div>
    <label>예수금(원, 선택)<input name="cash" data-money inputmode="numeric" value="${num(a.cash) ? w(num(a.cash)) : ''}" placeholder="주문 가능 현금"></label></div>`;
}
/** 시트에서 종목 읽기 */
export function suggestHtml(q) {
  return suggest(q).map(([c, n]) => `<button type="button" data-act="pickStock" data-name="${esc(n)}"><b>${esc(n)}</b><small>${esc(c)}</small></button>`).join('');
}
export function readHoldings(fd) {
  const c = fd.getAll('h_code'), q = fd.getAll('h_qty'), v = fd.getAll('h_avg'), out = [];
  out.bad = [];
  c.forEach((raw, i) => { const qty = num(q[i]); if (!String(raw).trim() || !(qty > 0)) return; const code = resolve(raw);
    if (!code) { out.bad.push(String(raw).trim()); return; }
    const nm = String(raw).trim().replace(/\s+/g, ' ');
    out.push({ code, ...(isName(nm) ? { name: nm } : {}), qty, avg: num(v[i]) || 0, market: isKR(code) || isName(code) ? 'KR' : 'US' }); });
  return out;
}
export function requestPrices(hs) { for (const h of hs) { const c = resolve(h.code); if (c) db.wantPrice(c, isKR(c) || isName(c) ? 'KR' : 'US'); } }
/** 이미 저장된 종목 중 아직 시세가 없는 것은 화면을 열 때 한 번 더 요청 (이름으로 넣은 종목 자동 연결용) */
const asked = new Set();
export function ensurePrices(accts) {
  for (const a of accts) for (const h of a.holdings || []) { const c = resolve(h.code); if (c && !db.get('prices', c)?.price && !asked.has(c)) { asked.add(c); requestPrices([h]); } }
}
