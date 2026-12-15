import { man, won, esc } from './util.js?v=202612151600b';

export const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
export const signed = n => (n < 0 ? '−' : n > 0 ? '+' : '') + man(Math.abs(n)) + '원';
export const signedWon = n => (n < 0 ? '−' : n > 0 ? '+' : '') + won(Math.abs(n));
export const kpi = (label, val, sub = '', cls = '') => `<div class="kpi ${cls}"><small>${label}</small><b class="num">${val}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
export const pn = v => v > 0 ? 'pos' : v < 0 ? 'neg' : '';

let tT, undoFn = null;
export function toast(t, undo) {
  const e = $('#toast'); $('#toastMsg').textContent = t; undoFn = undo || null; $('#toastUndo').hidden = !undo;
  e.classList.add('on'); clearTimeout(tT); tT = setTimeout(() => { e.classList.remove('on'); undoFn = null; }, undo ? 6000 : 2600);
}
document.addEventListener('click', e => { if (e.target.id === 'toastUndo' && undoFn) { undoFn(); undoFn = null; $('#toast').classList.remove('on'); } });

const sheet = () => $('#sheet'), form = () => $('#sForm');
let onSubmit = null;
export function openSheet(html, submit) {
  form().innerHTML = html; form().onclick = form().onchange = null; onSubmit = submit; sheet().hidden = false; document.body.style.overflow = 'hidden';
  setTimeout(() => form().querySelector('input:not([type=hidden]):not([type=checkbox]),select,textarea')?.focus({ preventScroll: true }), 60);
}
export function closeSheet() { sheet().hidden = true; document.body.style.overflow = ''; onSubmit = null; form().oninput = form().onclick = form().onchange = null; }
document.addEventListener('submit', e => { if (e.target.id !== 'sForm') return; e.preventDefault(); onSubmit && onSubmit(new FormData(e.target), e.target); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet().hidden) closeSheet(); });
document.addEventListener('click', e => { if (e.target.closest('[data-act=close]')) closeSheet(); });
// 금액 칸(data-money)은 입력하면서 천 단위 콤마
document.addEventListener('input', e => {
  const el = e.target; if (!el.matches?.('[data-money]')) return;
  const neg = el.value.trim().startsWith('-'); const v = el.value.replace(/[^\d]/g, '');
  el.value = v ? (neg ? '-' : '') + (+v).toLocaleString('ko-KR') : (neg ? '-' : '');
});

/** 두 번 눌러 확인하는 삭제 버튼 */
export function confirmTwice(b, fn) {
  if (b.dataset.sure) { fn(); return; }
  b.dataset.sure = 1; const t = b.textContent; b.textContent = '정말 삭제?';
  setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = t; } }, 3000);
}
export const moneyIn = (name, label, v, ph = '') => `<label>${label}<input name="${name}" data-money inputmode="numeric" value="${v ? Math.round(v).toLocaleString('ko-KR') : ''}" placeholder="${ph}"></label>`;
export const field = (name, label, v, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" value="${esc(v ?? '')}" ${extra}></label>`;
export const select = (name, label, v, opts) => `<label>${label}<select name="${name}">${opts.map(o => { const [val, lab] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(val)}"${val === v ? ' selected' : ''}>${esc(lab)}</option>`; }).join('')}</select></label>`;
export const sheetActions = (canDelete, delAct, id) => `<div class="sact">${canDelete ? `<button type="button" class="dan" data-act="${delAct}" data-id="${esc(id)}">삭제</button>` : ''}<button type="button" data-act="close">취소</button><button class="pri">저장</button></div>`;

/** 이미지 줄이기 (AI 읽기용) */
export async function shrink(f, max = 1400) {
  try {
    const bm = await createImageBitmap(f); const sc = Math.min(1, max / Math.max(bm.width, bm.height));
    const c = document.createElement('canvas'); c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc);
    c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); bm.close?.();
    return await new Promise(r => c.toBlob(b => r(b || f), 'image/jpeg', .85));
  } catch { return f; }
}
