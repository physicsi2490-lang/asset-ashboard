export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = v => { const n = parseFloat(String(v ?? '').replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : 0; };
export const won = n => Math.round(n || 0).toLocaleString('ko-KR') + '원';
/** 1억 2,300만 → "1.23억", 4,500만 → "4,500만" */
export const man = n => {
  n = Math.round(n || 0); const a = Math.abs(n);
  if (a >= 1e8) { const e = n / 1e8; return (Math.abs(e) >= 10 ? e.toFixed(1) : e.toFixed(2)).replace(/\.?0+$/, '') + '억'; }
  if (a >= 1e4) return Math.round(n / 1e4).toLocaleString('ko-KR') + '만';
  return n.toLocaleString('ko-KR');
};
const pad = n => String(n).padStart(2, '0');
export const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const today = () => ymd(new Date());
export const thisYm = () => today().slice(0, 7);
export const addMonths = (ym, k) => { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
export const addDays = (s, k) => { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + k)); };
export const md = s => { if (!s) return '—'; const [, m, d] = s.split('-'); return `${+m}/${+d}`; };
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

/** RFC4180 CSV 파서 (따옴표, 줄바꿈 포함 칸 지원) */
export function parseCSV(text) {
  text = String(text || '').replace(/^﻿/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',' || c === '\t') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
