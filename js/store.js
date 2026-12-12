// 데이터 모델 + 계산. 모든 데이터는 이 기기의 localStorage에만 저장됩니다.
import { num, today, thisYm, addMonths, addDays, uid, parseCSV } from './util.js';

const KEY = 'asset-dashboard-v1';

export const CATS = [
  { id: 'cash', label: '현금·예금', color: 'var(--s1)', hex: '#338ced' },
  { id: 'stock', label: '주식·ETF', color: 'var(--s2)', hex: '#e76624' },
  { id: 'yen', label: '엔화', color: 'var(--s3)', hex: '#00a888' },
  { id: 'realty', label: '부동산', color: 'var(--s4)', hex: '#d28e05' },
  { id: 'pension', label: '연금·보험', color: 'var(--s5)', hex: '#e24d8b' },
  { id: 'crypto', label: '코인', color: 'var(--s6)', hex: '#0aac23' },
  { id: 'etc', label: '기타', color: 'var(--s7)', hex: '#9887ef' },
];
export const DEBT = { id: 'debt', label: '대출·부채' };
export const ACCT_CATS = [...CATS.filter(c => c.id !== 'yen'), DEBT];
export const catOf = id => CATS.find(c => c.id === id) || (id === 'debt' ? DEBT : CATS[CATS.length - 1]);

export const DEFAULT_LINKS = {
  ipo: 'https://claude.ai/artifact/8DWFUbyLQnjRHEBwL3SGVA',
  sol: 'https://claude.ai/artifact/A8yWBRoFe5v2dvP8TKpCqv',
  yen: '',
};

const blank = () => ({
  v: 1,
  accounts: [],          // {id, name, cat, value, memo, updatedAt}
  yen: { lots: [], rate: null }, // lots: {id, date, type:'buy'|'sell', jpy, rate(100엔당 원), fee, memo}; rate: {value, at, src}
  ipo: null,             // 공모주 원큐 백업 원본 {at, set, ipos, loans, brokers, importedAt}
  sol: null,             // {entries:[{date, who, kind, cat, source, amount, memo}], importedAt}
  history: {},           // {'2026-12': {net, assets, debt, by:{cat:value}, manual?}}
  links: { ...DEFAULT_LINKS },
  sample: false,
});

export let S = load();
function load() {
  try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); if (v && v.v === 1) return { ...blank(), ...v, links: { ...DEFAULT_LINKS, ...(v.links || {}) } }; } catch { }
  return blank();
}
export function save() {
  snapshot();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { console.warn('저장 실패', e); }
}
export function replaceAll(v) { S = { ...blank(), ...v, links: { ...DEFAULT_LINKS, ...(v.links || {}) } }; save(); }
export function wipe() { S = blank(); localStorage.removeItem(KEY); }

/* ---------- 엔화 (이동평균법) ---------- */
export function yenCalc() {
  const lots = [...S.yen.lots].sort((a, b) => (a.date || '').localeCompare(b.date || '') || 0);
  let hold = 0, cost = 0, realized = 0, invested = 0;
  const rows = [];
  for (const l of lots) {
    const jpy = num(l.jpy), rate = num(l.rate), fee = num(l.fee);
    if (l.type === 'sell') {
      const avg = hold ? cost / hold : 0, q = Math.min(jpy, hold);
      const pl = q * (rate - avg * 100) / 100 - fee;
      realized += pl; cost -= avg * q; hold -= q;
      rows.push({ ...l, pl });
    } else {
      hold += jpy; cost += jpy * rate / 100 + fee; invested += jpy * rate / 100 + fee;
      rows.push({ ...l });
    }
  }
  const cur = S.yen.rate?.value || 0;
  const avgRate = hold ? cost / hold * 100 : 0;
  const value = cur ? hold * cur / 100 : cost;
  return { hold, cost, avgRate, value, unreal: cur ? value - cost : 0, realized, cur, rows: rows.reverse(), invested };
}

/* ---------- 공모주 원큐 백업 해석 ---------- */
const ACTIVE = ['청약예정', '청약완료'];
export function importIpo(text) {
  let v; try { v = JSON.parse(String(text).trim()); } catch { throw new Error('붙여넣은 글이 JSON 형식이 아닙니다. 공모주 원큐의 "전체 데이터 복사"를 다시 해 주세요.'); }
  if (v?.app !== '공모주 원큐' || !Array.isArray(v.ipos)) throw new Error('공모주 원큐 백업이 아닙니다.');
  S.ipo = { at: v.at || '', set: v.set || {}, ipos: v.ipos, loans: v.loans || [], brokers: v.brokers || [], importedAt: today() };
  save(); return v.ipos.length;
}
const diffD = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);
export function ipoCalc(year = today().slice(0, 4)) {
  if (!S.ipo) return null;
  const { ipos, set = {}, loans = [], brokers = [] } = S.ipo;
  const margin = num(set.margin) || 50, t = ((set.tax ?? 0.2) + (set.sellFee ?? 0.015)) / 100;
  const price = i => num(i.price) || num(i.bandHi);
  const need = i => (i.subs || []).reduce((a, s) => a + (num(s.dep) || num(s.shares) * price(i) * (num(i.margin) || margin) / 100), 0);
  const limOf = l => (l.kind === '증권담보' && l.val && l.ltv) ? Math.min(l.val * l.ltv / 100, l.cap || Infinity) : (l.limit || 0);
  const rate = l => (l.mode === 'fixed' || l.kind === '현금') ? 0 : num(l.rate);
  const pool = [...loans].sort((a, b) => rate(a) - rate(b));
  // 간이 이자 추정: 싼 자금원부터 채우고 청약 마감 → 환불일 일수만큼 (실제 이자를 입력했으면 그 값)
  const interestOf = i => {
    if (i.intActual !== undefined && i.intActual !== '' && i.intActual !== null) return num(i.intActual);
    const from = i.borrow || i.subEnd, to = i.repay || i.refund;
    if (!from || !to) return 0;
    const days = Math.max(0, diffD(from, to)); let left = need(i), sum = 0;
    for (const l of pool) { if (left <= 0) break; const amt = Math.min(left, Math.max(0, limOf(l) - (l.used || 0))); sum += amt * rate(l) / 100 * days / 365; left -= amt; }
    return sum;
  };
  const feeOf = i => (i.subs || []).reduce((a, s) => a + ((num(s.shares) > 0 || num(s.dep) > 0) ? (s.fee !== undefined && s.fee !== '' && s.fee !== null ? num(s.fee) : num(brokers.find(b => b.name === s.broker)?.fee)) : 0), 0);
  const sold = [];
  for (const i of ipos) {
    if (i.status !== '매도완료') continue;
    const p = price(i); let gross = 0, sh = 0;
    for (const s of i.subs || []) { const a = num(s.alloc), sp = num(s.sell); if (!a || !sp) continue; sh += a; gross += a * (sp - p) - a * sp * t; }
    const interest = interestOf(i), fees = feeOf(i);
    sold.push({ name: i.name, date: i.sellDate || i.listing || '', sh, gross, interest, fees, net: gross - interest - fees });
  }
  const active = ipos.filter(i => ACTIVE.includes(i.status));
  const td = today(), end = addDays(td, 21);
  const ev = [];
  for (const i of ipos) {
    if (i.status === '포기' || i.status === '철회') continue;
    if (i.subStart && i.subStart >= td && i.subStart <= end) ev.push({ d: i.subStart, t: '청약', name: i.name, mine: ACTIVE.includes(i.status) });
    else if (i.subStart && i.subStart < td && (i.subEnd || i.subStart) >= td) ev.push({ d: i.subEnd || i.subStart, t: '청약 마감', name: i.name, mine: ACTIVE.includes(i.status) });
    if (i.refund && i.refund >= td && i.refund <= end && ACTIVE.includes(i.status)) ev.push({ d: i.refund, t: '환불', name: i.name, mine: true });
    if (i.listing && i.listing >= td && i.listing <= end) ev.push({ d: i.listing, t: '상장', name: i.name, mine: ACTIVE.includes(i.status) });
  }
  ev.sort((a, b) => a.d.localeCompare(b.d));
  const ys = sold.filter(s => s.date.startsWith(year));
  const monthly = [...Array(12)].map((_, m) => ys.filter(s => +s.date.slice(5, 7) === m + 1).reduce((a, s) => a + s.net, 0));
  return {
    activeCount: active.length,
    tied: active.reduce((a, i) => a + need(i), 0),
    yearNet: ys.reduce((a, s) => a + s.net, 0), yearCount: ys.length,
    yearInterest: ys.reduce((a, s) => a + s.interest + s.fees, 0),
    allNet: sold.reduce((a, s) => a + s.net, 0),
    monthly, events: ev, importedAt: S.ipo.importedAt, total: ipos.length,
  };
}

/* ---------- 쏠쏠 CSV ---------- */
export function importSol(text) {
  const rows = parseCSV(text);
  if (!rows.length) throw new Error('붙여넣은 내용이 비어 있습니다.');
  const head = rows[0].map(s => s.trim());
  const idx = k => head.indexOf(k);
  const hasHead = idx('날짜') >= 0 && idx('금액') >= 0;
  const col = hasHead ? { date: idx('날짜'), who: idx('누구'), kind: idx('구분'), cat: idx('분류'), source: idx('내용'), amount: idx('금액'), memo: idx('메모') }
    : { date: 0, who: 1, kind: 2, cat: 3, source: 4, amount: 5, memo: 6 };
  const entries = [];
  for (const r of rows.slice(hasHead ? 1 : 0)) {
    const date = (r[col.date] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    let amount = num(r[col.amount]);
    const kind = (r[col.kind] || '').includes('지출') ? 'out' : 'in';
    if (kind === 'out' && amount > 0) amount = -amount; // 쏠쏠 CSV는 지출이 음수, 혹시 양수면 맞춰 줌
    entries.push({ date, who: r[col.who] || '', kind, cat: r[col.cat] || '기타', source: r[col.source] || '', amount, memo: r[col.memo] || '' });
  }
  if (!entries.length) throw new Error('읽을 수 있는 기록이 없습니다. 쏠쏠의 "CSV 복사" 내용인지 확인해 주세요.');
  S.sol = { entries, importedAt: today() }; save(); return entries.length;
}
export function solCalc(year = today().slice(0, 4)) {
  if (!S.sol) return null;
  const E = S.sol.entries, ym = thisYm();
  const sum = list => list.reduce((a, e) => a + e.amount, 0);
  const ye = E.filter(e => e.date.startsWith(year));
  const month = E.filter(e => e.date.startsWith(ym));
  const by = {}; for (const e of ye.filter(e => e.kind === 'in')) by[e.cat] = (by[e.cat] || 0) + e.amount;
  const people = {}; for (const e of ye) people[e.who || '나'] = (people[e.who || '나'] || 0) + e.amount;
  return {
    monthNet: sum(month), monthIn: sum(month.filter(e => e.kind === 'in')), monthOut: -sum(month.filter(e => e.kind === 'out')),
    yearNet: sum(ye), yearCount: ye.length, allNet: sum(E),
    monthly: [...Array(12)].map((_, m) => sum(ye.filter(e => +e.date.slice(5, 7) === m + 1))),
    cats: Object.entries(by).sort((a, b) => b[1] - a[1]),
    people: Object.entries(people).sort((a, b) => b[1] - a[1]),
    importedAt: S.sol.importedAt, total: E.length,
  };
}

/* ---------- 순자산 ---------- */
export function netWorth() {
  const by = Object.fromEntries(CATS.map(c => [c.id, 0]));
  let debt = 0;
  for (const a of S.accounts) { if (a.cat === 'debt') debt += num(a.value); else by[a.cat in by ? a.cat : 'etc'] += num(a.value); }
  const y = yenCalc(); by.yen += y.hold > 0 ? y.value : 0;
  const assets = Object.values(by).reduce((a, b) => a + b, 0);
  return { by, assets, debt, net: assets - debt };
}
function snapshot() {
  const n = netWorth();
  if (!n.assets && !n.debt) return;
  const ym = thisYm(), prev = S.history[ym];
  if (prev?.manual) return;
  S.history[ym] = { net: Math.round(n.net), assets: Math.round(n.assets), debt: Math.round(n.debt), by: Object.fromEntries(Object.entries(n.by).map(([k, v]) => [k, Math.round(v)])) };
}
export function historySeries() {
  return Object.keys(S.history).sort().map(ym => ({ ym, y: S.history[ym].net }));
}

/* ---------- 예시 데이터 (화면 미리보기용) ---------- */
export function loadSample() {
  const td = today(), ym = thisYm();
  const d = k => addDays(td, k);
  S.sample = true;
  S.accounts = [
    { id: uid(), name: '주거래 통장', cat: 'cash', value: 18500000 },
    { id: uid(), name: '파킹통장', cat: 'cash', value: 32000000 },
    { id: uid(), name: '증권 계좌 (국내주식)', cat: 'stock', value: 41200000 },
    { id: uid(), name: 'ISA (ETF)', cat: 'stock', value: 22800000 },
    { id: uid(), name: '아파트 (시세)', cat: 'realty', value: 520000000 },
    { id: uid(), name: '연금저축·IRP', cat: 'pension', value: 36400000 },
    { id: uid(), name: '비트코인', cat: 'crypto', value: 6300000 },
    { id: uid(), name: '주택담보대출', cat: 'debt', value: 210000000 },
    { id: uid(), name: '마이너스 통장', cat: 'debt', value: 8000000 },
  ].map(a => ({ ...a, updatedAt: td }));
  S.yen = {
    lots: [
      { id: uid(), date: d(-150), type: 'buy', jpy: 1000000, rate: 905.2, fee: 0 },
      { id: uid(), date: d(-90), type: 'buy', jpy: 1500000, rate: 889.6, fee: 0 },
      { id: uid(), date: d(-40), type: 'sell', jpy: 800000, rate: 948.1, fee: 0 },
      { id: uid(), date: d(-12), type: 'buy', jpy: 700000, rate: 921.4, fee: 0 },
    ], rate: { value: 936.5, at: td, src: '예시' }
  };
  const y = td.slice(0, 4);
  S.ipo = {
    at: td, importedAt: td, set: { margin: 50, tax: 0.2, sellFee: 0.015 }, brokers: [{ name: 'KB증권', fee: 1500 }, { name: '한국투자증권', fee: 2000 }],
    loans: [{ id: 'l1', name: '마이너스 통장', kind: '마이너스', mode: 'flex', rate: 5.1, limit: 100000000 }],
    ipos: [
      { name: '예시바이오', status: '매도완료', price: 21000, subEnd: `${y}-03-12`, refund: `${y}-03-14`, listing: `${y}-03-21`, subs: [{ broker: 'KB증권', shares: 1000, alloc: 12, sell: 39500 }] },
      { name: '예시로보틱스', status: '매도완료', price: 15000, subEnd: `${y}-05-20`, refund: `${y}-05-22`, listing: `${y}-05-29`, subs: [{ broker: '한국투자증권', shares: 2000, alloc: 18, sell: 27800 }] },
      { name: '예시에너지', status: '매도완료', price: 32000, subEnd: `${y}-07-08`, refund: `${y}-07-10`, listing: `${y}-07-17`, subs: [{ broker: 'KB증권', shares: 500, alloc: 7, sell: 30100 }] },
      { name: '예시반도체', status: '매도완료', price: 18000, subEnd: `${y}-09-03`, refund: `${y}-09-05`, listing: `${y}-09-12`, subs: [{ broker: 'KB증권', shares: 1500, alloc: 20, sell: 41200 }] },
      { name: '예시헬스케어', status: '매도완료', price: 12500, subEnd: `${y}-11-04`, refund: `${y}-11-06`, listing: `${y}-11-13`, subs: [{ broker: '한국투자증권', shares: 2000, alloc: 25, sell: 19900 }] },
      { name: '예시소프트', status: '청약완료', price: 24000, subStart: d(-1), subEnd: d(0), refund: d(2), listing: d(9), subs: [{ broker: 'KB증권', shares: 2000 }] },
      { name: '예시모빌리티', status: '청약예정', bandHi: 16000, subStart: d(6), subEnd: d(7), refund: d(9), listing: d(15), subs: [{ broker: '한국투자증권', shares: 1500 }] },
    ],
  };
  const cats = [['기프티콘 판매', 'in', 4300], ['증권사 이벤트', 'in', 30000], ['환테크(엔화 등)', 'in', 52000], ['리셀·카드적립', 'in', 18000], ['기프티콘·상품 구매', 'out', -3800], ['통신사 사은품', 'in', 45000]];
  const entries = [];
  for (let k = 0; k < 12; k++) {
    const m = addMonths(ym, -k); if (!m.startsWith(y)) continue;
    cats.forEach(([cat, kind, a], j) => { for (let r = 0; r < 2 + ((k + j) % 3); r++) entries.push({ date: `${m}-${String(3 + j * 4 + r).padStart(2, '0')}`, who: r % 2 ? '와이프' : '나', kind, cat, source: cat, amount: Math.round(a * (0.7 + ((k * 7 + j * 3 + r) % 10) / 10)), memo: '예시' }); });
  }
  S.sol = { entries: entries.filter(e => e.date <= td), importedAt: td };
  S.history = {};
  const now = netWorth().net, base = [0.9, 0.91, 0.905, 0.92, 0.93, 0.925, 0.94, 0.955, 0.95, 0.965, 0.98];
  base.forEach((v, i) => { const m = addMonths(ym, i - base.length); S.history[m] = { net: Math.round(now * v / 1e5) * 1e5, manual: true, sample: true }; });
  save();
}
export function clearSample() {
  S.accounts = []; S.yen = { lots: [], rate: null }; S.ipo = null; S.sol = null; S.history = {}; S.sample = false; save();
}
