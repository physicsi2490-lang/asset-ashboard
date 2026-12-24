// 가계부(자산 증식): 매일 수입·지출을 적고, 일·월·년 합계와 자산이 얼마나 늘었는지 그래프로 봅니다.
// 소비 패턴과 조언: 매주 월요일 Claude가 쓴 리포트(settings/bookTips)를 보여 주고, 없으면 앱이 직접 계산해요.
import * as db from './db.js?v=202612250730';
import { esc, num, uid, today, won, man, addMonths, addDays } from './util.js?v=202612250730';
import { $, $$, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, signed, pn } from './ui.js?v=202612250730';
import { bars, area, donut } from './charts.js?v=202612250730';
import * as qk from './quick.js?v=202612250730';
import * as cap from './capture.js?v=202612250730';
import * as stk from './stocks.js?v=202612250730';
import * as inv from './invest.js?v=202612250730';
import * as cc from './claudecap.js?v=202612250730';
import * as hn from './homenote.js?v=202612250730';

export const IN = ['월급', '부수입', '용돈', '이자·배당', '환급·지원금', '기타 수입'];
export const OUT = ['식비', '카페·간식', '장보기', '교통·차량', '주거·관리비', '통신', '쇼핑', '의료·건강', '교육', '경조사·선물', '여가·여행', '보험', '구독', '기타 지출'];
/** 내가 만든 분류(settings/book.cats)를 '기타' 앞에 끼워 넣어요 */
export const catsOf = k => { if (k === 'inv') return inv.TYPES; const base = k === 'in' ? IN : OUT, add = ((db.get('settings', 'book') || {}).cats || {})[k === 'in' ? 'in' : 'out'] || []; return [...base.slice(0, -1), ...add.filter(c => c && !base.includes(c)), base[base.length - 1]]; };
const isJoint = e => e.scope === 'joint';
const ICON = { 월급: '💼', 부수입: '✦', 용돈: '🎁', '이자·배당': '📈', '환급·지원금': '↩', '기타 수입': '＋', 식비: '🍚', '카페·간식': '☕', 장보기: '🛒', '교통·차량': '🚌', '주거·관리비': '🏠', 통신: '📱', 쇼핑: '🛍', '의료·건강': '💊', 교육: '📚', '경조사·선물': '💐', '여가·여행': '✈', 보험: '🛡', 구독: '🔁', '기타 지출': '·', ...inv.ICON };
const PAL = ['#ff6b6b', '#e76624', '#d28e05', '#e24d8b', '#9887ef', '#338ced', '#00a888', '#0aac23', '#8d96a5'];
const pad = n => String(n).padStart(2, '0');
/** 수입 in · 지출 out · 투자 inv (자산으로 옮긴 돈이라 수입·지출 합계에는 0원) */
const kindOf = e => e.kind === 'in' || e.kind === 'inv' ? e.kind : 'out';
const sv = e => kindOf(e) === 'inv' ? 0 : kindOf(e) === 'in' ? +e.amount || 0 : -Math.abs(+e.amount || 0);
const wd = d => '일월화수목금토'[new Date(d + 'T00:00').getDay()];
const S = () => ({ withSol: true, ...(db.get('settings', 'book') || {}) });

let mode = 'm', cur = today().slice(0, 7), yr = +today().slice(0, 4), day = today(), q = '', pick = null; // pick: 「어디에 썼나/어디서 벌었나」에서 누른 분류 {ym, kind, label}

/** 부수입(순수익)을 날짜별 수입으로 합치기: 내 기록만 */
function solRows() {
  if (!S().withSol) return [];
  const me = (db.get('settings', 'sol') || {}).me || 'me';
  return db.all('solEntries').filter(e => e.who === me && e.date).map(e => ({ id: 'sol-' + e.id, date: e.date, kind: e.kind === 'out' ? 'out' : 'in', cat: e.kind === 'out' ? '기타 지출' : '부수입', amount: Math.abs(+e.amount || 0) * (e.kind !== 'out' && +e.amount < 0 ? -1 : 1), memo: e.source || e.cat, sol: true }));
}
const all = () => db.all('book').concat(solRows());
export const rows = all;
const sum = l => l.reduce((s, e) => s + sv(e), 0);
const inc = l => l.filter(e => kindOf(e) === 'in').reduce((s, e) => s + sv(e), 0);
const exp = l => -l.filter(e => kindOf(e) === 'out').reduce((s, e) => s + sv(e), 0);
const ofYm = (l, ym) => l.filter(e => e.date?.startsWith(ym));

export function summary() { const m = ofYm(all(), today().slice(0, 7)); return { inc: inc(m), exp: exp(m), net: sum(m) }; }

/* ---------- 소비 패턴과 팁 (앱이 계산) ---------- */
function insights(E, ym) {
  const m = ofYm(E, ym).filter(e => kindOf(e) === 'out'), out = [], tips = [];
  const prev = [1, 2, 3].map(k => ofYm(E, addMonths(ym, -k)).filter(e => kindOf(e) === 'out'));
  const by = l => l.reduce((o, e) => (o[e.cat] = (o[e.cat] || 0) + Math.abs(+e.amount || 0), o), {});
  const now = by(m), avg = {}; prev.forEach(l => Object.entries(by(l)).forEach(([c, v]) => avg[c] = (avg[c] || 0) + v / 3));
  const isNow = ym === today().slice(0, 7), dayN = isNow ? +today().slice(8) : new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate();
  const mInc = inc(ofYm(E, ym)), mExp = exp(ofYm(E, ym));
  if (mInc > 0) { const r = (mInc - mExp) / mInc; out.push(`저축률 <b>${Math.round(r * 100)}%</b> (수입 중 남긴 돈)`); if (r < .2) tips.push('저축률이 20%보다 낮아요. 월급날 바로 20%를 다른 통장으로 옮겨 두는 "먼저 저축"을 해 보세요.'); }
  const iv = inv.total(ofYm(E, ym)); if (iv > 0) out.push(`투자로 옮긴 돈 <b>${won(iv)}</b>${mInc > 0 ? ` (수입의 ${Math.round(iv / mInc * 100)}%)` : ''}`);
  const jo = exp(m.filter(isJoint)); if (jo > 0) out.push(`👫 공동 지출 <b>${won(jo)}</b> · 👤 개인 지출 <b>${won(mExp - jo)}</b>`);
  const top = Object.entries(now).sort((a, b) => b[1] - a[1]);
  if (top[0]) out.push(`가장 많이 쓴 곳은 <b>${esc(top[0][0])}</b> ${won(top[0][1])} (지출의 ${Math.round(top[0][1] / Math.max(1, mExp) * 100)}%)`);
  for (const [c, v] of top) {
    const a = avg[c]; const proj = isNow ? v / Math.max(1, dayN) * new Date(+ym.slice(0, 4), +ym.slice(5), 0).getDate() : v;
    if (a > 10000 && proj > a * 1.3) { out.push(`<b>${esc(c)}</b> 지출이 최근 3달 평균보다 ${Math.round((proj / a - 1) * 100)}% 많아요${isNow ? ' (이 속도라면)' : ''}`); tips.push(`${c}에 이번 달 예산을 ${man(Math.round(a / 1e4) * 1e4)}원 정도로 정해 두면 평소 수준으로 돌아갈 수 있어요.`); break; }
  }
  const cafe = m.filter(e => e.cat === '카페·간식');
  if (cafe.length >= 8) tips.push(`카페·간식이 ${cafe.length}번, ${won(exp(cafe))}이에요. 주 2번만 줄여도 한 달에 약 ${man(exp(cafe) / cafe.length * 8)}원을 아낄 수 있어요.`);
  const subs = m.filter(e => e.cat === '구독');
  if (subs.length) tips.push(`구독료가 ${won(exp(subs))}이에요. 최근 한 달 안 쓴 구독이 있는지 한 번 확인해 보세요.`);
  const days = new Set(m.map(e => e.date)); const zero = dayN - [...days].filter(d => d <= (isNow ? today() : '9999')).length;
  if (dayN > 3) out.push(`무지출 데이 <b>${Math.max(0, zero)}일</b>`);
  const wsum = [0, 0, 0, 0, 0, 0, 0]; E.filter(e => kindOf(e) === 'out' && e.date >= addDays(today(), -90)).forEach(e => wsum[new Date(e.date + 'T00:00').getDay()] += Math.abs(+e.amount || 0));
  const wmax = wsum.indexOf(Math.max(...wsum)); if (wsum[wmax] > 0) out.push(`최근 3달 동안 <b>${'일월화수목금토'[wmax]}요일</b>에 가장 많이 써요`);
  const big = m.slice().sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
  if (big && Math.abs(big.amount) > mExp * .3 && m.length > 3) out.push(`가장 큰 지출: ${esc(big.memo || big.cat)} ${won(Math.abs(big.amount))}`);
  const fixed = exp(m.filter(e => ['주거·관리비', '통신', '보험', '구독'].includes(e.cat)));
  if (mExp > 0 && fixed / mExp > .5) tips.push(`고정비(주거·통신·보험·구독)가 지출의 ${Math.round(fixed / mExp * 100)}%예요. 알뜰폰이나 보험 리모델링으로 매달 나가는 돈을 줄이면 효과가 커요.`);
  if (!tips.length && m.length) tips.push('지출 흐름이 안정적이에요. 남는 돈은 엔화·공모주처럼 굴려 보세요.');
  return { out, tips };
}

/** 이번 달은 매주 월요일 Claude가 쓴 주간 리포트(settings/bookTips)를 보여 주고, 지난달이거나 리포트가 없거나 2주 넘게 밀렸으면 앱이 바로 계산해요 */
function patternBody(E) {
  const ai = db.get('settings', 'bookTips'), md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
  if (cur === today().slice(0, 7) && ai?.text && ai.patterns?.length && ai.from && ai.to && ai.date >= addDays(today(), -14)) {
    const b = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    return `<p class="mut sm">${md(ai.from)}~${md(ai.to)} 기록 기준 · 매주 월요일 아침 업데이트</p><ul class="ins">${ai.patterns.map(t => `<li>${b(t)}</li>`).join('')}</ul>
        <h3 class="sub">✨ 이번 주 소비 조언</h3><p class="sm" style="white-space:pre-wrap">${b(ai.text)}</p>`;
  }
  const { out, tips } = insights(E, cur);
  return `${out.length ? `<ul class="ins">${out.map(t => `<li>${t}</li>`).join('')}</ul>` : '<div class="none">기록이 쌓이면 패턴을 알려 드려요.</div>'}
        ${tips.length ? `<h3 class="sub">이렇게 해 보세요</h3><ul class="ins tips">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}`;
}

/* ---------- 화면 ---------- */
export function render(el) {
  const E = all(), mine = db.all('book');
  const head = `<div class="chead"><h1>가계부</h1><div class="seg sm" role="group">${[['d', '일'], ['m', '월'], ['y', '년']].map(([v, t]) => `<button data-bkmode="${v}" aria-pressed="${mode === v}">${t}</button>`).join('')}</div></div>`;
  let body = '', tail = ''; // tail: 내역 목록은 화면 맨 아래에
  if (mode === 'd') {
    const l = E.filter(e => e.date === day);
    const last = [...Array(14)].map((_, i) => addDays(day, i - 13));
    body = pnav('D', `${+day.slice(5, 7)}월 ${+day.slice(8)}일 ${wd(day)}요일`) + `<div class="card hero sm bkswipe">
      <span class="lab">이날 남은 돈</span><div class="fig num ${pn(sum(l))}">${signed(sum(l))}</div>
      <div class="split3"><div><small>수입</small><b class="num pos">${won(inc(l))}</b></div><div><small>지출</small><b class="num neg">${won(exp(l))}</b></div><div><small>투자</small><b class="num gold">${won(inv.total(l))}</b></div></div></div>
      <div class="card"><h2>최근 2주 지출</h2><div id="bkChart"></div></div>
`;
    tail = `<div class="card"><h2>이날 내역</h2>${list(l) || '<div class="none">기록이 없어요. 아래 + 버튼으로 적어 보세요.</div>'}</div>`;
    setTimeout(() => { const c = $('#bkChart'); if (c) bars(c, last.map(d => ({ label: String(+d.slice(8)), title: `${+d.slice(5, 7)}월 ${+d.slice(8)}일`, y: -exp(E.filter(e => e.date === d)) })), { neg: 'var(--neg)' }); });
  } else if (mode === 'm') {
    const l = ofYm(E, cur), pl = ofYm(E, addMonths(cur, -1)), net = sum(l), pnet = sum(pl);
    const cats = Object.entries(l.filter(e => kindOf(e) === 'out').reduce((o, e) => (o[e.cat] = (o[e.cat] || 0) + Math.abs(+e.amount || 0), o), {})).sort((a, b) => b[1] - a[1]);
    const icats = Object.entries(l.filter(e => kindOf(e) === 'in').reduce((o, e) => (o[e.cat] = (o[e.cat] || 0) + sv(e), o), {})).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
    const pinc = inc(pl), ninc = inc(l);
    body = pnav('M', `${cur.slice(0, 4)}년 ${+cur.slice(5)}월`) + `<div class="card hero sm bkswipe">
      <span class="lab">이번 달 늘어난 자산 (수입 − 지출)</span><div class="fig num ${pn(net)}">${signed(net)}</div>
      <div class="delta">${pl.length ? `지난달보다 ${man(Math.abs(net - pnet))}원 ${net >= pnet ? '더 모았어요' : '덜 모았어요'}` : ''}</div>
      <div class="split3"><div><small>수입</small><b class="num pos">${won(inc(l))}</b></div><div><small>지출</small><b class="num neg">${won(exp(l))}</b></div><div><small>투자</small><b class="num gold">${won(inv.total(l))}</b></div></div></div>
      <div class="tcal"><div class="card"><h2>달력</h2>${cal(E)}</div><div class="tside">${inv.card(l, inc(l))}${fixedCard()}</div></div>
      <div class="grid2"><div class="card"><h2>어디에 썼나</h2><div class="donutWrap"><div id="bkDonut-out" class="donut"></div><div id="bkLegend-out" class="legend"></div></div>${cats.length ? '<p class="mut sm bkhint">분류를 누르면 어디에 썼는지 하나하나 보여요.</p><div id="bkCatDetail-out"></div>' : '<div class="none">지출 기록이 아직 없어요.</div>'}</div>
      <div class="card"><h2>소비 패턴</h2>${patternBody(E)}</div></div>
      <div class="card"><h2>어디서 벌었나</h2>${icats.length ? `<div class="delta mut sm">${pl.length ? `지난달보다 수입이 ${won(Math.abs(ninc - pinc))} ${ninc >= pinc ? '많아요' : '적어요'}` : ''}</div><div class="donutWrap"><div id="bkDonut-in" class="donut"></div><div id="bkLegend-in" class="legend"></div></div><p class="mut sm bkhint">분류를 누르면 어디서 들어왔는지 하나하나 보여요.</p><div id="bkCatDetail-in"></div>` : '<div class="none">이 달의 수입 기록이 아직 없어요. 「＋ 기록」에서 「수입」을 골라 적어 보세요.</div>'}</div>`;
    tail = `<div class="card" id="bkList"><div class="chead"><h2>내역</h2><input id="bkQ" type="search" placeholder="찾기 (예: 커피)" value="${esc(q)}" style="max-width:180px"></div>${list(q ? E.filter(e => [e.cat, e.memo].join(' ').includes(q)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80) : l, true) || '<div class="none">이 달의 기록이 없어요.</div>'}</div>`;
    setTimeout(() => { catDonut('out', l, cats); catDonut('in', l, icats); });
  } else {
    const ms = [...Array(12)].map((_, i) => `${yr}-${pad(i + 1)}`), yl = E.filter(e => e.date?.startsWith(String(yr)));
    let acc = 0; const cum = ms.filter(m => m <= today().slice(0, 7) || ofYm(E, m).length).map(m => ({ ym: m, y: acc += sum(ofYm(E, m)) }));
    const hist = db.all('history').filter(h => h.id.startsWith(String(yr))).sort((a, b) => a.id.localeCompare(b.id)).map(h => ({ ym: h.id, y: h.net }));
    const best = ms.map(m => [m, sum(ofYm(E, m))]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    body = pnav('Y', `${yr}년`) + `<div class="card hero sm bkswipe">
      <span class="lab">올해 가계부로 늘어난 자산</span><div class="fig num ${pn(sum(yl))}">${signed(sum(yl))}</div>
      <div class="delta">${best.length ? `가장 많이 모은 달 ${+best[0][0].slice(5)}월 ${signed(best[0][1])}` : ''}</div>
      <div class="split3"><div><small>수입</small><b class="num pos">${won(inc(yl))}</b></div><div><small>지출</small><b class="num neg">${won(exp(yl))}</b></div><div><small>투자</small><b class="num gold">${won(inv.total(yl))}</b></div></div></div>
      <div class="card"><h2>달마다 남은 돈</h2><div id="bkBars"></div></div>
      <div class="card"><h2>쌓인 자산 (가계부 누적)</h2><div id="bkArea"></div>${hist.length > 1 ? '<h3 class="sub">실제 순자산 (자산 탭 기록)</h3><div id="bkHist"></div>' : ''}</div>
      <div class="card"><h2>분류별 1년 합계</h2>${catTable(yl)}</div>`;
    setTimeout(() => { const b = $('#bkBars'), a = $('#bkArea'), h = $('#bkHist'); if (b) bars(b, ms.map(m => ({ label: +m.slice(5) + '', title: `${+m.slice(5)}월`, y: sum(ofYm(E, m)) })), { pos: 'var(--pos)' }); if (a) area(a, cum, { color: 'var(--pos)' }); if (h) area(h, hist); });
  }
  el.innerHTML = head + joinCard() + body + homeCard() + tail + `<p class="mut sm">${S().withSol ? '부수입(내 기록)도 수입에 함께 넣어 계산해요.' : '부수입은 따로 계산해요.'} <button class="txt" data-act="bkSol">${S().withSol ? '빼고 보기' : '합쳐 보기'}</button>${mine.length ? '' : ' · 첫 기록을 남겨 보세요.'} · <a href="${BOOK_AI_URL}" target="_blank" rel="noopener">Claude에게 묻기(웹) ›</a></p>
    <button class="fab pri" data-act="bkAdd" aria-label="가계부 기록 추가">＋ 기록</button>`;
  el.querySelector('.hero')?.insertAdjacentHTML('afterend', aiCard());
  homeCharts();
}
/** 「어디에 썼나」(out) · 「어디서 벌었나」(in) 도넛: 분류를 누르면 그 분류의 세부 내역 */
const PAL_IN = ['#2fcf85', '#338ced', '#00a888', '#9887ef', '#d28e05', '#0aac23', '#e24d8b', '#e76624', '#8d96a5'];
const CH = {};
function catDonut(kind, l, cats) {
  const d = $('#bkDonut-' + kind), lg = $('#bkLegend-' + kind), box = $('#bkCatDetail-' + kind); if (!d || !cats.length) return;
  const pal = kind === 'in' ? PAL_IN : PAL;
  // 분류가 많으면 작은 것들은 「그 밖」으로 묶어 색이 겹치지 않게
  const top = cats.length > pal.length ? [...cats.slice(0, pal.length - 1), ['그 밖', cats.slice(pal.length - 1).reduce((t, x) => t + x[1], 0)]] : cats;
  const items = top.map(([c, v], i) => ({ label: c, value: v, color: pal[i % pal.length] })), tot = items.reduce((t, x) => t + x.value, 0);
  const sel = () => pick && pick.ym === cur && pick.kind === kind ? items.findIndex(it => it.label === pick.label) : -1;
  const ch = donut(d, items, { center: man(tot), sub: kind === 'in' ? '수입' : '지출', pct: true, onHover: k => { const s = sel(); lg.querySelectorAll('.li').forEach((li, i) => li.classList.toggle('hl', i === (k ?? (s >= 0 ? s : null)))); if (k == null && s >= 0) setTimeout(() => ch.highlight(s)); } });
  CH[kind] = ch;
  const others = cats.slice(pal.length - 1).map(x => x[0]);
  const show = k => {
    if (k < 0) { if (pick?.kind === kind) pick = null; box.innerHTML = ''; ch.highlight(null); return; }
    const it = items[k]; pick = { ym: cur, kind, label: it.label };
    const other = kind === 'in' ? 'out' : 'in'; const ob = $('#bkCatDetail-' + other); if (ob) ob.innerHTML = ''; CH[other]?.highlight(null); // 한 번에 하나만 펼쳐요
    const want = it.label === '그 밖' && cats.length > pal.length ? others : [it.label];
    const rows = l.filter(e => kindOf(e) === kind && want.includes(e.cat));
    box.innerHTML = `<div class="bkcat"><div class="chead"><h3 class="sub">${ICON[it.label] || ''} ${esc(it.label)} <small class="mut">${rows.length}건 · ${won(it.value)}</small></h3><button class="txt" data-catclose>닫기 ✕</button></div>${list(rows, true)}</div>`;
    ch.highlight(k);
  };
  lg.innerHTML = items.map((it, k) => `<div class="li" role="button" tabindex="0" data-k="${k}"><i style="background:${it.color}"></i><span>${ICON[it.label] || ''} ${esc(it.label)}</span><span class="v num">${won(it.value)}</span><span class="p num">${(it.value / tot * 100).toFixed(1)}%</span></div>`).join('');
  lg.querySelectorAll('.li').forEach(li => { li.onpointerenter = () => ch.highlight(+li.dataset.k); li.onpointerleave = () => ch.highlight(null); });
  const toggle = k => show(sel() === k ? -1 : k);
  lg.onclick = ev => { const li = ev.target.closest('.li'); if (li) toggle(+li.dataset.k); };
  lg.onkeydown = ev => { const li = ev.target.closest('.li'); if (li && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); toggle(+li.dataset.k); } };
  d.onclick = ev => { const p = ev.target.closest('path[data-k]'); if (p) toggle(+p.dataset.k); };
  box.onclick = ev => { if (ev.target.closest('[data-catclose]')) show(-1); };
  const s0 = sel(); if (s0 >= 0) show(s0);
}
export const BOOK_AI_URL = 'https://claude.ai/artifact/WVMJwzsK4rrbxeGMyUbKc1';
const aiCard = () => `<div class="card quick"><h2>⚡ 빠른 입력</h2>
    <div class="qbtns">${cc.button('book', 'bkPics', '📷 캡처 읽기')}<button data-act="bkQMic">🎤 말하기</button><button data-act="bkQPaste">📋 붙여넣기</button></div>
    <form class="qrow" id="bkQForm"><input id="bkQIn" autocomplete="off" enterkeyhint="done" placeholder="예) 점심 김밥 4500, 어제 관리비 23만 공동"><button class="pri">넣기</button></form>
    <p class="mut sm">${cc.on() ? '「캡처 읽기」를 누르면 Claude가 사진을 읽어 이 앱으로 보내 줘요.' : '사진을 올리면 필요한 부분만 잘라 앱 안에서 바로 읽어요.'} 정리된 내용을 확인하고 「넣기」 한 번이면 끝! 아래 「＋ 기록」도 같은 창이 열려요.</p></div>`;
const pnav = (k, t) => `<div class="pnav bkswipe"><button data-act="bkPrev${k}" aria-label="이전">‹</button><b>${t}</b><button data-act="bkNext${k}" aria-label="다음">›</button></div>`;
const KC = { in: 'pos', out: '', inv: 'gold' }, KS = { in: '+', out: '−', inv: '' };
function list(l, withDate) {
  let last = '', h = '';
  for (const e of l.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0))) {
    if (withDate && e.date !== last) { h += `${last ? '</div>' : ''}<div class="dayb"><div class="day">${+e.date.slice(5, 7)}월 ${+e.date.slice(8)}일 ${wd(e.date)}요일</div>`; last = e.date; }
    h += `<button class="item" data-bk="${esc(e.id)}"${e.sol ? ' data-solrow="1"' : ''}><span class="ic">${ICON[e.cat] || '🏷'}</span><span class="t"><b>${esc(e.memo || e.cat)}</b><small>${kindOf(e) === 'inv' ? inv.where(e) : esc(e.cat)}${isJoint(e) ? ' · 👫 공동' : ''}${e.sol ? ' · 부수입 탭에서' : ''}</small></span><span class="v num ${KC[kindOf(e)]}">${KS[kindOf(e)]}${won(Math.abs(e.amount))}</span></button>`;
  }
  return last ? h + '</div>' : h;
}
function cal(E) {
  const [y, m] = cur.split('-').map(Number), first = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate();
  const cells = [...Array(first)].map(() => '<span class="bke"></span>');
  for (let d = 1; d <= n; d++) {
    const ds = `${cur}-${pad(d)}`, l = E.filter(e => e.date === ds), o = exp(l), i = inc(l), v = inv.total(l), w = (first + d - 1) % 7;
    cells.push(`<button class="bkd${ds === today() ? ' today' : ''}${w === 0 ? ' sun' : w === 6 ? ' sat' : ''}${l.length ? '' : ' none'}" data-day="${ds}" aria-label="${m}월 ${d}일${i ? ' 수입 ' + won(i) : ''}${o ? ' 지출 ' + won(o) : ''}${v ? ' 투자 ' + won(v) : ''}"><b>${d}</b><span>${i ? `<small class="pos">+${man(i)}</small>` : ''}${o ? `<small class="neg">−${man(o)}</small>` : ''}${v ? `<small class="gold">${man(v)}</small>` : ''}</span></button>`);
  }
  while (cells.length % 7) cells.push('<span class="bke"></span>');
  return `<div class="bkcal"><div class="bkw">${'일월화수목금토'.split('').map((w, k) => `<span class="${k === 0 ? 'sun' : k === 6 ? 'sat' : ''}">${w}</span>`).join('')}</div><div class="bkg">${cells.join('')}</div></div>`;
}
function catTable(l) {
  const by = {}; l.filter(e => !e.own).forEach(e => { const k = ({ in: '수입 · ', out: '지출 · ', inv: '투자 · ' })[kindOf(e)] + e.cat; by[k] = (by[k] || 0) + Math.abs(+e.amount || 0); });
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]); if (!rows.length) return '<div class="none">이 해의 기록이 없어요.</div>';
  const mx = Math.max(...rows.map(r => r[1]));
  return rows.map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><i><em style="width:${Math.max(3, v / mx * 100)}%;background:${k.startsWith('수입') ? 'var(--pos)' : k.startsWith('투자') ? 'var(--gold)' : 'var(--neg)'}"></em></i><b class="num">${won(v)}</b></div>`).join('');
}

/* ---------- 함께 쓰는 가계부 (서로 승인한 사람끼리 합계 보기) ---------- */
const H = () => db.homeState();
const nameOf = (uid, st) => st.sums[uid]?.name || st.info?.names?.[uid] || '참여자';
const hmd = t => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${pad(d.getMinutes())}`; };
/** 내 주·달·분류별 합계 (다른 사람에게는 이것만 보여요). 주는 월요일 날짜로, 코멘트에 쓸 최근 것만 */
function mySums() {
  const months = {}, weeks = {}, wk0 = addDays(hn.lastWeek(today()), -35);
  const add = (box, key, e, k, v) => { const o = box[key] || (box[key] = { i: 0, o: 0, n: 0, c: {} }); o[k === 'in' ? 'i' : 'o'] += v; if (k === 'out') o.n++; const ck = k + ':' + e.cat; o.c[ck] = (o.c[ck] || 0) + v; if (k === 'out' && isJoint(e)) { o.j = (o.j || 0) + v; o.c['j:' + e.cat] = (o.c['j:' + e.cat] || 0) + v; } };
  for (const e of all()) { if (!e.date || kindOf(e) === 'inv') continue; const k = kindOf(e), v = Math.abs(+e.amount || 0) * (k === 'in' && +e.amount < 0 ? -1 : 1); add(months, e.date.slice(0, 7), e, k, v); if (e.date >= wk0) add(weeks, hn.mondayOf(e.date), e, k, v); }
  return { months, weeks };
}
let pubT; const pubLater = () => { clearTimeout(pubT); pubT = setTimeout(() => db.homePublish(mySums()), 1500); };
db.onChange(n => { if (['book', 'solEntries', 'settings', 'home'].includes(n)) pubLater(); });
const period = () => mode === 'y' ? String(yr) : mode === 'd' ? day.slice(0, 7) : cur;
const sumOf = (s, pre) => { const r = { i: 0, o: 0, j: 0, c: {} }; for (const [m, v] of Object.entries(s?.months || {})) if (m.startsWith(pre)) { r.i += v.i || 0; r.o += v.o || 0; r.j += v.j || 0; for (const [k, x] of Object.entries(v.c || {})) r.c[k] = (r.c[k] || 0) + x; } return r; };
const homeJoinCode = () => sessionStorage.getItem('homeJoin') || '';
let peek = null;
function joinCard() {
  const c = homeJoinCode(), st = H(); if (!c) return '';
  if (st.home === c) { sessionStorage.removeItem('homeJoin'); return ''; }
  if (!st.can) return `<div class="card move"><h2>👫 가계부 함께 보기 초대</h2><p class="mut sm">구글 계정으로 로그인하면 참여 요청을 보낼 수 있어요.</p></div>`;
  if (!peek || peek.code !== c) { peek = { code: c }; db.homePeek(c).then(v => { peek = { code: c, v, done: true }; rerender(); }).catch(() => { peek = { code: c, v: null, done: true }; rerender(); }); }
  const who = peek.v ? Object.values(peek.v.names || {}).join(', ') : '';
  if (peek.done && !peek.v) return `<div class="card move"><h2>초대 링크가 맞지 않아요</h2><p class="mut sm">초대한 사람에게 링크를 다시 받아 주세요.</p><div class="row"><button data-act="bkJoinNo">닫기</button></div></div>`;
  return `<div class="card move"><h2>👫 ${who ? esc(who) + '님이 ' : ''}가계부 함께 보기에 초대했어요</h2>
    <p class="sm">참여 요청을 보내고 상대가 <b>승인</b>하면, 가계부 맨 아래에서 서로의 <b>수입·지출 합계</b>와 <b>함께 모은 자산</b>을 볼 수 있어요. 내 가계부 내역(메모 등)은 그대로 나만 봐요.</p>
    ${st.home ? '<p class="mut sm">지금 함께 보는 가계부가 있으면 그건 그만두고 새로 참여해요.</p>' : ''}
    <div class="row"><button class="pri" data-act="bkJoinYes">참여 요청 보내기</button><button data-act="bkJoinNo">나중에</button></div></div>`;
}
/** 함께 보는 코멘트: 매주(지난주)·매달. Claude가 쓴 글이 있으면 그 글, 없으면 앱이 계산한 글 */
let noteTab = 'w';
function noteBody(st, S2) {
  const me = st.me, t = today(), P = st.info.members.map(u => ({ u, n: nameOf(u, st), s: S2[u], at: S2[u]?.at }));
  const seg = `<div class="chead hnote"><h3 class="sub">💬 함께 보는 코멘트</h3><div class="seg sm" role="group" aria-label="코멘트 기간">${[['w', '매주'], ['m', '매달']].map(([v, l]) => `<button data-hnote="${v}" aria-pressed="${noteTab === v}">${l}</button>`).join('')}</div></div>`;
  const names = l => l.map(p => esc(p.n) + '님').join(', ');
  const none = P.filter(p => !(noteTab === 'w' ? p.s?.weeks : p.s?.months));
  if (none.length) return seg + `<div class="none">${names(none)}이 앱을 한 번 열면 둘의 숫자를 합쳐 코멘트를 보여 드려요.</div>`;
  const a = noteTab === 'w' ? hn.week(P, t) : hn.month(P, hn.noteMonth(P, mode === 'y' ? t.slice(0, 7) : period(), t), t);
  const ai = st.notes[a.id], ok = l => Array.isArray(l) && l.length && l.every(x => typeof x === 'string');
  const use = ai && ok(ai.points) && ok(ai.tips) ? ai : a;
  if (!use.points.length) return seg + `<p class="mut sm">${a.title}</p><div class="none">${noteTab === 'w' ? '지난주' : '이 달'} 기록이 없어요. 둘이 가계부를 적으면 코멘트를 보여 드려요.</div>`;
  const b = x => esc(x).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>'), li = l => l.map(x => `<li>${b(x)}</li>`).join('');
  const late = P.filter(p => p.u !== me && p.at && p.at < new Date(addDays(a.to, 1) + 'T00:00').getTime());
  return seg + `<p class="mut sm">${a.title}${use === ai ? ` · Claude가 ${hmd(ai.at)}에 씀` : ''}</p><ul class="ins">${li(use.points)}</ul>
    <h3 class="sub">함께 자산을 늘리는 팁</h3><ul class="ins tips">${li(use.tips)}</ul>
    ${late.length ? `<p class="mut sm">${late.map(p => `${esc(p.n)}님 숫자는 ${hmd(p.at)}까지예요.`).join(' ')} ${names(late)}이 앱을 열면 새 숫자로 바뀌어요.</p>` : ''}`;
}
function homeCard() {
  const st = H(); if (!st.can) return '';
  if (!st.home) return `<div class="card home"><h2>👫 함께 쓰는 가계부</h2><p class="sm">배우자·가족과 <b>서로 승인</b>하면, 각자 가계부는 그대로 두고 여기 맨 아래에서 <b>합친 수입·지출</b>과 <b>함께 모은 자산</b>을 볼 수 있어요.</p><p class="mut sm">나누는 건 주·달·분류별 합계뿐이에요. 매주·매달 함께 보는 코멘트도 이 합계로만 써요. 하나하나의 내역과 메모는 각자만 봐요.</p><div class="row"><button class="pri" data-act="bkHomeNew">함께 쓰기 시작 (초대 링크 만들기)</button></div></div>`;
  const inf = st.info, me = st.me;
  if (!inf) return `<div class="card home"><h2>👫 함께 쓰는 가계부</h2><p class="mut sm">불러오는 중…</p></div>`;
  if (!inf.members?.includes(me)) {
    if (inf.pending?.includes(me)) return `<div class="card home"><h2>👫 승인을 기다리는 중</h2><p class="sm">${esc(inf.members.map(u => nameOf(u, st)).join(', '))}님이 승인하면 함께 보기가 시작돼요. 상대에게 굴려굴려 → 가계부 탭을 열어 「승인」을 눌러 달라고 해 주세요.</p><div class="row"><button data-act="bkHomeLeave">요청 취소</button></div></div>`;
    return `<div class="card home"><h2>👫 함께 보기가 끝났어요</h2><p class="mut sm">요청이 거절됐거나 함께 보기에서 빠졌어요.</p><div class="row"><button data-act="bkHomeLeave">확인</button></div></div>`;
  }
  const pre = period(), label = pre.length === 4 ? `${pre}년` : `${pre.slice(0, 4)}년 ${+pre.slice(5)}월`;
  const S2 = { ...st.sums, [me]: { ...(st.sums[me] || {}), ...mySums(), name: nameOf(me, st) } };
  const people = inf.members.map(u => ({ u, n: u === me ? nameOf(u, st) + ' (나)' : nameOf(u, st), s: sumOf(S2[u], pre), at: S2[u]?.at, has: !!S2[u] }));
  const tot = people.reduce((a, p) => ({ i: a.i + p.s.i, o: a.o + p.s.o }), { i: 0, o: 0 });
  const jt = people.reduce((t, p) => t + p.s.j, 0), cats = {}, jcats = {}; people.forEach(p => Object.entries(p.s.c).forEach(([k, v]) => { if (k.startsWith('out:')) cats[k.slice(4)] = (cats[k.slice(4)] || 0) + v; if (k.startsWith('j:')) jcats[k.slice(2)] = (jcats[k.slice(2)] || 0) + v; }));
  const jl = Object.entries(jcats).sort((a, b) => b[1] - a[1]).slice(0, 8), jmx = Math.max(1, ...jl.map(c => c[1]));
  const cl = Object.entries(cats).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = Math.max(1, ...cl.map(c => c[1]));
  const req = (inf.pending || []).map(u => `<div class="ev"><div class="grow"><b>${esc(nameOf(u, st))}</b>님이 함께 보기를 요청했어요</div><button class="pri" data-act="bkHomeOk" data-id="${esc(u)}">승인</button><button data-act="bkHomeNo" data-id="${esc(u)}">거절</button></div>`).join('');
  return `<div class="card home" id="bkHome"><div class="chead"><h2>👫 함께 쓰는 가계부</h2><span class="mut sm">${label}</span></div>${req}
    ${inf.members.length < 2 ? `<p class="sm">아직 혼자예요. <b>「초대 링크 보내기」</b>로 배우자에게 링크를 보내고, 상대가 참여 요청을 하면 여기서 <b>승인</b>해 주세요.</p>` : ''}
    <div class="htable"><div class="hr hh"><span></span><span>수입</span><span>지출</span><span>남은 돈</span></div>
      ${people.map(p => `<div class="hr"><span>${esc(p.n)}${p.has ? '' : ' <small class="mut">(아직 안 올림)</small>'}</span><b class="num pos">${man(p.s.i)}</b><b class="num neg">${man(p.s.o)}</b><b class="num ${pn(p.s.i - p.s.o)}">${signed(p.s.i - p.s.o)}</b></div>`).join('')}
      ${people.length > 1 ? `<div class="hr ht"><span>함께</span><b class="num pos">${man(tot.i)}</b><b class="num neg">${man(tot.o)}</b><b class="num ${pn(tot.i - tot.o)}">${signed(tot.i - tot.o)}</b></div>` : ''}</div>
    <div class="jbox"><div><small>👫 공동 지출</small><b class="num">${won(jt)}</b></div><div><small>👤 개인 지출</small><b class="num">${won(tot.o - jt)}</b></div></div>
    ${people.length > 1 && jt ? `<p class="mut sm">공동 지출 나눔: ${people.map(p => `${esc(p.n)} ${man(p.s.j)}원 (${Math.round(p.s.j / jt * 100)}%)`).join(' · ')}</p>` : ''}
    ${people.length > 1 ? `<div id="bkNote">${noteBody(st, S2)}</div>` : ''}
    ${jl.length ? `<h3 class="sub">👫 공동으로 쓴 곳</h3>${jl.map(([k, v]) => `<div class="catbar"><span>${ICON[k] || '🏷'} ${esc(k)}</span><i><em style="width:${Math.max(3, v / jmx * 100)}%;background:var(--gold)"></em></i><b class="num">${won(v)}</b></div>`).join('')}` : ''}
    <h3 class="sub">함께 쌓은 자산 (${pre.slice(0, 4)}년, 가계부 누적)</h3><div id="bkHomeArea"></div>
    <h3 class="sub">달마다 함께 남긴 돈</h3><div id="bkHomeBars"></div>
    ${cl.length ? `<h3 class="sub">둘이 합쳐 쓴 곳 (개인+공동, ${label})</h3>${cl.map(([k, v]) => `<div class="catbar"><span>${ICON[k] || '🏷'} ${esc(k)}</span><i><em style="width:${Math.max(3, v / mx * 100)}%;background:var(--neg)"></em></i><b class="num">${won(v)}</b></div>`).join('')}` : ''}
    <p class="mut sm">각자 올린 주·달·분류별 합계만 보여요. 상대가 앱을 열면 새 숫자로 바뀌어요.${people.filter(p => p.u !== me && p.at).map(p => ` · ${esc(nameOf(p.u, st))} ${hmd(p.at)} 기준`).join('')}</p>
    <div class="row"><button data-act="bkHomeInvite">초대 링크 보내기</button><button class="txt dan" data-act="bkHomeLeave">그만 함께 보기</button></div></div>`;
}
function homeCharts() {
  const st = H(), a = $('#bkHomeArea'), b = $('#bkHomeBars'); if (!a || !st.info) return;
  const y = period().slice(0, 4), S2 = { ...st.sums, [st.me]: mySums() }, mems = st.info.members;
  const ms = [...Array(12)].map((_, i) => `${y}-${pad(i + 1)}`).filter(m => m <= today().slice(0, 7) || mems.some(u => S2[u]?.months?.[m]));
  const net = m => mems.reduce((t, u) => { const v = S2[u]?.months?.[m]; return t + (v ? (v.i || 0) - (v.o || 0) : 0); }, 0);
  let acc = 0; const cum = ms.map(m => ({ ym: m, y: acc += net(m) }));
  setTimeout(() => { if (cum.length) area(a, cum, { color: 'var(--gold)' }); else a.innerHTML = '<div class="none">기록이 쌓이면 보여요.</div>'; bars(b, ms.map(m => ({ label: +m.slice(5) + '', title: `${+m.slice(5)}월 함께`, y: net(m) })), { pos: 'var(--pos)' }); });
}
const homeLink = id => location.origin + location.pathname + '#homejoin=' + id;
async function invite() {
  const st = H(), url = homeLink(st.home), text = '굴려굴려 가계부를 함께 봐요. 링크를 열고 「참여 요청 보내기」를 눌러 주세요.';
  try { if (navigator.share) { await navigator.share({ title: '굴려굴려 가계부 함께 보기', text, url }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(text + '\n' + url); toast('초대 링크를 복사했어요. 카톡에 붙여 보내 주세요'); }
  catch { openSheet(`<h2>초대 링크</h2><p class="sm">아래 글을 길게 눌러 복사해서 보내 주세요.</p><textarea readonly>${esc(text + '\n' + url)}</textarea><div class="sact"><button type="button" data-act="close">닫기</button></div>`); }
}

/* ---------- Claude 「가계부 AI」와 주고받기 (복사·붙여넣기) ---------- */
const b64e = o => btoa(Array.from(new TextEncoder().encode(JSON.stringify(o)), c => String.fromCharCode(c)).join(''));
const b64d = t => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(t), c => c.charCodeAt(0))));
function decodeBook(t) { const m = String(t || '').replace(/\s+/g, '').match(/BOOK1:([A-Za-z0-9+/=]+)/); if (!m) return null; try { return b64d(m[1]); } catch { return null; } }
async function takeBook(items) {
  const have = new Set(db.all('book').map(e => e.id)); let n = 0, dup = 0;
  for (const o of Array.isArray(items) ? items : []) {
    if (!o || !o.id) continue; const id = 'ai-' + String(o.id).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 40); if (have.has(id)) { dup++; continue; }
    const k = o.kind === 'in' ? 'in' : 'out', amt = Math.abs(Math.round(+o.amount || 0)); if (!amt) continue;
    await db.put('book', { id, date: /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : today(), kind: k, cat: catsOf(k).includes(o.cat) ? o.cat : (k === 'in' ? '기타 수입' : '기타 지출'), scope: o.scope === 'joint' ? 'joint' : 'me', amount: amt, memo: String(o.memo || '').slice(0, 80), created: Date.now(), by: 'claude' }); n++;
  }
  return { n, dup };
}
async function pasteSheet() {
  let t = ''; try { t = await navigator.clipboard.readText(); } catch { }
  const d = decodeBook(t);
  if (d) { const r = await takeBook(d); toast(r.n ? `${r.n}건을 가계부에 넣었어요${r.dup ? ` (이미 있는 ${r.dup}건은 뺐어요)` : ''}` : '이미 다 들어 있는 기록이에요'); return; }
  openSheet(`<h2>가계부 AI에서 붙여넣기</h2><p class="sm">가계부 AI(Claude)에서 「복사」한 글을 아래 칸에 길게 눌러 <b>붙여넣기</b> 한 뒤 「넣기」를 누르세요.</p><textarea name="code" placeholder="BOOK1:로 시작하는 글"></textarea><div class="sact"><button type="button" data-act="close">취소</button><button class="pri">넣기</button></div>`,
    async fd => { const d = decodeBook(fd.get('code')); if (!d) return toast('가계부 AI에서 복사한 글이 아니에요'); closeSheet(); const r = await takeBook(d); toast(r.n ? `${r.n}건을 가계부에 넣었어요${r.dup ? ` (이미 있는 ${r.dup}건은 뺐어요)` : ''}` : '이미 다 들어 있는 기록이에요'); });
}
async function copyLedger() {
  const cl = v => String(v ?? '').replace(/[|\n\r]/g, ' ');
  const rows = all().filter(e => e.date && kindOf(e) !== 'inv').sort((a, b) => a.date.localeCompare(b.date)).map(e => [e.date, kindOf(e), cl(e.cat), cl(e.memo).slice(0, 60), Math.round(Math.abs(+e.amount || 0)), isJoint(e) ? 'joint' : 'me'].join('|')).join('\n');
  const code = 'BOOKLEDGER1:' + b64e({ at: Date.now(), rows, cats: S().cats || {} });
  try { await navigator.clipboard.writeText(code); toast('가계부를 복사했어요. 가계부 AI의 「가계부 붙여넣기」에 넣어 주세요'); }
  catch { openSheet(`<h2>가계부 복사</h2><p class="sm">아래 글을 길게 눌러 모두 선택 → 복사해서 가계부 AI의 「가계부 붙여넣기」에 넣어 주세요.</p><textarea readonly>${esc(code)}</textarea><div class="sact"><button type="button" data-act="close">닫기</button></div>`); }
}

/* ---------- ⚡ 기록 창: 사진(자르기)·말·글 → 확인 한 번 → 저장 (js/capture.js) ---------- */
const INVWORD = /적금|예금|주식|ETF|증권/i;
const CAP = {
  k: 'book',
  title: '가계부 기록', hint: '예) 점심 김밥 4500, 적금 30만',
  kinds: [['out', '지출'], ['in', '수입'], ['inv', '투자']],
  kind: (t, k) => k === 'out' && INVWORD.test(t) && !/예금주|이자|배당|수수료|만기|해지/.test(t) ? 'inv' : k,
  cats: catsOf, icon: c => ICON[c] || '🏷', guess: (t, k) => k === 'inv' ? (/적금/.test(t) ? '적금' : /주식|ETF|증권/i.test(t) ? '주식' : '예금') : qk.guessCat(t, k, catsOf(k)),
  extra: (r, i) => `<select name="sc${i}" aria-label="개인 또는 공동"><option value="me">👤 개인</option><option value="joint"${r.joint ? ' selected' : ''}>👫 공동</option></select><select name="ac${i}" aria-label="넣은 자산 계좌">${inv.quickOptions(r.kind === 'inv' ? inv.defaults(r.cat).ac : '')}</select>`,
  dup: r => db.all('book').some(e => e.date === r.date && Math.abs(+e.amount) === r.amount && kindOf(e) === r.kind),
  save: async list => {
    const ids = [];
    for (const r of list) { const id = uid(); if (r.kind === 'inv') {
      const a = db.get('accounts', r.get('ac'));
      await inv.save({ id, date: r.date, kind: 'inv', cat: r.cat, amount: r.amount, memo: r.memo, created: Date.now(), by: 'quick', ...(a ? { ac: a.id, ap: { ac: a.id, amount: r.amount } } : {}) }); ids.push(id); continue;
    } await db.put('book', { id, date: r.date, kind: r.kind, cat: r.cat, scope: r.get('sc') === 'joint' ? 'joint' : 'me', amount: r.amount, memo: r.memo, created: Date.now(), by: 'quick' }); ids.push(id); }
    const i0 = $('#bkQIn'); if (i0) i0.value = '';
    cur = list[0].date.slice(0, 7); day = list[0].date; rerender();
    return async () => { for (const id of ids) { const e = db.get('book', id); if (e) await (e.kind === 'inv' ? inv.remove(e) : db.del('book', id)); } toast('되돌렸어요'); };
  },
  manual: () => sheet({ kind: 'out', date: mode === 'd' ? day : today() }),
};
const review = (found, src) => cap.review(found, src, CAP);
export const takeClaude = items => cap.takeClaude(CAP, items);
const quickPics = files => cap.pics(CAP, files);
async function quickPaste() {
  let t = ''; try { t = await navigator.clipboard.readText(); } catch { }
  if (decodeBook(t)) { const r = await takeBook(decodeBook(t)); return toast(r.n ? `${r.n}건을 넣었어요` : '이미 다 들어 있는 기록이에요'); }
  if (!t.trim()) { const i = $('#bkQIn'); i?.focus(); return toast('복사한 글이 없어요. 아래 칸을 길게 눌러 붙여넣기 해 주세요'); }
  review(qk.parseText(t), 'text');
}
const quickMic = () => cap.mic(CAP);
document.addEventListener('submit', e => { if (e.target.id !== 'bkQForm') return; e.preventDefault(); const t = $('#bkQIn').value; if (!t.trim()) return $('#bkQIn').focus(); review(qk.parseText(t), 'text'); });
document.addEventListener('change', e => { if (e.target.id !== 'bkPics') return; const f = [...e.target.files]; e.target.value = ''; quickPics(f); });
// 갤러리에서 「공유 → 굴려굴려」로 보낸 사진
if (/[?&]shared=1/.test(location.search)) { history.replaceState(null, '', location.pathname + '#book'); setTimeout(async () => { const f = await qk.takeShared(); if (f.length) quickPics(f); }, 800); }

/* ---------- 매달 고정 지출 (settings/bookFixed.items) ----------
   매달 정한 날(기본 1일)이 되면 앱을 열 때 그 달 기록을 자동으로 넣어요. id는 fx-<고정id>-<YYYY-MM>이라 여러 기기에서 열어도 한 번만 들어가요. */
const FX = () => db.get('settings', 'bookFixed')?.items || [];
const saveFx = items => db.put('settings', { id: 'bookFixed', items });
const dayName = d => d >= 31 ? '말일' : d + '일';
const dayOpts = sel => [...Array(28)].map((_, i) => i + 1).concat([31]).map(d => `<option value="${d}"${d === sel ? ' selected' : ''}>${dayName(d)}</option>`).join('');
async function fxSkip(fid, ym) { const l = FX(); const f = l.find(x => x.id === fid); if (!f || (f.skip || []).includes(ym)) return; f.skip = [...(f.skip || []), ym]; await saveFx(l); }
let fxT, fxBusy = false;
async function genFixed() {
  if (fxBusy || !['cloud', 'local'].includes(db.storeMode())) return; fxBusy = true;
  try {
    const now = today(), n0 = now.slice(0, 7);
    for (const f of FX()) {
      for (let ym = f.start; ym <= n0; ym = addMonths(ym, 1)) {
        const [y, m] = ym.split('-').map(Number), dd = Math.min(f.day || 1, new Date(y, m, 0).getDate()), date = `${ym}-${pad(dd)}`, id = `fx-${f.id}-${ym}`;
        if (date > now || (f.skip || []).includes(ym) || db.get('book', id)) continue;
        if (f.kind === 'inv') { await inv.saveOnce({ id, date, kind: 'inv', cat: f.cat, ac: f.ac, fr: f.fr || '', own: !!f.own, amount: f.amount, memo: f.memo || '', created: Date.now(), fixed: f.id }, f); continue; }
        await db.put('book', { id, date, kind: f.kind, cat: f.cat, scope: f.scope || 'me', amount: f.amount, memo: f.memo || f.cat, created: Date.now(), fixed: f.id });
      }
    }
  } catch (e) { console.error(e); } finally { fxBusy = false; }
}
db.onChange(n => { if (n === 'book' || n === 'settings') { clearTimeout(fxT); fxT = setTimeout(genFixed, 1200); } });
function fixedCard() {
  const l = FX(); if (!l.length) return '';
  const tot = l.filter(f => kindOf(f) === 'out').reduce((t, f) => t + (+f.amount || 0), 0), iv = inv.total(l);
  return `<div class="card"><div class="chead"><h2>📌 매달 고정</h2><span class="mut sm">한 달 고정 지출 ${won(tot)}${iv ? ` · 투자 ${won(iv)}` : ''}</span></div>
    ${l.slice().sort((a, b) => (a.day || 1) - (b.day || 1)).map(f => `<button class="item" data-act="bkFx" data-id="${esc(f.id)}"><span class="ic">${ICON[f.cat] || '🏷'}</span><span class="t"><b>${esc(f.memo || f.cat)}</b><small>매달 ${dayName(f.day || 1)} · ${esc(f.cat)}${f.scope === 'joint' ? ' · 👫 공동' : ''}</small></span><span class="v num ${KC[kindOf(f)]}">${KS[kindOf(f)]}${won(f.amount)}</span></button>`).join('')}
    <p class="mut sm">눌러서 금액·날짜를 바꾸거나 그만둘 수 있어요. 새 고정 지출은 ＋ 기록에서 「📌 매달 고정」을 켜요.</p></div>`;
}
function fixedSheet(id) {
  const f = FX().find(x => x.id === id); if (!f) return;
  openSheet(`<h2>📌 매달 고정 바꾸기</h2><p class="mut sm">${esc(f.cat)}${f.scope === 'joint' ? ' · 👫 공동' : ''} · ${f.start.replace('-', '년 ')}월부터</p>
    <div class="form">${moneyIn('amount', '금액(원)', f.amount)}<label>매달<select name="fday">${dayOpts(f.day || 1)}</select></label>${field('memo', '내용', f.memo, 'text', 'maxlength="80"')}</div>
    <p class="mut sm">바꾼 금액은 다음에 들어가는 달부터 적용돼요. 이미 들어간 기록은 그 기록을 눌러 고쳐요.</p>
    <div class="sact"><button type="button" class="dan" data-act="bkFxStop" data-id="${esc(f.id)}">그만하기</button><button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async fd => { const amt = Math.abs(num(fd.get('amount'))); if (!amt) return toast('금액을 넣어 주세요'); const l = FX(), x = l.find(y => y.id === id); Object.assign(x, { amount: amt, day: +fd.get('fday') || 1, memo: String(fd.get('memo') || '').trim() }); closeSheet(); await saveFx(l); toast('바꿨어요'); });
}

/* ---------- 입력 ---------- */
const chips = (k, sel) => catsOf(k).map(c => `<button type="button" data-cat="${esc(c)}" aria-pressed="${c === sel}">${ICON[c] || '🏷'} ${esc(c)}</button>`).join('') + '<button type="button" class="addc" data-newcat>＋ 새 분류</button>';
function sheet(e) {
  const k0 = kindOf(e), cats = catsOf, sc0 = isJoint(e) ? 'joint' : 'me', fx0 = e.fixed ? FX().find(x => x.id === e.fixed) : null;
  openSheet(`<h2>${e.created ? '가계부 수정' : '가계부 기록'}</h2>
    <div class="seg three" role="group">${[['out', '지출'], ['in', '수입'], ['inv', '투자']].map(([k, t]) => `<button type="button" data-kind="${k}" aria-pressed="${k0 === k}">${t}</button>`).join('')}</div><input type="hidden" name="kind" value="${k0}"><input type="hidden" name="cat" value="${esc(e.cat || cats(k0)[0])}"><input type="hidden" name="scope" value="${sc0}">
    <div class="seg noinv" role="group" style="margin-top:8px" aria-label="개인 또는 공동"><button type="button" data-scope="me" aria-pressed="${sc0 === 'me'}">👤 개인</button><button type="button" data-scope="joint" aria-pressed="${sc0 === 'joint'}">👫 공동</button></div>
    <div class="form" style="margin-top:12px">${moneyIn('amount', '금액(원)', Math.abs(e.amount || 0), '0')}
      <div class="full"><small class="mut">분류</small><div class="chips" id="bkCats">${chips(k0, e.cat || cats(k0)[0])}</div>
        <div class="newcat" id="bkNew" hidden><input id="bkNewIn" maxlength="10" placeholder="새 분류 이름 (예: 반려동물)"><button type="button" id="bkNewAdd">추가</button><div class="mut sm" id="bkMine"></div></div></div>
      <div class="full invbox" id="bkInvBox"></div>
      ${field('date', '날짜', e.date || day || today(), 'date')}${field('memo', '내용', e.memo, 'text', 'maxlength="80" placeholder="예) 점심 김밥, 관리비"')}
      <div class="full fxrow"><label class="fxchk"><input type="checkbox" name="fixed"${fx0 ? ' checked' : ''}><span><b>📌 매달 고정</b><small>${fx0 ? '끄면 다음 달부터 자동으로 안 들어가요' : `${k0 === 'inv' ? '적금처럼 매달 자동이체하는 돈' : '관리비·통신비·보험·적금처럼 매달 나가는 돈'}`}</small></span></label><label class="fxday">매달<select name="fday">${dayOpts(fx0 ? fx0.day || 1 : e.date ? Math.min(+e.date.slice(8), 28) : 1)}</select></label></div>
      ${fx0 ? '<p class="full mut sm">여기서 고친 금액·내용은 이 달 것만 바뀌어요. 다음 달부터 바꾸려면 아래 「📌 매달 고정」 카드를 눌러요.</p>' : ''}</div>
    <div class="sact">${e.created ? `<button type="button" class="dan" data-act="bkDel" data-id="${esc(e.id)}">삭제</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async fd => {
      const amt = Math.abs(num(fd.get('amount'))); if (!amt) return toast('금액을 넣어 주세요');
      const k = fd.get('kind'), c = cats(k).includes(fd.get('cat')) ? fd.get('cat') : cats(k)[0];
      const n = { ...e, id: e.id || uid(), date: fd.get('date') || today(), kind: k, cat: c, scope: k !== 'inv' && fd.get('scope') === 'joint' ? 'joint' : 'me', amount: amt, memo: String(fd.get('memo') || '').trim(), created: e.created || Date.now() };
      for (const x of ['ac', 'fr', 'own', 'ap']) delete n[x];
      let acct = null;
      if (k === 'inv') {
        const r = readInv(fd, c, amt); if (r.bad) return toast(r.bad);
        acct = r.acct; Object.assign(n, r.set);
      }
      const on = !!fd.get('fixed'), dd = +fd.get('fday') || 1; let msg = '저장했어요';
      if (on && !fx0) {
        // 새로 고정: 이 기록이 이 달 몫. 고친 기록이면 id를 그대로 두고 이 달은 건너뛰게 해서 두 번 들어가지 않게
        const fx = { id: uid(), kind: k, cat: c, scope: n.scope, amount: amt, memo: n.memo, day: dd, start: n.date.slice(0, 7), skip: [], ...(k === 'inv' ? { ac: n.ac, fr: n.fr, own: !!n.own, lk: !!n.ap } : {}) };
        if (e.created) fx.skip = [fx.start]; else n.id = `fx-${fx.id}-${fx.start}`;
        n.fixed = fx.id; await saveFx([...FX(), fx]); msg = `저장했어요. 다음 달부터 매달 ${dayName(dd)}에 자동으로 들어가요`;
      } else if (on && fx0 && (fx0.day || 1) !== dd) { await saveFx(FX().map(x => x.id === fx0.id ? { ...x, day: dd } : x)); msg = `저장했어요. 다음 달부터 매달 ${dayName(dd)}에 들어가요`; }
      else if (!on && fx0) { await saveFx(FX().filter(x => x.id !== fx0.id)); delete n.fixed; msg = '저장했어요. 다음 달부터는 자동으로 안 들어가요'; }
      else if (!on && e.fixed) delete n.fixed;
      closeSheet(); await (k === 'inv' || e.ap ? inv.save(n, e, acct) : db.put('book', n)); if (n.ap && msg === '저장했어요') msg = '저장했어요. 자산 탭에도 반영했어요'; toast(msg); cur = n.date.slice(0, 7); day = n.date;
    });
  const f = $('#sForm');
  const paint = (k, sel) => { f.classList.toggle('isinv', k === 'inv'); sel = cats(k).includes(sel) ? sel : cats(k)[0]; $('#bkCats').innerHTML = chips(k, sel); f.cat.value = sel; mine(); drawInv(); };
  const custom = () => ({ in: [], out: [], ...(S().cats || {}) });
  const mine = () => { const l = custom()[f.kind.value === 'in' ? 'in' : 'out']; $('#bkMine').innerHTML = l.length ? '내가 만든 분류: ' + l.map(c => `<button type="button" class="txt" data-rmcat="${esc(c)}">${esc(c)} ×</button>`).join(' ') : ''; };
  const saveCats = async c => { await db.put('settings', { ...S(), id: 'book', cats: c }); };
  $('#bkNewAdd').onclick = async () => { const v = $('#bkNewIn').value.trim().replace(/[|]/g, ''); const k = f.kind.value === 'in' ? 'in' : 'out'; if (!v) return $('#bkNewIn').focus(); const c = custom(); if (!catsOf(k).includes(v)) { c[k] = [...(c[k] || []), v]; await saveCats(c); } $('#bkNewIn').value = ''; $('#bkNew').hidden = true; paint(k, v); toast(`「${v}」 분류를 만들었어요`); };
  $('#bkMine').onclick = async ev => { const b = ev.target.closest('[data-rmcat]'); if (!b) return; const k = f.kind.value === 'in' ? 'in' : 'out', c = custom(); c[k] = (c[k] || []).filter(x => x !== b.dataset.rmcat); await saveCats(c); paint(k, f.cat.value); toast('분류를 지웠어요 (이미 적은 기록은 그대로예요)'); };
  $$('#sForm [data-scope]').forEach(b => b.onclick = () => { f.scope.value = b.dataset.scope; $$('#sForm [data-scope]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $$('#sForm [data-kind]').forEach(b => b.onclick = () => { f.kind.value = b.dataset.kind; $$('#sForm [data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b)); paint(b.dataset.kind); });
  $('#bkCats').onclick = ev => { if (ev.target.closest('[data-newcat]')) { $('#bkNew').hidden = !$('#bkNew').hidden; mine(); if (!$('#bkNew').hidden) $('#bkNewIn').focus(); return; } const b = ev.target.closest('[data-cat]'); if (!b) return; f.cat.value = b.dataset.cat; $$('#bkCats [data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawInv(); };
  /* 투자: 어느 자산에 넣었는지 고르는 칸 */
  function drawInv() {
    const box = $('#bkInvBox'), on = f.kind.value === 'inv', t = f.cat.value; if (!on) { box.innerHTML = ''; return; }
    const same = e.kind === 'inv' && e.cat === t && e.created, d = same ? { ac: db.get('accounts', e.ac) ? e.ac : '', fr: db.get('accounts', e.fr) ? e.fr : '' } : inv.defaults(t), p = same ? e.ap : null;
    box.innerHTML = `<label>어느 자산에 넣었나요?<select name="ac">${inv.acctOptions(t, d.ac)}</select></label>
      <label id="ivNew">새 계좌 이름<input name="acName" maxlength="40" placeholder="${t === '주식' ? '예) 키움 주식계좌' : `예) 신한 ${t}`}"></label>
      ${t === '주식' ? `<div class="row hrow" id="ivStock"><label class="grow">산 종목 (선택)<input name="ivCode" value="${esc(p?.code ? stk.nameOf(p) : '')}" placeholder="삼성전자·005930" autocomplete="off" maxlength="40"><div class="sugg" hidden></div></label><label style="width:7em">수량<input name="ivQty" inputmode="decimal" value="${p?.qty ?? ''}" placeholder="주"></label><p class="mut sm full">종목과 수량을 적으면 보유 종목에 더해지고, 비워 두면 예수금으로 들어가요.</p></div>` : ''}
      <label>어느 통장에서 나갔나요? (선택)<select name="fr">${inv.fromOptions(d.fr)}</select></label>
      <label class="fxchk"><input type="checkbox" name="lk"${same && !e.ap ? '' : ' checked'}><span><b>자산 탭 금액에도 반영</b><small>이미 자산 탭 금액에 들어 있는 돈이면 꺼 주세요</small></span></label>
      <p class="sm invprev" id="ivPrev"></p>`;
    if (t === '주식') stk.loadList(); syncInv();
  }
  function syncInv() {
    if (f.kind.value !== 'inv' || !f.ac) return;
    const nw = f.ac.value === 'new', a = db.get('accounts', f.ac.value); $('#ivNew').hidden = !nw; if (nw) f.lk.checked = true; f.lk.disabled = nw;
    const st = $('#ivStock'); if (st) st.hidden = !inv.canHold(a);
    const amt = Math.abs(num(f.amount.value)), r = f.ac.value && !nw && amt ? readInv(new FormData(f), f.cat.value, amt) : null;
    $('#ivPrev').innerHTML = r && !r.bad ? inv.preview(e.ap, r.set.ap) : '';
  }
  f.oninput = ev => { const i = ev.target; if (i.name === 'ivCode') { const b = i.parentElement.querySelector('.sugg'), h = stk.suggestHtml(i.value); b.innerHTML = h; b.hidden = !h; } syncInv(); };
  f.onchange = syncInv; paint(k0, f.cat.value);
}
/** 입력 창의 투자 칸 읽기 → { set: 기록에 더할 값, acct: 새로 만들 계좌 } 또는 { bad: 안내 글 } */
function readInv(fd, type, amount) {
  let ac = fd.get('ac'), acct = null; const fr = fd.get('fr') || '';
  if (!ac) return { bad: '어느 자산에 넣었는지 골라 주세요' };
  if (ac === 'new') {
    const name = String(fd.get('acName') || '').trim(); if (!name) return { bad: '새 계좌 이름을 넣어 주세요' };
    acct = { id: uid(), name, cat: type === '주식' ? 'stock' : 'cash', owner: 'me', memo: '', value: 0, ...(type === '주식' ? { holdings: [], cash: 0 } : {}) }; ac = acct.id;
  }
  const raw = String(fd.get('ivCode') || '').trim(), qty = num(fd.get('ivQty')); let s = null;
  if (type === '주식' && inv.canHold(acct || db.get('accounts', ac)) && (raw || qty)) {
    if (!raw) return { bad: '산 종목 이름을 넣어 주세요' }; if (!(qty > 0)) return { bad: '산 수량을 넣어 주세요' };
    s = inv.parseStock(raw, qty, amount); if (!s || s.bad) return { bad: `「${raw}」 종목을 찾지 못했어요. 6자리 종목코드로 넣어 주세요` };
  }
  if (fr === ac && !s) return { bad: '넣은 곳과 나간 통장이 같아요. 다른 통장을 골라 주세요' };
  const own = db.get('accounts', fr)?.cat === 'stock', lk = acct || fd.get('lk');
  return { acct, set: { ac, fr, ...(own ? { own } : {}), ...(lk ? { ap: { ac, amount, ...(fr ? { fr } : {}), ...(s || {}) } } : {}) } };
}

const rerender = () => render($('section[data-v=book]'));
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-bkmode],[data-hnote],[data-act^=bk],[data-bk],[data-day]'); if (!b || !b.closest('section[data-v=book],#sForm')) return;
  if (b.dataset.hnote) { noteTab = b.dataset.hnote; return rerender(); }
  if (b.dataset.bkmode) { mode = b.dataset.bkmode; return rerender(); }
  if (b.dataset.day) { day = b.dataset.day; mode = 'd'; return rerender(); }
  if (b.dataset.bk) { if (b.dataset.solrow) return toast('부수입에서 온 기록은 부수입 탭에서 고쳐요'); const it = db.get('book', b.dataset.bk); if (it) sheet(it); return; }
  const a = b.dataset.act;
  if (a === 'bkAdd') cap.open(CAP);
  else if (a === 'bkInvAdd') sheet({ kind: 'inv', date: cur === today().slice(0, 7) ? today() : cur + '-01' });
  else if (a === 'bkDel') confirmTwice(b, async () => { closeSheet(); const id = b.dataset.id, it = db.get('book', id); await (it?.kind === 'inv' ? inv.remove(it) : db.del('book', id)); if (it?.fixed) await fxSkip(it.fixed, id.slice(-7)); toast(it?.fixed ? '이 달 것만 지웠어요 (다음 달부터는 그대로 들어가요)' : it?.ap ? '삭제하고 자산 금액도 되돌렸어요' : '삭제했어요'); });
  else if (a === 'bkFx') fixedSheet(b.dataset.id);
  else if (a === 'bkFxStop') confirmTwice(b, async () => { closeSheet(); await saveFx(FX().filter(x => x.id !== b.dataset.id)); toast('고정 지출을 그만뒀어요 (이미 들어간 기록은 남아요)'); });
  else if (/^bk(Prev|Next)[MYD]$/.test(a)) step(a.slice(-1), a.includes('Next') ? 1 : -1);
  else if (a === 'bkPaste') pasteSheet();
  else if (a === 'bkQPaste') quickPaste();
  else if (a === 'bkQMic') quickMic();
  else if (a === 'bkCopy') copyLedger();
  else if (a === 'bkHomeNew') { try { await db.homeCreate(); toast('함께 쓰기를 만들었어요. 초대 링크를 보내 주세요'); setTimeout(invite, 400); } catch (err) { console.error(err); toast('만들지 못했어요. 잠시 후 다시 해 주세요'); } }
  else if (a === 'bkHomeInvite') invite();
  else if (a === 'bkHomeOk' || a === 'bkHomeNo') { try { await db.homeApprove(b.dataset.id, a === 'bkHomeOk'); toast(a === 'bkHomeOk' ? '승인했어요. 이제 함께 봐요' : '거절했어요'); } catch (err) { console.error(err); toast('처리하지 못했어요'); } }
  else if (a === 'bkHomeLeave') confirmTwice(b, async () => { await db.homeLeave(); toast('함께 보기를 그만뒀어요'); });
  else if (a === 'bkJoinYes') { const c = homeJoinCode(); try { if (H().home && H().home !== c) await db.homeLeave(); await db.homeRequest(c); sessionStorage.removeItem('homeJoin'); toast('참여 요청을 보냈어요. 상대가 승인하면 시작돼요'); } catch (err) { console.error(err); toast('요청하지 못했어요. 링크를 다시 확인해 주세요'); } }
  else if (a === 'bkJoinNo') { sessionStorage.removeItem('homeJoin'); rerender(); }
  else if (a === 'bkSol') { await db.put('settings', { ...S(), id: 'book', withSol: !S().withSol }); }
});
// 맨 위(기간·요약 카드)를 옆으로 밀면 전/다음 기간으로
let sw = null;
document.addEventListener('touchstart', e => { const t = e.target.closest?.('section[data-v=book] .bkswipe'); sw = t && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
document.addEventListener('touchend', e => {
  if (!sw) return; const t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y; sw = null;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
  const k = mode === 'd' ? 'D' : mode === 'y' ? 'Y' : 'M';
  step(k, dx < 0 ? 1 : -1);
}, { passive: true });
function step(k, by) {
  if (k === 'M') cur = addMonths(cur, by); else if (k === 'Y') yr += by; else day = addDays(day, by);
  rerender(); const b = $('section[data-v=book] .pnav b'); if (b) { b.classList.remove('flip'); void b.offsetWidth; b.classList.add('flip'); }
}
let qT; document.addEventListener('input', e => { if (e.target.id !== 'bkQ') return; clearTimeout(qT); qT = setTimeout(() => { q = e.target.value.trim(); rerender(); const i = $('#bkQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300); });
