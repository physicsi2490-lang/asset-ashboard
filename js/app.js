import { esc, num, won, man, today, md, uid } from './util.js';
import * as st from './store.js';
import { CATS, ACCT_CATS, catOf } from './store.js';
import { donut, area, bars } from './charts.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const S = () => st.S;
const signed = n => (n < 0 ? '−' : n > 0 ? '+' : '') + man(Math.abs(n)) + '원';
let tT; const toast = t => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => e.classList.remove('on'), 2600); };
const kpi = (label, val, sub = '', cls = '') => `<div class="kpi ${cls}"><small>${label}</small><b class="num">${val}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;

/* ---------- 라우팅 ---------- */
const VIEWS = ['home', 'assets', 'yen', 'ipo', 'sol', 'settings'];
let view = 'home';
function route() {
  view = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
  $$('section[data-v]').forEach(s => s.classList.toggle('on', s.dataset.v === view));
  $$('#nav a').forEach(a => a.classList.toggle('on', a.dataset.t === view));
  render(); scrollTo({ top: 0 });
}
addEventListener('hashchange', route);

/* ---------- 렌더 ---------- */
function render() {
  $('#todayLabel').textContent = new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  ({ home: renderHome, assets: renderAssets, yen: renderYen, ipo: renderIpo, sol: renderSol, settings: renderSettings })[view]();
}

function renderHome() {
  const n = st.netWorth(), hist = st.historySeries(), sol = st.solCalc(), ipo = st.ipoCalc(), yen = st.yenCalc();
  const empty = !n.assets && !n.debt;
  $('#emptyHome').hidden = !empty;
  $('#heroTotal').textContent = won(n.net);
  $('#heroAssets').textContent = man(n.assets) + '원';
  $('#heroDebt').textContent = man(n.debt) + '원';
  $('#heroSide').textContent = sol ? signed(sol.monthNet) : '—';
  const prev = hist.length > 1 ? hist[hist.length - 2] : null;
  $('#heroDelta').innerHTML = prev ? `지난 기록(${+prev.ym.slice(5)}월)보다 <b class="${n.net >= prev.y ? 'pos' : 'neg'}">${signed(n.net - prev.y)}</b>` : (empty ? '자산을 추가하면 여기에 순자산이 계산돼요.' : '다음 달부터 전월 대비 변화가 보여요.');

  const items = CATS.map(c => ({ label: c.label, value: Math.max(0, n.by[c.id]), color: c.hex, id: c.id })).filter(x => x.value > 0);
  const legend = $('#donutLegend');
  if (!items.length) { $('#donut').innerHTML = '<div class="none" style="text-align:center">자산을 추가하면 비중이 그려져요.</div>'; legend.innerHTML = ''; }
  else {
    const ch = donut($('#donut'), items, { center: man(n.assets), sub: '총자산', onHover: k => legend.querySelectorAll('.li').forEach((li, i) => li.classList.toggle('hl', i === k)) });
    legend.innerHTML = items.map((it, k) => `<div class="li" data-k="${k}"><i style="background:${it.color}"></i><span>${esc(it.label)}</span><span class="v num">${man(it.value)}</span><span class="p num">${(it.value / n.assets * 100).toFixed(1)}%</span></div>`).join('');
    legend.querySelectorAll('.li').forEach(li => { li.onpointerenter = () => ch.highlight(+li.dataset.k); li.onpointerleave = () => ch.highlight(null); });
  }
  $('#allocNote').textContent = n.debt ? `부채 ${man(n.debt)}원 별도` : '';
  area($('#trend'), hist, { empty: '자산을 등록하면 이번 달부터 기록돼요. 설정에서 지난달 금액도 넣을 수 있어요.' });

  $('#mYenVal').textContent = yen.hold ? won(yen.value) : '—';
  $('#mYenSub').innerHTML = yen.hold ? `보유 ¥${Math.round(yen.hold).toLocaleString()} · 평가손익 <span class="${yen.unreal >= 0 ? 'pos' : 'neg'}">${signed(yen.unreal)}</span>` : '엔화 거래를 기록해 보세요';
  $('#mIpoVal').textContent = ipo ? signed(ipo.yearNet) : '—';
  $('#mIpoSub').textContent = ipo ? `올해 ${ipo.yearCount}종목 · 진행 중 ${ipo.activeCount}종목` : '공모주 원큐 데이터를 가져와 주세요';
  $('#mSolVal').textContent = sol ? signed(sol.yearNet) : '—';
  $('#mSolSub').textContent = sol ? `올해 누적 · 이번 달 ${signed(sol.monthNet)}` : '쏠쏠 CSV를 가져와 주세요';
}

function renderAssets() {
  const n = st.netWorth(), yen = st.yenCalc();
  const groups = ACCT_CATS.map(c => ({ c, list: S().accounts.filter(a => a.cat === c.id) })).filter(g => g.list.length);
  let h = groups.map(({ c, list }) => {
    const sum = list.reduce((s, a) => s + num(a.value), 0);
    return `<div class="group"><h3><span>${esc(c.label)}</span><span class="num">${man(sum)}원</span></h3>${list.map(a => `<button class="item" data-act="editAcct" data-id="${esc(a.id)}">
      <span class="dot" style="background:${c.hex || 'var(--neg)'}"></span><span class="t"><b>${esc(a.name)}</b><small>${esc(a.memo || '')}${a.updatedAt ? (a.memo ? ' · ' : '') + md(a.updatedAt) + ' 갱신' : ''}</small></span>
      <span class="a num ${c.id === 'debt' ? 'neg' : ''}">${c.id === 'debt' ? '−' : ''}${won(a.value)}</span></button>`).join('')}</div>`;
  }).join('');
  if (yen.hold > 0) h += `<div class="group"><h3><span>엔화 (자동)</span><span class="num">${man(yen.value)}원</span></h3><a class="item" href="#yen" style="text-decoration:none"><span class="dot" style="background:${catOf('yen').hex}"></span><span class="t"><b>엔화 보유분</b><small>¥${Math.round(yen.hold).toLocaleString()} × ${yen.cur || '평균'}원/100엔</small></span><span class="a num">${won(yen.value)}</span></a></div>`;
  $('#acctList').innerHTML = (h || `<div class="card empty"><h3>계좌를 추가해 보세요</h3><p class="mut">예: 주거래 통장, 증권 계좌, 연금저축, 주택담보대출</p><button class="pri" data-act="addAcct">+ 첫 계좌 추가</button></div>`)
    + (h ? `<div class="kpis" style="margin-top:6px">${kpi('총자산', man(n.assets) + '원')}${kpi('부채', man(n.debt) + '원')}${kpi('순자산', man(n.net) + '원', '', 'gold')}</div>` : '');
}

function renderYen() {
  const y = st.yenCalc();
  $('#yenKpis').innerHTML = kpi('보유 엔화', '¥' + Math.round(y.hold).toLocaleString(), y.hold ? `평균 ${y.avgRate.toFixed(2)}원/100엔` : '')
    + kpi('원화 평가액', man(y.value) + '원', y.cur ? `현재 ${y.cur}원/100엔` : '환율을 넣으면 평가돼요', 'gold')
    + kpi('평가손익', `<span class="${y.unreal >= 0 ? 'pos' : 'neg'}">${signed(y.unreal)}</span>`, y.cost ? `수익률 ${(y.unreal / y.cost * 100).toFixed(2)}%` : '')
    + kpi('실현손익', `<span class="${y.realized >= 0 ? 'pos' : 'neg'}">${signed(y.realized)}</span>`, '판 엔화 기준');
  const r = S().yen.rate;
  if (document.activeElement !== $('#rateIn')) $('#rateIn').value = r?.value || '';
  $('#rateAt').textContent = r ? `${r.at} · ${r.src}` : '';
  const ln = S().links.yen; $('#yenLink').hidden = !ln; if (ln) $('#yenLink').href = ln;
  $('#lotList').innerHTML = y.rows.length ? y.rows.map(l => `<button class="item" data-act="editLot" data-id="${esc(l.id)}">
    <span class="dot" style="background:${l.type === 'sell' ? 'var(--s2)' : 'var(--s3)'}"></span>
    <span class="t"><b>${l.type === 'sell' ? '매도' : '매수'} ¥${Math.round(num(l.jpy)).toLocaleString()}</b><small>${esc(l.date)} · ${num(l.rate)}원/100엔${l.memo ? ' · ' + esc(l.memo) : ''}</small></span>
    <span class="a num">${won(num(l.jpy) * num(l.rate) / 100)}${l.type === 'sell' ? `<small class="${l.pl >= 0 ? 'pos' : 'neg'}">${signed(l.pl)}</small>` : ''}</span></button>`).join('')
    : `<div class="none">엔화를 살 때·팔 때 금액과 환율을 기록하면 평균 단가와 손익이 자동 계산돼요.</div>`;
}

function renderIpo() {
  const c = st.ipoCalc(), yr = today().slice(0, 4);
  $('#ipoLink').href = S().links.ipo;
  $('#ipoYear').textContent = yr + '년';
  if (!c) {
    $('#ipoKpis').innerHTML = `<div class="card empty" style="grid-column:1/-1"><p class="mut">아래에서 공모주 원큐 데이터를 가져오면 수익과 일정이 보여요.</p></div>`;
    $('#ipoBars').innerHTML = '<div class="none">데이터 없음</div>'; $('#ipoUpcoming').innerHTML = '<div class="none">데이터 없음</div>'; $('#ipoMsg').textContent = ''; return;
  }
  $('#ipoKpis').innerHTML = kpi(yr + '년 순수익', signed(c.yearNet), `${c.yearCount}종목 · 이자·수수료 ${man(c.yearInterest)}원 차감`, 'gold')
    + kpi('진행 중 청약', c.activeCount + '종목', '청약예정·청약완료') + kpi('묶인 증거금', man(c.tied) + '원', '환불 전까지') + kpi('누적 순수익', signed(c.allNet), '전체 기간');
  bars($('#ipoBars'), c.monthly.map((y, m) => ({ label: m + 1 + '', y, title: `${yr}년 ${m + 1}월` })));
  $('#ipoUpcoming').innerHTML = c.events.length ? c.events.slice(0, 8).map(e => `<div class="ev"><span class="pill" style="${e.mine ? 'color:var(--gold2)' : ''}">${e.t}</span><b>${esc(e.name)}</b><span class="when">${md(e.d)}</span></div>`).join('') : '<div class="none">3주 안에 잡힌 일정이 없어요.</div>';
  $('#ipoMsg').textContent = `${c.importedAt} 가져옴 · ${c.total}종목`;
}

function renderSol() {
  const c = st.solCalc(), yr = today().slice(0, 4);
  $('#solLink').href = S().links.sol; $('#solYear').textContent = yr + '년';
  if (!c) {
    $('#solKpis').innerHTML = `<div class="card empty" style="grid-column:1/-1"><p class="mut">아래에서 쏠쏠 CSV를 가져오면 가족 부수입이 보여요.</p></div>`;
    $('#solBars').innerHTML = '<div class="none">데이터 없음</div>'; $('#solCats').innerHTML = '<div class="none">데이터 없음</div>'; $('#solMsg').textContent = ''; return;
  }
  $('#solKpis').innerHTML = kpi('이번 달 순수익', signed(c.monthNet), `수입 ${man(c.monthIn)} · 지출 ${man(c.monthOut)}`, 'gold')
    + kpi(yr + '년 순수익', signed(c.yearNet), `${c.yearCount}건`) + kpi('올해 1위', c.people[0] ? esc(c.people[0][0]) : '—', c.people.map(([w, v]) => `${esc(w)} ${man(v)}`).join(' · ')) + kpi('누적', signed(c.allNet), '전체 기간');
  bars($('#solBars'), c.monthly.map((y, m) => ({ label: m + 1 + '', y, title: `${yr}년 ${m + 1}월` })), { pos: '#9887ef' });
  const mx = Math.max(1, ...c.cats.map(x => x[1]));
  $('#solCats').innerHTML = c.cats.length ? c.cats.slice(0, 8).map(([k, v]) => `<div class="catbar"><span>${esc(k)}</span><i><em style="width:${Math.max(3, v / mx * 100)}%"></em></i><b class="num">${man(v)}</b></div>`).join('') : '<div class="none">올해 수입 기록이 없어요.</div>';
  $('#solMsg').textContent = `${c.importedAt} 가져옴 · ${c.total}건`;
}

function renderSettings() {
  const L = S().links;
  $('#lnkIpo').value = L.ipo; $('#lnkSol').value = L.sol; $('#lnkYen').value = L.yen || '';
  const H = S().history, keys = Object.keys(H).sort().reverse();
  $('#histList').innerHTML = keys.map(k => `<div class="ev"><b>${k.replace('-', '년 ')}월</b><span class="mut sm">${H[k].manual ? '직접 입력' : '자동'}</span><span class="when num">${won(H[k].net)}</span>${H[k].manual ? `<button class="txt dan" data-act="delHist" data-ym="${k}">삭제</button>` : ''}</div>`).join('') || '<div class="none">아직 기록이 없어요.</div>';
  $('#sampleBtn').textContent = S().sample ? '예시 데이터 지우기' : '예시 데이터 넣기';
}

/* ---------- 시트(입력 폼) ---------- */
const sheet = $('#sheet'), form = $('#sForm');
let onSubmit = null;
function openSheet(html, submit) {
  form.innerHTML = html; onSubmit = submit; sheet.hidden = false; document.body.style.overflow = 'hidden';
  setTimeout(() => form.querySelector('input:not([type=hidden]),select')?.focus({ preventScroll: true }), 60);
}
function closeSheet() { sheet.hidden = true; document.body.style.overflow = ''; onSubmit = null; }
form.addEventListener('submit', e => { e.preventDefault(); onSubmit && onSubmit(new FormData(form)); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeSheet(); });

function acctSheet(id) {
  const a = S().accounts.find(x => x.id === id) || { id: uid(), cat: 'cash' };
  const isNew = !S().accounts.includes(a);
  openSheet(`<h2>${isNew ? '자산·부채 추가' : '수정'}</h2><div class="form">
    <label class="full">이름<input name="name" value="${esc(a.name || '')}" placeholder="예: 주거래 통장" required maxlength="40"></label>
    <label>종류<select name="cat">${ACCT_CATS.map(c => `<option value="${c.id}"${c.id === a.cat ? ' selected' : ''}>${c.label}</option>`).join('')}</select></label>
    <label>금액(원)<input name="value" inputmode="numeric" value="${a.value ? Math.round(a.value).toLocaleString('ko-KR') : ''}" placeholder="12,000,000"></label>
    <label class="full">메모<input name="memo" value="${esc(a.memo || '')}" maxlength="60" placeholder="예: 신한은행, 금리 3.1%"></label></div>
    <div class="sact">${isNew ? '' : '<button type="button" class="dan" data-act="delAcct" data-id="' + esc(a.id) + '">삭제</button>'}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    fd => {
      const name = String(fd.get('name')).trim(); if (!name) return toast('이름을 넣어 주세요');
      const o = { ...a, name, cat: fd.get('cat'), value: num(fd.get('value')), memo: String(fd.get('memo')).trim(), updatedAt: today() };
      const i = S().accounts.findIndex(x => x.id === o.id); if (i >= 0) S().accounts[i] = o; else S().accounts.push(o);
      st.save(); closeSheet(); render(); toast('저장했어요');
    });
}
function lotSheet(id) {
  const l = S().yen.lots.find(x => x.id === id) || { id: uid(), type: 'buy', date: today(), rate: S().yen.rate?.value || '' };
  const isNew = !S().yen.lots.includes(l);
  openSheet(`<h2>엔화 ${isNew ? '거래 추가' : '거래 수정'}</h2>
    <div class="seg" role="group" aria-label="구분"><button type="button" data-seg="buy" aria-pressed="${l.type !== 'sell'}">매수 (원→엔)</button><button type="button" data-seg="sell" aria-pressed="${l.type === 'sell'}">매도 (엔→원)</button></div>
    <input type="hidden" name="type" value="${l.type}">
    <div class="form" style="margin-top:12px">
    <label>날짜<input type="date" name="date" value="${esc(l.date)}"></label>
    <label>엔화 금액(¥)<input name="jpy" inputmode="numeric" value="${l.jpy ? Math.round(l.jpy).toLocaleString() : ''}" placeholder="1,000,000"></label>
    <label>적용 환율(100엔당 원)<input name="rate" inputmode="decimal" value="${l.rate || ''}" placeholder="905.3"></label>
    <label>수수료(원)<input name="fee" inputmode="numeric" value="${l.fee || ''}" placeholder="0"></label>
    <label class="full">메모<input name="memo" value="${esc(l.memo || '')}" maxlength="60" placeholder="예: 하나은행 환전 90% 우대"></label></div>
    <p class="mut sm" id="lotPrev"></p>
    <div class="sact">${isNew ? '' : '<button type="button" class="dan" data-act="delLot" data-id="' + esc(l.id) + '">삭제</button>'}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    fd => {
      const o = { ...l, type: fd.get('type'), date: fd.get('date') || today(), jpy: num(fd.get('jpy')), rate: num(fd.get('rate')), fee: num(fd.get('fee')), memo: String(fd.get('memo')).trim() };
      if (!o.jpy || !o.rate) return toast('엔화 금액과 환율을 넣어 주세요');
      const i = S().yen.lots.findIndex(x => x.id === o.id); if (i >= 0) S().yen.lots[i] = o; else S().yen.lots.push(o);
      st.save(); closeSheet(); render(); toast('저장했어요');
    });
  const prev = () => { const j = num(form.jpy.value), r = num(form.rate.value); $('#lotPrev').textContent = j && r ? `원화 ${won(j * r / 100)}` : ''; };
  form.oninput = prev; prev();
}
form.addEventListener('click', e => {
  const b = e.target.closest('[data-seg]'); if (!b) return;
  form.type.value = b.dataset.seg; form.querySelectorAll('[data-seg]').forEach(x => x.setAttribute('aria-pressed', x === b));
});
// 금액 칸은 입력하면서 천 단위 콤마
form.addEventListener('input', e => {
  const el = e.target; if (!['value', 'jpy', 'fee'].includes(el.name)) return;
  const v = el.value.replace(/[^\d]/g, ''); el.value = v ? (+v).toLocaleString('ko-KR') : '';
});

/* ---------- 버튼 동작 ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'close') closeSheet();
  else if (a === 'addAcct') acctSheet();
  else if (a === 'editAcct') acctSheet(id);
  else if (a === 'delAcct') { if (b.dataset.sure) { S().accounts = S().accounts.filter(x => x.id !== id); st.save(); closeSheet(); render(); toast('삭제했어요'); } else { b.dataset.sure = 1; b.textContent = '정말 삭제?'; } }
  else if (a === 'addLot') lotSheet();
  else if (a === 'editLot') lotSheet(id);
  else if (a === 'delLot') { if (b.dataset.sure) { S().yen.lots = S().yen.lots.filter(x => x.id !== id); st.save(); closeSheet(); render(); toast('삭제했어요'); } else { b.dataset.sure = 1; b.textContent = '정말 삭제?'; } }
  else if (a === 'saveRate') { const v = num($('#rateIn').value); if (!v) return toast('환율을 넣어 주세요'); S().yen.rate = { value: v, at: today(), src: '직접 입력' }; st.save(); render(); toast('환율을 저장했어요'); }
  else if (a === 'fetchRate') {
    $('#rateMsg').textContent = '불러오는 중…';
    try {
      const r = await fetch('https://open.er-api.com/v6/latest/JPY'); const j = await r.json();
      const v = j?.rates?.KRW; if (!v) throw 0;
      S().yen.rate = { value: Math.round(v * 100 * 100) / 100, at: today(), src: '공개 환율' }; st.save(); render();
      $('#rateMsg').textContent = '불러왔어요. 은행 고시환율과 조금 다를 수 있어요.';
    } catch { $('#rateMsg').textContent = '환율을 불러오지 못했어요. 직접 입력해 주세요.'; }
  }
  else if (a === 'ipoImport') { try { const n = st.importIpo($('#ipoPaste').value); $('#ipoPaste').value = ''; render(); toast(`${n}종목을 가져왔어요`); } catch (err) { $('#ipoMsg').textContent = err.message; } }
  else if (a === 'solImport') { try { const n = st.importSol($('#solPaste').value); $('#solPaste').value = ''; render(); toast(`${n}건을 가져왔어요`); } catch (err) { $('#solMsg').textContent = err.message; } }
  else if (a === 'saveLinks') { S().links = { ipo: $('#lnkIpo').value.trim() || st.DEFAULT_LINKS.ipo, sol: $('#lnkSol').value.trim() || st.DEFAULT_LINKS.sol, yen: $('#lnkYen').value.trim() }; st.save(); toast('저장했어요'); }
  else if (a === 'addHist') {
    const ym = $('#histYm').value, v = num($('#histVal').value) * 1e4;
    if (!ym || !v) return toast('월과 금액을 넣어 주세요');
    S().history[ym] = { net: v, manual: true }; st.save(); render(); toast('추가했어요');
  }
  else if (a === 'delHist') { delete S().history[b.dataset.ym]; st.save(); render(); }
  else if (a === 'export') {
    const blob = new Blob([JSON.stringify({ app: '자산 대시보드', ...S() }, null, 1)], { type: 'application/json' });
    const u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = `자산대시보드_백업_${today()}.json`; l.click(); setTimeout(() => URL.revokeObjectURL(u), 1000);
  }
  else if (a === 'sample') {
    if (S().sample) { st.clearSample(); toast('예시 데이터를 지웠어요'); }
    else { if (S().accounts.length || S().yen.lots.length || S().ipo || S().sol) { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '기존 데이터가 바뀝니다. 다시 누르면 진행'; return; } } st.loadSample(); toast('예시 데이터로 채웠어요. 설정에서 지울 수 있어요'); location.hash = '#home'; }
    render();
  }
  else if (a === 'wipe') { if (b.dataset.sure) { st.wipe(); render(); toast('모두 지웠어요'); b.textContent = '모든 데이터 지우기'; delete b.dataset.sure; } else { b.dataset.sure = 1; b.textContent = '정말 지울까요? 한 번 더 누르세요'; } }
});

const readFile = (input, cb) => input.addEventListener('change', async () => { const f = input.files[0]; if (!f) return; const t = await f.text(); input.value = ''; cb(t); });
readFile($('#ipoFile'), t => { $('#ipoPaste').value = t; $('[data-act=ipoImport]').click(); });
readFile($('#solFile'), t => { $('#solPaste').value = t; $('[data-act=solImport]').click(); });
readFile($('#restoreFile'), t => {
  try { const v = JSON.parse(t); if (v.app !== '자산 대시보드') throw 0; delete v.app; st.replaceAll(v); render(); toast('백업을 불러왔어요'); }
  catch { toast('자산 대시보드 백업 파일이 아니에요'); }
});

route();
// 화면 크기가 바뀌면 차트를 실제 폭에 맞춰 다시 그림 (글자 크기 유지)
let rT; let lastW = innerWidth;
addEventListener('resize', () => { if (innerWidth === lastW) return; lastW = innerWidth; clearTimeout(rT); rT = setTimeout(render, 150); });
