import { esc, num, won, man, today, thisYm, md, uid } from './util.js?v=202701020925';
import * as db from './db.js?v=202701020925';
import { $, $$, kpi, signed, pn, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202701020925';
import { donut, area, showTip, hideTip } from './charts.js?v=202701020925';
import * as yen from './yen.js?v=202701020925';
import * as usd from './usd.js?v=202701020925';
import * as ipo from './ipo.js?v=202701020925';
import * as event from './event.js?v=202701020925';
import * as card from './card.js?v=202701020925';
import * as mvno from './mvno.js?v=202701020925';
import * as sol from './sol.js?v=202701020925';
import * as book from './book.js?v=202701020925';
import * as stk from './stocks.js?v=202701020925';
import * as reorder from './reorder.js?v=202701020925';
import * as inv from './invest.js?v=202701020925';
import * as theme from './theme.js?v=202701020925';
import * as swipe from './swipe.js?v=202701020925';
import * as cc from './claudecap.js?v=202701020925';

const CATS = [
  { id: 'cash', label: '현금·예금', hex: '#338ced' }, { id: 'stock', label: '주식·ETF', hex: '#e76624' }, { id: 'yen', label: '엔화', hex: '#00a888' }, { id: 'usd', label: '달러', hex: '#5f7fd6' },
  { id: 'realty', label: '부동산', hex: '#d28e05' }, { id: 'pension', label: '연금·보험', hex: '#e24d8b' }, { id: 'crypto', label: '코인', hex: '#0aac23' }, { id: 'etc', label: '기타', hex: '#9887ef' },
];
const ACCT_CATS = [...CATS.filter(c => c.id !== 'yen' && c.id !== 'usd'), { id: 'debt', label: '대출·부채', hex: '#eb6263' }];
/** 자산 주인: 나 / 엄마 / 아빠. owner 가 없는 예전 계좌는 '나' 것이에요 */
const OWNERS = [['me', '나'], ['mom', '엄마'], ['dad', '아빠']];
const ownerOf = a => OWNERS.some(o => o[0] === a.owner) ? a.owner : 'me';
let who = localStorage.getItem('assetWho') || 'me';
if (!['me', 'mom', 'dad', 'all'].includes(who)) who = 'me';
const myAccts = () => db.all('accounts').filter(a => ownerOf(a) === 'me');

/* ---------- 순자산 ---------- */
function netWorth(owner = 'me') {
  const by = Object.fromEntries(CATS.map(c => [c.id, 0])); let debt = 0;
  for (const a of db.all('accounts').filter(a => owner === 'all' || ownerOf(a) === owner)) { if (a.cat === 'debt') debt += num(a.value); else by[a.cat in by ? a.cat : 'etc'] += stk.acctValue(a); }
  const y = yen.calc(); if (owner === 'me' || owner === 'all') by.yen += y.openYen > 0 ? y.value : 0;
  const u = usd.calc(); if (owner === 'me' || owner === 'all') by.usd += u.openUsd > 0 ? u.value : 0;
  const assets = Object.values(by).reduce((a, b) => a + b, 0);
  return { by, assets, debt, net: assets - debt };
}
let snapT;
function snapshot() {
  clearTimeout(snapT); snapT = setTimeout(() => {
    const n = netWorth(); if (!n.assets && !n.debt) return;
    const ym = thisYm(), prev = db.get('history', ym);
    if (prev?.manual || (prev && prev.net === Math.round(n.net) && prev.assets === Math.round(n.assets))) return;
    db.put('history', { id: ym, net: Math.round(n.net), assets: Math.round(n.assets), debt: Math.round(n.debt), by: Object.fromEntries(Object.entries(n.by).map(([k, v]) => [k, Math.round(v)])) });
  }, 1500);
}

/* ---------- 라우팅 ---------- */
const VIEWS = ['home', 'assets', 'yen', 'usd', 'ipo', 'event', 'card', 'mvno', 'sol', 'book', 'settings'];
let view = 'home';
function route(drawn) { // drawn === true: 옆으로 밀 때 이미 그려 둔 화면이라 다시 그리지 않아요
  if (location.hash.startsWith('#homejoin=')) { sessionStorage.setItem('homeJoin', location.hash.slice(10)); history.replaceState(null, '', '#book'); }
  if (location.hash.startsWith('#join=')) { sessionStorage.setItem('joinCode', location.hash.slice(6)); history.replaceState(null, '', '#sol'); }
  if (location.hash.startsWith('#cap=')) { const ok = cc.stash(location.hash); history.replaceState(null, '', '#home'); if (!ok) toast('캡처 내용이 온전히 오지 않았어요. 다시 읽어 주세요'); else if (stored) takeCap(); }
  view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  $$('section[data-v]').forEach(s => s.classList.toggle('on', s.dataset.v === view));
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.t === view));
  if (drawn !== true) render(true); scrollTo({ top: 0 });
  if (view === 'yen') yen.refreshLive(); // 엔화 환율은 엔화 탭에 들어올 때만 새로 받아요
  if (view === 'usd') usd.refreshLive(); // 달러도 같은 방식
}
addEventListener('hashchange', route);
/* Claude가 읽은 캡처 값: 내 기록을 다 불러온 뒤 그 탭으로 옮겨 확인 화면을 띄워요 (저장은 확인한 다음에만) */
let stored = false;
async function takeCap() {
  const g = await cc.take(); if (!g) return;
  if (g.bad) return toast('캡처 내용이 온전히 오지 않았어요. 다시 읽어 주세요');
  if (!(g.kind === 'ipo' && !$('#sheet').hidden)) closeSheet();
  history.replaceState(null, '', '#' + g.kind); route();
  ({ book: book.takeClaude, sol: sol.takeClaude, yen: yen.takeClaude, usd: usd.takeClaude, ipo: ipo.takeClaude, event: event.takeClaude })[g.kind](g.items);
}

/* ---------- 아래 탭: 보이기/숨기기, 길게 눌러 자리 바꾸기 (계정마다 settings/ui 에 저장) ---------- */
// 기본 순서 (사용자 요청 2026-12-17): 홈/가계부/부수입/엔화/달러/공모주/자산
const TABS = [['home', '홈'], ['book', '가계부'], ['sol', '부수입'], ['yen', '엔화'], ['usd', '달러'], ['ipo', '공모주'], ['event', '이벤트'], ['card', '카드'], ['mvno', '알뜰폰'], ['assets', '자산']];
const TABS_V = 2; // 이 숫자보다 예전에 저장된 순서는 한 번 버리고 기본 순서로 맞춰요
const uiSet = () => db.get('settings', 'ui') || {};
function tabOrder() {
  const o = ((uiSet().tabsV || 0) >= TABS_V ? uiSet().tabs || [] : []).filter(t => TABS.some(x => x[0] === t));
  // 새로 생긴 탭(예: 달러)은 기본 순서에서 바로 앞 탭 뒤에 끼워 넣어요
  TABS.forEach(([t], i) => { if (o.includes(t)) return; const prev = i ? o.indexOf(TABS[i - 1][0]) : -1; o.splice(prev >= 0 ? prev + 1 : o.length, 0, t); });
  return o;
}
function applyNav() {
  const nav = $('#nav'), hide = new Set(uiSet().hide || []), last = nav.querySelector('a[data-t=settings]');
  for (const t of tabOrder()) { const a = nav.querySelector(`a[data-t=${t}]`); if (!a) continue; a.dataset.sort = t; a.hidden = t !== 'home' && hide.has(t); nav.insertBefore(a, last); }
}
reorder.enable($('#nav'), ids => db.put('settings', { ...uiSet(), id: 'ui', tabs: ids, tabsV: TABS_V }), { sel: '#nav a[data-sort]', axis: () => matchMedia('(min-width: 900px)').matches ? 'y' : 'x' });
swipe.enable($('#main'), { tabs: () => { const hide = new Set(uiSet().hide || []); return tabOrder().filter(t => t === 'home' || !hide.has(t)); }, current: () => view, draw,
  mark: t => $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.t === t)), go: t => { history.pushState(null, '', '#' + t); route(true); } });
function render(force) {
  if (!force && (document.body.classList.contains('sorting') || document.body.classList.contains('swiping'))) return later(); // 끌어서 옮기거나 옆으로 미는 중에는 놓은 다음에 다시 그려요
  if (!force && !$('#sheet').hidden) return; // 입력 중에는 화면을 다시 그리지 않음
  if (!force && document.activeElement?.matches?.('section input, section textarea, section select')) { pendingRender = true; return; }
  $('#todayLabel').textContent = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  draw(view);
}
function draw(v) {
  const el = $(`section[data-v=${v}]`);
  ({ home: renderHome, assets: renderAssets, yen: yen.render, usd: usd.render, ipo: ipo.render, event: event.render, card: card.render, mvno: mvno.render, sol: sol.render, book: book.render, settings: renderSettings })[v](el);
}
let pendingRender = false;
document.addEventListener('focusout', () => setTimeout(() => { if (pendingRender && !document.activeElement?.matches?.('section input, section textarea, section select')) { pendingRender = false; render(); } }, 50));
const sheetObs = new MutationObserver(() => { if ($('#sheet').hidden) later(); }); sheetObs.observe(document.getElementById('sheet'), { attributes: true, attributeFilter: ['hidden'] });
let rT; const later = () => { clearTimeout(rT); rT = setTimeout(() => render(), 60); };
let syT, cloudReady = false;
const syncLater = () => { if (!cloudReady && db.storeMode() !== 'local') return; clearTimeout(syT); syT = setTimeout(() => sol.autoSync(ipo.soldAll(), event.paidAll(), card.paidAll()), 2500); };
db.onChange(n => { if (n === 'settings') { applyNav(); if (stored || db.storeMode() === 'cloud') theme.fromAccount(uiSet().theme); } later(); if (n === 'accounts' || n === 'yenLots' || n === 'yenRates' || n === 'usdLots' || n === 'usdRates' || n === 'prices') snapshot(); if (n === 'yenLots' || n === 'usdLots' || n === 'ipos' || n === 'events' || n === 'cards') syncLater(); });

/* ---------- 홈 ---------- */
// 홈 카드 순서 (기본: 공모주/부수입/엔화/달러). 길게 눌러 끌면 settings/ui.home 에 저장돼요
const HOME_CARDS = ['ipo', 'sol', 'yen', 'usd', 'event', 'card', 'mvno'];
function homeOrder() { const o = (uiSet().home || []).filter(k => HOME_CARDS.includes(k)); return [...o, ...HOME_CARDS.filter(k => !o.includes(k))]; }
let homeSortOn = false;
function renderHome(el) {
  if (!homeSortOn) { homeSortOn = true; reorder.enable(el, ids => db.put('settings', { ...uiSet(), id: 'ui', home: ids }), { sel: '#homeMods > a[data-sort]', axis: c => getComputedStyle(c.parentElement).gridTemplateColumns.split(' ').length > 1 ? 'xy' : 'y' }); }
  const n = netWorth(), hist = db.all('history').sort((a, b) => a.id.localeCompare(b.id)).map(h => ({ ym: h.id, y: h.net }));
  const y = yen.calc(), u = usd.calc(), I = ipo.summary(), Sl = sol.summary(), Ev = event.summary(), Mv = mvno.summary(), Cd = card.summary(), up = ipo.upcoming(10).slice(0, 5);
  const prev = hist.length > 1 ? hist[hist.length - 2] : null;
  const items = CATS.map(c => ({ label: c.label, value: Math.max(0, n.by[c.id]), color: c.hex })).filter(x => x.value > 0);
  const cf = sol.conflicts().length;
  el.innerHTML = moveCard() + (cf ? `<a class="card warn cflink" href="#sol"><span class="grow"><b>부수입에 겹치는 것 같은 기록이 ${cf}건 있어요</b><small class="mut">눌러서 어느 쪽을 남길지 골라 주세요</small></span><span>›</span></a>` : '') + `
  <div class="card hero"><span class="lab">올해 재테크로 번 돈</span><div class="fig num ${pn(Sl.yearNet)}">${signed(Sl.yearNet)}</div>
    <div class="delta">이번 달 <b class="${pn(Sl.monthNet)}">${signed(Sl.monthNet)}</b> · 공모주·이벤트·카드·엔화·달러·부수입을 모두 더한 금액이에요.</div>
    <div class="split3"><div><small>엔화 평가</small><b class="num ${pn(y.unreal)}">${y.openYen ? signed(y.unreal) : '보유 없음'}</b></div><div><small>진행 공모주</small><b class="num">${I.active}종목</b></div><div><small>열흘 안 일정</small><b class="num">${up.length}건</b></div></div></div>
  ${db.memberCount() != null ? `<div class="card members"><span class="mico">👥</span><div class="grow"><small class="mut">굴려굴려에 가입한 사람</small><b class="num">${db.memberCount().toLocaleString()}명</b></div><span class="mut sm">함께 굴리는 중</span></div>` : ''}
  <div class="modules" id="homeMods">${homeOrder().map(k => ({
    ipo: `<a class="card mod" draggable="false" data-sort="ipo" href="#ipo"><span class="tag" style="--c:var(--s2)">공모주</span><b class="num ${pn(I.yearNet)}">${signed(I.yearNet)}</b><small class="mut">올해 순수익 ${I.yearCount}종목 · 진행 중 ${I.active}종목 · 가용 ${man(I.avail)}원</small></a>`,
    sol: `<a class="card mod" draggable="false" data-sort="sol" href="#sol"><span class="tag" style="--c:var(--s7)">부수입</span><b class="num ${pn(Sl.monthNet)}">${signed(Sl.monthNet)}</b><small class="mut">이번 달 가족 부수입 · 올해 ${signed(Sl.yearNet)}</small></a>`,
    yen: `<a class="card mod" draggable="false" data-sort="yen" href="#yen"><span class="tag" style="--c:var(--s3)">엔화 환테크</span><b class="num">${y.openYen ? won(y.value) : '보유 없음'}</b><small class="mut">${y.openYen ? `¥${Math.round(y.openYen).toLocaleString()} · 평가 <span class="${pn(y.unreal)}">${signed(y.unreal)}</span> · ` : ''}올해 실현 <span class="${pn(y.yearReal)}">${signed(y.yearReal)}</span></small></a>`,
    usd: `<a class="card mod" draggable="false" data-sort="usd" href="#usd"><span class="tag" style="--c:#5f7fd6">달러 환테크</span><b class="num">${u.openUsd ? won(u.value) : '보유 없음'}</b><small class="mut">${u.openUsd ? `$${u.openUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} · 평가 <span class="${pn(u.unreal)}">${signed(u.unreal)}</span> · ` : ''}올해 실현 <span class="${pn(u.yearReal)}">${signed(u.yearReal)}</span></small></a>`
  , event: `<a class="card mod" draggable="false" data-sort="event" href="#event"><span class="tag" style="--c:var(--s6)">금융사 이벤트</span><b class="num ${pn(Ev.active ? Ev.expect : Ev.yearNet)}">${Ev.active ? signed(Ev.expect) : Ev.yearNet ? signed(Ev.yearNet) : '진행 없음'}</b><small class="mut">${Ev.active ? `진행 ${Ev.active}개에서 남을 돈${Ev.next ? ` · <span class="${Ev.next.hot ? 'gold' : ''}">${Ev.next.dday} ${esc(Ev.next.name)} ${Ev.next.t}</span>` : ''}` : Ev.yearNet ? '올해 이벤트로 번 돈' : '주식 옮기기, 월급 입금, 매달 거래 이벤트를 챙겨 드려요'}</small></a>`
  , card: `<a class="card mod" draggable="false" data-sort="card" href="#card"><span class="tag" style="--c:var(--s5)">카드테크</span><b class="num ${pn(Cd.expect || Cd.yearNet)}">${Cd.expect ? signed(Cd.expect) : Cd.yearNet ? signed(Cd.yearNet) : Cd.active ? `진행 ${Cd.active}장` : '진행 없음'}</b><small class="mut">${Cd.total ? [Cd.expect ? '받을 혜택금' : Cd.yearNet ? '올해 번 돈' : '', Cd.next ? `<span class="${Cd.next.hot ? 'gold' : ''}">${Cd.next.dday} ${esc(Cd.next.name)} ${Cd.next.t}</span>` : '', Cd.ready ? `다시 가능한 카드사 ${Cd.ready}곳` : ''].filter(Boolean).join(' · ') || '다시 가능한 날을 챙기는 중이에요' : '발급·해지·혜택금 날짜를 챙겨 드려요'}</small></a>`
  , mvno: `<a class="card mod" draggable="false" data-sort="mvno" href="#mvno"><span class="tag" style="--c:var(--s1)">알뜰폰</span><b class="num ${pn(Mv.active ? Mv.expect : Mv.yearNet)}">${Mv.active ? signed(Mv.expect) : Mv.total ? signed(Mv.yearNet) : '회선 없음'}</b><small class="mut">${Mv.active ? `쓰는 회선 ${Mv.active}개의 실질 이득${Mv.next ? ` · <span class="${Mv.next.hot ? 'gold' : ''}">${Mv.next.dday} ${esc(Mv.next.name)} ${esc(Mv.next.t)}</span>` : ''}` : Mv.total ? '올해 알뜰폰으로 남은 돈' : '받은 혜택에서 통신비를 빼고 남는 돈을 계산해 드려요'}</small></a>`
  })[k]).join('')}</div>
  <div class="grid2">
    <div class="card"><div class="chead"><h2>다가오는 공모주 일정</h2><a class="sm" href="#ipo">전체 ›</a></div>${up.length ? up.map(e => `<div class="ev"><span class="dot" style="background:${e.c}"></span><div class="grow"><b>${esc(e.i.name)}</b> <span class="mut sm">${e.t}</span></div><span class="when">${md(e.d)}</span></div>`).join('') : '<div class="none">열흘 안에 잡힌 일정이 없어요.</div>'}</div>
    <div class="card"><div class="chead"><h2>월별 부수입</h2><span class="mut sm">${new Date().getFullYear()}년 · 부수입 장부 기준</span></div><div id="sideBars" class="chart"></div></div>
  </div>
  <h2 class="sectit">내 자산 한눈에</h2>
  <div class="card"><div class="split3 flat"><div><small>총자산</small><b class="num">${man(n.assets)}원</b></div><div><small>부채</small><b class="num neg">${man(n.debt)}원</b></div><div><small>순자산</small><b class="num">${man(n.net)}원</b></div></div>
    <p class="mut sm" style="margin:10px 0 0">${prev ? `지난 기록(${+prev.ym.slice(5)}월)보다 <b class="${pn(n.net - prev.y)}">${signed(n.net - prev.y)}</b>` : n.assets ? '다음 달부터 전월 대비 변화가 보여요.' : '자산 탭에서 계좌를 넣으면 계산돼요.'}</p></div>
  <div class="grid2">
    <div class="card"><div class="chead"><h2>자산 비중</h2><span class="mut sm">${n.debt ? `부채 ${man(n.debt)}원 별도` : ''}</span></div><div class="donutWrap"><div id="donut" class="donut"></div><div id="donutLegend" class="legend"></div></div></div>
    <div class="card"><div class="chead"><h2>월별 순자산 추이</h2><span class="mut sm">매달 자동 기록</span></div><div id="trend" class="chart"></div></div>
  </div>`;
  const legend = $('#donutLegend');
  if (!items.length) $('#donut').innerHTML = '<div class="none" style="text-align:center">자산을 추가하면 비중이 그려져요.</div>';
  else {
    const ch = donut($('#donut'), items, { center: man(n.assets), sub: '총자산', onHover: k => legend.querySelectorAll('.li').forEach((li, i) => li.classList.toggle('hl', i === k)) });
    legend.innerHTML = items.map((it, k) => `<div class="li" data-k="${k}"><i style="background:${it.color}"></i><span>${esc(it.label)}</span><span class="v num">${man(it.value)}</span><span class="p num">${(it.value / n.assets * 100).toFixed(1)}%</span></div>`).join('');
    legend.querySelectorAll('.li').forEach(li => { li.onpointerenter = () => ch.highlight(+li.dataset.k); li.onpointerleave = () => ch.highlight(null); });
  }
  area($('#trend'), hist, { empty: '자산을 등록하면 이번 달부터 기록돼요. 설정에서 지난달 금액도 넣을 수 있어요.' });
  stacked($('#sideBars'), sol.byCatMonthly());
}
/** 월별 부수입 누적 막대: 공모주 / 엔화 / 그 밖의 부수입 (부수입 장부의 분류 기준, 순수익) */
function stacked(el, M) {
  const SER = [['공모주', '#e76624'], ['엔화', '#00a888'], ['그 밖의 부수입', '#9887ef']];
  const W = Math.max(300, el.clientWidth || 560), H = 200, L = 44, R = 8, T = 10, B = 24;
  const pos = M.map(r => r.map(v => Math.max(0, v))), tot = M.map(r => r.reduce((a, b) => a + b, 0));
  const mx = Math.max(1, ...pos.map(r => r.reduce((a, b) => a + b, 0))), st = 10 ** Math.floor(Math.log10(mx)), top = Math.ceil(mx / st) * st;
  const y = v => T + (top - v) / top * (H - T - B), bw = (W - L - R) / 12, w = Math.min(26, bw * .62);
  let g = [0, top / 2, top].map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" stroke="rgb(var(--fg)/${t ? .06 : .2})"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" fill="var(--mut)" font-size="11">${man(t)}</text>`).join('');
  for (let m = 0; m < 12; m++) {
    const x = L + bw * m + (bw - w) / 2; let acc = 0;
    pos[m].forEach((v, k) => { if (v <= 0) return; const y0 = y(acc), y1 = y(acc + v); g += `<rect x="${x}" y="${y1}" width="${w}" height="${Math.max(1, y0 - y1 - 2)}" rx="2" fill="${SER[k][1]}"/>`; acc += v; });
    g += `<text x="${L + bw * m + bw / 2}" y="${H - 6}" text-anchor="middle" fill="var(--mut)" font-size="11">${m + 1}</text><rect data-tip data-m="${m}" x="${L + bw * m}" y="0" width="${bw}" height="${H}" fill="transparent"/>`;
  }
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="월별 부수입">${g}</svg><div class="legend inline">${SER.map(([t, c]) => `<span><i style="background:${c}"></i>${t}</span>`).join('')}</div>`;
  const svg = el.querySelector('svg');
  const mv = e => { const r = e.target.closest('rect[data-m]'); if (!r) return; const m = +r.dataset.m; showTip(`${m + 1}월 순수익 <b>${signed(tot[m])}</b><br>${SER.map(([t], k) => `${t} ${signed(M[m][k])}`).join('<br>')}`, e.clientX, e.clientY); };
  svg.addEventListener('pointermove', mv); svg.addEventListener('pointerdown', mv); svg.addEventListener('pointerleave', hideTip);
}

/* ---------- 자산 ---------- */
/** 같은 종류 안에서 끌어 놓은 순서를 저장 */
async function saveOrder(ids) { for (const [i, id] of ids.entries()) { const a = db.get('accounts', id); if (a && a.order !== i) await db.put('accounts', { ...a, order: i }); } }
let reorderOn = false;
function renderAssets(el) {
  if (!reorderOn) { reorder.enable(el, saveOrder); reorderOn = true; }
  const n = netWorth(who), y = yen.calc(), u = usd.calc(), showYen = who === 'me' || who === 'all';
  stk.ensurePrices(db.all('accounts').filter(stk.isStockAcct));
  const mine = db.all('accounts').filter(a => who === 'all' || ownerOf(a) === who), oname = k => OWNERS.find(o => o[0] === k)[1];
  const groups = ACCT_CATS.map(c => ({ c, list: mine.filter(a => a.cat === c.id).sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || stk.acctValue(b) - stk.acctValue(a)) })).filter(g => g.list.length);
  el.innerHTML = `<div class="chead"><h1>자산·부채</h1><button class="pri" data-act="addAcct">+ 추가</button></div>
  <div class="seg whoSeg" role="group" aria-label="누구 자산">${[...OWNERS, ['all', '전체']].map(([k, t]) => `<button type="button" data-who="${k}" aria-pressed="${who === k}">${t}</button>`).join('')}</div>
  ${who === 'all' ? `<div class="whoSum">${OWNERS.map(([k, t]) => { const w = netWorth(k); return `<button type="button" class="card" data-who="${k}"><small>${t}</small><b class="num">${man(w.net)}원</b></button>`; }).join('')}</div>` : ''}
  <div class="kpis">${kpi((who === 'me' ? '' : who === 'all' ? '가족 ' : oname(who) + ' ') + '총자산', man(n.assets) + '원')}${kpi('부채', man(n.debt) + '원')}${kpi('순자산', man(n.net) + '원', '', 'gold')}</div>
  ${allocCard(n)}
  <p class="mut sm">은행·증권·연금·부동산·대출을 계좌 단위로 적어 두세요. 금액을 고치면 이번 달 기록이 함께 갱신돼요. 엔화·달러는 각 탭의 보유분이 자동으로 들어가고, 주식 계좌에 종목을 넣으면 시세가 자동으로 반영돼요. 가계부에서 「투자」로 적은 예금·적금·주식도 여기에 바로 더해져요. 계좌를 길게 누르거나 오른쪽 ⠿를 잡고 끌면 순서를 바꿀 수 있어요.</p>
  <div class="acols">${groups.map(({ c, list }) => `<div class="group" id="grp-${c.id}"><h3><span>${esc(c.label)}</span><span class="num">${man(list.reduce((s, a) => s + stk.acctValue(a), 0))}원</span></h3>${list.map(a => `<div class="acct" data-sort="${esc(a.id)}"><button class="item" data-act="${stk.isStockAcct(a) ? 'toggleHold' : 'editAcct'}" data-id="${esc(a.id)}"${stk.isStockAcct(a) ? ` aria-expanded="${stk.open.has(a.id)}"` : ''}><span class="dot" style="background:${c.hex}"></span><span class="t"><b>${who === 'all' && ownerOf(a) !== 'me' ? `<span class="otag">${oname(ownerOf(a))}</span>` : ''}${esc(a.name)}</b><small>${stk.isStockAcct(a) ? `${a.holdings.length}종목 · ${stk.open.has(a.id) ? '접기 ▲' : '눌러서 자세히 ▼'}${a.memo ? ' · ' + esc(a.memo) : ''}` : esc(a.memo || '') + (a.updatedAt ? (a.memo ? ' · ' : '') + md(a.updatedAt) + ' 갱신' : '')}${(t => t ? ` · <span class="gold">${t}</span>` : '')(inv.monthNote(a.id))}</small></span><span class="a num ${c.id === 'debt' ? 'neg' : ''}">${c.id === 'debt' ? '−' : ''}${won(stk.acctValue(a))}</span></button>${list.length > 1 ? '<span class="grip" aria-label="끌어서 순서 바꾸기">⠿</span>' : ''}${stk.isStockAcct(a) ? stk.holdingsHtml(a) : ''}</div>`).join('')}</div>`).join('')}
  ${showYen && y.openYen > 0 ? `<div class="group" id="grp-yen"><h3><span>엔화 (자동)</span><span class="num">${man(y.value)}원</span></h3><a class="item" href="#yen"><span class="dot" style="background:#00a888"></span><span class="t"><b>엔화 보유분</b><small>¥${Math.round(y.openYen).toLocaleString()} × ${y.cr ? y.cr.rate : '매수가'}원/100엔</small></span><span class="a num">${won(y.value)}</span></a></div>` : ''}
  ${showYen && u.openUsd > 0 ? `<div class="group" id="grp-usd"><h3><span>달러 (자동)</span><span class="num">${man(u.value)}원</span></h3><a class="item" href="#usd"><span class="dot" style="background:#5f7fd6"></span><span class="t"><b>달러 보유분</b><small>$${u.openUsd.toLocaleString('en-US', { maximumFractionDigits: 2 })} × ${u.cr ? u.cr.rate : '매수가'}원/달러</small></span><span class="a num">${won(u.value)}</span></a></div>` : ''}</div>
  ${!groups.length ? `<div class="card empty"><h3>${who === 'mom' || who === 'dad' ? oname(who) + ' 계좌를 추가해 보세요' : '계좌를 추가해 보세요'}</h3><p class="mut">예: 주거래 통장, 증권 계좌, 연금저축, 주택담보대출</p><button class="pri" data-act="addAcct">+ 첫 계좌 추가</button></div>` : ''}`;
  drawAlloc(n);
}
/* 자산 배분 그래픽: 종류별 도넛 + 범례(누르면 그 종류로 이동) + 부채 비율 + (전체일 때) 가족별 비중 막대 */
const OWNER_HEX = { me: '#d9b46c', mom: '#e24d8b', dad: '#338ced' };
const allocItems = n => CATS.map(c => ({ id: c.id, label: c.label, value: Math.max(0, n.by[c.id]), color: c.hex })).filter(x => x.value > 0).sort((a, b) => b.value - a.value);
function allocCard(n) {
  if (!allocItems(n).length) return '';
  const dr = n.assets ? Math.min(100, n.debt / n.assets * 100) : 0;
  let fam = '';
  if (who === 'all') {
    const parts = OWNERS.map(([k, t]) => ({ k, t, v: Math.max(0, netWorth(k).assets) })).filter(p => p.v > 0), tot = parts.reduce((s, p) => s + p.v, 0);
    if (parts.length > 1) fam = `<div class="allocSub"><div class="allocRow"><small>가족별 자산 비중</small></div>
      <div class="stackBar">${parts.map(p => `<span data-tip style="flex:${p.v};background:${OWNER_HEX[p.k]}" title="${p.t} ${man(p.v)}원"></span>`).join('')}</div>
      <div class="legend inline">${parts.map(p => `<span><i style="background:${OWNER_HEX[p.k]}"></i>${p.t} <b class="num">${(p.v / tot * 100).toFixed(0)}%</b></span>`).join('')}</div></div>`;
  }
  return `<div class="card alloc"><div class="chead"><h2>자산 배분</h2><span class="mut sm">항목을 누르면 그 계좌로 가요</span></div>
    <div class="donutWrap"><div id="allocDonut" class="donut"></div><div id="allocLegend" class="legend"></div></div>
    ${n.debt > 0 ? `<div class="allocSub"><div class="allocRow"><small>부채 비율 <span class="mut">(총자산 대비)</span></small><b class="num ${dr >= 50 ? 'neg' : ''}">${dr.toFixed(1)}%</b></div>
      <div class="meter"><span style="width:${dr.toFixed(1)}%"></span></div></div>` : ''}${fam}</div>`;
}
function drawAlloc(n) {
  const box = $('#allocDonut'); if (!box) return;
  const items = allocItems(n), legend = $('#allocLegend');
  const ch = donut(box, items, { center: man(n.assets), sub: '총자산', pct: true, onHover: k => legend.querySelectorAll('.li').forEach((li, i) => li.classList.toggle('hl', i === k)) });
  legend.innerHTML = items.map((it, k) => `<button type="button" class="li" data-k="${k}" data-go="${it.id}"><i style="background:${it.color}"></i><span>${esc(it.label)}</span><span class="v num">${man(it.value)}</span><span class="p num">${(it.value / n.assets * 100).toFixed(1)}%</span></button>`).join('');
  legend.querySelectorAll('.li').forEach(li => {
    li.onpointerenter = () => ch.highlight(+li.dataset.k); li.onpointerleave = () => ch.highlight(null);
    li.onclick = () => document.getElementById('grp-' + li.dataset.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  box.querySelectorAll('path[data-k]').forEach(p => p.addEventListener('click', () => document.getElementById('grp-' + items[+p.dataset.k].id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
}
function acctSheet(id) {
  const a = db.get('accounts', id) || { id: uid(), cat: 'cash', owner: who === 'all' ? 'me' : who };
  // 예전에 금액만 적어 둔 주식 계좌는 종목을 넣기 전까지 그 금액 칸을 그대로 보여 줘요
  const legacy = a.cat === 'stock' && !a.holdings && num(a.value) > 0;
  openSheet(`<h2>${id ? '수정' : '자산·부채 추가'}</h2><div class="form">
    ${field('name', '이름', a.name, 'text', 'maxlength="40" placeholder="예: 주거래 통장, 키움 주식계좌"')}${select('owner', '누구 자산', ownerOf(a), OWNERS)}${select('cat', '종류', a.cat, ACCT_CATS.map(c => [c.id, c.label]))}
    <div class="valbox"${a.cat === 'stock' && !legacy ? ' hidden' : ''}>${moneyIn('value', '금액(원)', a.value, '12,000,000')}</div>
    ${stk.stockSection(a)}
    ${field('memo', '메모', a.memo, 'text', 'maxlength="60" placeholder="예: 신한은행, 금리 3.1%"')}${id ? inv.history(id) : ''}</div>${sheetActions(!!id, 'delAcct', a.id)}`,
    async fd => {
      const name = String(fd.get('name')).trim(); if (!name) return toast('이름을 넣어 주세요');
      const cat = fd.get('cat'), holdings = cat === 'stock' ? stk.readHoldings(fd) : [];
      if (holdings.bad?.length) return toast(`「${holdings.bad[0]}」 이름이 너무 길어요. 6자리 종목코드(예: 005930)로 넣어 주세요`);
      const o = { ...a, name, cat, owner: fd.get('owner') || 'me', memo: String(fd.get('memo')).trim(), updatedAt: today() };
      if (holdings.length) { o.holdings = [...holdings]; o.cash = num(fd.get('cash')); o.value = stk.acctValue(o); }
      else if (cat === 'stock' && !legacy) { o.holdings = []; o.cash = num(fd.get('cash')); o.value = o.cash; }
      else { delete o.holdings; delete o.cash; o.value = num(fd.get('value')); }
      closeSheet(); await db.put('accounts', o); stk.requestPrices(holdings);
      const wait = holdings.filter(h => !db.get('prices', h.code)?.price).length;
      toast(!holdings.length ? '저장했어요' : wait ? '저장했어요. 새 종목 가격은 평일 장 마감 뒤(오후 4시쯤) 종가로 채워져요' : '저장했어요. 평가금액은 매일 장 마감 뒤 종가로 바뀌어요');
    });
  const f = $('#sForm'), sync = () => { const st = f.cat.value === 'stock', hasRows = st && [...f.querySelectorAll('[name=h_code]')].some(i => i.value.trim()); f.querySelector('.stockbox').hidden = !st; f.querySelector('.valbox').hidden = st && (hasRows || !legacy); };
  f.oninput = e => { sync(); const i = e?.target; if (i?.name === 'h_code') { const box = i.parentElement.querySelector('.sugg'), h = stk.suggestHtml(i.value); box.innerHTML = h; box.hidden = !h; } };
  f.cat.onchange = sync; stk.loadList();
}

/* ---------- 데이터 옮기기 (Claude 앱 → GitHub 앱) ---------- */
const mv = { msg: '', out: '' };
let hideWelcome = localStorage.getItem('hideWelcome') === '1';
const isEmpty = () => !db.all('ipos').length && !db.all('yenLots').length && !db.all('usdLots').length && !db.all('solEntries').length;
function moveCard() {
  if (db.storeMode() === 'cloud' && db.provider() === 'Firebase' && isEmpty() && !hideWelcome) return `<div class="card move"><h2>반가워요, ${esc(db.fbUser()?.name || '')}님 👋</h2>
    <p class="mut sm">여기는 내 재테크를 굴리는 곳이에요. 내 기록은 나만 볼 수 있어요.</p>
    <ol class="steps"><li><b>엔화</b> 탭: 엔화를 사고판 기록을 넣으면 목표가와 수익을 계산해 줘요.</li><li><b>공모주</b> 탭: 다가오는 공모주 일정이 자동으로 채워지고, 청약·수익을 기록할 수 있어요.</li><li><b>부수입</b> 탭: 월급 말고 따로 번 돈을 적는 장부예요. 가족·친구와 「함께 쓰기」도 돼요.</li></ol>
    <div class="row"><button data-act="welcomeHide">알겠어요</button></div>
    <details><summary class="mut sm">예전 백업이 있어요</summary><textarea id="moveText" placeholder="여기를 길게 눌러 붙여넣기"></textarea><div class="row"><button data-act="pasteImport">붙여넣고 가져오기</button><button data-act="moveImport">이 칸 내용 가져오기</button></div></details></div>`;
  if (db.provider() === 'Claude') return `<div class="card move"><h2>GitHub 앱으로 옮기기</h2><p class="mut sm">「데이터 복사」를 누른 뒤 GitHub 앱 홈의 「붙여넣고 가져오기」를 누르면 끝나요.</p>
    <div class="row"><button class="pri grow" data-act="moveCopy">데이터 복사</button></div>${mv.out ? `<textarea id="moveOut" readonly>${esc(mv.out)}</textarea>` : ''}<p class="mut sm" id="moveNote">${mv.msg}</p></div>`;
  return '';
}
async function doImport(t) {
  let v; try { v = JSON.parse(t); } catch { return toast('복사한 내용이 올바르지 않아요. 다시 복사해 주세요'); }
  if (v?.app !== '자산 대시보드') return toast('자산 대시보드 데이터가 아니에요');
  toast('가져오는 중이에요…'); const k = await db.importAll(v); toast(`${k}개 항목을 가져왔어요`); later();
}

/* ---------- 설정 ---------- */
function renderSettings(el) {
  const H = db.all('history').sort((a, b) => b.id.localeCompare(a.id)), mode = db.storeMode();
  el.innerHTML = `<h1>설정</h1>
  ${theme.card()}
  <div class="scols"><div class="card"><h2>저장 위치</h2><p class="${mode === 'cloud' ? 'pos' : 'mut'}">${mode !== 'cloud' ? '지금은 이 브라우저에만 저장돼요.' : db.provider() === 'Firebase' ? `구글 계정(${esc(db.fbUser()?.email || '')})으로 Firebase에 저장돼요. 폰·태블릿 어디서 열어도 같은 데이터가 보여요.` : '내 Claude 계정에 저장돼요. 폰·태블릿 어디서 열어도 같은 데이터가 보여요.'}</p>${db.provider() === 'Firebase' ? '<div class="row"><button data-act="logout">로그아웃</button></div>' : ''}</div>
  <div class="card"><h2>월별 순자산 기록</h2><p class="mut sm">순자산은 매달 자동으로 기록돼요. 앱을 쓰기 전 달의 금액을 넣으면 추이 그래프에 함께 보여요.</p>
    <form class="row" id="histForm"><label>월<input name="ym" type="month"></label>${moneyIn('net', '순자산(원)', '')}<button>추가</button></form>
    ${H.map(h => `<div class="ev"><b>${h.id.replace('-', '년 ')}월</b><span class="mut sm">${h.manual ? '직접 입력' : '자동'}</span><span class="when num">${won(h.net)}</span>${h.manual ? `<button class="txt dan" data-act="delHist" data-id="${h.id}">삭제</button>` : ''}</div>`).join('') || '<div class="none">아직 기록이 없어요.</div>'}</div>
  <div class="card"><h2>탭 고르기</h2><p class="mut sm">자주 쓰는 탭만 켜 두세요. 꺼도 기록은 그대로 남아요. 탭을 <b>길게 누르고 끌면</b> 자리를 바꿀 수 있어요. (메뉴가 아래에 있으면 옆으로, 태블릿을 눕혀 왼쪽에 있으면 위아래로) 화면을 <b>옆으로 밀면</b> 이 순서대로 옆 탭으로 넘어가요.</p>
    ${tabOrder().map(t => { const n = TABS.find(x => x[0] === t)[1]; return t === 'home' ? `<label class="item chk"><input type="checkbox" checked disabled><span class="t"><b>${n}</b><small>홈은 항상 보여요</small></span></label>` : `<label class="item chk"><input type="checkbox" data-tab="${t}" ${(uiSet().hide || []).includes(t) ? '' : 'checked'}><span class="t"><b>${n}</b></span></label>`; }).join('')}</div>
  <div class="card"><h2>캡처 읽는 방법</h2><p class="mut sm">Claude로 읽으면 훨씬 정확해요. 이 기기에서 읽으면 Claude 없이도 되지만 고칠 곳이 많을 수 있어요.</p>
    <div class="seg" role="group" aria-label="캡처 읽는 방법">${[['claude', 'Claude로 읽기'], ['phone', '이 기기에서 읽기']].map(([v, t]) => `<button type="button" data-capby="${v}" aria-pressed="${(v === 'claude') === cc.on()}">${t}</button>`).join('')}</div></div>
  <div class="card"><h2>백업</h2><p class="mut sm">전체 데이터를 글로 복사해 보관하거나, 붙여넣어 가져올 수 있어요.</p>
    <div class="row"><button data-act="exportCopy">전체 데이터 복사</button></div>
    <textarea id="importText" placeholder="백업한 글을 여기에 붙여넣기"></textarea><div class="row"><button data-act="importDo">가져오기</button></div></div></div>`;
}

/** 고른 테마를 계정에 저장. 기록을 다 불러오기 전에 골랐으면 불러온 뒤에 저장해요 */
async function saveTheme() { const k = theme.pending(); if (k) { theme.saved(); await db.put('settings', { ...uiSet(), id: 'ui', theme: k }); } }

/* ---------- 이벤트 ---------- */
document.addEventListener('click', async e => {
  const w = e.target.closest('[data-who]'); if (w) { who = w.dataset.who; localStorage.setItem('assetWho', who); render(true); return; }
  const th = e.target.closest('[data-settheme]');
  if (th) { theme.choose(th.dataset.settheme); $$('[data-settheme]').forEach(x => x.setAttribute('aria-checked', x === th)); if (stored) await saveTheme(); return; }
  const cb = e.target.closest('[data-capby]'); if (cb) { await db.put('settings', { ...uiSet(), id: 'ui', capBy: cb.dataset.capby }); render(true); return; }
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'moveCopy') { const t = JSON.stringify(db.exportAll()); try { await navigator.clipboard.writeText(t); mv.out = ''; mv.msg = '✓ 복사했어요. 이제 GitHub 앱 홈에서 「붙여넣고 가져오기」를 누르세요.'; toast('복사했어요'); } catch { mv.out = t; mv.msg = '자동 복사가 막혔어요. 위 칸을 길게 눌러 「모두 선택」 → 「복사」를 해 주세요.'; } render(); const o = $('#moveOut'); if (o) { o.focus(); o.select(); } }
  else if (a === 'pasteImport') { let t = ''; try { t = await navigator.clipboard.readText(); } catch { } if (!t) { b.closest('.card').querySelector('details')?.setAttribute('open', ''); return toast('붙여넣기 권한이 없어요. 아래 칸에 직접 붙여넣어 주세요'); } await doImport(t); }
  else if (a === 'welcomeHide') { hideWelcome = true; localStorage.setItem('hideWelcome', '1'); render(); }
  else if (a === 'moveImport') await doImport($('#moveText').value);
  else if (a === 'login') { try { await db.login(); } catch (err) { toast('로그인하지 못했어요: ' + (err?.code || err?.message || '')); } }
  else if (a === 'logout') confirmTwice(b, () => db.logout());
  else if (a === 'holdAdd') { $('#holdRows').insertAdjacentHTML('beforeend', stk.holdRow()); $('#holdRows .hrow:last-child input')?.focus(); }
  else if (a === 'holdRm') { const r = b.closest('.hrow'); if ($$('#holdRows .hrow').length > 1) r.remove(); else r.querySelectorAll('input').forEach(i => i.value = ''); $('#sForm').oninput?.(); }
  else if (a === 'pickStock') { const box = b.closest('.sugg'), i = box.parentElement.querySelector('input'); i.value = b.dataset.name; box.hidden = true; box.innerHTML = ''; i.blur(); }
  else if (a === 'addAcct') acctSheet();
  else if (a === 'editAcct') acctSheet(id);
  else if (a === 'toggleHold') { const o = !stk.open.has(id); o ? stk.open.add(id) : stk.open.delete(id); render(); }
  else if (a === 'delAcct') confirmTwice(b, async () => { closeSheet(); const old = await db.del('accounts', id); toast('삭제했어요', () => db.put('accounts', old)); });
  else if (a === 'delHist') await db.del('history', id);
  else if (a === 'exportCopy') { const t = JSON.stringify(db.exportAll()); try { await navigator.clipboard.writeText(t); toast('전체 데이터를 복사했어요. 메모장 등에 붙여넣어 보관하세요'); } catch { $('#importText').value = t; toast('아래 칸의 글을 복사해 보관하세요'); } }
  else if (a === 'importDo') { let v; try { v = JSON.parse($('#importText').value); } catch { return toast('형식이 올바르지 않아요'); } if (v?.app !== '자산 대시보드') return toast('자산 대시보드 백업이 아니에요'); const k = await db.importAll(v); $('#importText').value = ''; toast(`${k}개 항목을 가져왔어요`); }
});
document.addEventListener('submit', async e => {
  if (e.target.id !== 'histForm') return; e.preventDefault(); const f = new FormData(e.target);
  const ym = f.get('ym'), v = num(f.get('net')); if (!ym || !v) return toast('월과 금액을 넣어 주세요');
  await db.put('history', { id: ym, net: v, manual: true }); toast('추가했어요');
});
let lastW = innerWidth; addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; later(); });

if (!window.claude?.use) document.documentElement.classList.add('noai');
document.addEventListener('change', e => {
  const t = e.target.dataset?.tab; if (!t) return;
  const hide = new Set(uiSet().hide || []); e.target.checked ? hide.delete(t) : hide.add(t);
  db.put('settings', { ...uiSet(), id: 'ui', hide: [...hide] }); applyNav();
});
applyNav();
route();
db.connect(st => {
  const n = $('#syncNote');
  if (st === 'cloud' || st === 'local' || st === 'error') { stored = true; setTimeout(takeCap, 300); if (theme.pending()) saveTheme(); else theme.fromAccount(uiSet().theme); }
  if (st === 'cloud') { cloudReady = true; n.hidden = true; syncLater(); snapshot(); }
  else if (st === 'slow') { n.hidden = false; n.textContent = '저장소 연결이 늦어지고 있어요. 잠시만 기다려 주세요.'; }
  else if (st === 'login') { n.hidden = false; n.innerHTML = '폰·태블릿에서 같은 데이터를 보려면 구글 계정으로 로그인하세요. <button data-act="login">구글로 로그인</button>'; }
  else if (st === 'error') { n.hidden = false; n.textContent = '저장소에 연결하지 못했어요. 지금 입력하는 내용은 이 브라우저에만 저장돼요.'; }
  else { n.hidden = true; syncLater(); }
  later();
});
