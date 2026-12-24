// 증권사 이벤트: 주식 옮기기(타사대체)·매주/매달 거래 미션·현금 넣기·그 밖의 이벤트. 할 일과 날짜, 대출 이자, 남는 돈을 계산해요.
import * as db from './db.js?v=202612250500';
import { esc, num, uid, today, addDays, won, man } from './util.js?v=202612250500';
import { $, kpi, pn, signedWon, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202612250500';
import * as ipo from './ipo.js?v=202612250500';

const { isBiz, bizAdd, bizBack, diff, dd, OWNERS } = ipo;
const OWN = Object.fromEntries(OWNERS), ownOf = e => OWN[e?.owner] ? e.owner : 'me';
const TYPES = [['move', '주식 옮기기'], ['repeat', '매주·매달'], ['cash', '현금 넣기'], ['etc', '기타']];
/** 유지 조건: last 마지막 날에만 있으면 됨 · all 기간 내내 · '' 아직 확인 못 함(last 처럼 계산하고 경고) */
const RULES = [['', '아직 확인 못 했어요'], ['last', '마지막 날에만 있으면 돼요'], ['all', '기간 내내 있어야 해요']];
const TAX = .22, TAX_FREE = 50000, ETF_TAX = .154; // 경품 제세공과금 22%(5만원 넘을 때), ETF 이익 세금 15.4%
const COL = { apply: 'var(--s7)', buy: 'var(--s1)', move: 'var(--s1)', do: 'var(--s1)', sell: 'var(--s4)', repay: 'var(--s4)', redep: 'var(--s2)', out: 'var(--s2)', pay: 'var(--s6)', fund: 'var(--s1)', t: 'var(--s4)', h: 'var(--s2)' };
const SHORT = { apply: '신청', buy: '사기', move: '옮기기', do: '조건', sell: '팔기', repay: '갚기', redep: '다시 넣기', out: '빼기', pay: '상금', fund: '넣기', t: '거래', h: '유지' };
const kd = k => k.split(':')[0];
const all = () => db.all('events');
const has = v => v != null && v !== '';
const nextBiz = d => isBiz(d) ? d : bizAdd(d, 1), prevBiz = d => isBiz(d) ? d : bizBack(d, 1);
const typeOf = e => TYPES.some(t => t[0] === e.type) ? e.type : 'move';
const itemOf = e => e.item || 'TIGER CD금리';

/* ---------- 날짜: 직접 고른 날(man)과 이미 한 날(done)은 그대로 두고 나머지를 영업일로 채워요 ---------- */
export const keysOf = e => { const t = typeOf(e), all = e.rule === 'all'; return t === 'repeat' ? ['apply', ...(num(e.amount) ? ['fund'] : []), 'pay'] : t === 'etc' ? ['apply', 'do', 'pay'] : t === 'cash' ? all ? ['apply', 'buy', 'repay', 'pay'] : ['apply', 'buy', 'repay', 'redep', 'out', 'pay'] : all ? ['apply', 'buy', 'move', 'sell', 'repay', 'pay'] : ['apply', 'buy', 'move', 'sell', 'repay', 'redep', 'out', 'pay']; };
export function fill(e) {
  const d = {}, old = e.d || {}, fix = k => e.done?.[k] || ((e.man || []).includes(k) ? old[k] : ''), t = typeOf(e), H = e.holdTo || '', whole = e.rule === 'all';
  const set = (k, f) => { d[k] = fix(k) || f() || ''; };
  if (t === 'etc') { set('do', () => e.evEnd); set('apply', () => d.do && e.evStart ? e.evStart : e.evStart || d.do); }
  else if (t === 'repeat') { set('fund', () => e.evStart); set('apply', () => e.evStart); }
  else {
    set('buy', () => {
      if (old.buy) return old.buy;
      const td = nextBiz(today()); if (!e.evStart) return td;
      const s = t === 'move' ? bizBack(nextBiz(e.evStart), 2) : nextBiz(e.evStart); return s > td ? s : td;
    });
    if (t === 'move') { set('move', () => bizAdd(d.buy, 2)); set('sell', () => whole ? H && bizAdd(H, 1) : bizAdd(d.move, 1)); set('repay', () => d.sell && bizAdd(d.sell, 2)); }
    else set('repay', () => whole ? H && bizAdd(H, 1) : bizAdd(d.buy, 1));
    if (!whole) { set('redep', () => H && prevBiz(H)); set('out', () => { const m = H > d.redep ? H : d.redep; return m && bizAdd(m, 1); }); }
    set('apply', () => d.buy);
  }
  set('pay', () => e.payDate);
  return d;
}

/* ---------- 매주·매달 미션: 이벤트 기간을 주(월~일)나 달로 나눠요 ---------- */
const endOfMonth = d => { const [y, m] = d.split('-').map(Number); return `${d.slice(0, 7)}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`; };
const wday = d => (new Date(d + 'T00:00').getDay() + 6) % 7;
export function rounds(e) {
  const out = [], a = e.evStart, b = e.evEnd; if (typeOf(e) !== 'repeat' || !a || !b || b < a) return out;
  const td = today(), log = e.log || [], need = num(e.tradeAmt), cnt = need ? 0 : 1;
  for (let s = a; s <= b && out.length < 120;) {
    const full = e.every === 'month' ? endOfMonth(s) : addDays(s, 6 - wday(s)), end = full < b ? full : b, due = prevBiz(end);
    if (due >= s) { // 거래할 수 있는 날이 하루도 없는 자투리 주는 빼요
      const L = log.filter(x => x.d >= s && x.d <= end).sort((x, y) => x.d.localeCompare(y.d)), sum = L.reduce((t, x) => t + num(x.amt), 0); let done = '', acc = 0;
      for (const [i, x] of L.entries()) { acc += num(x.amt); if (!done && (need ? acc >= need : i + 1 >= cnt)) done = x.d; }
      out.push({ id: s, s, end, due, sum, n: L.length, done, on: s <= td && td <= end, missed: !done && end < td, name: e.every === 'month' ? `${+s.slice(5, 7)}월` : `${out.length + 1}주차` });
    }
    s = addDays(end, 1);
  }
  return out;
}
const taxOf = (e, r) => e.tax === 'no' || r <= TAX_FREE ? 0 : r * TAX;

/* ---------- 돈 ---------- */
const lrate = l => l.kind === '현금' ? 0 : num(l.rate);
const loansOf = e => ipo.loans(ipo.poolOf(ownOf(e)));
/** 어디서 얼마를 빌리는지. 저장할 때 금리까지 적어 두어서 나중에 금리를 바꿔도 지난 이벤트는 그대로예요 */
function sources(e) {
  const A = num(e.amount), L = loansOf(e);
  if (typeOf(e) === 'etc' || e.loan === 'own') return [];
  const l = L.find(l => l.id === e.loan); if (l) return [{ id: l.id, name: l.name, rate: lrate(l), amt: A }];
  if (e.loan !== 'auto') return [{ name: '대출', rate: num(e.rate), amt: A }];
  let left = A; const out = [];
  for (const l of L.filter(l => l.mode !== 'fixed').sort((a, b) => lrate(a) - lrate(b))) { const t = Math.min(left, ipo.availOf(l)); if (t > 0) { out.push({ id: l.id, name: l.name, rate: lrate(l), amt: t }); left -= t; } }
  if (left > 0) { const r = Math.max(0, ...L.map(lrate)); out.push({ name: '한도 밖', rate: r, amt: left, over: 1 }); }
  return out;
}
export function calc(e) {
  const t = typeOf(e), d = e.d || {}, A = num(e.amount), A2 = num(e.amount2) || A, src = e.src || sources(e);
  const legs = t === 'etc' || (t === 'repeat' && !A) ? [] : t === 'repeat' ? [[d.fund, e.evEnd ? bizAdd(e.evEnd, 1) : '', A]] : e.rule === 'all' ? [[d.buy, d.repay, A]] : [[d.buy, d.repay, A], [d.redep, d.out, A2]];
  const L = legs.map(([from, to, amt]) => ({ from, to, amt, days: from && to ? Math.max(0, diff(from, to)) : 0, ok: !!(from && to) }));
  const own = e.loan === 'own', perYear = A ? src.reduce((s, x) => s + x.amt * x.rate / 100, 0) / A : 0; // 섞어 빌렸을 때의 평균 금리
  for (const l of L) l.int = l.amt * perYear * l.days / 365;
  const autoInt = L.reduce((s, l) => s + l.int, 0), int = has(e.intActual) ? num(e.intActual) : autoInt, days = L.reduce((s, l) => s + l.days, 0), wd = L.reduce((s, l) => s + l.amt * l.days, 0);
  const estPl = t === 'move' && num(e.yld) && d.buy && d.sell ? A * num(e.yld) / 100 * Math.max(0, diff(d.buy, d.sell)) / 365 * (1 - ETF_TAX) : 0, pl = has(e.pl) ? num(e.pl) : estPl;
  let R = num(e.reward), tax = taxOf(e, R), get = has(e.got) ? num(e.got) : R - tax, fee = num(e.fee);
  if (t === 'repeat') { // 받은 상금(gets) + 아직 받을 상금, 거래 비용은 한 것(log) + 남은 회차
    const N = rounds(e), G = e.gets || [], got = G.reduce((s, x) => s + num(x.amt), 0), ok = N.filter(x => !x.missed), each = e.per === 'each', left = closed(e) ? 0 : each ? Math.max(0, ok.length - G.length) : G.length ? 0 : 1;
    fee = (e.log || []).reduce((s, x) => s + num(x.cost), 0) + (closed(e) ? 0 : N.filter(x => !x.done && !x.missed).length * num(e.fee));
    tax = left * taxOf(e, R); R = got + left * R; get = R - tax;
  }
  const net = get + pl - fee - int;
  const full = t !== 'etc' && t !== 'repeat' && e.rule !== 'all' && d.buy && e.holdTo ? A * perYear * Math.max(0, diff(d.buy, bizAdd(e.holdTo, 1))) / 365 : 0; // 중간에 안 갚았을 때 이자
  return { L, src, own, rate: perYear * 100, autoInt, int, days, pl, R, tax: has(e.got) ? 0 : tax, get, fee, net, full, be: wd ? (net + int) / wd * 365 * 100 : 0, mult: int > 0 ? (net + int) / int : 0, ready: L.every(l => l.ok) };
}

/* ---------- 할 일 ---------- */
export function steps(e) {
  const t = typeOf(e), d = e.d || {}, b = esc(e.broker || '이벤트 증권사'), f = esc(e.from || '다른 증권사'), a = man(num(e.amount)) + '원', a2 = man(num(e.amount2) || num(e.amount)) + '원', loan = e.loan === 'own' ? '' : '대출로 ', it = esc(itemOf(e));
  const T = {
    apply: ['이벤트 신청하기', '신청을 먼저 해야 인정돼요'], do: ['조건 채우기', esc(e.memo || '')], pay: ['상금 받기', num(e.reward) ? `${won(num(e.reward))} 예정` : ''],
    fund: [`${b}에 ${a} 넣어 두기`, `${e.evEnd ? dd(e.evEnd) + '까지 ' : ''}자산을 유지해요`],
    buy: t === 'cash' ? [`${b}에 돈 넣기`, `${loan}${a}`] : [`${it} 사기`, `${f}에서 ${loan}${a}`],
    move: [`${b}로 옮기기`, `${f}에서 타사대체 출고`],
    sell: [e.rule === 'all' ? '유지 끝, 팔기' : '옮긴 주식 팔기', `${b}에서 팔면 돈은 2영업일 뒤에 들어와요`],
    repay: [e.loan === 'own' ? '돈 빼기' : '돈 빼서 대출 갚기', a],
    redep: ['증거금 다시 넣기', `${b}에 ${loan}${a2}${e.holdTo ? ` · 유지 마지막 날 ${dd(e.holdTo)}` : ''}`],
    out: [e.loan === 'own' ? '다시 빼기' : '다시 빼서 대출 갚기', a2],
  };
  const S = keysOf(e).map(k => ({ k, t: T[k][0], s: T[k][1], d: d[k] || '', done: e.done?.[k] || '' }));
  if (t !== 'repeat') return S;
  if (e.log?.length) for (const x of S) if (x.k !== 'pay') x.done ||= x.d || e.log[0].d; // 거래를 적었으면 신청하고 돈도 넣은 것으로 봐요
  const need = num(e.tradeAmt), td = today(), last = S.pop(), R = rounds(e).flatMap(r => [
    { k: 't:' + r.id, t: `${r.name} 거래하기`, s: `${need ? `${man(need)}원 이상${r.sum && !r.done ? ` · ${man(need - r.sum)}원 남음` : ''}` : '한 번 이상'} · ${dd(r.s)}부터`, d: r.due, done: r.done, missed: r.missed, no: r.s > td },
    // 유지는 누를 것이 없어요. 날짜가 지나면 저절로 지나간 일이 돼요
    ...(num(e.amount) && (e.every === 'month' || r.end === e.evEnd) ? [{ k: 'h:' + r.id, t: `${a} 이상 유지하기`, s: `${dd(r.end)}까지 빼지 마세요`, d: r.end, done: r.end < td ? r.end : '', no: 1 }] : [])]);
  if (e.per === 'each') last.t = '마지막 상금 받고 끝내기';
  return [...S, ...R, last];
}
const closed = e => !!e.done?.pay;
const nextOf = e => steps(e).find(s => !s.done && !s.missed);
const dday = d => { if (!d) return '날짜 미정'; const n = diff(today(), d); return n === 0 ? '오늘' : n > 0 ? 'D-' + n : -n + '일 지남'; };
const nameOf = e => e.title || [e.broker, TYPES.find(t => t[0] === typeOf(e))[1]].filter(Boolean).join(' ');

/** 같은 대출을 공모주 청약이나 다른 이벤트와 동시에 쓰는 날: 가장 모자란 날의 금액 */
function clash(e) {
  if (closed(e)) return null;
  const pool = ipo.poolOf(ownOf(e)), c = calc(e), use = [];
  for (const j of OWNERS.map(o => o[0]).filter(o => ipo.poolOf(o) === pool).flatMap(o => ipo.IP(o))) {
    if (j.virtual || ['관심', '포기', '철회'].includes(j.status)) continue;
    const p = ipo.plan(j); for (const a of p.alloc) use.push({ id: a.l.id, amt: a.amt, from: p.from, to: p.to, n: j.name });
  }
  for (const o of all()) if (o.id !== e.id && !closed(o) && ipo.poolOf(ownOf(o)) === pool) { const k = calc(o); for (const l of k.L) for (const s of k.src) if (s.id) use.push({ id: s.id, amt: s.amt * (num(o.amount) ? l.amt / num(o.amount) : 1), from: l.from, to: l.to, n: nameOf(o) }); }
  let worst = null;
  for (const l of c.L) for (const s of c.src) {
    const ln = s.id && loansOf(e).find(x => x.id === s.id); if (!ln || !l.ok) continue;
    const mine = s.amt * (num(e.amount) ? l.amt / num(e.amount) : 1), U = use.filter(u => u.id === s.id && u.from && u.to && u.from < l.to && l.from < u.to);
    for (const day of new Set([l.from, ...U.map(u => u.from > l.from ? u.from : l.from)])) {
      if (l.to <= today()) continue;
      const on = U.filter(u => u.from <= day && day < u.to), short = mine + on.reduce((a, u) => a + u.amt, 0) - ipo.availOf(ln);
      if (short > 0 && (!worst || short > worst.short)) worst = { short, day, loan: ln.name, names: on.map(u => u.n) };
    }
  }
  return worst;
}
function warns(e) {
  const W = [], d = e.d || {}, t = typeOf(e), dn = e.done || {}; if (t === 'etc' || closed(e)) return W;
  if (t === 'repeat') {
    if (!e.evStart || !e.evEnd) W.push('이벤트 시작과 마감 날짜를 넣으면 회차가 나와요.');
    const miss = rounds(e).filter(r => r.missed); if (miss.length) W.push(`${miss.slice(-3).map(r => r.name).join(', ')} 거래 기록이 없어요. 거래했다면 그 회차를 눌러 적어 주세요.${e.per === 'each' ? '' : ' 빠지면 상금을 못 받는 이벤트인지도 확인해 주세요.'}`);
    const c = clash(e); if (c) W.push(`${dd(c.day)}에 <b>${esc(c.loan)}</b> 한도가 ${man(c.short)}원 모자라요.`);
    return W;
  }
  if (!e.rule && !dn.out) W.push('<b>중간에 팔고 빼도 되는지 확인해 주세요.</b> 판 돈을 출금하면 탈락하는 이벤트도 있어요. 확인한 뒤 「고치기」에서 유지 조건을 골라 주세요.');
  if (t === 'move' && e.rule === 'all' && !num(e.yld) && !has(e.pl)) W.push(`들고 있는 동안 ${esc(itemOf(e))}에서 붙는 이익은 아직 빠져 있어요. 「고치기 → 더 자세히」에 연 수익률을 넣으면 더해져요.`);
  if (!e.holdTo) W.push('자산 유지 마지막 날을 넣으면 나머지 일정과 이자가 계산돼요.');
  const inn = t === 'move' ? 'move' : 'buy', w = t === 'move' ? '옮기는 날' : '돈 넣는 날';
  if (e.evEnd && d[inn] > e.evEnd) W.push(`${w}(${dd(d[inn])})이 이벤트 마감(${dd(e.evEnd)})보다 늦어요.${t === 'move' ? ` 늦어도 ${dd(bizBack(prevBiz(e.evEnd), 2))}에는 사야 해요.` : ''}`);
  if (e.evStart && d[inn] && d[inn] < e.evStart) W.push(`${w}(${dd(d[inn])})이 이벤트 시작(${dd(e.evStart)})보다 빨라요.`);
  if (t === 'move' && d.buy && d.move && !dn.move && d.move < bizAdd(d.buy, 2)) W.push('산 주식은 보통 2영업일 뒤에 내 것이 되어 옮길 수 있어요. 옮기는 날을 확인해 주세요.');
  if (e.rule !== 'all' && e.holdTo && d.redep > e.holdTo) W.push(`다시 넣는 날(${dd(d.redep)})이 유지 마지막 날(${dd(e.holdTo)})보다 늦어요.`);
  if (e.rule !== 'all' && e.holdTo && d.out && d.out <= e.holdTo) W.push(`유지 마지막 날(${dd(e.holdTo)})이 지난 뒤에 빼야 해요.`);
  if (e.rule === 'all' && e.holdTo && (d.repay && d.repay <= e.holdTo)) W.push(`유지 마지막 날(${dd(e.holdTo)})이 지난 뒤에 빼야 해요.`);
  if (e.rule !== 'all' && e.holdTo && !isBiz(e.holdTo) && !dn.redep) W.push(`유지 마지막 날이 휴장일이라 그 전 영업일(${dd(d.redep)})에 넣는 것으로 잡았어요.`);
  const c = clash(e); if (c) W.push(`${dd(c.day)}에 <b>${esc(c.loan)}</b> 한도가 ${man(c.short)}원 모자라요.${c.names.length ? ` 같은 날 ${c.names.slice(0, 2).map(esc).join(', ')}에도 써요.` : ''}`);
  if (calc(e).src.some(s => s.over)) W.push(`등록한 대출 한도로는 ${man(calc(e).src.find(s => s.over).amt)}원이 모자라요.`);
  return W;
}
/** 처음 빌리는 기간이 가장 짧아지는 날 찾기 (주말·연휴를 피해서 사기) */
function shorter(e) {
  const d = e.d || {}, dn = e.done || {}; if (typeOf(e) !== 'move' || e.rule === 'all' || dn.buy || !d.buy || !d.move || !d.sell || !d.repay || d.sell < d.move || (e.man || []).some(k => k !== 'buy' && k !== 'sell' && k !== 'apply' && k !== 'pay')) return null;
  let g = 0; for (let x = d.move; x < d.sell && g < 9; g++) x = bizAdd(x, 1);
  const lo = [nextBiz(today()), e.evStart ? bizBack(nextBiz(e.evStart), 2) : ''].sort().pop(), hi = e.evEnd ? bizBack(prevBiz(e.evEnd), 2) : addDays(lo, 14), cur = diff(d.buy, d.repay); let best = null;
  for (let b = lo, n = 0; b <= hi && n < 60; b = bizAdd(b, 1), n++) for (const k of g ? [g, 0] : [0]) { const mv = bizAdd(b, 2), sl = k ? bizAdd(mv, k) : mv, days = diff(b, bizAdd(sl, 2)); if (days < (best?.days ?? cur)) best = { b, sl, days, same: !k && g > 0 }; }
  return best && { ...best, cur, save: num(e.amount) * calc(e).rate / 100 * (cur - best.days) / 365 };
}

/* ---------- 부수입·홈·알림에 넘기는 값 ---------- */
/** 받은 상금마다 한 건씩: 그때까지의 이자와 비용을 뺀 금액이 부수입에 들어가요. 매주·매달 이벤트는 상금을 받을 때마다 한 건이에요 */
export function paidAll() {
  const out = [];
  for (const e of all()) {
    const c = calc(e), base = { e, name: nameOf(e), owner: e.owner };
    if (typeOf(e) !== 'repeat') { if (closed(e)) out.push({ ...base, id: 'event-' + e.id, date: e.done.pay, get: c.get, int: c.int, fee: c.fee, net: c.net }); continue; }
    const G = [...(e.gets || [])].sort((a, b) => a.d.localeCompare(b.d) || (a.id === 'pay') - (b.id === 'pay')), l = c.L[0]; let feeB = 0, intB = 0;
    G.forEach((g, k) => { // 직전 상금 뒤부터 이번 상금까지 든 이자와 비용
      const fin = closed(e) && k === G.length - 1, feeT = (e.log || []).filter(x => fin || x.d <= g.d).reduce((s, x) => s + num(x.cost), 0);
      const intT = !l?.days ? (fin ? c.int : 0) : fin ? c.int : c.int * Math.min(1, Math.max(0, diff(l.from, g.d)) / l.days);
      out.push({ ...base, id: `event-${e.id}-${g.id}`, date: g.d, get: num(g.amt), int: intT - intB, fee: feeT - feeB, net: num(g.amt) - (intT - intB) - (feeT - feeB) }); feeB = feeT; intB = intT;
    });
  }
  return out;
}
export function summary() {
  const y = today().slice(0, 4), A = all().filter(e => !closed(e)), N = A.map(e => ({ e, s: nextOf(e) })).filter(x => x.s?.d).sort((a, b) => a.s.d.localeCompare(b.s.d))[0];
  return { active: A.length, expect: A.reduce((s, e) => s + calc(e).net, 0), yearNet: paidAll().filter(x => x.date.startsWith(y)).reduce((s, x) => s + x.net, 0), next: N && { t: N.s.t, d: N.s.d, dday: dday(N.s.d), name: nameOf(N.e), hot: N.s.d <= today() } };
}
let nxT; function publishNext() {
  if (db.storeMode() !== 'cloud' || !ipo.canPush() || !db.get('settings', 'push')) return;
  const td = today(), items = [];
  for (const e of all().filter(e => !closed(e))) for (const s of steps(e)) {
    if (s.done || s.missed || !s.d || s.d < td || s.d > addDays(td, 40)) continue;
    const plain = h => { const x = document.createElement('i'); x.innerHTML = h; return x.textContent; }, day = prevBiz(s.d), who = ownOf(e) === 'me' ? '' : OWN[ownOf(e)] + ' ', n = `${who}${nameOf(e)}`, add = (d, w) => { if (d >= td) items.push({ d, t: `${w} · ${plain(s.t)}`, b: `${n}${s.s ? '\n' + plain(s.s) : ''}`, tag: `event-${e.id}-${s.k.replace(':', '-')}` }); };
    add(day, day === s.d ? '오늘' : dd(s.d));
    if (['redep', 'move', 't'].includes(kd(s.k))) add(bizBack(day, 1), `미리 알림 ${dd(s.d)}`); // 놓치면 상금이 날아가는 일은 하루 전에도
  }
  items.sort((a, b) => (a.d + a.tag).localeCompare(b.d + b.tag));
  const key = L => JSON.stringify((L || []).map(i => [i.d, i.t, i.b, i.tag])); if (key(db.get('settings', 'eventNext')?.items) !== key(items)) db.put('settings', { id: 'eventNext', items });
}
db.onChange(n => { if (n === 'events' || n === 'settings') { clearTimeout(nxT); nxT = setTimeout(publishNext, 4000); } });

/* ---------- 화면 ---------- */
let tab = 'now', bk = '', calM = '', calD = '', yr = ''; const open = new Set();
const noLoan = (e, c) => typeOf(e) === 'etc' || !c.L.length;
const pill = (t, c = '') => `<span class="pill ${c}">${t}</span>`;
const ownPill = e => ownOf(e) === 'me' ? '' : `<span class="pill own ${ownOf(e)}">${OWN[ownOf(e)]}</span> `;
export function render(el) {
  el.innerHTML = `<div class="chead"><h1>이벤트</h1><button class="pri" data-act="evNew">＋ 이벤트</button></div>
    <div class="subtabs evtabs" role="tablist">${[['now', '진행'], ['cal', '일정'], ['find', '찾기'], ['end', '결산']].map(([k, t]) => `<button role="tab" data-evtab="${k}" aria-selected="${k === tab}">${t}</button>`).join('')}</div><div id="evBody"></div>`;
  ({ now: rNow, cal: rCal, find: rFind, end: rEnd })[tab]($('#evBody'));
}
const rerender = () => { const s = $('section[data-v=event]'); if (s) render(s); };
const stepRow = (e, s) => `<button class="evstep ${s.done ? 'did' : s.d && s.d <= today() ? 'due' : ''}" data-act="evStep" data-id="${esc(e.id)}" data-k="${s.k}"${s.no ? ' disabled' : ''}><i style="--c:${COL[kd(s.k)]}">${s.done ? '✓' : ''}</i><span class="grow"><b>${s.t}</b>${s.s ? `<small>${s.s}</small>` : ''}</span><span class="when">${dd(s.done || s.d)}<small>${s.done ? kd(s.k) === 'h' ? '지남' : '했어요' : s.missed ? '기록 없음' : dday(s.d)}</small></span></button>`;
/** 상금에서 무엇이 빠지고 얼마가 남는지 */
const breakdown = (e, c = calc(e)) => `<table class="tbl brk2"><tbody>
  <tr><td>${has(e.got) || (typeOf(e) === 'repeat' && closed(e)) ? '받은 상금' : typeOf(e) === 'repeat' && e.per === 'each' ? '상금 (받은 것 + 받을 것)' : '상금'}</td><td>${won(has(e.got) ? c.get : c.R)}</td></tr>${c.tax ? `<tr><td>세금 22%</td><td class="neg">−${won(c.tax)}</td></tr>` : ''}
  ${c.own || noLoan(e, c) ? '' : has(e.intActual) ? `<tr><td>대출 이자 (직접 입력)</td><td class="neg">−${won(c.int)}</td></tr>` : c.L.map((l, k) => `<tr><td>${c.L.length > 1 ? ['처음 옮길 때', '유지 마지막 날'][k] : '유지하는 동안'} 이자<br><small class="mut">${l.ok ? `${dd(l.from)}~${dd(l.to)} · ${l.days}일` : '날짜가 정해지면 계산돼요'}</small></td><td class="neg">${l.int ? '−' + won(l.int) : '0원'}</td></tr>`).join('')}
  ${c.pl ? `<tr><td>주식 사고판 차익${has(e.pl) ? '' : ' (예상)'}</td><td class="${pn(c.pl)}">${signedWon(c.pl)}</td></tr>` : ''}${c.fee ? `<tr><td>수수료·비용</td><td class="neg">−${won(c.fee)}</td></tr>` : ''}
  </tbody><tfoot><tr><td>${closed(e) ? '최종 수익' : '남는 돈'}</td><td class="${pn(c.net)}">${signedWon(c.net)}</td></tr></tfoot></table>`;
/** 효율: 이 금리보다 싸게 빌리면 이익 */
function effect(e, c = calc(e)) {
  if (typeOf(e) === 'etc' || !num(e.amount) || !c.ready || !c.days) return '';
  const L = [];
  if (!c.own && c.rate) L.push(c.net >= 0 ? `대출 금리가 연 <b>${c.be.toFixed(1)}%</b>보다 낮으면 이익이에요. 지금 금리는 ${c.rate.toFixed(2)}%예요.` : `손해예요. 이자가 연 ${Math.max(0, c.be).toFixed(1)}%보다 싸야 남아요. 지금 금리는 ${c.rate.toFixed(2)}%예요.`);
  if (c.int > 0 && c.net > 0) L.push(`이자 1만원을 쓸 때마다 <b>${man(c.mult * 1e4)}원</b>을 받는 셈이에요.`);
  if (c.own) L.push(`${c.days}일 동안 넣은 돈으로 치면 연 <b>${c.be.toFixed(1)}%</b> 수익이에요.`);
  if (!has(e.intActual) && c.full - c.autoInt > 100) L.push(`끝까지 안 갚고 두면 이자가 ${won(c.full)}이라, 중간에 갚아서 <b>${won(c.full - c.autoInt)}</b>을 아껴요.`);
  return L.length ? `<p class="sm evfx">${L.join('<br>')}</p>` : '';
}
/** 매주·매달 회차 한눈에: 누르면 그 회차 거래를 적어요 */
function roundBox(e) {
  if (typeOf(e) !== 'repeat') return ''; const R = rounds(e); if (!R.length) return ''; const need = num(e.tradeAmt), cur = R.find(r => r.on);
  return `${cur && need ? `<div class="evcur"><small>${cur.name} 거래 ${man(cur.sum)}원 / ${man(need)}원</small><div class="prog"><i style="width:${Math.min(100, cur.sum / need * 100)}%"></i></div></div>` : ''}<div class="evrounds">${R.map(r => `<button class="${r.done ? 'ok' : r.missed ? 'miss' : r.on ? 'on' : ''}" data-act="evStep" data-id="${esc(e.id)}" data-k="t:${r.id}"${r.s > today() ? ' disabled' : ''}><b>${r.name}</b><small>${r.done ? '✓' : r.missed ? '빠짐' : r.on ? '이번' : `~${+r.end.slice(5, 7)}/${+r.end.slice(8)}`}</small></button>`).join('')}</div>`;
}
const logList = e => typeOf(e) !== 'repeat' || !(e.log?.length || e.gets?.length) ? '' : `<div class="evlog">${[...(e.log || []).map(x => ({ ...x, t: '거래' })), ...(e.gets || []).map(x => ({ ...x, t: '상금' }))].sort((a, b) => b.d.localeCompare(a.d)).map(x => `<div><span>${dd(x.d)} ${x.t}</span><b>${num(x.amt) ? won(num(x.amt)) : ''}${num(x.cost) ? ` <small class="mut">비용 ${won(num(x.cost))}</small>` : ''}</b>${x.id === 'pay' ? '<span></span>' : `<button class="txt dan" data-act="evLogDel" data-id="${esc(e.id)}" data-k="${esc(x.id)}">지우기</button>`}</div>`).join('')}</div>`;
function evCard(e) {
  const c = calc(e), s = nextOf(e), W = warns(e), o = open.has(e.id), hot = s?.d && s.d <= today(), S = steps(e);
  return `<div class="card ipc ${hot ? 'hot' : ''}"><div class="ihead"><div>${ownPill(e)}<b class="nm">${esc(nameOf(e))}</b><small>${[esc(e.title && e.broker || ''), TYPES.find(t => t[0] === typeOf(e))[1], num(e.amount) ? man(num(e.amount)) + '원' : ''].filter(Boolean).join(' · ')}</small></div>${s ? pill(dday(s.d), s.d && s.d < today() ? 'red' : hot ? 'gold' : '') : ''}</div>
    <div class="prog"><i style="width:${S.filter(x => x.done || x.missed).length / S.length * 100}%"></i></div>
    ${s ? `<div class="evnext"><span class="grow"><small>다음 할 일 · ${dd(s.d)}</small><b>${s.t}</b>${s.s ? `<small>${s.s}</small>` : ''}</span>${s.no ? '' : `<button class="${hot ? 'pri' : ''}" data-act="evStep" data-id="${esc(e.id)}" data-k="${s.k}">${kd(s.k) === 't' ? '거래했어요' : '했어요'}</button>`}</div>` : ''}${roundBox(e)}
    <div class="bigrow"><div><span>예상 남는 돈</span><b class="${pn(c.net)}">${signedWon(c.net)}</b><small>상금 ${man(c.R)}원${c.tax ? ' · 세금 뺌' : ''}</small></div><div><span>${noLoan(e, c) ? '비용' : c.own ? '돈 넣는 기간' : '대출 이자'}</span><b>${noLoan(e, c) ? won(c.fee) : c.own ? c.days + '일' : c.ready || has(e.intActual) ? won(c.int) : '계산 전'}</b><small>${noLoan(e, c) || c.own ? '' : `빌리는 날 ${c.L.map(l => l.ok ? l.days + '일' : '?').join(' + ')} · 연 ${c.rate.toFixed(2)}%`}</small></div></div>
    ${W.map(w => `<p class="note evw">${w}</p>`).join('')}
    ${typeOf(e) === 'repeat' && e.per === 'each' ? `<button class="wide evget" data-act="evGet" data-id="${esc(e.id)}">＋ 상금 받았어요</button>` : ''}${o ? `<div class="evsteps">${(typeOf(e) === 'repeat' ? S.filter(x => !x.k.includes(':')) : S).map(x => stepRow(e, x)).join('')}</div>${logList(e)}${breakdown(e, c)}${effect(e, c)}${c.src.length > 1 ? `<p class="mut sm">${c.src.map(x => `${esc(x.name)} ${man(x.amt)}원(연 ${x.rate}%)`).join(' · ')}</p>` : ''}${e.memo ? `<p class="mut sm">${esc(e.memo)}</p>` : ''}${/^https:\/\//.test(e.link || '') ? `<p class="sm"><a href="${esc(e.link)}" target="_blank" rel="noopener">이벤트 페이지 열기 ›</a></p>` : ''}` : ''}
    <div class="ibtn"><button class="grow" data-act="evOpen" data-id="${esc(e.id)}" aria-expanded="${o}">${o ? '접기' : '전체 일정과 계산'}</button><button data-act="evEdit" data-id="${esc(e.id)}">고치기</button></div></div>`;
}
const pushAsk = () => !ipo.canPush() || ipo.pushOn() || localStorage.getItem('evPushLater') ? '' : `<div class="card"><b>옮기는 날과 다시 넣는 날을 아침에 알려 드릴까요?</b><p class="mut sm">평일 아침 8시 전에 폰 알림으로 와요. 공모주 상장일 알림과 함께 켜져요.</p><div class="row"><button class="pri grow" data-act="pushOn">알림 받기</button><button data-act="evPushLater">나중에</button></div></div>`;
/** 증권사별로 묶기: 이름을 줄여 적어도(KB, KB증권) 같은 증권사로 봐요 */
const bkOf = e => ipo.normB(e.broker) || '증권사 미정';
const byBroker = L => { const m = new Map(); for (const x of L) { const k = bkOf(x.e || x); m.has(k) ? m.get(k).push(x) : m.set(k, [x]); } return [...m]; };
function rNow(el) {
  const A = all().filter(e => !closed(e)).sort((a, b) => (nextOf(a)?.d || '9').localeCompare(nextOf(b)?.d || '9'));
  if (!A.length) { el.innerHTML = `<div class="card empty"><h3>참여할 증권사 이벤트를 넣어 보세요</h3><p class="mut"><b>주식 옮기기</b>: 옮기고 갚고 다시 넣는<br>날짜와 대출 이자, 남는 돈을 계산해요.<br><b>매주·매달</b>: 거래 금액과 유지할 자산을<br>빠뜨리지 않게 회차마다 챙겨 드려요.</p><div class="row center"><button class="pri" data-act="evNew">＋ 첫 이벤트 넣기</button><button data-evtab="find">열린 이벤트 찾아보기</button></div></div>`; return; }
  const E = A.map(e => calc(e)), sum = f => E.reduce((s, c) => s + f(c), 0), net = sum(c => c.net);
  el.innerHTML = `<div class="card hero sm"><span class="lab">진행 중인 이벤트 ${A.length}개에서 남는 돈</span><div class="fig num">${won(net)}</div><div class="delta">받을 상금 ${won(sum(c => c.get))} · 대출 이자 ${won(sum(c => c.int))}</div></div>${twoWeeks()}${pushAsk()}` + brokerList(A);
}
/** 참여 중인 이벤트를 증권사별로: 위 단추로 한 증권사만 볼 수도 있어요. 할 일이 급한 증권사가 먼저 나와요 */
function brokerList(A) {
  const G = byBroker(A); if (!G.some(g => g[0] === bk)) bk = '';
  return `<h3 class="isec">증권사별 참여 이벤트 <span>${A.length}</span></h3>${G.length > 1 ? `<div class="chips">${[['', '전체'], ...G.map(([b, L]) => [b, `${b} ${L.length}`])].map(([k, t]) => `<button data-evbk="${esc(k)}" aria-pressed="${k === bk}">${esc(t)}</button>`).join('')}</div>` : ''}`
    + G.filter(g => !bk || g[0] === bk).map(([b, L]) => { const n = L.reduce((s, e) => s + calc(e).net, 0); return `<div class="evbk"><b>${esc(b)}</b><small>참여 ${L.length}개</small><span class="num ${pn(n)}">${signedWon(n)}</span></div>${L.map(evCard).join('')}`; }).join('');
}
/* 달력: 날짜 칸에 할 일을 색으로, 대출을 쓰는 날은 붉은 바탕으로. 진행 화면의 두 주 달력과 일정 화면의 한 달 달력이 같이 써요 */
const jobs = (a, b) => all().flatMap(e => steps(e).map(s => ({ e, s, d: s.done || s.d }))).filter(x => x.d && x.d >= a && x.d <= b).sort((x, y) => x.d.localeCompare(y.d));
function grid(a, b, ev, pad = 0) {
  const td = today(), legs = all().filter(e => e.loan !== 'own').flatMap(e => calc(e).L.filter(l => l.ok));
  let g = [...'일월화수목금토'].map(w => `<div class="hd">${w}</div>`).join('') + '<span></span>'.repeat(pad), loan = false;
  for (let d = a; d <= b; d = addDays(d, 1)) { const E = ev.filter(x => x.d === d), ln = legs.some(l => l.from <= d && d < l.to); loan ||= ln; g += `<button class="d${ln ? ' loan' : ''}${d === td ? ' td' : ''}${d === calD ? ' on' : ''}${isBiz(d) ? '' : ' hol'}" data-evday="${d}" aria-label="${dd(d)} 할 일 ${E.length}개"><span class="n">${+d.slice(8)}</span>${E.slice(0, 2).map(x => `<i class="${x.s.done ? 'did' : ''}" style="--c:${COL[kd(x.s.k)]}">${SHORT[kd(x.s.k)]}</i>`).join('')}${E.length > 2 ? `<small>+${E.length - 2}</small>` : ''}</button>`; }
  return `<div class="evcal">${g}</div>${loan ? '<p class="mut sm evleg"><i></i>대출을 쓰고 있어서 이자가 나가는 날이에요.</p>' : ''}`;
}
const jobRow = x => `<button class="evstep ${x.s.done ? 'did' : x.d <= today() ? 'due' : ''}" data-act="evStep" data-id="${esc(x.e.id)}" data-k="${x.s.k}"${x.s.no ? ' disabled' : ''}><i style="--c:${COL[kd(x.s.k)]}">${x.s.done ? '✓' : ''}</i><span class="grow"><b>${x.s.t}</b><small>${ownPill(x.e)}${esc(nameOf(x.e))}</small></span><span class="when">${dd(x.d)}<small>${x.s.done ? kd(x.s.k) === 'h' ? '지남' : '했어요' : x.s.missed ? '기록 없음' : dday(x.d)}</small></span></button>`;
/** 진행 화면 맨 위: 이번 주와 다음 주 */
function twoWeeks() {
  const td = today(), a = addDays(td, -new Date(td + 'T00:00').getDay()), b = addDays(a, 13), ev = jobs(a, b); if (calD < a || calD > b) calD = td;
  const D = ev.filter(x => x.d === calD), late = all().filter(e => !closed(e)).map(e => ({ e, s: nextOf(e) })).filter(x => x.s?.d && x.s.d < td).map(x => ({ ...x, d: x.s.d }));
  return `<div class="card"><div class="chead"><h2>이번 주와 다음 주</h2><button class="txt" data-evtab="cal">한 달 보기 ›</button></div>${grid(a, b, ev)}<div class="dayl"><b>${calD === td ? '오늘 ' : ''}${dd(calD)}</b>${D.map(jobRow).join('') || '<div class="none">할 일이 없어요.</div>'}</div>${calD === td && late.length ? `<div class="dayl"><b class="neg">날짜가 지난 일</b>${late.map(jobRow).join('')}</div>` : ''}</div>`;
}
function rCal(el) {
  const td = today(); calM ||= td.slice(0, 7); const [y, m] = calM.split('-').map(Number), first = calM + '-01', last = endOfMonth(first), ev = jobs(first, last);
  if (!calD.startsWith(calM)) calD = td.startsWith(calM) ? td : '';
  el.innerHTML = `<div class="card"><div class="chead"><h2>${y}년 ${m}월</h2><div class="row tight"><button data-evm="-1" aria-label="이전 달">‹</button><button data-evm="0">이번 달</button><button data-evm="1" aria-label="다음 달">›</button></div></div>${grid(first, last, ev, new Date(y, m - 1, 1).getDay())}
    ${calD ? `<div class="dayl"><b>${dd(calD)}</b>${ev.filter(x => x.d === calD).map(jobRow).join('') || '<div class="none">할 일이 없어요.</div>'}</div>` : ''}</div>
    <h3 class="isec">${m}월 할 일 <span>${ev.length}</span></h3><div>${ev.map(jobRow).join('') || '<div class="none">이 달에는 할 일이 없어요.</div>'}</div>`;
}
/* ---------- 찾기: 지금 열린 증권사 이벤트. 클로드가 확인해서 shared/event/feed 에 넣어 둬요 (tools/eventfeed.py) ---------- */
const FIT = { loan: ['대출로 옮기기 후보', 'green'], cash: ['여윳돈으로 해 볼 만해요', 'gold'], lock: ['돈이 오래 묶여요', ''] };
let fit = '';
const feedList = () => db.all('eventFeed').filter(f => f.title && f.broker && f.evEnd >= today()).sort((a, b) => (b.fit === 'loan') - (a.fit === 'loan') || a.evEnd.localeCompare(b.evEnd));
/** 금액 구간이 공개된 이벤트: 내 대출 한도 안에서 이자를 빼고 가장 많이 남는 금액 */
function bestTier(f) {
  if (!f.tiers?.length || !['move', 'cash'].includes(f.type) || !f.holdTo) return null;
  const L = ipo.loans('me'), room = Math.max(0, ...L.filter(l => l.kind !== '현금' && l.mode !== 'fixed').map(ipo.availOf)); let best = null;
  for (const t of f.tiers) {
    if (!t.amt || t.amt > room) continue; const l = L.filter(l => l.kind !== '현금' && l.mode !== 'fixed' && ipo.availOf(l) >= t.amt).sort((a, b) => lrate(a) - lrate(b))[0]; if (!l) continue;
    const e = { type: f.type, rule: f.rule || '', amount: t.amt, reward: t.won, loan: l.id, tax: '', evStart: f.evStart, evEnd: f.evEnd, holdTo: f.holdTo }; e.d = fill(e); const c = calc(e); if (c.net > (best?.net ?? 0)) best = { ...t, net: c.net, int: c.int };
  }
  return best;
}
function findCard(f) {
  const n = diff(today(), f.evEnd), mine = all().find(e => e.feed === f.id), [ft, fc] = FIT[f.fit] || FIT.cash, b = bestTier(f), late = f.type === 'move' && bizAdd(nextBiz(today()), 2) > f.evEnd, not = f.evStart > today();
  return `<div class="card ipc"><div class="ihead"><div><b class="nm">${esc(f.title)}</b><small>${f.evStart ? dd(f.evStart) + '~' + dd(f.evEnd) : dd(f.evEnd) + '까지'}${f.evEndNote ? ' ' + esc(f.evEndNote) : ''}</small></div>${pill(not ? dd(f.evStart) + ' 시작' : n === 0 ? '오늘 마감' : 'D-' + n, !not && n <= 7 ? 'red' : '')}</div>
    <div class="evfit">${pill(ft, fc)}${f.only ? pill(esc(f.only)) : ''}</div><p class="evrew">${esc(f.reward || '')}</p>
    ${f.cond ? `<p class="sm">${esc(f.cond)}</p>` : ''}${f.holdTo || f.pay ? `<p class="mut sm">${[f.holdTo ? `${dd(f.holdTo)}까지 유지` : '', f.pay ? `상금 ${esc(f.pay)}` : ''].filter(Boolean).join(' · ')}</p>` : ''}
    ${b ? `<p class="note">${man(b.amt)}원을 대출로 옮기면 이자 ${won(b.int)}과 세금을 빼고 약 <b>${won(b.net)}</b>이 남아요.${f.rule ? '' : ' 중간에 갚고 마지막 날만 다시 넣어도 될 때의 계산이에요.'}</p>` : ''}${late ? '<p class="note evw">오늘 주식을 사면 마감 전에 옮기기 어려워요. 이미 가진 주식만 가능해요.</p>' : ''}${f.note ? `<p class="note evw">${esc(f.note)}</p>` : ''}
    <p class="mut sm">출처 ${(f.sources || []).filter(u => /^https:\/\//.test(u.url || '')).map(u => `<a href="${esc(u.url)}" target="_blank" rel="noopener">${esc(u.name || '기사')}</a>`).join(', ')}${f.checkedAt ? ` · ${dd(f.checkedAt)} 확인` : ''}</p>
    <div class="ibtn">${mine ? `<button class="grow" data-evtab="now">참여 중이에요 ›</button>` : `<button class="pri" data-act="evJoin" data-id="${esc(f.id)}">참여할래요</button>`}</div></div>`;
}
function rFind(el) {
  const L = feedList(), N = db.get('eventFeed', 'notice'), at = L.reduce((m, f) => (f.checkedAt || '') > m ? f.checkedAt : m, ''), X = L.filter(f => !fit || f.fit === fit);
  el.innerHTML = `${N?.text && !(N.until < today()) ? `<div class="card warn"><b>${esc(N.title || '알아 두세요')}</b><p class="sm" style="margin-bottom:0">${esc(N.text)}${/^https:\/\//.test(N.url || '') ? ` <a href="${esc(N.url)}" target="_blank" rel="noopener">기사 보기 ›</a>` : ''}</p></div>` : ''}
    ${L.length ? `<div class="chips">${[['', '전체'], ['loan', '대출로 옮기기'], ['cash', '여윳돈'], ['lock', '연금·ISA']].map(([k, t]) => [k, t, L.filter(f => !k || f.fit === k).length]).filter(x => x[2]).map(([k, t, n]) => `<button data-evfit="${k}" aria-pressed="${k === fit}">${t} ${n}</button>`).join('')}</div>` : ''}
    ${byBroker(X).map(([b, G]) => `<div class="evbk"><b>${esc(b)}</b><small>${G.length}개</small></div>${G.map(findCard).join('')}`).join('') || '<div class="none">지금 소개할 이벤트가 없어요. 새로 확인되면 여기에 보여요.</div>'}
    <p class="mut sm">클로드가 기사나 증권사 공지에서 기간과 혜택을 확인한 이벤트만 보여요.${at ? ` 마지막 확인 ${dd(at)}.` : ''} 조건이 바뀌거나 일찍 끝날 수 있으니 신청 전에 증권사 앱 공지를 꼭 확인해 주세요.</p>`;
}
function rEnd(el) {
  const P = paidAll(), ys = [...new Set([today().slice(0, 4), ...P.map(x => x.date.slice(0, 4))])].sort().reverse(); if (!ys.includes(yr)) yr = ys[0];
  const Y = P.filter(x => x.date.startsWith(yr)), sum = k => Y.reduce((s, x) => s + x[k], 0), int = sum('int'), net = sum('net');
  const L = [...new Set(Y.map(x => x.e))].map(e => { const G = Y.filter(x => x.e === e); return { e, c: calc(e), net: G.reduce((s, x) => s + x.net, 0), n: G.length, date: G.map(x => x.date).sort().pop() }; }).sort((a, b) => b.date.localeCompare(a.date));
  el.innerHTML = `${ys.length > 1 ? `<div class="chips">${ys.map(y => `<button data-evyr="${y}" aria-pressed="${y === yr}">${y}년</button>`).join('')}</div>` : ''}
    <div class="card hero sm"><span class="lab">${yr}년 이벤트로 번 돈</span><div class="fig num">${signedWon(net)}</div><div class="delta">${L.length}개 이벤트 · 이자와 비용을 뺀 금액이에요. 부수입에도 자동으로 들어가요.</div></div>
    ${L.length ? `<div class="kpis">${kpi('받은 상금', won(sum('get')))}${kpi('나간 이자', won(int))}${int > 0 ? kpi('이자 1만원당', man((net + int) / int * 1e4) + '원', '받은 셈') : ''}</div>` : ''}
    ${L.length ? `<div class="card"><h2>증권사별로 번 돈</h2>${(B => { const mx = Math.max(1, ...B.map(b => Math.abs(b[1]))); return B.map(([b, v]) => `<div class="catbar"><span>${esc(b)}</span><i><em style="width:${Math.max(3, Math.abs(v) / mx * 100)}%;background:${v < 0 ? 'var(--neg)' : 'var(--gold)'}"></em></i><b class="num ${pn(v)}">${signedWon(v)}</b></div>`).join(''); })(byBroker(Y).map(([b, X]) => [b, X.reduce((s, x) => s + x.net, 0)]).sort((a, b) => b[1] - a[1]))}</div>` : ''}
    ${L.map(({ e, c, net, n, date }) => `<div class="card ipc"><div class="ihead"><div>${ownPill(e)}<b class="nm">${esc(nameOf(e))}</b><small>${dd(date)} 받음${n > 1 ? ` · 상금 ${n}번` : ''}${c.days ? ` · ${c.own ? '넣은 날' : '빌린 날'} ${c.days}일` : ''}${closed(e) ? '' : ' · 아직 진행 중'}</small></div><b class="num ${pn(net)}">${signedWon(net)}</b></div>${open.has(e.id) ? breakdown(e, c) + effect(e, c) + `<div class="evsteps">${steps(e).filter(s => !s.k.includes(':')).map(s => stepRow(e, s)).join('')}</div>` + logList(e) : ''}<div class="ibtn"><button class="grow" data-act="evOpen" data-id="${esc(e.id)}">${open.has(e.id) ? '접기' : '자세히'}</button><button data-act="evEdit" data-id="${esc(e.id)}">고치기</button></div></div>`).join('') || '<div class="none">상금을 받은 이벤트가 여기에 모여요.</div>'}`;
}

/* ---------- 했어요: 실제로 한 날을 적으면 뒤 일정과 이자를 다시 계산 ---------- */
const save = async (e, msg) => { const old = db.get('events', e.id); await db.put('events', { ...e, updatedAt: Date.now() }); if (msg) toast(msg, () => old ? db.put('events', old) : db.del('events', e.id)); };
function stepSheet(id, k) {
  const e = db.get('events', id), s = e && steps(e).find(s => s.k === k); if (!s) return;
  const c = calc(e), td = today(), rep = typeOf(e) === 'repeat'; if (kd(k) === 't') return tradeSheet(e, k.slice(2));
  const get0 = rep ? (e.gets || []).find(g => g.id === 'pay')?.amt ?? (num(e.reward) - taxOf(e, num(e.reward))) : has(e.got) ? num(e.got) : c.get;
  openSheet(`<h2>${s.t}</h2><p class="mut sm">${esc(nameOf(e))}${s.s ? ' · ' + s.s : ''}</p><div class="form">${field('d', k === 'pay' ? '받은 날' : '한 날', s.done || (s.d && s.d <= td ? s.d : td), 'date', `max="${td}"`)}${k === 'pay' ? `<label>실제로 받은 금액(원)<input name="got" data-money inputmode="numeric" value="${won(get0).replace('원', '')}"></label>` : ''}</div>
    <p class="mut sm">${k === 'pay' ? '세금을 떼고 들어온 금액을 적어 주세요. 못 받았으면 0을 적으면 돼요. 저장하면 이자를 뺀 수익이 부수입에 들어가요.' : '계획과 다른 날이면 고쳐 주세요. 남은 일정과 이자를 다시 계산해요.'}</p>
    <div class="sact">${s.done ? `<button type="button" class="dan" data-act="evUndo" data-id="${esc(id)}" data-k="${k}">안 한 것으로</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">했어요</button></div>`, async fd => {
    const d = fd.get('d'); if (!d) return toast('날짜를 넣어 주세요'); if (d > td) return toast('오늘까지의 날짜만 적을 수 있어요');
    const o = { ...e, done: { ...e.done, [k]: d } }; if (k === 'pay') { if (!String(fd.get('got')).trim()) return toast('받은 금액을 넣어 주세요. 못 받았으면 0이에요'); if (rep) o.gets = [...(e.gets || []).filter(g => g.id !== 'pay'), { id: 'pay', d, amt: num(fd.get('got')) }]; else o.got = num(fd.get('got')); }
    o.d = fill(o); closeSheet(); await save(o, k === 'pay' ? '결산했어요. 부수입에도 들어가요' : '기록했어요');
  });
}

/** 그 회차에 거래한 것 적기: 여러 번 나눠 적으면 더해져요 */
function tradeSheet(e, rid) {
  const r = rounds(e).find(r => r.id === rid); if (!r) return; const td = today(), need = num(e.tradeAmt), left = Math.max(0, need - r.sum), hi = r.end < td ? r.end : td;
  openSheet(`<h2>${r.name} 거래 적기</h2><p class="mut sm">${esc(nameOf(e))} · ${dd(r.s)}~${dd(r.end)}${need ? ` · ${man(need)}원 이상 중 ${man(r.sum)}원 했어요` : r.n ? ` · ${r.n}번 했어요` : ''}</p>
    <div class="form">${field('d', '거래한 날', prevBiz(hi) >= r.s ? prevBiz(hi) : hi, 'date', `min="${r.s}" max="${hi}"`)}${need ? moneyIn('amt', '거래한 금액(원)', left || need) : ''}${moneyIn('cost', '수수료·손실(원)', num(e.fee), '0')}</div>${need ? '<p class="mut sm">산 금액과 판 금액을 더해서 인정하는지는 이벤트마다 달라요. 인정되는 금액만 적어 주세요.</p>' : ''}
    <div class="sact"><button type="button" data-act="close">취소</button><button class="pri">적기</button></div>`, async fd => {
    const d = fd.get('d'); if (!d || d < r.s || d > hi) return toast(`${dd(r.s)}부터 ${dd(hi)} 사이의 날짜를 넣어 주세요`); if (need && !num(fd.get('amt'))) return toast('거래한 금액을 넣어 주세요');
    const o = { ...e, log: [...(e.log || []), { id: uid(), d, amt: num(fd.get('amt')), cost: num(fd.get('cost')) }] }, x = rounds(o).find(x => x.id === rid); closeSheet(); await save(o, x.done ? `${r.name} 거래를 채웠어요` : `${man(need - x.sum)}원 더 거래하면 돼요`);
  });
}
/** 회차마다 주는 상금 */
function getSheet(id) {
  const e = db.get('events', id), R = num(e.reward);
  openSheet(`<h2>상금 받았어요</h2><p class="mut sm">${esc(nameOf(e))}</p><div class="form">${field('d', '받은 날', today(), 'date', `max="${today()}"`)}${moneyIn('amt', '받은 금액(원)', R - taxOf(e, R))}</div><p class="mut sm">그동안 든 이자와 비용을 빼고 부수입에 들어가요.</p><div class="sact"><button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`, async fd => {
    const d = fd.get('d'), amt = num(fd.get('amt')); if (!d || d > today() || !amt) return toast('받은 날과 금액을 확인해 주세요'); closeSheet(); await save({ ...e, gets: [...(e.gets || []), { id: uid(), d, amt }] }, '상금을 적었어요. 부수입에도 들어가요');
  });
}

/* ---------- 넣기·고치기 ---------- */
const DL = { apply: '신청하는 날', buy: '사는 날(대출 시작)', move: '옮기는 날', sell: '파는 날', repay: '대출 갚는 날', redep: '다시 넣는 날(대출 시작)', out: '다시 빼서 갚는 날', do: '조건 채우는 날', fund: '돈 넣는 날' };
function editSheet(id, pre) {
  const o = id && db.get('events', id), e = o ? JSON.parse(JSON.stringify(o)) : { id: uid(), type: 'move', rule: '', loan: '', tax: '', createdAt: Date.now(), ...pre };
  const brokers = [...new Set([...db.all('brokers').map(b => b.name), ...ipo.DEF_BROKERS, ...all().map(x => x.broker)].filter(Boolean))];
  const last = all().filter(x => x.from).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0]; if (!o && last) { e.from = last.from; e.item = last.item; }
  const m = (n, l, ph = '') => moneyIn(n, l, num(e[n]), ph), mz = (n, l, ph = '') => `<label>${l}<input name="${n}" data-money inputmode="numeric" value="${has(e[n]) ? num(e[n]).toLocaleString('ko-KR') : ''}" placeholder="${ph}"></label>`; // mz: 0도 값으로 봐요
  const loanOpts = () => { const L = loansOf({ owner: $('#sForm')?.owner?.value || e.owner }); return [...L.map(l => [l.id, `${l.name} (연 ${lrate(l)}%)`]), ...(L.length > 1 ? [['auto', '금리가 낮은 것부터 나눠서']] : []), ['man', '금리 직접 넣기'], ['own', '내 돈으로 (이자 없음)']]; };
  let picked = !!o; const defLoan = (A = num(e.amount)) => { const c = loansOf(e).filter(l => l.kind !== '현금' && l.mode !== 'fixed').sort((a, b) => lrate(a) - lrate(b)); return c.find(l => ipo.availOf(l) >= A)?.id || (c.length > 1 ? 'auto' : c[0]?.id) || 'man'; };
  if (!e.loan) e.loan = defLoan(); if (o && ![...loansOf(e).map(l => l.id), 'auto', 'man', 'own'].includes(e.loan)) { e.rate = calc(e).rate; e.loan = 'man'; }
  openSheet(`<h2>${o ? '이벤트 고치기' : '이벤트 넣기'}</h2>
    <div class="seg evtypes" role="group" aria-label="이벤트 종류">${TYPES.map(([k, t]) => `<button type="button" data-evtype="${k}" aria-pressed="${typeOf(e) === k}">${t}</button>`).join('')}</div><input type="hidden" name="type" value="${typeOf(e)}">
    <h3 class="isec">이벤트 내용</h3><div class="form">
      <label>이벤트 증권사<input name="broker" list="evBrokers" value="${esc(e.broker || '')}" maxlength="20" placeholder="예: KB증권"></label><datalist id="evBrokers">${brokers.map(b => `<option value="${esc(b)}">`).join('')}</datalist>
      ${select('owner', '누구 계좌', ownOf(e), OWNERS)}${field('title', '이름(비워도 돼요)', e.title, 'text', 'maxlength="40" placeholder="예: 1월 입고 이벤트"')}
      ${field('evStart', '이벤트 시작', e.evStart, 'date')}${field('evEnd', '이벤트 마감', e.evEnd, 'date')}
      <div data-for="move cash">${field('holdTo', '자산 유지 마지막 날', e.holdTo, 'date')}</div>${field('payDate', '상금 받는 날(예정)', e.payDate, 'date')}
      <div data-for="move cash">${select('rule', '유지 조건', e.rule || '', RULES)}</div></div>
    <div data-for="repeat"><h3 class="isec">매번 할 일</h3><div class="form">${select('every', '얼마나 자주', e.every || 'week', [['week', '매주 (월~일)'], ['month', '매달 (말일까지)']])}${m('tradeAmt', '한 번에 거래할 금액(원)', '비우면 한 번만 거래하면 돼요')}</div></div>
    <h3 class="isec">돈</h3><div class="form">
      <div data-for="move cash repeat">${m('amount', '<span id="evAmtL">옮길 금액(원)</span>', '')}</div>${m('reward', '상금(원)', '')}
      <div data-for="repeat">${select('per', '상금은 언제', e.per || 'all', [['all', '끝나고 한 번에'], ['each', '회차마다 (매주·매달)']])}</div>
      ${select('tax', '상금 세금', e.tax || '', [['', '22% 떼요 (5만원 넘을 때)'], ['no', '안 떼요 (증권사가 내요)']])}
      <div data-for="move cash repeat" id="evLoan">${select('loan', '어디서 빌려요', e.loan, loanOpts())}</div><div data-for="move cash repeat" id="evRate">${field('rate', '대출 이율(연 %)', e.rate, 'text', 'inputmode="decimal" placeholder="4.5"')}</div></div>
    <div class="prev" id="evPrev"></div>
    <details class="rno" id="evDates"><summary>날짜 직접 고치기</summary><p class="mut sm">비워 두면 영업일에 맞춰 자동으로 잡아요.</p><div class="form">${Object.entries(DL).map(([k, l]) => `<div data-k="${k}">${field('d_' + k, l, (e.man || []).includes(k) || e.done?.[k] ? e.done?.[k] || e.d?.[k] : '', 'date')}<small class="mut" data-auto="${k}"></small></div>`).join('')}</div></details>
    <details class="rno"><summary>더 자세히</summary><div class="form">
      <div data-for="move">${field('item', '옮길 주식', e.item, 'text', 'maxlength="30" placeholder="TIGER CD금리"')}</div><div data-for="move">${field('from', '사는 증권사', e.from, 'text', 'list="evBrokers" maxlength="20" placeholder="예: 삼성증권"')}</div>
      <div data-for="move cash" id="evAmt2">${m('amount2', '마지막 날 다시 넣을 금액', '비우면 옮길 금액과 같아요')}</div>
      ${m('fee', '<span id="evFeeL">수수료·비용(원)</span>', '0')}<div data-for="move">${mz('pl', '주식 사고판 차익(원)', '손해면 -를 붙여요')}</div><div data-for="move">${field('yld', '옮길 주식의 연 수익률(%)', e.yld, 'text', 'inputmode="decimal" placeholder="차익을 모를 때 예상용"')}</div>
      <div data-for="move cash repeat">${mz('intActual', '실제로 낸 이자(원)', '비우면 자동 계산')}</div>${field('link', '이벤트 주소', e.link, 'url', 'placeholder="https://"')}${field('memo', '메모·조건', e.memo, 'text', 'maxlength="200"')}</div></details>
    ${sheetActions(!!o, 'evDel', e.id)}`, async () => {
    const n = read(); if (!n.broker && !n.title) return toast('증권사나 이름을 넣어 주세요');
    if (typeOf(n) === 'repeat' && (!n.evStart || !n.evEnd)) return toast('이벤트 시작과 마감을 넣어 주세요');
    if (!['etc', 'repeat'].includes(typeOf(n)) && !num(n.amount)) return toast('옮길 금액을 넣어 주세요');
    if (typeOf(n) !== 'etc' && num(n.amount) && n.loan === 'man' && !has(n.rate)) return toast('대출 이율을 넣어 주세요');
    if (n.evStart && n.evEnd && n.evEnd < n.evStart) return toast('이벤트 마감이 시작보다 빨라요');
    closeSheet(); if (!closed(n)) { tab = 'now'; bk = ''; } await save(n, '저장했어요'); rerender();
  });
  const f = $('#sForm'), v = k => String(f.elements[k]?.value ?? '').trim();
  function read() {
    const n = { ...e, type: v('type'), done: { ...e.done } }; for (const k of ['broker', 'title', 'owner', 'evStart', 'evEnd', 'holdTo', 'payDate', 'rule', 'tax', 'loan', 'rate', 'item', 'from', 'link', 'memo', 'yld', 'per', 'every']) n[k] = v(k);
    for (const k of ['amount', 'amount2', 'reward', 'fee', 'tradeAmt']) n[k] = num(v(k)); for (const k of ['pl', 'intActual']) n[k] = v(k) === '' ? '' : num(v(k));
    const K = keysOf(n), d0 = { ...e.d }; n.man = []; // 화면에 있는 날짜 칸만 봐요
    for (const k of K) { const x = v('d_' + k); if (n.done[k]) { if (x) n.done[k] = x; } else if (x && k !== 'pay') { n.man.push(k); d0[k] = x; } }
    if (!n.man.includes('buy') && (!o || (e.man || []).includes('buy') || e.evStart !== n.evStart || e.type !== n.type)) d0.buy = '';
    n.d = d0; n.d = fill(n);
    // 이미 빌린 뒤에는 그때 금리를 그대로 두고, 대출·금액을 바꿨을 때만 다시 적어요
    const same = o && o.src && ['loan', 'rate', 'type'].every(k => String(o[k] ?? '') === String(n[k] ?? '')) && num(o.amount) === n.amount && ownOf(o) === ownOf(n);
    n.src = same && o.done?.buy ? o.src : sources(n);
    if (n.owner === 'me') delete n.owner; return n;
  }
  function show() {
    const n = read(), t = typeOf(n), K = keysOf(n), c = calc(n), s = shorter(n);
    f.querySelectorAll('[data-for]').forEach(x => x.hidden = !x.dataset.for.split(' ').includes(t));
    f.querySelectorAll('[data-evtype]').forEach(b => b.setAttribute('aria-pressed', b.dataset.evtype === t));
    f.querySelectorAll('#evDates [data-k]').forEach(x => { x.hidden = !K.includes(x.dataset.k); }); const keep = t === 'repeat', noKeep = keep && !n.amount; $('#evLoan').hidden = t === 'etc' || noKeep; $('#evRate').hidden = t === 'etc' || noKeep || n.loan !== 'man'; $('#evAmt2').hidden = !['move', 'cash'].includes(t) ||
      n.rule === 'all';
    $('#evAmtL').textContent = keep ? '유지할 자산(원, 없으면 비워요)' : t === 'cash' ? '넣을 금액(원)' : '옮길 금액(원)'; $('#evFeeL').textContent = keep ? '한 번 거래할 때 비용(원)' : '수수료·비용(원)';
    f.querySelectorAll('[data-auto]').forEach(x => { x.textContent = !v('d_' + x.dataset.auto) && n.d[x.dataset.auto] ? '자동 ' + dd(n.d[x.dataset.auto]) : ''; });
    $('#evPrev').innerHTML = (['move', 'cash'].includes(t) && !n.amount) || !n.reward || (keep && !rounds(n).length) ? `<p class="mut sm" style="margin:0">${keep ? '시작·마감 날짜와' : '금액과'} 상금을 넣으면 일정과 남는 돈이 바로 나와요.</p>` : `${keep ? `<p class="sm" style="margin-top:0">${rounds(n).length}번 거래해요. ${rounds(n).slice(0, 4).map(r => `${r.name} ${dd(r.due)}까지`).join(', ')}${rounds(n).length > 4 ? ' …' : ''}</p>` : ''}<div class="evline">${K.filter(k => k !== 'apply').map(k => `<span style="--c:${COL[k]}">${SHORT[k]}<b>${n.d[k] ? dd(n.d[k]) : '미정'}</b></span>`).join('')}</div>${breakdown(n, c)}${effect(n, c)}
      ${s ? `<p class="note">${dd(s.b)}에 ${s.same ? '사서 옮긴 날 바로 팔면' : '사면'} 처음 빌리는 기간이 ${s.cur}일에서 <b>${s.days}일</b>로 줄어요.${s.save > 0 ? ` 이자 ${won(s.save)}을 아껴요.` : ''} <button type="button" class="txt" data-evbest="${s.b}|${s.same ? s.sl : ''}">이 날로 바꾸기</button></p>` : ''}${warns(n).map(w => `<p class="note evw">${w.replace(' 확인한 뒤 「고치기」에서 유지 조건을 골라 주세요.', ' 확인한 뒤 위의 유지 조건을 골라 주세요.')}</p>`).join('')}`;
  }
  f.oninput = ev => { if (ev.target.name === 'loan') picked = true; if (ev.target.name === 'amount' && !picked && v('type') !== 'repeat') f.elements.loan.value = defLoan(num(v('amount'))); if (ev.target.name === 'owner') { const keep = v('loan'), O = loanOpts(); f.elements.loan.innerHTML = O.map(([a, b]) => `<option value="${esc(a)}">${esc(b)}</option>`).join(''); f.elements.loan.value = O.some(x => x[0] === keep) ? keep : 'man'; } show(); };
  f.onclick = ev => {
    const t = ev.target.closest('[data-evtype]'), b = ev.target.closest('[data-evbest]');
    if (t) { f.elements.type.value = t.dataset.evtype; if (!picked) f.elements.loan.value = t.dataset.evtype === 'repeat' ? 'own' : defLoan(num(v('amount'))); show(); }
    if (b) { const [x, y] = b.dataset.evbest.split('|'); f.elements.d_buy.value = x; f.elements.d_sell.value = y; show(); }
  };
  show();
}

document.addEventListener('click', async ev => {
  const q = s => ev.target.closest(s), t = q('[data-evtab]'), d = q('[data-evday]'), m = q('[data-evm]'), y = q('[data-evyr]');
  if (t) { tab = t.dataset.evtab; return rerender(); }
  if (d) { calD = d.dataset.evday; return rerender(); }
  if (m) { const k = +m.dataset.evm, [a, b] = (calM || today().slice(0, 7)).split('-').map(Number), x = new Date(a, b - 1 + k, 1); calM = k ? `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}` : today().slice(0, 7); calD = ''; return rerender(); }
  const ft = q('[data-evfit]'); if (ft) { fit = ft.dataset.evfit; return rerender(); }
  const bb = q('[data-evbk]'); if (bb) { bk = bb.dataset.evbk; return rerender(); }
  if (y) { yr = y.dataset.evyr; return rerender(); }
  const b = q('[data-act]'); if (!b) return; const { act: a, id, k } = b.dataset;
  if (a === 'evNew') editSheet();
  else if (a === 'evJoin') { // 소개한 이벤트의 날짜·조건을 채운 채로 넣기 창을 열어요. 금액과 상금은 내 것에 맞게 적어요
    const f = db.get('eventFeed', id); if (!f) return; const u = (f.sources || []).map(s => s.url).find(u => /^https:\/\//.test(u || '')) || '';
    editSheet(null, { feed: f.id, type: typeOf(f), broker: f.broker, title: String(f.title).slice(0, 40), evStart: f.evStart || '', evEnd: f.evEnd, holdTo: f.holdTo || '', rule: ['last', 'all'].includes(f.rule) ? f.rule : '', every: f.every || 'week', memo: [f.reward, f.cond].filter(Boolean).join(' / ').slice(0, 200), link: u });
  }
  else if (a === 'evEdit') editSheet(id);
  else if (a === 'evOpen') { open.has(id) ? open.delete(id) : open.add(id); rerender(); }
  else if (a === 'evStep') stepSheet(id, k);
  else if (a === 'evGet') getSheet(id);
  else if (a === 'evLogDel') confirmTwice(b, async () => { const e = db.get('events', id); await save({ ...e, log: (e.log || []).filter(x => x.id !== k), gets: (e.gets || []).filter(x => x.id !== k) }, '지웠어요'); });
  else if (a === 'evPushLater') { localStorage.setItem('evPushLater', '1'); rerender(); }
  else if (a === 'evUndo') { const e = db.get('events', id), done = { ...e.done }; delete done[k]; const o = { ...e, done }; if (k === 'pay') { delete o.got; if (o.gets) o.gets = o.gets.filter(g => g.id !== 'pay'); } o.d = fill(o); closeSheet(); await save(o, '안 한 것으로 바꿨어요'); }
  else if (a === 'evDel') confirmTwice(b, async () => {
    closeSheet(); const S = db.all('solEntries').filter(s => s.auto === 'event' && !s.edited && (s.id === 'event-' + id || s.id.startsWith(`event-${id}-`))), old = await db.del('events', id); for (const s of S) await db.del('solEntries', s.id);
    toast('삭제했어요', async () => { await db.put('events', old); for (const s of S) await db.put('solEntries', s); });
  });
});
