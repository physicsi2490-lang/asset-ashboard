// 가계부 「투자」(예금·적금·주식) ↔ 자산 탭 연동.
// 투자는 써서 없어진 돈이 아니라 자산으로 옮긴 돈이라 지출에 넣지 않아요.
// 가계부 기록(book, kind 'inv')에는 자산을 얼마나 바꿨는지(ap)를 함께 적어 두고, 고치거나 지우면 그만큼 되돌려요.
//   ap = { ac 넣은 계좌, amount, fr 나간 통장(선택), code·name·qty·unit 산 종목(선택) }
//   - 예금·적금: 계좌 금액 +  · 주식: 종목을 적으면 보유 수량·평균단가 +, 안 적으면 예수금 +
//   - 주식 평가금액은 「수량 × 종가」로 계산되므로 산 금액을 따로 더하지 않아요 (두 번 더해지지 않게).
import * as db from './db.js?v=202612250300';
import * as stk from './stocks.js?v=202612250300';
import { esc, num, today, won, man } from './util.js?v=202612250300';

export const TYPES = ['예금', '적금', '주식'];
const OWN = { mom: '엄마', dad: '아빠' };
const isStock = a => a?.cat === 'stock';
export const label = a => (OWN[a.owner] ? `[${OWN[a.owner]}] ` : '') + a.name;
const sorted = l => l.sort((a, b) => !!OWN[a.owner] - !!OWN[b.owner] || (a.order ?? 1e9) - (b.order ?? 1e9) || stk.acctValue(b) - stk.acctValue(a));
/** 그 투자를 담을 수 있는 자산 탭 계좌 */
export const acctsOf = type => sorted(db.all('accounts').filter(a => a.cat === (type === '주식' ? 'stock' : 'cash')));
/** 종목을 적을 수 있는 계좌인지: 금액만 적어 둔 예전 주식 계좌는 그 금액이 사라지지 않게 금액만 더해요 */
export const canHold = a => !a || (isStock(a) && (Array.isArray(a.holdings) || !num(a.value)));

const entries = () => db.all('book').filter(e => e.kind === 'inv');
/** 증권 계좌 예수금으로 산 것은 이미 투자로 옮긴 돈이라 합계에 다시 넣지 않아요 */
export const total = l => l.reduce((s, e) => s + (e.kind === 'inv' && !e.own ? Math.abs(+e.amount || 0) : 0), 0);
/** 새 기록의 기본 계좌: 같은 종류를 마지막에 넣은 곳 → 이름·메모에 「적금」처럼 적힌 곳 → 주식은 첫 계좌. 모르면 직접 고르게 비워 둬요 */
export function defaults(type) {
  const last = entries().filter(e => e.cat === type).sort((a, b) => (b.created || 0) - (a.created || 0))[0], l = acctsOf(type), has = id => l.some(a => a.id === id);
  const ac = last && has(last.ac) ? last.ac : l.find(a => (a.name + ' ' + (a.memo || '')).includes(type))?.id || (type === '주식' ? l[0]?.id : '') || '';
  return { ac: ac || (l.length ? '' : 'new'), fr: last?.fr && db.get('accounts', last.fr) ? last.fr : '' };
}

/* ---------- 자산 금액 바꾸기 ---------- */
const r6 = v => Math.round(v * 1e6) / 1e6, r2 = v => Math.round(v * 100) / 100;
function shift(a, v) {
  if (isStock(a) && !a.holdings && !num(a.value)) a.holdings = [];
  if (isStock(a) && Array.isArray(a.holdings)) a.cash = num(a.cash) + v; else a.value = num(a.value) + v;
}
function hold(a, p, sign) {
  if (!Array.isArray(a.holdings)) a.holdings = [];
  const key = stk.resolve(p.code) || p.code, h = a.holdings.find(x => (stk.resolve(x.code) || x.code) === key), q = num(p.qty), u = num(p.unit);
  if (sign > 0) {
    if (!h) return void a.holdings.push({ code: p.code, ...(p.name ? { name: p.name } : {}), qty: q, avg: r2(u), market: p.market });
    const old = num(h.qty), avg = num(h.avg);
    h.avg = avg && u ? r2((avg * old + u * q) / (old + q)) : avg; h.qty = r6(old + q);
  } else if (h) {
    const old = num(h.qty), avg = num(h.avg), rest = r6(old - q);
    if (rest <= 0) return void a.holdings.splice(a.holdings.indexOf(h), 1);
    const v = (avg * old - u * q) / rest; if (avg && u && v > 0) h.avg = r2(v); h.qty = rest;
  }
}
function run(accts, ap, sign) {
  if (!ap) return;
  const to = accts[ap.ac], fr = ap.fr ? accts[ap.fr] : null;
  if (to) ap.code ? hold(to, ap, sign) : shift(to, sign * ap.amount);
  if (fr) shift(fr, -sign * ap.amount);
}
/** 옛 기록(was)을 되돌리고 새 기록(now)을 반영한 계좌들. get(id) → 지금 계좌 */
export function moved(was, now, get = id => db.get('accounts', id)) {
  const m = {}; for (const p of [was, now]) for (const id of [p?.ac, p?.fr]) if (id && !m[id]) { const a = get(id); if (a) m[id] = JSON.parse(JSON.stringify(a)); }
  run(m, was, -1); run(m, now, 1);
  for (const a of Object.values(m)) { if (isStock(a) && Array.isArray(a.holdings)) a.value = stk.isStockAcct(a) ? stk.acctValue(a) : num(a.cash); a.updatedAt = today(); }
  return Object.values(m);
}
/** 종목 칸에 적은 글 → { code, name, market, qty, unit(현지 통화 매수가) } */
export function parseStock(raw, qty, amount) {
  const fd = new FormData(); fd.append('h_code', raw); fd.append('h_qty', qty); fd.append('h_avg', '');
  const l = stk.readHoldings(fd); if (l.bad.length) return { bad: l.bad[0] }; if (!l.length) return null;
  const { avg, ...h } = l[0], fx = h.market === 'KR' ? 1 : db.get('prices', 'USDKRW')?.price || 0;
  return { ...h, unit: fx ? r2(amount / h.qty / fx) : 0 };
}
/** 기록을 저장하면서 자산도 함께 바꿔요 (한 번에 저장돼서 한쪽만 바뀌는 일이 없어요) */
export async function save(e, was, acct) {
  const accts = moved(was?.ap, e.ap, id => acct?.id === id ? acct : db.get('accounts', id));
  await db.putAll([['book', e.id, e], ...accts.map(a => ['accounts', a.id, a])]);
  if (e.ap?.code) stk.requestPrices([e.ap]);
}
export const remove = e => db.putAll([['book', e.id, null], ...moved(e.ap, null).map(a => ['accounts', a.id, a])]);
/** 매달 고정 투자: 여러 기기에서 열어도 자산이 두 번 늘지 않게 서버의 최신 기록을 보고 없을 때만 넣어요 */
export function saveOnce(e, f) {
  const ids = f.lk === false ? [] : [f.ac, f.fr].filter(Boolean);
  return db.freshSave([['book', e.id], ...ids.map(id => ['accounts', id])], get => {
    if (get('book', e.id)) return null;
    if (ids.length && get('accounts', f.ac)) e.ap = { ac: f.ac, amount: e.amount, ...(f.fr && get('accounts', f.fr) ? { fr: f.fr } : {}) };
    return [['book', e.id, e], ...moved(null, e.ap, id => get('accounts', id)).map(a => ['accounts', a.id, a])];
  });
}

/* ---------- 화면 조각 ---------- */
/** 기록 한 줄의 설명 */
export function where(e) {
  const a = db.get('accounts', e.ac), p = e.ap;
  return `${esc(e.cat)}${a ? ' → ' + esc(label(a)) : ''}${p?.code ? ` · ${esc(stk.nameOf(p))} ${num(p.qty).toLocaleString('ko-KR')}주` : ''}${e.own ? ' · 예수금으로 매수' : ''}${p ? '' : ' · 자산 반영 안 함'}`;
}
/** 가계부 월 화면의 「투자」 카드 */
export function card(l, income) {
  const inv = l.filter(e => e.kind === 'inv'), by = {}, tot = total(inv);
  inv.filter(e => !e.own).forEach(e => { const k = db.get('accounts', e.ac) ? e.ac : '-' + e.cat; (by[k] = by[k] || { cat: e.cat, v: 0 }).v += Math.abs(+e.amount || 0); });
  const rows = Object.entries(by).sort((a, b) => b[1].v - a[1].v).map(([k, o]) => { const a = db.get('accounts', k); return `<a class="item" href="#assets"><span class="ic">${ICON[o.cat] || '📊'}</span><span class="t"><b>${a ? esc(label(a)) : esc(o.cat)}</b><small>${a ? `지금 자산 탭 금액 ${won(stk.acctValue(a))}` : '자산 탭 계좌와 연결 안 됨'}</small></span><span class="v num gold">${won(o.v)}</span></a>`; }).join('');
  return `<div class="card" id="bkInv"><div class="chead"><h2>📊 투자</h2>${tot ? `<span class="mut sm">이 달 ${won(tot)}${income > 0 ? ` · 수입의 ${Math.round(tot / income * 100)}%` : ''}</span>` : ''}</div>
    ${rows || '<p class="mut sm">예금·적금·주식에 넣은 돈을 적으면 자산 탭 금액도 함께 늘어나요. 쓴 돈이 아니라서 지출에는 들어가지 않아요.</p>'}
    <div class="row"><button data-act="bkInvAdd">＋ 투자 기록</button></div></div>`;
}
export const ICON = { 예금: '🏦', 적금: '🐷', 주식: '📊' };
/** 자산 탭 계좌 줄: 이번 달 가계부에서 넣은 돈 */
export function monthNote(id) { const v = total(entries().filter(e => e.ap?.ac === id && e.date?.startsWith(today().slice(0, 7)))); return v ? `가계부 이번 달 +${man(v)}원` : ''; }
/** 자산 탭 계좌 수정 창: 가계부에서 이 계좌로 넣은 기록 */
export function history(id) {
  const l = entries().filter(e => e.ap?.ac === id).sort((a, b) => b.date.localeCompare(a.date)); if (!l.length) return '';
  return `<div class="full invhist"><small class="mut">📒 가계부에서 넣은 기록 ${l.length}건 · 모두 ${won(total(l))}</small>${l.slice(0, 5).map(e => `<div><span>${e.date.slice(2).replace(/-/g, '.')}</span><span>${esc(e.ap.code ? stk.nameOf(e.ap) + ' ' + num(e.ap.qty).toLocaleString('ko-KR') + '주' : e.memo || e.cat)}</span><b class="num">${won(e.amount)}</b></div>`).join('')}<small class="mut">이 돈은 위 금액에 이미 들어 있어요.</small></div>`;
}
const opt = (v, t, sel) => `<option value="${esc(v)}"${v === sel ? ' selected' : ''}>${esc(t)}</option>`;
export function acctOptions(type, sel) {
  return (sel ? '' : opt('', '자산 계좌를 골라 주세요', '')) + acctsOf(type).map(a => opt(a.id, `${label(a)} · ${man(stk.acctValue(a))}원`, sel)).join('') + opt('new', `＋ 새 ${type} 계좌 만들기`, sel);
}
export function fromOptions(sel) {
  const st = acctsOf('주식').filter(a => num(a.cash) > 0 || a.id === sel);
  return opt('', '빼지 않기', sel || '') + acctsOf('예금').map(a => opt(a.id, `${label(a)} · ${man(num(a.value))}원`, sel)).join('') + st.map(a => opt(a.id, `${label(a)} 예수금 · ${man(num(a.cash))}원`, sel)).join('');
}
/** 빠른 입력 확인 화면에서 쓰는 계좌 고르기 */
export function quickOptions(sel) {
  const g = (t, l) => l.length ? `<optgroup label="${t}">${l.map(a => opt(a.id, label(a), sel)).join('')}</optgroup>` : '';
  return opt('', '자산에 반영 안 함', sel || '') + g('예금·적금', acctsOf('예금')) + g('주식', acctsOf('주식'));
}
/** 저장하면 자산이 어떻게 바뀌는지 한 줄로 */
export function preview(was, now) {
  if (!now) return '자산 탭 금액은 그대로 두고 가계부에만 적어요.';
  const l = moved(was, now), out = [];
  for (const id of [now.ac, now.fr]) {
    const b = db.get('accounts', id), a = l.find(x => x.id === id); if (!a || !b) continue;
    if (id === now.ac && now.code) { const h = x => num((x.holdings || []).find(y => (stk.resolve(y.code) || y.code) === (stk.resolve(now.code) || now.code))?.qty); out.push(`${esc(label(a))}: ${esc(stk.nameOf(now))} ${h(b).toLocaleString('ko-KR')}주 → <b>${h(a).toLocaleString('ko-KR')}주</b>`); if (now.fr !== id) continue; }
    const cash = isStock(a) && Array.isArray(a.holdings), v = x => cash ? num(x.cash) : num(x.value);
    out.push(`${esc(label(a))}${cash ? ' 예수금' : ''}: ${won(v(b))} → <b>${won(v(a))}</b>`);
  }
  return [...new Set(out)].join('<br>');
}
