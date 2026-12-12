// AI 가계부 (Gemini): 캡처·메모·말로 수입/지출을 자동으로 적고, 가계부에게 물어보기.
// 쏠쏠 AI(Claude)에 있던 기능을 그대로 옮겼어요: 사진 여러 장(묶음 처리), 크게 보기·자르기, 말하기, 말로 고치기, 항목 고치기, 묻기 대화.
import * as db from './db.js?v=202612122355';
import { esc, uid, today, won, addMonths } from './util.js?v=202612122355';
import { toast } from './ui.js?v=202612122355';
import * as gem from './gem.js?v=202612122355';
import { IN, OUT, rows } from './book.js?v=202612122355';

const g = id => document.getElementById(id);
const IMG_BATCH = 6;
const kindOf = c => c.kind === 'in' ? 'in' : 'out';
const fixCat = (k, c) => (k === 'in' ? IN : OUT).includes(c) ? c : (k === 'in' ? '기타 수입' : '기타 지출');
const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
const chunks = (a, n) => { const r = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); return r; };
const fmt = t => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');

let images = [], cands = [], chat = [], cImgs = [], busy = false, chatBusy = false, built = false;
try { chat = JSON.parse(localStorage.getItem('bookChat') || '[]'); } catch { chat = []; }
const saveChat = () => { try { localStorage.setItem('bookChat', JSON.stringify(chat.slice(-40))); } catch { } };

async function shrink(blob, max = 1600) {
  try {
    const bm = await createImageBitmap(blob), s = Math.min(1, max / Math.max(bm.width, bm.height)), c = document.createElement('canvas');
    c.width = Math.round(bm.width * s); c.height = Math.round(bm.height * s); c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close?.();
    return await new Promise(r => c.toBlob(b => r(b || blob), 'image/jpeg', .85));
  } catch { return blob; }
}
async function shrinkAll(list, st) { const out = []; for (let i = 0; i < list.length; i++) { if (st && list.length > 4) st.textContent = `사진 준비 중… ${i + 1} / ${list.length}`; out.push(await shrink(list[i].blob)); } return out; }
const ledger = () => db.all('book');
const isDup = c => ledger().some(e => e.date === c.date && kindOf(e) === kindOf(c) && Math.abs(+e.amount) === Math.abs(+c.amount));

/* ---------- 화면 만들기 (한 번만) ---------- */
function build() {
  if (built) return; built = true;
  document.body.insertAdjacentHTML('beforeend', `
<div class="aip" id="bai" hidden role="dialog" aria-modal="true" aria-label="AI 가계부">
  <div class="aihead"><div><b>✨ AI 가계부</b><small id="baiModel">Gemini</small></div><button type="button" id="baiKeyBtn" class="txt">키 설정</button><button type="button" id="baiX" class="x" aria-label="닫기">✕</button></div>
  <div class="seg" id="baiTabs"><button type="button" data-tab="rec">📷 기록하기</button><button type="button" data-tab="ask">💬 가계부에게 묻기</button></div>
  <div class="aibody">
    <div id="baiKey" hidden>
      <h2>처음 한 번만: Gemini 키 넣기 <span class="pill w">무료</span></h2>
      <ol class="steps">
        <li>아래 노란 버튼 <b>「키 만들러 가기」</b>를 눌러요. 구글 AI 스튜디오가 열려요.</li>
        <li>구글 계정으로 로그인해요. 처음이면 약관 화면에서 체크하고 <b>「계속」</b>(Continue)을 눌러요.</li>
        <li>오른쪽 위 <b>「API 키 만들기」</b>(Create API key)를 눌러요. 프로젝트를 고르라고 나오면 그냥 맨 위 것을 고르고 <b>「키 만들기」</b>를 눌러요.</li>
        <li><b>AIza…</b>로 시작하는 긴 글자가 나오면 옆의 <b>복사</b> 버튼(네모 두 개 모양)을 눌러요.</li>
        <li>굴려굴려로 돌아와서 아래 칸을 <b>길게 눌러 「붙여넣기」</b> → <b>「저장하고 확인」</b>을 누르면 끝!</li>
      </ol>
      <a class="btn pri wide" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">키 만들러 가기 ↗</a>
      <label class="kin">Gemini 키<input id="baiKeyIn" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="AIza로 시작하는 글자 붙여넣기"></label>
      <div class="row"><button type="button" class="pri" id="baiKeySave">저장하고 확인</button><button type="button" id="baiKeyDel">키 지우기</button></div>
      <p id="baiKeyNote" class="sm"></p>
      <p class="mut sm">· 키는 <b>이 폰(브라우저)에만</b> 저장돼요. 태블릿에서도 쓰려면 거기서 한 번 더 넣어 주세요.<br>· 카드(결제 정보)를 등록하지 않으면 <b>요금은 나오지 않아요.</b> 하루에 쓸 수 있는 양이 정해져 있어서, 다 쓰면 다음 날 다시 돼요.<br>· 무료 버전은 구글이 보낸 내용을 서비스 개선에 쓸 수 있어요. 주민번호·카드번호 전체가 보이는 화면은 「자르기」로 가리고 올려 주세요.<br>· 키는 비밀번호처럼 남에게 보여 주지 마세요.</p>
    </div>
    <div id="baiRec" hidden>
      <label class="kin">메모 (선택)<textarea id="baiMemo" rows="3" placeholder="예) 어제 점심 김밥 4,500원, 오늘 관리비 23만원 냈어"></textarea></label>
      <div class="row"><button type="button" class="mic" id="baiMic">🎤 말하기</button><label class="btn file">📷 캡처 올리기<input type="file" id="baiFile" accept="image/*" multiple hidden></label></div>
      <div class="thumbs big" id="baiThumbs"></div>
      <button type="button" class="pri wide" id="baiGo">✨ AI로 정리하기</button>
      <p id="baiSt" class="mut sm">카드 결제 알림, 은행 거래내역, 영수증, 배달앱 주문 화면을 올리면 날짜·금액·분류를 알아서 적어 줘요. 사진은 몇 장이든 괜찮아요.</p>
      <div id="baiCands" class="cands"></div>
      <div id="baiFix" class="fixbox" hidden><b>말로 고치기</b><small class="mut">예) "2번은 카페로 바꾸고, 3번은 빼 줘", "전부 어제 날짜로"</small>
        <textarea id="baiInstr" rows="2" placeholder="고칠 내용을 적거나 말하기"></textarea>
        <div class="row"><button type="button" class="mic" id="baiMicFix">🎤 말하기</button><button type="button" id="baiApply">이대로 고치기</button></div><p id="baiFixNote" class="mut sm"></p></div>
      <div id="baiAct" class="row" hidden><button type="button" id="baiAddM">+ 직접 추가</button><button type="button" id="baiClr">모두 지우기</button><button type="button" class="pri" id="baiSave">✓ 저장</button></div>
    </div>
    <div id="baiAsk" hidden>
      <div id="baiMsgs" class="msgs"></div>
      <div class="chips" id="baiSugg"><button type="button">이번 달 어디에 제일 많이 썼어?</button><button type="button">지난달보다 늘어난 지출은 뭐야?</button><button type="button">이번 달 아낄 수 있는 곳 3가지 알려줘</button><button type="button">올해 저축률은 몇 %야?</button></div>
      <div class="thumbs" id="baiCThumbs"></div>
      <div class="composer"><textarea id="baiIn" rows="2" placeholder="가계부에게 물어보세요 (캡처를 같이 올려도 돼요)"></textarea>
        <div class="row"><label class="btn file" aria-label="캡처 첨부">📷<input type="file" id="baiCFile" accept="image/*" multiple hidden></label><button type="button" class="mic" id="baiCMic">🎤</button><button type="button" class="txt" id="baiClear">대화 지우기</button><button type="button" class="pri" id="baiSend">보내기</button></div></div>
    </div>
  </div>
</div>
<div class="viewer" id="bv" hidden role="dialog" aria-modal="true" aria-label="첨부한 캡처 보기">
  <div class="vtop"><span id="bvCount">1 / 1</span><button type="button" id="bvClose" aria-label="닫기">✕</button></div>
  <div class="vtrack" id="bvTrack"></div><div class="vdots" id="bvDots"></div>
  <p class="vhint" id="bvHint">옆으로 밀어 다른 사진 보기 · 사진을 누르면 확대</p>
  <div class="vbar"><button type="button" class="nav2" id="bvPrev" aria-label="이전 사진">‹</button><button type="button" id="bvDel">빼기</button><button type="button" class="pri" id="bvCrop">자르기</button><button type="button" class="nav2" id="bvNext" aria-label="다음 사진">›</button></div>
</div>
<div class="crop" id="bc" hidden role="dialog" aria-modal="true" aria-label="사진 자르기">
  <div class="ctop"><button type="button" id="bcCancel">취소</button><b>자르기</b><button type="button" class="pri" id="bcDone">완료</button></div>
  <div class="csteps"><span id="bcs1" class="on">① 남길 부분을 손가락으로 끌어 정하기</span><span id="bcs2">② 노란 버튼 눌러 확정</span></div>
  <div class="cmid"><div class="stage" id="bcStage"><img id="bcImg" alt="자를 사진" draggable="false"><div class="cbox" id="bcBox"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div></div>
  <div class="row"><button type="button" id="bcAll">전체 선택</button><button type="button" id="bcReset" hidden>원본으로</button><button type="button" class="pri" id="bcApply">✓ 자르지 않고 그대로 두기</button></div>
</div>`);
  wire();
}

/* ---------- 열기/닫기 ---------- */
let tab = 'rec';
export function open(t = 'rec') { build(); tab = t; g('bai').hidden = false; document.body.style.overflow = 'hidden'; show(); }
export function openKey() { open('key'); }
function close() { stopMic(); g('bai').hidden = true; document.body.style.overflow = ''; }
function show() {
  const key = gem.getKey(), t = !key || tab === 'key' ? 'key' : tab;
  g('baiKey').hidden = t !== 'key'; g('baiRec').hidden = t !== 'rec'; g('baiAsk').hidden = t !== 'ask';
  g('baiTabs').hidden = t === 'key'; g('baiKeyBtn').hidden = t === 'key' || !key;
  g('baiTabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tab === t));
  g('baiModel').textContent = 'Gemini' + (gem.model() ? ' · ' + gem.model().replace('gemini-', '') : '');
  if (t === 'key') { g('baiKeyIn').value = ''; g('baiKeyIn').placeholder = key ? '저장된 키가 있어요 (바꾸려면 새 키 붙여넣기)' : 'AIza로 시작하는 글자 붙여넣기'; g('baiKeyDel').hidden = !key; }
  if (t === 'ask') renderChat();
  if (t === 'rec') { renderThumbs(); renderCands(); }
}

/* ---------- 키 ---------- */
async function keySave() {
  const v = g('baiKeyIn').value.replace(/\s+/g, ''), note = g('baiKeyNote');
  if (!v) { if (gem.getKey()) { tab = 'rec'; return show(); } note.textContent = '키를 붙여 넣어 주세요.'; return; }
  if (!/^[A-Za-z0-9_\-]{20,}$/.test(v)) { note.innerHTML = '<span class="neg">키 모양이 아니에요. AIza로 시작하는 글자 전체를 복사해 주세요.</span>'; return; }
  const old = gem.getKey(); gem.setKey(v); note.textContent = '확인하는 중…'; g('baiKeySave').disabled = true;
  try { await gem.gen('다음 JSON을 그대로 출력: {"ok":true}'); note.innerHTML = '<span class="pos">✓ 연결됐어요! 이제 캡처를 올려 보세요.</span>'; toast('Gemini 연결 완료'); setTimeout(() => { tab = 'rec'; show(); }, 900); }
  catch (e) { if (e.code === 'bad_key') gem.setKey(old); note.innerHTML = `<span class="neg">${esc(e.message)}</span>`; if (e.code !== 'bad_key') setTimeout(() => { tab = 'rec'; show(); }, 2500); }
  finally { g('baiKeySave').disabled = false; }
}

/* ---------- 사진 ---------- */
function renderThumbs() {
  g('baiThumbs').innerHTML = images.map((f, i) => `<span><img src="${f.url}" data-i="${i}" tabindex="0" alt="첨부 ${i + 1}, 눌러서 크게 보기"><em>${f.orig ? '잘림 ✓' : (i + 1) + '/' + images.length}</em><button type="button" data-i="${i}" aria-label="첨부 빼기">×</button></span>`).join('');
  if (!g('bv').hidden) buildViewer(Math.min(vIdx, images.length - 1));
}
let vIdx = 0;
function buildViewer(i) {
  const tr = g('bvTrack'); if (!images.length) return closeViewer();
  tr.classList.remove('zoom'); tr.innerHTML = images.map((f, k) => `<div class="vslide"><img src="${f.url}" alt="첨부 ${k + 1}" draggable="false"></div>`).join('');
  g('bvDots').innerHTML = images.length > 1 && images.length <= 30 ? images.map((_, k) => `<i data-k="${k}"></i>`).join('') : '';
  vIdx = Math.max(0, i); requestAnimationFrame(() => { tr.scrollLeft = vIdx * tr.clientWidth; vMark(); });
}
function vMark() {
  const n = images.length; g('bvCount').textContent = (vIdx + 1) + ' / ' + n + (images[vIdx]?.orig ? ' · 잘림' : '');
  g('bvDots').querySelectorAll('i').forEach((d, k) => d.classList.toggle('on', k === vIdx));
  g('bvPrev').disabled = vIdx <= 0; g('bvNext').disabled = vIdx >= n - 1; g('bvCrop').textContent = images[vIdx]?.orig ? '다시 자르기' : '자르기';
}
const openViewer = i => { g('bv').hidden = false; buildViewer(i); };
const closeViewer = () => { g('bv').hidden = true; g('bvTrack').innerHTML = ''; };
function unzoom() { const tr = g('bvTrack'); tr.querySelectorAll('.vslide.z').forEach(s => s.classList.remove('z')); tr.classList.remove('zoom'); g('bvHint').textContent = '옆으로 밀어 다른 사진 보기 · 사진을 누르면 확대'; }
function vGo(k) { unzoom(); const tr = g('bvTrack'); k = Math.max(0, Math.min(images.length - 1, k)); tr.scrollTo({ left: k * tr.clientWidth, behavior: 'smooth' }); }

let cIdx = -1, box = { x: 0, y: 0, w: 1, h: 1 }, drag = null;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const isFull = () => box.x < .005 && box.y < .005 && box.w > .99 && box.h > .99;
function openCrop(i) { const it = images[i]; if (!it) return; cIdx = i; const im = g('bcImg'); im.onload = () => { box = { x: 0, y: 0, w: 1, h: 1 }; drawBox(); cStep(); }; g('bcReset').hidden = !it.orig; im.src = (it.orig || it).url; g('bc').hidden = false; }
const closeCrop = () => { g('bc').hidden = true; cIdx = -1; drag = null; };
function drawBox() { const im = g('bcImg'), W = im.clientWidth, H = im.clientHeight; Object.assign(g('bcBox').style, { left: box.x * W + 'px', top: box.y * H + 'px', width: box.w * W + 'px', height: box.h * H + 'px' }); }
function pt(e) { const r = g('bcImg').getBoundingClientRect(); return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) }; }
function cStep() { const sel = !isFull(); g('bcs1').classList.toggle('on', !sel); g('bcs2').classList.toggle('on', sel); g('bcApply').textContent = sel ? '✓ 이 부분만 남기기' : '✓ 자르지 않고 그대로 두기'; }
async function cApply() {
  const it = images[cIdx]; if (!it) return closeCrop();
  if (isFull()) { closeCrop(); toast('자르지 않았어요'); return; }
  const im = g('bcImg'), nw = im.naturalWidth, nh = im.naturalHeight, sx = Math.round(box.x * nw), sy = Math.round(box.y * nh), sw = Math.max(1, Math.round(box.w * nw)), sh = Math.max(1, Math.round(box.h * nh));
  const c = document.createElement('canvas'); c.width = sw; c.height = sh;
  try { c.getContext('2d').drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh); const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); if (!blob) throw 0; images[cIdx] = { blob, url: URL.createObjectURL(blob), orig: it.orig || it }; renderThumbs(); toast('잘라냈어요'); }
  catch { toast('자르기에 실패했어요'); }
  closeCrop();
}

/* ---------- 음성 입력 (폰의 구글 음성 인식) ---------- */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let rec = null, recBtn = null;
function stopMic() { try { rec?.stop(); } catch { } }
function mic(btn, target) {
  if (!SR) return toast('이 브라우저는 말하기를 지원하지 않아요. 키보드의 🎤 버튼을 써 주세요');
  if (rec) { const same = recBtn === btn; stopMic(); if (same) return; }
  const r = new SR(), el = g(target), base = el.value ? el.value.trimEnd() + ' ' : '', label = btn.textContent;
  r.lang = 'ko-KR'; r.interimResults = true; r.continuous = true;
  r.onresult = e => { let t = ''; for (let i = 0; i < e.results.length; i++) t += e.results[i][0].transcript; el.value = base + t; };
  r.onerror = e => toast(e.error === 'not-allowed' || e.error === 'service-not-allowed' ? '마이크 권한을 허용해 주세요 (주소창 왼쪽 자물쇠 → 권한)' : e.error === 'no-speech' ? '말소리가 들리지 않았어요' : '말하기가 멈췄어요');
  r.onend = () => { if (rec === r) { rec = null; recBtn = null; } btn.textContent = label; btn.classList.remove('on'); };
  try { r.start(); rec = r; recBtn = btn; btn.textContent = '■ 그만'; btn.classList.add('on'); } catch { toast('말하기를 시작할 수 없어요'); }
}

/* ---------- 정리하기 ---------- */
const catRule = `수입 분류(cat): ${IN.join(', ')}.\n지출 분류(cat): ${OUT.join(', ')}.`;
const recPrompt = (memo, already) => `너는 한국인 사용자의 생활 가계부 정리 도우미다. 오늘은 ${today()}이다.
아래 메모와 첨부 캡처(카드 결제 알림, 은행·간편결제 거래내역, 영수증, 배달·쇼핑앱 주문내역, 문자 등)에서 사용자의 수입과 지출을 거래마다 하나씩 모두 뽑아라.
kind는 수입이면 "in", 지출이면 "out".
${catRule}
규칙:
- amount는 원화 양수 정수. 외화는 화면에 원화가 있으면 원화를, 없으면 보이는 금액을 넣고 memo에 '환산 필요'.
- 날짜는 YYYY-MM-DD. 연도가 없으면 오늘 기준 가장 가까운 과거 날짜. '어제' 같은 말은 오늘 기준으로 계산. 모르면 오늘.
- 분류 예: 음식점·배달=식비, 커피·빵·편의점 간식=카페·간식, 마트·시장=장보기, 택시·버스·주유·주차·톨비=교통·차량, 월세·관리비·전기·가스·수도=주거·관리비, 휴대폰·인터넷=통신, 병원·약국=의료·건강, 학원·책=교육, 넷플릭스·유튜브 등 정기결제=구독, 급여=월급, 이자·배당금=이자·배당, 결제 취소·환불·캐시백·정부지원금=환급·지원금, 부업·중고판매 수입=부수입.
- 제외: 내 계좌끼리 이체, 카드대금 자동이체(이미 카드 결제로 적은 것), 잔액·한도 표시, 광고 문구, 결제 실패. 같은 거래를 두 번 넣지 마라.
- memo는 어디서 무엇을 했는지 짧게(예: "스타벅스 아메리카노", "쿠팡 생수", "3월 관리비"). 할부면 memo에 '3개월 할부' 처럼 적고 이번 결제 금액을 넣어라.
JSON 배열만 출력: [{"kind":"out","date":"YYYY-MM-DD","cat":"분류","amount":0,"memo":"..."}]. 없으면 [].
${already ? '\n이미 앞 사진 묶음에서 뽑은 항목(같은 거래면 다시 넣지 마라):\n' + already + '\n' : ''}사용자 메모:
"""${memo}"""`;

function norm(o, base = {}) {
  const k = o.kind === 'in' ? 'in' : 'out';
  return { ...base, id: base.id || uid(), kind: k, date: okDate(o.date) ? o.date : (base.date || today()), cat: fixCat(k, o.cat), amount: Math.abs(Math.round(+String(o.amount ?? '').replace(/[^\d.\-]/g, '') || 0)), memo: String(o.memo ?? base.memo ?? '').slice(0, 80) };
}
function errText(e) { if (e?.code === 'no_key' || e?.code === 'bad_key') { setTimeout(() => { tab = 'key'; show(); g('baiKeyNote').innerHTML = `<span class="neg">${esc(e.message)}</span>`; }, 1200); } return e?.message || String(e); }

async function go() {
  const text = g('baiMemo').value.trim(), st = g('baiSt');
  if (!text && !images.length) { st.textContent = '캡처를 올리거나 메모를 적어 주세요.'; return; }
  if (busy) return; busy = true; stopMic(); g('baiGo').disabled = true; st.textContent = '정리하는 중…';
  try {
    const imgs = images.length ? await shrinkAll(images, st) : [];
    const batches = imgs.length ? chunks(imgs, IMG_BATCH) : [[]]; let out = [], failed = 0, lastErr = null;
    for (let k = 0; k < batches.length; k++) {
      if (batches.length > 1) st.textContent = `사진 ${k * IMG_BATCH + 1}~${Math.min((k + 1) * IMG_BATCH, imgs.length)} / ${imgs.length}장 정리 중…`;
      const memo = k === 0 ? (text || '(없음, 첨부 캡처만 분석)') : '(메모는 앞에서 처리함. 이번 캡처만 분석)';
      const already = out.slice(-80).map(o => [o.date, o.kind, o.amount, o.memo].join(' | ')).join('\n');
      try { let r = await gem.gen(recPrompt(memo, already), { images: batches[k] }); if (r && !Array.isArray(r)) r = r.items || r.entries || []; if (Array.isArray(r)) out = out.concat(r); }
      catch (e) { if (batches.length === 1 || ['no_key', 'bad_key', 'network'].includes(e.code)) throw e; failed++; lastErr = e; }
    }
    const got = out.map(o => norm(o)).filter(c => c.amount);
    let dup = 0; for (const c of got) if (isDup(c) || cands.some(x => x.date === c.date && kindOf(x) === c.kind && +x.amount === c.amount)) { c._dup = true; dup++; }
    cands = cands.concat(got); renderCands();
    st.textContent = (failed ? `사진 묶음 ${failed}개는 정리하지 못했어요(${lastErr?.code === 'rate_limited' ? '무료 한도, 1분 뒤 그 사진만 다시' : '그 사진만 다시 올려 주세요'}). ` : '') + (got.length ? `${got.length}건을 찾았어요.${dup ? ` ${dup}건은 이미 있는 기록과 같아 보여요.` : ''} 확인·수정한 뒤 「✓ 저장」을 누르세요.` : '수입·지출 항목을 찾지 못했어요. 메모를 조금 더 구체적으로 적어 보세요.');
    if (got.length) g('baiCands').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { st.innerHTML = `<span class="neg">${esc(errText(e))}</span>`; }
  finally { busy = false; g('baiGo').disabled = false; }
}

function renderCands() {
  const has = cands.length > 0; g('baiAct').hidden = !has; g('baiFix').hidden = !has;
  g('baiSave').textContent = `✓ 저장 (${cands.filter(c => +c.amount).length}건)`;
  g('baiCands').innerHTML = cands.map((c, i) => `<div class="cand form2${c._flash ? ' flash' : ''}" data-i="${i}"><div class="no">${i + 1}번</div>${c._dup ? '<div class="full warn">⚠ 같은 날 같은 금액 기록이 가계부에 이미 있어요. 중복이면 빼 주세요.</div>' : ''}
    <label>날짜<input type="date" data-k="date" value="${esc(c.date)}"></label>
    <label>금액(원)<input inputmode="numeric" data-k="amount" value="${c.amount ? (+c.amount).toLocaleString('ko-KR') : ''}"></label>
    <label>구분<select data-k="kind"><option value="out"${kindOf(c) === 'out' ? ' selected' : ''}>지출</option><option value="in"${kindOf(c) === 'in' ? ' selected' : ''}>수입</option></select></label>
    <label>분류<select data-k="cat">${(kindOf(c) === 'in' ? IN : OUT).map(x => `<option${x === c.cat ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
    <label class="full">내용<input data-k="memo" value="${esc(c.memo)}" placeholder="예) 점심 김밥"></label>
    <div class="full rm"><button type="button" data-rm>이 항목 빼기</button></div></div>`).join('');
}

async function applyInstr() {
  const ins = g('baiInstr').value.trim(), note = g('baiFixNote'); if (!ins) return g('baiInstr').focus(); if (!cands.length) return;
  stopMic(); const btn = g('baiApply'); btn.disabled = true; note.textContent = '고치는 중…';
  const cur = cands.map((c, i) => ({ no: i + 1, kind: kindOf(c), date: c.date, cat: c.cat, amount: +c.amount || 0, memo: c.memo || '' }));
  try {
    let out = await gem.gen(`너는 가계부 입력 확인 화면을 사용자의 말대로 고치는 도우미다. 오늘은 ${today()}이다.
현재 항목 목록(JSON, no는 화면에 보이는 번호):
${JSON.stringify(cur)}
사용자의 수정 요청(음성 인식이라 오타가 있을 수 있다):
"""${ins}"""
규칙:
- 요청한 부분만 바꾸고 나머지는 그대로 둔다. "빼줘/지워줘"면 그 항목을 목록에서 없앤다. 새 항목을 말하면 추가한다(no는 0).
- kind는 "in"(수입) 또는 "out"(지출). ${catRule}
- amount는 원화 양수 정수. "5천 원"=5000, "3만 2천"=32000. 날짜는 YYYY-MM-DD.
- 고친 결과 전체 목록을 JSON 배열로만 출력: [{"no":1,"kind":"out","date":"","cat":"","amount":0,"memo":""}]`);
    if (out && !Array.isArray(out)) out = out.items || out.entries || [];
    if (!Array.isArray(out)) throw new Error('응답 형식 오류');
    const next = out.map(o => { const base = o.no > 0 && cands[o.no - 1] ? cands[o.no - 1] : {}; const n = norm(o, base); n._flash = !o.no || ['kind', 'date', 'cat', 'amount', 'memo'].some(k => String(base[k] ?? '') !== String(n[k] ?? '')); return n; });
    const removed = cands.length - out.filter(o => o.no > 0).length;
    cands = next; renderCands(); cands.forEach(c => delete c._flash); g('baiInstr').value = '';
    note.textContent = '고쳤어요. 바뀐 항목은 테두리로 표시했어요' + (removed > 0 ? ` (${removed}건 뺌)` : '') + '. 맞으면 「✓ 저장」을 누르세요.';
  } catch (e) { note.innerHTML = `<span class="neg">${esc(errText(e))}</span>`; }
  finally { btn.disabled = false; }
}

async function saveAll() {
  const ok = cands.filter(c => okDate(c.date) && +c.amount); if (!ok.length) return toast('금액이 있는 항목이 없어요');
  g('baiSave').disabled = true;
  try { for (const c of ok) await db.put('book', { id: uid(), date: c.date, kind: kindOf(c), cat: fixCat(kindOf(c), c.cat), amount: Math.abs(Math.round(+c.amount)), memo: String(c.memo || '').trim(), created: Date.now(), by: 'gemini' }); }
  finally { g('baiSave').disabled = false; }
  images.forEach(f => URL.revokeObjectURL(f.url)); images = []; cands = []; g('baiMemo').value = ''; renderThumbs(); renderCands();
  g('baiSt').textContent = `✓ ${ok.length}건을 가계부에 저장했어요.`; toast(`${ok.length}건 저장했어요`);
}

/* ---------- 가계부에게 묻기 ---------- */
function ledgerText() {
  const all = rows().filter(e => e.date).sort((a, b) => b.date.localeCompare(a.date)), sv = e => kindOf(e) === 'in' ? +e.amount || 0 : -Math.abs(+e.amount || 0);
  const lines = all.slice(0, 900).map(e => [e.date, kindOf(e) === 'in' ? '수입' : '지출', e.cat, String(e.memo || '').slice(0, 60), sv(e)].join('|'));
  const by = {}; for (const e of all) { const k = e.date.slice(0, 7) + ' ' + (kindOf(e) === 'in' ? '수입' : '지출') + ' ' + e.cat; by[k] = (by[k] || 0) + sv(e); }
  const ms = {}; for (const e of all) { const m = e.date.slice(0, 7); ms[m] = ms[m] || [0, 0]; ms[m][kindOf(e) === 'in' ? 0 : 1] += Math.abs(+e.amount || 0); }
  return { rows: lines.join('\n'), more: Math.max(0, all.length - 900), sum: Object.entries(by).sort().reverse().slice(0, 400).map(([k, v]) => k + ': ' + v).join('\n'), month: Object.entries(ms).sort().reverse().slice(0, 24).map(([m, [i, o]]) => `${m} 수입 ${i} 지출 ${o} 남음 ${i - o}`).join('\n') };
}
const actLine = a => `${a.date} · ${a.kind === 'in' ? '수입' : '지출'} · ${a.cat} · ${a.memo || ''} · ${won(a.amount)}`;
function renderChat() {
  const box = g('baiMsgs');
  box.innerHTML = chat.slice(-40).map(m => {
    if (m.role === 'user') return `<div class="bub u">${fmt(m.text)}${m.imgs ? `<small>캡처 ${m.imgs}장 첨부</small>` : ''}</div>`;
    const a = m.actions?.length ? `<div class="acts"><b>추가할 기록 제안 ${m.actions.length}건</b><ul>${m.actions.map(x => `<li>${esc(actLine(x))}</li>`).join('')}</ul>${m.applied ? `<span class="mut sm">${esc(m.applied)}</span>` : `<div class="row"><button type="button" class="pri" data-apply="${esc(m.id)}">기록하기로 가져가기</button><button type="button" data-skip="${esc(m.id)}">안 함</button></div>`}</div>` : '';
    return `<div class="bub a">${fmt(m.text)}${a}</div>`;
  }).join('') + (chatBusy ? '<div class="bub a wait" id="baiWait">가계부를 살펴보는 중…</div>' : '') + (!chat.length && !chatBusy ? '<p class="mut sm">가계부 기록(쏠쏠 부수입 포함)을 보고 답해 줘요. 아래 예시를 눌러 보세요.</p>' : '');
  g('baiClear').hidden = !chat.length; g('baiSugg').hidden = chat.length > 0;
  box.scrollTop = box.scrollHeight;
}
function cThumbs() { g('baiCThumbs').innerHTML = cImgs.map((f, i) => `<span><img src="${f.url}" alt="첨부 ${i + 1}"><button type="button" data-i="${i}" aria-label="첨부 빼기">×</button></span>`).join(''); }
async function send() {
  const q = g('baiIn').value.trim(); if (!q && !cImgs.length) return g('baiIn').focus(); if (chatBusy) return; stopMic();
  const hist = chat.slice(-10), now = cImgs.slice(); cImgs = []; cThumbs(); g('baiIn').value = '';
  chat.push({ id: uid(), role: 'user', text: q || '(캡처만 보냄)', imgs: now.length, ts: Date.now() }); saveChat();
  chatBusy = true; g('baiSend').disabled = true; renderChat();
  try {
    let imgs = now.length ? await shrinkAll(now) : [], capText = '';
    if (imgs.length > IMG_BATCH) { // 사진이 많으면 먼저 글로 옮겨 적기
      const bs = chunks(imgs, IMG_BATCH), parts = [];
      for (let k = 0; k < bs.length; k++) {
        const w = g('baiWait'); if (w) w.textContent = `캡처 읽는 중… ${Math.min((k + 1) * IMG_BATCH, imgs.length)} / ${imgs.length}장`;
        try { parts.push(await gem.gen(`첨부한 캡처 ${bs[k].length}장(전체 ${imgs.length}장 중 ${k * IMG_BATCH + 1}~${k * IMG_BATCH + bs[k].length}번)에 보이는 금융 정보(날짜, 가게·상품, 금액, 거래 종류 등)를 빠짐없이 한국어 글로 옮겨라. 사진마다 "[n번]"으로 시작하고 숫자는 화면 그대로. 해석이나 추측은 하지 마라.`, { images: bs[k], json: false })); }
        catch (e) { if (['no_key', 'bad_key', 'network'].includes(e.code)) throw e; parts.push(`[${k * IMG_BATCH + 1}~${k * IMG_BATCH + bs[k].length}번] (읽지 못함)`); }
      }
      capText = parts.join('\n'); imgs = [];
    }
    const L = ledgerText(), thisM = today().slice(0, 7);
    const prompt = `너는 '굴려굴려' 앱의 가계부 비서다. 사용자는 한국인이고, 매일 수입과 지출을 적어 자산을 늘리려 한다. 오늘은 ${today()}(이번 달 ${thisM}, 지난달 ${addMonths(thisM, -1)})이다.
${catRule}
[달별 합계] 달 수입 지출 남음(원)
${L.month || '(없음)'}
[달·분류별 합계] (지출은 음수)
${L.sum || '(없음)'}
[가계부 기록] 날짜|구분|분류|내용|금액(원, 지출은 음수)
${L.rows || '(아직 기록 없음)'}${L.more ? `\n(오래된 기록 ${L.more}건은 생략)` : ''}
[최근 대화]
${hist.map(m => (m.role === 'user' ? '사용자: ' : '비서: ') + String(m.text).slice(0, 600)).join('\n') || '(없음)'}
${capText ? `[첨부 캡처 ${now.length}장의 내용(글로 옮긴 것)]\n${capText}\n` : ''}[이번 질문]${imgs.length ? ` (캡처 ${imgs.length}장 첨부)` : ''}
"""${q || '첨부한 캡처를 보고 정리해 줘'}"""
답하는 규칙:
- 가계부 기록과 캡처를 근거로 답한다. 계산은 근거 숫자와 식을 짧게 보여 준다. 기록에 없는 건 지어내지 말고 없다고 말한다.
- 절약 조언은 이 사람의 실제 기록에 맞춰 구체적으로(어느 분류에서 얼마를 어떻게).
- 사용자가 기록 추가를 원하거나, 캡처에 가계부에 없는 거래가 보이면 actions로 추가를 제안한다(사용자가 확인한 뒤 저장된다). 이미 있는 거래는 다시 넣지 않는다. 기존 기록의 수정·삭제는 가계부 내역에서 그 기록을 눌러 하라고 안내한다. 제안할 게 없으면 actions는 [].
- kind는 "in" 또는 "out", amount는 원화 양수 정수, date는 YYYY-MM-DD, cat은 위 분류 중 하나.
- answer는 한국어 존댓말로, 결론을 먼저, 1,000자 이내. 목록은 줄마다 "- "로 시작, 강조는 **굵게**.
JSON만 출력: {"answer":"...","actions":[{"kind":"out","date":"","cat":"","amount":0,"memo":""}]}`;
    let out = await gem.gen(prompt, { images: imgs, temp: .4 }); if (typeof out === 'string') out = { answer: out, actions: [] };
    const acts = (Array.isArray(out?.actions) ? out.actions : []).slice(0, 30).map(a => norm(a)).filter(a => a.amount).map(({ id, ...a }) => a);
    chat.push({ id: uid(), role: 'ai', text: String(out?.answer || '답을 만들지 못했어요. 다시 물어봐 주세요.').slice(0, 4000), actions: acts, ts: Date.now() });
  } catch (e) { chat.push({ id: uid(), role: 'ai', text: '답을 만들지 못했어요: ' + errText(e), ts: Date.now() }); }
  finally { chatBusy = false; g('baiSend').disabled = false; saveChat(); renderChat(); }
}

/* ---------- 이벤트 연결 ---------- */
function wire() {
  g('baiX').onclick = close; g('baiKeyBtn').onclick = () => { tab = 'key'; show(); };
  g('baiTabs').onclick = e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; show(); } };
  g('baiKeySave').onclick = keySave; g('baiKeyDel').onclick = () => { gem.setKey(''); toast('키를 지웠어요'); show(); };
  g('baiKeyIn').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); keySave(); } };
  // 기록하기
  g('baiFile').onchange = e => { for (const f of e.target.files) images.push({ blob: f, url: URL.createObjectURL(f) }); e.target.value = ''; renderThumbs(); if (images.length) g('baiSt').textContent = `사진 ${images.length}장 · 사진을 누르면 크게 보고 자를 수 있어요.`; };
  g('baiThumbs').onclick = e => { const b = e.target.closest('button'); if (b) { images.splice(+b.dataset.i, 1); return renderThumbs(); } const im = e.target.closest('img'); if (im) openViewer(+im.dataset.i); };
  g('baiThumbs').onkeydown = e => { const im = e.target.closest('img'); if (im && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openViewer(+im.dataset.i); } };
  g('baiMic').onclick = e => mic(e.currentTarget, 'baiMemo'); g('baiMicFix').onclick = e => mic(e.currentTarget, 'baiInstr'); g('baiCMic').onclick = e => mic(e.currentTarget, 'baiIn');
  g('baiGo').onclick = go; g('baiApply').onclick = applyInstr; g('baiSave').onclick = saveAll;
  g('baiClr').onclick = () => { cands = []; renderCands(); };
  g('baiAddM').onclick = () => { cands.push({ id: uid(), date: today(), kind: 'out', cat: OUT[0], amount: 0, memo: '' }); renderCands(); g('baiCands').lastElementChild?.querySelector('[data-k=amount]')?.focus(); };
  g('baiCands').oninput = e => { const bx = e.target.closest('.cand'), k = e.target.dataset.k; if (!bx || !k) return; const c = cands[bx.dataset.i]; if (k === 'amount') { const v = e.target.value.replace(/[^\d]/g, ''); c.amount = +v || 0; e.target.value = v ? (+v).toLocaleString('ko-KR') : ''; g('baiSave').textContent = `✓ 저장 (${cands.filter(x => +x.amount).length}건)`; } else c[k] = e.target.value; if (k === 'kind') { c.cat = fixCat(c.kind, c.cat); renderCands(); } };
  g('baiCands').onclick = e => { const bx = e.target.closest('.cand'); if (bx && e.target.closest('[data-rm]')) { cands.splice(+bx.dataset.i, 1); renderCands(); } };
  // 묻기
  g('baiSend').onclick = send;
  g('baiIn').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(min-width:700px)').matches) { e.preventDefault(); send(); } };
  g('baiSugg').onclick = e => { const b = e.target.closest('button'); if (b) { g('baiIn').value = b.textContent; g('baiIn').focus(); } };
  g('baiCFile').onchange = e => { for (const f of e.target.files) cImgs.push({ blob: f, url: URL.createObjectURL(f) }); e.target.value = ''; cThumbs(); };
  g('baiCThumbs').onclick = e => { const b = e.target.closest('button'); if (b) { cImgs.splice(+b.dataset.i, 1); cThumbs(); } };
  g('baiClear').onclick = e => { const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '정말 지울까요?'; setTimeout(() => { delete b.dataset.sure; b.textContent = '대화 지우기'; }, 3000); return; } delete b.dataset.sure; b.textContent = '대화 지우기'; chat = []; saveChat(); renderChat(); };
  g('baiMsgs').onclick = e => {
    const sk = e.target.closest('[data-skip]'), ap = e.target.closest('[data-apply]'); if (!sk && !ap) return;
    const m = chat.find(x => x.id === (sk || ap).dataset[sk ? 'skip' : 'apply']); if (!m) return;
    if (sk) { m.applied = '가져가지 않았어요'; saveChat(); return renderChat(); }
    const got = (m.actions || []).map(a => norm(a)); got.forEach(c => c._dup = isDup(c)); cands = cands.concat(got);
    m.applied = `기록하기로 ${got.length}건 가져갔어요`; saveChat(); tab = 'rec'; show(); toast('확인하고 「✓ 저장」을 누르세요');
  };
  // 크게 보기
  const tr = g('bvTrack'); let vT = 0;
  tr.addEventListener('scroll', () => { if (tr.classList.contains('zoom')) return; cancelAnimationFrame(vT); vT = requestAnimationFrame(() => { const k = Math.round(tr.scrollLeft / Math.max(1, tr.clientWidth)); if (k !== vIdx) { vIdx = k; vMark(); } }); });
  tr.addEventListener('click', e => {
    const img = e.target.closest('.vslide img'); if (!img) return; const s = img.parentElement; if (s.classList.contains('z')) return unzoom();
    const r = img.getBoundingClientRect(), fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
    s.classList.add('z'); tr.classList.add('zoom'); g('bvHint').textContent = '손가락으로 움직여 보기 · 다시 누르면 원래 크기';
    requestAnimationFrame(() => { s.scrollLeft = fx * s.scrollWidth - s.clientWidth / 2; s.scrollTop = fy * s.scrollHeight - s.clientHeight / 2; });
  });
  g('bvDots').onclick = e => { const d = e.target.closest('i'); if (d) vGo(+d.dataset.k); };
  g('bvPrev').onclick = () => vGo(vIdx - 1); g('bvNext').onclick = () => vGo(vIdx + 1); g('bvClose').onclick = closeViewer;
  g('bvCrop').onclick = () => { unzoom(); openCrop(vIdx); };
  g('bvDel').onclick = () => { images.splice(vIdx, 1); toast('사진을 뺐어요'); renderThumbs(); };
  // 자르기
  const st = g('bcStage'), cb = g('bcBox');
  st.addEventListener('pointerdown', e => {
    e.preventDefault(); const p = pt(e), h = e.target.dataset?.h;
    if (h) drag = { mode: 'new', ax: h.includes('w') ? box.x + box.w : box.x, ay: h.includes('n') ? box.y + box.h : box.y };
    else if (e.target === cb) drag = { mode: 'move', ox: p.x - box.x, oy: p.y - box.y };
    else { drag = { mode: 'new', ax: p.x, ay: p.y }; box = { x: p.x, y: p.y, w: 0, h: 0 }; drawBox(); }
    st.setPointerCapture(e.pointerId);
  });
  st.addEventListener('pointermove', e => {
    if (!drag) return; const p = pt(e);
    if (drag.mode === 'move') { box.x = clamp(p.x - drag.ox, 0, 1 - box.w); box.y = clamp(p.y - drag.oy, 0, 1 - box.h); }
    else { box.x = Math.min(drag.ax, p.x); box.y = Math.min(drag.ay, p.y); box.w = Math.abs(p.x - drag.ax); box.h = Math.abs(p.y - drag.ay); }
    drawBox(); cb.style.opacity = drag.mode === 'new' && (box.w < .04 || box.h < .04) ? .6 : 1;
  });
  const end = () => { const was = !!drag; if (drag?.mode === 'new' && (box.w < .04 || box.h < .04)) box = { x: 0, y: 0, w: 1, h: 1 }; drag = null; cb.style.opacity = 1; drawBox(); if (was) { cStep(); if (!isFull()) for (const b of [g('bcApply'), g('bcDone')]) { b.classList.remove('nudge'); void b.offsetWidth; b.classList.add('nudge'); } } };
  st.addEventListener('pointerup', end); st.addEventListener('pointercancel', end);
  g('bcAll').onclick = () => { box = { x: 0, y: 0, w: 1, h: 1 }; drawBox(); cStep(); };
  g('bcDone').onclick = cApply; g('bcApply').onclick = cApply; g('bcCancel').onclick = closeCrop;
  g('bcReset').onclick = () => { const it = images[cIdx]; if (it?.orig) { images[cIdx] = it.orig; renderThumbs(); toast('원본으로 되돌렸어요'); } closeCrop(); };
  addEventListener('resize', () => { if (!g('bv').hidden && !tr.classList.contains('zoom')) tr.scrollLeft = vIdx * tr.clientWidth; if (!g('bc').hidden) drawBox(); });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' && g('bv').hidden) return;
    if (!g('bc').hidden) { if (e.key === 'Escape') { e.stopImmediatePropagation(); closeCrop(); } return; }
    if (!g('bv').hidden) { if (e.key === 'ArrowLeft') vGo(vIdx - 1); else if (e.key === 'ArrowRight') vGo(vIdx + 1); else if (e.key === 'Escape') { e.stopImmediatePropagation(); closeViewer(); } return; }
    if (e.key === 'Escape' && !g('bai').hidden) close();
  }, true);
}
