// 기록 창 (가계부·부수입 함께 씀): 「＋ 기록」을 누르면 앱 안에서 바로
//   📷 캡처 사진 → ✂ 필요한 부분만 자르기 → 글자 읽기(기기 안, 무료) → 정리된 내용 확인·고치기 → ✓ 넣기
//   🎤 말하기 → 받아 적은 글 확인 → 정리 → ✓ 넣기
//   ✏️ 직접 적기 / 글·카드 문자 붙여넣기
// 다른 웹페이지로 가거나 복사·붙여넣기를 오갈 필요가 없어요. 유료 AI·API 키를 쓰지 않아요.
import { esc, num, today } from './util.js?v=202612250630';
import { $, toast, openSheet, closeSheet } from './ui.js?v=202612250630';
import * as qk from './quick.js?v=202612250630';
import * as cc from './claudecap.js?v=202612250630';

/* cfg = {
     title, hint,
     cats(kind) → 분류 목록, icon(cat) → 이모지, guess(text, kind) → 분류,
     kinds → [[값, 이름]] (안 주면 지출·수입), kind(text, kind) → 글을 보고 구분 고치기,
     cost(text, kind) → 넣을 필요가 없는 '쓴 돈'이면 true (체크를 끈 채로 보여 줘요),
     extra(row, i) → 줄마다 더 넣을 칸 html (예: 개인/공동, 누구),
     dup(row) → 이미 있는 기록이면 true,
     save(list) → 저장 (list: [{date, kind, cat, amount, memo, get(name)}]) → 되돌리기 함수,
     manual() → 「직접 적기」 창 } */
let cfg = null, rec = null;

/** 기록 창 열기 */
export function open(c) {
  cfg = c;
  openSheet(`<h2>${esc(c.title || '기록하기')}</h2>
    <div class="capgrid">
      ${cc.on() && c.k ? `<a class="captile big" data-act="close" href="${cc.pageUrl(c.k)}" target="_blank" rel="noopener"><span class="ci">📷</span><b>캡처를 Claude로 읽기</b><small>읽고 나면 이 앱의 확인 화면으로 돌아와요</small></a>`
        : '<label class="captile big"><input type="file" id="capPics" accept="image/*" multiple hidden><span class="ci">📷</span><b>캡처 사진 올리기</b><small>결제·은행·판매 화면, 카드 문자 캡처</small></label>'}
      <button type="button" class="captile" data-act="capMic"><span class="ci">🎤</span><b>말로 하기</b><small>“점심 김밥 4500원”</small></button>
      <button type="button" class="captile" data-act="capManual"><span class="ci">✏️</span><b>직접 적기</b><small>칸에 하나씩</small></button>
    </div>
    <div class="qrow"><input id="capIn" name="capIn" autocomplete="off" enterkeyhint="done" placeholder="${esc(c.hint || '예) 점심 김밥 4500, 어제 관리비 23만')}"><button class="pri">정리</button></div>
    <p class="mut sm">카드 문자·은행 알림을 복사했다면 위 칸을 길게 눌러 붙여 넣고 「정리」를 누르세요.${cc.on() ? '' : ' 사진은 이 기기 안에서만 읽어요.'}</p>`,
    fd => { const t = String(fd.get('capIn') || ''); if (!t.trim()) return $('#capIn')?.focus(); review(qk.parseText(t), 'text'); });
  setTimeout(() => document.activeElement?.blur?.(), 90);
}

/* ---------- 📷 사진 → ✂ 자르기 ---------- */
/** 사진마다 필요한 부분만 고르게 한 뒤 읽어요 */
export function pics(c, files) {
  if (c) cfg = c; files = [...files].filter(f => f && f.size); if (!files.length) return;
  const parts = []; let k = 0, url = '';
  const show = () => {
    if (url) URL.revokeObjectURL(url); url = URL.createObjectURL(files[k]);
    const last = k === files.length - 1;
    openSheet(`<h2>✂ 읽을 부분 고르기${files.length > 1 ? ` <small class="mut">${k + 1} / ${files.length}장</small>` : ''}</h2>
      <p class="mut sm">필요한 부분을 <b>손가락으로 네모 그리듯 끌면</b> 그 부분만 읽어요. 그냥 「읽기」를 누르면 사진 전체를 읽어요.</p>
      <div class="crop" id="cpWrap"><img id="cpImg" src="${url}" alt="올린 사진" draggable="false"><div class="cpbox" id="cpBox" hidden></div></div>
      <div class="sact"><button type="button" data-act="close">취소</button><button type="button" id="cpReset" hidden>↺ 전체</button>${files.length > 1 && !last ? '<button type="button" id="cpAll">나머지 전체</button>' : ''}<button class="pri" id="cpGo">${last ? '✓ 읽기' : '다음 사진 ›'}</button></div>`,
      async () => {
        parts.push(await cut(files[k], box())); k++;
        if (k < files.length) show(); else { URL.revokeObjectURL(url); read(parts); }
      });
    const wrap = $('#cpWrap'), img = $('#cpImg'), bx = $('#cpBox'); let r = null, st = null;
    const box = () => { if (!r || r.w < 16 || r.h < 16) return null; const s = img.naturalWidth / img.clientWidth; return { x: r.x * s, y: r.y * s, w: r.w * s, h: r.h * s }; };
    const pt = e => { const b = img.getBoundingClientRect(); return { x: Math.min(Math.max(e.clientX - b.left, 0), b.width), y: Math.min(Math.max(e.clientY - b.top, 0), b.height) }; };
    const paint = () => { bx.hidden = !r; $('#cpReset').hidden = !r; if (!r) return; Object.assign(bx.style, { left: img.offsetLeft + r.x + 'px', top: img.offsetTop + r.y + 'px', width: r.w + 'px', height: r.h + 'px' }); $('#cpGo').textContent = (k === files.length - 1 ? '✓ 읽기' : '다음 사진 ›'); };
    wrap.addEventListener('pointerdown', e => { e.preventDefault(); wrap.setPointerCapture(e.pointerId); st = pt(e); r = { x: st.x, y: st.y, w: 0, h: 0 }; paint(); });
    wrap.addEventListener('pointermove', e => { if (!st) return; const p = pt(e); r = { x: Math.min(st.x, p.x), y: Math.min(st.y, p.y), w: Math.abs(p.x - st.x), h: Math.abs(p.y - st.y) }; paint(); });
    const end = () => { if (!st) return; st = null; if (r && (r.w < 16 || r.h < 16)) r = null; paint(); };
    wrap.addEventListener('pointerup', end); wrap.addEventListener('pointercancel', end);
    $('#cpReset').onclick = () => { r = null; paint(); $('#cpGo').textContent = k === files.length - 1 ? '✓ 읽기' : '다음 사진 ›'; };
    const all = $('#cpAll'); if (all) all.onclick = async () => { parts.push(await cut(files[k], box())); parts.push(...files.slice(k + 1)); URL.revokeObjectURL(url); read(parts); };
  };
  show();
}
/** 고른 네모만 잘라 새 그림으로 */
async function cut(file, b) {
  if (!b) return file;
  try {
    const bm = await createImageBitmap(file), c = document.createElement('canvas');
    c.width = Math.round(b.w); c.height = Math.round(b.h);
    c.getContext('2d').drawImage(bm, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height); bm.close?.();
    return await new Promise(ok => c.toBlob(x => ok(x || file), 'image/png'));
  } catch { return file; }
}
let thumbs = [];
async function read(parts) {
  thumbs.forEach(u => URL.revokeObjectURL(u)); thumbs = parts.map(p => URL.createObjectURL(p));
  openSheet(`<h2>📷 사진 읽는 중</h2><p class="sm" id="qSt">준비 중…</p><div class="qbar"><i></i></div><p class="mut sm">사진은 이 기기 안에서만 읽고 어디에도 보내지 않아요.</p><div class="sact"><button type="button" data-act="close">취소</button></div>`);
  try { const found = await qk.readImages(parts, t => { const e = $('#qSt'); if (e) e.textContent = t; }); if ($('#sheet').hidden) return; review(found, 'pic'); }
  catch (e) { console.error(e); closeSheet(); toast('사진을 읽지 못했어요. 인터넷 연결을 확인해 주세요'); }
}

/* ---------- 🎤 말하기: 받아 적은 글을 보고 고친 뒤 정리 ---------- */
export function mic(c) {
  if (c) cfg = c;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  openSheet(`<h2>🎤 말로 기록하기</h2>
    <p class="mut sm">${SR ? '말이 끝나면 아래 글을 확인하고 「정리」를 누르세요. 여러 건도 한 번에 말해도 돼요.' : '이 브라우저는 바로 받아쓰기가 안 돼요. 아래 칸을 누르고 <b>키보드의 🎤 버튼</b>으로 말해 주세요.'}</p>
    ${SR ? '<button type="button" class="micbig on" id="capMicBtn" aria-label="말하기 멈추기/다시">🎤<span>듣고 있어요…</span></button>' : ''}
    <textarea name="said" id="capSaid" rows="3" placeholder="예) 점심 김밥 4500원, 어제 관리비 23만원 공동"></textarea>
    <div class="sact"><button type="button" data-act="close">취소</button><button class="pri">정리</button></div>`,
    fd => { stop(); const t = String(fd.get('said') || ''); if (!t.trim()) return toast('말한 내용이 없어요'); review(qk.parseText(t), 'text'); });
  if (!SR) return setTimeout(() => $('#capSaid')?.focus(), 80);
  setTimeout(() => document.activeElement?.blur?.(), 90);
  const btn = $('#capMicBtn'), set = on => { if (!btn.isConnected) return; btn.classList.toggle('on', on); btn.querySelector('span').textContent = on ? '듣고 있어요… (누르면 멈춰요)' : '눌러서 다시 말하기'; };
  const start = () => {
    const r = new SR(), before = $('#capSaid').value.trim(); rec = r; r.lang = 'ko-KR'; r.interimResults = true; r.continuous = true;
    r.onresult = e => { const s = [...e.results].map(x => x[0].transcript).join(' '); const t = $('#capSaid'); if (t) t.value = (before ? before + ', ' : '') + s; };
    r.onerror = e => toast(e.error === 'not-allowed' ? '마이크 권한을 허용해 주세요' : e.error === 'no-speech' ? '말소리가 들리지 않았어요' : '말하기가 멈췄어요');
    r.onend = () => { if (rec === r) rec = null; set(false); };
    try { r.start(); set(true); } catch { rec = null; set(false); }
  };
  btn.onclick = () => rec ? stop() : start();
  start();
}
function stop() { try { rec?.stop(); } catch { } rec = null; }

/* ---------- 정리된 내용 확인 → ✓ 넣기 ---------- */
export function review(found, src, c) {
  if (c) cfg = c; stop();
  if (!found.length) { toast(src === 'pic' ? '사진에서 금액을 찾지 못했어요. 금액 부분을 크게 잘라 다시 해 보거나 글로 적어 주세요' : '금액을 찾지 못했어요. 예) 김밥 4500'); if (src === 'pic') open(cfg); return; }
  const rows = found.map(o => { const t = o.memo + ' ' + (o.raw || ''), kind = o.ai && !cfg.cost ? o.kind : cfg.kind ? cfg.kind(t, o.kind) : o.kind, cost = !!cfg.cost && (o.ai ? o.kind === 'out' : cfg.cost(t, o.kind)), cat = o.ai && cfg.cats(kind).includes(o.cat) && !/^기타/.test(o.cat) ? o.cat : cfg.guess(t, kind); const r = { ...o, kind, cat, cost }; r.dup = !!cfg.dup?.(r); return r; });
  const kinds = cfg.kinds || [['out', '지출'], ['in', '수입']], isK = k => kinds.some(x => x[0] === k);
  const opts = sel => kinds.map(([k, t]) => `<optgroup label="${t}">${cfg.cats(k).map(x => `<option value="${k}:${esc(x)}"${sel === k + ':' + x ? ' selected' : ''}>${cfg.icon?.(x) || '🏷'} ${esc(x)}</option>`).join('')}</optgroup>`).join('');
  const pics = src === 'pic' && thumbs.length ? `<div class="capthumbs">${thumbs.map((u, i) => `<img src="${u}" alt="읽은 사진 ${i + 1}">`).join('')}</div>` : '';
  openSheet(`<h2>${rows.length}건을 정리했어요</h2>${pics}<p class="mut sm">틀린 곳만 눌러 고치고 「넣기」를 누르세요. 체크를 끄면 빠져요.</p>
    <div class="qlist">${rows.map((r, i) => `<div class="qr${r.dup || r.cost ? ' dup' : ''}"><input type="checkbox" name="on${i}" aria-label="${i + 1}번 넣기" ${r.dup || r.cost ? '' : 'checked'}>
      <div class="qf">${kinds.length > 1 ? `<div class="seg sm" role="group">${kinds.map(([k, t]) => `<button type="button" data-qk="${i}:${k}" aria-pressed="${r.kind === k}">${t}</button>`).join('')}</div>` : ''}
        <input name="memo${i}" value="${esc(r.memo)}" placeholder="내용 (어디서·무엇)" aria-label="내용">
        <div class="qm"><input name="amt${i}" data-money inputmode="numeric" value="${r.amount.toLocaleString('ko-KR')}" aria-label="금액"><input type="date" name="date${i}" value="${r.date}" aria-label="날짜"><select name="cat${i}" aria-label="분류">${opts(r.kind + ':' + r.cat)}</select>${cfg.extra ? cfg.extra(r, i) : ''}</div>
        ${r.cost ? '<small class="warn">사거나 낸 돈 같아서 뺐어요 (번 돈이면 체크)</small>' : r.dup ? '<small class="warn">⚠ 같은 날 같은 금액 기록이 이미 있어요 (그래도 넣으려면 체크)</small>' : ''}</div></div>`).join('')}</div>
    <div class="sact"><button type="button" data-act="close">취소</button><button class="pri" id="qGo">✓ 넣기</button></div>`,
    async fd => {
      const list = [];
      for (let i = 0; i < rows.length; i++) {
        if (!fd.get('on' + i)) continue; const amt = Math.abs(num(fd.get('amt' + i))); if (!amt) continue;
        const [k, ...cc] = String(fd.get('cat' + i)).split(':');
        list.push({ date: fd.get('date' + i) || today(), kind: isK(k) ? k : kinds[0][0], cat: cc.join(':'), amount: amt, memo: String(fd.get('memo' + i) || '').trim(), get: n => fd.get(n + i) });
      }
      if (!list.length) return toast('넣을 기록이 없어요');
      closeSheet(); const undo = await cfg.save(list);
      toast(`${list.length}건 넣었어요`, undo);
    });
  setTimeout(() => document.activeElement?.blur?.(), 90);
  const f = $('#sForm'), cnt = () => { const n2 = rows.filter((_, i) => f['on' + i]?.checked).length; $('#qGo').textContent = `✓ ${n2}건 넣기`; };
  // 지출/수입 바꾸면 분류도 그쪽 첫 분류(또는 추측)로
  f.onclick = e => {
    const b = e.target.closest('[data-qk]'); if (!b) return; const [i, k] = b.dataset.qk.split(':');
    b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
    const s = f['cat' + i], cur = s.value.split(':'); if (cur[0] === k) return;
    const g = cfg.guess(rows[i].memo + ' ' + (rows[i].raw || ''), k); s.value = `${k}:${g}`; if (!s.value) s.value = `${k}:${cfg.cats(k)[0]}`;
  };
  // 분류를 지출↔수입으로 고르면 버튼도 맞춰요
  f.onchange = e => { cnt(); const m = e.target.name?.match(/^cat(\d+)$/); if (!m) return; const k = e.target.value.split(':')[0]; f.querySelectorAll(`[data-qk^="${m[1]}:"]`).forEach(x => x.setAttribute('aria-pressed', x.dataset.qk.endsWith(':' + k))); };
  cnt();
}

/** Claude가 읽어 보낸 값({d 날짜, k in|out, a 금액, m 내용, c 분류}) → 확인 화면 */
export function takeClaude(c, items) {
  const rows = items.map(o => ({ date: /^20\d\d-\d\d-\d\d$/.test(o.d) ? o.d : today(), kind: o.k === 'in' ? 'in' : 'out', amount: Math.abs(Math.round(+o.a || 0)), memo: String(o.m || '').slice(0, 60), cat: String(o.c || ''), raw: '', ai: true })).filter(r => r.amount);
  if (!rows.length) return toast('넣을 내용이 없어요. 캡처를 다시 읽어 주세요');
  review(rows, 'claude', c);
}

/* ---------- 버튼 연결 ---------- */
document.addEventListener('change', e => { if (e.target.id !== 'capPics') return; const f = [...e.target.files]; e.target.value = ''; pics(null, f); });
document.addEventListener('click', e => {
  if (e.target.closest('[data-act=close]')) stop();
  const b = e.target.closest('[data-act=capMic],[data-act=capManual]'); if (!b || !cfg) return;
  if (b.dataset.act === 'capMic') mic(); else { closeSheet(); cfg.manual?.(); }
});
