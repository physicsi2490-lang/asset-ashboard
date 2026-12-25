// 공모주: 일정(청약·환불·상장), 주관사별 청약, 대출 조달과 이자, 손익분기, 수익
import * as db from './db.js?v=202612251100';
import { esc, num, uid, today, addDays } from './util.js?v=202612251100';
import { $, $$, kpi, pn, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202612251100';
import { bars } from './charts.js?v=202612251100';
import { readTexts } from './quick.js?v=202612251100';
import { parseIpo, stockOf } from './ipoocr.js?v=202612251100';
import * as cc from './claudecap.js?v=202612251100';
import { cropImages } from './cropper.js?v=202612251100';

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const man = n => { n = Math.round(n || 0); const a = Math.abs(n); if (a >= 1e8) { const e = n / 1e8; return (Math.abs(e) >= 10 ? e.toFixed(1) : e.toFixed(2)).replace(/\.?0+$/, '') + '억'; } if (a >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만'; return n.toLocaleString('ko-KR'); };
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const diff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const WD = '일월화수목금토';
const dd = s => { const d = pd(s); return d ? (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')' : '—'; };
const subRange = i => { const a = pd(i.subStart), b = pd(i.subEnd); if (!a) return '—'; let t = (a.getMonth() + 1) + '/' + a.getDate(); if (b && i.subEnd !== i.subStart) t += '~' + (b.getMonth() === a.getMonth() ? '' : (b.getMonth() + 1) + '/') + b.getDate(); return t; };

export const STAT = { '관심': '#8d96a5', '청약예정': '#338ced', '청약완료': '#d28e05', '매도완료': '#00a888', '미배정': '#6b7484', '포기': '#4a515b', '철회': '#eb6263' };
const ACTIVE = ['청약예정', '청약완료'];
const KINDS = ['마이너스', '담보', '공제회', '증권담보', '현금', '기타'];
const PUB = ['name', 'market', 'bandLo', 'bandHi', 'price', 'subStart', 'subEnd', 'refund', 'listing', 'instComp', 'lockup', 'float', 'mcap'];
const DEF_BROKERS = ['KB증권', '한국투자증권', 'NH투자증권', '미래에셋증권', '삼성증권', '신한투자증권', '대신증권', '키움증권', '하나증권', '유안타증권', 'DB증권', '신영증권', 'IBK투자증권', '교보증권', 'iM증권', 'SK증권', '유진투자증권', '한화투자증권', '현대차증권', 'LS증권', '상상인증권', 'BNK투자증권', '다올투자증권', '케이프투자증권', '토스증권'];
const HOL_DEF = '2026-01-01 2026-02-16 2026-02-17 2026-02-18 2026-03-02 2026-05-01 2026-05-05 2026-05-25 2026-06-03 2026-07-17 2026-08-17 2026-09-24 2026-09-25 2026-10-05 2026-10-09 2026-12-25 2026-12-31 2027-01-01 2027-02-05 2027-02-08 2027-03-01 2027-05-05 2027-05-13 2027-07-19 2027-08-16 2027-09-14 2027-09-15 2027-09-16 2027-10-04 2027-10-11 2027-12-27 2027-12-31';
const SET = () => ({ margin: 50, tax: 0.2, sellFee: 0.015, refundDays: 2, hol: HOL_DEF, ...(db.get('settings', 'ipo') || {}) });

/* ---------- 누구 계좌인지: 나 / 엄마 / 아빠 (owner 가 없는 예전 기록은 '나' 것) ----------
   같은 종목도 사람마다 따로 한 건씩 기록해요. 자금원(loans)과 증권사 등급(brokers)도 사람마다 따로예요. */
export const OWNERS = [['me', '나'], ['mom', '엄마'], ['dad', '아빠']];
const OWN = Object.fromEntries(OWNERS), OIDS = OWNERS.map(o => o[0]);
const ownOf = x => OWN[x?.owner] ? x.owner : 'me';
const ownTag = o => o === 'me' ? {} : { owner: o };
/** '내 청약' / '엄마 청약' 처럼 붙일 말 */
const my = o => o === 'me' ? '내' : OWN[o];
let W = localStorage.getItem('ipoWho'); if (!OWN[W] && W !== 'all') W = 'me';
/** 새로 넣을 때의 주인: 전체 보기에서는 '나' */
const curOwn = () => W === 'all' ? 'me' : W;
const setWho = w => { W = w; showN = 0; try { localStorage.setItem('ipoWho', w); } catch { } };
/** 청약 돈이 나오는 곳: 부모님은 따로(기본)이거나 내 자금 */
const poolOf = o => o !== 'me' && SET().pool?.[o] === 'me' ? 'me' : o;

let tab = 'now', calM = null;

/* ---------- 계산 (공모주 원큐와 같은 규칙) ---------- */
const limOf = l => { if (l.kind === '증권담보' && l.val && l.ltv) { const x = l.val * l.ltv / 100; return l.cap ? Math.min(x, l.cap) : x; } return l.limit || 0; };
const availOf = l => Math.max(0, limOf(l) - (l.used || 0));
const mrate = l => (l.mode === 'fixed' || l.kind === '현금') ? 0 : (l.rate || 0);
const loans = (o = 'me') => db.all('loans').filter(l => ownOf(l) === o).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const bk = (name, o = 'me') => db.all('brokers').find(b => b.name === name && ownOf(b) === o);
const priceOf = i => i.price || i.bandHi || 0;
export const myMax = (s, o = 'me') => { if (num(s.my)) return num(s.my); const b = bk(s.broker, o); if (s.limits?.length) { const m = b?.mult || 100, one = s.limits.find(l => m === 100 ? /일반/.test(l.grade) : String(l.grade).includes(m + '%')); if (one) return num(one.max); } return Math.floor((s.base || 0) * ((b?.mult) || 100) / 100); };
const normB = n => { n = String(n || '').trim(); if (!n) return n; const k = n.replace(/증권|투자|금융/g, ''); const all = [...db.all('brokers').map(b => b.name), ...DEF_BROKERS]; return all.find(b => b === n) || all.find(b => k.length > 1 && b.replace(/증권|투자|금융/g, '') === k) || n; };
const nmK = s => String(s || '').replace(/\(주\)|㈜|주식회사|\(.*?\)|[\s·.,\-_]/g, '').toLowerCase();
let HS = null, HSk = null;
const holSet = () => { const k = SET().hol; if (k !== HSk) { HSk = k; HS = new Set(k.split(/[\s,]+/).filter(Boolean)); } return HS; };
const isBiz = d => { const w = pd(d).getDay(); return w !== 0 && w !== 6 && !holSet().has(d); };
const bizAdd = (d, n) => { if (!d) return ''; let x = d, c = 0; while (c < n) { x = addDays(x, 1); if (isBiz(x)) c++; } return x; };
const bizBack = (d, n) => { let x = d, c = 0; while (c < n) { x = addDays(x, -1); if (isBiz(x)) c++; } return x; };
const endOf = i => i.subEnd || i.feed?.loanFrom || i.capDate || '';
/** 환불일: 공식 일정(상장 목록 → 공모주 일정)이 먼저, 없으면 영업일로 계산. 내 청약 마감일이 공식 일정과 같을 때만 써요 */
const offRefund = i => { const e = endOf(i); if (!e) return ''; const k = nk(i.name), D = DIR.filter(x => x.e === e && x.r > e), f = D.find(x => x.k === k) || D.find(x => Math.min(x.k.length, k.length) >= 4 && (x.k.startsWith(k) || k.startsWith(x.k))); return f ? f.r : i.feed?.subEnd === e && i.feed.refund > e ? i.feed.refund : ''; };
const calcRefund = i => offRefund(i) || (endOf(i) ? bizAdd(endOf(i), SET().refundDays ?? 2) : '');
/** 이자를 며칠 치로 계산했는지: 청약 마감일부터 환불일까지 */
const dayTxt = p => p.days ? `환불일 ${dd(p.to)}까지 ${p.days}일` : '';
/** 증거금률(%): 스팩은 보통 100%(삼성증권은 예외), 그 밖은 설정값(50%) */
const marginOf = i => num(i?.margin) || (nk(i?.name).startsWith('스팩') && ![...(i.subs || []).map(s => s.broker), ...mgrOf(i).map(m => m.b)].some(b => normB(b) === '삼성증권') ? 100 : SET().margin);

function feedFor(p, feed) {
  if (p.feedId && feed.some(f => f.id === p.feedId)) return p.feedId;
  const k = nmK(p.name); if (k.length < 2) return '';
  const f = feed.find(f => nmK(f.name) === k) || feed.find(f => { const x = nmK(f.name); return x.length >= 2 && (x.includes(k) || k.includes(x)); });
  return f ? f.id : '';
}
/* 상장한 공모주 목록: 주관사·상장일 (처음 열 때 한 번 받아요) */
let DIR = [], dirAsked = 0;
async function loadDir() {
  if (Date.now() - dirAsked < 6e4 && DIR.length) return DIR; dirAsked = Date.now();
  DIR = (await db.ipoDir()).map(([name, p, d, m, s, e, r]) => ({ k: nk(name), name, p: +p, d, s: s || '', e: e || '', r: r || '', mgr: (m || '').split(',').filter(Boolean).map(x => { const [b, t] = x.split(':'); return { b: normB(b), t: t || '' }; }) }));
  fresh(); return DIR;
}
/** 주관사 [{b 증권사, t 대표|공동|인수}] */
const mgrOf = i => i.mgr?.length ? i.mgr : (i.feed?.underwriters || []).filter(u => u.broker).map(u => ({ b: normB(u.broker), t: '' }));
/** 주관사와 내가 청약한 증권사 한 줄 */
function mgrTxt(i) {
  const M = mgrOf(i), lead = M.filter(m => m.t !== '인수').map(m => m.b), und = M.filter(m => m.t === '인수').map(m => m.b), mb = [...new Set(mySubs(i).map(x => normB(x.s.broker)).filter(Boolean))];
  if (lead.length === 1 && !und.length && mb.length === 1 && mb[0] === lead[0]) return `주관·${my(ownOf(i))} 청약 ${esc(lead[0])}`;
  return [lead.length ? `주관 ${lead.map(esc).join('·')}` : '주관 확인 중', und.length ? `인수 ${und.map(esc).join('·')}` : '', `${my(ownOf(i))} 청약 ${mb.map(esc).join('·') || '증권사 모름'}`].filter(Boolean).join(' / ');
}
let IPC = {}, UC = {}; const PM = new Map();
/** 이벤트 탭이 나눈 대출을 적어 두는 곳. 청약·대출·이벤트가 바뀌면 함께 비워요 */
export const legMemo = new Map();
const fresh = () => { IPC = {}; UC = {}; PM.clear(); legMemo.clear(); };
/** 한 사람의 종목 목록(공개 일정 + 그 사람 기록). 'all'은 모두의 기록 + 내 목록의 공개 일정 */
export function IP(w = W) {
  if (IPC[w]) return IPC[w];
  if (w === 'all') return IPC.all = OIDS.flatMap(o => o === 'me' ? IP(o) : IP(o).filter(i => !i.virtual));
  const feed = db.all('ipoFeed'), mine = db.all('ipos').filter(p => ownOf(p) === w), by = {};
  for (const p of mine) { const fid = feedFor(p, feed); if (fid && !by[fid]) by[fid] = { ...p, feedId: fid }; }
  const out = [], old = addDays(today(), -5);
  for (const f of feed) {
    const p = by[f.id]; if (!p && ((f.refund || f.subEnd || '9') < old)) continue;
    const o = p ? { ...p, subs: (p.subs || []).map(x => ({ ...x })) } : { id: (w === 'me' ? 'f_' : `f_${w}_`) + f.id, ...ownTag(w), status: '관심', createdAt: 0, virtual: true, subs: (f.underwriters || []).map(u => { const x = { broker: normB(u.broker), base: u.base || '', eq: 1, limits: u.limits }; x.shares = myMax(x, w) || ''; return x; }) };
    for (const k of PUB) if (f[k] != null && f[k] !== '') o[k] = f[k];
    if (p) for (const u of f.underwriters || []) { const x = o.subs.find(x => normB(x.broker) === normB(u.broker)); if (x) { if (!x.base && u.base) x.base = u.base; x.limits = u.limits; } } // 나중에 확인된 한도도 붙여요
    o.feedId = f.id; o.feed = f;
    if (f.status === '철회') { o.myStatus = o.status; o.status = '철회'; o.withdrawn = true; }
    out.push(o);
  }
  for (const p of mine) if (!Object.values(by).some(x => x.id === p.id)) out.push({ ...p });
  if (DIR.length) for (const o of out) {
    const k = nk(o.name), f = DIR.find(x => x.k === k); if (!f) continue; o.mgr = f.mgr;
    if (!o.listing && f.d) o.listing = f.d; if (!o.price && f.p) o.price = f.p; if (!o.subEnd && f.e) { o.subStart ||= f.s; o.subEnd = f.e; if (!o.refund && f.r) { o.refund = f.r; } }
    const m = o.virtual ? [] : mySubs(o); if (m.length === 1 && !m[0].s.broker && f.mgr.length === 1) { o.subs = o.subs.map((s, n) => n === m[0].k ? { ...s, broker: f.mgr[0].b } : s); } // 청약할 수 있는 곳이 한 곳뿐이면 그 증권사
  }
  for (const o of out) { o.refundAuto = calcRefund(o); if (!o.refundSet && o.refundAuto) o.refund = o.refundAuto; }
  return IPC[w] = out;
}
const byId = id => { for (const o of OIDS) { const i = IP(o).find(i => i.id === id); if (i) return i; } };
/** 전체 보기: 같은 종목을 하나로 묶고 group 에 사람별 항목을 담아요 */
function merged() {
  const G = new Map(); for (const o of OIDS) for (const i of IP(o)) { const k = i.feedId || 'n:' + (nk(i.name) || i.id); G.has(k) ? G.get(k).push(i) : G.set(k, [i]); }
  return [...G.values()].map(g => ({ ...(g.find(isApplied) || g.find(i => i.status !== '포기') || g[0]), group: g }));
}
const listOf = () => W === 'all' ? merged() : IP();
db.onChange(n => { if (['ipos', 'ipoFeed', 'loans', 'brokers', 'settings', 'events'].includes(n)) fresh(); });

/* ---------- 대출 나눠 쓰기: 공모주 청약과 증권사 이벤트가 같은 한도를 함께 써요 ----------
   이자가 싼 곳부터 한도까지 채우고, 먼저 빌린 쪽이 갚을 때까지 그만큼 다른 쪽의 남은 한도가 줄어요. */
/** 청약 돈을 쓰는 기간: 청약 마감일(직접 고른 날이 먼저)부터 환불일까지. 환불일이 비었거나 마감일보다 앞서면 일정·달력으로 */
const spanOf = i => { const from = (i.borrowSet && i.borrow) || endOf(i); return { from, to: [i.repaySet && i.repay, i.refund, i.refundAuto, calcRefund(i)].find(x => x && x > from) || '' }; };
let outside = () => [];
/** 이벤트 탭이 대출을 쓰는 구간을 알려 줘요: fn(pool) → [{ id, own, c 만든 때, from, to, name, src() → [{ id 대출, amt }] }] */
export const linkUse = fn => { outside = fn; };
/** 이 자금을 쓰는 모든 구간 (청약 + 이벤트) */
export function uses(pool) {
  if (UC[pool]) return UC[pool]; const U = [];
  for (const j of OIDS.filter(o => poolOf(o) === pool).flatMap(o => IP(o))) { // 같은 자금을 쓰는 사람의 청약끼리. 이미 판 종목도 그때는 돈을 쓰고 있었어요
    if (j.virtual || ['관심', '포기', '철회'].includes(j.status)) continue; const { from, to } = spanOf(j);
    if (from && to) U.push({ id: j.id, own: j.id, c: j.createdAt || 0, from, to, name: j.name, kind: '공모주', need: () => plan(j).need, src: () => plan(j).alloc.map(a => ({ id: a.l.id, amt: a.amt })) });
  }
  return UC[pool] = [...U, ...outside(pool).map(u => ({ ...u, kind: '이벤트' }))];
}
/** 나보다 먼저 빌려서 아직 안 갚은 돈. 같은 날이면 먼저 적은 쪽이 먼저예요 */
function taken(pool, me) {
  const res = {}, who = []; let sum = 0; if (!me.from || !me.to) return { res, who, sum };
  for (const u of uses(pool)) {
    if (u.own === me.own || !(u.from <= me.from && me.from < u.to)) continue;
    if (u.from === me.from && (u.c > me.c || (u.c === me.c && String(u.id) > String(me.id)))) continue;
    let t = 0; for (const a of u.src()) if (a.id) { res[a.id] = (res[a.id] || 0) + a.amt; t += a.amt; } if (t) { sum += t; who.push({ name: u.name, kind: u.kind, amt: t }); }
  }
  return { res, who, sum };
}
/** 이자가 싼 곳부터 한도까지 채우기 */
export function split(pool, need, me) {
  const T = taken(pool, me), alloc = []; let left = need;
  for (const l of loans(pool).sort((a, b) => mrate(a) - mrate(b))) { if (left <= 0) break; const t = Math.min(left, Math.max(0, availOf(l) - (T.res[l.id] || 0))); if (t > 0) { alloc.push({ l, amt: t }); left -= t; } }
  return { alloc, left, reserved: T.sum, who: T.who };
}
/** 그 기간에 빌릴 수 있는 가장 큰 돈 */
export const maxFor = (pool, me) => 1e13 - split(pool, 1e13, me).left;
/** 어느 날 대출마다 얼마를 쓰는지 */
function usedOn(pool, d) { const by = {}; for (const u of uses(pool)) if (u.from <= d && d < u.to) for (const a of u.src()) if (a.id) (by[a.id] ??= []).push({ name: u.name, kind: u.kind, amt: a.amt }); return by; }
const roomOn = (pool, d) => { const by = usedOn(pool, d); return loans(pool).reduce((s, l) => s + Math.max(0, availOf(l) - (by[l.id] || []).reduce((t, x) => t + x.amt, 0)), 0); };
/** 대출 한 줄: 쓰는 순서, 이율, 지금 쓰는 곳, 남은 한도 */
function loanRows(pool) {
  const L = loans(pool).sort((a, b) => mrate(a) - mrate(b)), by = usedOn(pool, today()), mx = Math.max(1, ...L.map(limOf));
  return L.map((l, n) => {
    const Lm = limOf(l), U = by[l.id] || [], sum = k => U.filter(x => x.kind === k).reduce((s, x) => s + x.amt, 0), ev = sum('이벤트'), ip = sum('공모주'), left = Math.max(0, availOf(l) - ev - ip), w = v => Lm ? Math.min(100, v / Lm * 100) : 0;
    const stale = l.kind === '증권담보' && (!l.updatedAt || l.updatedAt < today()), use = [ev && `이벤트 ${man(ev)}`, ip && `공모주 ${man(ip)}`, l.used && `그 밖에 ${man(l.used)}`].filter(Boolean).join(' · ');
    return `<button class="item" data-act="loanEdit" data-id="${esc(l.id)}"><span class="t"><b><em class="lnn">${n + 1}</em>${esc(l.name)}</b><small>${l.kind === '현금' ? '현금 · 이자 없음' : `${esc(l.kind)} · ${l.rate ? '연 ' + l.rate + '%' : '<span class="neg">금리 입력 필요</span>'}`}${l.mode === 'fixed' && l.kind !== '현금' ? ' · 고정' : ''}${stale ? ' · <span class="neg">평가금액 갱신 필요</span>' : ''}</small>${use ? `<small>${use} 쓰는 중</small>` : ''}
      <span class="track" style="width:${Lm / mx * 100}%"><i style="width:${w(l.used || 0)}%;background:var(--mut)"></i><i style="width:${w(ev)}%;background:var(--s4)"></i><i style="width:${w(ip)}%;background:var(--s1)"></i></span></span><span class="a num">${man(left)}<small>한도 ${man(Lm)}</small></span></button>`;
  }).join('');
}
/** 공모주 「청약」과 이벤트 「진행」에 함께 나오는 대출 현황 */
let lnOpen = false;
export function loanBox(pool = 'me') {
  const L = loans(pool), td = today(), add = `<button data-act="loanNew" data-own="${pool}">＋ 대출 넣기</button>`;
  if (!L.length) return pool !== 'me' ? '' : `<div class="card"><b>쓰는 대출을 모두 넣어 두세요</b><p class="mut sm">대출마다 한도와 이율을 넣으면 이율이 낮은 곳부터 나눠서, 어디서 얼마를 빌리고 이자가 얼마인지 계산해요. 이벤트와 공모주가 같은 한도를 함께 써요.</p>${add}</div>`;
  const now = roomOn(pool, td), D = [...new Set(uses(pool).filter(u => u.from > td && u.from <= addDays(td, 45)).map(u => u.from))].map(d => ({ d, v: roomOn(pool, d) })).sort((a, b) => a.v - b.v || a.d.localeCompare(b.d))[0];
  const late = uses(pool).filter(u => u.late);
  return `<details class="card lnbox"${lnOpen ? ' open' : ''}><summary><span class="grow"><small>${pool === 'me' ? '' : OWN[pool] + ' '}지금 더 쓸 수 있는 돈 · ${L.length}곳</small><b class="num">${man(now)}원</b>${D && D.v < now ? `<small>${dd(D.d)}에는 ${man(D.v)}원으로 줄어요</small>` : ''}${late.length ? `<small class="neg">${esc(late[0].name)}${late.length > 1 ? ` 등 ${late.length}건` : ''}: 갚는 날이 지났어요. 갚았다면 이벤트에서 「했어요」를 눌러 주세요</small>` : ''}</span></summary>
    <p class="mut sm">이율이 낮은 순서예요. 이 순서대로 한도까지 채워 써요.</p>${loanRows(pool)}<div class="lnleg"><span><i style="--c:var(--s4)"></i>이벤트</span><span><i style="--c:var(--s1)"></i>공모주</span><span><i style="--c:var(--mut)"></i>그 밖에</span></div>${add}</details>`;
}
document.addEventListener('toggle', e => { if (e.target.classList?.contains('lnbox')) lnOpen = e.target.open; }, true);

let draft = null;
export function plan(i) {
  if (i === draft) return plan0(i);
  let r = PM.get(i.id); if (!r) PM.set(i.id, r = plan0(i)); return r;
}
const hasInt = i => i.intActual != null && i.intActual !== '';
function plan0(i) {
  const own = ownOf(i), pool = poolOf(own), funds = loans(pool), p = priceOf(i), m = marginOf(i) / 100, subs = i.subs || [], S = SET();
  const need = subs.reduce((a, s) => a + (num(s.dep) || (s.shares || 0) * p * m), 0);
  const { from, to } = spanOf(i), days = from && to ? Math.max(0, diff(from, to)) : 0;
  const me = { id: i.id, own: i.id, c: i.virtual ? Infinity : i.createdAt || 0, from, to }, { alloc, left, reserved, who } = split(pool, need, me);
  for (const x of alloc) x.int = x.amt * mrate(x.l) / 100 * days / 365;
  const autoInt = alloc.reduce((a, x) => a + x.int, 0), interest = hasInt(i) ? num(i.intActual) : autoInt; // 직접 넣은 이자가 먼저
  const fees = subs.reduce((a, s) => a + ((s.shares || 0) > 0 || num(s.dep) > 0 || num(s.alloc) > 0 ? (s.fee != null && s.fee !== '' ? num(s.fee) : s.alloc === 0 ? 0 : (bk(s.broker, own)?.fee || 0)) : 0), 0); // 미배정이면 보통 수수료가 없어요 (직접 넣은 값은 그대로)
  const exp = subs.reduce((a, s) => a + (num(s.eq) || 0) + (num(s.prop) || 0), 0);
  const cost = interest + fees, t = (S.tax + S.sellFee) / 100;
  // 손익분기는 실제 배정 주수가 나온 뒤에만 계산 (배정 전에는 알 수 없어요)
  const got = subs.reduce((a, s) => a + (num(s.alloc) || 0), 0);
  const be = got && p ? (p + cost / got) / (1 - t) : 0;
  const noFund = pool !== 'me' && !funds.length; // 부모님 자금을 등록하지 않았으면 부모님 돈으로 넣은 것으로 보고 이자 0원
  const r = { noFund, p, need, from, to, days, alloc, interest, autoInt, fees, exp, got, cost, be, beRate: be && p ? (be / p - 1) * 100 : 0, short: noFund ? 0 : Math.max(0, left), reserved, who };
  return r;
}
export function result(i, pl = plan(i)) {
  const S = SET(), p = priceOf(i), t = (S.tax + S.sellFee) / 100; let sh = 0, gross = 0, sellCost = 0, sellAmt = 0, held = 0, alloc = 0;
  for (const s of i.subs || []) {
    const a = num(s.alloc), sp = num(s.sell); if (!a) continue; alloc += a;
    const q = sp ? Math.min(a, num(s.soldQty) || a) : 0; held += a - q; if (!q) continue;
    sh += q; sellAmt += q * sp; const sc = s.sellCost !== '' && s.sellCost != null ? num(s.sellCost) : q * sp * t; sellCost += sc; gross += q * (sp - p) - sc;
  }
  const interest = pl.interest;
  return { sh, sellAmt, sellCost, gross, interest, days: pl.days, fees: pl.fees, net: gross - interest - pl.fees, date: (i.status === '미배정' ? i.refund : i.sellDate || (i.sellFrom > (i.listing || '') ? i.sellFrom : i.listing)) || i.refund || endOf(i) || '', held, alloc, heldCost: held * p };
}
/** 판 기록이 있거나 정산이 끝난 종목 */
const soldOf = w => IP(w).filter(i => !i.virtual && i.status !== '포기').map(i => ({ i, r: result(i) })).filter(x => settled(x.i, x.r) || x.r.sh > 0);
/** 부수입에 자동으로 넣을 것: 나·엄마·아빠 모두 */
export const soldAll = () => soldOf('all');
/** 홈의 공모주 카드에 쓰는 합계: 내 계좌만 (부모님 것은 섞지 않아요) */
export function summary() {
  const td = today(), y = td.slice(0, 4), act = IP('me').filter(i => ACTIVE.includes(i.status) && !['late', 'end'].includes(phase(i)));
  const sold = soldOf('me');
  const ys = sold.filter(x => x.r.date.startsWith(y));
  return {
    avail: roomOn('me', td), active: act.length,
    tied: act.filter(i => { const p = plan(i); return p.from && p.to && p.from <= td && td < p.to; }).reduce((s, i) => s + plan(i).need, 0),
    estCost: act.filter(i => (i.repay || i.refund || '') >= td).reduce((s, i) => s + plan(i).cost, 0),
    yearNet: ys.reduce((s, x) => s + x.r.net, 0), yearCount: ys.length,
    monthly: [...Array(12)].map((_, m) => ys.filter(x => +x.r.date.slice(5, 7) === m + 1).reduce((s, x) => s + x.r.net, 0)),
    sold, total: sold.reduce((s, x) => s + x.r.net, 0),
    years: [...new Set(sold.map(x => x.r.date.slice(0, 4)).filter(Boolean))].sort().reverse(),
    holdings: holdings(),
  };
}
/** 배정받았는데 아직 팔지 않은 주식 */
export function holdings() {
  return IP('me').filter(i => i.status !== '포기' && !i.virtual).map(i => ({ i, r: result(i) })).filter(x => x.r.held > 0);
}
function events(L) {
  const ev = [];
  for (const i of L) {
    if (i.status === '포기' || i.status === '철회') continue;
    if (i.subStart) { const e = i.subEnd || i.subStart; for (let d = i.subStart; d <= e; d = addDays(d, 1)) if (isBiz(d) || d === i.subStart) ev.push({ d, t: '청약', c: 'var(--s1)', i }); }
    if (i.refund) ev.push({ d: i.refund, t: '환불', c: 'var(--s4)', i });
    if (i.listing) ev.push({ d: i.listing, t: '상장', c: 'var(--s2)', i });
  }
  return ev.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
export function upcoming(days = 14) {
  const td = today(), seen = new Set();
  return events(IP('me')).filter(e => e.d >= td && e.d <= addDays(td, days)).filter(e => { if (e.t !== '청약') return true; const k = e.i.id; if (seen.has(k)) return false; seen.add(k); return true; });
}

/* ---------- 단계 나누기 ---------- */
const known = s => s.alloc !== '' && s.alloc != null;
const inSub = (i, td = today()) => i.subStart && i.subStart <= td && td <= (i.subEnd || i.subStart);
const isApplied = i => !i.virtual && !['관심', '청약예정', '포기', '철회'].includes(i.status);
/** 내가 실제로 청약한 증권사 줄 */
const mySubs = i => { const L = (i.subs || []).map((s, k) => ({ s, k })), m = L.filter(({ s }) => num(s.shares) > 0 || num(s.dep) > 0 || known(s)); return m.length ? m : L.slice(0, 1); };
/** 정산이 끝났는지: 미배정이거나, 배정받은 주식을 다 팔았거나 */
const settled = (i, r = result(i)) => i.status === '미배정' || (r.sh > 0 && r.held === 0);
const allocKnown = i => (i.subs || []).some(known);
/** sub 청약 중 · next 청약 전 · done 청약하고 배정 기다림 · wait 배정받고 상장 기다림 · list 오늘 상장 · held 안 팔고 보유 중(직접 체크) · hold 상장 뒤 숫자가 필요함 · late 지난 종목(정산 필요) · end 끝 */
function phase(i) {
  const td = today();
  if (i.status === '포기' || i.status === '철회') return 'end';
  if (!isApplied(i)) return inSub(i, td) ? 'sub' : i.subStart > td ? 'next' : 'end';
  if (settled(i)) return 'end';
  if (i.listing === td) return 'list';
  const ref = i.listing || addDays(i.refund || endOf(i) || i.subStart || '2000-01-01', 14);
  if (i.holding && ref < td && result(i).held > 0) return 'held';
  if (ref < td) return addDays(ref, 14) >= td ? 'hold' : 'late';
  return allocKnown(i) ? 'wait' : 'done';
}
const yearOf = i => { const r = result(i); return ((settled(i, r) || r.sh ? r.date : '') || i.subEnd || i.subStart || '').slice(0, 4); };
/** 이 종목에 지금 더 끌어다 쓸 수 있는 돈 */
const freeFor = i => { const p = plan0({ ...i, subs: [{ dep: 1e13 }] }); return p.noFund ? 0 : 1e13 - p.short; };
const profitAt = (i, price) => { const r = result(i), p = plan(i), S = SET(); return (r.alloc || p.got) * (price * (1 - (S.tax + S.sellFee) / 100) - p.p) - p.cost; };
const cleanIpo = o => { const n = Object.fromEntries(Object.entries(o).filter(([k]) => !/^\d+$/.test(k))); for (const k of ['feed', 'virtual', 'withdrawn', 'myStatus', 'refundAuto', 'mgr', 'group']) delete n[k]; if (ownOf(n) === 'me') delete n.owner; if (n.subs) n.subs = n.subs.map(({ limits, ...s }) => s); return n; };
/** 숫자에 맞춰 상태를 자동으로: 배정 0주 → 미배정, 다 팔면 → 매도완료 */
function autoStatus(o) {
  if (['포기', '철회'].includes(o.status)) return o;
  const m = mySubs(o).map(x => x.s); if (!m.length || !m.every(known)) return o;
  const r = result(o, plan0(o));
  if (!r.alloc) o.status = '미배정'; else if (r.sh > 0 && r.held === 0) o.status = '매도완료'; else o.status = '청약완료';
  if (!r.held) delete o.holding; // 다 팔았거나 미배정이면 보유 체크는 저절로 풀려요
  return o;
}
async function saveIpo(o, msg) {
  const isNew = o.virtual || !db.get('ipos', o.id), old = isNew ? null : db.get('ipos', o.id);
  const n = autoStatus(cleanIpo(o.withdrawn && o.myStatus ? { ...o, status: o.myStatus } : { ...o }));
  if (o.virtual) n.id = uid(); if (!n.createdAt) n.createdAt = Date.now(); n.updatedAt = Date.now();
  await db.put('ipos', n);
  if (msg) toast(msg, () => old ? db.put('ipos', old) : db.del('ipos', n.id));
  return n;
}

/* ---------- 렌더: 청약 · 일정 · 정산 (설정은 ⚙) ---------- */
const TABS = [['now', '청약'], ['cal', '일정'], ['settle', '정산']];
const whoSeg = (all = true) => `<div class="seg whoSeg${all ? '' : ' three'}" role="group" aria-label="누구 계좌">${[...OWNERS, ...(all ? [['all', '전체']] : [])].map(([k, t]) => `<button type="button" data-ipowho="${k}" aria-pressed="${(all ? W : curOwn()) === k}">${t}</button>`).join('')}</div>`;
const ownPill = o => `<span class="pill own ${o}">${OWN[o]}</span>`;
/** 전체 보기에서만 붙이는 이름표 */
const tagOf = i => W === 'all' ? ownPill(ownOf(i)) + ' ' : '';
export function render(el) {
  if (!dirAsked) loadDir().then(() => { if (DIR.length) rerender(); });
  if (tab === 'set') {
    el.innerHTML = `<div class="chead"><h1>공모주 설정</h1><button data-ipotab="now">‹ 돌아가기</button></div>${whoSeg(false)}<div id="ipoBody"></div>`;
    rSet($('#ipoBody')); return;
  }
  el.innerHTML = `<div class="chead"><h1>공모주</h1><div class="row tight"><button data-act="ipoNew">＋ 종목</button><button data-ipotab="set" aria-label="공모주 설정">⚙</button></div></div>
    ${whoSeg()}
    <div class="subtabs three" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-ipotab="${k}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
    <div id="ipoBody"></div>`;
  ({ now: rNow, cal: rCal, settle: rSettle })[tab]($('#ipoBody'));
}
const card = (h, cls = '') => `<div class="card ${cls}">${h}</div>`;
const dday = d => { const n = diff(today(), d); return n === 0 ? '오늘' : n > 0 ? 'D-' + n : n * -1 + '일 지남'; };
const priceTxt = i => i.price ? won(i.price) + '원' : i.bandHi ? won(i.bandLo) + '~' + won(i.bandHi) + '원' : '미정';
const brokersOf = i => [...new Set((i.subs || []).map(s => s.broker).filter(Boolean))];
const comp = v => (+v).toLocaleString('ko-KR', { maximumFractionDigits: 0 }) + ':1';

/** 청약 → 환불 → 상장 진행 줄 */
function track(i) {
  const td = today(), e = i.subEnd || i.subStart;
  const st = [['청약', i.subStart ? subRange(i) + '(' + WD[pd(e).getDay()] + ')' : '미정', !e ? '' : td > e ? 'did' : inSub(i, td) ? 'now' : ''], ['환불', dd(i.refund), !i.refund ? '' : td > i.refund ? 'did' : td === i.refund ? 'now' : ''], ['상장', i.listing ? dd(i.listing) : '미정', !i.listing ? '' : td > i.listing ? 'did' : td === i.listing ? 'now' : '']];
  return `<div class="trk">${st.map(([t, d, c]) => `<div class="${c}"><i></i><span>${t}</span><b>${d}</b></div>`).join('')}</div>`;
}
const head = (i, pill) => `<div class="ihead"><div>${i.group || i.virtual ? '' : tagOf(i)}<b class="nm">${esc(i.name || '이름 없음')}</b><small>${[esc(i.market || ''), '공모가 ' + priceTxt(i), i.instComp ? '기관 ' + comp(i.instComp) : '', i.lockup ? '확약 ' + i.lockup + '%' : ''].filter(Boolean).join(' · ')}</small></div>${pill}</div>`;
const pill = (t, c = '') => `<span class="pill ${c}">${t}</span>`;
const moreBtn = i => `<button class="txt" data-act="ipoEdit" data-id="${esc(i.id)}">자세히 고치기</button>`;

function rNow(el) {
  const by = {}; for (const i of IP()) (by[phase(i)] ??= []).push(i);
  const g = k => by[k] || [], asc = k => (a, b) => (a[k] || '9').localeCompare(b[k] || '9');
  const late = g('late'), S = [];
  const sec = (t, L, f) => { if (L.length) S.push(`<h3 class="isec">${t} <span>${L.length}</span></h3>` + L.map(f).join('')); };
  for (const i of IP()) if (i.withdrawn && ['청약예정', '청약완료'].includes(i.myStatus) && (i.refund || i.subEnd || '') >= addDays(today(), -7)) S.push(card(`<b>${esc(i.name)}</b> 공모가 철회됐어요. 낸 증거금은 환불돼요.`, 'warn'));
  sec('오늘 상장', g('list'), listCard);
  if (W === 'all') sec('오늘 청약', merged().filter(i => i.group.some(x => phase(x) === 'sub')).sort(asc('subEnd')), pickCard);
  else sec('오늘 청약', g('sub').sort(asc('subEnd')), subCard);
  sec('숫자가 필요한 최근 종목', g('hold').sort(asc('listing')), listCard);
  sec('보유 중', g('held').sort(asc('listing')), heldCard);
  sec('배정 결과 기다리는 중', g('done').sort(asc('refund')), doneCard);
  sec('상장 기다리는 중', g('wait').sort(asc('listing')), waitCard);
  const next = (W === 'all' ? merged().filter(i => i.group.some(x => phase(x) === 'next')) : g('next')).filter(i => i.subStart <= addDays(today(), 45)).sort(asc('subStart'));
  if (!S.length) S.push(card(`<h2>오늘은 청약도 상장도 없어요</h2><p class="mut" style="margin-bottom:0">${next[0] ? `다음 청약은 <b>${esc(next[0].name)}</b>, ${dd(next[0].subStart)}이에요.` : '새 일정이 잡히면 여기에 떠요.'}</p>`));
  // 태블릿을 가로로 두면 왼쪽은 오늘 할 일, 오른쪽은 다가오는 청약 (폰에서는 위아래로)
  el.innerHTML = '<div class="icols"><div>' + pushBanner() + S.join('')
    + (late.length ? `<button class="item" data-ipotab="settle"><span class="t"><b>정산이 안 된 지난 종목 ${late.length}개</b><small>배정 주수와 판 가격을 넣으면 올해 수익이 완성돼요</small></span><span class="a">›</span></button>` : '') + loanBox(poolOf(curOwn()))
    + `</div><div><h3 class="isec">다가오는 청약 <span>${next.length}</span></h3><div class="pair">` + (next.map(nextCard).join('') || '<div class="none">한 달 반 안에 잡힌 청약이 없어요.</div>') + '</div></div></div>';
}
/** 전체 보기의 청약 중 종목: 누구 계좌로 넣을지 고르면 그 사람 화면으로 가요 */
function pickCard(i) {
  const st = x => isApplied(x) ? `청약함${mySubs(x).some(({ s }) => num(s.shares)) ? ' ' + won(mySubs(x).reduce((a, { s }) => a + num(s.shares), 0)) + '주' : ''}` : x.status === '포기' ? '안 함' : '청약 전';
  return card(`${head(i, i.subEnd === today() ? pill('오늘 마감', 'red') : pill('청약 중', 'gold'))}${track(i)}<p class="mut sm">누구 계좌로 청약할지 골라 주세요.</p>
    <div class="whoPick">${i.group.map(x => `<button data-ipowho="${ownOf(x)}"><b>${OWN[ownOf(x)]}</b><small>${st(x)}</small></button>`).join('')}</div>`, 'ipc hot');
}
function nextCard(i) {
  const B = brokersOf(i);
  return `<button class="card inext" data-act="ipoEdit" data-id="${esc(i.id)}">${head(i, pill(dday(i.subStart), diff(today(), i.subStart) <= 3 ? 'gold' : ''))}${track(i)}<small class="mut">${B.length ? B.map(esc).join(' · ') : '주관사 확인 중'}${i.feed?.status === '연기' ? ' · 일정이 한 번 연기된 종목' : ''}</small></button>`;
}

/* 청약하는 날: 등급별 한도, 필요한 돈, 환불일까지 이자 */
const calc = {};
const GRADES = [[100, '일반 100%'], [150, '우대 150%'], [200, '우대 200%'], [250, '우대 250%'], [300, '우대 300%']];
function tiers(s, o) {
  const mb = bk(s.broker, o);
  if (s.limits?.length) return s.limits.map(l => ({ g: l.grade, max: num(l.max), me: myMax(s, o) === num(l.max) }));
  if (!num(s.base)) return [];
  const m = mb?.mult || 0; return [...new Set([100, 200, 300, ...(m ? [m] : [])])].sort((a, b) => a - b).map(x => ({ g: x === 100 ? '일반' : '우대 ' + x + '%', max: Math.floor(num(s.base) * x / 100), me: x === m }));
}
const unitOf = i => num(i.feed?.minShares) || 10;
function calcOf(i) {
  const L = (i.subs || []).filter(s => s.broker), c = calc[i.id] ??= { k: 0 };
  if (c.k >= L.length) c.k = 0;
  const s = L[c.k] || {}, m = marginOf(i) / 100, p = priceOf(i), max = myMax(s, ownOf(i)), free = freeFor(i);
  const fund = p ? Math.floor(free / (p * m) / 10) * 10 : 0;
  const sh = c.sh ?? (max ? Math.min(max, fund || max) : 0);
  return { L, c, s, m, p, max, free, fund, sh };
}
function calcBox(i) {
  const { s, p, m, sh, max } = calcOf(i);
  if (!p) return '<p class="mut sm">공모가가 정해지면 필요한 돈이 계산돼요.</p>';
  if (!sh) return '<p class="mut sm">청약할 주수를 넣으면 필요한 돈과 이자가 바로 계산돼요.</p>';
  const o = plan0({ ...i, subs: [{ broker: s.broker, shares: sh, fee: s.fee }] });
  return `<div class="bigrow"><div><span>필요한 증거금</span><b>${won(o.need)}원</b><small>${won(sh)}주 · 청약금액 ${man(sh * p)}원의 ${Math.round(m * 100)}%</small></div><div><span>환불일까지 이자</span><b>${won(o.interest)}원</b><small>${o.days ? `${dd(o.from)} → ${dd(o.to)}, ${o.days}일` : '날짜 확인 중'}</small></div></div>
    ${o.alloc.length ? `<div class="src">${o.alloc.map(a => `<div><span>${esc(a.l.name)}</span><b>${man(a.amt)}원</b><small>${mrate(a.l) ? `연 ${mrate(a.l)}% · 이자 ${won(a.int)}원` : '이자 없음'}</small></div>`).join('')}</div>` : ''}
    ${o.fees ? `<p class="mut sm">청약 수수료 ${won(o.fees)}원까지 더하면 드는 비용은 <b>${won(o.cost)}원</b>이에요.</p>` : ''}
    ${o.short > 0 ? `<p class="neg sm">쓸 수 있는 돈보다 ${man(o.short)}원 모자라요.</p>` : ''}${o.reserved ? `<p class="mut sm">그때 ${o.who.slice(0, 2).map(w => esc(w.name)).join(', ')}${o.who.length > 2 ? ` 등 ${o.who.length}건` : ''}에 ${man(o.reserved)}원을 쓰고 있어서 남은 한도로 계산했어요.</p>` : ''}${max && sh > max ? `<p class="neg sm">${my(ownOf(i))} 등급 한도 ${won(max)}주를 넘었어요.</p>` : ''}`;
}
function subCard(i) {
  const td = today(), { L, c, s, p, m, max, fund, sh } = calcOf(i), own = ownOf(i), T = tiers(s, own), id = esc(i.id), mb = bk(s.broker, own);
  return card(`${head(i, i.subEnd === td ? pill('오늘 마감', 'red') : i.subStart === td ? pill('오늘 시작', 'gold') : pill('청약 중', 'gold'))}${track(i)}
    ${L.length > 1 ? `<div class="chips" style="margin-top:12px">${L.map((x, k) => `<button data-act="calcBrk" data-id="${id}" data-k="${k}" aria-pressed="${k === c.k}">${esc(x.broker)}</button>`).join('')}</div>` : ''}
    ${s.broker ? `<div class="grade"><b>${esc(s.broker)}</b><label>${my(own)} 등급 <select data-ipograde="${esc(s.broker)}" data-own="${own}">${mb ? '' : '<option value="" selected>골라 주세요</option>'}${GRADES.map(([v, t]) => `<option value="${v}"${mb && (mb.mult || 100) === v ? ' selected' : ''}>${t}</option>`).join('')}${mb && !GRADES.some(([v]) => v === (mb.mult || 100)) ? `<option value="${mb.mult}" selected>${mb.mult}%</option>` : ''}</select></label></div>` : '<p class="mut sm">주관사를 확인하는 중이에요.</p>'}
    ${T.length ? `<table class="tbl tier"><thead><tr><th>등급</th><th>최대 주수</th><th>청약금액</th><th>증거금</th></tr></thead><tbody>${T.map(t => `<tr${t.me ? ' class="me"' : ''}><td>${esc(t.g)}${t.me ? ` <span class="pill gold">${OWN[own]}</span>` : ''}</td><td>${won(t.max)}주</td><td>${p ? man(t.max * p) + '원' : '—'}</td><td>${p ? man(t.max * p * m) + '원' : '—'}</td></tr>`).join('')}</tbody></table>`
      : s.broker ? `<div class="qrow"><label>${s.my ? `${my(own)} 최대 주수` : `등급별 한도가 아직 확인되지 않았어요. 증권사 앱에 보이는 ${my(own)} 최대 주수를 넣어 주세요`}<input inputmode="numeric" data-money data-mymax="${id}" value="${s.my ? won(s.my) : ''}" placeholder="예: 14,000"></label><button data-act="myMaxSave" data-id="${id}">저장</button></div>` : ''}
    <label class="calcin">얼마나 청약할까요?<input inputmode="numeric" data-money data-calc="${id}" value="${sh ? won(sh) : ''}" placeholder="주수"></label>
    <div class="chips">${[[unitOf(i), '균등만'], [fund, '자금 한도'], [max, my(own) + ' 등급 최대']].filter(x => x[0] > 0).map(([n, t]) => `<button data-act="calcSet" data-id="${id}" data-n="${n}">${t} ${won(n)}주</button>`).join('')}</div>
    <div class="cbox" id="cx-${id}">${calcBox(i)}</div>
    <div class="ibtn"><button class="pri" data-act="subDone" data-id="${id}">이대로 청약했어요</button><button data-act="ipoCap" data-id="${id}">📷 캡처</button><button class="no" data-act="ipoSt" data-id="${id}" data-s="포기">안 할래요</button></div>`, 'ipc hot');
}

/* 청약한 뒤: 배정 주수 넣기 */
const allocIn = i => `<div class="alin">${mySubs(i).map(({ s, k }) => `<label>${esc(s.broker || '배정')} 배정 주수<input inputmode="numeric" data-money data-alloc="${k}" value="${known(s) ? won(s.alloc) : ''}" placeholder="못 받았으면 0"></label>`).join('')}<div class="ibtn"><button class="pri" data-act="allocSave" data-id="${esc(i.id)}">배정 저장</button><button data-act="ipoCap" data-id="${esc(i.id)}">📷 캡처</button></div></div>`;
const mineTxt = i => mySubs(i).map(({ s }) => `${esc(s.broker || '증권사 모름')}${num(s.shares) ? ' ' + won(s.shares) + '주' : ''}`).join(' · ');
function doneCard(i) {
  const p = plan(i), td = today();
  return card(`${head(i, i.refund ? pill(i.refund >= td ? '환불 ' + dday(i.refund) : '환불됨', i.refund === td ? 'gold' : '') : pill('청약 완료'))}${track(i)}
    <div class="facts"><div><span>${my(ownOf(i))} 청약</span><b>${mineTxt(i)}</b></div><div><span>증거금</span><b>${man(p.need)}원</b></div><div><span>이자 ${p.days}일</span><b>${won(p.interest)}원</b></div></div>
    ${i.refund === td && p.alloc.some(a => mrate(a.l)) ? `<p class="sm">오늘 환불돼요. 갚을 곳: ${p.alloc.filter(a => mrate(a.l)).map(a => esc(a.l.name) + ' ' + man(a.amt) + '원').join(', ')}</p>` : ''}
    ${inSub(i, td) ? '' : allocIn(i)}<div class="iend">${moreBtn(i)}</div>`, 'ipc');
}
const beBlock = i => { const p = plan(i), r = result(i); return `<div class="bigrow"><div><span>손익분기점</span><b class="gold">${p.be ? won(Math.ceil(p.be)) + '원' : '—'}</b><small>${p.be ? `공모가보다 ${p.beRate.toFixed(1)}% 오르면 본전` : '배정 주수를 넣으면 계산돼요'}</small></div><div><span>배정</span><b>${r.alloc ? won(r.alloc) + '주' : '—'}</b><small>${brokersOf({ subs: mySubs(i).map(x => x.s) }).map(esc).join(' · ') || '증권사 모름'}</small></div></div>`; };
function waitCard(i) {
  const p = plan(i);
  return card(`${head(i, i.listing ? pill('상장 ' + dday(i.listing), diff(today(), i.listing) <= 1 ? 'gold' : '') : pill('상장일 미정'))}${track(i)}${beBlock(i)}
    <p class="mut sm">든 비용 ${won(p.cost)}원 (${dayTxt(p)} 이자 ${won(p.interest)}원${p.fees ? ` + 청약 수수료 ${won(p.fees)}원` : ''})</p>${outlook(i)}<div class="iend">${moreBtn(i)}</div>`, 'ipc');
}

/* 상장일: 최종 정보 + 클로드 예상 */
const MOOD = { 좋음: 'green', 보통: '', 주의: 'red' };
function outlook(i) {
  const o = i.feed?.outlook, r = result(i); if (!o || !o.hi) return '';
  const lo = num(o.lo), hi = num(o.hi), p = priceOf(i), pc = v => (v / p - 1) * 100, sg = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(0) + '%', wn = v => (v >= 0 ? '+' : '−') + won(Math.abs(v)) + '원';
  return `<div class="look"><div class="lh"><b>클로드의 예상</b>${o.mood ? pill('분위기 ' + esc(o.mood), MOOD[o.mood] ?? '') : ''}</div>
    <div class="bigrow"><div><span>예상 가격대</span><b>${won(lo)}~${won(hi)}원</b><small>공모가 대비 ${sg(pc(lo))} ~ ${sg(pc(hi))}</small></div>${r.alloc ? `<div><span>예상 ${my(ownOf(i))} 수익</span><b class="${pn(profitAt(i, (lo + hi) / 2))}">${wn(profitAt(i, lo))}<br>~ ${wn(profitAt(i, hi))}</b><small>이자·수수료·세금 뺀 금액</small></div>` : ''}</div>
    ${o.text ? `<p class="sm">${esc(o.text)}</p>` : ''}${(o.points || []).length ? `<ul>${o.points.slice(0, 5).map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}<small class="mut">${esc(o.at || '')} 기준 추정이에요. 실제 가격은 크게 다를 수 있어요.</small></div>`;
}
/** 팔지 않고 보유 중인 종목 */
function heldCard(i) {
  const id = esc(i.id), r = result(i), p = plan(i), n = i.listing ? diff(i.listing, today()) : 0;
  return card(`${head(i, pill('보유 중', 'gold'))}<div class="facts"><div><span>보유</span><b>${won(r.held)}주</b></div><div><span>공모가로 산 돈</span><b>${won(r.heldCost)}원</b></div><div><span>손익분기점</span><b>${p.be ? won(Math.ceil(p.be)) + '원' : '확인 중'}</b></div></div>
    <p class="mut sm">${n > 0 ? `상장한 지 ${n}일 · ` : ''}${r.sh ? `${won(r.sh)}주는 팔았어요 · ` : ''}${dayTxt(p)} 이자 ${won(p.interest)}원<br>${mgrTxt(i)}</p>
    <div class="ibtn"><button class="pri" data-act="settleOpen" data-id="${id}">판 가격 넣기</button><button data-act="ipoCap" data-id="${id}">📷 매도 캡처</button></div><div class="iend"><button class="txt" data-act="unhold" data-id="${id}">보유 체크 풀기</button></div>`, 'ipc');
}
function listCard(i) {
  const td = today(), id = esc(i.id), r = result(i), O = outlook(i);
  return card(`${head(i, i.listing === td ? pill('오늘 상장', 'gold') : pill(i.listing ? '상장 ' + dday(i.listing) : '상장일 미정'))}${track(i)}
    ${allocKnown(i) ? beBlock(i) + (r.sh ? `<p class="sm">${won(r.sh)}주는 팔았고 ${won(r.held)}주 남았어요.</p>` : '') : allocIn(i)}
    ${O || (i.listing === td ? '<p class="mut sm">클로드의 예상은 상장일 아침 8시쯤 여기에 떠요.</p>' : '')}
    ${allocKnown(i) ? `<div class="ibtn"><button class="pri" data-act="settleOpen" data-id="${id}">판 가격 넣기</button><button data-act="ipoCap" data-id="${id}">📷 매도 캡처</button></div>` : ''}${i.listing && i.listing < td ? `<button class="wide" data-act="hold" data-id="${id}">아직 안 팔고 보유 중이에요</button>` : ''}<div class="iend">${moreBtn(i)}</div>`, i.listing === td ? 'ipc hot' : 'ipc');
}

/* ---------- 일정 ---------- */
let calD = '';
function rCal(el) {
  if (!calM) { const t = new Date(); calM = new Date(t.getFullYear(), t.getMonth(), 1); }
  const y = calM.getFullYear(), mo = calM.getMonth(), last = new Date(y, mo + 1, 0), td = today();
  const start = new Date(calM); start.setDate(1 - ((calM.getDay() + 6) % 7));
  const weeks = []; for (let d = new Date(start); d <= last; d.setDate(d.getDate() + 7)) { const w = []; for (let k = 0; k < 5; k++) { const x = new Date(d); x.setDate(d.getDate() + k); w.push(ymd(x)); } if (w.some(d => pd(d).getMonth() === mo)) weeks.push(w); }
  const byD = {}; const list = listOf(); for (const e of events(list)) (byD[e.d] ??= []).push(e);
  const ms = ymd(new Date(y, mo, 1)), me = ymd(last);
  if (!calD || calD < ms || calD > me) calD = td >= ms && td <= me ? td : '';
  const cell = d => { const E = byD[d] || [], n = t => E.filter(e => e.t === t).length, off = pd(d).getMonth() !== mo;
    return `<button class="d${off ? ' off' : ''}${d === td ? ' td' : ''}${d === calD ? ' on' : ''}${holSet().has(d) ? ' hol' : ''}" data-act="calDay" data-d="${d}" ${off ? 'disabled' : ''}><span class="n">${pd(d).getDate()}</span>${off ? '' : [['청약', 'var(--s1)'], ['환불', 'var(--s4)'], ['상장', 'var(--s2)']].filter(([t]) => n(t)).map(([t, c]) => `<i style="--c:${c}">${t}${n(t) > 1 ? ' ' + n(t) : ''}</i>`).join('')}</button>`; };
  const E = calD ? byD[calD] || [] : [];
  const appl = i => i.group ? i.group.filter(isApplied).map(x => ownPill(ownOf(x))).join(' ') : isApplied(i) ? pill(my(ownOf(i)) + ' 청약', 'gold') : '';
  const ML = list.filter(i => i.subStart && i.status !== '포기' && i.status !== '철회' && ((i.subEnd || i.subStart) >= ms && i.subStart <= me || (i.listing >= ms && i.listing <= me))).sort((a, b) => a.subStart.localeCompare(b.subStart));
  const WD0 = list.filter(i => i.status === '철회' && i.subStart >= ms && i.subStart <= me);
  el.innerHTML = card(`<div class="chead"><h2>${y}년 ${mo + 1}월</h2><div class="row tight"><button data-act="calPrev" aria-label="이전 달">‹</button><button data-act="calToday">이번 달</button><button data-act="calNext" aria-label="다음 달">›</button></div></div>
    <div class="calx${calD ? '' : ' one'}"><div class="cal2">${[...'월화수목금'].map(w => `<div class="hd">${w}</div>`).join('')}${weeks.flat().map(cell).join('')}</div>
    ${calD ? `<div class="dayl"><b>${dd(calD)}${holSet().has(calD) ? ' 휴장일' : ''}</b>${E.length ? E.map(e => `<button class="ev" data-act="ipoEdit" data-id="${esc(e.i.id)}"><span class="pill" style="background:${e.c};color:#fff">${e.t}</span><span class="grow"><b>${esc(e.i.name)}</b></span>${appl(e.i)}</button>`).join('') : '<div class="none">일정이 없어요.</div>'}</div>` : ''}</div>`)
    + `<h3 class="isec">${mo + 1}월 종목 <span>${ML.length}</span></h3><div class="pair">${ML.map(i => `<button class="card inext" data-act="ipoEdit" data-id="${esc(i.id)}">${head(i, appl(i) || pill(td > (i.subEnd || i.subStart) ? '지남' : dday(i.subStart)))}${track(i)}<small class="mut">${brokersOf(i).map(esc).join(' · ') || '주관사 모름'}</small></button>`).join('') || '<div class="none">이 달에는 종목이 없어요.</div>'}</div>
    ${WD0.length ? `<p class="mut sm">철회된 종목: ${WD0.map(i => esc(i.name)).join(', ')}</p>` : ''}<p class="mut sm">${feedAt()}</p>`;
}
const feedAt = () => { const f = db.all('ipoFeed').reduce((m, f) => (f.updatedAt || '') > m ? f.updatedAt : m, ''); return f ? '일정은 클로드가 찾아서 넣어요. 마지막 확인 ' + esc(f) : ''; };

/* ---------- 정산: 올해 최종 수익 ---------- */
let py = '', showN = 0;
/** 최종 수익이 나오는 계산을 한 줄씩 */
function breakdown(r) {
  const buy = r.sellAmt - r.gross - r.sellCost, L = [['판 금액', r.sellAmt, 1], ['공모가로 산 돈', buy, -1], ['매도 수수료·세금', r.sellCost, -1], ['청약 수수료', r.fees, -1], [`환불일까지 ${r.days ? r.days + '일 ' : ''}대출 이자`, r.interest, -1]];
  return `<table class="tbl brk2"><tbody>${L.map(([t, v, s]) => `<tr><td>${t}</td><td>${s < 0 && Math.round(v) ? '−' : ''}${won(v)}원</td></tr>`).join('')}</tbody><tfoot><tr><td>최종 수익</td><td class="${pn(r.net)}">${r.net < 0 ? '−' : '+'}${won(Math.abs(r.net))}원</td></tr></tfoot></table>`;
}
function rSettle(el) {
  const now = today().slice(0, 4), A = IP().filter(isApplied), years = [...new Set([now, ...A.map(yearOf).filter(Boolean)])].sort().reverse();
  if (!py || !years.includes(py)) py = years.find(y => A.some(i => yearOf(i) === y)) || now;
  const Y = A.filter(i => yearOf(i) === py).map(i => ({ i, r: result(i), p: plan(i) }));
  const done = Y.filter(x => settled(x.i, x.r)).sort((a, b) => b.r.date.localeCompare(a.r.date)), part = Y.filter(x => !settled(x.i, x.r) && x.r.sh > 0);
  const todo = Y.filter(x => !settled(x.i, x.r) && !['done', 'wait', 'list', 'held'].includes(phase(x.i))).sort((a, b) => (a.i.subEnd || '').localeCompare(b.i.subEnd || '')), going = Y.length - done.length - todo.length, H = A.filter(i => phase(i) === 'held').sort((a, b) => (a.listing || '').localeCompare(b.listing || ''));
  const C = [...done, ...part], sum = k => C.reduce((a, x) => a + x.r[k], 0), T = { sellAmt: sum('sellAmt'), gross: sum('gross'), sellCost: sum('sellCost'), fees: sum('fees'), interest: sum('interest'), net: sum('net') };
  const none = done.filter(x => !x.r.alloc).length, win = C.filter(x => x.r.net > 0).length, tint = todo.filter(x => !x.r.sh).reduce((a, x) => a + x.p.interest, 0);
  const M = [...Array(12)].map((_, m) => ({ label: m + 1 + '', ym: py + '-' + pad(m + 1), y: 0 })); for (const x of C) { const m = M.find(m => x.r.date.startsWith(m.ym)); if (m) m.y += x.r.net; }
  const by = {}; for (const x of C) { const b = mySubs(x.i).map(y => y.s.broker).find(Boolean) || '증권사 모름', o = by[b] ??= { n: 0, net: 0, sh: 0 }; o.n++; o.net += x.r.net; o.sh += x.r.alloc; }
  const lim = showN || 12, all = W === 'all', un = all ? '건' : '종목'; // 전체에서는 같은 종목도 계좌마다 1건
  const per = o => C.filter(x => ownOf(x.i) === o).reduce((a, x) => a + x.r.net, 0);
  el.innerHTML = `${years.length > 1 ? `<div class="chips">${years.map(y => `<button data-ipoy="${y}" aria-pressed="${y === py}">${y}년</button>`).join('')}</div>` : ''}
    ${all ? `<div class="whoSum">${OWNERS.map(([k, t]) => `<button type="button" class="card" data-ipowho="${k}"><small>${t}</small><b class="num ${pn(per(k))}">${per(k) < 0 ? '−' : ''}${won(Math.abs(per(k)))}원</b></button>`).join('')}</div>` : ''}
    ${card(`<span class="lab">${py}년 ${all ? '전체 ' : W === 'me' ? '' : OWN[W] + ' '}공모주 최종 수익</span><div class="fig num ${pn(T.net)}">${T.net < 0 ? '−' : ''}${won(Math.abs(T.net))}원</div>
      <div class="prog"><i style="width:${Y.length ? done.length / Y.length * 100 : 0}%"></i></div><p class="mut sm">청약 ${Y.length}${un} 중 ${done.length}${un} 정산 끝${going ? ` · ${going}${un} 진행 중` : ''}${todo.length ? ` · <b class="gold">${todo.length}${un}은 숫자가 필요해요</b>` : ''}</p>
      ${C.length ? breakdown(T) : ''}${C.length ? `<p class="mut sm">이익 ${win}${un} · 손실 ${C.filter(x => x.r.net < 0 && x.r.alloc).length}${un}${none ? ` · 미배정 ${none}${un}(이자만 나감)` : ''}</p>` : ''}
      ${tint ? `<p class="mut sm">숫자를 안 넣은 종목의 대출 이자 약 ${won(tint)}원은 아직 빠져 있어요.</p>` : ''}`, 'hero')}
    ${card(`<h2>캡처로 한 번에 정리하기</h2><p class="mut sm">증권사 앱의 청약 내역, 배정 결과, 매도 내역을 캡처해서 여러 장 올리세요. 종목마다 나눠서 넣고 이자까지 계산해요.${all ? ' 누구 계좌인지는 확인 화면에서 골라요.' : W === 'me' ? '' : ` ${OWN[W]} 계좌 기록으로 들어가요.`}</p><button class="pri wide" data-act="ipoCap">📷 ${py}년 내역 캡처 올리기</button>`)}
    ${H.length ? `<h3 class="isec">보유 중인 종목 <span>${H.length}</span></h3>${H.map(heldCard).join('')}` : ''}
    ${todo.length ? `<h3 class="isec">숫자가 필요한 종목 <span>${todo.length}</span></h3><div class="pair">${todo.slice(0, lim).map(({ i, r }) => `<div class="todo"><button class="grow" data-act="settleOpen" data-id="${esc(i.id)}"><b>${tagOf(i)}${esc(i.name)}</b><small>${dd(i.subEnd)} · ${mineTxt(i)}</small><small class="gold">${!allocKnown(i) ? '배정 주수와 판 가격' : r.sh ? `남은 ${won(r.held)}주의 판 가격` : '판 가격'}을 넣어 주세요</small></button><span class="two"><button data-act="hold" data-id="${esc(i.id)}">보유 중</button>${allocKnown(i) ? '' : `<button data-act="noAlloc" data-id="${esc(i.id)}">미배정</button>`}</span></div>`).join('')}</div>${todo.length > lim ? `<button class="wide" data-act="moreTodo">나머지 ${todo.length - lim}개 더 보기</button>` : ''}` : ''}
    ${C.length ? '<div class="pair">' + card(`<h2>월별 최종 수익</h2><div id="ipoBars" class="chart"></div>`) + card(`<h2>증권사별</h2><table class="tbl"><thead><tr><th>증권사</th><th>종목</th><th>배정</th><th>최종 수익</th></tr></thead><tbody>${Object.entries(by).sort((a, b) => b[1].net - a[1].net).map(([b, o]) => `<tr><td>${esc(b)}</td><td>${o.n}</td><td>${won(o.sh)}주</td><td class="${pn(o.net)}">${won(o.net)}원</td></tr>`).join('')}</tbody></table>`)
      + `</div><h3 class="isec">정산한 종목 <span>${C.length}</span></h3><p class="mut sm">종목을 누르면 이자와 판 가격을 고칠 수 있어요.</p><div class="pair">` + C.map(({ i, r, p }) => `<button class="item" data-act="settleOpen" data-id="${esc(i.id)}"><span class="t"><b>${tagOf(i)}${esc(i.name)}</b><small>${r.sh && !i.sellDate ? '판 날짜 모름' : dd(r.date)} · ${r.alloc ? `${won(r.alloc)}주 · 평균 ${won(r.sellAmt / r.sh)}원` : '미배정'} · 이자 ${p.days ? p.days + '일 ' : ''}${won(r.interest)}원${hasInt(i) ? '(직접 입력)' : ''}${r.held ? ` · ${won(r.held)}주 남음` : ''}</small><small>${mgrTxt(i)}</small></span><span class="a num ${pn(r.net)}">${won(r.net)}원</span></button>`).join('') + '</div>' : ''}
    <p class="mut sm">정산한 수익은 부수입${W === 'me' ? '' : all ? '의 각자 영역' : `의 「${OWN[W]}」 영역`}에도 자동으로 들어가요.</p>`;
  if (C.length) bars($('#ipoBars'), M.map(m => ({ label: m.label, y: m.y, title: m.ym })), { pos: '#00a888' });
}
/** 주인을 바꿔 저장하려는데 그 사람에게 같은 종목이 이미 있으면 알려 주고 막아요 */
function dupOf(d, o) {
  const w = ownOf(d); if (!o || w === ownOf(o)) return false;
  const x = IP(w).find(i => !i.virtual && i.id !== d.id && (d.feedId ? i.feedId === d.feedId : nk(i.name) === nk(d.name)));
  if (x) toast(`${OWN[w]} 계좌에 ${x.name} 기록이 이미 있어요. 그 기록을 고쳐 주세요`); return !!x;
}
/** 배정·매도만 간단히 넣는 창 */
function settleSheet(id, hold) {
  const o = byId(id); if (!o) return;
  const d = JSON.parse(JSON.stringify(o)); d.subs ||= []; if (!d.subs.length) d.subs.push({ broker: '' }); if (hold) d.holding = true;
  const rows = mySubs(d), n = v => v === '' || v == null ? '' : won(v);
  openSheet(`<h2>${esc(d.name)} 정산</h2><p class="mut sm">공모가 ${priceTxt(d)} · 청약 마감 ${dd(endOf(d))} · 환불 ${dd(d.refund)}<br>${mgrTxt(d)}</p>
    <div class="form">${select('owner', '누구 계좌', ownOf(d), OWNERS)}</div>
    ${d.price ? '' : `<div class="form">${moneyIn('price', '확정 공모가(원)', d.price)}</div>`}
    ${rows.map(({ s, k }) => `<div class="subrow"><label class="full">증권사<input list="brokerList" name="b${k}" value="${esc(s.broker || '')}" placeholder="증권사 이름"></label>
      <label>배정 주수<input name="a${k}" data-money inputmode="numeric" value="${n(s.alloc)}" placeholder="못 받았으면 0"></label><label>판 가격(평균)<input name="p${k}" data-money inputmode="numeric" value="${s.sell ? won(s.sell) : ''}"></label>
      <label>판 주수<input name="q${k}" data-money inputmode="numeric" value="${s.soldQty ? won(s.soldQty) : ''}" placeholder="전부"></label><label>매도 수수료·세금(원)<input name="c${k}" data-money inputmode="numeric" value="${n(s.sellCost)}" placeholder="자동 계산"></label>
      <label>청약 수수료(원)<input name="f${k}" data-money inputmode="numeric" value="${n(s.fee)}" placeholder="${won(bk(s.broker, ownOf(d))?.fee || 0)}"></label></div>`).join('')}${brokerDl()}
    <label class="chk hchk"><input type="checkbox" name="hold" ${d.holding ? 'checked' : ''}><b>아직 안 팔고 보유 중</b></label>
    <div class="form">${field('sellDate', '판 날짜', d.sellDate || '', 'date')}<label>이자(원) · 고칠 수 있어요<input name="int" data-money inputmode="numeric" value="${n(d.intActual)}"></label></div><p class="mut sm" id="stInt"></p>
    <div class="prev" id="stPrev"></div><div class="row"><button type="button" data-act="ipoCapFrom" data-id="${esc(id)}">📷 캡처로 채우기</button><button type="button" class="txt" data-act="ipoEdit" data-id="${esc(id)}">날짜·공모가 고치기</button></div>
    <div class="sact"><button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async () => {
      read(); if (dupOf(d, o)) return; if (d.holding && !allocKnown(d)) { toast('배정 주수를 넣어 주세요'); return; }
      const r = result(d, plan0(d)); if (d.holding && r.sh && !r.held) { toast('일부만 팔았으면 판 주수를 넣고, 다 팔았으면 보유 체크를 풀어 주세요'); return; }
      closeSheet(); await saveIpo(d, d.holding ? `${d.name}: 보유 중으로 저장했어요` : `${d.name} 저장했어요`);
    });
  const v = x => { const e = $(`#sForm [name="${x}"]`); return !e || e.value === '' ? '' : num(e.value); };
  function read() {
    d.owner = $('#sForm [name=owner]').value; if ($('#sForm [name=price]')) d.price = v('price') || d.price;
    for (const { s, k } of rows) { const sell = v('p' + k); s.broker = $(`#sForm [name="b${k}"]`).value.trim(); const al = v('a' + k); if (al !== s.alloc) delete s.allocGuess; s.alloc = al; if (sell !== (s.sell ? Math.round(s.sell) : '')) s.sell = sell; s.soldQty = v('q' + k); if (s.soldQty !== '') delete s.soldSeen; s.sellCost = v('c' + k); s.fee = v('f' + k); if (s.alloc === '' && s.sell) s.alloc = s.soldQty || ''; }
    d.sellDate = $('#sForm [name=sellDate]').value; d.intActual = v('int'); if ($('#sForm [name=hold]').checked) d.holding = true; else delete d.holding;
  }
  const show = () => { read(); const p = plan0(d), r = result(d, p); intHint($('#sForm [name=int]'), $('#stInt'), d, p); $('#stPrev').innerHTML = r.sh ? breakdown(r) : allocKnown(d) && !r.alloc ? `<p>미배정이라 ${dayTxt(p)} 이자 <b class="neg">−${won(r.interest)}원</b>${r.fees ? `과 수수료 −${won(r.fees)}원` : ''}만 나간 것으로 정리돼요.</p>` : d.holding && r.alloc ? `<p><b>${won(r.held)}주</b>를 보유 중으로 저장해요. 손익분기점은 <b class="gold">${won(Math.ceil(p.be))}원</b>이에요.</p>` : p.be ? `<p>손익분기점은 <b class="gold">${won(Math.ceil(p.be))}원</b>이에요. 판 가격을 넣으면 최종 수익이 나와요.</p>` : `<p class="mut">${dayTxt(p)} 이자는 ${won(p.interest)}원이에요. 배정 주수와 판 가격을 넣어 주세요.</p>`; };
  $('#sForm').oninput = show; show();
  $('#sForm [name=hold]').onchange = e => { // 판 주수가 배정보다 적게 읽힌 종목은 그만큼만 판 것으로 되돌려요
    if (e.target.checked) for (const { s, k } of rows) if (s.soldSeen) { const q = s.soldSeen, c = s.sellCost === '' || s.sellCost == null ? '' : Math.round(num(s.sellCost) * q / num(s.alloc)); $(`#sForm [name="q${k}"]`).value = won(q); $(`#sForm [name="c${k}"]`).value = c === '' ? '' : won(c); }
    show();
  };
  $('#stInt').onclick = e => { if (e.target.closest('button')) { $('#sForm [name=int]').value = ''; show(); } };
}
/** 이자 칸: 비어 있으면 자동 계산한 값을 흐리게 보여 주고, 직접 넣었으면 되돌리기 버튼을 붙여요 */
function intHint(inp, note, d, p) {
  const how = p.days && p.need ? `${man(p.need)}원을 ${p.days}일(${dd(p.from)} → ${dd(p.to)}) 빌린 금액${offRefund(d) === p.to ? '(환불일은 공식 일정)' : ''}` : ''; if (inp) inp.placeholder = `자동 ${won(p.autoInt)}`;
  if (note) note.innerHTML = p.noFund && !hasInt(d) ? `${OWN[ownOf(d)]} 돈으로 청약한 것으로 보고 이자는 0원이에요. 빌린 돈이면 이자 칸에 직접 넣거나, ⚙에서 ${OWN[ownOf(d)]} 자금을 정해 주세요.` : hasInt(d) ? `직접 넣은 이자로 계산해요. 자동 계산은 ${won(p.autoInt)}원${how ? `(${how})` : ''}이에요. <button type="button" class="txt">자동으로 되돌리기</button>` : how ? `자동 이자 ${won(p.autoInt)}원은 ${how}으로 계산했어요.${p.short > 0 ? ` <span class="gold">그때 쓸 수 있던 자금보다 ${man(p.short)}원이 많아 그만큼의 이자는 빠져 있어요.</span>` : ''} 다르면 이자 칸에 직접 넣어 주세요.` : `${p.days ? '청약 주수를' : '청약 마감일을'} 넣으면 이자가 바로 계산돼요.`;
}
const brokerDl = () => `<datalist id="brokerList">${[...new Set([...db.all('brokers').map(b => b.name), ...DEF_BROKERS])].map(b => `<option value="${esc(b)}">`).join('')}</datalist>`;

/* ---------- 설정 (자금·대출, 증권사 등급, 알림, 계산 기준) ---------- */
function rSet(el) {
  el.innerHTML = '<div id="sPush"></div><div id="sFunds"></div><div id="sBrk"></div>';
  $('#sPush').innerHTML = pushCard(); rFunds($('#sFunds')); rBrokers($('#sBrk'));
}
function rFunds(el) {
  const own = curOwn(), pool = poolOf(own), S = SET(), L = loans(pool), lim = L.reduce((s, l) => s + limOf(l), 0), used = L.reduce((s, l) => s + (l.used || 0), 0), av = roomOn(pool, today());
  const flex = L.filter(l => mrate(l) > 0), fl = flex.reduce((s, l) => s + availOf(l), 0), w = fl ? flex.reduce((s, l) => s + availOf(l) * mrate(l), 0) / fl : 0;
  const src = own === 'me' ? '' : card(`<h2>${OWN[own]} 청약은 누구 돈으로 하나요?</h2><div class="seg" role="group">${[[own, `${OWN[own]} 돈`], ['me', '내 자금을 빌려서']].map(([k, t]) => `<button type="button" data-ipopool="${k}" aria-pressed="${pool === k}">${t}</button>`).join('')}</div>
    <p class="mut sm" style="margin-bottom:0">${pool === 'me' ? `내 대출·현금에서 빌린 것으로 보고 이자를 ${OWN[own]} 수익에서 빼요. 내 청약과 기간이 겹치면 남은 한도도 함께 계산해요.` : L.length ? `아래 ${OWN[own]} 자금으로 이자를 계산해요.` : `이자 없이 계산해요. ${OWN[own]} 이름으로 대출을 쓰면 아래에 넣어 주세요.`}</p>`);
  el.innerHTML = src + `<div class="kpis">${kpi('지금 더 쓸 수 있는 돈', man(av) + '원', '', 'gold')}${kpi('총 한도', man(lim) + '원', `다른 용도 사용 ${man(used)}`)}${kpi('1억을 하루 쓰면', won(1e8 * w / 100 / 365) + '원', `가중평균 연 ${w.toFixed(2)}%`)}</div>
  ${card(`<div class="chead"><h2>${pool === 'me' ? own === 'me' ? '' : '내 ' : OWN[own] + ' '}대출·현금</h2>${pool === own ? '<button data-act="loanNew">+ 자금원</button>' : ''}</div><p class="mut sm">청약과 이벤트에 쓸 돈은 이율이 낮은 곳부터 한도까지 채워 계산해요. '고정(이미 인출)'은 추가 비용 0원으로 봅니다.</p>
    ${loanRows(pool) || '<div class="none">대출·현금을 등록하면 가용 청약자금과 이자가 계산돼요.</div>'}`)}
  ${card(`<h2>계산 기준${own === 'me' ? '' : ' (모두 공통)'}</h2><form class="form" id="ipoSet">
    <label>기본 증거금률(%)<input name="margin" inputmode="decimal" value="${S.margin}"></label><label>증권거래세(%)<input name="tax" inputmode="decimal" value="${S.tax}"></label>
    <label>매도 수수료(%)<input name="sellFee" inputmode="decimal" value="${S.sellFee}"></label><label>환불일 = 마감 + (영업일)<input name="refundDays" inputmode="numeric" value="${S.refundDays}"></label>
    <label class="full">휴장일 (공휴일·대체공휴일·연말 휴장, 한 줄에 하나)<textarea name="hol">${esc(S.hol.split(/[\s,]+/).filter(Boolean).join('\n'))}</textarea></label>
    <div class="row"><button class="pri">저장</button></div></form><p class="mut sm">거래세와 수수료는 매년 바뀔 수 있으니 증권사 고지를 확인해 고쳐 주세요.</p>`)}`;
}

function rBrokers(el) {
  const own = curOwn(), B = db.all('brokers').filter(b => ownOf(b) === own).sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  el.innerHTML = card(`<div class="chead"><h2>${own === 'me' ? '' : OWN[own] + ' '}증권사·등급</h2><button data-act="brokerNew">+ 증권사</button></div><p class="mut sm">'등급 배수'는 일반 고객 최고청약한도 대비 ${my(own)} 한도(예: 우대 200%)예요. 한 번 넣어 두면 청약하는 날 ${my(own)} 최대 주수가 바로 나와요.</p>
    ${B.map(b => `<button class="item" data-act="brokerEdit" data-id="${esc(b.id)}"><span class="t"><b>${esc(b.name)}</b><small>${esc(b.grade || '일반')}${b.memo ? ' · ' + esc(b.memo) : ''}</small></span><span class="a num">${b.mult || 100}%<small>수수료 ${won(b.fee)}원</small></span></button>`).join('') || `<div class="empty"><p class="mut">자주 나오는 증권사 ${DEF_BROKERS.length}곳을 한 번에 넣고 등급만 고칠 수 있어요.</p><button class="pri" data-act="defBrokers">기본 증권사 넣기</button></div>`}`);
}


/* ---------- 편집 시트 ---------- */
function editIpo(id) {
  const o = byId(id);
  draft = JSON.parse(JSON.stringify(o || { id: uid(), ...ownTag(curOwn()), status: '관심', market: '코스닥', subs: [], createdAt: Date.now() }));
  const d = draft, isNew = !o, S = SET();
  const f = (k, l, t = 'text', x = '') => `<label>${l}<input data-k="${k}" ${t === 'num' ? 'inputmode="decimal" data-n' : `type="${t}"`} value="${esc(d[k] ?? '')}" ${x}></label>`;
  openSheet(`<h2>${isNew ? '종목 추가' : esc(d.name)}</h2>
    ${d.feed ? `<p class="note">공개 일정(공모가·날짜·경쟁률)은 Claude가 찾아서 갱신해요.${d.feed.note ? '<br>' + esc(d.feed.note) : ''}${(d.feed.sources || []).filter(u => /^https:\/\//.test(u)).slice(0, 3).map((u, k) => ` <a href="${esc(u)}" target="_blank" rel="noopener">출처${k + 1}</a>`).join('')}</p>` : ''}
    ${isNew ? '' : `<div class="row" style="margin-top:0"><button type="button" data-act="ipoCapFrom" data-id="${esc(d.id)}">📷 캡처로 채우기</button></div>`}
    <div class="form">
      ${f('name', '종목명')}<label>누구 계좌<select data-k="owner">${OWNERS.map(([k, t]) => `<option value="${k}"${k === ownOf(d) ? ' selected' : ''}>${t}</option>`).join('')}</select></label><label>시장<select data-k="market">${['코스닥', '코스피', '코넥스'].map(x => `<option${x === d.market ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>상태<select data-k="status">${Object.keys(STAT).map(x => `<option${x === d.status ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      ${f('bandLo', '희망밴드 하단(원)', 'num')}${f('bandHi', '희망밴드 상단(원)', 'num')}${f('price', '확정 공모가(원)', 'num')}
      ${f('subStart', '청약 시작', 'date')}${f('subEnd', '청약 마감', 'date')}${f('refund', `환불일 (자동: 마감+${S.refundDays}영업일)`, 'date')}
      ${f('listing', '상장일', 'date')}${f('instComp', '기관경쟁률(:1)', 'num')}${f('lockup', '의무보유확약(%)', 'num')}
      ${f('margin', '증거금률(%)', 'num', `placeholder="${marginOf(d)}"`)}${f('intActual', '이자(원, 비우면 자동)', 'num')}${f('sellDate', '매도일', 'date')}
      <label class="full">분석 메모<textarea data-k="memo">${esc(d.memo || '')}</textarea></label>
    </div>
    <h3 style="margin-top:16px">주관사별 청약</h3><div id="subRows"></div><button type="button" class="txt" data-act="subAdd">+ 증권사 추가</button>
    <div class="prev" id="ipoPrev"></div>
    <div class="sact">${isNew || d.virtual ? '' : `<button type="button" class="dan" data-act="ipoDel">삭제</button>`}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async () => {
      readForm(); if (!draft.name) return toast('종목명을 넣어 주세요'); if (dupOf(draft, o)) return;
      draft.refundSet = !!(draft.refund && draft.refundAuto && draft.refund !== draft.refundAuto);
      if (!draft.refundSet && draft.refundAuto) draft.refund = draft.refundAuto;
      const n = draft; draft = null; closeSheet(); if (n.virtual && n.status === '관심' && n.subs.some(s => known(s) || num(s.dep) > 0)) n.status = '청약완료'; await saveIpo(n); toast('저장했어요');
    });
  drawSubs(); preview();
  $('#sForm').oninput = e => { if (e.target.closest('[data-k],[data-s]')) { readForm(e.target); preview(); } };
}
function drawSubs() {
  const own = ownOf(draft), pr = priceOf(draft), mg = marginOf(draft) / 100;
  $('#subRows').innerHTML = (draft.subs || []).map((s, k) => `<div class="subrow">
    <span class="grp">청약 ${s.base && pr ? `<span class="mut">· 일반 최고 ${won(s.base)}주 = ${man(s.base * pr)}원, 증거금 ${man(s.base * pr * mg)}원</span>` : ''}</span>
    <label>증권사<input list="brokerList" data-s="${k}:broker" value="${esc(s.broker || '')}"></label>
    <label>일반 최고주수<input inputmode="numeric" data-s="${k}:base" value="${esc(s.base ?? '')}"></label>
    <label>청약 주수 <small id="mm-${k}" class="mut">${myMax(s, own) ? '최고 ' + won(myMax(s, own)) : ''}</small><input inputmode="numeric" data-s="${k}:shares" value="${esc(s.shares ?? '')}"></label>
    <label>증거금(원)<input inputmode="numeric" data-s="${k}:dep" value="${esc(s.dep ?? '')}" placeholder="자동"></label>
    <label>청약 수수료(원)<input inputmode="numeric" data-s="${k}:fee" value="${esc(s.fee ?? '')}" placeholder="${won(bk(s.broker, own)?.fee || 0)}"></label>
    <label>균등 예상<input inputmode="numeric" data-s="${k}:eq" value="${esc(s.eq ?? '')}"></label>
    <label>비례 예상<input inputmode="numeric" data-s="${k}:prop" value="${esc(s.prop ?? '')}"></label>
    <span class="grp">배정·매도</span>
    <label>배정 주수<input inputmode="numeric" data-s="${k}:alloc" value="${esc(s.alloc ?? '')}"></label>
    <label>매도가(평균)<input inputmode="numeric" data-s="${k}:sell" value="${esc(s.sell ?? '')}"></label>
    <label>판 주수<input inputmode="numeric" data-s="${k}:soldQty" value="${esc(s.soldQty ?? '')}" placeholder="전부"></label>
    <label>매도 세금·수수료(원)<input inputmode="numeric" data-s="${k}:sellCost" value="${esc(s.sellCost ?? '')}" placeholder="자동"></label>
    <button type="button" class="txt dan" data-act="subRm" data-k="${k}">빼기</button></div>`).join('') || '<div class="none">주관사를 추가하세요.</div>'
    + brokerDl();
}
function readForm(changed) {
  fresh();
  for (const el of $$('#sForm :is(input,select,textarea)[data-k]')) { const k = el.dataset.k; draft[k] = el.hasAttribute('data-n') ? (el.value === '' ? '' : num(el.value)) : el.value; }
  for (const el of $$('#sForm [data-s]')) { const [k, f] = el.dataset.s.split(':'); const s = draft.subs[k]; const prevMax = myMax(s, ownOf(draft)); s[f] = f === 'broker' ? el.value : (el.value === '' ? '' : num(el.value));
    if ((f === 'base' || f === 'broker') && el === changed) { const mm = myMax(s, ownOf(draft)); const c = $('#mm-' + k); if (c) c.textContent = mm ? '최고 ' + won(mm) : ''; const sh = $(`[data-s="${k}:shares"]`); if (sh && (sh.value === '' || +sh.value === prevMax)) { sh.value = mm || ''; s.shares = mm || ''; } } }
  if (changed?.dataset.k === 'owner') { if (draft.virtual) for (const s of draft.subs) s.shares = myMax(s, ownOf(draft)) || ''; drawSubs(); } // 등급은 사람마다 달라요
  draft.refundAuto = calcRefund(draft);
}
function preview() {
  const el = $('#ipoPrev'); if (!el) return; const p = plan(draft), r = result(draft);
  el.innerHTML = `<div class="facts"><div><span>필요 증거금</span><b>${won(p.need)}원</b></div><div><span>대출 기간</span><b>${p.days}일</b><span>${dd(p.from)} → ${dd(p.to)}</span></div><div><span>예상 이자${p.days ? ` ${p.days}일` : ''}</span><b>${won(p.interest)}원</b></div>
    <div><span>청약 수수료</span><b>${won(p.fees)}원</b></div><div><span>배정</span><b>${p.got ? won(p.got) + '주' : '아직'}</b><span>${p.got ? '' : '예상 ' + won(p.exp) + '주'}</span></div><div><span>손익분기 매도가</span><b>${p.be ? won(p.be) + '원' : '—'}</b><span>${p.be ? '공모가 대비 +' + p.beRate.toFixed(1) + '%' : '배정 주수를 넣으면 계산돼요'}</span></div>
    ${r.sh ? `<div><span>배정</span><b>${won(r.sh)}주</b></div><div><span>세후 차익</span><b>${won(r.gross)}원</b></div><div><span>순수익</span><b class="${pn(r.net)}">${won(r.net)}원</b></div>` : ''}</div>
    ${p.alloc.length ? `<h3 class="sub">증거금 계획 · 어디서 빌리고 이자는 얼마</h3><div class="tblw"><table class="tbl"><thead><tr><th>자금원</th><th>빌릴 돈</th><th>연 이자</th><th>기간</th><th>이자</th></tr></thead><tbody>${p.alloc.map(a => `<tr><td>${esc(a.l.name)}</td><td>${man(a.amt)}</td><td>${mrate(a.l) ? mrate(a.l) + '%' : '없음'}</td><td>${p.days}일</td><td>${won(a.int)}원</td></tr>`).join('')}</tbody><tfoot><tr><td>합계</td><td>${man(p.need - p.short)}</td><td></td><td>${dd(p.from)}→${dd(p.to)}</td><td>${won(p.interest)}원</td></tr></tfoot></table></div>` : p.need ? '<p class="mut sm">자금·대출 탭에 대출이나 현금을 등록하면 어디서 얼마 빌릴지, 이자가 얼마인지 계산해 드려요.</p>' : ''}
    ${p.be ? `<p class="sm">배정 ${won(p.got)}주 기준, 공모가 ${won(p.p)}원에 이자·수수료·세금을 더하면 <b>${won(p.be)}원 이상</b>에 팔아야 이익이에요 (<b>+${p.beRate.toFixed(1)}%</b> 이상 상승).</p>` : ''}
    ${r.held ? `<p class="sm">아직 팔지 않은 주식 <b>${won(r.held)}주</b>는 '보유 중'으로 보여요.</p>` : ''}${p.short > 0 ? `<p class="neg sm">가용 자금보다 ${won(p.short)}원 많아요.</p>` : ''}`;
}
function loanSheet(id, own) {
  const o = db.get('loans', id), d = o || { id: uid(), ...ownTag(own || curOwn()), kind: '마이너스', mode: 'flex', order: db.all('loans').length };
  openSheet(`<h2>${o ? esc(o.name) : '대출·현금 넣기'}</h2><div class="form">
    ${field('name', '이름', d.name, 'text', 'placeholder="예: KB 마이너스 통장"')}${select('kind', '종류', d.kind, KINDS)}
    ${select('mode', '이자 방식', d.mode, [['flex', '쓴 만큼(마이너스형)'], ['fixed', '고정(이미 인출)']])}${field('rate', '연 이자율(%)', d.rate, 'text', 'inputmode="decimal"')}
    ${moneyIn('limit', '한도 / 보유 현금(원)', d.limit)}${moneyIn('used', '다른 용도로 사용 중(원)', d.used)}
    <div data-sec>${moneyIn('val', '증권담보: 평가금액(원)', d.val)}</div><div data-sec>${field('ltv', '증권담보: 담보인정비율(%)', d.ltv, 'text', 'inputmode="decimal"')}</div><div data-sec>${moneyIn('cap', '증권담보: 최대 한도(원)', d.cap)}</div></div>
    <p class="mut sm">한도에는 받을 수 있는 전체 금액을 넣어 주세요. 이벤트와 공모주에 쓰는 돈은 앱이 알아서 빼니 '다른 용도'에는 그 밖에 쓰는 돈만 넣으면 돼요.<span data-sec> 증권담보는 평가금액×담보인정비율로 한도를 계산해요.</span></p>${sheetActions(!!o, 'loanDel', d.id)}`,
    async fd => {
      const n = { ...d, name: String(fd.get('name')).trim(), kind: fd.get('kind'), mode: fd.get('mode'), rate: num(fd.get('rate')), limit: num(fd.get('limit')), used: num(fd.get('used')), val: num(fd.get('val')), ltv: num(fd.get('ltv')), cap: num(fd.get('cap')) };
      if (!n.name) return toast('이름을 넣어 주세요'); if (!limOf(n)) return toast('한도를 넣어 주세요'); if (n.kind !== '현금' && !n.rate) return toast('연 이자율을 넣어 주세요'); if (n.kind === '현금') { n.rate = 0; n.mode = 'flex'; } if (n.kind === '증권담보' && n.val) n.updatedAt = today();
      closeSheet(); await db.put('loans', n); toast('저장했어요');
    });
  const f = $('#sForm'), sec = () => f.querySelectorAll('[data-sec]').forEach(x => { x.hidden = f.elements.kind.value !== '증권담보'; }); f.oninput = sec; sec();
}
function brokerSheet(id) {
  const o = db.get('brokers', id), d = o || { id: uid(), ...ownTag(curOwn()), mult: 100, fee: 2000 };
  openSheet(`<h2>${o ? esc(o.name) : '증권사 추가'}</h2><div class="form">${field('name', '증권사', d.name)}${field('grade', '내 등급', d.grade, 'text', 'placeholder="일반"')}${field('mult', '등급 배수(%)', d.mult, 'text', 'inputmode="numeric"')}${moneyIn('fee', '청약 수수료(원)', d.fee)}<label class="full">메모<textarea name="memo">${esc(d.memo || '')}</textarea></label></div>${sheetActions(!!o, 'brokerDel', d.id)}`,
    async fd => { const n = { ...d, name: String(fd.get('name')).trim(), grade: fd.get('grade'), mult: num(fd.get('mult')) || 100, fee: num(fd.get('fee')), memo: fd.get('memo') }; if (!n.name) return toast('증권사 이름을 넣어 주세요'); closeSheet(); await db.put('brokers', n); toast('저장했어요'); });
}

/* ---------- 상장일 아침 8시 폰 알림 (웹 푸시) ----------
   이 앱이 만든 알림 열쇠와 폰 주소를 내 settings/push 에 저장하고, 예약 작업(tools/ipopush.py)이 그 주소로 알림을 보내요. */
const OWNER = 'UWcK5RMnfTQnPYfxHeMhQjqJiNB2'; // 예약 작업이 읽을 수 있는 계정 (firestore.rules 의 ownerUid)
const canPush = () => 'PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window && db.provider() === 'Firebase' && db.fbUser()?.uid === OWNER;
const devId = () => { let d = localStorage.getItem('pushDev'); if (!d) localStorage.setItem('pushDev', d = uid()); return d; };
const pushOn = () => canPush() && Notification.permission === 'granted' && !!db.get('settings', 'push')?.subs?.[devId()];
const pushBanner = () => !canPush() || pushOn() || localStorage.getItem('pushLater') ? '' : card(`<div class="chead" style="margin:0"><div class="grow"><b>상장일 아침 8시에 알려 드릴까요?</b><br><small class="mut">손익분기점과 예상 수익을 폰 알림으로 보내요.</small></div><div class="row tight"><button class="pri" data-act="pushOn">알림 받기</button><button class="txt" data-act="pushLater">나중에</button></div></div>`, 'warn');
const pushCard = () => card(`<div class="chead" style="margin:0"><div class="grow"><h2>상장일 아침 8시 알림</h2><small class="mut">${!canPush() ? '이 계정이나 브라우저에서는 알림을 쓸 수 없어요.' : pushOn() ? '이 기기에서 받고 있어요.' : '손익분기점과 예상 수익을 폰 알림으로 보내요.'}</small></div>${canPush() ? pushOn() ? '<button data-act="pushOff">끄기</button>' : '<button class="pri" data-act="pushOn">알림 받기</button>' : ''}</div>`);
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') { toast('폰 설정에서 이 앱의 알림을 허용해 주세요'); return; }
  let s = db.get('settings', 'push') || { id: 'push' };
  if (!s.pub || !s.key) {
    const k = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    s = { id: 'push', pub: b64u(await crypto.subtle.exportKey('raw', k.publicKey)), key: (await crypto.subtle.exportKey('jwk', k.privateKey)).d, subs: {} };
  }
  const reg = await navigator.serviceWorker.ready; await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(s.pub) });
  await db.put('settings', { ...s, subs: { ...s.subs, [devId()]: JSON.parse(JSON.stringify(sub)) } });
  reg.showNotification('굴려굴려 공모주', { body: '알림이 켜졌어요. 상장일과 이벤트 할 일을 아침에 알려 드릴게요.', icon: 'icon-192.png', tag: 'ipo' }); rerender();
}
async function disablePush() {
  const s = db.get('settings', 'push'); if (!s) return; const subs = { ...s.subs }; delete subs[devId()];
  try { await (await (await navigator.serviceWorker.ready).pushManager.getSubscription())?.unsubscribe(); } catch { }
  await db.put('settings', { ...s, subs }); toast('알림을 껐어요'); rerender();
}
/** 알림에 쓸 내 상장 예정 종목 요약 (손익분기 등은 앱이 계산해서 settings/ipoNext 에 올려 둬요) */
let nxT; function publishNext() {
  if (db.storeMode() !== 'cloud' || !canPush() || !db.get('settings', 'push')) return;
  const td = today(), items = OIDS.flatMap(o => IP(o)).filter(i => isApplied(i) && i.listing >= td && i.listing <= addDays(td, 30) && !settled(i)).map(i => { const p = plan(i), r = result(i); return { id: i.feedId || i.id, ...(ownOf(i) === 'me' ? {} : { who: OWN[ownOf(i)] }), name: i.name, listing: i.listing, price: p.p, alloc: allocKnown(i) ? r.alloc : null, be: Math.ceil(p.be) || 0, cost: Math.round(p.cost), broker: mySubs(i).map(x => x.s.broker).filter(Boolean).join(', ') }; }).sort((a, b) => (a.listing + a.id + (a.who || '')).localeCompare(b.listing + b.id + (b.who || '')));
  const S = SET(), n = { id: 'ipoNext', rate: S.tax + S.sellFee, items }, o = db.get('settings', 'ipoNext');
  const key = x => JSON.stringify([x?.rate, (x?.items || []).map(i => ['id', 'name', 'listing', 'price', 'alloc', 'be', 'cost', 'broker', 'who'].map(k => i[k] ?? null))]);
  if (key(o) !== key(n)) db.put('settings', n);
}
db.onChange(n => { if (['ipos', 'ipoFeed', 'loans', 'brokers', 'settings'].includes(n)) { clearTimeout(nxT); nxT = setTimeout(publishNext, 4000); } });

/* ---------- 캡처: 클로드가 읽은 값(takeClaude) 또는 기기 안 글자 읽기 → 확인 화면 → 저장 ---------- */
const CAP_KEY = 'ipoCapFor';
function openCap(id) {
  try { localStorage.setItem(CAP_KEY, JSON.stringify({ id: id || '', who: id ? ownOf(byId(id)) : curOwn(), at: Date.now() })); } catch { } // 사진을 읽고 돌아왔을 때 누구의 어느 종목인지
  if (cc.on()) { cc.openCapture('ipo'); return; }
  let inp = $('#ipoCapFile');
  if (!inp) { inp = document.createElement('input'); Object.assign(inp, { type: 'file', accept: 'image/*', multiple: true, id: 'ipoCapFile', hidden: true }); document.body.appendChild(inp); inp.addEventListener('change', onFiles); }
  inp.value = ''; inp.click();
}
async function onFiles(e) {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  const cut = await cropImages(files); if (!cut) return;
  let texts; try { texts = await readTexts(cut, m => toast(String(m).replace(/<[^>]+>/g, ''))); } catch (err) { console.error(err); toast('글자 읽기를 준비하지 못했어요. 인터넷 연결을 확인해 주세요'); return; }
  const L = texts.map(t => { const g = parseIpo(t); return { ...g, stock: stockOf([t], IP())?.name || '' }; }).filter(g => g.stage);
  if (!L.length) { toast('청약·배정·매도 내용을 찾지 못했어요. 숫자가 있는 부분만 잘라서 다시 올려 주세요'); return; }
  takeClaude(L);
}
const STAGE = { sub: '청약', alloc: '배정', sell: '매도' };
// 이름 비교: 영문 글자는 한글 소리로 (HL지노믹스 = 에이치엘지노믹스, NH스팩33호 = 엔에이치기업인수목적33호)
const ABC = { a: '에이', b: '비', c: '씨', d: '디', e: '이', f: '에프', g: '지', h: '에이치', i: '아이', j: '제이', k: '케이', l: '엘', m: '엠', n: '엔', o: '오', p: '피', q: '큐', r: '알', s: '에스', t: '티', u: '유', v: '브이', w: '더블유', x: '엑스', y: '와이', z: '제트' };
function nk(name) {
  const k = nmK(String(name || '').replace(/(기업인수목적|스팩|SPAC)/gi, '스팩').replace(/[….]+$/, '')).replace(/[a-z]/g, c => ABC[c]).replace(/제(?=\d)|(?<=\d)호|일반$/g, '');
  if (!k.includes('스팩')) return k;
  return '스팩' + (k.match(/\d+/)?.[0] || '') + k.replace(/스팩|\d+|증권|투자|금융|밸런스|플러스|비전|드림|주식회사/g, ''); // 스팩은 증권사 + 번호로
}
const near1 = (a, b) => { // 한 글자만 다름
  if (Math.abs(a.length - b.length) > 1) return false; let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
};
function findStock(name, w) {
  const k = nk(name); if (k.length < 2) return null;
  const L = IP(w).map(i => ({ i, k: nk(i.name) })), pick = a => a.sort((x, y) => (isApplied(y.i) - isApplied(x.i)) || x.k.length - y.k.length)[0]?.i || null, t = L.filter(x => !/\d/.test(x.k) && !/\d/.test(k));
  const part = x => { const [a, b] = x.k.length < k.length ? [x.k, k] : [k, x.k]; return (a.length >= 4 && b.startsWith(a)) || (a.length >= 3 && a.length >= b.length * .6 && b.includes(a)); };
  return pick(L.filter(x => x.k === k)) || pick(t.filter(part)) || pick(t.filter(x => k.length >= 5 && near1(x.k, k)));
}
const r2 = n => Math.round(n * 100) / 100;
/** 환불금액에서 공모가 찾기: 환불금 = 증거금(청약 주수 × 공모가 × 증거금률) − 배정 주수 × 공모가 */
function refundPrice(d, g) { const n = num(g.shares) * marginOf(d) / 100 - num(g.alloc), p = g.refundAmt && g.alloc != null && n > 0 ? g.refundAmt / n : 0; return p >= 500 && p % 10 === 0 ? p : 0; }
/** 읽은 한 건을 종목에 반영 (저장은 따로) */
function applyRec(d, g) {
  d.subs ||= []; const br = g.broker ? normB(g.broker) : '';
  let s = br && d.subs.find(x => normB(x.broker) === br);
  if (!s) { const m = mySubs(d).map(x => x.s); s = br ? m.find(x => !x.broker) : m[0]; }
  if (!s) d.subs.push(s = { broker: br });
  if (br) s.broker = br;
  if (g.stage === 'sub') {
    if (!d.price && g.amount && g.shares) d.price = Math.round(g.amount / g.shares);
    const p = priceOf(d), sh = g.shares || (g.amount && p ? Math.round(g.amount / p) : 0);
    if (d.virtual) for (const x of d.subs) if (x !== s) x.shares = ''; // 다른 증권사는 청약 안 한 것으로
    if (sh) s.shares = sh; if (g.dep) s.dep = g.dep; else if (sh && p) s.dep = '';
    if (!endOf(d) && g.date) d.subStart = d.subEnd = g.date;
  }
  if (g.fee != null && g.stage !== 'sell') s.fee = g.fee;
  if (g.stage === 'alloc') { if (g.shares) { s.shares = g.shares; s.dep = g.dep || ''; } else if (g.dep) s.dep = g.dep; /* 배정 화면에 실제 청약 주수가 보이면 예상으로 적어 둔 값 대신 써요 */ if (g.alloc != null) { s.alloc = g.alloc; delete s.allocGuess; } if (!d.price && g.allocAmt && g.alloc) d.price = Math.round(g.allocAmt / g.alloc); if (!d.price) d.price = refundPrice(d, g) || d.price; if (!endOf(d)) { const e = g.subDate || (g.date && (g.shares ? g.date : bizBack(g.date, SET().refundDays ?? 2))); if (e) d.subStart = d.subEnd = e; } /* 청약 주수가 함께 보이는 화면의 날짜는 청약일, 배정만 보이면 배정(환불)일 */ if (!d.listing && g.listDate) d.listing = g.listDate; }
  if (g.refundDate && !(endOf(d) && g.refundDate <= endOf(d))) { d.refund = g.refundDate; d.refundSet = g.refundDate !== calcRefund(d); }
  if (g.stage === 'sell') {
    if (!d.price && g.buyPrice) d.price = Math.round(g.buyPrice); // 공모주의 매입 단가 = 공모가
    let q = g.sellQty || num(s.alloc); const p = priceOf(d); let amt = g.sellAmt || (g.sellPrice && q ? g.sellPrice * q : 0);
    let cost = g.sellFee != null || g.sellTax != null ? num(g.sellFee) + num(g.sellTax) : g.sellCost || null;
    if (!amt && g.profit != null && q && p) { amt = q * p + g.profit; cost = 0; } // 손익만 보이는 화면: 증권사가 이미 비용을 뺀 금액
    if (cost == null && amt && g.profit != null && p) { const c = amt - q * p - g.profit; if (c >= 0 && c < amt * .02) cost = Math.round(c); }
    if (amt && q) {
      const sure = known(s) && num(s.alloc) > 0 && !s.allocGuess, a = num(s.alloc), pq = s.sell ? num(s.soldSeen) || num(s.soldQty) || a : 0, same = pq === q && Math.abs(num(s.sell) * pq - amt) < amt * .015;
      const left = n => { const A = num(s.alloc); if (d.holding && n < A) { s.soldQty = n; delete s.soldSeen; return; } s.soldQty = ''; delete s.soldSeen; if (n < A) { s.soldSeen = n; if (s.sellCost !== '') s.sellCost = Math.round(s.sellCost * A / n); } }; // 일부만 보여도 같은 값에 모두 판 것으로
      if (sure && q > a) { amt = amt * a / q; if (cost != null) cost = Math.round(cost * a / q); q = a; } // 배정보다 많이 판 것은 장에서 산 주식이 섞인 것: 배정 주수만큼만
      if (pq && !same && (!sure || pq + q <= a)) { // 나눠 판 것은 합쳐서 평균
        const T = (SET().tax + SET().sellFee) / 100, pa = pq * num(s.sell), pc = s.sellCost !== '' && s.sellCost != null ? num(s.sellCost) * (s.soldSeen && a ? pq / a : 1) : null, n = pq + q;
        s.sellCost = pc == null && cost == null ? '' : Math.round((pc ?? pa * T) + (cost ?? amt * T)); s.sell = r2((pa + amt) / n); if (!sure) { s.alloc = n; s.allocGuess = true; } left(n);
      } else { s.sell = r2(amt / q); s.sellCost = cost ?? (same ? s.sellCost ?? '' : ''); if (!sure) { s.alloc = q; s.allocGuess = true; } left(q); }
      if (g.date && (same || !d.sellDate || g.date > d.sellDate)) d.sellDate = g.date;
      if (!d.sellDate && g.periodFrom) d.sellFrom = g.periodFrom; // 판 날짜가 없는 화면: 조회 기간으로 연도만 가려요
    }
  }
  if (['관심', '청약예정', '포기'].includes(d.status)) d.status = '청약완료';
  if (!d.refundSet && calcRefund(d)) d.refund = calcRefund(d);
}
/** 한 종목을 여러 번 나눠 판 줄들은 증권사별로 합쳐요 (같은 매도를 체결·손익 두 화면으로 찍은 경우는 하나만) */
function joinSells(L, d) {
  const out = L.filter(r => r.stage !== 'sell'), by = {}; for (const r of L) if (r.stage === 'sell') (by[r.broker ? normB(r.broker) : ''] ??= []).push(r);
  for (const [b, R] of Object.entries(by)) {
    const amt = r => r.sellAmt || (r.sellPrice || 0) * (r.sellQty || 0), sub = d.subs?.find(s => !b || normB(s.broker) === b);
    const a = num((L.find(r => r.stage === 'alloc' && (!b || !r.broker || normB(r.broker) === b)) || {}).alloc) || (sub?.allocGuess ? 0 : num(sub?.alloc)), tot = l => l.reduce((x, r) => x + (r.sellQty || 0), 0);
    // 같은 매도를 체결 화면과 손익 화면으로 두 번 찍은 것은 하나로 (배정 주수 안에서 나눠 판 것이면 그대로 더해요)
    let ok = []; for (const r of R) {
      const x = a && tot(R) <= a ? null : ok.find(o => (!o.sellQty || !r.sellQty || o.sellQty === r.sellQty) && (!o.date || !r.date || o.date === r.date) && (!amt(o) || !amt(r) || Math.abs(amt(o) / amt(r) - 1) < .015));
      if (x) { for (const k in r) if (x[k] == null || x[k] === '') x[k] = r[k]; } else ok.push({ ...r });
    }
    if (ok.length === 1) { out.push(ok[0]); continue; }
    ok = ok.filter(r => r.sellQty && (amt(r) || r.profit != null)); if (!ok.length) { out.push(R[0]); continue; }
    if (!ok.every(amt)) { const p = priceOf(d); for (const r of ok) if (!amt(r) && p) { r.sellAmt = r.sellQty * p + r.profit; r.sellCost = 0; } ok = ok.filter(amt); if (!ok.length) { out.push(R[0]); continue; } }
    const q = tot(ok), buyPrice = ok.find(r => r.buyPrice)?.buyPrice;
    const t = ok.reduce((x, r) => x + amt(r), 0), T = (SET().tax + SET().sellFee) / 100;
    out.push({ stage: 'sell', broker: b, date: ok.map(r => r.date || '').sort().pop() || undefined, sellQty: q, sellAmt: t, sellPrice: r2(t / q), buyPrice, ...(ok.some(r => r.sellCost != null) ? { sellCost: Math.round(ok.reduce((x, r) => x + (r.sellCost ?? amt(r) * T), 0)) } : ok.every(r => r.profit != null) ? { profit: ok.reduce((x, r) => x + r.profit, 0) } : {}) });
  }
  return out;
}
const RF = { sub: [['shares', '청약 주수'], ['dep', '증거금'], ['fee', '청약 수수료']], alloc: [['alloc', '배정 주수'], ['shares', '청약 주수'], ['dep', '증거금'], ['fee', '청약 수수료']], sell: [['sellQty', '판 주수'], ['sellPrice', '판 가격'], ['sellCost', '수수료·세금']] };
/** 공모주로 받은 주식을 판 것이 아니면 이유를 돌려줘요 (일반 주식 매매는 여기서 빼요) */
/** 빠진 숫자 유추: 공모가(내 기록 → 상장 목록 → 환불금액), 판 주수(산 금액 ÷ 공모가 → 배정 주수) */
function fillIn(g) {
  const i = g.id && byId(g.id), k = nk(g.name), f = DIR.find(x => x.k === k), A = g.recs.filter(r => r.stage === 'alloc' && r.alloc != null);
  g.price = i?.price || f?.p || A.map(r => refundPrice(i || { name: g.name }, r)).find(Boolean) || 0; g.listing = i?.listing || f?.d || A.find(r => r.listDate)?.listDate || '';
  g.dir = f; if (!g.id && f) g.name = f.name;
  const have = A[0]?.alloc || (i ? mySubs(i).reduce((a, x) => a + num(x.s.alloc), 0) : 0);
  for (const r of g.recs) if (r.stage === 'sell') {
    const c = num(r.sellCost), B = r.sellAmt && r.profit != null ? [r.sellAmt - r.profit - c, r.sellAmt - r.profit] : r.buyAmt ? [r.buyAmt] : []; // 산 금액 = 판 금액 − 손익 − 비용 (손익에 비용을 안 뺀 화면이면 비용 없이)
    if (!g.price && have && B[0] > 0 && !r.sellQty && B[0] % have === 0) g.price = B[0] / have;
    const fit = g.price && B.map(b => b / g.price).find(n => n > .9 && Math.abs(n - Math.round(n)) * g.price < 3);
    if (fit) { r.fit = true; r.sellQty ||= Math.round(fit); } else if (g.price && B.length) { r.odd = true; if (r.sellQty) r.buyPrice ||= r2(B[0] / r.sellQty); }
    else if (r.buyPrice && g.price && Math.abs(r.buyPrice / g.price - 1) <= .03) r.fit = true;
    if (!r.sellQty && have) r.sellQty = r.odd && B[0] > have * g.price ? Math.round(B[0] / g.price) : have; // 팔았으면 배정받은 만큼 모두 판 것으로
    if (!r.sellQty && r.sellAmt && r.sellPrice) r.sellQty = Math.round(r.sellAmt / r.sellPrice);
    if (!r.sellPrice && r.sellAmt && r.sellQty) r.sellPrice = r2(r.sellAmt / r.sellQty);
  }
}
const sellKey = r => [r.date || '', r.sellQty || '', Math.round(r.sellAmt || (r.sellPrice || 0) * (r.sellQty || 0) || r.profit || 0)].join('|');
function notIpo(r, g) {
  if (r.stage !== 'sell') return '';
  const i = g.id && byId(g.id), mine = g.recs.filter(x => x.stage !== 'sell');
  if (r.odd && !(i && isApplied(i)) && !mine.length) return '산 금액이 공모가와 안 맞는 종목';
  if (!mine.length && !(i && isApplied(i))) {
    if (!g.price) return '최근 상장한 공모주 목록에 없는 종목';
    if (g.listing && r.date && r.date < g.listing) return '상장하기 전 날짜의 매도';
    if (!r.fit) return '청약 기록이 없어 공모주로 받은 주식인지 확실하지 않음';
  }
  const e = i && endOf(i); if (e && r.date && r.date <= e) return '청약 마감 전에 판 주식';
  const A = [...(i ? mySubs(i).map(x => x.s) : []).filter(known).map(s => num(s.alloc)), ...mine.filter(x => x.alloc != null).map(x => x.alloc)];
  if (A.length && !A.some(a => a > 0)) return '미배정 종목이라 공모주 매도가 아님';
  const p = g.price || 0; if (p && r.buyPrice && Math.abs(r.buyPrice / p - 1) > .03) return `매입 단가 ${won(r.buyPrice)}원이 공모가와 다름`;
  return '';
}
/** 여러 건을 종목별로 묶어 확인 화면을 띄워요. 확인을 눌러야 저장돼요. */
export async function takeClaude(items, re) {
  await loadDir();
  const L = (Array.isArray(items) ? items : []).filter(g => g && RF[g.stage]).map(g => {
    const o = { ...g }; for (const k of ['shares', 'amount', 'dep', 'fee', 'alloc', 'allocAmt', 'sellQty', 'sellPrice', 'sellAmt', 'sellFee', 'sellTax', 'sellCost', 'profit', 'buyPrice', 'buyAmt', 'refundAmt']) if (o[k] != null && o[k] !== '') o[k] = num(o[k]); else delete o[k];
    for (const k of ['date', 'refundDate', 'subDate', 'listDate', 'periodFrom', 'periodTo']) if (!/^\d{4}-\d{2}-\d{2}$/.test(o[k] || '')) delete o[k];
    if (o.sellFee != null || o.sellTax != null) { o.sellCost = num(o.sellFee) + num(o.sellTax); delete o.sellFee; delete o.sellTax; }
    if (o.stage === 'sell' && !o.sellPrice && o.sellAmt && o.sellQty) o.sellPrice = r2(o.sellAmt / o.sellQty);
    if (o.stage === 'sell' && o.date && (o.date === o.periodFrom || o.date === o.periodTo)) delete o.date; // 조회 기간은 판 날짜가 아니에요
    if (!o.buyPrice) delete o.buyPrice; if (!o.buyPrice && o.buyAmt && o.sellQty) o.buyPrice = r2(o.buyAmt / o.sellQty);
    return o;
  }).filter(o => o.stage !== 'sell' || o.sellAmt || o.sellPrice || o.profit); // 산 기록만 있는 줄은 버려요
  if (!L.length) { toast('캡처에서 공모주 내용을 찾지 못했어요'); return; }
  let from = null, own = re?.own || 'me';
  if (re) from = re.from && findStock(re.from, own); // 확인 화면에서 누구 계좌인지 바꿨을 때
  else try { const c = JSON.parse(localStorage.getItem(CAP_KEY) || 'null'); if (c && Date.now() - c.at < 36e5) { from = byId(c.id) || null; own = from ? ownOf(from) : OWN[c.who] ? c.who : 'me'; } localStorage.removeItem(CAP_KEY); } catch { }
  const G = new Map();
  for (const g of L) {
    const t = g.stock ? findStock(g.stock, own) : from, key = t ? t.id : 'new:' + nk(g.stock);
    if (!G.has(key)) G.set(key, { id: t?.id || '', name: t?.name || g.stock || '', recs: [] });
    const l = G.get(key).recs, k = x => JSON.stringify([x.stage, x.broker && normB(x.broker), x.shares, x.dep, x.alloc]);
    if (g.stage === 'sell') { // 겹치게 찍히거나 줄이 잘린 같은 매도는 하나로
      const F = ['date', 'sellQty', 'sellAmt', 'profit'], x = l.find(x => x.stage === 'sell' && F.every(f => x[f] == null || g[f] == null || x[f] === g[f]) && ((g.profit != null && x.profit === g.profit) || (g.sellAmt && x.sellAmt === g.sellAmt && (x.profit == null || g.profit == null))));
      if (x) { for (const f in g) x[f] ??= g[f]; continue; }
    }
    if (g.stage !== 'sell' && l.some(x => k(x) === k(g))) continue; // 겹치게 찍은 캡처의 같은 줄은 한 번만
    l.push({ ...g });
  }
  for (const g of G.values()) fillIn(g);
  for (const g of G.values()) for (const r of g.recs) { r.key = r.stage === 'sell' ? sellKey(r) : ''; r.why = notIpo(r, g); if (!r.why && r.key) { const i = byId(g.id); if (i?.sellLog?.includes(r.key) && i.subs?.some(s => num(s.sell))) { r.why = '이미 저장한 매도'; r.saved = true; } } r.use = !r.why; }
  const R = [...G.values()], ord = { sub: 0, alloc: 1, sell: 2 };
  for (const g of R) g.recs.sort((a, b) => ord[a.stage] - ord[b.stage] || (a.date || '').localeCompare(b.date || ''));
  const opts = IP(own).filter(i => i.status !== '철회').sort((a, b) => (isApplied(b) - isApplied(a)) || (b.subStart || '').localeCompare(a.subStart || ''));
  const build = g => { const o = g.id && byId(g.id), d = o ? JSON.parse(JSON.stringify(o)) : { id: g.nid ??= uid(), ...ownTag(own), name: g.name, status: '청약완료', market: '코스닥', subs: [], createdAt: Date.now() }; if (!d.price && g.price) d.price = g.price; if (!d.listing && g.listing) d.listing = g.listing; if (!endOf(d) && g.dir?.e) { d.subStart = g.dir.s; d.subEnd = g.dir.e; } if (d.status === '철회') d.status = d.myStatus || '청약완료'; if (g.hold) d.holding = true; else delete d.holding; for (const r of joinSells(g.recs.filter(r => r.use), d)) applyRec(d, r); const K = g.recs.filter(r => r.use && r.key).map(r => r.key); if (K.length) d.sellLog = [...new Set([...(d.sellLog || []), ...K])].slice(-40); if (g.int !== '' || hasInt(d)) d.intActual = g.int; return autoStatus(d); };
  for (const g of R) g.int = (g.id && byId(g.id)?.intActual) ?? '';
  for (const g of R) g.hold = !!(g.id && byId(g.id)?.holding) && !g.recs.some(r => r.use && r.stage === 'sell'); // 매도 기록이 있으면 다 판 것으로
  const block = (g, a) => `<div class="rev"><label>종목<select data-rg="${a}"><option value="">새 종목${g.id ? '' : g.name ? ' · ' + esc(g.name) : ' (이름을 넣어 주세요)'}</option>${opts.map(i => `<option value="${esc(i.id)}"${i.id === g.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</select></label><input data-rn="${a}" value="${esc(g.name)}" placeholder="종목 이름" ${g.id ? 'hidden' : ''}>
      ${g.recs.map((r, b) => `<div class="rrec"><label class="chk"><input type="checkbox" data-ru="${a}:${b}" ${r.use ? 'checked' : ''}><b>${STAGE[r.stage]}</b> <span class="mut sm">${[r.broker && esc(normB(r.broker)), r.date && dd(r.date)].filter(Boolean).join(' · ')}</span></label>${r.why ? `<small class="gold">${esc(r.why)}${r.saved ? '예요. 다시 더하지 않아요.' : '. 공모주가 맞으면 체크하세요.'}</small>` : ''}<div class="form">${RF[r.stage].map(([k, t]) => `<label>${t}<input data-money inputmode="numeric" data-rv="${a}:${b}:${k}" value="${r[k] != null ? won(r[k]) : ''}" placeholder="못 읽음"></label>`).join('')}</div></div>`).join('')}
      <div class="rrec"><label>이자(원) · 고칠 수 있어요<input data-money inputmode="numeric" data-ri="${a}" value="${g.int !== '' && g.int != null ? won(g.int) : ''}"></label></div>
      ${g.recs.some(r => r.stage !== 'sub') ? `<label class="chk hchk"><input type="checkbox" data-rh="${a}" ${g.hold ? 'checked' : ''}><b>아직 안 팔고 보유 중</b></label>` : ''}
      <div class="rsum" id="rs-${a}"></div></div>`;
  const yes = R.filter(g => g.recs.some(r => r.use || r.saved)), no = R.filter(g => !yes.includes(g)), nNo = no.reduce((a, g) => a + g.recs.length, 0), idx = l => l.map(g => block(g, R.indexOf(g))).join('');
  openSheet(`<h2>${yes.length ? `공모주 ${yes.length}종목을 찾았어요` : '공모주 내용이 없어요'}</h2><p class="mut sm">${yes.length ? '같은 종목의 청약·배정·매도를 하나로 묶었어요. 틀린 숫자는 고치고, 맞으면 저장하세요.' : '내 공모주 목록에 있는 종목을 찾지 못했어요.'}</p>
    <div class="rown"><b>누구 계좌예요?</b><div class="seg three" role="group">${OWNERS.map(([k, t]) => `<button type="button" data-rown="${k}" aria-pressed="${k === own}">${t}</button>`).join('')}</div></div>
    ${yes.length ? '<div class="rtot" id="rTot"></div>' : ''}${idx(yes)}
    ${no.length ? `<details class="rno"><summary>공모주가 아닌 것으로 보이는 매매 ${nNo}건은 뺐어요</summary><p class="mut sm">${no.map(g => esc(g.name || '이름 못 읽음')).join(', ')}</p>${idx(no)}</details>` : ''}
    <div class="sact"><button type="button" data-act="close">${yes.length ? '취소' : '닫기'}</button><button class="pri" id="rSave">맞아요, 저장할게요</button></div>`,
    async () => {
      if (R.some(g => !g.id && !g.name.trim() && g.recs.some(r => r.use))) { toast('종목을 골라 주세요'); return; }
      const T = R.filter(g => g.recs.some(r => r.use)).map(build); if (!T.length) { toast('저장할 공모주가 없어요'); return; } closeSheet();
      const undo = []; for (const d of T) { const old = db.get('ipos', d.id), n = await saveIpo(d); undo.push(() => old ? db.put('ipos', old) : db.del('ipos', n.id)); }
      if (W !== 'all' && W !== own) setWho(own); rerender();
      toast(`${own === 'me' ? '' : OWN[own] + ' 계좌에 '}${T.length}종목을 저장했어요`, () => undo.forEach(f => f()));
    });
  const show = () => { let net = 0, int = 0, n = 0; R.forEach((g, a) => { const d = build(g), p = plan0(d), r = result(d, p), e = $('#rs-' + a); if (!e) return; intHint($(`[data-ri="${a}"]`), null, d, p);
    if (!g.recs.some(r => r.use)) { e.textContent = '저장하지 않아요'; return; } if (settled(d, r) || r.sh) { net += r.net; int += r.interest; n++; }
    const miss = !priceOf(d) ? '공모가를 몰라서 수익 계산이 안 돼요. 저장한 뒤 공모가를 넣어 주세요.' : hasInt(d) ? '' : !p.days ? '청약 마감일을 몰라서 이자가 빠져 있어요. 아시면 이자 칸에 넣어 주세요.' : !p.need ? '청약 주수를 몰라서 이자가 빠져 있어요. 아시면 이자 칸에 넣어 주세요.' : '';
    e.innerHTML = (r.sh ? `최종 수익 <b class="${pn(r.net)}">${won(r.net)}원</b><br>${dayTxt(p)} 이자 ${won(r.interest)}원 뺌${r.held ? ` · ${won(r.held)}주 보유 중` : ''}` : allocKnown(d) ? r.alloc ? `${d.holding ? '보유 중' : '배정'} ${won(r.alloc)}주 · 손익분기점 <b class="gold">${won(Math.ceil(p.be))}원</b><br>${dayTxt(p)} 이자 ${won(p.interest)}원` : `미배정 · ${dayTxt(p)} 이자 ${won(r.interest)}원` : `증거금 ${man(p.need)}원 · ${dayTxt(p)} 이자 ${won(p.interest)}원`) + (cut(g, d) ? `<br><span class="gold">배정보다 많이 팔았어요. 장에서 산 주식이 섞인 것 같아 배정 ${won(r.alloc)}주만 계산했어요.</span>` : '') + (d.subs.some(s => s.soldSeen) && r.sh ? `<br><small class="mut">${won(d.subs.reduce((a, s) => a + num(s.soldSeen), 0))}주 판 기록을 보고 배정 ${won(r.alloc)}주를 모두 판 것으로 계산했어요.</small>` : '') + (miss ? `<br><span class="neg">${miss}</span>` : ''); });
    const t = $('#rTot'); if (t) t.innerHTML = n ? `정산되는 ${n}종목 최종 수익 <b class="${pn(net)}">${won(net)}원</b><br><small class="mut">환불일까지 이자 ${won(int)}원과 수수료·세금을 뺀 금액</small>` : '아직 판 기록이 없어 최종 수익은 매도 캡처를 올리면 나와요.'; };
  const cut = (g, d) => { const S = g.recs.filter(r => r.use && r.stage === 'sell'), J = joinSells(S.concat(g.recs.filter(r => r.use && r.stage === 'alloc')), d).filter(r => r.stage === 'sell').reduce((a, r) => a + (r.sellQty || 0), 0); return S.length && J > result(d, plan0(d)).alloc; };
  $('#sForm').onclick = e => { const w = e.target.closest('[data-rown]')?.dataset.rown; if (w && w !== own) takeClaude(items, { own: w, from: from?.name || re?.from }); };
  $('#sForm').oninput = e => {
    const t = e.target, x = t.dataset;
    if (x.rg != null) { const g = R[+x.rg]; g.id = t.value; if (g.id && g.int === '') { g.int = byId(g.id)?.intActual ?? ''; $(`[data-ri="${x.rg}"]`).value = g.int === '' ? '' : won(g.int); } const n = $(`[data-rn="${x.rg}"]`); n.hidden = !!g.id; if (!g.id) g.name = n.value; }
    if (x.rh != null) R[+x.rh].hold = t.checked;
    if (x.ri != null) R[+x.ri].int = t.value === '' ? '' : num(t.value);
    if (x.rn != null) R[+x.rn].name = t.value;
    if (x.ru) { const [a, b] = x.ru.split(':'); R[a].recs[b].use = t.checked; }
    if (x.rv) { const [a, b, k] = x.rv.split(':'), r = R[a].recs[b]; if (t.value === '') delete r[k]; else r[k] = num(t.value); if (k === 'sellQty' || k === 'sellPrice') { delete r.sellAmt; delete r.profit; } if (k === 'shares') { delete r.dep; delete r.amount; const de = $(`[data-rv="${a}:${b}:dep"]`); if (de) de.value = ''; } }
    show();
  };
  show();
}

/* ---------- 이벤트 ---------- */
const rerender = () => { const s = $('section[data-v=ipo]'); if (s) render(s); };
const itemOf = id => { const o = byId(id); return o && JSON.parse(JSON.stringify(o)); };
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-ipotab],[data-ipoy],[data-ipowho],[data-ipopool]'); if (!b) return;
  if (b.dataset.ipotab) { tab = b.dataset.ipotab; rerender(); scrollTo(0, 0); return; }
  if (b.dataset.ipowho) { setWho(b.dataset.ipowho); rerender(); return; }
  if (b.dataset.ipopool) { const o = curOwn(); await db.put('settings', { ...SET(), id: 'ipo', pool: { ...SET().pool, [o]: b.dataset.ipopool } }); toast('저장했어요'); rerender(); return; }
  if (b.dataset.ipoy) { py = b.dataset.ipoy; showN = 0; rerender(); return; }
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'ipoNew') { closeSheet(); editIpo(); }
  else if (a === 'ipoEdit') editIpo(id);
  else if (a === 'ipoCap') openCap(id);
  else if (a === 'ipoCapFrom') { closeSheet(); openCap(id); }
  else if (a === 'settleOpen') settleSheet(id);
  else if (a === 'moreTodo') { showN = 999; rerender(); }
  else if (a === 'hold') { const o = itemOf(id); if (!allocKnown(o)) return settleSheet(id, true); o.holding = true; await saveIpo(o, `${o.name}: 보유 중으로 표시했어요`); }
  else if (a === 'unhold') { const o = itemOf(id); delete o.holding; await saveIpo(o, `${o.name}: 보유 체크를 풀었어요`); }
  else if (a === 'noAlloc') { const o = itemOf(id); for (const { s } of mySubs(o)) s.alloc = 0; await saveIpo(o, `${o.name}: 미배정으로 정리했어요`); }
  else if (a === 'allocSave') {
    const o = itemOf(id), I = [...b.closest('.alin').querySelectorAll('[data-alloc]')]; if (I.every(x => x.value === '')) return toast('배정 주수를 넣어 주세요');
    for (const x of I) { const s = o.subs[+x.dataset.alloc]; s.alloc = x.value === '' ? '' : num(x.value); delete s.allocGuess; }
    await saveIpo(o, `${o.name}: 배정을 저장했어요`); rerender();
  }
  else if (a === 'calcBrk') { calc[id] = { k: +b.dataset.k }; rerender(); }
  else if (a === 'calcSet') { calc[id].sh = +b.dataset.n; rerender(); }
  else if (a === 'myMaxSave') { const v = num($(`[data-mymax="${id}"]`).value), o = itemOf(id), n = calcOf(byId(id)).s.broker; if (!v) return toast('주수를 넣어 주세요'); for (const s of o.subs) { if (s.broker === n) s.my = v; if (o.virtual) s.shares = ''; } delete calc[id]; await saveIpo(o, '내 최대 주수를 저장했어요'); rerender(); }
  else if (a === 'subDone') {
    const i = byId(id), { s, sh } = calcOf(i); if (!sh) return toast('청약할 주수를 넣어 주세요');
    const o = itemOf(id); for (const x of o.subs) { if (x.broker === s.broker) { x.shares = sh; x.dep = ''; } else if (o.virtual || i.status === '관심') x.shares = ''; } o.status = '청약완료'; delete calc[id];
    await saveIpo(o, `${o.name}: ${won(sh)}주 청약으로 저장했어요`); rerender();
  }
  else if (a === 'subAdd') { readForm(); draft.subs.push({ eq: 1 }); drawSubs(); preview(); }
  else if (a === 'subRm') { readForm(); draft.subs.splice(+b.dataset.k, 1); drawSubs(); preview(); }
  else if (a === 'ipoDel') confirmTwice(b, async () => { const id = draft.id; draft = null; closeSheet(); const old = await db.del('ipos', id); toast('삭제했어요', () => db.put('ipos', old)); });
  else if (a === 'ipoSt') { const o = itemOf(id); if (!o) return; o.status = b.dataset.s; await saveIpo(o, b.dataset.s === '포기' ? `${o.name}: 청약 안 하기로 했어요` : `${o.name}: ${b.dataset.s}`); }
  else if (a === 'calPrev') { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); rerender(); }
  else if (a === 'calNext') { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); rerender(); }
  else if (a === 'calToday') { calM = null; calD = ''; rerender(); }
  else if (a === 'calDay') { calD = b.dataset.d; rerender(); }
  else if (a === 'pushOn') { try { await enablePush(); } catch (err) { console.error(err); toast('알림을 켜지 못했어요. 크롬에서 다시 해 주세요'); } }
  else if (a === 'pushOff') disablePush();
  else if (a === 'pushLater') { localStorage.setItem('pushLater', '1'); rerender(); }
  else if (a === 'loanNew') loanSheet(null, b.dataset.own);
  else if (a === 'loanEdit') loanSheet(id);
  else if (a === 'loanDel') confirmTwice(b, async () => { closeSheet(); const old = await db.del('loans', id); toast('삭제했어요', () => db.put('loans', old)); });
  else if (a === 'brokerNew') brokerSheet();
  else if (a === 'brokerEdit') brokerSheet(id);
  else if (a === 'brokerDel') confirmTwice(b, async () => { closeSheet(); await db.del('brokers', id); toast('삭제했어요'); });
  else if (a === 'defBrokers') { for (const n of DEF_BROKERS) if (!bk(n, curOwn())) await db.put('brokers', { id: uid(), ...ownTag(curOwn()), name: n, grade: '일반', mult: 100, fee: 2000 }); }
});
document.addEventListener('input', e => { const id = e.target.dataset?.calc; if (!id) return; const i = byId(id); if (!i) return; calcOf(i).c.sh = num(e.target.value); $('#cx-' + CSS.escape(id)).innerHTML = calcBox(i); });
document.addEventListener('change', async e => {
  const n = e.target.dataset?.ipograde; if (!n || !e.target.value) return; const m = +e.target.value, w = e.target.dataset.own || 'me', o = bk(n, w);
  for (const k in calc) delete calc[k].sh; e.target.blur();
  await db.put('brokers', { fee: m > 100 ? 0 : 2000, ...(o || { id: uid(), ...ownTag(w), name: n }), mult: m, grade: m > 100 ? '우대' : '일반' }); toast(`${w === 'me' ? '' : OWN[w] + ' '}${n} 등급을 저장했어요. 수수료는 ⚙에서 고칠 수 있어요`); rerender();
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'ipoSet') return; e.preventDefault(); const f = new FormData(e.target);
  const hol = String(f.get('hol')).split(/[\s,]+/).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().join(' ');
  await db.put('settings', { ...SET(), id: 'ipo', margin: num(f.get('margin')) || 50, tax: num(f.get('tax')), sellFee: num(f.get('sellFee')), refundDays: Math.max(0, Math.round(num(f.get('refundDays')))), hol: hol || HOL_DEF });
  toast('저장했어요');
});
// 이벤트 탭(event.js)에서 같이 쓰는 것: 영업일 계산, 자금원, 알림
export { isBiz, bizAdd, bizBack, diff, dd, loans, availOf, poolOf, normB, DEF_BROKERS, canPush, pushOn };
