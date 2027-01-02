// 카드테크: 카드를 만들고 → 조건만큼 쓰고 → 혜택금을 받고 → 해지하고 → 쉬었다가 다시 만드는 날짜를 카드사별로 챙겨요.
import * as db from './db.js?v=202701021020';
import { esc, num, uid, today, addDays, won, man } from './util.js?v=202701021020';
import { $, pn, signedWon, toast, openSheet, closeSheet, confirmTwice, field, moneyIn, select, sheetActions } from './ui.js?v=202701021020';
import * as ipo from './ipo.js?v=202701021020';
import * as event from './event.js?v=202701021020';

const { diff, OWNERS, bizBack, isBiz } = ipo;
const OWN = Object.fromEntries(OWNERS), ownOf = c => OWN[c?.owner] ? c.owner : 'me';
/** 카드사 이름과 줄여 쓴 이름. 「국민」, 「KB카드」라고 적어도 같은 카드사로 묶어요 */
const ISSUERS = [['신한카드', /^신한/], ['삼성카드', /^삼성/], ['KB국민카드', /^(kb|국민|케이비)/], ['현대카드', /^현대/], ['롯데카드', /^롯데/], ['하나카드', /^하나/], ['우리카드', /^우리/], ['BC카드', /^(bc|비씨)/], ['NH농협카드', /^(nh|농협)/], ['IBK기업은행 카드', /^(ibk|기업)/]];
const issuerOf = n => { const s = String(n || '').trim(), k = s.replace(/\s/g, '').toLowerCase(); return ISSUERS.find(i => i[1].test(k))?.[0] || s || '카드사 미정'; };
const GAPS = [['6', '해지하고 6개월 뒤'], ['12', '해지하고 12개월 뒤'], ['man', '날짜 직접 고르기']];
const COL = { spend: 'var(--s7)', pay: 'var(--s6)', cancel: 'var(--s4)', redo: 'var(--s3)' };

/* ---------- 계산 ---------- */
const all = () => db.all('cards');
/** n개월 뒤 같은 날. 그 달에 없는 날(31일 등)이면 말일 */
export const plusMonths = (s, n) => { const [y, m, d] = s.split('-').map(Number), t = new Date(y, m - 1 + n, 1), last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`; };
const pays = c => c.pays || [];
const amtOf = p => p.paidAt ? num(p.got) : num(p.amt);
const nameOf = c => [issuerOf(c.issuer), c.name].filter(Boolean).join(' ');
/** 해지 가능일: 안 적었으면 마지막 혜택금이 들어오는 날로 어림해요 */
const keepOf = c => c.keepTo || pays(c).map(p => p.paidAt || p.d || '').sort().pop() || '';
/** 다시 만들 수 있는 날: 해지한 날(아직이면 해지 가능일, 이미 지났으면 오늘)에서 쉬는 기간을 더해요 */
export function redoOf(c) {
  if (c.gap === 'man') return c.reDate || ''; const k = keepOf(c), td = today(), base = c.cancelAt || (k && k < td ? td : k);
  return base ? plusMonths(base, num(c.gap) || 6) : '';
}
const finished = c => !!c.cancelAt && pays(c).every(p => p.paidAt);
const expect = c => pays(c).filter(p => !p.paidAt).reduce((s, p) => s + num(p.amt), 0);
const net = c => pays(c).reduce((s, p) => s + amtOf(p), 0) - num(c.fee);
function steps(c) {
  const P = pays(c), S = [];
  if (num(c.spend) || c.spendBy) S.push({ k: 'spend', t: num(c.spend) ? `${man(num(c.spend))}원 쓰기` : '사용 조건 채우기', s: c.spendBy ? '이 날까지 채워야 해요' : '', d: c.spendBy || '', done: c.spentAt || '', b: '다 썼어요' });
  for (const [i, p] of P.entries()) S.push({ k: 'pay:' + p.id, t: `${P.length > 1 ? `${i + 1}차 ` : ''}혜택금 ${amtOf(p) ? man(amtOf(p)) + '원 ' : ''}받기`, s: '', d: p.d || '', done: p.paidAt || '', b: '들어왔어요' });
  S.push({ k: 'cancel', t: '해지하기', s: c.keepTo || !keepOf(c) ? '이 날부터 해지할 수 있어요' : '유지 기간을 안 적어서 혜택금 날짜로 어림했어요', d: keepOf(c), done: c.cancelAt || '', b: '해지했어요' });
  return S;
}
const nextOf = c => steps(c).filter(s => !s.done).sort((a, b) => (a.k === 'cancel') - (b.k === 'cancel') || (a.d || '9').localeCompare(b.d || '9'))[0];
const ymd = d => { if (!d) return '미정'; const [y, m, x] = d.split('-').map(Number); return `${y}.${m}.${x}`; };
const dday = (d, k) => { if (!d) return '날짜 미정'; const n = diff(today(), d); return n === 0 ? '오늘' : n > 0 ? 'D-' + n : k === 'cancel' ? '지금 가능' : -n + '일 지남'; };

/** 받은 혜택금마다 한 건씩 부수입으로. 연회비는 처음 받은 혜택금에서 빼요 */
export function paidAll() {
  return all().flatMap(c => pays(c).filter(p => p.paidAt).sort((a, b) => a.paidAt.localeCompare(b.paidAt)).map((p, i) => ({ c, id: `card-${c.id}-${p.id}`, owner: ownOf(c), date: p.paidAt, get: num(p.got), fee: i ? 0 : num(c.fee), net: num(p.got) - (i ? 0 : num(c.fee)), name: nameOf(c) })));
}
export function summary() {
  const y = today().slice(0, 4), A = all().filter(c => !finished(c)), N = A.map(c => ({ c, s: nextOf(c) })).filter(x => x.s?.d).sort((a, b) => a.s.d.localeCompare(b.s.d))[0];
  return { total: all().length, active: A.length, expect: A.reduce((s, c) => s + expect(c), 0), yearNet: paidAll().filter(x => x.date.startsWith(y)).reduce((s, x) => s + x.net, 0), ready: board().filter(b => b.st === 'ok').length, next: N && { t: N.s.t, dday: dday(N.s.d, N.s.k), name: issuerOf(N.c.issuer), hot: N.s.d <= today() } };
}
/** 카드사마다 지금 어떤 상태인지: 쓰는 중(use) · 쉬는 중(wait) · 다시 만들 수 있음(ok) */
function board() {
  const m = new Map(), td = today(); for (const c of all()) { const k = ownOf(c) + '|' + issuerOf(c.issuer); m.has(k) ? m.get(k).push(c) : m.set(k, [c]); }
  return [...m].map(([k, L]) => { const [owner, issuer] = k.split('|'), D = L.map(redoOf), d = D.includes('') ? '' : D.sort().pop(), use = L.filter(c => !c.cancelAt).length; return { owner, issuer, n: L.length, use, d, st: use ? 'use' : d && d <= td ? 'ok' : 'wait' }; })
    .sort((a, b) => ['ok', 'wait', 'use'].indexOf(a.st) - ['ok', 'wait', 'use'].indexOf(b.st) || (a.d || '9').localeCompare(b.d || '9'));
}

/* ---------- 폰 알림: 이벤트 알림과 같은 길(settings/eventNext)로 평일 아침에 가요 ---------- */
event.linkPush(() => {
  const out = [], td = today(), biz = d => isBiz(d) ? d : bizBack(d, 1), add = (c, k, d, t, b) => { if (d && d >= td && d <= addDays(td, 40)) out.push({ d, t, b, tag: `card-${c.id}-${k}`.replace(/:/g, '-'), url: './#card' }); };
  for (const c of all()) {
    const n = (ownOf(c) === 'me' ? '' : OWN[ownOf(c)] + ' ') + nameOf(c);
    for (const s of steps(c)) { if (s.done || !s.d) continue; const k = s.k.split(':')[0];
      if (k === 'spend') { add(c, 'spend7', biz(addDays(s.d, -7)), `사용 조건 마감 일주일 전 · ${n}`, `${ymd(s.d)}까지 ${s.t}`); add(c, 'spend', biz(s.d), `사용 조건 마감 · ${n}`, `${ymd(s.d)}까지 ${s.t}`); }
      else if (k === 'pay') add(c, s.k, isBiz(s.d) ? s.d : ipo.bizAdd(s.d, 1), `혜택금 확인 · ${n}`, `${s.t} 예정일이에요`);
      else if (c.keepTo && pays(c).every(p => p.paidAt)) add(c, k, isBiz(s.d) ? s.d : ipo.bizAdd(s.d, 1), `이제 해지할 수 있어요 · ${n}`, '혜택금이 들어왔는지 보고 해지하세요'); }
  }
  for (const b of board()) if (b.st === 'wait' && b.d) add({ id: b.owner + b.issuer.replace(/\s/g, '') }, 'redo', isBiz(b.d) ? b.d : ipo.bizAdd(b.d, 1), `다시 만들 수 있어요 · ${b.issuer}`, '새 카드 이벤트 조건을 확인해 보세요');
  return out;
});

/* ---------- 화면 ---------- */
const open = new Set(); let endOpen = false;
const ownPill = o => o === 'me' ? '' : `<span class="pill own ${o}">${OWN[o]}</span> `;
const pill = (t, c = '') => `<span class="pill ${c}">${t}</span>`;
const cell = (l, d, sub = '', cls = '') => `<div class="${cls}"><span>${l}</span><b>${ymd(d)}</b><small>${sub || '&nbsp;'}</small></div>`;
function cardBox(c) {
  const s = finished(c) ? null : nextOf(c), o = open.has(c.id), hot = s?.d && s.d <= today(), P = pays(c), p = P.find(p => !p.paidAt) || P[P.length - 1], R = redoOf(c), keep = keepOf(c), unpaid = P.some(p => !p.paidAt), got = P.reduce((t, p) => t + amtOf(p), 0);
  const ago = d => { const n = diff(d, today()); return n === 0 ? '오늘' : n > 0 ? `${n}일 지났어요` : `${-n}일 남았어요`; };
  return `<div class="card ipc ${hot ? 'hot' : ''}"><div class="ihead"><div>${ownPill(ownOf(c))}<b class="nm">${esc(issuerOf(c.issuer))}</b><small>${[esc(c.name || ''), c.via ? esc(c.via) + '에서 신청' : ''].filter(Boolean).join(' · ')}</small></div><div class="cdamt"><small>혜택금</small><b class="num">${got ? won(got) : '미정'}</b></div></div>
    <div class="cdgrid">${cell('카드 발급일', c.issuedAt, c.issuedAt ? ago(c.issuedAt) : '')}${cell(p?.paidAt ? '혜택금 들어온 날' : '혜택금 들어올 날', p?.paidAt || p?.d, P.length > 1 ? `${P.length}번 중 ${P.filter(p => p.paidAt).length}번 받음` : p?.paidAt ? '받았어요' : p?.d ? ago(p.d) : '', p?.paidAt ? 'ok' : '')}${c.cancelAt ? cell('해지한 날', c.cancelAt, '해지했어요', 'ok') : cell('해지 가능일', keep, !keep ? '' : keep <= today() ? '지금 해지할 수 있어요' : ago(keep) + (c.keepTo ? '' : ' (어림)'))}${cell('다시 가능한 날', R, !R ? '' : R <= today() ? '지금 가능해요' : ago(R) + (c.cancelAt || c.gap === 'man' ? '' : ' (예상)'), c.cancelAt && R && R <= today() ? 'ok' : '')}</div>
    ${s ? `<div class="evnext"><span class="grow"><small>다음 할 일 · ${dday(s.d, s.k)}</small><b>${s.t}</b>${s.d ? `<small>${ymd(s.d)}${s.k === 'spend' ? '까지' : s.k === 'cancel' ? '부터' : ' 예정'}</small>` : ''}</span><button class="${hot ? 'pri' : ''}" data-act="cdStep" data-id="${esc(c.id)}" data-k="${esc(s.k)}">${s.b}</button></div>` : ''}
    ${s?.k === 'cancel' && hot && !c.keepTo ? '<p class="note evw">해지하기 전에 꼭 유지해야 하는 기간이 있는지 이벤트 안내에서 확인해 주세요. 기간을 못 채우면 받은 혜택금을 돌려 달라고 할 수 있어요.</p>' : ''}${c.cancelAt && unpaid ? '<p class="note evw">혜택금을 받기 전에 해지했어요. 들어오지 않으면 금액을 0으로 적어 주세요.</p>' : ''}
    ${o ? `<div class="evsteps">${steps(c).map(s => `<button class="evstep ${s.done ? 'did' : s.d && s.d <= today() ? 'due' : ''}" data-act="cdStep" data-id="${esc(c.id)}" data-k="${esc(s.k)}"><i style="--c:${COL[s.k.split(':')[0]]}">${s.done ? '✓' : ''}</i><span class="grow"><b>${s.t}</b>${s.s && !s.done ? `<small>${s.s}</small>` : ''}</span><span class="when">${ymd(s.done || s.d)}<small>${s.done ? '했어요' : dday(s.d, s.k)}</small></span></button>`).join('')}</div>
      <table class="tbl brk2"><tbody><tr><td>혜택금</td><td>${won(got)}</td></tr>${num(c.fee) ? `<tr><td>연회비</td><td class="neg">−${won(num(c.fee))}</td></tr>` : ''}</tbody><tfoot><tr><td>${unpaid ? '예상 남는 돈' : '남은 돈'}</td><td class="${pn(net(c))}">${signedWon(net(c))}</td></tr></tfoot></table>${c.memo ? `<p class="mut sm">${esc(c.memo)}</p>` : ''}` : ''}
    <div class="ibtn"><button class="grow" data-act="cdOpen" data-id="${esc(c.id)}" aria-expanded="${o}">${o ? '접기' : '할 일과 계산'}</button><button data-act="cdEdit" data-id="${esc(c.id)}">고치기</button></div></div>`;
}
function boardBox() {
  const B = board(), have = new Set(B.filter(b => b.owner === 'me').map(b => b.issuer)), rest = ISSUERS.map(i => i[0]).filter(i => !have.has(i));
  const row = b => `<div class="cdrow"><span class="grow"><b>${ownPill(b.owner)}${esc(b.issuer)}</b><small>${b.st === 'ok' ? `${ymd(b.d)}부터 가능했어요` : b.d ? `${ymd(b.d)}부터 다시 가능${b.st === 'use' ? ' (예상)' : ''}` : '다시 가능한 날 미정'}</small></span>${b.st === 'ok' ? `<button class="pri" data-act="cdNew" data-k="${esc(b.issuer)}" data-o="${b.owner}">새 카드 넣기</button>` : pill(b.st === 'use' ? `쓰는 중${b.use > 1 ? ` ${b.use}장` : ''}` : b.d ? dday(b.d) : '쉬는 중', b.st === 'use' ? '' : 'gold')}</div>`;
  return `<div class="card"><h2>카드사별 다시 가능한 날</h2>${B.map(row).join('')}${rest.length ? `<p class="mut sm cdrest">아직 기록이 없는 카드사예요. 누르면 바로 넣을 수 있어요.</p><div class="chips">${rest.map(i => `<button data-act="cdNew" data-k="${i}">${i}</button>`).join('')}</div>` : ''}</div>`;
}
export function render(el) {
  const A = all().filter(c => !finished(c)).sort((a, b) => (nextOf(a)?.d || '9').localeCompare(nextOf(b)?.d || '9')), E = all().filter(finished).sort((a, b) => b.cancelAt.localeCompare(a.cancelAt)), S = summary(), y = today().slice(0, 4);
  el.innerHTML = `<div class="chead"><h1>카드테크</h1><button class="pri" data-act="cdNew">＋ 카드</button></div><div id="cdBody">${!all().length ? `<div class="card empty"><h3>만든 카드를 넣어 보세요</h3><p class="mut">발급일과 혜택금만 넣어도 돼요.<br>혜택금 들어올 날, 해지 가능일,<br>다시 만들 수 있는 날을 챙겨 드려요.</p><button class="pri" data-act="cdNew">＋ 첫 카드 넣기</button></div>` : `
    <div class="card hero sm"><span class="lab">${y}년 카드테크로 번 돈</span><div class="fig num">${won(S.yearNet)}</div><div class="delta">앞으로 받을 혜택금 ${won(S.expect)}<br>연회비를 뺀 금액이에요. 부수입에도 들어가요.</div></div>`}
    ${boardBox()}${A.length ? `<h3 class="isec">진행 중인 카드 <span>${A.length}</span></h3>${A.map(cardBox).join('')}` : ''}
    ${E.length ? `<button class="wide" data-act="cdEnd" aria-expanded="${endOpen}">혜택 받고 해지한 카드 ${E.length}장 ${endOpen ? '접기 ▲' : '보기 ▼'}</button>${endOpen ? E.map(cardBox).join('') : ''}` : ''}
    <p class="mut sm">다시 가능한 날은 해지한 날에 쉬는 기간을 더한 날이에요. 보통 6개월이나 12개월이고 이벤트마다 달라요. 해지하지 않고 안 쓴 기간만 보는 곳도 있으니 새로 만들기 전에 이벤트 안내를 확인해 주세요.</p></div>`;
}
const rerender = () => { const s = $('section[data-v=card]'); if (s) render(s); };
const save = async (c, msg) => { const old = db.get('cards', c.id); await db.put('cards', { ...c, updatedAt: Date.now() }); if (msg) toast(msg, () => old ? db.put('cards', old) : db.del('cards', c.id)); };

/* ---------- 했어요 ---------- */
function stepSheet(id, k) {
  const c = db.get('cards', id), s = c && steps(c).find(s => s.k === k); if (!s) return; const td = today(), p = k.startsWith('pay:') && pays(c).find(p => 'pay:' + p.id === k);
  openSheet(`<h2>${s.t}</h2><p class="mut sm">${esc(nameOf(c))}</p><div class="form">${field('d', p ? '들어온 날' : k === 'cancel' ? '해지한 날' : '다 쓴 날', s.done || (s.d && s.d <= td && k !== 'cancel' ? s.d : td), 'date', `max="${td}"`)}${p ? `<label>실제로 받은 금액(원)<input name="got" data-money inputmode="numeric" value="${(p.paidAt || p.amt) ? Math.round(amtOf(p)).toLocaleString('ko-KR') : ''}"></label>` : ''}</div>
    ${p ? '<p class="mut sm">저장하면 연회비를 뺀 금액이 부수입에 들어가요. 못 받았으면 0을 적어 주세요.</p>' : ''}${k === 'cancel' && !s.done ? `<p class="note evw">${[pays(c).some(p => !p.paidAt) ? '아직 안 들어온 혜택금이 있어요. 먼저 해지하면 못 받을 수 있어요.' : '', c.keepTo && c.keepTo > td ? `해지 가능일(${ymd(c.keepTo)}) 전이에요.` : '', '그 카드사를 아예 떠나는 탈회여야 신규로 보는 곳도 있으니 이벤트 안내를 확인해 주세요.'].filter(Boolean).join(' ')}</p>` : ''}
    <div class="sact">${s.done ? `<button type="button" class="dan" data-act="cdUndo" data-id="${esc(id)}" data-k="${esc(k)}">안 한 것으로</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">${s.b}</button></div>`, async fd => {
    const d = fd.get('d'); if (!d || d > td) return toast('오늘까지의 날짜를 넣어 주세요'); if (c.issuedAt && d < c.issuedAt) return toast('카드 발급일보다 빨라요. 날짜를 확인해 주세요');
    const got = String(fd.get('got') ?? '').trim(); if (p && !got) return toast('받은 금액을 넣어 주세요. 못 받았으면 0이에요');
    closeSheet(); await save(p ? { ...c, pays: pays(c).map(x => x.id === p.id ? { ...x, paidAt: d, got: num(got) } : x) } : { ...c, [k === 'cancel' ? 'cancelAt' : 'spentAt']: d }, p ? '기록했어요. 부수입에도 들어가요' : k === 'cancel' ? '해지했어요. 다시 가능한 날을 계산했어요' : '기록했어요');
  });
}

/* ---------- 넣기·고치기 ---------- */
const payRow = p => `<div class="form cdpay" data-pid="${esc(p.id)}">${p.paidAt ? '<small class="pos">받은 혜택금이에요</small>' : ''}<label>${p.paidAt ? '받은 금액(원)' : '혜택금액(원)'}<input data-pamt data-money inputmode="numeric" placeholder="150,000" value="${amtOf(p) || p.paidAt ? Math.round(amtOf(p)).toLocaleString('ko-KR') : ''}"></label><label>${p.paidAt ? '들어온 날' : '혜택금 들어올 날'}<input data-pd type="date" value="${esc(p.paidAt || p.d || '')}"></label></div>`;
function editSheet(id, pre) {
  const o = id && db.get('cards', id), c = o || { id: uid(), issuedAt: today(), gap: '6', pays: [], createdAt: Date.now(), ...pre }, P = pays(c).length ? pays(c) : [{ id: uid() }];
  openSheet(`<h2>${o ? '카드 고치기' : '카드 넣기'}</h2><div class="form">
      <label>카드사<input name="issuer" list="cdIssuers" value="${esc(c.issuer || '')}" maxlength="20" placeholder="예: 신한카드"></label><datalist id="cdIssuers">${ISSUERS.map(i => `<option value="${i[0]}">`).join('')}</datalist>
      ${field('name', '카드 이름(비워도 돼요)', c.name, 'text', 'maxlength="40"')}${select('owner', '누구 카드', ownOf(c), OWNERS)}${field('issuedAt', '카드 발급일', c.issuedAt, 'date')}</div>
    <h3 class="isec">혜택금</h3><div id="cdPays">${P.map(payRow).join('')}</div><button type="button" class="txt" data-cdadd>＋ 나눠서 또 들어와요</button>
    <h3 class="isec">해지와 재발급</h3><div class="form">${field('keepTo', '해지 가능일', c.keepTo, 'date')}</div><div class="chips cdkeep"><span class="mut sm">발급일부터</span>${[3, 6, 12].map(n => `<button type="button" data-cdkeep="${n}">${n}개월</button>`).join('')}</div>
    <div class="form">${select('gap', '다시 가능한 날', String(c.gap || 6), GAPS)}<div id="cdRe">${field('reDate', '다시 가능한 날 고르기', c.reDate, 'date')}</div></div><div class="prev" id="cdPrev"></div>
    <details class="rno"${c.spend || c.fee || c.spendBy ? ' open' : ''}><summary>사용 조건·연회비·메모</summary><div class="form">${moneyIn('spend', '써야 할 금액(원)', num(c.spend), '100,000')}${field('spendBy', '언제까지 써야 해요', c.spendBy, 'date')}${moneyIn('fee', '연회비(원)', num(c.fee), '0')}${field('via', '신청한 곳', c.via, 'text', 'maxlength="20" placeholder="예: 토스, 네이버페이"')}${o ? field('cancelAt', '해지한 날', c.cancelAt, 'date', `max="${today()}"`) : ''}${field('memo', '메모', c.memo, 'text', 'maxlength="200"')}</div></details>
    ${sheetActions(!!o, 'cdDel', c.id)}`, async () => {
    const n = read(), td = today(); if (!n.issuer) return toast('카드사를 넣어 주세요'); if (!n.issuedAt) return toast('카드 발급일을 넣어 주세요');
    if (n.cancelAt && (n.cancelAt > td || n.cancelAt < n.issuedAt)) return toast('해지한 날을 확인해 주세요');
    if (n.pays.some(p => p.paidAt && p.paidAt > td)) return toast('혜택금이 들어온 날은 오늘까지만 적을 수 있어요');
    if (['keepTo', 'spendBy'].some(k => n[k] && n[k] < n.issuedAt) || n.pays.some(p => p.d && p.d < n.issuedAt)) return toast('카드 발급일보다 빠른 날짜가 있어요');
    if (n.gap === 'man' && !n.reDate) return toast('다시 가능한 날을 골라 주세요');
    closeSheet(); await save(n, '저장했어요'); rerender();
  });
  const f = $('#sForm'), v = k => String(f.elements[k]?.value ?? '').trim();
  function read() {
    const n = { ...c }; for (const k of ['name', 'owner', 'issuedAt', 'keepTo', 'gap', 'reDate', 'spendBy', 'via', 'memo']) n[k] = v(k); if (o) n.cancelAt = v('cancelAt');
    n.issuer = v('issuer') && issuerOf(v('issuer')); n.spend = num(v('spend')); n.fee = num(v('fee')); if (n.gap !== 'man') n.reDate = '';
    n.pays = [...f.querySelectorAll('.cdpay')].map(r => { const old = P.find(p => p.id === r.dataset.pid) || { id: r.dataset.pid }, a = r.querySelector('[data-pamt]').value.trim(), d = r.querySelector('[data-pd]').value; return old.paidAt ? { ...old, got: num(a), paidAt: d || old.paidAt } : a || d ? { ...old, amt: num(a), d } : null; }).filter(Boolean);
    return n;
  }
  const draw = () => { const n = read(), k = keepOf(n), r = redoOf(n); $('#cdRe').hidden = n.gap !== 'man'; $('#cdPrev').innerHTML = r ? `<b>${ymd(r)}</b>부터 다시 만들 수 있어요.${n.cancelAt || n.gap === 'man' ? '' : ` ${ymd(k < today() ? today() : k)}에 해지한다고 보고 계산했어요.`}` : '혜택금 들어올 날이나 해지 가능일을 넣으면 다시 만들 수 있는 날이 나와요.'; };
  f.oninput = f.onchange = draw; draw();
  f.onclick = ev => {
    if (ev.target.closest('[data-cdadd]')) { const d = [...f.querySelectorAll('[data-pd]')].pop()?.value; $('#cdPays').insertAdjacentHTML('beforeend', payRow({ id: uid(), d: d ? plusMonths(d, 1) : '' })); draw(); }
    const k = ev.target.closest('[data-cdkeep]'); if (k) { if (!v('issuedAt')) return toast('카드 발급일을 먼저 넣어 주세요'); f.elements.keepTo.value = plusMonths(v('issuedAt'), +k.dataset.cdkeep); draw(); }
  };
}

document.addEventListener('click', async ev => {
  const b = ev.target.closest('[data-act^=cd]'); if (!b) return; const { act: a, id, k } = b.dataset;
  if (a === 'cdNew') editSheet(null, { ...(k && { issuer: k }), ...(b.dataset.o && { owner: b.dataset.o }) });
  else if (a === 'cdEdit') editSheet(id);
  else if (a === 'cdOpen') { open.has(id) ? open.delete(id) : open.add(id); rerender(); }
  else if (a === 'cdEnd') { endOpen = !endOpen; rerender(); }
  else if (a === 'cdStep') stepSheet(id, k);
  else if (a === 'cdUndo') { const c = { ...db.get('cards', id) }; if (k === 'cancel') c.cancelAt = ''; else if (k === 'spend') c.spentAt = ''; else c.pays = pays(c).map(p => { if ('pay:' + p.id !== k) return p; const { paidAt, got, ...r } = p; return r; }); closeSheet(); await save(c, '안 한 것으로 바꿨어요'); }
  else if (a === 'cdDel') confirmTwice(b, async () => {
    closeSheet(); const S = db.all('solEntries').filter(s => s.auto === 'card' && !s.edited && s.id.startsWith(`card-${id}-`)), old = await db.del('cards', id); for (const s of S) await db.del('solEntries', s.id);
    toast('삭제했어요', async () => { await db.put('cards', old); for (const s of S) await db.put('solEntries', s); });
  });
});
