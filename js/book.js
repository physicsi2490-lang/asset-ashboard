// 가계부(자산 증식): 매일 수입·지출을 적고, 일·월·년 합계와 자산이 얼마나 늘었는지 그래프로 봅니다.
// 소비 패턴과 절약 팁은 앱이 직접 계산해요 (AI 없이). Claude가 써 준 팁이 있으면 settings/bookTips 에서 함께 보여요.
import * as db from './db.js?v=202612122355';
import { esc, num, uid, today, won, man, addMonths, addDays } from './util.js?v=202612122355';
import { $, $$, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, signed, pn } from './ui.js?v=202612122355';
import { bars, area, donut } from './charts.js?v=202612122355';

export const IN = ['월급', '부수입', '용돈', '이자·배당', '환급·지원금', '기타 수입'];
export const OUT = ['식비', '카페·간식', '장보기', '교통·차량', '주거·관리비', '통신', '쇼핑', '의료·건강', '교육', '경조사·선물', '여가·여행', '보험', '구독', '기타 지출'];
const ICON = { 월급: '💼', 부수입: '✦', 용돈: '🎁', '이자·배당': '📈', '환급·지원금': '↩', '기타 수입': '＋', 식비: '🍚', '카페·간식': '☕', 장보기: '🛒', '교통·차량': '🚌', '주거·관리비': '🏠', 통신: '📱', 쇼핑: '🛍', '의료·건강': '💊', 교육: '📚', '경조사·선물': '💐', '여가·여행': '✈', 보험: '🛡', 구독: '🔁', '기타 지출': '·' };
const PAL = ['#ff6b6b', '#e76624', '#d28e05', '#e24d8b', '#9887ef', '#338ced', '#00a888', '#0aac23', '#8d96a5'];
const pad = n => String(n).padStart(2, '0');
const kindOf = e => e.kind === 'in' ? 'in' : 'out';
const sv = e => kindOf(e) === 'in' ? +e.amount || 0 : -Math.abs(+e.amount || 0);
const wd = d => '일월화수목금토'[new Date(d + 'T00:00').getDay()];
const S = () => ({ withSol: true, ...(db.get('settings', 'book') || {}) });

let mode = 'm', cur = today().slice(0, 7), yr = +today().slice(0, 4), day = today(), q = '';

/** 쏠쏠 부수입(순수익)을 날짜별 수입으로 합치기: 내 기록만 */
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

/* ---------- 화면 ---------- */
export function render(el) {
  const E = all(), mine = db.all('book');
  const head = `<div class="chead"><h1>가계부</h1><div class="seg sm" role="group">${[['d', '일'], ['m', '월'], ['y', '년']].map(([v, t]) => `<button data-bkmode="${v}" aria-pressed="${mode === v}">${t}</button>`).join('')}</div></div>`;
  let body = '';
  if (mode === 'd') {
    const l = E.filter(e => e.date === day);
    const last = [...Array(14)].map((_, i) => addDays(day, i - 13));
    body = pnav('D', `${+day.slice(5, 7)}월 ${+day.slice(8)}일 ${wd(day)}요일`) + `<div class="card hero sm bkswipe">
      <span class="lab">이날 남은 돈</span><div class="fig num ${pn(sum(l))}">${signed(sum(l))}</div>
      <div class="split3 two"><div><small>수입</small><b class="num pos">${won(inc(l))}</b></div><div><small>지출</small><b class="num neg">${won(exp(l))}</b></div></div></div>
      <div class="card"><h2>최근 2주 지출</h2><div id="bkChart"></div></div>
      <div class="card"><h2>이날 내역</h2>${list(l) || '<div class="none">기록이 없어요. 아래 + 버튼으로 적어 보세요.</div>'}</div>`;
    setTimeout(() => { const c = $('#bkChart'); if (c) bars(c, last.map(d => ({ label: String(+d.slice(8)), title: `${+d.slice(5, 7)}월 ${+d.slice(8)}일`, y: -exp(E.filter(e => e.date === d)) })), { neg: '#ff6b6b' }); });
  } else if (mode === 'm') {
    const l = ofYm(E, cur), pl = ofYm(E, addMonths(cur, -1)), net = sum(l), pnet = sum(pl);
    const cats = Object.entries(l.filter(e => kindOf(e) === 'out').reduce((o, e) => (o[e.cat] = (o[e.cat] || 0) + Math.abs(+e.amount || 0), o), {})).sort((a, b) => b[1] - a[1]);
    const { out, tips } = insights(E, cur);
    const ai = db.get('settings', 'bookTips');
    body = pnav('M', `${cur.slice(0, 4)}년 ${+cur.slice(5)}월`) + `<div class="card hero sm bkswipe">
      <span class="lab">이번 달 늘어난 자산 (수입 − 지출)</span><div class="fig num ${pn(net)}">${signed(net)}</div>
      <div class="delta">${pl.length ? `지난달보다 ${man(Math.abs(net - pnet))}원 ${net >= pnet ? '더 모았어요' : '덜 모았어요'}` : ''}</div>
      <div class="split3 two"><div><small>수입</small><b class="num pos">${won(inc(l))}</b></div><div><small>지출</small><b class="num neg">${won(exp(l))}</b></div></div></div>
      <div class="card"><h2>달력</h2>${cal(E)}</div>
      <div class="grid2"><div class="card"><h2>어디에 썼나</h2><div id="bkDonut"></div>${cats.length ? '' : '<div class="none">지출 기록이 아직 없어요.</div>'}</div>
      <div class="card"><h2>소비 패턴</h2>${out.length ? `<ul class="ins">${out.map(t => `<li>${t}</li>`).join('')}</ul>` : '<div class="none">기록이 쌓이면 패턴을 알려 드려요.</div>'}
        ${tips.length ? `<h3 class="sub">이렇게 해 보세요</h3><ul class="ins tips">${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${ai?.text ? `<h3 class="sub">✨ Claude의 조언 <small class="mut">${esc(String(ai.date || ''))}</small></h3><p class="sm" style="white-space:pre-wrap">${esc(ai.text)}</p>` : ''}</div></div>
      <div class="card"><div class="chead"><h2>내역</h2><input id="bkQ" type="search" placeholder="찾기 (예: 커피)" value="${esc(q)}" style="max-width:180px"></div>${list(q ? E.filter(e => [e.cat, e.memo].join(' ').includes(q)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 80) : l, true) || '<div class="none">이 달의 기록이 없어요.</div>'}</div>`;
    setTimeout(() => { const d = $('#bkDonut'); if (d && cats.length) donut(d, cats.map(([c, v], i) => ({ label: c, value: v, color: PAL[i % PAL.length] })), { center: man(exp(l)), sub: '지출' }); });
  } else {
    const ms = [...Array(12)].map((_, i) => `${yr}-${pad(i + 1)}`), yl = E.filter(e => e.date?.startsWith(String(yr)));
    let acc = 0; const cum = ms.filter(m => m <= today().slice(0, 7) || ofYm(E, m).length).map(m => ({ ym: m, y: acc += sum(ofYm(E, m)) }));
    const hist = db.all('history').filter(h => h.id.startsWith(String(yr))).sort((a, b) => a.id.localeCompare(b.id)).map(h => ({ ym: h.id, y: h.net }));
    const best = ms.map(m => [m, sum(ofYm(E, m))]).filter(([, v]) => v).sort((a, b) => b[1] - a[1]);
    body = pnav('Y', `${yr}년`) + `<div class="card hero sm bkswipe">
      <span class="lab">올해 가계부로 늘어난 자산</span><div class="fig num ${pn(sum(yl))}">${signed(sum(yl))}</div>
      <div class="delta">${best.length ? `가장 많이 모은 달 ${+best[0][0].slice(5)}월 ${signed(best[0][1])}` : ''}</div>
      <div class="split3 two"><div><small>수입</small><b class="num pos">${won(inc(yl))}</b></div><div><small>지출</small><b class="num neg">${won(exp(yl))}</b></div></div></div>
      <div class="card"><h2>달마다 남은 돈</h2><div id="bkBars"></div></div>
      <div class="card"><h2>쌓인 자산 (가계부 누적)</h2><div id="bkArea"></div>${hist.length > 1 ? '<h3 class="sub">실제 순자산 (자산 탭 기록)</h3><div id="bkHist"></div>' : ''}</div>
      <div class="card"><h2>분류별 1년 합계</h2>${catTable(yl)}</div>`;
    setTimeout(() => { const b = $('#bkBars'), a = $('#bkArea'), h = $('#bkHist'); if (b) bars(b, ms.map(m => ({ label: +m.slice(5) + '', title: `${+m.slice(5)}월`, y: sum(ofYm(E, m)) })), { pos: '#2fcf85' }); if (a) area(a, cum, { color: '#2fcf85' }); if (h) area(h, hist); });
  }
  el.innerHTML = head + body + `<p class="mut sm">${S().withSol ? '쏠쏠 부수입(내 기록)도 수입에 함께 넣어 계산해요.' : '쏠쏠 부수입은 따로 계산해요.'} <button class="txt" data-act="bkSol">${S().withSol ? '빼고 보기' : '합쳐 보기'}</button>${mine.length ? '' : ' · 첫 기록을 남겨 보세요.'}</p>
    <button class="fab pri" data-act="bkAdd" aria-label="가계부 기록 추가">＋ 기록</button>`;
  el.querySelector('.hero')?.insertAdjacentHTML('afterend', aiCard());
}
const aiCard = () => `<div class="card aientry"><div class="t"><b>✨ AI 가계부</b><small>캡처·말로 자동 기록하고, 가계부에게 물어보기 (Gemini)</small></div><div class="row tight"><button class="pri" data-act="bkAi">📷 캡처로 기록</button><button data-act="bkAsk">💬 묻기</button></div></div>`;
const pnav = (k, t) => `<div class="pnav bkswipe"><button data-act="bkPrev${k}" aria-label="이전">‹</button><b>${t}</b><button data-act="bkNext${k}" aria-label="다음">›</button></div>`;
function list(l, withDate) {
  let last = '', h = '';
  for (const e of l.slice().sort((a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0))) {
    if (withDate && e.date !== last) { last = e.date; h += `<div class="day">${+e.date.slice(5, 7)}월 ${+e.date.slice(8)}일 ${wd(e.date)}요일</div>`; }
    h += `<button class="item" data-bk="${esc(e.id)}"${e.sol ? ' data-solrow="1"' : ''}><span class="ic">${ICON[e.cat] || '·'}</span><span class="t"><b>${esc(e.memo || e.cat)}</b><small>${esc(e.cat)}${e.sol ? ' · 쏠쏠에서' : ''}</small></span><span class="v num ${kindOf(e) === 'in' ? 'pos' : ''}">${kindOf(e) === 'in' ? '+' : '−'}${won(Math.abs(e.amount))}</span></button>`;
  }
  return h;
}
function cal(E) {
  const [y, m] = cur.split('-').map(Number), first = new Date(y, m - 1, 1).getDay(), n = new Date(y, m, 0).getDate();
  const cells = [...Array(first)].map(() => '<span class="bke"></span>');
  for (let d = 1; d <= n; d++) {
    const ds = `${cur}-${pad(d)}`, l = E.filter(e => e.date === ds), o = exp(l), i = inc(l), w = (first + d - 1) % 7;
    cells.push(`<button class="bkd${ds === today() ? ' today' : ''}${w === 0 ? ' sun' : w === 6 ? ' sat' : ''}${l.length ? '' : ' none'}" data-day="${ds}" aria-label="${m}월 ${d}일${i ? ' 수입 ' + won(i) : ''}${o ? ' 지출 ' + won(o) : ''}"><b>${d}</b><span>${i ? `<small class="pos">+${man(i)}</small>` : ''}${o ? `<small class="neg">−${man(o)}</small>` : ''}</span></button>`);
  }
  while (cells.length % 7) cells.push('<span class="bke"></span>');
  return `<div class="bkcal"><div class="bkw">${'일월화수목금토'.split('').map((w, k) => `<span class="${k === 0 ? 'sun' : k === 6 ? 'sat' : ''}">${w}</span>`).join('')}</div><div class="bkg">${cells.join('')}</div></div>`;
}
function catTable(l) {
  const by = {}; l.forEach(e => { const k = (kindOf(e) === 'in' ? '수입 · ' : '지출 · ') + e.cat; by[k] = (by[k] || 0) + Math.abs(+e.amount || 0); });
  const rows = Object.entries(by).sort((a, b) => b[1] - a[1]); if (!rows.length) return '<div class="none">이 해의 기록이 없어요.</div>';
  const mx = Math.max(...rows.map(r => r[1]));
  return rows.map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><i><em style="width:${Math.max(3, v / mx * 100)}%;background:${k.startsWith('수입') ? 'var(--pos)' : 'var(--neg)'}"></em></i><b class="num">${won(v)}</b></div>`).join('');
}

/* ---------- 입력 ---------- */
function sheet(e) {
  const k0 = kindOf(e), cats = k => (k === 'in' ? IN : OUT);
  openSheet(`<h2>${e.created ? '가계부 수정' : '가계부 기록'}</h2>
    <div class="seg" role="group"><button type="button" data-kind="out" aria-pressed="${k0 === 'out'}">지출</button><button type="button" data-kind="in" aria-pressed="${k0 === 'in'}">수입</button></div><input type="hidden" name="kind" value="${k0}"><input type="hidden" name="cat" value="${esc(e.cat || cats(k0)[0])}">
    <div class="form" style="margin-top:12px">${moneyIn('amount', '금액(원)', Math.abs(e.amount || 0), '0')}
      <div class="full"><small class="mut">분류</small><div class="chips" id="bkCats">${cats(k0).map(c => `<button type="button" data-cat="${esc(c)}" aria-pressed="${c === (e.cat || cats(k0)[0])}">${ICON[c] || ''} ${esc(c)}</button>`).join('')}</div></div>
      ${field('date', '날짜', e.date || day || today(), 'date')}${field('memo', '내용', e.memo, 'text', 'maxlength="80" placeholder="예) 점심 김밥, 관리비"')}</div>
    <div class="sact">${e.created ? `<button type="button" class="dan" data-act="bkDel" data-id="${esc(e.id)}">삭제</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async fd => {
      const amt = Math.abs(num(fd.get('amount'))); if (!amt) return toast('금액을 넣어 주세요');
      const k = fd.get('kind'), c = cats(k).includes(fd.get('cat')) ? fd.get('cat') : cats(k)[0];
      const n = { ...e, id: e.id || uid(), date: fd.get('date') || today(), kind: k, cat: c, amount: amt, memo: String(fd.get('memo') || '').trim(), created: e.created || Date.now() };
      closeSheet(); await db.put('book', n); toast('저장했어요'); cur = n.date.slice(0, 7); day = n.date;
    });
  const f = $('#sForm');
  const paint = k => { $('#bkCats').innerHTML = cats(k).map((c, i) => `<button type="button" data-cat="${esc(c)}" aria-pressed="${i === 0}">${ICON[c] || ''} ${esc(c)}</button>`).join(''); f.cat.value = cats(k)[0]; };
  $$('#sForm [data-kind]').forEach(b => b.onclick = () => { f.kind.value = b.dataset.kind; $$('#sForm [data-kind]').forEach(x => x.setAttribute('aria-pressed', x === b)); paint(b.dataset.kind); });
  $('#bkCats').onclick = ev => { const b = ev.target.closest('[data-cat]'); if (!b) return; f.cat.value = b.dataset.cat; $$('#bkCats [data-cat]').forEach(x => x.setAttribute('aria-pressed', x === b)); };
}

const rerender = () => render($('section[data-v=book]'));
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-bkmode],[data-act^=bk],[data-bk],[data-day]'); if (!b || !b.closest('section[data-v=book],#sForm')) return;
  if (b.dataset.bkmode) { mode = b.dataset.bkmode; return rerender(); }
  if (b.dataset.day) { day = b.dataset.day; mode = 'd'; return rerender(); }
  if (b.dataset.bk) { if (b.dataset.solrow) return toast('쏠쏠에서 온 기록은 쏠쏠 탭에서 고쳐요'); const it = db.get('book', b.dataset.bk); if (it) sheet(it); return; }
  const a = b.dataset.act;
  if (a === 'bkAdd') sheet({ kind: 'out', date: mode === 'd' ? day : today() });
  else if (a === 'bkDel') confirmTwice(b, async () => { closeSheet(); await db.del('book', b.dataset.id); toast('삭제했어요'); });
  else if (/^bk(Prev|Next)[MYD]$/.test(a)) step(a.slice(-1), a.includes('Next') ? 1 : -1);
  else if (a === 'bkAi' || a === 'bkAsk') (await import('./bookai.js?v=202612122355')).open(a === 'bkAsk' ? 'ask' : 'rec');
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
