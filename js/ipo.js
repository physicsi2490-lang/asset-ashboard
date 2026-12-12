// 공모주: 일정(청약·환불·상장), 주관사별 청약, 대출 조달과 이자, 손익분기, 수익
import * as db from './db.js?v=202612121835';
import { esc, num, uid, today, addDays } from './util.js?v=202612121835';
import { $, $$, kpi, pn, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202612121835';
import { bars } from './charts.js?v=202612121835';

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const man = n => { n = Math.round(n || 0); const a = Math.abs(n); if (a >= 1e8) { const e = n / 1e8; return (Math.abs(e) >= 10 ? e.toFixed(1) : e.toFixed(2)).replace(/\.?0+$/, '') + '억'; } if (a >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만'; return n.toLocaleString('ko-KR'); };
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const pd = s => { if (!s) return null; const [y, m, d] = s.split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const diff = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const WD = '일월화수목금토';
const dd = s => { const d = pd(s); return d ? (d.getMonth() + 1) + '/' + d.getDate() + '(' + WD[d.getDay()] + ')' : '—'; };
const subRange = i => { const a = pd(i.subStart), b = pd(i.subEnd); if (!a) return '—'; let t = (a.getMonth() + 1) + '/' + a.getDate(); if (b && i.subEnd !== i.subStart) t += '~' + (b.getMonth() === a.getMonth() ? '' : (b.getMonth() + 1) + '/') + b.getDate(); return t; };

export const STAT = { '관심': '#8d96a5', '청약예정': '#338ced', '청약완료': '#d28e05', '매도완료': '#00a888', '포기': '#4a515b', '철회': '#eb6263' };
const ACTIVE = ['청약예정', '청약완료'];
const KINDS = ['마이너스', '담보', '공제회', '증권담보', '현금', '기타'];
const PUB = ['name', 'market', 'bandLo', 'bandHi', 'price', 'subStart', 'subEnd', 'refund', 'listing', 'instComp', 'lockup', 'float', 'mcap'];
const DEF_BROKERS = ['KB증권', '한국투자증권', 'NH투자증권', '미래에셋증권', '삼성증권', '신한투자증권', '대신증권', '키움증권', '하나증권', '유안타증권', 'DB증권', '신영증권', 'IBK투자증권', '교보증권', 'iM증권', 'SK증권', '유진투자증권', '한화투자증권', '현대차증권', 'LS증권', '상상인증권', 'BNK투자증권', '다올투자증권', '케이프투자증권', '토스증권'];
const HOL_DEF = '2026-01-01 2026-02-16 2026-02-17 2026-02-18 2026-03-02 2026-05-01 2026-05-05 2026-05-25 2026-06-03 2026-08-17 2026-09-24 2026-09-25 2026-10-05 2026-10-09 2026-12-25 2026-12-31 2027-01-01 2027-02-05 2027-02-08 2027-03-01 2027-05-05 2027-05-13 2027-08-16 2027-09-14 2027-09-15 2027-09-16 2027-10-04 2027-10-11 2027-12-27 2027-12-31';
const SET = () => ({ margin: 50, tax: 0.2, sellFee: 0.015, refundDays: 2, hol: HOL_DEF, ...(db.get('settings', 'ipo') || {}) });

let tab = 'home', filt = '전체', calM = null, q = '';

/* ---------- 계산 (공모주 원큐와 같은 규칙) ---------- */
const limOf = l => { if (l.kind === '증권담보' && l.val && l.ltv) { const x = l.val * l.ltv / 100; return l.cap ? Math.min(x, l.cap) : x; } return l.limit || 0; };
const availOf = l => Math.max(0, limOf(l) - (l.used || 0));
const mrate = l => (l.mode === 'fixed' || l.kind === '현금') ? 0 : (l.rate || 0);
const loans = () => db.all('loans').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const totalAvail = () => loans().reduce((s, l) => s + availOf(l), 0);
const bk = name => db.all('brokers').find(b => b.name === name);
const priceOf = i => i.price || i.bandHi || 0;
export const myMax = s => { const b = bk(s.broker); return Math.floor((s.base || 0) * ((b?.mult) || 100) / 100); };
const normB = n => { n = String(n || '').trim(); if (!n) return n; const k = n.replace(/증권|투자|금융/g, ''); const all = [...db.all('brokers').map(b => b.name), ...DEF_BROKERS]; return all.find(b => b === n) || all.find(b => k.length > 1 && b.replace(/증권|투자|금융/g, '') === k) || n; };
const nmK = s => String(s || '').replace(/\(주\)|㈜|주식회사|\(.*?\)|[\s·.,\-_]/g, '').toLowerCase();
let HS = null, HSk = null;
const holSet = () => { const k = SET().hol; if (k !== HSk) { HSk = k; HS = new Set(k.split(/[\s,]+/).filter(Boolean)); } return HS; };
const isBiz = d => { const w = pd(d).getDay(); return w !== 0 && w !== 6 && !holSet().has(d); };
const bizAdd = (d, n) => { if (!d) return ''; let x = d, c = 0; while (c < n) { x = addDays(x, 1); if (isBiz(x)) c++; } return x; };
const endOf = i => i.subEnd || i.feed?.loanFrom || i.capDate || '';
const calcRefund = i => endOf(i) ? bizAdd(endOf(i), SET().refundDays ?? 2) : '';

function feedFor(p, feed) {
  if (p.feedId && feed.some(f => f.id === p.feedId)) return p.feedId;
  const k = nmK(p.name); if (k.length < 2) return '';
  const f = feed.find(f => nmK(f.name) === k) || feed.find(f => { const x = nmK(f.name); return x.length >= 2 && (x.includes(k) || k.includes(x)); });
  return f ? f.id : '';
}
let IPC = null; const PM = new Map();
export function IP() {
  if (IPC) return IPC;
  const feed = db.all('ipoFeed'), mine = db.all('ipos'), by = {};
  for (const p of mine) { const fid = feedFor(p, feed); if (fid && !by[fid]) by[fid] = { ...p, feedId: fid }; }
  const out = [], old = addDays(today(), -5);
  for (const f of feed) {
    const p = by[f.id]; if (!p && ((f.refund || f.subEnd || '9') < old)) continue;
    const o = p ? { ...p, subs: (p.subs || []).map(x => ({ ...x })) } : { id: 'f_' + f.id, status: '관심', createdAt: 0, virtual: true, subs: (f.underwriters || []).map(u => { const x = { broker: normB(u.broker), base: u.base || '', eq: 1 }; x.shares = myMax(x) || ''; return x; }) };
    for (const k of PUB) if (f[k] != null && f[k] !== '') o[k] = f[k];
    o.feedId = f.id; o.feed = f;
    if (f.status === '철회') { o.myStatus = o.status; o.status = '철회'; o.withdrawn = true; }
    out.push(o);
  }
  for (const p of mine) if (!Object.values(by).some(x => x.id === p.id)) out.push({ ...p });
  for (const o of out) { o.refundAuto = calcRefund(o); if (!o.refundSet && o.refundAuto) o.refund = o.refundAuto; }
  return IPC = out;
}
db.onChange(n => { if (['ipos', 'ipoFeed', 'loans', 'brokers', 'settings'].includes(n)) { IPC = null; PM.clear(); } });

let draft = null;
export function plan(i) {
  const memo = i !== draft && PM.get(i.id); if (memo) return memo;
  const S = SET(), p = priceOf(i), m = (i.margin || S.margin) / 100, subs = i.subs || [];
  const need = subs.reduce((a, s) => a + (num(s.dep) || (s.shares || 0) * p * m), 0);
  const from = (i.borrowSet && i.borrow) || endOf(i), to = (i.repaySet && i.repay) || i.refund || i.refundAuto;
  const days = from && to ? Math.max(0, diff(from, to)) : 0;
  const res = {}; let reserved = 0;
  if (from && to) for (const j of IP()) {
    if (j.id === i.id || !ACTIVE.includes(j.status)) continue; const jf = j.borrow || j.subEnd, jt = j.repay || j.refund;
    if (!jf || !jt || !(jf < to && from < jt)) continue;
    if (jf > from || (jf === from && ((j.createdAt || 0) > (i.createdAt || 0) || ((j.createdAt || 0) === (i.createdAt || 0) && j.id > i.id)))) continue;
    for (const a of plan(j).alloc) { res[a.l.id] = (res[a.l.id] || 0) + a.amt; reserved += a.amt; }
  }
  let left = need; const alloc = [];
  for (const l of [...loans()].sort((a, b) => mrate(a) - mrate(b))) { if (left <= 0) break; const t = Math.min(left, Math.max(0, availOf(l) - (res[l.id] || 0))); if (t > 0) { alloc.push({ l, amt: t }); left -= t; } }
  for (const x of alloc) x.int = x.amt * mrate(x.l) / 100 * days / 365;
  const interest = alloc.reduce((a, x) => a + x.int, 0);
  const fees = subs.reduce((a, s) => a + ((s.shares || 0) > 0 || num(s.dep) > 0 ? (s.fee != null && s.fee !== '' ? num(s.fee) : (bk(s.broker)?.fee || 0)) : 0), 0);
  const exp = subs.reduce((a, s) => a + (num(s.eq) || 0) + (num(s.prop) || 0), 0);
  const cost = interest + fees, t = (S.tax + S.sellFee) / 100;
  const be = exp && p ? (p + cost / exp) / (1 - t) : 0;
  const r = { p, need, from, to, days, alloc, interest, fees, exp, cost, be, beRate: be && p ? (be / p - 1) * 100 : 0, short: Math.max(0, left), reserved };
  if (i !== draft) PM.set(i.id, r); return r;
}
export function result(i) {
  const S = SET(), p = priceOf(i), t = (S.tax + S.sellFee) / 100; let sh = 0, gross = 0, sellAmt = 0;
  for (const s of i.subs || []) { const a = num(s.alloc), sp = num(s.sell); if (!a || !sp) continue; sh += a; sellAmt += a * sp; gross += a * (sp - p) - a * sp * t; }
  const pl = plan(i); const interest = i.intActual != null && i.intActual !== '' ? num(i.intActual) : pl.interest;
  return { sh, sellAmt, gross, interest, fees: pl.fees, net: gross - interest - pl.fees, date: i.sellDate || i.listing || '' };
}
export function summary() {
  const td = today(), y = td.slice(0, 4), act = IP().filter(i => ACTIVE.includes(i.status));
  const sold = IP().filter(i => i.status === '매도완료').map(i => ({ i, r: result(i) }));
  const ys = sold.filter(x => x.r.date.startsWith(y));
  return {
    avail: totalAvail(), active: act.length,
    tied: act.filter(i => { const p = plan(i); return p.from && p.to && p.from <= td && td < p.to; }).reduce((s, i) => s + plan(i).need, 0),
    estCost: act.filter(i => (i.repay || i.refund || '') >= td).reduce((s, i) => s + plan(i).cost, 0),
    yearNet: ys.reduce((s, x) => s + x.r.net, 0), yearCount: ys.length,
    monthly: [...Array(12)].map((_, m) => ys.filter(x => +x.r.date.slice(5, 7) === m + 1).reduce((s, x) => s + x.r.net, 0)),
    sold,
  };
}
function events() {
  const ev = [];
  for (const i of IP()) {
    if (i.status === '포기' || i.status === '철회') continue;
    if (i.subStart) { const e = i.subEnd || i.subStart; for (let d = i.subStart; d <= e; d = addDays(d, 1)) if (isBiz(d) || d === i.subStart) ev.push({ d, t: '청약', c: 'var(--s1)', i }); }
    if (i.refund) ev.push({ d: i.refund, t: '환불', c: 'var(--s4)', i });
    if (i.listing) ev.push({ d: i.listing, t: '상장', c: 'var(--s2)', i });
  }
  return ev.sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0);
}
export function upcoming(days = 14) {
  const td = today(), seen = new Set();
  return events().filter(e => e.d >= td && e.d <= addDays(td, days)).filter(e => { if (e.t !== '청약') return true; const k = e.i.id; if (seen.has(k)) return false; seen.add(k); return true; });
}

/* ---------- 렌더 ---------- */
const TABS = [['home', '홈'], ['cal', '일정'], ['list', '종목'], ['funds', '자금·대출'], ['profit', '수익'], ['brokers', '증권사']];
export function render(el) {
  el.innerHTML = `<div class="chead"><h1>공모주</h1><button class="pri" data-act="ipoNew">+ 종목 추가</button></div>
    <div class="subtabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-ipotab="${k}" aria-selected="${k === tab}">${t}</button>`).join('')}</div>
    <div id="ipoBody"></div>`;
  ({ home: rHome, cal: rCal, list: rList, funds: rFunds, profit: rProfit, brokers: rBrokers })[tab]($('#ipoBody'));
}
const card = (h, cls = '') => `<div class="card ${cls}">${h}</div>`;

function rHome(el) {
  const s = summary(), lim = loans().reduce((a, l) => a + limOf(l), 0), td = today(), y = td.slice(0, 4);
  const T = [];
  for (const i of IP()) {
    if (i.status === '포기') continue; const p = plan(i), nm = esc(i.name);
    if (i.status === '청약예정' && i.subStart <= td && td <= (i.subEnd || i.subStart)) T.push([i.subEnd === td ? 'var(--neg)' : 'var(--s1)', `<b>${nm}</b> 청약 ${i.subEnd === td ? '오늘 마감' : '진행 중'} · 증거금 ${man(p.need)}원${p.short ? ` · <span class="neg">${man(p.short)} 부족</span>` : ''}`, i, '청약완료', '청약 완료로']);
    if (i.status === '청약완료' && (i.repay || i.refund) === td) T.push(['var(--s4)', `<b>${nm}</b> 환불일 · 환불금으로 상환: ${p.alloc.filter(a => mrate(a.l)).map(a => esc(a.l.name) + ' ' + man(a.amt)).join(', ') || '상환할 대출 없음'}`, i]);
    if (i.status === '청약완료' && i.listing === td) T.push(['var(--s2)', `<b>${nm}</b> 오늘 상장 · 손익분기 ${p.be ? won(p.be) + '원' : '—'}`, i]);
    if (i.status === '청약완료' && i.listing && i.listing < td) T.push(['var(--s3)', `<b>${nm}</b> 상장 지남 · 배정 주수와 매도가를 넣어 주세요`, i, '매도완료', '매도완료로']);
    if (i.withdrawn && ACTIVE.includes(i.myStatus)) T.unshift(['var(--neg)', `<b>${nm}</b> 공모 철회 · 낸 증거금은 환불됩니다`, i]);
    for (const c of (i.feed?.changes || []).filter(c => c.at >= addDays(td, -2))) T.push(['var(--s4)', `<b>${nm}</b> 변경 · ${esc(c.text)}`, i]);
  }
  for (const l of loans()) if (l.kind === '증권담보' && (!l.updatedAt || l.updatedAt < td)) T.push(['var(--mut)', `<b>${esc(l.name)}</b> 오늘 담보 평가금액을 갱신하세요`, null]);
  const up = upcoming(14);
  const fu = db.all('ipoFeed').reduce((m, f) => (f.updatedAt || '') > m ? f.updatedAt : m, '');
  el.innerHTML = `<div class="kpis">${kpi('쓸 수 있는 청약자금', man(s.avail) + '원', `한도 ${man(lim)} · 오늘 묶인 증거금 ${man(s.tied)}`, 'gold')}${kpi('진행 중 청약', s.active + '종목', '청약예정·청약완료')}${kpi('남은 예상 비용', man(s.estCost) + '원', '이자+청약수수료')}${kpi(y + '년 순수익', `<span class="${pn(s.yearNet)}">${man(s.yearNet)}원</span>`, `${s.yearCount}종목 · 이자·수수료·세금 차감`)}</div>
  ${T.length ? card(`<h2>오늘 할 일</h2>${T.map(([c, h, i, st, lb]) => `<div class="ev"><span class="dot" style="background:${c}"></span><div class="grow">${h}</div>${i ? `<button class="txt" data-act="ipoEdit" data-id="${esc(i.id)}">열기</button>` : ''}${st ? `<button data-act="ipoSt" data-id="${esc(i.id)}" data-s="${st}">${lb}</button>` : ''}</div>`).join('')}`) : ''}
  <div class="grid2">
    ${card(`<h2>앞으로 3주, 청약에 묶이는 자금</h2><div id="ipoTl" class="chart"></div><p class="mut sm">날짜별로 증거금으로 나가 있는 돈(인출일~환불일 전). 빨간 막대는 가용 자금(${man(s.avail)}원)보다 많은 날이에요.</p>`)}
    ${card(`<h2>다가오는 일정</h2>${up.length ? up.slice(0, 12).map(e => `<div class="ev"><span class="dot" style="background:${e.c}"></span><div class="grow"><b>${esc(e.i.name)}</b> <span class="mut sm">${e.t}${e.t === '청약' && e.i.subEnd ? ' ~' + dd(e.i.subEnd) : ''}</span></div><span class="when">${dd(e.d)}</span></div>`).join('') : '<div class="none">2주 안에 잡힌 일정이 없어요.</div>'}<p class="mut sm">${fu ? '공모 일정은 Claude가 찾아서 넣어요 · 마지막 갱신 ' + esc(fu) : ''}</p>`)}
  </div>`;
  const act = IP().filter(i => ACTIVE.includes(i.status));
  const days = [...Array(21)].map((_, k) => addDays(td, k));
  const need = days.map(d => act.reduce((a, i) => { const p = plan(i); return p.from && p.to && p.from <= d && d < p.to ? a + p.need : a; }, 0));
  bars($('#ipoTl'), need.map((v, k) => ({ label: k % 3 === 0 ? `${+days[k].slice(5, 7)}/${+days[k].slice(8)}` : '', y: v, title: dd(days[k]) + (v > s.avail ? ' · 자금 부족' : '') })), { pos: '#338ced', overAt: s.avail });
}

function rCal(el) {
  if (!calM) { const t = new Date(); calM = new Date(t.getFullYear(), t.getMonth(), 1); }
  const y = calM.getFullYear(), mo = calM.getMonth(), last = new Date(y, mo + 1, 0), td = today();
  const start = new Date(calM); start.setDate(1 - ((calM.getDay() + 6) % 7));
  const weeks = []; for (let d = new Date(start); d <= last; d.setDate(d.getDate() + 7)) { const w = []; for (let k = 0; k < 5; k++) { const x = new Date(d); x.setDate(d.getDate() + k); w.push(ymd(x)); } weeks.push(w); }
  const ev = events(), byD = {}; for (const e of ev) (byD[e.d] ??= []).push(e);
  const ms = ymd(new Date(y, mo, 1)), me = ymd(last);
  const ML = IP().filter(i => i.subStart && i.status !== '포기' && (i.subEnd || i.subStart) >= ms && i.subStart <= me).sort((a, b) => a.subStart.localeCompare(b.subStart));
  el.innerHTML = card(`<div class="chead"><h2>${y}년 ${mo + 1}월</h2><div class="row tight"><button data-act="calPrev" aria-label="이전 달">‹</button><button data-act="calToday">이번 달</button><button data-act="calNext" aria-label="다음 달">›</button></div></div>
    <div class="cal">${[...'월화수목금'].map(w => `<div class="hd">${w}</div>`).join('')}${weeks.flat().map(d => `<div class="d${pd(d).getMonth() !== mo ? ' off' : ''}${d === td ? ' td' : ''}${holSet().has(d) ? ' hol' : ''}"><span class="n">${pd(d).getDate()}</span>${(byD[d] || []).slice(0, 4).map(e => { const mine = (e.i.subs || []).some(x => num(x.shares) > 0 || num(x.dep) > 0); return `<button class="chip${mine ? ' mine' : ''}" style="--c:${e.c}" data-act="ipoEdit" data-id="${esc(e.i.id)}">${e.t === '청약' ? '' : e.t + ' '}${esc(e.i.name)}</button>`; }).join('')}${(byD[d] || []).length > 4 ? `<small class="mut">+${byD[d].length - 4}</small>` : ''}</div>`).join('')}</div>
    <p class="mut sm"><span style="color:var(--s1)">■</span> 청약 <span style="color:var(--s4)">■</span> 환불 <span style="color:var(--s2)">■</span> 상장 · 금색 테두리는 내가 청약한 종목, 회색 칸은 휴장일</p>`)
    + card(`<h2>${mo + 1}월 청약 종목 · 주관사</h2>${ML.length ? ML.map(i => `<button class="item" data-act="ipoEdit" data-id="${esc(i.id)}"><span class="dot" style="background:${STAT[i.status]}"></span><span class="t"><b>${esc(i.name)} ${i.withdrawn ? '<span class="pill neg">철회</span>' : ''}</b><small>${subRange(i)} · 환불 ${dd(i.refund)} · ${(i.subs || []).filter(x => x.broker).map(x => esc(x.broker) + (myMax(x) ? ` 최고 ${won(myMax(x))}주` : '') + (num(x.shares) > 0 ? ` · 내 ${won(x.shares)}주` : '')).join(' / ') || '주관사 미확인'}</small></span><span class="a"><span class="pill">${esc(i.status)}</span></span></button>`).join('') : '<div class="none">이 달에는 청약 종목이 없어요.</div>'}`);
}

function rList(el) {
  const fs = ['전체', ...Object.keys(STAT)], td = today();
  const key = i => { const e = i.listing || i.subEnd || i.subStart || ''; return e >= td ? '0' + (i.subStart || '9') : '1' + (9e7 - +(i.subStart || '0').replace(/-/g, '')); };
  const list = IP().filter(i => (filt === '전체' || i.status === filt) && (!q || (i.name + ' ' + (i.subs || []).map(s => s.broker).join(' ')).includes(q))).sort((a, b) => key(a) < key(b) ? -1 : 1);
  el.innerHTML = `<div class="row" style="margin-top:0"><input id="ipoQ" placeholder="종목·증권사 검색" value="${esc(q)}" class="grow"></div>
    <div class="chips">${fs.map(f => `<button data-ipof="${f}" aria-pressed="${f === filt}">${f} ${f === '전체' ? IP().length : IP().filter(i => i.status === f).length}</button>`).join('')}</div>
    <div class="cards">${list.map(ipoCard).join('') || '<div class="card empty"><p class="mut">종목이 없어요. “+ 종목 추가”로 넣어 보세요.</p></div>'}</div>`;
}
function ipoCard(i) {
  const p = plan(i), r = result(i), brokers = (i.subs || []).map(s => s.broker).filter(Boolean).join(', ');
  return `<button class="card ipo" data-act="ipoEdit" data-id="${esc(i.id)}"><div class="chead"><div><b class="nm">${esc(i.name || '이름 없음')}</b><small class="mut">${esc(i.market || '')}${brokers ? ' · ' + esc(brokers) : ''}</small></div><span class="pill" style="background:${STAT[i.status]};color:#fff">${esc(i.status)}</span></div>
    <div class="facts"><div><span>청약</span><b>${subRange(i)}</b></div><div><span>환불</span><b>${dd(i.refund)}</b></div><div><span>상장</span><b>${dd(i.listing)}</b></div>
    <div><span>공모가</span><b>${i.price ? won(i.price) : i.bandHi ? won(i.bandLo) + '~' + won(i.bandHi) : '—'}</b></div><div><span>기관경쟁률</span><b>${i.instComp ? (+i.instComp).toLocaleString('ko-KR', { maximumFractionDigits: 1 }) + ':1' : '—'}</b></div><div><span>확약</span><b>${i.lockup != null && i.lockup !== '' ? i.lockup + '%' : '—'}</b></div>
    ${i.status === '매도완료' ? `<div><span>배정</span><b>${won(r.sh)}주</b></div><div><span>이자·수수료</span><b>${man(r.interest + r.fees)}</b></div><div><span>순수익</span><b class="${pn(r.net)}">${man(r.net)}원</b></div>`
      : p.need ? `<div><span>증거금</span><b>${man(p.need)}</b></div><div><span>예상 비용</span><b>${won(p.cost)}원</b></div><div><span>손익분기</span><b>${p.be ? won(p.be) : '—'}</b></div>` : ''}</div>
    ${i.feed?.note ? `<small class="${i.withdrawn ? 'neg' : 'mut'}">${esc(i.feed.note)}</small>` : ''}${p.short > 0 && ACTIVE.includes(i.status) ? `<small class="neg">자금 ${man(p.short)}원 부족</small>` : ''}</button>`;
}

function rFunds(el) {
  const S = SET(), L = loans(), lim = L.reduce((s, l) => s + limOf(l), 0), used = L.reduce((s, l) => s + (l.used || 0), 0), av = totalAvail();
  const flex = L.filter(l => mrate(l) > 0), fl = flex.reduce((s, l) => s + availOf(l), 0), w = fl ? flex.reduce((s, l) => s + availOf(l) * mrate(l), 0) / fl : 0;
  const mx = Math.max(1, ...L.map(limOf));
  el.innerHTML = `<div class="kpis">${kpi('가용 청약자금', man(av) + '원', '', 'gold')}${kpi('총 한도', man(lim) + '원', `다른 용도 사용 ${man(used)}`)}${kpi('1억을 하루 쓰면', won(1e8 * w / 100 / 365) + '원', `가중평균 연 ${w.toFixed(2)}%`)}</div>
  ${card(`<div class="chead"><h2>대출·현금</h2><button data-act="loanNew">+ 자금원</button></div><p class="mut sm">청약 증거금은 연 이자율이 낮은 자금원부터 채워 계산해요. '고정(이미 인출)'은 추가 비용 0원으로 봅니다.</p>
    ${L.map(l => { const Lm = limOf(l), u = l.used || 0, stale = l.kind === '증권담보' && (!l.updatedAt || l.updatedAt < today()); return `<button class="item" data-act="loanEdit" data-id="${esc(l.id)}"><span class="t"><b>${esc(l.name)}</b><small>${esc(l.kind)} · ${l.kind === '현금' ? '이자 없음' : l.rate ? '연 ' + l.rate + '%' : '<span class="neg">금리 입력 필요</span>'}${l.mode === 'fixed' && l.kind !== '현금' ? ' · 고정' : ''}${stale ? ' · <span class="neg">평가금액 갱신 필요</span>' : ''}</small>
      <span class="track" style="width:${Lm / mx * 100}%"><i style="width:${Lm ? u / Lm * 100 : 0}%;background:var(--mut)"></i><i style="width:${Lm ? availOf(l) / Lm * 100 : 0}%;background:var(--s1)"></i></span></span><span class="a num">${man(availOf(l))}<small>한도 ${man(Lm)}</small></span></button>`; }).join('') || '<div class="none">대출·현금을 등록하면 가용 청약자금과 이자가 계산돼요.</div>'}`)}
  ${card(`<h2>계산 기준</h2><form class="form" id="ipoSet">
    <label>기본 증거금률(%)<input name="margin" inputmode="decimal" value="${S.margin}"></label><label>증권거래세(%)<input name="tax" inputmode="decimal" value="${S.tax}"></label>
    <label>매도 수수료(%)<input name="sellFee" inputmode="decimal" value="${S.sellFee}"></label><label>환불일 = 마감 + (영업일)<input name="refundDays" inputmode="numeric" value="${S.refundDays}"></label>
    <label class="full">휴장일 (공휴일·대체공휴일·연말 휴장, 한 줄에 하나)<textarea name="hol">${esc(S.hol.split(/[\s,]+/).filter(Boolean).join('\n'))}</textarea></label>
    <div class="row"><button class="pri">저장</button></div></form><p class="mut sm">거래세와 수수료는 매년 바뀔 수 있으니 증권사 고지를 확인해 고쳐 주세요.</p>`)}`;
}

function rProfit(el) {
  const s = summary(), y = today().slice(0, 4), R = s.sold.filter(x => x.r.date.startsWith(y)).sort((a, b) => a.r.date.localeCompare(b.r.date));
  const sum = k => R.reduce((a, x) => a + x.r[k], 0);
  el.innerHTML = `<div class="kpis">${kpi(y + '년 순수익', `<span class="${pn(sum('net'))}">${man(sum('net'))}원</span>`, `${R.length}종목`, 'gold')}${kpi('매매 차익(세후)', man(sum('gross')) + '원')}${kpi('대출 이자', man(sum('interest')) + '원')}${kpi('청약 수수료', man(sum('fees')) + '원')}</div>
    ${card(`<h2>월별 순수익</h2><div id="ipoBars" class="chart"></div>`)}
    ${card(`<h2>종목별</h2>${R.map(({ i, r }) => `<button class="item" data-act="ipoEdit" data-id="${esc(i.id)}"><span class="t"><b>${esc(i.name)}</b><small>${dd(r.date)} · 배정 ${won(r.sh)}주 · 매도 ${man(r.sellAmt)} · 이자 ${won(r.interest)}</small></span><span class="a num ${pn(r.net)}">${won(r.net)}원</span></button>`).join('') || '<div class="none">매도완료로 바꾼 종목이 여기에 모여요.</div>'}`)}`;
  bars($('#ipoBars'), s.monthly.map((v, m) => ({ label: m + 1 + '', y: v, title: `${y}년 ${m + 1}월` })), { pos: '#00a888' });
}

function rBrokers(el) {
  const B = db.all('brokers').sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  el.innerHTML = card(`<div class="chead"><h2>증권사·등급</h2><button data-act="brokerNew">+ 증권사</button></div><p class="mut sm">'등급 배수'는 일반 고객 최고청약한도 대비 내 한도(예: 우대 200%)예요. 종목에 기본 최고청약주수를 넣으면 내 최고청약주수가 자동 계산돼요.</p>
    ${B.map(b => `<button class="item" data-act="brokerEdit" data-id="${esc(b.id)}"><span class="t"><b>${esc(b.name)}</b><small>${esc(b.grade || '일반')}${b.memo ? ' · ' + esc(b.memo) : ''}</small></span><span class="a num">${b.mult || 100}%<small>수수료 ${won(b.fee)}원</small></span></button>`).join('') || `<div class="empty"><p class="mut">자주 나오는 증권사 ${DEF_BROKERS.length}곳을 한 번에 넣고 등급만 고칠 수 있어요.</p><button class="pri" data-act="defBrokers">기본 증권사 넣기</button></div>`}`);
}

/* ---------- 편집 시트 ---------- */
function editIpo(id) {
  const o = IP().find(i => i.id === id);
  draft = JSON.parse(JSON.stringify(o || { id: uid(), status: '관심', market: '코스닥', subs: [], createdAt: Date.now() }));
  const d = draft, isNew = !o, S = SET();
  const f = (k, l, t = 'text', x = '') => `<label>${l}<input data-k="${k}" ${t === 'num' ? 'inputmode="decimal" data-n' : `type="${t}"`} value="${esc(d[k] ?? '')}" ${x}></label>`;
  openSheet(`<h2>${isNew ? '종목 추가' : esc(d.name)}</h2>
    ${d.feed ? `<p class="note">공개 일정(공모가·날짜·경쟁률)은 Claude가 찾아서 갱신해요.${d.feed.note ? '<br>' + esc(d.feed.note) : ''}${(d.feed.sources || []).filter(u => /^https:\/\//.test(u)).slice(0, 3).map((u, k) => ` <a href="${esc(u)}" target="_blank" rel="noopener">출처${k + 1}</a>`).join('')}</p>` : ''}
    <div class="form">
      ${f('name', '종목명')}<label>시장<select data-k="market">${['코스닥', '코스피', '코넥스'].map(x => `<option${x === d.market ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      <label>상태<select data-k="status">${Object.keys(STAT).map(x => `<option${x === d.status ? ' selected' : ''}>${x}</option>`).join('')}</select></label>
      ${f('bandLo', '희망밴드 하단(원)', 'num')}${f('bandHi', '희망밴드 상단(원)', 'num')}${f('price', '확정 공모가(원)', 'num')}
      ${f('subStart', '청약 시작', 'date')}${f('subEnd', '청약 마감', 'date')}${f('refund', `환불일 (자동: 마감+${S.refundDays}영업일)`, 'date')}
      ${f('listing', '상장일', 'date')}${f('instComp', '기관경쟁률(:1)', 'num')}${f('lockup', '의무보유확약(%)', 'num')}
      ${f('margin', '증거금률(%)', 'num', `placeholder="${S.margin}"`)}${f('intActual', '실제 이자(원, 비우면 추정)', 'num')}${f('sellDate', '매도일', 'date')}
      <label class="full">분석 메모<textarea data-k="memo">${esc(d.memo || '')}</textarea></label>
    </div>
    <h3 style="margin-top:16px">주관사별 청약</h3><div id="subRows"></div><button type="button" class="txt" data-act="subAdd">+ 증권사 추가</button>
    <div class="prev" id="ipoPrev"></div>
    <div class="sact">${isNew || d.virtual ? '' : `<button type="button" class="dan" data-act="ipoDel">삭제</button>`}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async () => {
      readForm(); if (!draft.name) return toast('종목명을 넣어 주세요');
      draft.refundSet = !!(draft.refund && draft.refundAuto && draft.refund !== draft.refundAuto);
      if (!draft.refundSet && draft.refundAuto) draft.refund = draft.refundAuto;
      const o = { ...draft, updatedAt: Date.now() };
      if (o.virtual) o.id = uid();
      for (const k of ['feed', 'virtual', 'withdrawn', 'myStatus', 'refundAuto']) delete o[k];
      if (o.withdrawn === undefined && draft.withdrawn && draft.myStatus) o.status = draft.myStatus;
      draft = null; closeSheet(); await db.put('ipos', o); toast('저장했어요');
    });
  drawSubs(); preview();
  $('#sForm').oninput = e => { if (e.target.closest('[data-k],[data-s]')) { readForm(); preview(); } };
}
function drawSubs() {
  $('#subRows').innerHTML = (draft.subs || []).map((s, k) => `<div class="subrow">
    <label>증권사<input list="brokerList" data-s="${k}:broker" value="${esc(s.broker || '')}"></label>
    <label>기본 최고주수<input inputmode="numeric" data-s="${k}:base" value="${esc(s.base ?? '')}"></label>
    <label>청약 주수 <small id="mm-${k}" class="mut">${myMax(s) ? '최고 ' + won(myMax(s)) : ''}</small><input inputmode="numeric" data-s="${k}:shares" value="${esc(s.shares ?? '')}"></label>
    <label>증거금(원)<input inputmode="numeric" data-s="${k}:dep" value="${esc(s.dep ?? '')}" placeholder="자동"></label>
    <label>균등 예상<input inputmode="numeric" data-s="${k}:eq" value="${esc(s.eq ?? '')}"></label>
    <label>비례 예상<input inputmode="numeric" data-s="${k}:prop" value="${esc(s.prop ?? '')}"></label>
    <label>배정 주수<input inputmode="numeric" data-s="${k}:alloc" value="${esc(s.alloc ?? '')}"></label>
    <label>매도가<input inputmode="numeric" data-s="${k}:sell" value="${esc(s.sell ?? '')}"></label>
    <button type="button" class="txt dan" data-act="subRm" data-k="${k}">빼기</button></div>`).join('') || '<div class="none">주관사를 추가하세요.</div>'
    + `<datalist id="brokerList">${[...new Set([...db.all('brokers').map(b => b.name), ...DEF_BROKERS])].map(b => `<option value="${esc(b)}">`).join('')}</datalist>`;
}
function readForm() {
  PM.clear(); IPC = null;
  for (const el of $$('#sForm [data-k]')) { const k = el.dataset.k; draft[k] = el.hasAttribute('data-n') ? (el.value === '' ? '' : num(el.value)) : el.value; }
  for (const el of $$('#sForm [data-s]')) { const [k, f] = el.dataset.s.split(':'); const s = draft.subs[k]; const prevMax = myMax(s); s[f] = f === 'broker' ? el.value : (el.value === '' ? '' : num(el.value));
    if ((f === 'base' || f === 'broker')) { const mm = myMax(s); const c = $('#mm-' + k); if (c) c.textContent = mm ? '최고 ' + won(mm) : ''; const sh = $(`[data-s="${k}:shares"]`); if (sh && (sh.value === '' || +sh.value === prevMax)) { sh.value = mm || ''; s.shares = mm || ''; } } }
  draft.refundAuto = calcRefund(draft);
}
function preview() {
  const el = $('#ipoPrev'); if (!el) return; const p = plan(draft), r = result(draft);
  el.innerHTML = `<div class="facts"><div><span>필요 증거금</span><b>${won(p.need)}원</b></div><div><span>대출 기간</span><b>${p.days}일</b><span>${dd(p.from)} → ${dd(p.to)}</span></div><div><span>예상 이자</span><b>${won(p.interest)}원</b></div>
    <div><span>청약 수수료</span><b>${won(p.fees)}원</b></div><div><span>예상 배정</span><b>${won(p.exp)}주</b></div><div><span>손익분기 매도가</span><b>${p.be ? won(p.be) + '원' : '—'}</b><span>${p.be ? '공모가 대비 +' + p.beRate.toFixed(1) + '%' : '예상 배정을 넣으세요'}</span></div>
    ${r.sh ? `<div><span>배정</span><b>${won(r.sh)}주</b></div><div><span>세후 차익</span><b>${won(r.gross)}원</b></div><div><span>순수익</span><b class="${pn(r.net)}">${won(r.net)}원</b></div>` : ''}</div>
    ${p.alloc.length ? `<p class="mut sm">자금 조달: ${p.alloc.map(a => `${esc(a.l.name)} ${man(a.amt)}${mrate(a.l) ? ` (연 ${mrate(a.l)}%)` : ''}`).join(' · ')}</p>` : ''}${p.short > 0 ? `<p class="neg sm">가용 자금보다 ${won(p.short)}원 많아요.</p>` : ''}`;
}
function loanSheet(id) {
  const o = db.get('loans', id), d = o || { id: uid(), kind: '마이너스', mode: 'flex', order: db.all('loans').length };
  openSheet(`<h2>${o ? esc(o.name) : '자금원 추가'}</h2><div class="form">
    ${field('name', '이름', d.name, 'text', 'placeholder="예: KB 마이너스 통장"')}${select('kind', '종류', d.kind, KINDS)}
    ${select('mode', '이자 방식', d.mode, [['flex', '쓴 만큼(마이너스형)'], ['fixed', '고정(이미 인출)']])}${field('rate', '연 이자율(%)', d.rate, 'text', 'inputmode="decimal"')}
    ${moneyIn('limit', '한도 / 보유 현금(원)', d.limit)}${moneyIn('used', '다른 용도로 사용 중(원)', d.used)}
    ${moneyIn('val', '증권담보: 평가금액(원)', d.val)}${field('ltv', '증권담보: 담보인정비율(%)', d.ltv, 'text', 'inputmode="decimal"')}${moneyIn('cap', '증권담보: 최대 한도(원)', d.cap)}</div>
    <p class="mut sm">증권담보는 평가금액×담보인정비율로 한도를 계산해요. 현금은 이자가 없어 가장 먼저 씁니다.</p>${sheetActions(!!o, 'loanDel', d.id)}`,
    async fd => {
      const n = { ...d, name: String(fd.get('name')).trim(), kind: fd.get('kind'), mode: fd.get('mode'), rate: num(fd.get('rate')), limit: num(fd.get('limit')), used: num(fd.get('used')), val: num(fd.get('val')), ltv: num(fd.get('ltv')), cap: num(fd.get('cap')) };
      if (!n.name) return toast('이름을 넣어 주세요'); if (n.kind === '현금') { n.rate = 0; n.mode = 'flex'; } if (n.kind === '증권담보' && n.val) n.updatedAt = today();
      closeSheet(); await db.put('loans', n); toast('저장했어요');
    });
}
function brokerSheet(id) {
  const o = db.get('brokers', id), d = o || { id: uid(), mult: 100, fee: 2000 };
  openSheet(`<h2>${o ? esc(o.name) : '증권사 추가'}</h2><div class="form">${field('name', '증권사', d.name)}${field('grade', '내 등급', d.grade, 'text', 'placeholder="일반"')}${field('mult', '등급 배수(%)', d.mult, 'text', 'inputmode="numeric"')}${moneyIn('fee', '청약 수수료(원)', d.fee)}<label class="full">메모<textarea name="memo">${esc(d.memo || '')}</textarea></label></div>${sheetActions(!!o, 'brokerDel', d.id)}`,
    async fd => { const n = { ...d, name: String(fd.get('name')).trim(), grade: fd.get('grade'), mult: num(fd.get('mult')) || 100, fee: num(fd.get('fee')), memo: fd.get('memo') }; if (!n.name) return toast('증권사 이름을 넣어 주세요'); closeSheet(); await db.put('brokers', n); toast('저장했어요'); });
}

/* ---------- 이벤트 ---------- */
const rerender = () => render($('section[data-v=ipo]'));
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-ipotab],[data-ipof]'); if (!b) return;
  if (b.dataset.ipotab) { tab = b.dataset.ipotab; rerender(); return; }
  if (b.dataset.ipof) { filt = b.dataset.ipof; rerender(); return; }
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'ipoNew') editIpo();
  else if (a === 'ipoEdit') editIpo(id);
  else if (a === 'subAdd') { readForm(); draft.subs.push({ eq: 1 }); drawSubs(); preview(); }
  else if (a === 'subRm') { readForm(); draft.subs.splice(+b.dataset.k, 1); drawSubs(); preview(); }
  else if (a === 'ipoDel') confirmTwice(b, async () => { const id = draft.id; draft = null; closeSheet(); const old = await db.del('ipos', id); toast('삭제했어요', () => db.put('ipos', old)); });
  else if (a === 'ipoSt') { const o = IP().find(i => i.id === id); if (!o) return; const prev = o.status; const n = { ...o, status: b.dataset.s, updatedAt: Date.now() }; if (n.virtual) n.id = uid(); for (const k of ['feed', 'virtual', 'withdrawn', 'myStatus', 'refundAuto']) delete n[k]; await db.put('ipos', n); toast(`${o.name}: ${b.dataset.s}`, () => db.put('ipos', { ...n, status: prev })); }
  else if (a === 'calPrev') { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); rerender(); }
  else if (a === 'calNext') { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); rerender(); }
  else if (a === 'calToday') { calM = null; rerender(); }
  else if (a === 'loanNew') loanSheet();
  else if (a === 'loanEdit') loanSheet(id);
  else if (a === 'loanDel') confirmTwice(b, async () => { closeSheet(); const old = await db.del('loans', id); toast('삭제했어요', () => db.put('loans', old)); });
  else if (a === 'brokerNew') brokerSheet();
  else if (a === 'brokerEdit') brokerSheet(id);
  else if (a === 'brokerDel') confirmTwice(b, async () => { closeSheet(); await db.del('brokers', id); toast('삭제했어요'); });
  else if (a === 'defBrokers') { for (const n of DEF_BROKERS) if (!bk(n)) await db.put('brokers', { id: uid(), name: n, grade: '일반', mult: 100, fee: 2000 }); }
});
document.addEventListener('input', e => { if (e.target.id === 'ipoQ') { q = e.target.value.trim(); const pos = e.target.selectionStart; rerender(); const n = $('#ipoQ'); n.focus(); n.setSelectionRange(pos, pos); } });
document.addEventListener('submit', async e => {
  if (e.target.id !== 'ipoSet') return; e.preventDefault(); const f = new FormData(e.target);
  const hol = String(f.get('hol')).split(/[\s,]+/).filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x)).sort().join(' ');
  await db.put('settings', { ...SET(), id: 'ipo', margin: num(f.get('margin')) || 50, tax: num(f.get('tax')), sellFee: num(f.get('sellFee')), refundDays: Math.max(0, Math.round(num(f.get('refundDays')))), hol: hol || HOL_DEF });
  toast('저장했어요');
});
