// 엔화 환테크: 매수 건별로 사서, 목표가에 같은 수량을 판다. 환율은 100엔당 원.
import * as db from './db.js?v=202612250200';
import { esc, today, uid, num } from './util.js?v=202612250200';
import { $, kpi, signedWon, pn, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions, shrink } from './ui.js?v=202612250200';
import { showTip, hideTip } from './charts.js?v=202612250200';
import { readTexts } from './quick.js?v=202612250200';
import * as cc from './claudecap.js?v=202612250200';
import { parseToss } from './yenocr.js?v=202612250200';

const r2 = n => Number(n || 0).toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const won = n => (n < 0 ? '−' : '') + Math.round(Math.abs(n)).toLocaleString('ko-KR') + '원';
const yenF = n => '¥' + Math.round(n).toLocaleString('ko-KR');
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
// 내 방식: 살 때는 늘 딱 떨어지는 원화(50만·100만·200만…)로 사요. 그래서 원금은 1만원 단위로 맞추고,
// 수익 = 팔아서 받은 원화 − 그 딱 떨어지는 원금 (예: 201,000원 받음 − 200,000원 = 1,000원)
export const roundKrw = v => v >= 1e4 ? Math.round(v / 1e4) * 1e4 : v;
const cost = l => roundKrw(num(l.krw) || l.yen * l.buyRate / 100);
export const yenGain = l => Math.round((num(l.sellKrw) || l.yen * l.sellRate / 100) - cost(l));
const proceeds = l => num(l.sellKrw) || l.yen * l.sellRate / 100;
// 내 방식: 산 가격보다 2원(100엔당) 오르면 그대로 팔고, 2원 내리면 딱 떨어지는 원화(100만원 등)만큼 더 산다.
// 예전 기본값(3)을 쓰던 설정은 ruleV 2로 저장되기 전까지 2로 읽어요.
const settings = () => { const s = { margin: 2, buyGap: 2, unit: 1000000, tossOffset: 0, ...(db.get('settings', 'yen') || {}) }; if (s.ruleV !== 2) { s.margin = 2; s.buyGap = 2; } return s; };
let range = 90;

/* ---------- 실시간 환율: 엔화 탭에 들어올 때·앱을 다시 열 때만 받아요 (주기적으로 받지 않아요) ---------- */
// 시장 환율(100엔당 원)을 받아 토스 보정값(settings/yen.tossOffset)을 더해 「토스 환산」으로 보여 줘요.
// 토스 환율을 직접 넣거나 캡처로 읽으면 그때 차이를 보정값으로 저장해요.
// 실시간: 하나은행(dunamu) → Wise 실시간(브라우저가 직접 못 읽어서 무료 공개 중계 서버를 거쳐요, 환율 주소만 보내요) → 하루 1번 갱신 시세
const WISE = 'https://wise.com/rates/live?source=JPY&target=KRW', wisePick = j => j?.value > 0 ? { rate: j.value * 100, at: +j.time || Date.now() } : null;
// 구글 시트(GOOGLEFINANCE)를 JSONP로 읽어요: 브라우저 제한(CORS)을 받지 않는 방법. 시트는 '링크가 있는 사람 보기'여야 해요.
const SHEET = '1MSX4-n95m1ccjHI2XYKpHCHKspYcQDF5ulf07uR3MLQ';
function sheetRate() {
  return new Promise((ok, bad) => {
    const cb = 'gulYen' + Date.now(), sc = document.createElement('script'), done = v => { clearTimeout(t); delete window[cb]; sc.remove(); v ? ok(v) : bad(); };
    const t = setTimeout(() => done(null), 6000);
    window[cb] = j => { const v = +j?.table?.rows?.[0]?.c?.[0]?.v; done(v > 0 ? { rate: v, at: Date.now() } : null); };
    sc.onerror = () => done(null); sc.src = `https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?tqx=responseHandler:${cb}&headers=1&range=A1:B2&t=${Date.now()}`; document.head.appendChild(sc);
  });
}
const SOURCES = [
  ['구글 실시간', null, null],
  ['하나은행 매매기준율', 'https://quotation-api-cdn.dunamu.com/v1/forex/recent?codes=FRX.KRWJPY', j => { const x = Array.isArray(j) ? j[0] : j; const r = +x?.basePrice, u = +x?.currencyUnit || 100; return r > 0 ? { rate: r * 100 / u, at: +x.timestamp || Date.now() } : null; }],
  ['Wise 실시간', 'https://api.allorigins.win/raw?url=' + encodeURIComponent(WISE), wisePick],
  ['Wise 실시간', 'https://corsproxy.io/?url=' + encodeURIComponent(WISE), wisePick],
  ['Wise 실시간', 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(WISE), wisePick],
  ['국제 시세(하루 1번 갱신)', 'https://open.er-api.com/v6/latest/JPY', j => j?.rates?.KRW > 0 ? { rate: j.rates.KRW * 100, at: (j.time_last_update_unix || 0) * 1000 || Date.now(), daily: true } : null],
  ['국제 시세(하루 1번 갱신)', 'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/jpy.json', j => j?.jpy?.krw > 0 ? { rate: j.jpy.krw * 100, at: j.date ? pd(j.date) : Date.now(), daily: true } : null],
];
let live = null, liveBusy = false, liveErr = '', liveAt = 0, liveTried = [];
export async function refreshLive(force) {
  if (liveBusy || (!force && Date.now() - liveAt < 60e3)) return;
  liveBusy = true; liveErr = ''; liveAt = Date.now(); paintLive();
  liveTried = []; live = null;
  for (const [name, url, pick] of SOURCES) {
    try {
      if (!url) { const v = await sheetRate(); if (!(v.rate > 300 && v.rate < 3000)) throw 0; live = { ...v, rate: Math.round(v.rate * 100) / 100, src: name, got: Date.now() }; break; }
      const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); clearTimeout(to);
      if (!r.ok) throw 0; const v = pick(await r.json());
      if (v && v.rate > 300 && v.rate < 3000) { live = { ...v, rate: Math.round(v.rate * 100) / 100, src: name, got: Date.now() }; if (!v.daily) break; }
    } catch { }
    liveTried.push(name);
  }
  liveBusy = false; if (!live) liveErr = '환율을 받아오지 못했어요. 인터넷 연결을 확인하고 🔄을 눌러 주세요.';
  const el = $('section[data-v=yen]'); if (el?.classList.contains('on')) render(el); else paintLive();
  if (live) { saveLive(); notifySignals(); }
}
// 토스 보정값: 토스 값을 알려 준 최근 기록(같은 환율 출처, 14일 안, 최대 5번)의 가운데 값. 한 번 잘못 맞춘 값에 끌려가지 않아요.
function offsetNow() {
  const st = settings(), src = live?.src, cut = Date.now() - 14 * 864e5;
  const xs = (st.calib || []).filter(c => c.src === src && c.at >= cut).slice(-5).map(c => c.off).sort((a, b) => a - b);
  if (!xs.length) return num(st.tossOffset);
  if (xs.length < 3) return (st.calib || []).filter(c => c.src === src && c.at >= cut).slice(-1)[0].off;
  const m = xs.length >> 1; return Math.round((xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2) * 100) / 100;
}
const tossOf = m => Math.round((m + offsetNow()) * 100) / 100;
// 오늘 기록이 토스·캡처로 직접 넣은 값(3시간 이내)이면 그대로 두고, 아니면 받은 환율을 오늘 기록으로 저장 (그래프·홈 평가용)
function saveLive() {
  if (!live || live.daily || db.storeMode() !== 'cloud') return; // 클라우드에 연결된 뒤에만 (덮어쓰기 방지), 하루 1번 시세는 저장 안 해요
  const d = today(), old = db.get('yenRates', d), t = tossOf(live.rate);
  if (old && (old.src === 'toss' || old.src === 'ocr') && Date.now() - (old.at || 0) < 3 * 36e5) return;
  if (old && Math.abs(old.rate - t) < .005 && old.src === 'live') return;
  db.put('yenRates', { id: d, date: d, rate: t, src: 'live', at: Date.now() });
}
// 토스 환율을 직접 알게 되면(입력·캡처) 시장 환율과의 차이를 보정값으로 저장
async function calibrate(tossRate, fromCapture) {
  if (!live || live.daily || Date.now() - live.got > 2 * 6e4) await refreshLive(true); // 방금 받은 시장 환율과 비교해야 정확해요
  if (!live || live.daily) return false;
  const off = Math.round((tossRate - live.rate) * 100) / 100;
  if (Math.abs(off) > 3) return false; // 다른 화면의 숫자를 잘못 읽었을 때
  if (fromCapture && Math.abs(off - offsetNow()) > 1) return false; // 캡처로 읽은 값은 지금 보정과 1원 넘게 다르면 쓰지 않아요 (직접 넣은 값만 크게 바꿀 수 있어요)
  const cur = db.get('settings', 'yen') || {}, calib = [...(cur.calib || []), { off, src: live.src, at: Date.now() }].slice(-10);
  await db.put('settings', { ...cur, id: 'yen', calib, tossOffset: off });
  return true;
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && location.hash === '#yen') refreshLive(); });

/** 지금 신호: 매도(산 가격 + 기준 이상) · 추가 매수(가장 싸게 산 가격 − 기준 이하, 보유가 없으면 마지막 매도가 − 기준) */
function signals(s, st, cr) {
  if (cr == null) return [];
  const out = [];
  for (const l of s.open.filter(l => cr >= l.buyRate + st.margin)) out.push({ k: 'sell', id: l.id, t: `팔 때예요 · ${r2(l.buyRate)}원에 산 ${yenF(l.yen)}`, d: `산 가격보다 ${r2(cr - l.buyRate)}원 올랐어요 · 지금 팔면 약 ${signedWon(l.yen * cr / 100 - cost(l))}` });
  const lowest = s.open.length ? s.open[0].buyRate : null, lastSell = s.done[0]?.sellRate;
  const ref = lowest ?? lastSell, why = lowest != null ? '가장 싸게 산 가격' : '마지막으로 판 가격';
  if (ref != null && cr <= ref - st.buyGap) out.push({ k: 'buy', id: 'buy', t: `더 살 때예요 · ${won(st.unit)}어치 ≈ ${yenF(st.unit * 100 / cr)}`, d: `${why} ${r2(ref)}원보다 ${r2(ref - cr)}원 내렸어요` });
  return out;
}
function notifySignals() {
  const s = calc(), st = settings(), sig = signals(s, st, s.cr?.rate);
  const key = sig.map(x => x.k + ':' + x.id).sort().join(','), LSK = 'gul-yen-alert';
  if (!key) { localStorage.removeItem(LSK); return; }
  if (localStorage.getItem(LSK) === key) return; localStorage.setItem(LSK, key);
  navigator.vibrate?.([120, 80, 120]);
  if (window.Notification?.permission === 'granted') {
    const body = sig.map(x => x.t).join('\n');
    navigator.serviceWorker?.getRegistration().then(r => r ? r.showNotification('굴려굴려 · 엔화 ' + r2(s.cr.rate) + '원', { body, icon: 'icon-192.png', tag: 'yen' }) : new Notification('굴려굴려 · 엔화', { body })).catch(() => { });
  }
}

export function curRate() {
  if (live && !live.daily) return { date: today(), rate: tossOf(live.rate), src: 'live', at: live.got };
  // 실시간을 못 받았으면: 오늘 토스에서 직접 본 값(입력·캡처)이 하루 1번 시세보다 정확해요
  const td = db.get('yenRates', today());
  if (td && (td.src === 'toss' || td.src === 'ocr')) return { ...td };
  if (live) return { date: today(), rate: tossOf(live.rate), src: 'live', at: live.got, daily: true };
  const rs = db.all('yenRates').sort((a, b) => (a.date + (a.at || 0)).localeCompare(b.date + (b.at || 0)));
  let best = rs.length ? { ...rs[rs.length - 1] } : null;
  for (const l of db.all('yenLots')) {
    if (l.buyDate && (!best || l.buyDate > best.date)) best = { date: l.buyDate, rate: l.buyRate, src: '거래' };
    if (l.sellDate && (!best || l.sellDate > best.date)) best = { date: l.sellDate, rate: l.sellRate, src: '거래' };
  }
  return best;
}
export function calc() {
  const all = db.all('yenLots');
  const open = all.filter(l => !l.sellDate).sort((a, b) => a.buyRate - b.buyRate);
  const done = all.filter(l => l.sellDate).sort((a, b) => (b.sellDate + (b.sellTime || '')).localeCompare(a.sellDate + (a.sellTime || '')));
  const cr = curRate();
  const realized = done.reduce((s, l) => s + proceeds(l) - cost(l), 0);
  const openCost = open.reduce((s, l) => s + cost(l), 0), openYen = open.reduce((s, l) => s + l.yen, 0);
  const value = cr ? openYen * cr.rate / 100 : openCost;
  const ym = today().slice(0, 7), y = today().slice(0, 4);
  const sumP = list => list.reduce((s, l) => s + proceeds(l) - cost(l), 0);
  return {
    open, done, cr, realized, openCost, openYen, value, unreal: value - openCost,
    monthReal: sumP(done.filter(l => l.sellDate.startsWith(ym))), yearReal: sumP(done.filter(l => l.sellDate.startsWith(y))),
    monthly: [...Array(12)].map((_, m) => sumP(done.filter(l => l.sellDate.startsWith(`${y}-${String(m + 1).padStart(2, '0')}`)))),
    doneCost: done.reduce((a, l) => a + cost(l), 0),
  };
}

export function render(el) {
  const s = calc(), st = settings(), cr = s.cr?.rate, sig = signals(s, st, cr);
  const todo = [];
  if (!s.cr) todo.push(['w', '환율부터 기록하세요', '토스 환율 화면 캡처를 올리거나 아래에서 직접 넣으면 됩니다.']);
  else {
    for (const x of sig) todo.push([x.k === 'sell' ? 's' : 'b', x.t, x.d]);
    const lowest = s.open.length ? s.open[0].buyRate : null, buyAt = lowest != null ? lowest - st.buyGap : null;
    if (lowest == null && !sig.some(x => x.k === 'buy')) todo.push(['w', '보유 엔화가 없어요', `1회 ${won(st.unit)} → 약 ${yenF(st.unit * 100 / cr)}`]);
    const next = s.open.filter(l => cr < l.buyRate + st.margin)[0];
    if (next) todo.push(['w', `다음 매도 목표 ${r2(next.buyRate + st.margin)}원`, `지금보다 ${r2(next.buyRate + st.margin - cr)}원 더 올라야 해요 · ${yenF(next.yen)}`]);
    if (lowest != null && cr > buyAt) todo.push(['w', `추가 매수 추천가 ${r2(buyAt)}원`, `지금보다 ${r2(cr - buyAt)}원 더 내려오면 ${won(st.unit)}어치 매수 고려`]);
  }
  const ml = Object.entries(s.done.reduce((m, l) => { const k = l.sellDate.slice(0, 7); (m[k] ??= { p: 0, n: 0 }).p += proceeds(l) - cost(l); m[k].n++; return m; }, {})).sort((a, b) => b[0].localeCompare(a[0]));
  const mx = Math.max(1, ...ml.map(x => Math.abs(x[1].p)));
  el.innerHTML = `<div id="yenLive">${liveCard(s, st, sig)}</div>${fixCard()}
  <div class="chead"><h1>엔화 환테크</h1><div class="row tight">${cc.button('yen', 'yenFile', '📷 토스 캡처 읽기')}<button data-act="yenTrade">+ 직접 입력</button></div></div>
  <p class="mut sm" id="yenOcr">${esc(ocrMsg || '딱 떨어지는 원화로 싸게 사서, 2원쯤 오르면 산 엔화 그대로 팔아요. 환율은 모두 100엔당 원이에요. 토스에서 산 화면이든 판 화면이든 캡처를 올리면 ' + (cc.on() ? 'Claude가 거래만 골라 읽어' : '휴대폰 안에서 읽어') + ' 매수·매도를 골라 넣어 드려요.')}</p>
  <div id="yenReview"></div>
  <div class="kpis">
    ${kpi('실현 수익', `<span class="${pn(s.realized)}">${signedWon(s.realized)}</span>`, `이번 달 ${signedWon(s.monthReal)} · 매도 ${s.done.length}건`, 'gold')}
    ${kpi('보유 엔화 가치', s.cr ? won(s.value) : '—', `${yenF(s.openYen)} × ${cr ? r2(cr) : '?'}원`)}
    ${kpi('투자 중인 원금', won(s.openCost), `${s.open.length}건 · 1회 ${won(st.unit)}`)}
    ${kpi('평가 손익', `<span class="${pn(s.unreal)}">${signedWon(s.unreal)}</span>`, s.cr ? `${r2(cr)}원 · ${esc(s.cr.date.slice(5).replace('-', '/'))} ${esc(s.cr.src === 'toss' ? '토스' : s.cr.src === 'ocr' ? '캡처' : s.cr.src || '')}` : '환율을 기록해 주세요')}
  </div>
  <div class="grid2 wide-left">
    <div class="card"><div class="chead"><h2>환율 추이와 내 매매</h2><div class="seg sm" id="yenRange">${[[30, '1개월'], [90, '3개월'], [365, '1년'], [0, '전체']].map(([d, t]) => `<button type="button" data-r="${d}" aria-pressed="${d === range}">${t}</button>`).join('')}</div></div>
      <div id="yenChart" class="chart"></div>
      <p class="mut sm"><span style="color:var(--s1)">●</span> 매수 <span style="color:var(--s2)">●</span> 매도 · 점선은 아직 안 판 매수 건의 목표 매도가</p></div>
    <div class="card"><h2>지금 할 일</h2>${todo.map(([t, b, p]) => `<div class="ev col"><b><span class="pill ${t}">${t === 's' ? '매도' : t === 'b' ? '매수' : '대기'}</span> ${b}</b><small class="mut">${p}</small></div>`).join('')}</div>
  </div>
  ${logCard()}
  <div class="card"><h2>보유 중 (매수 건별)</h2>${s.open.length ? s.open.map(l => {
    const tg = l.buyRate + st.margin, gap = cr != null ? tg - cr : null, pl = cr != null ? l.yen * cr / 100 - cost(l) : null;
    return `<div class="item ${gap != null && gap <= 0 ? 'ready' : ''}"><span class="dot" style="background:var(--s1)"></span><span class="t"><b>${r2(l.buyRate)}원에 ${yenF(l.yen)}</b><small>${esc(l.buyDate || '날짜 모름')} · 원금 ${won(cost(l))} · 목표 ${r2(tg)}${gap == null ? '' : gap <= 0 ? ' <b class="pos">도달</b>' : ` (${r2(gap)}원 남음)`}</small></span>
      <span class="a num"><span class="${pn(pl)}">${pl == null ? '' : signedWon(pl)}</span><small><button type="button" class="txt" data-act="yenSell" data-id="${esc(l.id)}">매도</button><button type="button" class="txt" data-act="yenEdit" data-id="${esc(l.id)}">수정</button></small></span></div>`;
  }).join('') : '<div class="none">보유 중인 매수 건이 없어요.</div>'}</div>
  <div class="grid2">
    <div class="card"><h2>월별 실현 수익</h2>${ml.length ? ml.map(([m, v]) => `<div class="catbar"><span>${m.slice(0, 4)}년 ${+m.slice(5)}월</span><i><em style="width:${Math.abs(v.p) / mx * 100}%;background:${v.p < 0 ? 'var(--neg)' : 'var(--s3)'}"></em></i><b class="num ${pn(v.p)}">${signedWon(v.p)}</b></div>`).join('') : '<div class="none">매도 기록이 생기면 월별로 보여 드려요.</div>'}</div>
    <div class="card"><h2>매도 완료</h2>${s.done.slice(0, 30).map(l => { const p = proceeds(l) - cost(l); return `<button type="button" class="item" data-act="yenEdit" data-id="${esc(l.id)}"><span class="dot" style="background:var(--s2)"></span><span class="t"><b>${r2(l.buyRate)} → ${r2(l.sellRate)} · ${yenF(l.yen)}</b><small>${esc(l.sellDate)}${l.inferred ? ' · 매수가 추정' : ''}</small></span><span class="a num ${pn(p)}">${signedWon(p)}</span></button>`; }).join('') || '<div class="none">아직 매도한 기록이 없어요.</div>'}</div>
  </div>
  <div class="card"><h2>설정</h2><form class="form" id="yenSet">
    <label>팔 때 알림: 산 가격보다 몇 원 오르면 (100엔당)<input name="margin" inputmode="decimal" value="${st.margin}"></label>
    <label>더 살 때 알림: 가장 싸게 산 가격보다 몇 원 내리면<input name="buyGap" inputmode="decimal" value="${st.buyGap}"></label>
    ${moneyIn('unit', '1회 매수 금액 (원)', st.unit)}
    <label>토스 보정 (시장 환율과 토스 환율 차이, 원)<input name="tossOffset" inputmode="decimal" value="${num(st.tossOffset)}"></label>
    <div class="row"><button>설정 저장</button>${window.Notification && Notification.permission !== 'granted' ? '<button type="button" data-act="yenNotif">🔔 폰 알림도 받기</button>' : ''}</div></form>
    <p class="mut sm">엔화가 2원 오르면 “팔 때예요”, 2원 내리면 “더 살 때예요”를 맨 위에 띄워요. 환율은 이 탭을 열 때만 새로 받아요. 토스 보정은 토스 환율을 직접 넣거나 캡처를 올리면 자동으로 맞춰져요.</p></div>`;
  drawChart($('#yenChart'), s, st);
  renderReview();
  saveLive();
}

function drawChart(el, s, st) {
  // 같은 날 여러 번 사고판 것도 겹치지 않게 시각까지 써서 점을 찍어요
  const tm = (d, hhmm, ms) => { const base = pd(d); if (/^\d\d:\d\d$/.test(hhmm || '')) return base + (+hhmm.slice(0, 2) * 60 + +hhmm.slice(3)) * 6e4; if (ms && new Date(ms).toDateString() === new Date(base).toDateString()) return ms; return base + 12 * 36e5; };
  const ok = r => r > 300 && r < 3000;
  const marks = [];
  for (const l of db.all('yenLots')) {
    if (l.buyDate && ok(l.buyRate)) marks.push({ t: tm(l.buyDate, l.buyTime, l.created), r: l.buyRate, c: '#338ced', k: '매수', y: l.yen, d: l.buyDate + (l.buyTime ? ' ' + l.buyTime : '') });
    if (l.sellDate && ok(l.sellRate)) marks.push({ t: tm(l.sellDate, l.sellTime, l.sellAt), r: l.sellRate, c: '#e76624', k: '매도', y: l.yen, d: l.sellDate + (l.sellTime ? ' ' + l.sellTime : '') });
  }
  const pts = marks.map(m => ({ t: m.t, r: m.r }));
  for (const r of db.all('yenRates')) if (ok(r.rate)) pts.push({ t: tm(r.date, '', r.at), r: r.rate });
  const cr = s.cr?.rate; if (ok(cr)) pts.push({ t: Date.now(), r: cr });
  const cut = range ? pd(today()) - range * 864e5 : -Infinity;
  const ser = pts.filter(p => p.t >= cut).sort((a, b) => a.t - b.t);
  if (ser.length < 2) { el.innerHTML = '<div class="none">환율을 두 번 이상 기록하거나 거래를 넣으면 그래프가 그려져요.</div>'; return; }
  const vm = marks.filter(m => m.t >= cut);
  const targets = [...new Set(s.open.map(l => (l.buyRate + st.margin).toFixed(2)))].map(Number);
  const ys = [...ser.map(p => p.r), ...vm.map(m => m.r), ...targets];
  let lo = Math.min(...ys), hi = Math.max(...ys); const pad = Math.max((hi - lo) * .12, 1); lo -= pad; hi += pad;
  const W = Math.max(300, el.clientWidth || 560), H = W < 420 ? 220 : 280, L = 46, R = W - 8, T = 10, B = H - 24;
  const t0 = ser[0].t, t1 = Math.max(ser[ser.length - 1].t, t0 + 864e5);
  const X = t => L + (t - t0) / (t1 - t0) * (R - L), Y = r => B - (r - lo) / (hi - lo) * (B - T);
  const p10 = 10 ** Math.floor(Math.log10((hi - lo) / 4)), n = (hi - lo) / 4 / p10, step = (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p10;
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${L}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" stroke="rgb(var(--fg)/.06)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" fill="var(--mut)" font-size="11">${v.toFixed(0)}</text>`;
  const nx = Math.max(2, Math.min(6, Math.floor((R - L) / 90)));
  for (let i = 0; i <= nx; i++) { const t = t0 + (t1 - t0) * i / nx, d = new Date(t); g += `<text x="${X(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === nx ? 'end' : 'middle'}" fill="var(--mut)" font-size="11">${d.getMonth() + 1}/${d.getDate()}</text>`; }
  for (const v of targets) g += `<line x1="${L}" x2="${R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--gold)" stroke-dasharray="5 4" stroke-width="1.2"/><text x="${R - 4}" y="${Y(v) - 5}" text-anchor="end" fill="var(--gold2)" font-size="11">목표 ${r2(v)}</text>`;
  g += `<path d="${ser.map((p, i) => (i ? 'L' : 'M') + X(p.t).toFixed(1) + ' ' + Y(p.r).toFixed(1)).join('')}" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/>`;
  g += vm.map((m, i) => `<circle data-tip data-m="${i}" cx="${X(m.t)}" cy="${Y(m.r)}" r="6" fill="${m.c}" stroke="var(--surface)" stroke-width="2"/>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="엔화 환율 추이">${g}</svg>`;
  const svg = el.querySelector('svg');
  const move = e => { const c = e.target.closest('circle[data-m]'); if (!c) { hideTip(); return; } const m = vm[+c.dataset.m]; showTip(`${m.k} ${esc(m.d)}<br><b>${r2(m.r)}원</b> · ${yenF(m.y)}`, e.clientX, e.clientY); };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', hideTip);
}

/* ---------- 입력 ---------- */
function tradeSheet(id, mode) {
  const l = id ? db.get('yenLots', id) : null;
  const part = mode || (l?.sellDate ? 'sell' : 'buy');
  const open = db.all('yenLots').filter(x => !x.sellDate);
  const isSell = part === 'sell';
  openSheet(`<h2>${l ? (mode === 'sell' ? (l.sellDate ? '매도 수정' : '매도 입력') : mode === 'buy' ? '매수 수정' : '거래 수정') : '엔화 거래 입력'}</h2>
    ${!l ? `<div class="seg" role="group"><button type="button" data-seg="buy" aria-pressed="true">매수 (원→엔)</button><button type="button" data-seg="sell" aria-pressed="false">매도 (엔→원)</button></div>` : ''}
    <input type="hidden" name="part" value="${part}">
    <div class="form" style="margin-top:12px">
      ${field('date', '날짜', (isSell ? l?.sellDate : l?.buyDate) || today(), 'date')}
      ${field('rate', '적용 환율 (100엔당 원)', isSell ? (l?.sellRate || '') : (l?.buyRate || ''), 'text', `inputmode="decimal" placeholder="${curRate() ? r2(curRate().rate).replace(/,/g, '') : '905.30'}"`)}
      ${moneyIn('yen', '엔화 수량 (¥)', l?.yen)}
      ${moneyIn('krw', '원화 금액 (살 때는 이것만 넣어도 돼요)', isSell ? l?.sellKrw : l?.krw)}
      <div class="row tight full" id="krwChips" ${isSell ? 'hidden' : ''}>${[500000, 1000000, 2000000, 3000000].map(v => `<button type="button" class="chip" data-act="yenKrw" data-v="${v}">${v / 1e4}만원</button>`).join('')}</div>
      <div id="lotBox" class="full" ${!l && !isSell ? 'hidden' : l ? 'hidden' : ''}>${select('lot', '어느 매수 건을 팔았나요', '', open.map(x => [x.id, `${x.buyDate || '날짜 모름'} · ${r2(x.buyRate)}원 · ${yenF(x.yen)}`]))}</div>
    </div>
    ${l?.sellDate && !mode ? '<p class="mut sm">매도 기록을 고치는 중이에요. 매수 쪽을 고치려면 “매도 취소”로 되돌린 뒤 수정하세요.</p>' : ''}
    <div class="sact">${l ? `<button type="button" class="dan" data-act="yenDel" data-id="${esc(l.id)}">삭제</button>${l.sellDate && mode !== 'sell' ? `<button type="button" data-act="yenUnsell" data-id="${esc(l.id)}">매도 취소</button>` : ''}` : ''}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`,
    async (fd, f) => {
      const p = fd.get('part'), date = fd.get('date') || today(), rate = num(fd.get('rate')), y = num(fd.get('yen')), krw = num(fd.get('krw'));
      if (!(rate > 0)) return toast('환율을 넣어 주세요');
      if (l && p === 'buy') await db.put('yenLots', { ...l, buyDate: date, buyRate: rate, yen: y || l.yen, krw: krw || Math.round((y || l.yen) * rate / 100) });
      else if (l && p === 'sell') await db.put('yenLots', { ...l, sellDate: date, sellRate: rate, sellKrw: krw || Math.round(l.yen * rate / 100), sellAt: l.sellAt || Date.now() });
      else if (p === 'buy') { const yy = y || (krw ? Math.floor(krw * 100 / rate) : 0); if (!yy) return toast('원화 금액이나 엔화 수량을 넣어 주세요'); await db.put('yenLots', { id: uid(), kind: 'lot', buyDate: date, buyRate: rate, yen: yy, krw: krw || Math.round(yy * rate / 100), created: Date.now() }); }
      else { const b = db.get('yenLots', fd.get('lot')); if (!b) return toast('팔 매수 건을 골라 주세요'); await db.put('yenLots', { ...b, sellAt: Date.now(), sellDate: date, sellRate: rate, sellKrw: krw || Math.round(b.yen * rate / 100) }); }
      closeSheet(); toast('저장했어요');
    });
  const f = $('#sForm');
  f.querySelectorAll('[data-seg]').forEach(b => b.onclick = () => { f.part.value = b.dataset.seg; f.querySelectorAll('[data-seg]').forEach(x => x.setAttribute('aria-pressed', x === b)); $('#lotBox').hidden = b.dataset.seg !== 'sell'; $('#krwChips').hidden = b.dataset.seg === 'sell'; });
}

/* ---------- 토스 캡처 읽기 ---------- */
let pending = [], ocrMsg = '';
async function readCaptures(files) {
  const st = $('#yenOcr'), sample = await db.sampleApi();
  if (!sample) return readLocal(files);
  const prompt = `You read screenshots from the Korean Toss (토스) app about Japanese yen (JPY) currency exchange. Today is ${today()}.
Return ONLY JSON: {"currentRate": number|null, "rateDate": "YYYY-MM-DD"|null, "transactions": [{"type":"buy"|"sell","date":"YYYY-MM-DD","time":"HH:MM"|null,"rate":number,"yen":number,"krw":number|null}]}
Rules:
- "buy" = 원화로 엔화를 삼 (적요 'JPY로 환전'/'엔화로 환전'/'외화로 환전', 거래 유형 '입금'). "sell" = 엔화를 팔아 원화로 바꿈 (적요 '원화로 환전', 거래 유형 '출금').
- On a Toss 상세 내역 screen: yen = '거래 외화 금액', krw = '원화 입금 금액' (sell) or '원화 출금 금액' (buy), rate = '적용 환율', date/time = '일시'.
- rate is KRW per 100 JPY. If the screen shows KRW per 1 JPY (e.g. 9.45원), multiply by 100.
- If a date has no year, use the most recent past date with that month/day relative to today.
- currentRate: the live/current exchange rate if the screen shows one, else null.
- Include every distinct exchange transaction visible. Do not invent values.`;
  const all = [], seen = new Set(); let cur = null, fail = 0;
  for (let i = 0; i < files.length; i += 4) {
    st.textContent = `캡처 읽는 중… ${Math.min(i + 4, files.length)} / ${files.length}장`;
    try {
      const imgs = await Promise.all(files.slice(i, i + 4).map(f => shrink(f, 1000)));
      let res = await sample.json(prompt, { images: imgs }); res = Array.isArray(res) ? res[0] : res;
      if (res?.currentRate > 0) cur = { rate: +res.currentRate, date: /^\d{4}-\d\d-\d\d$/.test(res.rateDate || '') ? res.rateDate : today() };
      for (const t of res?.transactions || []) { if (!(t?.rate > 0 && t?.yen > 0)) continue; const k = [t.type, t.date, t.time, t.yen].join('|'); if (seen.has(k)) continue; seen.add(k); all.push(t); }
    } catch (e) { if (e?.code === 'not_granted') { st.textContent = 'AI 사용이 허용되지 않았어요.'; return; } fail++; }
  }
  await finishRead(all, cur, fail);
}
// 휴대폰 안에서 글자를 읽고 규칙으로 정리 (무료, 인터넷으로 사진을 보내지 않아요)
async function readLocal(files) {
  const st = $('#yenOcr'), all = [], seen = new Set(); let cur = null, fail = 0, texts = [];
  try { texts = await readTexts(files, m => { st.textContent = m; }); } catch (e) { console.error(e); st.textContent = '글자 읽기를 준비하지 못했어요. 인터넷 연결을 확인하고 다시 해 주세요.'; return; }
  for (const t of texts) {
    const r = parseToss(t); if (!r.list.length && !r.rate) fail++;
    if (r.rate) cur = { rate: r.rate, date: today() };
    for (const x of r.list) { const k = [x.type, x.date, x.time, x.yen].join('|'); if (seen.has(k)) continue; seen.add(k); all.push(x); }
  }
  await finishRead(all, cur, fail, true);
}
/** Claude가 읽어 보낸 거래({t buy|sell, d 날짜, h 시각, f 엔화, k 원화, r 환율}) → 확인 카드. 현재 환율·잔액은 받지 않아요 */
export async function takeClaude(items) {
  await finishRead(items.map(o => ({ type: o.t, date: o.d, time: o.h, yen: +o.f, krw: +o.k || 0, rate: +o.r })).filter(t => t.yen > 0 && t.rate > 0), null, 0);
  $('#yenReview')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
async function finishRead(all, cur, fail, local) {
  const st = $('#yenOcr');
  if (cur) { if (cur.date === today()) await calibrate(cur.rate, true); await db.put('yenRates', { id: cur.date, date: cur.date, rate: cur.rate, src: 'ocr', at: Date.now() }); }
  pending = all.map(t => ({ type: t.type === 'sell' ? 'sell' : 'buy', date: /^\d{4}-\d\d-\d\d$/.test(t.date) ? t.date : today(), time: /^\d\d:\d\d$/.test(t.time || '') ? t.time : '', rate: +t.rate, yen: +t.yen, krw: +t.krw || 0, on: true, lot: '' }))
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const lots = db.all('yenLots');
  for (const p of pending) if (lots.some(l => p.type === 'buy' ? (l.buyDate === p.date && Math.abs(l.buyRate - p.rate) < .01 && l.yen === p.yen) : (l.sellDate === p.date && Math.abs(l.sellRate - p.rate) < .01 && l.yen === p.yen))) { p.on = false; p.dup = true; }
  matchLots();
  st.textContent = ocrMsg = (cur ? `현재 환율 ${r2(cur.rate)}원을 기록했어요. ` : '') + (pending.length ? `거래 ${pending.length}건을 찾았어요. 확인 후 저장하세요.` : '거래 내역은 찾지 못했어요.') + (fail ? local ? ` ${fail}장은 읽지 못했어요.` : ` 일부(${fail}묶음)는 읽지 못했어요.` : '');
  renderReview();
}
// 매도 건마다 어느 매수 건을 판 것인지 짝 찾기 (수량이 거의 같은 것)
function matchLots() {
  const lots = db.all('yenLots'), used = new Set();
  for (const p of pending) if (p.type !== 'sell') { p.lot = ''; p.manual = false; } else if (p.manual) used.add(p.lot);
  for (const p of pending.filter(p => p.type === 'sell' && !p.dup && !p.manual)) {
    const open = lots.filter(l => !l.sellDate && !used.has(l.id)).sort((a, b) => (a.buyDate || '').localeCompare(b.buyDate || ''));
    // 1) 같은 엔화 수량 2) 수량을 잘못 읽었어도 받은 원화가 그 건의 원금보다 조금(3% 안) 많으면 같은 건
    const k = p.krw || 0, c = open.find(l => Math.abs(l.yen - p.yen) <= 2) || (k ? open.filter(l => p.rate > 0 && Math.abs(k * 100 / p.rate - l.yen) <= 3).sort((a, b) => Math.abs(a.yen * p.rate / 100 - k) - Math.abs(b.yen * p.rate / 100 - k))[0] : null);
    const nb = pending.findIndex((q, qi) => q.type === 'buy' && !q.dup && !used.has('new:' + qi) && Math.abs(q.yen - p.yen) <= 2 && (q.date + q.time) <= (p.date + p.time));
    if (c) { p.lot = c.id; used.add(c.id); p.yen = c.yen; } else if (nb >= 0) { p.lot = 'new:' + nb; used.add(p.lot); } else p.lot = 'infer';
  }
}
function renderReview() {
  const el = $('#yenReview'); if (!el) return;
  if (!pending.length) { el.innerHTML = ''; return; }
  const open = db.all('yenLots').filter(l => !l.sellDate);
  el.innerHTML = `<div class="card"><h2>읽은 거래 확인</h2><p class="mut sm">체크한 것만 저장돼요. 숫자가 틀리면 칸을 눌러 고쳐요.</p>${pending.map((p, i) => `<div class="item chk yrv"><input type="checkbox" data-pi="${i}" ${p.on ? 'checked' : ''} aria-label="저장"><span class="t"><span class="yrf"><select data-pf="type" data-i="${i}"><option value="buy"${p.type === 'buy' ? ' selected' : ''}>매수</option><option value="sell"${p.type === 'sell' ? ' selected' : ''}>매도</option></select><input data-pf="yen" data-i="${i}" inputmode="numeric" value="${Math.round(p.yen)}" aria-label="엔화 수량"><span>엔</span><input data-pf="rate" data-i="${i}" inputmode="decimal" value="${p.rate}" aria-label="환율"><span>원</span><input data-pf="date" data-i="${i}" type="date" value="${esc(p.date)}" aria-label="날짜"></span><small>${esc(p.time)}${p.dup ? ' · 이미 있음' : ''}${p.type === 'sell' ? `<br>판 매수 건 <select data-pf="lot" data-i="${i}">${[...open.map(l => [l.id, `${l.buyDate || '날짜 모름'} ${r2(l.buyRate)}원 ${yenF(l.yen)}`]), ...pending.map((q, qi) => q.type === 'buy' && q.on ? ['new:' + qi, `이번 캡처 ${q.date.slice(5)} ${r2(q.rate)}원 ${yenF(q.yen)}`] : null).filter(Boolean), ['infer', '매수 기록 없음 (산 금액을 10만원 단위로 추정)']].map(([v, t]) => `<option value="${esc(v)}"${v === p.lot ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>` : ''}</small></span><span class="a num"><label class="sm mut">${p.type === 'sell' ? '받은 원화' : '낸 원화'}<input data-pf="krw" data-i="${i}" inputmode="numeric" value="${Math.round(p.krw || p.yen * p.rate / 100).toLocaleString('ko-KR')}" style="width:7.2em;text-align:right"></label>${p.type === 'sell' ? (v => v == null ? '' : `<small class="${pn(v)}">차익 ${signedWon(v)}</small>`)(gainOf(p)) : ''}</span></div>`).join('')}
    <div class="row"><button class="pri" data-act="yenRevSave">선택한 거래 저장</button><button data-act="yenRevCancel">취소</button></div></div>`;
}
// 매도 건의 차익(수입) = 판 원화 − 그 엔화를 살 때 낸 원화
function gainOf(p) {
  const k = p.krw || Math.round(p.yen * p.rate / 100);
  if (p.lot === 'infer') return k - Math.max(1, Math.floor(k / 1e5)) * 1e5;
  if (p.lot?.startsWith('new:')) { const q = pending[+p.lot.slice(4)]; return q ? k - roundKrw(q.krw || Math.round(q.yen * q.rate / 100)) : null; }
  const l = db.get('yenLots', p.lot); return l ? k - cost(l) : null;
}
async function saveReview() {
  const made = {}; let n = 0;
  const g = pending.filter(p => p.on && p.type === 'sell').reduce((a, p) => a + (gainOf(p) || 0), 0), hasSell = pending.some(p => p.on && p.type === 'sell');

  const order = [...pending.keys()].sort((a, b) => (pending[a].type === 'buy' ? 0 : 1) - (pending[b].type === 'buy' ? 0 : 1));
  for (const i of order) {
    const p = pending[i]; if (!p.on) continue;
    if (p.type === 'buy') { const l = { id: uid(), kind: 'lot', buyDate: p.date, buyTime: p.time, buyRate: p.rate, yen: p.yen, krw: p.krw || Math.round(p.yen * p.rate / 100), created: Date.now() }; made[i] = l.id; await db.put('yenLots', l); n++; }
    else if (p.lot === 'infer') { const k = p.krw || Math.round(p.yen * p.rate / 100), c = Math.max(1, Math.floor(k / 1e5)) * 1e5; /* 딱 떨어지는 원화로 샀으니 10만원 단위로 내림 */ await db.put('yenLots', { id: uid(), kind: 'lot', buyDate: null, buyRate: Math.round(c * 1e4 / p.yen) / 100, yen: p.yen, krw: c, sellDate: p.date, sellTime: p.time, sellRate: p.rate, sellKrw: k, inferred: true, created: Date.now(), sellAt: Date.now() }); n++; }
    else { const id = p.lot.startsWith('new:') ? made[p.lot.slice(4)] : p.lot; const l = db.get('yenLots', id); if (!l) continue; await db.put('yenLots', { ...l, sellDate: p.date, sellTime: p.time, sellRate: p.rate, sellKrw: p.krw || Math.round(l.yen * p.rate / 100), sellAt: Date.now() }); n++; }
  }
  pending = []; ocrMsg = ''; renderReview(); toast(`${n}건 저장했어요${hasSell ? ` · 매도 차익 ${signedWon(g)}은 부수입에도 들어가요` : ''}`);
}

/* ---------- 이벤트 ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act],[data-r]'); if (!b) return;
  if (b.dataset.r != null && b.closest('#yenRange')) { range = +b.dataset.r; render($('section[data-v=yen]')); return; }
  const a = b.dataset.act, id = b.dataset.id;
  if (a === 'yenTrade') tradeSheet();
  else if (a === 'yenEdit') tradeSheet(id);
  else if (a === 'yenEditB') tradeSheet(id, 'buy');
  else if (a === 'yenEditS') tradeSheet(id, 'sell');
  else if (a === 'yenLogMore') { logN += 20; render($('section[data-v=yen]')); }
  else if (a === 'yenSell') tradeSheet(id, 'sell');
  else if (a === 'yenDel') confirmTwice(b, async () => { const old = await db.del('yenLots', id); closeSheet(); toast('삭제했어요', () => db.put('yenLots', old)); });
  else if (a === 'yenUnsell') { const l = db.get('yenLots', id); const { sellDate, sellRate, sellKrw, sellTime, sellAt, ...rest } = l; await db.put('yenLots', rest); closeSheet(); toast('매도를 취소하고 보유 중으로 되돌렸어요'); }
  else if (a === 'yenRevSave') saveReview();
  else if (a === 'yenLiveRe') refreshLive(true);
  else if (a === 'yenFix') runFix();
  else if (a === 'yenNotif') { try { const p = await Notification.requestPermission(); toast(p === 'granted' ? '알림을 켰어요. 앱을 열었을 때 신호가 새로 생기면 폰 알림으로도 알려 드려요' : '알림이 허용되지 않았어요'); localStorage.removeItem('gul-yen-alert'); render($('section[data-v=yen]')); } catch { } }
  else if (a === 'yenKrw') { const i = $('#sForm [name=krw]'); if (i) { i.value = (+b.dataset.v).toLocaleString('ko-KR'); i.dispatchEvent(new Event('input', { bubbles: true })); } }
  else if (a === 'yenRevCancel') { pending = []; ocrMsg = ''; renderReview(); }
});
document.addEventListener('change', e => {
  if (e.target.id === 'yenFile') { const f = [...e.target.files]; e.target.value = ''; readCaptures(f); }
  if (e.target.dataset.pi != null) pending[+e.target.dataset.pi].on = e.target.checked;
  if (e.target.dataset.pf) { const p = pending[+e.target.dataset.i], f = e.target.dataset.pf, v = e.target.value; if (!p) return;
    if (f === 'lot') { p.lot = v; p.manual = true; const l = db.get('yenLots', v); if (l) p.yen = l.yen; renderReview(); return; } if (f === 'type') p.type = v; else if (f === 'date') p.date = v || p.date; else if (f === 'krw') { const x = num(v); if (x > 0) p.krw = x; } else { const x = num(v); if (x > 0) { p[f] = x; p.krw = 0; } }
    matchLots(); renderReview(); }
});
document.addEventListener('submit', async e => {
  if (e.target.id === 'rateForm') { e.preventDefault(); const v = num($('#nowRate').value); if (!(v > 0)) return; await calibrate(v); await db.put('yenRates', { id: today(), date: today(), rate: v, src: 'toss', at: Date.now() }); toast(`토스 환율 ${r2(v)}원 기록 · 앞으로 이 차이로 맞춰 보여 드려요`); }
  if (e.target.id === 'yenSet') { e.preventDefault(); const f = new FormData(e.target); const o = String(f.get('tossOffset') || '0').replace(/[^\d.\-]/g, ''); await db.put('settings', { ...settings(), id: 'yen', ruleV: 2, margin: num(f.get('margin')) || 2, buyGap: num(f.get('buyGap')) || 2, unit: num(f.get('unit')) || 1000000, tossOffset: Math.max(-5, Math.min(5, +o || 0)) }); toast('설정을 저장했어요'); }
});

/* ---------- 맨 위 실시간 환율 카드 ---------- */
const failNote = () => { const f = [...new Set(liveTried.filter(n => !n.includes('하루')))]; return f.length ? ` (${f.join('·')} 실패)` : ''; };
function liveCard(s, st, sig) {
  const cr = s.cr?.rate, hm = t => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
  const off = offsetNow();
  const own = s.cr && (s.cr.src === 'toss' || s.cr.src === 'ocr');
  const sub = own ? `토스에서 직접 확인한 값 · ${s.cr.at ? hm(s.cr.at) : esc(s.cr.date)}${live?.daily || liveErr ? ' · 실시간 환율은 못 받았어요' + failNote() : ''}` : live ? `${live.daily ? '⚠ 실시간을 못 받아 어제 기준 시세예요' + failNote() + ' · ' : ''}${esc(live.src)} ${r2(live.rate)}원${off ? ` ${off > 0 ? '+' : '−'} 토스 보정 ${r2(Math.abs(off))}` : ''} · ${live.daily ? esc(new Date(live.at).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' })) + ' 기준' : hm(live.at) + ' 기준'}`
    : liveBusy ? '지금 환율을 받아오는 중…' : liveErr || (s.cr ? `마지막 기록 ${esc(s.cr.date)}` : '');
  const near = cr == null ? null : s.open.filter(l => cr < l.buyRate + st.margin)[0];
  const lowest = s.open.length ? s.open[0].buyRate : s.done[0]?.sellRate;
  return `<div class="card hero sm ylive"><div class="chead"><span class="lab">지금 엔화 · 토스 환산 (100엔당)</span><button type="button" class="txt" data-act="yenLiveRe" aria-label="환율 새로 받기" ${liveBusy ? 'disabled' : ''}>${liveBusy ? '…' : '🔄'}</button></div>
    <div class="fig num">${cr != null ? r2(cr) + '<small>원</small>' : '—'}</div>
    <small class="mut">${sub}</small>
    <form class="row tight" id="rateForm" style="margin-top:10px"><input id="nowRate" class="grow" inputmode="decimal" placeholder="토스 환율 직접 넣기 (예: 828.23)" aria-label="토스 환율"><button>넣기</button></form>
    ${sig.length ? sig.map(x => `<div class="yalert ${x.k}"><b>${x.k === 'sell' ? '🔔 매도' : '🔔 매수'} · ${x.t}</b><small>${x.d}</small></div>`).join('')
      : cr != null ? `<div class="split3 flat"><div><small>다음 매도가</small><b class="num">${near ? r2(near.buyRate + st.margin) : '—'}</b><small class="mut">${near ? `${r2(near.buyRate + st.margin - cr)}원 남음` : ''}</small></div><div><small>더 살 가격</small><b class="num">${lowest != null ? r2(lowest - st.buyGap) : '—'}</b><small class="mut">${lowest != null ? `${r2(cr - (lowest - st.buyGap))}원 남음` : ''}</small></div><div><small>알림 기준</small><b class="num">±${r2(st.margin)}/${r2(st.buyGap)}</b><small class="mut">오르면/내리면</small></div></div>` : ''}
  </div>`;
}
function paintLive() { const el = $('#yenLive'); if (el) { const s = calc(); el.innerHTML = liveCard(s, settings(), signals(s, settings(), s.cr?.rate)); } }

/* ---------- 한 번만: 매도 기록이 다른 보유 건에 잘못 붙은 것 바로잡기 (2026-12-15, 사용자 확인) ----------
   판 원화 ÷ 판 환율 = 판 엔화 수량이 딱 맞는 건으로 매도 기록을 옮겨요. [옮길 매도가 지금 붙은 건, 옮겨 갈 건] */
const FIX2 = { key: 'fix1215b', moves: [['toss-buy-202612011231', 'toss-buy-202612020934'], ['toss-buy-202612020934', 'mxmjn8osv98g6'], ['mxmjn8osv98g6', 'mxmmfek1ftnkp'], ['mxmmfek1ftnkp', 'mxoel0n08bzl9']], hold: ['toss-buy-202612011231'] };
const SALE = ['sellDate', 'sellTime', 'sellRate', 'sellKrw', 'sellAt'];
function fixTodo() {
  if ((db.get('settings', 'yen') || {})[FIX2.key]) return null;
  const L = id => db.get('yenLots', id);
  if (![...FIX2.moves.flat(), ...FIX2.hold].every(L) || !FIX2.moves.every(([a]) => L(a).sellDate)) return null;
  return FIX2.moves.map(([a, b]) => { const from = L(a), to = L(b), sale = Object.fromEntries(SALE.filter(k => from[k] != null).map(k => [k, from[k]]));
    if (Math.abs(num(sale.sellKrw) - to.yen * sale.sellRate / 100) > 5) sale.sellKrw = Math.round(to.yen * sale.sellRate / 100);
    return { to, sale }; });
}
function fixCard() {
  const t = fixTodo(); if (!t) return '';
  const hold = FIX2.hold.map(id => db.get('yenLots', id));
  return `<div class="card"><h2>매도 기록 바로잡기</h2><p class="mut sm">팔고 받은 원화 ÷ 판 환율로 판 엔화 수량을 계산해, 수량이 딱 맞는 건으로 매도 기록을 옮겨요.</p>
    ${t.map(({ to, sale }) => `<div class="item"><span class="dot" style="background:var(--s2)"></span><span class="t"><b>${r2(to.buyRate)}원에 산 ${yenF(to.yen)} → ${r2(sale.sellRate)}원에 매도</b><small>${esc(sale.sellDate)} · 받은 ${won(sale.sellKrw)} · 차익 ${signedWon(sale.sellKrw - cost(to))}</small></span></div>`).join('')}
    ${hold.map(l => `<div class="item"><span class="dot" style="background:var(--s1)"></span><span class="t"><b>${r2(l.buyRate)}원에 산 ${yenF(l.yen)} → 보유 중</b><small>${esc(l.buyDate || '')} 매수 · 아직 안 팔았어요</small></span></div>`).join('')}
    <div class="row"><button class="pri" data-act="yenFix">이대로 바로잡기</button></div></div>`;
}
async function runFix() {
  const t = fixTodo(); if (!t) return;
  for (const id of FIX2.hold) { const l = db.get('yenLots', id); await db.put('yenLots', Object.fromEntries(Object.entries(l).filter(([k]) => !SALE.includes(k)))); }
  for (const { to, sale } of t) { const cur = db.get('yenLots', to.id); await db.put('yenLots', { ...Object.fromEntries(Object.entries(cur).filter(([k]) => !SALE.includes(k))), ...sale }); }
  await db.put('settings', { ...(db.get('settings', 'yen') || {}), id: 'yen', [FIX2.key]: true });
  toast('매도 기록을 바로잡았어요');
}

/* ---------- 입력 기록: 넣은 순서대로 보고 바로 고치기 ---------- */
let logN = 10;
function logCard() {
  const ev = [];
  for (const l of db.all('yenLots')) {
    if (l.buyDate || !l.inferred) ev.push({ l, k: 'b', t: l.created || pd(l.buyDate || '2000-01-01') });
    if (l.sellDate) ev.push({ l, k: 's', t: l.sellAt || Math.max(l.created || 0, pd(l.sellDate)) + 1 });
  }
  if (!ev.length) return '';
  ev.sort((a, b) => b.t - a.t);
  const n = ev.length, show = ev.slice(0, logN);
  return `<div class="card"><div class="chead"><h2>입력 기록</h2><span class="mut sm">최근에 넣은 것부터 · 눌러서 고치기</span></div>${show.map((e, i) => { const l = e.l, s = e.k === 's';
    return `<button type="button" class="item" data-act="${s ? 'yenEditS' : 'yenEditB'}" data-id="${esc(l.id)}"><span class="pill ${s ? 's' : 'b'}">${n - i}. ${s ? '매도' : '매수'}</span><span class="t"><b>${yenF(l.yen)} · ${r2(s ? l.sellRate : l.buyRate)}원</b><small>${esc((s ? l.sellDate : l.buyDate) || '날짜 모름')}${s ? ` · 받은 ${won(proceeds(l))} · 차익 ${signedWon(proceeds(l) - cost(l))}` : ` · 낸 ${won(cost(l))}${l.sellDate ? ' · 판 건' : ' · 보유 중'}`}${l.inferred ? ' · 매수가 추정' : ''}</small></span><span class="a mut sm">수정 ›</span></button>`; }).join('')}
    ${n > logN ? `<div class="row"><button type="button" data-act="yenLogMore">더 보기 (${n - logN}건 더)</button></div>` : ''}</div>`;
}
