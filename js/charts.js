// 가벼운 SVG 차트 (외부 라이브러리 없음): 도넛, 영역 추이, 막대(+/−)
import { man, won, esc } from './util.js?v=202612250600';

const NS = 'http://www.w3.org/2000/svg';
const tip = () => document.getElementById('tip');

export function showTip(html, x, y) {
  const t = tip(); t.innerHTML = html; t.classList.add('on');
  const r = t.getBoundingClientRect();
  let left = x + 14, top = y - r.height - 12;
  if (left + r.width > innerWidth - 8) left = x - r.width - 14;
  if (top < 8) top = y + 16;
  t.style.left = Math.max(8, left) + 'px'; t.style.top = top + 'px';
}
export function hideTip() { tip().classList.remove('on'); }

// 터치에서도 탭하면 툴팁, 바깥 탭하면 닫힘
document.addEventListener('pointerdown', e => { if (!e.target.closest('[data-tip]')) hideTip(); });

/** 도넛: items = [{label, value, color}] */
export function donut(el, items, { center = '', sub = '', onHover, pct = false } = {}) {
  const total = items.reduce((s, x) => s + x.value, 0);
  const S = 200, R = 88, w = 26, C = S / 2;
  let a0 = -Math.PI / 2;
  const segs = [];
  const gap = items.length > 1 ? 0.025 : 0;
  for (const [k, it] of items.entries()) {
    const frac = total ? it.value / total : 0;
    const a1 = a0 + frac * Math.PI * 2;
    if (frac > 0) segs.push({ k, it, a0: a0 + gap / 2, a1: Math.max(a0 + gap / 2 + 0.001, a1 - gap / 2), frac });
    a0 = a1;
  }
  const arc = (s) => {
    const r0 = R - w, large = s.a1 - s.a0 > Math.PI ? 1 : 0;
    if (s.frac >= 0.999) return `M${C} ${C - R}A${R} ${R} 0 1 1 ${C - 0.01} ${C - R}L${C - 0.01} ${C - r0}A${r0} ${r0} 0 1 0 ${C} ${C - r0}Z`;
    const p = (r, a) => `${(C + r * Math.cos(a)).toFixed(2)} ${(C + r * Math.sin(a)).toFixed(2)}`;
    return `M${p(R, s.a0)}A${R} ${R} 0 ${large} 1 ${p(R, s.a1)}L${p(r0, s.a1)}A${r0} ${r0} 0 ${large} 0 ${p(r0, s.a0)}Z`;
  };
  el.innerHTML = `<svg viewBox="0 0 ${S} ${S}" role="img" aria-label="자산 비중 도넛 차트">
    <circle cx="${C}" cy="${C}" r="${R - w / 2}" fill="none" stroke="rgb(var(--fg)/.05)" stroke-width="${w}"/>
    ${segs.map(s => `<path data-tip data-k="${s.k}" d="${arc(s)}" fill="${s.it.color}" style="transition:opacity .15s;cursor:pointer"/>`).join('')}
    ${pct ? segs.filter(s => s.frac >= 0.06).map(s => { const a = (s.a0 + s.a1) / 2, r = R - w / 2; return `<text x="${(C + r * Math.cos(a)).toFixed(1)}" y="${(C + r * Math.sin(a) + 4).toFixed(1)}" text-anchor="middle" fill="#fff" font-size="11" font-weight="800" pointer-events="none" style="paint-order:stroke;stroke:rgba(0,0,0,.45);stroke-width:2.5px">${Math.round(s.frac * 100)}%</text>`; }).join('') : ''}
    <text x="${C}" y="${C - 4}" text-anchor="middle" fill="var(--ink)" font-size="22" font-weight="800">${esc(center)}</text>
    <text x="${C}" y="${C + 18}" text-anchor="middle" fill="var(--mut)" font-size="11.5">${esc(sub)}</text>
  </svg>`;
  const paths = [...el.querySelectorAll('path')];
  const hl = k => { paths.forEach(p => p.style.opacity = k == null || +p.dataset.k === k ? 1 : 0.35); onHover && onHover(k); };
  el.querySelector('svg').addEventListener('pointermove', e => {
    const p = e.target.closest('path'); if (!p) { hl(null); hideTip(); return; }
    const it = items[+p.dataset.k];
    hl(+p.dataset.k);
    showTip(`${esc(it.label)}<br><b>${won(it.value)}</b> · ${(it.value / total * 100).toFixed(1)}%`, e.clientX, e.clientY);
  });
  el.querySelector('svg').addEventListener('pointerleave', () => { hl(null); hideTip(); });
  return { highlight: hl };
}

const niceMax = v => {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
};
const ymLabel = ym => { const [y, m] = ym.split('-'); return `${+m}월`; };
const ymFull = ym => { const [y, m] = ym.split('-'); return `${y}년 ${+m}월`; };

/** 영역 추이: pts = [{ym:'2026-01', y}] */
export function area(el, pts, { color = 'var(--gold)', empty = '데이터가 쌓이면 여기에 그려져요.' } = {}) {
  if (!pts.length) { el.innerHTML = `<div class="none">${empty}</div>`; return; }
  const W = Math.max(300, Math.round(el.clientWidth || 560)), H = W < 420 ? 200 : 230, L = 48, Rt = 12, T = 14, B = 28;
  const ys = pts.map(p => p.y);
  let lo = Math.min(0, ...ys), hi = niceMax(Math.max(...ys, 1));
  if (lo < 0) lo = -niceMax(-lo);
  const n = pts.length;
  const x = i => n === 1 ? (L + W - Rt) / 2 : L + i * (W - L - Rt) / (n - 1);
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const ticks = [0, 1, 2, 3].map(i => lo + (hi - lo) * i / 3);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.y).toFixed(1)}`).join('');
  const fill = `${line}L${x(n - 1).toFixed(1)} ${y(Math.max(lo, 0))}L${x(0).toFixed(1)} ${y(Math.max(lo, 0))}Z`;
  const step = Math.ceil(n / (W < 420 ? 5 : 7));
  const gid = 'g' + Math.random().toString(36).slice(2, 7);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="월별 추이 차트">
    <defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".38"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${ticks.map(t => `<line x1="${L}" x2="${W - Rt}" y1="${y(t)}" y2="${y(t)}" stroke="rgb(var(--fg)/${t === 0 ? .18 : .06})"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end" fill="var(--mut)" font-size="11">${man(t)}</text>`).join('')}
    ${pts.map((p, i) => i % step === 0 || i === n - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" fill="var(--mut)" font-size="11">${ymLabel(p.ym)}</text>` : '').join('')}
    <path d="${fill}" fill="url(#${gid})"/>
    <path d="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle r="5" fill="${color}" stroke="var(--surface)" stroke-width="2" cx="${x(n - 1)}" cy="${y(pts[n - 1].y)}"/>
    <g class="cross" style="display:none"><line y1="${T}" y2="${H - B}" stroke="rgb(var(--fg)/.3)" stroke-dasharray="3 3"/><circle r="5" fill="${color}" stroke="var(--surface)" stroke-width="2"/></g>
    <rect data-tip x="${L}" y="0" width="${W - L - Rt}" height="${H}" fill="transparent"/>
  </svg>`;
  const svg = el.querySelector('svg'), cross = svg.querySelector('.cross');
  const move = e => {
    const r = svg.getBoundingClientRect(), sx = (e.clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(n - 1, Math.round(n === 1 ? 0 : (sx - L) / ((W - L - Rt) / (n - 1)))));
    cross.style.display = ''; cross.querySelector('line').setAttribute('x1', x(i)); cross.querySelector('line').setAttribute('x2', x(i));
    const c = cross.querySelector('circle'); c.setAttribute('cx', x(i)); c.setAttribute('cy', y(pts[i].y));
    const prev = i ? pts[i].y - pts[i - 1].y : null;
    showTip(`${ymFull(pts[i].ym)}<br><b>${won(pts[i].y)}</b>${prev != null ? `<br><span style="color:${prev >= 0 ? 'var(--pos)' : 'var(--neg)'}">전월 대비 ${prev >= 0 ? '+' : '−'}${man(Math.abs(prev))}원</span>` : ''}`, e.clientX, e.clientY);
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { cross.style.display = 'none'; hideTip(); });
}

/** 막대(+/−): pts = [{label, y, title}] */
export function bars(el, pts, { pos = '#338ced', neg = 'var(--neg)', overAt = Infinity } = {}) {
  const W = Math.max(300, Math.round(el.clientWidth || 560)), H = W < 420 ? 190 : 210, L = 44, Rt = 8, T = 12, B = 26;
  const mx = niceMax(Math.max(1, ...pts.map(p => Math.abs(p.y))));
  const hasNeg = pts.some(p => p.y < 0);
  const lo = hasNeg ? -mx : 0, hi = mx;
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const bw = (W - L - Rt) / pts.length, w = Math.min(28, bw * 0.62);
  const ticks = hasNeg ? [-mx, 0, mx] : [0, mx / 2, mx];
  const bar = (p, i) => {
    if (!p.y) return '';
    const cx = L + bw * i + bw / 2, y0 = y(0), y1 = y(p.y), h = Math.abs(y1 - y0), r = Math.min(4, h, w / 2);
    const top = Math.min(y0, y1), xL = cx - w / 2;
    const d = p.y > 0
      ? `M${xL} ${y0}V${top + r}Q${xL} ${top} ${xL + r} ${top}H${xL + w - r}Q${xL + w} ${top} ${xL + w} ${top + r}V${y0}Z`
      : `M${xL} ${y0}V${y1 - r}Q${xL} ${y1} ${xL + r} ${y1}H${xL + w - r}Q${xL + w} ${y1} ${xL + w} ${y1 - r}V${y0}Z`;
    return `<path d="${d}" fill="${p.y >= 0 && p.y <= overAt ? pos : neg}"/>`;
  };
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="월별 막대 차트">
    ${ticks.map(t => `<line x1="${L}" x2="${W - Rt}" y1="${y(t)}" y2="${y(t)}" stroke="rgb(var(--fg)/${t === 0 ? .2 : .06})"/><text x="${L - 6}" y="${y(t) + 4}" text-anchor="end" fill="var(--mut)" font-size="11">${man(t)}</text>`).join('')}
    ${pts.map(bar).join('')}
    ${pts.map((p, i) => `<text x="${L + bw * i + bw / 2}" y="${H - 8}" text-anchor="middle" fill="var(--mut)" font-size="11">${esc(p.label)}</text>`).join('')}
    ${pts.map((p, i) => `<rect data-tip data-i="${i}" x="${L + bw * i}" y="0" width="${bw}" height="${H}" fill="transparent"/>`).join('')}
  </svg>`;
  const svg = el.querySelector('svg');
  const move = e => {
    const r = e.target.closest('rect[data-i]'); if (!r) return;
    const p = pts[+r.dataset.i];
    showTip(`${esc(p.title || p.label)}<br><b style="color:${p.y < 0 ? 'var(--neg)' : 'var(--ink)'}">${p.y < 0 ? '−' : ''}${won(Math.abs(p.y))}</b>`, e.clientX, e.clientY);
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', hideTip);
}
