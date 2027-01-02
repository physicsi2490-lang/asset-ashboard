// 알뜰폰 테크: 회선마다 받은 혜택, 낸 통신비, 아낀 통신비를 모아 실제로 남는 이득을 계산하고 해지할 날을 챙겨요.
import * as db from './db.js?v=202701021020';
import { esc, num, uid, today, addDays, ymd, won } from './util.js?v=202701021020';
import { $, kpi, pn, signedWon, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202701021020';
import * as sol from './sol.js?v=202701021020';

const OWNERS = [['me', '나'], ['spouse', '배우자'], ['mom', '엄마'], ['dad', '아빠']], OWN = Object.fromEntries(OWNERS);
const ownOf = e => OWN[e?.owner] ? e.owner : 'me';
const NETS = [['', '모르겠어요'], ['SKT', 'SKT망'], ['KT', 'KT망'], ['LGU+', 'LG U+망']];
const CARRIERS = ['KB리브모바일', '토스모바일', 'KT엠모바일', 'U+유모바일', 'SK세븐모바일', '헬로모바일', '프리티', '이야기모바일', '티플러스', '아이즈모바일', '스마텔', '핀다이렉트', '모빙', '인스모바일', '우리WON모바일'];
const LOCK = 90; // 개통하고 약 90일 동안은 번호이동이 제한돼요
const GCAT = '통신사 사은품';
const all = () => db.all('mvno');
/** 직접 쓴 내역: {dir: in 들어온 돈 | out 나간 돈, name, amt, date, line(비워도 됨), memo}. 지운 회선에 붙어 있던 내역은 회선 없는 내역으로 봐요 */
const logs = () => db.all('mvnoLog'), lineOf = x => x.line && db.get('mvno', x.line), freeLogs = () => logs().filter(x => !lineOf(x));
const logRows = L => L.map(x => ({ t: x.dir === 'out' ? 'etc' : 'gift', d: x.date, amt: x.dir === 'out' ? -num(x.amt) : num(x.amt), f: false }));
const has = v => v != null && v !== '';
const dd = d => d ? `${d.slice(0, 4) === today().slice(0, 4) ? '' : d.slice(2, 4) + '년 '}${+d.slice(5, 7)}/${+d.slice(8)}` : '날짜 미정';
const diff = (a, b) => Math.round((new Date(b + 'T00:00') - new Date(a + 'T00:00')) / 864e5);
const dday = d => { if (!d) return ''; const n = diff(today(), d); return n === 0 ? '오늘' : n > 0 ? 'D-' + n : -n + '일 지남'; };
/** k달 뒤 같은 날. 그 달에 없는 날이면 말일 */
const mAdd = (s, k) => { const [y, m, d] = s.split('-').map(Number), last = new Date(y, m + k, 0).getDate(); return ymd(new Date(y, m - 1 + k, Math.min(d, last))); };
/** 시작한 날부터 그날 전까지 요금을 내는 달 수 (하루라도 쓰면 한 달) */
const monthsTo = (s, end) => { let k = 0; while (k < 240 && mAdd(s, k) < end) k++; return k; };
const nameOf = e => e.carrier || '알뜰폰';
const ended = e => !!e.end && e.end <= today();

/* ---------- 계산 ---------- */
const promoOf = e => Math.round(num(e.promoMonths)), keepOf = e => Math.round(num(e.keep));
/** 할인이 끝나는 날 */
const promoEnd = e => e.promoEnd || (e.start && promoOf(e) ? mAdd(e.start, promoOf(e)) : '');
/** 사은품 유지 조건과 번호이동 제한을 모두 지나, 마음 놓고 옮길 수 있는 첫날 */
const freeDay = e => e.start ? [addDays(e.start, LOCK), keepOf(e) ? mAdd(e.start, keepOf(e)) : ''].sort().pop() : '';
/** 매달 받는 혜택의 횟수: 시작일부터 종료일까지 한 달에 한 번. 종료일이 없던 예전 기록은 적어 둔 횟수(n)를 써요 */
const timesOf = g => { const n = Math.max(1, Math.round(num(g.n)) || 1); if (!g.due || !g.to) return n; let k = 1; while (k < 120 && mAdd(g.due, k) <= g.to) k++; return k; };
const giftEnd = g => g.to || (g.due && timesOf(g) > 1 ? mAdd(g.due, timesOf(g) - 1) : '');
const isMonthly = g => !!g.to || timesOf(g) > 1;
/** 해지하는 날: 실제로 해지한 날 > 직접 정한 날 > 할인이 끝나는 날(없으면 매달 받는 혜택이 끝나는 날). 유지 조건보다 빠르면 유지 조건을 채운 날 */
const leaveOf = e => e.end || e.leave || (e => { const d = promoEnd(e) || (e.start ? (e.gifts || []).map(giftEnd).sort().pop() : ''); return d ? [d, freeDay(e)].sort().pop() : ''; })(e);
const feeAt = (e, k) => { const p = promoOf(e); return p && k >= p && has(e.afterFee) ? num(e.afterFee) : num(e.fee); };
/** 혜택을 받을 차례마다 하나씩 (매달 나눠 주는 혜택은 여러 개) */
export function parts(e, all) {
  const lv = leaveOf(e), out = [];
  for (const g of e.gifts || []) {
    const n = timesOf(g), top = Math.max(n, ...Object.keys(g.got || {}).map(k => +k + 1)); // 기간을 줄여도 이미 받은 것은 남겨요
    for (let k = 0; k < top; k++) {
      const got = g.got?.[k], due = g.due ? mAdd(g.due, k) : ''; if (!got && k >= n) continue;
      if (!got && !all && isMonthly(g) && lv && due && due > lv) continue; // 매달 받는 혜택은 해지하고 나면 못 받는 것으로 봐요
      out.push({ e, g, k, n, key: g.id + ':' + k, name: g.name || '혜택', d: got?.d || due, amt: got ? num(got.amt) : num(g.amt), got });
    }
  }
  return out;
}
/** 들어오고 나간 돈을 날짜대로. f: 아직 오지 않은 것 */
function ledger(e) {
  const td = today(), L = [], lv = leaveOf(e), push = (t, d, amt, f) => amt && L.push({ t, d, amt, f });
  if (e.start) {
    push('setup', e.start, -num(e.setup), e.start > td);
    const until = e.end || [lv, addDays(td, 1), keepOf(e) ? mAdd(e.start, keepOf(e)) : ''].sort().pop(), N = Math.max(1, monthsTo(e.start, until)), est = [...Array(N)].map((_, k) => feeAt(e, k)), sum = est.reduce((a, b) => a + b, 0);
    const paid = e.end && has(e.paid) ? num(e.paid) : null; // 실제로 낸 합계를 적었으면 그 금액에 맞춰요
    est.forEach((v, k) => { const d = mAdd(e.start, k); push('fee', d, -(paid == null ? v : sum ? v * paid / sum : paid / N), d > td); push('base', d, num(e.base), d > td); });
  }
  for (const p of parts(e)) push('gift', p.d, p.amt, !p.got);
  return [...L, ...logRows(logs().filter(x => x.line === e.id))];
}
const add = L => { const s = { gift: 0, fee: 0, setup: 0, etc: 0, base: 0 }; for (const x of L) s[x.t] += x.amt; return { ...s, net: s.gift + s.fee + s.setup + s.etc + s.base, hand: s.gift + s.fee + s.setup + s.etc }; };
/** all: 끝까지 갔을 때 · now: 지금까지 */
export function calc(e) { const L = ledger(e); return { all: add(L), now: add(L.filter(x => !x.f)), months: L.filter(x => x.t === 'fee').length || (e.start ? Math.max(1, monthsTo(e.start, e.end || leaveOf(e) || addDays(today(), 1))) : 0) }; }
/** 지금 챙길 일: 받을 혜택과 해지할 날 */
function todos(L = all()) {
  const out = [];
  for (const e of L) {
    for (const p of parts(e)) if (!p.got) out.push({ e, p, d: p.d, t: `${p.name}${p.n > 1 ? ` ${p.k + 1}/${p.n}회` : ''} 받기${p.n > 1 && p.k === p.n - 1 ? ' (마지막)' : ''}`, s: won(p.amt) });
    const lv = leaveOf(e); if (!ended(e) && lv) out.push({ e, d: lv, t: '알뜰폰 해지하기', s: promoOf(e) && has(e.afterFee) ? `할인이 끝나면 월 ${won(num(e.afterFee))}` : e.leave ? '해지하기로 정한 날' : '옮길 곳을 미리 골라 두세요' });
  }
  return out.sort((a, b) => (a.d || '9').localeCompare(b.d || '9'));
}
export function summary() {
  const y = today().slice(0, 4), A = all().filter(e => !ended(e)), N = todos().find(x => x.d);
  return { total: all().length + logs().length, active: A.length, expect: A.reduce((s, e) => s + calc(e).all.net, 0), yearNet: add([...all().flatMap(ledger), ...logRows(freeLogs())].filter(x => !x.f && x.d.startsWith(y))).net, next: N && { t: N.t, dday: dday(N.d), name: nameOf(N.e), hot: N.d <= today() } };
}
function warns(e) {
  const W = [], td = today(), lv = leaveOf(e), pe = promoEnd(e); if (ended(e)) return W;
  if (!e.start) { W.push('개통한 날을 넣으면 통신비와 해지할 날이 계산돼요.'); return W; }
  if (pe && pe <= td) W.push(`<b>할인이 끝났어요.</b> ${has(e.afterFee) ? `지금은 월 ${won(num(e.afterFee))}이에요. ` : ''}해지했다면 「해지했어요」를 눌러 주세요.`);
  else if (lv && lv < td) W.push('<b>해지하기로 한 날이 지났어요.</b> 해지했다면 「해지했어요」를 눌러 주세요.');
  const miss = parts(e, true).length - parts(e).length; if (miss) W.push(`해지하는 날(${dd(lv)}) 뒤에 받을 혜택 ${miss}번은 빼고 계산했어요. 다 받으려면 「고치기」에서 해지하는 날을 늦춰 주세요.`);
  if (pe && !has(e.afterFee)) W.push('할인이 끝난 뒤의 요금을 넣으면 늦게 해지할 때 손해를 알 수 있어요.');
  if (lv && lv < addDays(e.start, LOCK)) W.push(`개통하고 약 ${LOCK}일(${dd(addDays(e.start, LOCK))}) 전에는 번호이동이 제한돼요.`);
  if (lv && keepOf(e) && lv < mAdd(e.start, keepOf(e))) W.push(`사은품 유지 조건(${keepOf(e)}개월, ${dd(mAdd(e.start, keepOf(e)))})보다 먼저 해지하면 혜택을 못 받을 수 있어요.`);
  return W;
}

/* ---------- 화면 ---------- */
let tab = 'now', yr = 'all'; const open = new Set(); let gotOpen = false;
const pill = (t, c = '') => `<span class="pill ${c}">${t}</span>`;
const ownPill = e => ownOf(e) === 'me' ? '' : `<span class="pill own ${ownOf(e)}">${OWN[ownOf(e)]}</span> `;
const rerender = () => { const s = $('section[data-v=mvno]'); if (s) render(s); };
export function render(el) {
  el.innerHTML = `<div class="chead"><h1>알뜰폰</h1><button class="pri" data-act="mvNew">＋ 회선</button></div>
    <div class="subtabs mvtabs" role="tablist">${[['now', '회선'], ['gift', '혜택'], ['log', '내역'], ['end', '이득']].map(([k, t]) => `<button role="tab" data-mvtab="${k}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>${earlyCard()}<div id="mvBody"></div>`;
  ({ now: rNow, gift: rGift, log: rLog, end: rEnd })[tab]($('#mvBody'));
}
/** 받을 날이 아직 안 됐는데 받은 것으로 체크된 혜택 (정말 미리 받았다고 한 것은 빼요) */
const dueOf = p => p.g.due ? mAdd(p.g.due, p.k) : '', early = e => parts(e).filter(p => p.got && !p.got.early && dueOf(p) > today());
function earlyCard() {
  const P = all().flatMap(early); if (!P.length) return ''; const D = P.map(dueOf).sort();
  return `<div class="card warn mvearly"><b>아직 받을 날이 안 된 혜택 ${P.length}건이 받은 것으로 되어 있어요</b><p class="sm">${dd(D[0])}${D.length > 1 ? `부터 ${dd(D[D.length - 1])}까지` : ''} 받을 ${won(P.reduce((s, p) => s + p.amt, 0))}이에요. 되돌리면 부수입에 함께 적힌 것도 지워요. 이미 지난 날짜의 혜택은 그대로 둬요.</p><div class="row"><button class="pri grow" data-act="mvEarlyUndo">안 받은 것으로 되돌리기</button><button data-act="mvEarlyOk">미리 받은 게 맞아요</button></div></div>`;
}
/** 체크 여러 개를 한 번에 고치기. fn(받은 기록)이 null 이면 안 받은 것으로 */
async function fixEarly(fn, msg) {
  const olds = [], sols = [];
  for (const e of all()) {
    const P = early(e); if (!P.length) continue; olds.push(e);
    const gifts = e.gifts.map(g => { const got = { ...g.got }; for (const p of P.filter(p => p.g.id === g.id)) { const v = fn(p.got); if (v) got[p.k] = v; else delete got[p.k]; } return { ...g, got }; });
    if (!fn({})) for (const p of P) { const x = db.get('solEntries', solId(e, p.key)); if (x) sols.push(x); }
    await db.put('mvno', { ...e, gifts, updatedAt: Date.now() });
  }
  for (const x of sols) await db.del('solEntries', x.id);
  rerender(); toast(msg, async () => { for (const e of olds) await db.put('mvno', e); for (const x of sols) await db.put('solEntries', x); });
}
const row = (t, v, sub = '') => `<tr><td>${t}${sub ? `<br><small class="mut">${sub}</small>` : ''}</td><td class="${v < 0 ? 'neg' : ''}">${v < 0 ? '−' : ''}${won(Math.abs(v))}</td></tr>`;
/** 혜택에서 무엇이 빠지고 얼마가 남는지 */
function breakdown(s, { label = '실질 이득', months = 0, base = 0, giftSub = '' } = {}) {
  return `<table class="tbl brk2"><tbody>${row('혜택', s.gift, giftSub)}${row('낸 통신비', s.fee, months ? `${months}개월` : '')}${s.setup ? row('유심·개통 비용', s.setup) : ''}${s.etc ? row('직접 쓴 비용', s.etc) : ''}${s.base ? row('아낀 원래 통신비', s.base, base && months ? `월 ${won(base)} × ${months}개월` : '원래 요금제를 썼다면 냈을 돈') : ''}</tbody>
    <tfoot><tr><td>${label}</td><td class="${pn(s.net)}">${signedWon(s.net)}</td></tr></tfoot></table>${s.base ? `<p class="mut sm">아낀 통신비를 빼고 혜택에서만 남는 돈은 <b class="${pn(s.hand)}">${signedWon(s.hand)}</b>이에요.</p>` : ''}`;
}
const todoRow = x => `<button class="evstep ${x.d && x.d <= today() ? 'due' : ''}" data-act="${x.p ? 'mvGot' : 'mvMove'}" data-id="${esc(x.e.id)}"${x.p ? ` data-k="${esc(x.p.key)}"` : ''}><i style="--c:${x.p ? 'var(--s6)' : 'var(--s4)'}"></i><span class="grow"><b>${esc(x.t)}</b><small>${ownPill(x.e)}${esc(nameOf(x.e))} · ${x.s}</small></span><span class="when">${dd(x.d)}<small>${dday(x.d)}</small></span></button>`;
const partRow = p => `<button class="evstep ${p.got ? 'did' : p.d && p.d <= today() ? 'due' : ''}" data-act="mvGot" data-id="${esc(p.e.id)}" data-k="${esc(p.key)}"><i style="--c:var(--s6)">${p.got ? '✓' : ''}</i><span class="grow"><b>${esc(p.name)}${p.n > 1 ? ` ${p.k + 1}/${p.n}회` : ''}</b><small>${won(p.amt)}</small></span><span class="when">${dd(p.d)}<small>${p.got ? p.amt ? '받았어요' : '못 받음' : dday(p.d)}</small></span></button>`;
function card(e) {
  const c = calc(e), o = open.has(e.id), fin = ended(e), P = parts(e).sort((a, b) => (a.d || '9').localeCompare(b.d || '9')), got = P.filter(p => p.got), lv = leaveOf(e), W = warns(e), D = logs().filter(x => x.line === e.id).sort(byNew), n = lv && !fin ? diff(today(), lv) : null, s = c.all;
  return `<div class="card ipc"><div class="ihead"><div>${ownPill(e)}<b class="nm">${esc(nameOf(e))}</b><small>${[esc(e.plan || ''), e.net ? NETS.find(x => x[0] === e.net)?.[1] : '', e.use === 'sub' ? '보조 회선' : ''].filter(Boolean).join(' · ')}</small></div>${fin ? pill('해지함') : n == null ? '' : pill(n < 0 ? '해지일 지남' : n === 0 ? '오늘 해지' : `해지 D-${n}`, n <= 14 ? 'red' : 'gold')}</div>
    <div class="mvnet"><span><small>${fin && P.every(p => p.got) ? '최종 실질 이득' : '실질 이득 (예상)'}</small><b class="num ${pn(s.net)}">${signedWon(s.net)}</b></span><span><small>혜택</small><b class="num">${won(s.gift)}</b></span><span><small>통신비·비용</small><b class="num">${won(-(s.fee + s.setup + s.etc))}</b></span></div>
    <p class="mut sm mvline">${e.start ? `${dd(e.start)} 개통${lv ? ` → ${dd(lv)} ${fin ? '해지함' : '해지'}` : ''} · ` : ''}월 ${won(num(e.fee))}${promoOf(e) ? ` (${promoOf(e)}개월${has(e.afterFee) ? `, 그 뒤 ${won(num(e.afterFee))}` : ''})` : ''} · 혜택 ${P.length}번 중 ${got.length}번 받음</p>
    ${(e.gifts || []).filter(g => isMonthly(g) && g.due).map(g => `<p class="mvper"><b>${esc(g.name || '혜택')}</b> 매달 ${won(num(g.amt))} · <span>${dd(g.due)} 시작</span> ~ <span>${dd(giftEnd(g))} 종료</span></p>`).join('')}
    ${W.map(w => `<p class="note evw">${w}</p>`).join('')}
    ${o ? `${P.length || D.length ? `<div class="evsteps">${P.map(partRow).join('')}${D.map(x => logRow(x, true)).join('')}</div>` : ''}${breakdown(s, { months: c.months, base: num(e.base), giftSub: got.length < P.length ? `받은 것 ${won(c.now.gift)} + 받을 것 ${won(s.gift - c.now.gift)}` : '' })}${c.now.net !== s.net ? `<p class="mut sm">지금까지만 따지면 <b class="${pn(c.now.net)}">${signedWon(c.now.net)}</b>이에요.</p>` : ''}${!fin && freeDay(e) ? `<p class="mut sm">${dd(freeDay(e))}부터는 번호이동 제한${keepOf(e) ? '과 사은품 유지 조건' : ''}에 걸리지 않아요.</p>` : ''}${e.memo ? `<p class="mut sm">${esc(e.memo)}</p>` : ''}${/^https:\/\//.test(e.link || '') ? `<p class="sm"><a href="${esc(e.link)}" target="_blank" rel="noopener">이벤트 페이지 열기 ›</a></p>` : ''}` : ''}
    <div class="ibtn"><button class="grow" data-act="mvOpen" data-id="${esc(e.id)}" aria-expanded="${o}">${o ? '접기' : '혜택과 계산 보기'}</button>${e.end ? '' : `<button data-act="mvMove" data-id="${esc(e.id)}">해지했어요</button>`}<button data-act="mvEdit" data-id="${esc(e.id)}">고치기</button></div></div>`;
}
const empty = () => `<div class="card empty"><h3>쓰고 있는 알뜰폰을 넣어 보세요</h3><p class="mut">받기로 한 혜택과 내는 요금을 넣으면<br>실제로 얼마가 남는지 계산하고,<br>매달 받을 혜택과 해지할 날을 챙겨 드려요.</p><div class="row center"><button class="pri" data-act="mvNew">＋ 첫 회선 넣기</button><button data-act="mvLog">직접 쓰기</button></div></div>`;
const byNew = (a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0);
const logRow = (x, inCard) => { const e = lineOf(x), out = x.dir === 'out'; return `<button class="evstep mvlog" data-act="mvLog" data-id="${esc(x.id)}"><i style="--c:${out ? 'var(--s4)' : 'var(--s6)'}">${out ? '−' : '＋'}</i><span class="grow"><b>${esc(x.name)}</b><small>${[dd(x.date), inCard ? '직접 씀' : e ? `${ownPill(e)}${esc(nameOf(e))}` : '', esc(x.memo || '')].filter(Boolean).join(' · ')}</small></span><span class="when ${out ? 'neg' : 'pos'}">${out ? '−' : '+'}${won(num(x.amt))}</span></button>`; };
let logAll = false;
/** 직접 쓴 내역만 모아 보기. 길어지면 최근 것만 펼쳐 둬요 */
function rLog(el) {
  const L = logs().sort(byNew), s = add(logRows(L)), N = 10;
  el.innerHTML = `<div class="card"><div class="chead"><h2>직접 쓰기</h2><button class="pri" data-act="mvLog">＋ 내역 쓰기</button></div><p class="mut sm" style="margin-bottom:0">회선에 넣기 애매한 혜택이나 비용을 이름, 금액, 날짜로 자유롭게 적어요. 쓴 금액은 실질 이득에 더하거나 빼요.</p></div>
    ${L.length ? `<div class="kpis mvk">${kpi('직접 쓴 들어온 돈', won(s.gift))}${kpi('직접 쓴 나간 돈', won(-s.etc))}</div><div class="card"><div class="chead"><h2>쓴 내역</h2><span class="mut sm">${L.length}건</span></div>${L.slice(0, logAll ? L.length : N).map(x => logRow(x)).join('')}${L.length > N ? `<button class="wide" data-act="mvLogAll" style="margin-top:12px">${logAll ? '최근 것만 보기' : `나머지 ${L.length - N}건 더 보기`}</button>` : ''}</div>` : '<div class="none">아직 직접 쓴 내역이 없어요.</div>'}`;
}
function rNow(el) {
  const A = all().filter(e => !ended(e)).sort((a, b) => (leaveOf(a) || '9').localeCompare(leaveOf(b) || '9')); if (!all().length) { el.innerHTML = empty(); return; }
  const s = add(A.flatMap(ledger)), month = A.reduce((t, e) => t + (e.start ? feeAt(e, Math.max(0, monthsTo(e.start, addDays(today(), 1)) - 1)) : num(e.fee)), 0), T = todos().filter(x => x.d && x.d <= addDays(today(), 31));
  el.innerHTML = `${A.length ? `<div class="card hero sm"><span class="lab">지금 쓰는 ${A.length}개 회선의 실질 이득</span><div class="fig num">${signedWon(s.net)}</div><div class="delta">혜택 ${won(s.gift)} · 이번 달 통신비 ${won(month)}</div></div>` : ''}
    ${T.length ? `<div class="card"><div class="chead"><h2>곧 챙길 일</h2><span class="mut sm">한 달 안</span></div>${T.slice(0, 6).map(todoRow).join('')}</div>` : ''}
    ${A.length ? `<h3 class="isec">쓰는 회선 <span>${A.length}</span></h3>${A.map(card).join('')}` : '<div class="none">지금 쓰는 회선이 없어요. 해지한 회선은 「이득」에 있어요.</div>'}`;
}
function rGift(el) {
  if (!all().length && !logs().length) { el.innerHTML = empty(); return; }
  const H = logs().filter(x => x.dir !== 'out').sort(byNew), hs = H.reduce((s, x) => s + num(x.amt), 0), P = all().flatMap(parts), W = P.filter(p => !p.got).sort((a, b) => (a.d || '9').localeCompare(b.d || '9')), G = P.filter(p => p.got).sort((a, b) => b.d.localeCompare(a.d)), sum = L => L.reduce((s, p) => s + p.amt, 0), td = today();
  const late = W.filter(p => p.d && p.d < td), list = (t, L) => L.length ? `<div class="card"><div class="chead"><h2>${t}</h2><span class="mut sm">${won(sum(L))}</span></div>${L.map(p => partRow({ ...p, name: `${nameOf(p.e)} · ${p.name}` })).join('')}</div>` : '';
  el.innerHTML = `<div class="kpis mvk">${kpi('받은 혜택', won(sum(G) + hs), `${G.filter(p => p.amt).length + H.length}번${H.length ? ` · 직접 쓴 것 ${H.length}번` : ''}`)}${kpi('받을 혜택', won(sum(W)), `${W.length}번`, 'gold')}</div>
    ${list('받을 날이 지났어요', late)}${list('받을 혜택', W.filter(p => !late.includes(p)))}${W.length ? '' : '<div class="none">기다리는 혜택이 없어요.</div>'}
    ${G.length + H.length ? `<div class="card"><details class="mvgot"${gotOpen ? ' open' : ''}><summary><b>받은 혜택 ${G.length + H.length}번</b> <span class="mut sm">${won(sum(G) + hs)}</span></summary>${G.map(p => partRow({ ...p, name: `${nameOf(p.e)} · ${p.name}` })).join('')}${H.map(x => logRow(x)).join('')}</details></div>` : ''}`;
  const d = el.querySelector('.mvgot'); if (d) d.ontoggle = () => { gotOpen = d.open; };
}
function rEnd(el) {
  if (!all().length && !logs().length) { el.innerHTML = empty(); return; }
  const X = [...all().flatMap(e => ledger(e).filter(x => !x.f).map(x => ({ ...x, n: nameOf(e) }))), ...logRows(freeLogs()).map(x => ({ ...x, n: '회선 없이 쓴 것' }))], ys = [...new Set([today().slice(0, 4), ...X.map(x => x.d.slice(0, 4))])].sort().reverse(); if (yr !== 'all' && !ys.includes(yr)) yr = ys[0];
  const Y = X.filter(x => yr === 'all' || x.d.startsWith(yr)), s = add(Y), m = new Map(); for (const x of Y) m.set(x.n, [...(m.get(x.n) || []), x]);
  const B = [...m].map(([k, L]) => [k, add(L).net]).sort((a, b) => b[1] - a[1]), mx = Math.max(1, ...B.map(b => Math.abs(b[1]))), E = all().filter(ended).sort((a, b) => b.end.localeCompare(a.end)), t = yr === 'all' ? '지금까지' : yr + '년';
  el.innerHTML = `<div class="chips">${[['all', '전체'], ...ys.map(y => [y, y + '년'])].map(([k, n]) => `<button data-mvyr="${k}" aria-pressed="${k === yr}">${n}</button>`).join('')}</div>
    <div class="card hero sm"><span class="lab">${t} 알뜰폰으로 남은 실질 이득</span><div class="fig num">${signedWon(s.net)}</div><div class="delta">실제로 받은 혜택, 오늘까지 낸 통신비, 직접 쓴 내역으로 계산했어요.</div></div>
    <div class="card"><h2>어떻게 나온 금액인가요</h2>${breakdown(s)}</div>
    ${B.length ? `<div class="card"><h2>통신사별 실질 이득</h2>${B.map(([b, v]) => `<div class="catbar"><span>${esc(b)}</span><i><em style="width:${Math.max(3, Math.abs(v) / mx * 100)}%;background:${v < 0 ? 'var(--neg)' : 'var(--gold)'}"></em></i><b class="num ${pn(v)}">${signedWon(v)}</b></div>`).join('')}</div>` : ''}
    ${E.length ? `<h3 class="isec">해지한 회선 <span>${E.length}</span></h3>${E.map(card).join('')}` : ''}`;
}

/* ---------- 저장: 부수입에 함께 적은 혜택은 지워지면 같이 지워요 ---------- */
const solId = (e, key) => `mvno-${e.id}-${key.replace(':', '-')}`;
const solOf = e => db.all('solEntries').filter(s => s.id.startsWith(`mvno-${e.id}-`));
async function save(o, msg) {
  const old = db.get('mvno', o.id), keep = new Set(parts(o).filter(p => p.got?.amt).map(p => solId(o, p.key))), gone = solOf(o).filter(s => !keep.has(s.id));
  await db.put('mvno', { ...o, updatedAt: Date.now() }); for (const s of gone) await db.del('solEntries', s.id);
  if (msg) toast(msg, async () => { old ? await db.put('mvno', old) : await db.del('mvno', o.id); for (const s of gone) await db.put('solEntries', s); });
}

/* ---------- 부수입과 겹치는지: 손으로 적어 둔 비슷한 사은품 찾기 ---------- */
const dupOf = (d, a, name) => a && d ? db.all('solEntries').find(s => !s.id.startsWith('mvno-') && s.kind !== 'out' && s.date && Math.abs(diff(s.date, d)) <= 14 && Math.abs(num(s.amount) - a) <= 1000 && (s.cat === GCAT || (name && `${s.source || ''} ${s.memo || ''}`.includes(name)))) : null;
const dupTxt = x => `부수입에 비슷한 기록이 이미 있어요: ${dd(x.date)} ${esc(x.source || x.cat)} ${won(num(x.amount))}. 같은 것이면 「부수입에도 적기」를 꺼 주세요.`;
/* ---------- 내역 직접 쓰기 ---------- */
function logSheet(id) {
  const o = id && db.get('mvnoLog', id), x = o || { id: uid(), dir: 'in', date: today(), createdAt: Date.now() }, td = today(), sid = 'mvno-log-' + x.id, mine = db.get('solEntries', sid), M = sol.members();
  openSheet(`<h2>${o ? '내역 고치기' : '내역 직접 쓰기'}</h2><div class="seg mvdir" role="group" aria-label="들어온 돈인지 나간 돈인지">${[['in', '들어온 돈 (혜택)'], ['out', '나간 돈 (비용)']].map(([k, t]) => `<button type="button" data-mvdir="${k}" aria-pressed="${x.dir === k}">${t}</button>`).join('')}</div><input type="hidden" name="dir" value="${x.dir}">
    <div class="form">${field('name', '내용', x.name, 'text', 'maxlength="40" placeholder="예: 친구 추천 포인트, 해지 위약금"')}${moneyIn('amt', '금액(원)', num(x.amt), '예: 10,000')}${field('date', '날짜', x.date, 'date', `max="${td}"`)}${select('line', '어느 회선(없어도 돼요)', lineOf(x) ? x.line : '', [['', '회선 없이 적기'], ...all().map(e => [e.id, `${nameOf(e)}${ownOf(e) === 'me' ? '' : ` (${OWN[ownOf(e)]})`}${ended(e) ? ' · 해지함' : ''}`])])}${field('memo', '메모(비워도 돼요)', x.memo, 'text', 'maxlength="200"')}</div>
    <div id="mvLogSol"><label class="mvchk"><input type="checkbox" name="sol"${mine || !o ? ' checked' : ''}><span>부수입에도 적기 <small class="mut">(${GCAT})</small></span></label>${M.length > 1 ? `<div class="form">${select('who', '누구 부수입', mine?.who || M[0].id, M.map(m => [m.id, m.label || '가족']))}</div>` : ''}<p class="note evw" id="mvDup" hidden></p></div>${sheetActions(!!o, 'mvLogDel', x.id)}`, async fd => {
    const g = k => String(fd.get(k) || '').trim(), n = { ...x, dir: g('dir'), name: g('name'), amt: Math.abs(num(g('amt'))), date: g('date'), line: g('line'), memo: g('memo'), updatedAt: Date.now() };
    if (!n.name) return toast('내용을 써 주세요'); if (!n.amt) return toast('금액을 넣어 주세요'); if (!n.date || n.date > td) return toast('오늘까지의 날짜를 넣어 주세요');
    const on = n.dir === 'in' && !!fd.get('sol'), e = lineOf(n); closeSheet(); await db.put('mvnoLog', n);
    if (on) await db.put('solEntries', { ...(mine || { id: sid, kind: 'in', cat: GCAT, memo: '알뜰폰 탭에서 적음', created: Date.now() }), who: fd.get('who') || mine?.who || M[0].id, date: n.date, amount: n.amt, source: [e && nameOf(e), n.name].filter(Boolean).join(' ') });
    else if (mine) await db.del('solEntries', sid);
    toast(on ? '적었어요. 부수입에도 들어갔어요' : '적었어요'); rerender();
  });
  const f = $('#sForm'), el = f.elements, draw = () => { $('#mvLogSol').hidden = el.dir.value === 'out'; const e = lineOf({ line: el.line.value }), h = mine ? null : dupOf(el.date.value, num(el.amt.value), e ? nameOf(e) : el.name.value.trim()), n = $('#mvDup'); n.hidden = !h; if (h) n.innerHTML = dupTxt(h); };
  f.oninput = f.onchange = () => setTimeout(() => { if (el.dir) draw(); }); draw();
  f.onclick = ev => { const b = ev.target.closest('[data-mvdir]'); if (!b) return; el.dir.value = b.dataset.mvdir; f.querySelectorAll('[data-mvdir]').forEach(y => y.setAttribute('aria-pressed', y === b)); draw(); };
}

/* ---------- 혜택 받았어요 ---------- */
const KIN = { spouse: /배우자|아내|남편|와이프|신랑|신부/, mom: /엄마|어머니|모친/, dad: /아빠|아버지|부친/ };
function gotSheet(id, key) {
  const e = db.get('mvno', id), p = e && parts(e).find(p => p.key === key); if (!p) return;
  const td = today(), M = sol.members(), mine = db.get('solEntries', solId(e, key)), who = mine?.who || (ownOf(e) !== 'me' && M.find(m => KIN[ownOf(e)].test(m.label || ''))?.id) || M[0].id;
  // 부수입에 이미 손으로 적어 둔 사은품이면 두 번 더해지지 않게 알려 줘요
  const dup = (d, a) => mine ? null : dupOf(d, a, nameOf(e));
  const due = dueOf(p), soon = !p.got && due > td; // 받을 날이 안 된 혜택을 실수로 체크하지 않게 한 번 더 알려 줘요
  const d0 = p.got?.d || (p.d && p.d <= td ? p.d : td);
  openSheet(`<h2>${esc(p.name)} 받았어요</h2><p class="mut sm">${esc(nameOf(e))}${p.n > 1 ? ` · ${p.k + 1}/${p.n}회` : ''} · 예정 ${won(num(p.g.amt))}</p>${soon ? `<p class="note evw"><b>아직 받을 날(${dd(due)})이 안 됐어요.</b> 받기 전이면 취소를 눌러 주세요.</p>` : ''}<div class="form">${field('d', '받은 날', d0, 'date', `max="${td}"`)}<label>실제 가치(원)<input name="amt" data-money inputmode="numeric" value="${p.amt.toLocaleString('ko-KR')}"></label></div>
    <p class="mut sm">상품권을 팔아서 현금으로 바꿨다면 실제로 손에 들어온 금액을 적어 주세요. 못 받았으면 0을 적으면 돼요.</p>
    <label class="mvchk"><input type="checkbox" name="sol"${mine || (!p.got && !dup(d0, p.amt)) ? ' checked' : ''}><span>부수입에도 적기 <small class="mut">(${GCAT})</small></span></label>${M.length > 1 ? `<div class="form">${select('who', '누구 부수입', who, M.map(m => [m.id, m.label || '가족']))}</div>` : ''}<p class="note evw" id="mvDup" hidden></p>
    <div class="sact">${p.got ? `<button type="button" class="dan" data-act="mvUngot" data-id="${esc(id)}" data-k="${esc(key)}">안 받은 것으로</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">${soon ? '미리 받았어요' : '저장'}</button></div>`, async fd => {
    const d = fd.get('d'), amt = num(fd.get('amt')); if (!d || d > td) return toast('오늘까지의 날짜를 넣어 주세요'); if (!String(fd.get('amt')).trim() || amt < 0) return toast('받은 금액을 넣어 주세요. 못 받았으면 0이에요');
    const on = !!fd.get('sol') && amt > 0, w = fd.get('who') || who, o = { ...e, gifts: e.gifts.map(g => g.id === p.g.id ? { ...g, got: { ...g.got, [p.k]: { d, amt, ...((soon || p.got?.early) && { early: true }) } } } : g) };
    closeSheet(); await save(o);
    if (on) await db.put('solEntries', { ...(mine || { id: solId(e, key), kind: 'in', cat: GCAT, memo: '알뜰폰 탭에서 적음', created: Date.now() }), who: w, date: d, amount: amt, source: `${nameOf(e)} ${p.name}${p.n > 1 ? ` ${p.k + 1}/${p.n}회` : ''}` });
    else if (mine) await db.del('solEntries', mine.id);
    toast(!amt ? '못 받은 것으로 적었어요' : on ? '적었어요. 부수입에도 들어갔어요' : '적었어요');
  });
  const f = $('#sForm'), chk = () => { const x = dup(f.elements.d.value || d0, num(f.elements.amt.value)), n = $('#mvDup'); n.hidden = !x; if (x) n.innerHTML = dupTxt(x); };
  f.oninput = chk; chk();
}
/** 옮겼어요: 실제로 옮긴(해지한) 날과 그동안 낸 요금 */
function moveSheet(id) {
  const e = db.get('mvno', id); if (!e) return; const td = today();
  openSheet(`<h2>알뜰폰을 해지했어요</h2><p class="mut sm">${esc(nameOf(e))}${freeDay(e) > td ? ` · ${dd(freeDay(e))} 전이라 번호이동 제한이나 사은품 조건을 확인해 주세요` : ''}</p><div class="form">${field('end', '해지한 날(옮긴 날)', td, 'date', `max="${td}"${e.start ? ` min="${e.start}"` : ''}`)}${moneyIn('paid', '실제로 낸 통신비 합계(원)', 0, '비우면 자동 계산')}</div><p class="mut sm">아직 못 받은 혜택은 「혜택」 탭에 계속 남아 있어요.</p><div class="sact"><button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`, async fd => {
    const d = fd.get('end'); if (!d || d > td || (e.start && d < e.start)) return toast('해지한 날을 확인해 주세요'); const p = String(fd.get('paid')).trim();
    closeSheet(); tab = 'end'; await save({ ...e, end: d, paid: p ? num(p) : '' }, '해지한 회선으로 정리했어요'); rerender();
  });
}

/* ---------- 넣기·고치기 ---------- */
/** 새로 넣는 혜택은 매달 받는 것으로 시작해요 */
const gRow = g => { const mo = g.name == null || isMonthly(g); return `<div class="mvg" data-g="${esc(g.id)}"><div class="form"><label>혜택 이름<input data-f="name" maxlength="30" value="${esc(g.name || '')}" placeholder="예: 네이버페이"></label><label>금액(원)<input data-f="amt" data-money inputmode="numeric" value="${num(g.amt) ? num(g.amt).toLocaleString('ko-KR') : ''}" placeholder="한 번에 받는 금액"></label><label>어떻게 받나요<select data-f="rep"><option value="once">한 번만 받아요</option><option value="month"${mo ? ' selected' : ''}>매달 한 번씩 받아요</option></select></label><label><span data-l>${mo ? '혜택 시작일(첫 번째 받는 날)' : '받는 날(예정)'}</span><input data-f="due" type="date" value="${esc(g.due || '')}"></label><label data-to${mo ? '' : ' hidden'}>혜택 종료일(마지막 받는 날)<input data-f="to" type="date" value="${esc(mo ? giftEnd(g) : '')}"></label></div><p class="mut sm" data-cnt></p><button type="button" class="txt" data-mvgdel>이 혜택 빼기</button></div>`; };
function editSheet(id) {
  const o = id && db.get('mvno', id), last = all().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))[0];
  const e = o ? JSON.parse(JSON.stringify(o)) : { id: uid(), owner: 'me', use: 'main', start: today(), base: last?.use !== 'sub' ? last?.base : '', gifts: [], createdAt: Date.now() }; if (!e.gifts?.length) e.gifts = [{ id: uid() }];
  const mz = (n, l, ph = '') => `<label>${l}<input name="${n}" data-money inputmode="numeric" value="${has(e[n]) ? num(e[n]).toLocaleString('ko-KR') : ''}" placeholder="${ph}"></label>`, mon = (n, l, ph) => field(n, l, e[n] || '', 'text', `inputmode="numeric" maxlength="2" placeholder="${ph}"`);
  openSheet(`<h2>${o ? '회선 고치기' : '알뜰폰 회선 넣기'}</h2>
    <h3 class="isec">회선</h3><div class="form"><label>통신사<input name="carrier" list="mvCar" maxlength="20" value="${esc(e.carrier || '')}" placeholder="예: 토스모바일"></label><datalist id="mvCar">${[...new Set([...all().map(x => x.carrier), ...CARRIERS].filter(Boolean))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      ${field('plan', '요금제(비워도 돼요)', e.plan, 'text', 'maxlength="40" placeholder="예: 7GB+ 무제한"')}${select('owner', '누구 명의', ownOf(e), OWNERS)}${select('use', '어떻게 써요', e.use || 'main', [['main', '원래 쓰던 번호 (주 회선)'], ['sub', '혜택 받으려고 만든 보조 회선']])}${field('start', '개통한 날', e.start, 'date')}${field('leave', '해지하는 날(예정)', e.leave, 'date')}</div><p class="mut sm" id="mvAuto"></p>
    <h3 class="isec">요금</h3><div class="form">${mz('fee', '월 요금(원)', '0원 요금제면 0')}${mon('promoMonths', '할인 몇 개월', '할인이 없으면 비우기')}${mz('afterFee', '할인 끝난 뒤 월 요금(원)', '예: 33,000')}${mz('setup', '유심·개통 비용(원)', '0')}<div data-base>${mz('base', '원래 내던 월 통신비(원)', '예: 69,000')}</div></div><p class="mut sm" data-base>원래 통신비를 넣으면 아낀 돈까지 더해서 실질 이득을 계산해요.</p>
    <h3 class="isec">혜택</h3><div id="mvGs">${e.gifts.map(gRow).join('')}</div><button type="button" class="wide" data-mvgadd>＋ 혜택 더 넣기</button>
    <div class="form" style="margin-top:14px">${mon('keep', '사은품 받으려면 몇 개월 유지', '모르면 비우기')}</div>
    <div class="prev" id="mvPrev"></div>
    <details class="rno"${o && (o.end || o.promoEnd) ? ' open' : ''}><summary>더 자세히</summary><div class="form">${select('net', '통신망', e.net || '', NETS)}${field('promoEnd', '할인 끝나는 날(비우면 자동)', e.promoEnd, 'date')}${o?.end ? field('end', '실제로 해지한 날', e.end, 'date', `max="${today()}"`) + mz('paid', '실제로 낸 통신비 합계(원)', '비우면 자동 계산') : ''}${field('link', '이벤트 주소', e.link, 'url', 'placeholder="https://"')}${field('memo', '메모·조건', e.memo, 'text', 'maxlength="200"')}</div><p class="mut sm">개통한 달을 한 달로 세는 통신사도 있어요. 할인 끝나는 날이 다르면 직접 넣어 주세요.</p></details>
    ${sheetActions(!!o, 'mvDel', e.id)}`, async () => {
    const n = read(); if (!n.carrier) return toast('통신사를 넣어 주세요'); if (!n.start) return toast('개통한 날을 넣어 주세요');
    if (!has(n.fee)) return toast('월 요금을 넣어 주세요. 0원 요금제면 0이에요');
    if (n.gifts.some(g => g.name && !num(g.amt) && !g.got)) return toast('혜택 금액을 넣어 주세요');
    for (const g of n.gifts) { if (g.rep === 'month') { if (!g.due || !g.to) return toast(`「${g.name || '혜택'}」 시작일과 종료일을 넣어 주세요`); if (g.to < g.due) return toast('혜택 종료일이 시작일보다 빨라요'); } delete g.rep; }
    if ([n.end, n.leave, n.promoEnd].some(d => d && d < n.start)) return toast('개통한 날보다 빠른 날짜가 있어요');
    closeSheet(); if (!ended(n)) tab = 'now'; await save(n, '저장했어요'); rerender();
  });
  const f = $('#sForm'), v = k => String(f.elements[k]?.value ?? '').trim();
  function read() {
    const n = { ...e }; for (const k of ['carrier', 'plan', 'owner', 'use', 'start', 'net', 'promoEnd', 'leave', 'link', 'memo']) n[k] = v(k);
    for (const k of ['fee', 'afterFee', 'setup', 'base']) n[k] = v(k) === '' ? '' : num(v(k)); for (const k of ['promoMonths', 'keep']) n[k] = Math.max(0, Math.min(99, Math.round(num(v(k)))));
    if (f.elements.end) { n.end = v('end'); n.paid = v('paid') === '' ? '' : num(v('paid')); } if (n.use === 'sub') n.base = '';
    n.gifts = [...f.querySelectorAll('.mvg')].map(el => { const q = k => el.querySelector(`[data-f=${k}]`).value.trim(); return { ...(e.gifts.find(g => g.id === el.dataset.g) || { id: el.dataset.g }), name: q('name'), amt: num(q('amt')), due: q('due'), to: q('rep') === 'month' ? q('to') : '', n: 1, rep: q('rep') }; }).filter(g => g.name || g.amt || g.got);
    return n;
  }
  const draw = () => {
    f.querySelectorAll('[data-base]').forEach(x => { x.hidden = v('use') === 'sub'; }); const n = read(), box = $('#mvPrev');
    f.querySelectorAll('.mvg').forEach(x => { const m = x.querySelector('[data-f=rep]').value === 'month', g = { due: x.querySelector('[data-f=due]').value, to: x.querySelector('[data-f=to]').value }; x.querySelector('[data-to]').hidden = !m; x.querySelector('[data-l]').textContent = m ? '혜택 시작일(첫 번째 받는 날)' : '받는 날(예정)'; x.querySelector('[data-cnt]').textContent = m && g.due && g.to >= g.due ? `매달 ${+g.due.slice(8)}일에 모두 ${timesOf(g)}번 받아요.` : ''; });
    $('#mvAuto').textContent = n.leave ? '' : leaveOf(n) && !n.end ? `해지하는 날을 비워 두면 ${dd(leaveOf(n))}로 잡아요.` : '해지하는 날을 비워 두면 할인이나 혜택이 끝나는 날에 맞춰요.'; if (!n.start || (n.fee === '' && !n.gifts.length)) { box.innerHTML = '<span class="mut sm">요금과 혜택을 넣으면 얼마가 남는지 바로 보여 드려요.</span>'; return; }
    const c = calc(n), lv = leaveOf(n); box.innerHTML = `<small class="mut">${n.end ? '해지할 때까지' : lv ? `${dd(lv)}에 해지하면` : `${c.months}개월 동안`} 남는 실질 이득</small><div class="mvprev num ${pn(c.all.net)}">${signedWon(c.all.net)}</div><small class="mut">혜택 ${won(c.all.gift)} − 통신비 ${won(-c.all.fee)}${c.all.setup ? ` − 유심·개통 ${won(-c.all.setup)}` : ''}${c.all.etc ? ` − 직접 쓴 비용 ${won(-c.all.etc)}` : ''}${c.all.base ? ` + 아낀 통신비 ${won(c.all.base)}` : ''}</small>`;
  };
  f.oninput = f.onchange = () => setTimeout(draw); // 금액 칸의 콤마가 붙은 뒤에 읽어요
  f.onclick = ev => { if (ev.target.closest('[data-mvgadd]')) { $('#mvGs').insertAdjacentHTML('beforeend', gRow({ id: uid() })); $('#mvGs').lastElementChild.querySelector('input').focus(); } const x = ev.target.closest('[data-mvgdel]'); if (x) { x.closest('.mvg').remove(); draw(); } };
  draw();
}

document.addEventListener('click', ev => {
  const q = s => ev.target.closest(s), t = q('[data-mvtab]'), y = q('[data-mvyr]');
  if (t) { tab = t.dataset.mvtab; return rerender(); } if (y) { yr = y.dataset.mvyr; return rerender(); }
  const b = q('[data-act]'); if (!b) return; const { act: a, id, k } = b.dataset;
  if (a === 'mvNew') editSheet();
  else if (a === 'mvLog') logSheet(id);
  else if (a === 'mvLogAll') { logAll = !logAll; rerender(); }
  else if (a === 'mvLogDel') confirmTwice(b, async () => { closeSheet(); const sid = 'mvno-log-' + id, S = db.get('solEntries', sid), old = await db.del('mvnoLog', id); if (S) await db.del('solEntries', sid); toast('삭제했어요', async () => { await db.put('mvnoLog', old); if (S) await db.put('solEntries', S); }); });
  else if (a === 'mvEdit') editSheet(id);
  else if (a === 'mvOpen') { open.has(id) ? open.delete(id) : open.add(id); rerender(); }
  else if (a === 'mvGot') gotSheet(id, k);
  else if (a === 'mvEarlyUndo') fixEarly(() => null, '안 받은 것으로 되돌렸어요');
  else if (a === 'mvEarlyOk') fixEarly(g => ({ ...g, early: true }), '그대로 둘게요');
  else if (a === 'mvMove') moveSheet(id);
  else if (a === 'mvUngot') { const e = db.get('mvno', id), [g, n] = k.split(':'); closeSheet(); save({ ...e, gifts: e.gifts.map(x => { if (x.id !== g) return x; const got = { ...x.got }; delete got[n]; return { ...x, got }; }) }, '안 받은 것으로 바꿨어요'); }
  else if (a === 'mvDel') confirmTwice(b, async () => { closeSheet(); const S = solOf({ id }), old = await db.del('mvno', id); for (const s of S) await db.del('solEntries', s.id); toast('삭제했어요', async () => { await db.put('mvno', old); for (const s of S) await db.put('solEntries', s); }); });
});
