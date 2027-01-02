// 부수입: 가족 N잡 장부. 엔화 매도·공모주 매도 수익은 자동으로 들어옵니다.
import * as db from './db.js?v=202701020945';
import { esc, num, uid, today } from './util.js?v=202701020945';
import { yenGain } from './yen.js?v=202701020945';
import { usdGain } from './usd.js?v=202701020945';
import { $, $$, kpi, pn, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, shrink } from './ui.js?v=202701020945';
import { bars } from './charts.js?v=202701020945';
import * as cap from './capture.js?v=202701020945';
import * as cc from './claudecap.js?v=202701020945';

export const CATS_IN = ['기프티콘 판매', '증권사 이벤트', '공모주', '배당', '강사비·강의', '환테크(엔화 등)', '리셀·카드적립', '통신사 사은품', '앱테크·포인트', '캐시백·리워드', '기타'];
// 부수입은 번 돈만 적어요. 지출 분류는 예전에 지출로 적어 둔 기록을 보고 고칠 때만 써요
export const CATS_OUT = ['기프티콘·상품 구매', '리셀 상품 구매', '공모주·투자 비용', '환전·송금 수수료', '통신비·가입비', '카드 실적용 결제', '배송·교통비', '생활 소비', '기타 지출'];
const PAL = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'];
const won = n => Math.round(Math.abs(n || 0)).toLocaleString('ko-KR') + '원';
const sgn = n => (n < 0 ? '−' : '') + won(n);
const kindOf = e => e.kind === 'out' ? 'out' : 'in';
const sv = e => kindOf(e) === 'out' ? -Math.abs(+e.amount || 0) : (+e.amount || 0);
const fixCat = (k, c) => (k === 'out' ? CATS_OUT : CATS_IN).includes(c) ? c : (k === 'out' ? '기타 지출' : '기타');
const pad = n => String(n).padStart(2, '0');
const ymOf = d => d.getFullYear() + '-' + pad(d.getMonth() + 1);
const md = d => { const [, m, x] = (d || '').split('-'); return +m + '월 ' + (+x) + '일'; };
const wd = d => '일월화수목금토'[new Date(d + 'T00:00').getDay()] || '';

export const AI_URL = 'https://claude.ai/artifact/N6jYQuJVc2QjhvskDMGt6n';
let inboxUsed = new Set();
const takeItems = (items, src) => {
  const have = new Set(entries().map(e => e.id).concat(cands.map(c => c.id))), ms = new Set(members().map(m => m.id));
  const got = (items || []).filter(o => o && o.id && !have.has('ai-' + o.id)).map(o => { const k = o.kind === 'out' ? 'out' : 'in'; return { id: 'ai-' + String(o.id).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40), who: ms.has(o.who) ? o.who : S().me, date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : today(), kind: k, cat: fixCat(k, o.cat), source: String(o.source || '').slice(0, 80), amount: Math.abs(Math.round(+o.amount || 0)), memo: String(o.memo || '').slice(0, 120), ...(src ? { _src: src } : {}) }; }).filter(g => g.amount);
  for (const g of got) g._dup = entries().some(e => e.date === g.date && kindOf(e) === g.kind && Math.abs(+e.amount) === g.amount);
  cands = cands.concat(got); return got.length;
};
const inboxPending = () => { const have = new Set(entries().map(e => e.id).concat(cands.map(c => c.id))); return db.all('solInbox').filter(d => !inboxUsed.has(d.id)).flatMap(d => (d.items || []).filter(o => o && !have.has('ai-' + o.id))); };
let tidying = false;
async function tidyInbox() {
  if (tidying) return; const have = new Set(entries().map(e => e.id));
  const done = db.all('solInbox').filter(d => (d.items || []).every(o => !o || have.has('ai-' + o.id))); if (!done.length) return;
  tidying = true; try { for (const d of done) await db.del('solInbox', d.id); } catch (e) { console.error(e); } tidying = false;
}
function decodeCode(t) {
  const m = String(t || '').replace(/\s+/g, '').match(/SOLSOL1:([A-Za-z0-9+/=]+)/); if (!m) return null;
  try { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)))); } catch { return null; }
}
let cur = new Date(); cur.setDate(1); let view = 'all', fq = '', cands = [], imgs = [], memoText = '';
const S = () => ({ me: 'me', ...(db.get('settings', 'sol') || {}) });
export const members = () => { const m = db.all('solMembers'); const me = S().me; if (!m.some(x => x.id === me)) m.unshift({ id: me, label: '나' }); return m.sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : (a.order ?? 99) - (b.order ?? 99))); };
const label = id => members().find(m => m.id === id)?.label || '가족';
const colorOf = id => PAL[Math.max(0, members().findIndex(m => m.id === id)) % PAL.length];
const entries = () => db.all('solEntries');

export function summary() {
  const E = entries(), ym = ymOf(new Date()), y = String(new Date().getFullYear());
  const sum = l => l.reduce((a, e) => a + sv(e), 0);
  const month = E.filter(e => (e.date || '').startsWith(ym)), ye = E.filter(e => (e.date || '').startsWith(y));
  return { monthNet: sum(month), yearNet: sum(ye), monthly: [...Array(12)].map((_, m) => sum(ye.filter(e => +e.date.slice(5, 7) === m + 1))) };
}

/* ---------- 자동 연동: 엔화 매도, 공모주 매도 → 부수입 ---------- */
/* ---------- 겹치는 기록: 자동으로 들어온 것 ↔ 직접 적은 것 ----------
   찾기만 하고 지우지 않아요. 어느 쪽을 남길지는 사용자가 골라요. '다른 기록'이라고 하면 직접 적은 기록의 okWith 에 적어 두고 다시 묻지 않아요. */
const plain = t => String(t || '').replace(/\(주\)|㈜|주식회사|[^0-9a-zA-Z가-힣]/g, '').toLowerCase();
const gapDays = (a, b) => Math.abs(new Date(a) - new Date(b)) / 864e5;
export function conflicts() {
  const A = entries().filter(e => e.auto && e.date && kindOf(e) === 'in'), out = [];
  if (!A.length) return out;
  for (const m of entries()) {
    if (m.auto || !m.date || kindOf(m) !== 'in' || !+m.amount) continue;
    const text = plain([m.source, m.memo].join(' ')); let best = null;
    for (const a of A) {
      if (m.okWith?.includes(a.id)) continue;
      const gap = gapDays(a.date, m.date), near = Math.abs(sv(a) - sv(m)) <= Math.max(100, Math.abs(sv(a)) * .02), same = a.who === m.who; let p = 0;
      if (a.auto === 'ipo') {
        const n = plain(db.get('ipos', a.id.slice(4))?.name || String(a.source).replace(/ 공모주 매도$/, '')), named = n.length >= 2 && (text.includes(n) || (n.length > 4 && !/\d/.test(n) && text.includes(n.slice(0, 4))));
        const ipoish = m.cat === '공모주' || /공모|청약|상장/.test(text);
        if (named && gap <= 60 && (same ? ipoish || near : near)) p = same ? 3 : 2; // 종목 이름이 같음
        else if (same && ipoish && near && gap <= 10) p = 1; // 이름은 없지만 날짜와 금액이 비슷함
      } else if (a.auto === 'event') { // 상금을 세금·이자 빼기 전 금액으로 적었을 수도 있어서 증권사 이름이 같으면 금액이 달라도 물어봐요
        const b = plain(db.get('events', a.ev)?.broker).replace(/증권|투자|금융/g, ''), named = b.length >= 2 && text.includes(b);
        if (same && m.cat === '증권사 이벤트' && gap <= 10 && (near || named)) p = near && named ? 3 : near ? 2 : 1;
      } else if (a.auto === 'card') { // 연회비를 빼기 전 금액으로 적었을 수도 있어요
        const b = plain(db.get('cards', a.cd)?.issuer).replace(/카드|은행/g, ''), named = b.length >= 2 && text.includes(b), close = near || Math.abs((a.gross || 0) - sv(m)) <= 100;
        if (same && close && gap <= 10 && (named || ['캐시백·리워드', '리셀·카드적립'].includes(m.cat))) p = named ? 3 : 1;
      } else if (same && near && gap <= 3 && (m.cat === '환테크(엔화 등)' || (a.auto === 'yen' ? /엔화|환전|환테크/ : /달러|환전|환테크/).test(text))) p = 1;
      if (p && (!best || p > best.p || (p === best.p && gap < best.gap))) best = { a, m, p, gap };
    }
    if (best) out.push(best);
  }
  return out.sort((x, y) => y.m.date.localeCompare(x.m.date));
}
function conflictCard() {
  const C = conflicts(); if (!C.length) return '';
  const line = (t, e) => `<div class="cfl"><span class="pill${e.auto ? ' gold' : ''}">${t}</span><span class="grow"><b>${esc(e.source || e.cat)}</b><small>${esc(label(e.who))} · ${esc(e.date)}${!e.auto && e.memo ? ' · ' + esc(e.memo) : ''}</small></span><b class="num ${pn(sv(e))}">${sgn(sv(e))}</b></div>`;
  return `<div class="card warn"><h2>겹치는 것 같은 기록이 ${C.length}건 있어요</h2><p class="mut sm">같은 수익이 두 번 더해졌을 수 있어요. 어느 쪽을 남길지 골라 주세요.</p>
    ${C.slice(0, 5).map(({ a, m }) => { const d = `data-a="${esc(a.id)}" data-m="${esc(m.id)}"`; return `<div class="cfp">${line('자동', a)}${line('직접', m)}<div class="cfb"><button class="pri" data-act="cfAuto" ${d}>자동 기록만 남기기</button><button data-act="cfMine" ${d}>직접 적은 것만 남기기</button><button class="txt" data-act="cfBoth" ${d}>서로 다른 기록이에요</button></div></div>`; }).join('')}
    ${C.length > 5 ? `<p class="mut sm">고르면 나머지 ${C.length - 5}건이 이어서 나와요.</p>` : ''}</div>`;
}
async function solveConflict(act, a, m) {
  if (!a || !m) return;
  if (act === 'cfBoth') { await db.put('solEntries', { ...m, okWith: [...(m.okWith || []), a.id] }); toast('둘 다 그대로 둘게요', () => db.put('solEntries', m)); return; }
  // 직접 적은 쪽을 남길 때: 자동 기록을 지우면 다음에 다시 생기므로, 그 자리에 직접 적은 내용을 옮기고 '고침' 표시를 해요
  if (act === 'cfMine') await db.put('solEntries', { ...a, who: m.who, date: m.date, cat: m.cat, source: m.source, amount: m.amount, memo: m.memo || '', edited: true });
  await db.del('solEntries', m.id);
  toast(act === 'cfMine' ? '직접 적은 내용만 남겼어요' : '자동 기록만 남겼어요', async () => { await db.put('solEntries', a); await db.put('solEntries', m); });
}

/** 공모주 주인(나·엄마·아빠)에 맞는 가족. 이름으로 찾고, 없으면 새로 만들어요 */
const KIN = { mom: ['엄마', /엄마|어머니|모친|^mom$/i], dad: ['아빠', /아빠|아버지|부친|^dad$/i] };
async function kinOf(owner) {
  const k = KIN[owner]; if (!k) return S().me;
  const L = members().filter(m => m.id !== S().me), m = L.find(m => String(m.label || '').trim() === k[0]) || L.find(m => k[1].test(String(m.label || '').trim()));
  if (m) return m.id;
  const id = 'm-' + owner; await db.put('solMembers', { id, label: k[0], managed: true, order: members().length }); return id;
}
export async function autoSync(ipoSold, events = [], cards = []) {
  if (db.storeMode() === 'local' && !db.all('solEntries').length && !db.all('yenLots').length && !db.all('usdLots').length && !events.length && !cards.length) return;
  const me = S().me, have = new Set(entries().map(e => e.id));
  // 매도를 취소했거나 지운 엔화 건의 자동 수입은 지워요 (부수입에서 직접 고친 건 그대로)
  const sold = new Set(db.all('yenLots').filter(l => l.sellDate).map(l => 'yen-' + l.id));
  if (db.all('yenLots').length) for (const o of entries().filter(e => e.auto === 'yen' && e.who === me && !e.edited && !sold.has(e.id))) await db.del('solEntries', o.id);
  for (const l of db.all('yenLots').filter(l => l.sellDate)) {
    const id = 'yen-' + l.id, amt = yenGain(l);
    if (have.has(id)) { // 엔화 쪽 숫자가 바뀌면 따라 고쳐요 (부수입에서 직접 고친 건 그대로)
      const o = entries().find(e => e.id === id);
      if (o && o.auto === 'yen' && !o.edited && (o.amount !== amt || o.date !== l.sellDate)) await db.put('solEntries', { ...o, amount: amt, date: l.sellDate });
      continue;
    }
    await db.put('solEntries', { id, who: me, date: l.sellDate, kind: 'in', cat: '환테크(엔화 등)', source: `토스 엔화 매도 · 100엔당 ${(+l.sellRate).toFixed(2)}원`, amount: amt, memo: `${Math.round(l.yen).toLocaleString('ko-KR')}엔 · 매수 ${l.buyRate} → 매도 ${l.sellRate} · 자동 연동`, created: Date.now(), auto: 'yen' });
  }
  // 달러도 엔화와 똑같이: 판 건의 차익을 부수입으로
  const usold = new Set(db.all('usdLots').filter(l => l.sellDate).map(l => 'usd-' + l.id));
  if (db.all('usdLots').length) for (const o of entries().filter(e => e.auto === 'usd' && e.who === me && !e.edited && !usold.has(e.id))) await db.del('solEntries', o.id);
  for (const l of db.all('usdLots').filter(l => l.sellDate)) {
    const id = 'usd-' + l.id, amt = usdGain(l);
    if (have.has(id)) {
      const o = entries().find(e => e.id === id);
      if (o && o.auto === 'usd' && !o.edited && (o.amount !== amt || o.date !== l.sellDate)) await db.put('solEntries', { ...o, amount: amt, date: l.sellDate });
      continue;
    }
    await db.put('solEntries', { id, who: me, date: l.sellDate, kind: 'in', cat: '환테크(엔화 등)', source: `토스 달러 매도 · 1달러당 ${(+l.sellRate).toFixed(2)}원`, amount: amt, memo: `$${(+l.usd).toFixed(2)} · 매수 ${l.buyRate} → 매도 ${l.sellRate} · 자동 연동`, created: Date.now(), auto: 'usd' });
  }
  for (const { i, r } of ipoSold || []) {
    const id = 'ipo-' + i.id; if (i.virtual || !r.sh) continue;
    const who = await kinOf(i.owner);
    if (have.has(id)) { // 이미 넣은 것: 공모주 쪽에서 숫자를 고치면 따라 고쳐요 (부수입에서 직접 고친 건 그대로)
      const o = entries().find(e => e.id === id);
      if (o && o.auto === 'ipo' && !o.edited && (o.who !== who || o.amount !== Math.round(r.net) || o.date !== (r.date || o.date))) await db.put('solEntries', { ...o, who, amount: Math.round(r.net), date: r.date || o.date });
      continue;
    }
    await db.put('solEntries', { id, who, date: r.date || today(), kind: 'in', cat: '공모주', source: `${i.name} 공모주 매도`, amount: Math.round(r.net), memo: `배정 ${r.sh}주 · 이자 ${Math.round(r.interest).toLocaleString('ko-KR')}원·수수료 ${Math.round(r.fees).toLocaleString('ko-KR')}원 차감 · 자동 연동`, created: Date.now(), auto: 'ipo' });
  }
  await syncEvents(events, have);
  await syncCards(cards, have);
}

/** 카드테크에서 받은 혜택금: 연회비를 뺀 금액. 안 받은 것으로 바꾸면 자동 기록도 지워요 */
async function syncCards(cards, have) {
  const ids = new Set(cards.map(x => x.id)), n = v => Math.round(v).toLocaleString('ko-KR') + '원';
  if (db.all('cards').length) for (const o of entries().filter(e => e.auto === 'card' && !e.edited && db.get('cards', e.cd) && !ids.has(e.id))) await db.del('solEntries', o.id);
  for (const x of cards) {
    const who = await kinOf(x.owner), v = { who, date: x.date, amount: Math.round(x.net), gross: Math.round(x.get), source: `${x.name} 혜택금`.slice(0, 80), memo: `받은 혜택금 ${n(x.get)}${x.fee ? ` · 연회비 ${n(x.fee)} 차감` : ''} · 자동 연동` };
    if (!have.has(x.id)) { await db.put('solEntries', { id: x.id, kind: 'in', cat: '캐시백·리워드', ...v, created: Date.now(), auto: 'card', cd: x.c.id }); continue; }
    const o = entries().find(e => e.id === x.id); if (o && o.auto === 'card' && !o.edited && Object.keys(v).some(k => o[k] !== v[k])) await db.put('solEntries', { ...o, ...v });
  }
}

/** 증권사 이벤트에서 받은 상금: 이자와 비용을 뺀 금액. 이벤트 쪽에서 취소하면 자동 기록도 지워요 */
async function syncEvents(events, have) {
  const ids = new Set(events.map(x => x.id));
  if (db.all('events').length) for (const o of entries().filter(e => e.auto === 'event' && !e.edited && db.get('events', e.ev) && !ids.has(e.id))) await db.del('solEntries', o.id);
  const n = v => Math.round(v).toLocaleString('ko-KR') + '원';
  for (const x of events) {
    const who = await kinOf(x.owner), v = { who, date: x.date, amount: Math.round(x.net), source: `${x.name} 상금`.slice(0, 80), memo: `받은 상금 ${n(x.get)}${x.int > 0 ? ` · 이자 ${n(x.int)}` : ''}${x.fee > 0 ? ` · 비용 ${n(x.fee)}` : ''}${x.int > 0 || x.fee > 0 ? ' 차감' : ''} · 자동 연동` };
    if (!have.has(x.id)) { await db.put('solEntries', { id: x.id, kind: 'in', cat: '증권사 이벤트', ...v, created: Date.now(), auto: 'event', ev: x.e.id }); continue; }
    const o = entries().find(e => e.id === x.id); if (o && o.auto === 'event' && !o.edited && Object.keys(v).some(k => o[k] !== v[k])) await db.put('solEntries', { ...o, ...v });
  }
}

/* ---------- 렌더 ---------- */
let span = 'm'; // 'm' 한 달씩, 'y' 1년 전체
const ipoOpen = new Set();
let logOpen = false; // 내역은 접어 두고, 누를 때만 펼쳐요
/** 큰 분류: 비슷한 분류끼리 묶어서 보여 줘요. 어디에도 없는 분류는 마지막 「앱테크·기타」로 가요 */
const GROUPS = [
  ['ipo', '공모주', '📈', ['공모주', '공모주·투자 비용']],
  ['fx', '환테크', '💱', ['환테크(엔화 등)', '환전·송금 수수료']],
  ['gift', '기프티콘', '🎟️', ['기프티콘 판매', '기프티콘·상품 구매']],
  ['event', '증권사 이벤트', '🎁', ['증권사 이벤트']],
  ['div', '배당', '💰', ['배당']],
  ['card', '카드·리셀·통신사', '💳', ['리셀·카드적립', '캐시백·리워드', '통신사 사은품', '리셀 상품 구매', '카드 실적용 결제', '통신비·가입비']],
  ['class', '강의', '🎤', ['강사비·강의']],
  ['etc', '앱테크·기타', '🧩', []],
];
const groupOf = e => (GROUPS.find(g => g[3].includes(e.cat)) || GROUPS[GROUPS.length - 1])[0];
const total = l => l.reduce((a, e) => a + sv(e), 0);
const fold = (key, icon, name, sub, l, body) => { const s = total(l); return `<details class="ipoWho" data-ipow="${esc(key)}"${ipoOpen.has(key) ? ' open' : ''}><summary>${icon}<span class="grow"><b>${esc(name)}</b><small>${sub}</small></span><b class="num ${pn(s)}">${sgn(s)}</b></summary>${body}</details>`; };
/** 달마다 합계를 붙여 나눈 목록 */
const byMonth = l => [...new Set(l.map(e => e.date.slice(0, 7)))].map(k => { const m = l.filter(e => e.date.startsWith(k)); return `<div class="day gmon"><span>${+k.slice(5)}월</span><span class="num">${sgn(total(m))}</span></div><div class="dlist">${m.map(e => row(e, true)).join('')}</div>`; }).join('');
/** 그해 기록을 큰 분류로 묶은 카드: 분류를 누르면 내역, 여러 사람이면 사람별로 한 번 더 접혀 있어요 */
function groupCard(y, ms) {
  const L = entries().filter(e => (e.date || '').startsWith(y + '-') && (view === 'all' || e.who === view)).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const G = GROUPS.map(g => [g, L.filter(e => groupOf(e) === g[0])]).filter(([, l]) => l.length).sort((a, b) => total(b[1]) - total(a[1])); if (!G.length) return '';
  const mk = ymOf(cur), known = new Set(ms.map(m => m.id));
  return `<div class="card"><h2>${y}년 분류별 내역</h2><p class="mut sm">1년 동안 번 돈을 큰 분류로 묶었어요. 누르면 내역이 보여요.</p>
    ${G.map(([[id, name, icon], l]) => {
      const mon = span === 'm' ? l.filter(e => e.date.startsWith(mk)) : [];
      const P = [...ms.map(m => [m.id, m.label]), ['?', '가족']].map(([k, t]) => [k, t, l.filter(e => k === '?' ? !known.has(e.who) : e.who === k)]).filter(([, , x]) => x.length);
      const body = P.length > 1 ? `<div class="gsub">${P.map(([k, t, x]) => fold(id + '|' + k, `<span class="av" style="background:${colorOf(k)}">${esc([...t][0] || '?')}</span>`, t, `${x.length}건`, x, byMonth(x))).join('')}</div>` : byMonth(l);
      return fold(id, `<span class="av gic" aria-hidden="true">${icon}</span>`, name, `${l.length}건${mon.length ? ` · ${cur.getMonth() + 1}월 ${sgn(total(mon))}` : ''}`, l, body);
    }).join('')}</div>`;
}
export function render(el) {
  const ms = members(), scope = view === 'all' ? entries() : entries().filter(e => e.who === view);
  const yr1 = span === 'y', pm = new Date(cur); yr1 ? pm.setFullYear(pm.getFullYear() - 1) : pm.setMonth(pm.getMonth() - 1);
  const keyOf = d => yr1 ? d.getFullYear() + '-' : ymOf(d), key = keyOf(cur);
  const rows = scope.filter(e => (e.date || '').startsWith(key)).sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0));
  const sum = rows.reduce((s, e) => s + sv(e), 0), exp = -rows.filter(e => kindOf(e) === 'out').reduce((s, e) => s + sv(e), 0);
  const psum = scope.filter(e => (e.date || '').startsWith(keyOf(pm))).reduce((s, e) => s + sv(e), 0);
  const y = cur.getFullYear(), yr = scope.filter(e => (e.date || '').startsWith(y + '-')), ysum = yr.reduce((s, e) => s + sv(e), 0);
  const catOf = k => { const by = {}; rows.filter(e => kindOf(e) === k).forEach(e => by[e.cat] = (by[e.cat] || 0) + Math.abs(sv(e))); return Object.entries(by).sort((a, b) => b[1] - a[1]); };
  const barl = (list, c) => { const mx = Math.max(1, ...list.map(x => x[1])); return list.map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><i><em style="width:${Math.max(3, v / mx * 100)}%;background:${c}"></em></i><b class="num">${won(v)}</b></div>`).join(''); };
  const ci = catOf('in');
  const people = ms.map(m => [m, yr.filter(e => e.who === m.id).reduce((s, e) => s + sv(e), 0)]).filter(([, v]) => v);
  const past = rows.length ? null : scope.filter(e => e.date && e.date < key).sort((a, b) => b.date.localeCompare(a.date))[0]; // 이 달이 비었으면 가장 최근 기록으로 안내
  const none = t => `<div class="none">${t}${past ? `<br><button class="txt" data-act="solJump" data-d="${esc(past.date)}">가장 최근 기록은 ${past.date.slice(0, 4)}년 ${+past.date.slice(5, 7)}월이에요. 보러 가기 ›</button>` : ''}</div>`;
  let list = '', last = '';
  for (const e of rows) { if (e.date !== last) { list += `${last ? '</div>' : ''}<div class="dayb"><div class="day">${md(e.date)} ${wd(e.date)}요일</div>`; last = e.date; } list += row(e); }
  if (last) list += '</div>';
  const found = fq ? entries().filter(e => [e.source, e.memo, e.cat, label(e.who)].join(' ').toLowerCase().includes(fq.toLowerCase())).sort((a, b) => b.date.localeCompare(a.date)) : [];
  const inbox = inboxPending(); tidyInbox();
  el.innerHTML = `<div class="chead"><h1>부수입</h1><div class="row tight"><button data-act="solPrev" aria-label="${yr1 ? '이전 해' : '이전 달'}">‹</button><b class="num">${y}년${yr1 ? '' : ` ${cur.getMonth() + 1}월`}</b><button data-act="solNext" aria-label="${yr1 ? '다음 해' : '다음 달'}">›</button></div></div>
  <div class="seg solSpan" role="group" aria-label="보는 기간"><button data-solspan="m" aria-pressed="${!yr1}">한 달씩</button><button data-solspan="y" aria-pressed="${yr1}">1년 전체</button></div>
  <div class="chips">${[['all', '가족 전체'], ...ms.map(m => [m.id, m.label + (m.id === S().me ? ' (나)' : '')])].map(([v, t]) => `<button data-solv="${esc(v)}" aria-pressed="${v === view}">${esc(t)}</button>`).join('')}<button data-act="solMembers" class="ghost">✎ 가족 편집</button>${shareBar()}</div>
  ${conflictCard()}
  ${inbox.length ? `<div class="card move"><h2>✨ Claude가 정리한 기록 ${inbox.length}건이 왔어요</h2><p class="mut sm">${esc(inbox.map(o => o.source).filter(Boolean).slice(0, 4).join(', '))}</p><div class="row"><button class="pri grow" data-act="inboxLoad">확인하고 저장하기</button></div></div>` : ''}
  ${canShare() && pendingJoin() && !db.shareState().book ? `<div class="card move"><h2>부수입 장부에 초대받았어요</h2><p class="mut sm">참여하면 초대한 사람과 부수입 기록을 함께 보고 적을 수 있어요. 엔화·공모주·자산은 각자 따로예요.</p><div class="row"><button class="pri grow" data-act="solShare">참여하기</button><button data-act="joinDismiss">나중에</button></div></div>` : ''}
  <div class="grid2 wide-left">
    <div class="card hero sm"><span class="lab">${view === 'all' ? '가족 전체 · ' : esc(label(view)) + ' · '}${yr1 ? y + '년' : cur.getMonth() + 1 + '월'} 순수익</span><div class="fig num">${sgn(sum)}</div>
      <div class="delta">${psum ? `${yr1 ? '지난해' : '지난달'}보다 ${won(sum - psum)} ${sum >= psum ? '더 벌었어요' : '적어요'}${yr1 ? '' : ' · '}` : ''}${yr1 ? '' : `${y}년 누적 ${sgn(ysum)}`}</div>
      ${exp ? `<p class="mut sm">예전에 지출로 적은 ${won(exp)}을 뺀 금액이에요.</p>` : ''}</div>
    <div class="card"><div class="chead"><h2>기록하기</h2><div class="row tight"><label class="btn file ai">캡처 첨부<input type="file" id="solFile" accept="image/*" multiple hidden></label><button class="ai" data-act="solAdd">직접 추가</button></div></div>
      <div class="qbtns noai-only">${cc.button('sol', 'solPics', '📷 캡처 읽기')}<button type="button" data-act="solMic">🎤 말하기</button><button type="button" data-act="solAdd">✏️ 직접</button></div>
      <p class="mut sm noai-only">${cc.on() ? '「캡처 읽기」를 누르면 Claude가 사진을 읽고' : '캡처를 올리면 필요한 부분만 잘라 앱 안에서 바로 읽고'}, 분류·금액·내용을 정리해 줘요. 확인하고 「넣기」 한 번이면 저장 끝! <span class="sub2">부수입 AI에게 묻기(Claude 웹)를 쓸 때만 <button class="txt" data-act="solBookCopy">📋 장부 복사</button> → <a href="${AI_URL}" target="_blank" rel="noopener">열기 ›</a></span></p>
      <textarea id="solMemo" class="ai" placeholder="캡처를 올리거나 적어 주세요.&#10;예) 니콘내콘 기프티콘 판매 4,300원">${esc(memoText)}</textarea>
      <div class="thumbs">${imgs.map((f, i) => `<span><img src="${f.url}" alt="첨부 ${i + 1}"><button type="button" data-act="solImgRm" data-i="${i}" aria-label="빼기">×</button></span>`).join('')}</div>
      <div class="row ai"><button class="pri grow" data-act="solAi">AI로 정리하기</button></div><p class="mut sm" id="solStatus"></p>
      ${cands.length ? `<div class="cands">${cands.map((c, i) => `<div class="cand"><b>${i + 1}. ${kindOf(c) === 'out' ? '지출' : '수입'} ${won(c.amount)} · ${esc(c.cat)}</b><small>${esc(c.date)} · ${esc(label(c.who))} · ${esc(c.source)}${c.memo ? ' · ' + esc(c.memo) : ''}${c._dup ? ' · <span class="neg">같은 기록이 이미 있어요</span>' : ''}</small><div class="row tight"><button type="button" class="txt" data-act="candEdit" data-i="${i}">고치기</button><button type="button" class="txt dan" data-act="candRm" data-i="${i}">빼기</button></div></div>`).join('')}</div><div class="row"><button class="pri" data-act="candSave">모두 저장</button><button data-act="candClear">취소</button></div>` : ''}
    </div>
  </div>
  <div class="grid2">
    <div class="card"><h2>분류별</h2>${people.length > 1 && view === 'all' ? `<p class="sub">사람별 ${y}년 순수익</p>${people.map(([m, v]) => `<div class="catbar"><span><i class="dot" style="background:${colorOf(m.id)}"></i>${esc(m.label)}</span><i><em style="width:${Math.max(3, Math.abs(v) / Math.max(...people.map(p => Math.abs(p[1]))) * 100)}%;background:${colorOf(m.id)}"></em></i><b class="num ${pn(v)}">${sgn(v)}</b></div>`).join('')}` : ''}
      ${ci.length ? `<p class="sub">어디서 벌었나</p>${barl(ci, 'var(--s3)')}` : ''}${!ci.length ? none(yr1 ? '이 해에 번 기록이 없어요.' : '이 달에 번 기록이 아직 없어요.') : ''}</div>
    <div class="card"><h2>${y}년 월별 순수익</h2><div id="solBars" class="chart"></div></div>
  </div>
  ${groupCard(y, ms)}
  <details class="card solLog" data-sollog${logOpen ? ' open' : ''}><summary><span class="grow"><h2>날짜순 내역·찾기</h2><small>${yr1 ? y + '년' : cur.getMonth() + 1 + '월'} 기록 ${rows.length}건 · 누르면 ${logOpen ? '접혀요' : '펼쳐요'}</small></span><b class="num ${pn(sum)}">${sgn(sum)}</b></summary>
    <div class="row solFind"><input id="solQ" type="search" placeholder="기록 찾기 (예: 공모주, 니콘내콘)" value="${esc(fq)}"><button class="txt" data-act="solCsv">CSV 복사</button></div>
    <div class="dlist">${fq ? `<p class="sub">찾은 기록 ${found.length}건 · 합계 ${sgn(found.reduce((s, e) => s + sv(e), 0))}</p>${found.slice(0, 60).map(e => row(e, true)).join('') || '<div class="none">찾는 기록이 없어요.</div>'}` : (list || none(yr1 ? '이 해의 기록이 없어요.' : '이 달의 기록이 없어요. 캡처를 올리거나 직접 추가해 보세요.'))}</div></details>
  <button class="fab pri noai-only" data-act="solCap" aria-label="부수입 기록 추가">＋ 기록</button>`;
  bars($('#solBars'), [...Array(12)].map((_, m) => ({ label: m + 1 + '', y: yr.filter(e => +e.date.slice(5, 7) === m + 1).reduce((s, e) => s + sv(e), 0), title: `${y}년 ${m + 1}월` })), { pos: '#9887ef' });
}
function row(e, withDate) {
  const v = sv(e), l = label(e.who);
  return `<button class="item" data-act="solEdit" data-id="${esc(e.id)}"><span class="av" style="background:${colorOf(e.who)}">${esc([...l][0] || '?')}</span><span class="t"><b>${esc(e.source || e.cat)}</b><small>${withDate ? esc(e.date) + ' · ' : ''}${esc(l)} · ${kindOf(e) === 'out' ? '지출 · ' : ''}${esc(e.cat)}${e.memo ? ' · ' + esc(e.memo) : ''}</small></span><span class="a num ${v < 0 ? 'neg' : 'pos'}">${v < 0 ? '−' : '+'}${won(v)}</span></button>`;
}

/* ---------- 입력 ---------- */
function entrySheet(e, onSave) {
  const k0 = kindOf(e), ms = members();
  openSheet(`<h2>${onSave ? '항목 고치기' : e.created ? '기록 수정' : '기록 추가'}</h2>
    ${k0 === 'out' ? `<p class="mut sm">예전에 지출로 적은 기록이에요. 번 돈이면 「수입」으로 바꿔 주세요.</p><div class="seg" role="group"><button type="button" data-kind="in" aria-pressed="false">수입</button><button type="button" data-kind="out" aria-pressed="true">지출</button></div>` : ''}<input type="hidden" name="kind" value="${k0}">
    <div class="form" style="margin-top:12px">${select('who', '누구', e.who || S().me, ms.map(m => [m.id, m.label]))}${field('date', '날짜', e.date || today(), 'date')}${moneyIn('amount', '금액(원)', Math.abs(e.amount || 0))}
      <label>분류<select name="cat" id="solCat">${(k0 === 'out' ? CATS_OUT : CATS_IN).map(c => `<option${c === e.cat ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      ${field('source', '내용', e.source, 'text', 'maxlength="120" placeholder="예) 니콘내콘 · 스타벅스 아메리카노 판매"')}${field('memo', '메모', e.memo, 'text', 'maxlength="200"')}</div>
    <div class="sact">${!onSave && db.get('solEntries', e.id) ? `<button type="button" class="dan" data-act="solDel" data-id="${esc(e.id)}">삭제</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async fd => {
      const k = fd.get('kind'), amt = num(fd.get('amount')); if (!amt) return toast('금액을 넣어 주세요');
      const n = { ...e, id: e.id || uid(), who: fd.get('who'), date: fd.get('date') || today(), kind: k, cat: fixCat(k, fd.get('cat')), source: String(fd.get('source')).trim(), amount: Math.abs(amt), memo: String(fd.get('memo')).trim(), created: e.created || Date.now(), ...(e.auto ? { edited: true } : {}) };
      closeSheet(); if (onSave) { onSave(n); return; } await db.put('solEntries', n); toast('저장했어요');
      const d = new Date(n.date + 'T00:00'); if (ymOf(d) !== ymOf(cur)) cur = new Date(d.getFullYear(), d.getMonth(), 1);
    });
  $$('#sForm [data-kind]').forEach(b => b.onclick = () => { const k = b.dataset.kind; $('#sForm').kind.value = k; $$('#sForm [data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#solCat').innerHTML = (k === 'out' ? CATS_OUT : CATS_IN).map(c => `<option>${esc(c)}</option>`).join(''); });
}
function membersSheet() {
  const ms = members(), me = S().me;
  openSheet(`<h2>가족 편집</h2><p class="mut sm">기록을 대신 적어 줄 가족을 추가하거나 이름을 바꿀 수 있어요. 순서는 숫자가 작을수록 앞이에요.</p>
    ${ms.map((m, i) => `<div class="row"><label class="grow">이름<input name="l_${esc(m.id)}" value="${esc(m.label)}" maxlength="12"></label><label style="width:5em">순서<input name="o_${esc(m.id)}" inputmode="numeric" value="${m.id === me ? 0 : m.order ?? i}"></label>${m.id === me ? '' : `<button type="button" class="txt dan" data-act="memberDel" data-id="${esc(m.id)}">삭제</button>`}</div>`).join('')}
    <div class="row"><label class="grow">새 가족<input name="newLabel" maxlength="12" placeholder="예) 엄마"></label></div>
    <div class="sact"><button type="button" data-act="close">닫기</button><button class="pri">저장</button></div>`,
    async fd => {
      for (const m of ms) { const l = String(fd.get('l_' + m.id) || '').trim(); if (l) await db.put('solMembers', { ...m, label: l, order: num(fd.get('o_' + m.id)) }); }
      const nl = String(fd.get('newLabel') || '').trim(); if (nl) await db.put('solMembers', { id: 'm-' + uid(), label: nl, managed: true, order: ms.length });
      closeSheet(); toast('저장했어요');
    });
}


/* ---------- 함께 쓰기 (공유 장부) ---------- */
const canShare = () => db.storeMode() === 'cloud' && db.provider() === 'Firebase';
const pendingJoin = () => sessionStorage.getItem('joinCode') || '';
const shareLink = c => location.origin + location.pathname + '#join=' + c;
const shareNames = () => { const { info } = db.shareState(); return (info?.members || []).map(u => info.names?.[u] || '이름 없음'); };
/** 가족 칩 줄 끝의 작은 「초대」 버튼 */
function shareBar() {
  if (!canShare()) return '';
  if (db.shareState().book) return `<button data-act="solShare" class="ghost">👥 ${shareNames().length || 1}명이 함께 써요</button>`;
  return `<button data-act="solShare" class="ghost">👥 초대</button>`;
}
/** 초대하기: 공유 장부가 없으면 만들고, 바로 보내기 창을 띄워요 */
async function invite(b) {
  if (!db.shareState().book) {
    if (b) b.disabled = true; toast('초대 링크를 만드는 중이에요…');
    try { await db.createBook(); } catch (err) { console.error(err); if (b) b.disabled = false; toast('초대 링크를 만들지 못했어요. 잠시 후 다시 해 주세요'); return; }
  }
  shareSheet();
}
async function sendLink() {
  const url = shareLink(db.shareState().book), text = '부수입 장부 함께 써요! 링크를 열고 구글로 로그인하면 바로 참여돼요.';
  if (navigator.share) { try { await navigator.share({ title: '굴려굴려 부수입 함께 쓰기', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text + '\n' + url); toast('링크를 복사했어요. 카톡 등에 붙여 넣어 보내 주세요'); } catch { $('#shareLink')?.select(); toast('링크를 길게 눌러 복사해 주세요'); }
}
function shareSheet() {
  const { book, info } = db.shareState();
  if (book) {
    const names = shareNames();
    openSheet(`<h2>👥 부수입 장부 초대하기</h2><p>지금 <b>${names.length || 1}명</b>이 이 장부를 함께 써요${names.length ? ': ' + names.map(esc).join(', ') : ''}.</p>
      <ol class="steps sm"><li>아래 <b>「카톡 등으로 보내기」</b>를 눌러 초대할 사람에게 보내요.</li><li>받은 사람이 링크를 열고 <b>구글로 로그인</b>하면</li><li>부수입 탭에서 <b>「참여하기」</b>만 누르면 끝!</li></ol>
      <p class="mut sm">함께 보는 건 부수입뿐이고 엔화·공모주·자산·가계부는 각자 따로예요.</p>
      <label>초대 링크<input id="shareLink" readonly value="${esc(shareLink(book))}"></label>
      <div class="row"><button type="button" class="pri grow" data-act="shareSend">📤 카톡 등으로 보내기</button><button type="button" data-act="shareCopy">링크 복사</button></div>
      <div class="sact"><button type="button" class="dan" data-act="shareLeave">함께 쓰기 그만하기</button><button type="button" data-act="close">닫기</button></div>`);
    return;
  }
  openSheet(`<h2>부수입 함께 쓰기</h2><p class="mut sm">가족·친구와 부수입 장부를 함께 쓸 수 있어요. 함께 보는 건 부수입뿐이고, 엔화·공모주·자산은 각자 자기 것만 보여요.</p>
    <h3>내가 초대하기</h3><p class="mut sm">지금 내 부수입 기록을 담은 공유 장부를 만들고, 초대 링크를 보낼 수 있어요.</p>
    <div class="row"><button type="button" class="pri grow" data-act="shareInvite">👥 초대 링크 만들기</button></div>
    <h3 style="margin-top:22px">초대받았어요</h3><label>초대 링크 또는 코드<input name="code" value="${esc(pendingJoin())}" placeholder="받은 링크를 붙여넣기"></label>
    <label class="item chk"><input type="checkbox" name="withMine" checked><span class="t"><b>내 기존 부수입 기록도 함께 옮기기</b><small>끄면 내 기록은 내 개인 장부에만 남아요.</small></span></label>
    <div class="row"><button class="grow">참여하기</button></div>
    <div class="sact"><button type="button" data-act="close">닫기</button></div>`,
    async fd => {
      const code = String(fd.get('code') || '').trim(); if (!code) return toast('초대 링크나 코드를 넣어 주세요');
      toast('참여하는 중이에요…');
      try { await db.joinBook(code, !!fd.get('withMine')); sessionStorage.removeItem('joinCode'); closeSheet(); toast('함께 쓰기를 시작했어요'); }
      catch (e) { console.error(e); toast(e?.message === 'code' ? '초대 코드가 맞지 않아요' : '참여하지 못했어요. 잠시 후 다시 해 주세요'); }
    });
}

/* ---------- 부수입 AI(Claude)에서 복사한 기록 붙여넣기 ---------- */
function pasteSheet() {
  openSheet(`<h2>붙여넣기</h2><p class="mut sm">✨ AI 정리(Claude)에서 <b>복사</b>한 글을 아래 칸을 길게 눌러 붙여 넣으세요.</p>
    <textarea name="code" rows="5" placeholder="SOLSOL1:로 시작하는 글"></textarea><p class="neg sm" id="pasteErr"></p>
    <div class="row"><button class="pri grow" type="submit">넣기</button><button type="button" data-act="close">닫기</button></div>`, fd => {
    const items = decodeCode(fd.get('code'));
    if (!items) { $('#pasteErr').textContent = '복사한 글이 아니에요. 부수입 AI에서 다시 복사해 주세요.'; return false; }
    const n = takeItems(items); closeSheet(); toast(n ? `${n}건을 불러왔어요. 확인하고 저장하세요.` : '이미 저장된 기록이에요.'); rerender();
  });
}

/* ---------- AI 정리 ---------- */
async function aiRead() {
  const text = $('#solMemo').value.trim(), st = $('#solStatus');
  if (!text && !imgs.length) { st.textContent = '캡처를 첨부하거나 내용을 적어 주세요.'; return; }
  const sample = await db.sampleApi(); if (!sample) { st.textContent = 'AI 정리는 Claude 안에서 열었을 때만 돼요. “직접 추가”를 써 주세요.'; return; }
  st.textContent = '정리하는 중…';
  const prompt = `너는 한국인 사용자의 '부수입 가계부' 정리 도우미다. 오늘은 ${today()}이다.
아래 메모와 첨부 캡처(앱 알림, 거래내역, 판매완료 화면, 문자 등)에서 사용자가 번 돈(수입)만 항목별로 모두 뽑아라. 사거나 낸 돈은 넣지 마라. kind는 언제나 "in".
분류(cat): ${CATS_IN.join(', ')}.
규칙: amount는 원화 양수 정수(수입 손실만 음수). 공모주·환테크는 매도금액이 아니라 차익만. 같은 물건을 산 값과 판 값이 함께 있으면 그 차액만. 외화는 환율이 있으면 원화로, 없으면 memo에 '환산 필요'. 포인트 1점=1원. 날짜는 YYYY-MM-DD, 모르면 오늘. 배당금은 '배당', 기프티콘·상품권 판매는 '기프티콘 판매', 증권사 이벤트 지원금은 '증권사 이벤트'. 내 계좌끼리 이체, 광고, 잔액은 제외. source는 어디서 무엇으로 번 돈인지 짧게.
JSON 배열만 출력: [{"kind":"in","date":"YYYY-MM-DD","cat":"분류","source":"...","amount":0,"memo":"..."}]. 없으면 [].
사용자 메모:
"""${text || '(없음, 첨부 캡처만 분석)'}"""`;
  try {
    const opts = {}; if (imgs.length) opts.images = await Promise.all(imgs.slice(0, 6).map(f => shrink(f.blob, 1600)));
    let out = await sample.json(prompt, opts); if (out && !Array.isArray(out)) out = out.items || out.entries || [];
    const who = view === 'all' ? S().me : view;
    const got = (out || []).filter(o => o && o.kind !== 'out').map(o => ({ id: uid(), who, date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : today(), kind: 'in', cat: fixCat('in', o.cat), source: String(o.source || ''), amount: Math.abs(Math.round(+o.amount || 0)), memo: String(o.memo || '') })).filter(g => g.amount);
    for (const g of got) g._dup = entries().some(e => e.date === g.date && kindOf(e) === g.kind && Math.abs(+e.amount) === g.amount);
    cands = cands.concat(got); st.textContent = got.length ? `${got.length}건을 찾았어요. 확인 후 저장하세요.` : '번 돈 항목을 찾지 못했어요.';
    rerender();
  } catch (e) { st.textContent = e?.code === 'not_granted' ? 'AI 사용이 허용되지 않았어요.' : e?.code === 'rate_limited' ? '잠시 후 다시 시도해 주세요.' : '정리하지 못했어요.'; }
}


/* ---------- ⚡ 기록 창: 사진(자르기)·말·글 → 확인 → 바로 저장 (js/capture.js) ---------- */
const SOLK_IN = [['기프티콘 판매', /기프티콘|니콘내콘|팔라고|기프팅|상품권\s*판매|판매\s*완료|정산/], ['증권사 이벤트', /증권|이벤트|지원금|축하금|리워드\s*지급/], ['배당', /배당/], ['공모주', /공모주|청약/], ['강사비·강의', /강사|강의|강연|원고료/], ['환테크(엔화 등)', /엔화|환전|달러|외화|환테크/], ['리셀·카드적립', /리셀|크림|KREAM|적립/i], ['통신사 사은품', /통신사|사은품|번호이동/], ['앱테크·포인트', /앱테크|포인트|캐시워크|만보|토스\s*행운|출석/], ['캐시백·리워드', /캐시백|리워드|페이백/]];
const CAP = {
  k: 'sol',
  title: '부수입 기록', hint: '예) 니콘내콘 기프티콘 판매 4300원',
  kinds: [['in', '수입']], cats: () => CATS_IN,
  // 번 돈만 적어요: 사거나 낸 돈 같은 줄은 체크를 꺼서 보여 주고, 체크하면 수입으로 들어가요
  cost: (t, k) => /판매|팔았|팔아|수익|입금|받|지급|정산|당첨|배당|캐시백|적립|환급/.test(t) ? false : /구매|샀|사서|결제|수수료|택배|배송|가입비|요금|출금|이체/.test(t) || (k === 'out' && /승인|일시불/.test(t)),
  kind: () => 'in',
  guess: t => { for (const [c, re] of SOLK_IN) if (re.test(t)) return c; return '기타'; },
  extra: (r, i) => { const ms = members(), w = view === 'all' ? S().me : view; return ms.length > 1 ? `<select name="who${i}" aria-label="누구">${ms.map(m => `<option value="${esc(m.id)}"${m.id === w ? ' selected' : ''}>${esc(m.label)}</option>`).join('')}</select>` : ''; },
  dup: r => entries().some(e => e.date === r.date && kindOf(e) === r.kind && Math.abs(+e.amount) === r.amount),
  save: async list => {
    const ids = [], ms = new Set(members().map(m => m.id)), w = view === 'all' ? S().me : view;
    for (const r of list) { const id = uid(), who = r.get('who'); await db.put('solEntries', { id, who: ms.has(who) ? who : w, date: r.date, kind: r.kind, cat: r.cat, source: r.memo.slice(0, 80), amount: r.amount, memo: '', created: Date.now(), by: 'quick' }); ids.push(id); }
    const d = list[0].date; cur = new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, 1); rerender();
    return async () => { for (const id of ids) await db.del('solEntries', id); toast('되돌렸어요'); };
  },
  manual: () => entrySheet({ who: view === 'all' ? S().me : view, kind: 'in', cat: '기타' }),
};
export const openCapture = () => cap.open(CAP);
export const takeClaude = items => cap.takeClaude(CAP, items);

/* ---------- 이벤트 ---------- */
const rerender = () => render($('section[data-v=sol]'));
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-solv],[data-solspan]'); if (!b) return;
  if (b.dataset.solspan) { span = b.dataset.solspan; rerender(); return; }
  if (b.dataset.solv) { view = b.dataset.solv; rerender(); return; }
  const a = b.dataset.act, id = b.dataset.id, i = +b.dataset.i;
  const step = n => { span === 'y' ? cur.setFullYear(cur.getFullYear() + n) : cur.setMonth(cur.getMonth() + n); rerender(); };
  if (a === 'solPrev') step(-1);
  else if (a === 'solNext') step(1);
  else if (a === 'solJump') { const [Y, M] = b.dataset.d.split('-').map(Number); cur = new Date(Y, M - 1, 1); rerender(); }
  else if (a === 'solAdd') entrySheet({ who: view === 'all' ? S().me : view, kind: 'in', cat: '기타' });
  else if (a === 'solEdit') { const it = db.get('solEntries', id); if (it) entrySheet(it); }
  else if (a === 'solDel') confirmTwice(b, async () => { closeSheet(); const old = await db.del('solEntries', id); toast('삭제했어요', () => db.put('solEntries', old)); });
  else if (['cfAuto', 'cfMine', 'cfBoth'].includes(a)) { await solveConflict(a, db.get('solEntries', b.dataset.a), db.get('solEntries', b.dataset.m)); rerender(); }
  else if (a === 'solMembers') membersSheet();
  else if (a === 'solShare') shareSheet();
  else if (a === 'joinDismiss') { sessionStorage.removeItem('joinCode'); rerender(); }
  else if (a === 'shareCopy') { const t = $('#shareLink').value; try { await navigator.clipboard.writeText(t); toast('링크를 복사했어요. 카톡 등으로 보내 주세요'); } catch { $('#shareLink').select(); toast('링크를 길게 눌러 복사해 주세요'); } }
  else if (a === 'shareInvite') invite(b);
  else if (a === 'shareSend') sendLink();
  else if (a === 'shareCreate') { b.disabled = true; toast('공유 장부를 만드는 중이에요…'); try { await db.createBook(); toast('만들었어요. 이제 초대 링크를 보내 보세요'); shareSheet(); } catch (err) { console.error(err); b.disabled = false; toast('만들지 못했어요. 잠시 후 다시 해 주세요'); } }
  else if (a === 'shareLeave') confirmTwice(b, async () => { closeSheet(); await db.leaveBook(); toast('함께 쓰기를 그만뒀어요. 내 개인 장부로 돌아왔어요'); });
  else if (a === 'memberDel') confirmTwice(b, async () => { const n = entries().filter(x => x.who === id).length; if (n) { toast(`기록이 ${n}건 있어 삭제하지 않았어요. 기록을 먼저 옮기거나 지워 주세요.`); return; } closeSheet(); await db.del('solMembers', id); toast('삭제했어요'); });
  else if (a === 'solAi') aiRead();
  else if (a === 'solMic') cap.mic(CAP);
  else if (a === 'solCap') cap.open(CAP);
  else if (a === 'solImgRm') { const it = imgs.splice(i, 1)[0]; if (it) URL.revokeObjectURL(it.url); rerender(); }
  else if (a === 'candRm') { cands.splice(i, 1); rerender(); }
  else if (a === 'candEdit') entrySheet(cands[i], n => { cands[i] = n; rerender(); });
  else if (a === 'candClear') { const ids = [...inboxUsed]; cands = []; inboxUsed = new Set(); for (const x of ids) await db.del('solInbox', x); rerender(); }
  else if (a === 'inboxLoad') { const docs = db.all('solInbox').filter(d => !inboxUsed.has(d.id)); for (const d of docs) { inboxUsed.add(d.id); takeItems(d.items); } rerender(); $('.cands')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
  else if (a === 'solPaste') pasteSheet();
  else if (a === 'solBookCopy') {
    const clean = v => String(v ?? '').replace(/[|\n\r]+/g, ' ').trim();
    const rows = entries().slice().sort((x, y) => (x.date || '').localeCompare(y.date || '')).map(e => [clean(e.date), kindOf(e), clean(e.cat), clean(e.source), Math.round(Math.abs(+e.amount || 0)), clean(e.who), clean(e.memo).slice(0, 60)].join('|')).join('\n');
    const data = { at: Date.now(), me: S().me, members: members().map(m => ({ id: m.id, label: m.label })), rows };
    const code = 'SOLBOOK1:' + btoa(Array.from(new TextEncoder().encode(JSON.stringify(data)), c => String.fromCharCode(c)).join(''));
    try { await navigator.clipboard.writeText(code); toast(`장부 ${entries().length}건을 복사했어요. 부수입 AI의 「장부 붙여넣기」에 붙여 넣으세요`); }
    catch { openSheet(`<h2>장부 복사</h2><p class="mut sm">아래 글을 길게 눌러 「모두 선택」 → 「복사」 하세요.</p><textarea rows="5" readonly>${esc(code)}</textarea><div class="sact"><button type="button" data-act="close">닫기</button></div>`); }
  }
  else if (a === 'candSave') { const ok = cands.filter(c => c.amount); for (const c of ok) { const { _dup, _src, ...r } = c; await db.put('solEntries', { ...r, created: Date.now() }); } const used = [...inboxUsed]; inboxUsed = new Set(); for (const x of used) await db.del('solInbox', x); cands = []; imgs = []; memoText = ''; toast(`${ok.length}건 저장했어요`); rerender(); }
  else if (a === 'solCsv') {
    const src = view === 'all' ? entries() : entries().filter(e => e.who === view);
    const rows = [['날짜', '누구', '구분', '분류', '내용', '금액', '메모'], ...src.sort((a, b) => a.date.localeCompare(b.date)).map(e => [e.date, label(e.who), kindOf(e) === 'out' ? '지출' : '수입', e.cat, e.source, sv(e), e.memo])];
    const t = rows.map(r => r.map(v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(',')).join('\n');
    try { await navigator.clipboard.writeText(t); toast('CSV를 복사했어요. 엑셀·구글시트에 붙여넣기 하세요'); } catch { toast('복사가 막혔어요'); }
  }
});
document.addEventListener('change', e => { if (e.target.id === 'solPics') { const f = [...e.target.files]; e.target.value = ''; cap.pics(CAP, f); return; } if (e.target.id === 'solFile') { for (const f of e.target.files) imgs.push({ blob: f, url: URL.createObjectURL(f) }); e.target.value = ''; rerender(); } });
let qT; document.addEventListener('input', e => { if (e.target.id === 'solMemo') memoText = e.target.value; if (e.target.id === 'solQ') { clearTimeout(qT); qT = setTimeout(() => { fq = e.target.value.trim(); rerender(); const n = $('#solQ'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 250); } });

/** 홈 화면용: 올해 월별 [공모주, 엔화, 그 밖] 순수익 (가족 전체) */
export function byCatMonthly() {
  const y = String(new Date().getFullYear()), M = [...Array(12)].map(() => [0, 0, 0]);
  for (const e of entries()) {
    if (!(e.date || '').startsWith(y)) continue;
    const k = ['공모주', '공모주·투자 비용'].includes(e.cat) ? 0 : ['환테크(엔화 등)', '환전·송금 수수료'].includes(e.cat) ? 1 : 2;
    M[+e.date.slice(5, 7) - 1][k] += sv(e);
  }
  return M;
}
document.addEventListener('toggle', e => { const d = e.target.dataset, w = d?.ipow; if (d && 'sollog' in d) { logOpen = e.target.open; const t = e.target.querySelector('summary small'); if (t) t.textContent = t.textContent.replace(/누르면 .*$/, logOpen ? '누르면 접혀요' : '누르면 펼쳐요'); } if (w) e.target.open ? ipoOpen.add(w) : ipoOpen.delete(w); }, true);
