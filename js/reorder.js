// 길게 눌러서 끌어 순서 바꾸기 (자산 탭 계좌, 아래 탭). 손가락(터치)·마우스 모두.
// 방향(axis): 'y' 한 줄 목록, 'x' 옆으로 한 줄, 'xy' 여러 줄 바둑판(태블릿 홈 카드).
// 컨테이너 안의 [data-sort] 요소를 길게 누르면(0.3초) 들어 올려지고, 놓으면 onDrop(새 id 순서)를 불러요.
const HOLD = 300, SLOP = 10; // 브라우저 자체 길게 누르기(약 0.5초)보다 먼저 들어 올려요
export function enable(root, onDrop, opt = {}) {
  let st = null, eatClick = false;
  const stop = () => { if (st?.timer) clearTimeout(st.timer); if (st?.el) { st.el.classList.remove('dragging'); st.el.style.transform = ''; } st = null; document.body.classList.remove('sorting'); };
  const sel = opt.sel || '[data-sort] > .item', axisOf = el => (opt.axis ? opt.axis(el) : 'y');
  const start = (target, x, y) => {
    const grip = target.closest?.('[data-sort] .grip'), handle = grip || target.closest?.(sel); if (!handle || !root.contains(handle)) return;
    const el = handle.closest('[data-sort]');
    st = { el, x0: x, y0: y, on: false, shift: 0, ax: axisOf(el), ox: el.offsetLeft, oy: el.offsetTop, over: null };
    const lift = () => { if (!st) return; st.on = true; el.classList.add('dragging'); document.body.classList.add('sorting'); navigator.vibrate?.(25); };
    if (grip) lift(); else st.timer = setTimeout(lift, HOLD); // ⠿ 손잡이는 바로, 계좌 줄은 길게 눌러서
  };
  const move = (x, y) => {
    if (!st) return false;
    const X = st.ax === 'x', dy = X ? x - st.x0 : y - st.y0;
    if (!st.on) { if (Math.abs(y - st.y0) > SLOP || Math.abs(x - st.x0) > SLOP) stop(); return false; }
    if (st.ax === 'xy') { grid(x - st.x0, y - st.y0); return true; }
    const size = n => X ? n.offsetWidth : n.offsetHeight;
    const el = st.el, list = [...el.parentElement.querySelectorAll(':scope > [data-sort]')], i = list.indexOf(el);
    let off = dy - st.shift;
    const prev = list[i - 1], next = list[i + 1];
    if (next && off > size(next) / 2) { const h = size(next); next.after(el); st.shift += h; off -= h; }
    else if (prev && off < -size(prev) / 2) { const h = size(prev); prev.before(el); st.shift -= h; off += h; }
    el.style.transform = X ? `translateX(${off}px)` : `translateY(${off}px)`;
    return true;
  };
  /** 바둑판: 끌고 있는 카드의 가운데가 들어간 카드와 자리를 바꿔요 */
  const grid = (dx, dy) => {
    const el = st.el, list = [...el.parentElement.querySelectorAll(':scope > [data-sort]')];
    const cx = st.ox + dx + el.offsetWidth / 2, cy = st.oy + dy + el.offsetHeight / 2;
    const over = list.find(n => n !== el && cx >= n.offsetLeft && cx <= n.offsetLeft + n.offsetWidth && cy >= n.offsetTop && cy <= n.offsetTop + n.offsetHeight) || null;
    if (over && over !== st.over) list.indexOf(over) > list.indexOf(el) ? over.after(el) : over.before(el);
    st.over = over; // 크기가 다른 카드 사이에서 왔다 갔다 하지 않게, 벗어났다가 다시 들어와야 또 바꿔요
    el.style.transform = `translate(${st.ox + dx - el.offsetLeft}px,${st.oy + dy - el.offsetTop}px)`;
  };
  const end = () => {
    if (!st) return;
    const was = st.on, el = st.el; stop();
    if (was) { eatClick = true; setTimeout(() => eatClick = false, 500); onDrop([...el.parentElement.querySelectorAll(':scope > [data-sort]')].map(x => x.dataset.sort)); }
  };
  // 터치
  root.addEventListener('touchstart', e => { if (e.touches.length === 1) start(e.target, e.touches[0].clientX, e.touches[0].clientY); }, { passive: true });
  root.addEventListener('touchmove', e => { const t = e.touches[0]; if (t && move(t.clientX, t.clientY)) e.preventDefault(); }, { passive: false });
  root.addEventListener('touchend', end); root.addEventListener('touchcancel', end);
  // 마우스
  root.addEventListener('mousedown', e => { if (e.button === 0) start(e.target, e.clientX, e.clientY); });
  addEventListener('mousemove', e => { if (move(e.clientX, e.clientY)) e.preventDefault(); });
  addEventListener('mouseup', end);
  document.addEventListener('selectstart', e => { if (st) e.preventDefault(); });
  root.addEventListener('contextmenu', e => { if (e.target.closest(sel)) e.preventDefault(); });
  root.addEventListener('click', e => { if (eatClick) { e.stopPropagation(); e.preventDefault(); eatClick = false; } }, true);
}
