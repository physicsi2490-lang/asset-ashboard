// 화면을 옆으로 밀어 옆 탭으로 옮기기 (손가락만, 마우스는 해당 없음).
// 순서는 메뉴에 보이는 탭 순서 그대로이고, 양 끝에서는 살짝 끌리다가 제자리로 돌아와요.
// 옆으로 미는 다른 동작이 있는 곳(SKIP, 옆으로 넘기는 목록·표)에서 시작하면 끼어들지 않아요.
const SKIP = 'input, textarea, select, .grip, .bkswipe, .crop, .chart, svg:not(.donut svg)';
const LOCK = 12, GO = 70, FLICK = 35; // 방향을 정하는 거리, 탭이 넘어가는 거리, 빠르게 튕겼을 때의 거리 (px)
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** 옆으로 스크롤되는 상자 안인지 */
function inScroller(el, root) {
  for (; el && el !== root; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  return false;
}

/** tabs(): 보이는 탭 id 순서, current(): 지금 탭, go(id): 탭 옮기기 */
export function enable(root, { tabs, current, go }) {
  let st = null;
  const sec = id => root.querySelector(`section[data-v="${id}"]`);
  const blocked = () => document.body.classList.contains('sorting') || (window.visualViewport?.scale || 1) > 1.02 || String(getSelection() || '');
  const settle = s => { // 제자리로 부드럽게
    s.classList.remove('sw-drag'); s.classList.add('sw-back'); s.style.removeProperty('--dx');
    setTimeout(() => s.classList.remove('sw-back'), 220);
  };
  const cancel = () => { if (st?.on) settle(st.s); st = null; };

  root.addEventListener('touchstart', e => {
    cancel(); if (e.touches.length !== 1 || blocked()) return;
    const T = tabs(), i = T.indexOf(current()), t = e.touches[0]; if (i < 0) return; // 설정 화면에서는 쓰지 않아요
    if (e.target.closest(SKIP) || inScroller(e.target, root)) return;
    st = { x: t.clientX, y: t.clientY, at: e.timeStamp, on: false, dx: 0, s: sec(T[i]), id: T[i], prev: T[i - 1], next: T[i + 1] };
  }, { passive: true });

  root.addEventListener('touchmove', e => {
    if (!st) return; if (e.touches.length !== 1 || blocked()) return cancel();
    const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (!st.on) {
      if (Math.hypot(dx, dy) < LOCK) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5) { st = null; return; } // 위아래로 읽는 중
      st.on = true; st.s.classList.remove('sw-in', 'sw-back'); st.s.classList.add('sw-drag');
    }
    st.dx = dx;
    if (!still.matches) st.s.style.setProperty('--dx', `${Math.round(dx * ((dx < 0 ? st.next : st.prev) ? .5 : .15))}px`);
  }, { passive: true });

  root.addEventListener('touchend', e => {
    if (!st) return; const { on, dx, s, id, prev, next, at } = st; if (!on) { st = null; return; }
    const to = dx < 0 ? next : prev, far = Math.abs(dx) >= GO || (Math.abs(dx) >= FLICK && e.timeStamp - at < 250);
    if (!to || !far || current() !== id) return cancel();
    st = null; s.classList.remove('sw-drag'); s.style.removeProperty('--dx');
    const n = sec(to); n.style.setProperty('--from', dx < 0 ? '56px' : '-56px'); n.classList.add('sw-in');
    setTimeout(() => n.classList.remove('sw-in'), 400);
    go(to);
  }, { passive: true });
  root.addEventListener('touchcancel', cancel, { passive: true });

  // 두 손가락으로 확대한 동안에는 한 손가락으로 화면을 옆으로 옮겨 볼 수 있게 해요
  window.visualViewport?.addEventListener('resize', () => root.classList.toggle('zoomed', visualViewport.scale > 1.02));
}
