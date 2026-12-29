// 화면을 옆으로 밀어 옆 탭으로 옮기기 (손가락만, 마우스는 해당 없음).
// 옆 탭 화면이 손가락을 그대로 따라 들어오고, 놓으면 끝까지 미끄러져 넘어가요.
// 순서는 메뉴에 보이는 탭 순서 그대로이고, 양 끝에서는 살짝 끌리다가 제자리로 돌아와요.
// 옆으로 미는 다른 동작이 있는 곳(SKIP, 옆으로 넘기는 목록·표)에서 시작하면 끼어들지 않아요.
const SKIP = 'input, textarea, select, .grip, .bkswipe, .crop, .chart, svg:not(.donut svg)';
const LOCK = 12, GO = 70, FLICK = 35; // 방향을 정하는 거리, 탭이 넘어가는 거리, 빠르게 튕겼을 때의 거리 (px)
const SLIDE = 260; // 놓은 뒤 미끄러지는 시간 (ms). css/app.css 의 .sw-slide 와 같게
const still = matchMedia('(prefers-reduced-motion: reduce)');

/** 옆으로 스크롤되는 상자 안인지 */
function inScroller(el, root) {
  for (; el && el !== root; el = el.parentElement) if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  return false;
}

/** tabs(): 보이는 탭 id 순서, current(): 지금 탭, draw(id): 옆 탭 미리 그리기, mark(id): 메뉴 표시 바꾸기, go(id): 탭 옮기기 */
export function enable(root, { tabs, current, draw, mark, go }) {
  let st = null, ending = null;
  const sec = id => root.querySelector(`section[data-v="${id}"]`);
  const blocked = () => document.body.classList.contains('sorting') || (window.visualViewport?.scale || 1) > 1.02 || String(getSelection() || '');
  const shift = x => root.style.setProperty('--dx', `${x}px`);
  const hide = n => { n.classList.remove('on', 'sw-peek', 'sw-still'); n.style.cssText = ''; };

  /** 옆 탭 화면을 지금 화면 바로 옆에 붙여요. 맨 위부터 보이게 놓아서 넘어간 뒤에도 자리가 그대로예요 */
  const peek = side => {
    if (st.side === side) return;
    if (st.n) hide(st.n);
    st.n = null; st.side = side;
    const id = side > 0 ? st.next : st.prev; if (!id) return;
    const n = sec(id), c = st.s; st.n = n;
    n.style.cssText = `top:${c.offsetTop + scrollY}px;left:${c.offsetLeft}px;width:${c.offsetWidth}px;--off:${side * root.clientWidth}px`;
    n.classList.add('on', 'sw-peek', 'sw-still'); draw(id);
  };

  /** 손을 놓은 뒤: to 가 있으면 끝까지, 없으면 제자리로 미끄러져요 */
  const finish = to => {
    const s = st; let t = 0; st = null;
    const end = () => {
      if (ending !== end) return;
      ending = null; clearTimeout(t);
      const move = to && current() === s.id; // 미끄러지는 사이 메뉴를 눌러 다른 탭으로 갔으면 옮기지 않아요
      if (s.n) { if (move || current() === s.n.dataset.v) { s.n.classList.remove('sw-peek'); s.n.style.cssText = ''; } else hide(s.n); }
      root.classList.remove('sw-on', 'sw-slide'); root.style.removeProperty('--dx'); document.body.classList.remove('swiping');
      if (move) go(to);
    };
    ending = end;
    root.classList.add('sw-slide'); shift(to ? -s.side * root.clientWidth : 0);
    if (to) { mark(to); navigator.vibrate?.(10); }
    t = setTimeout(end, still.matches ? 0 : SLIDE);
  };
  const cancel = () => { if (st?.on) finish(null); st = null; };

  root.addEventListener('touchstart', e => {
    cancel(); ending?.(); if (e.touches.length !== 1 || blocked()) return;
    const T = tabs(), i = T.indexOf(current()), t = e.touches[0]; if (i < 0) return; // 설정 화면에서는 쓰지 않아요
    if (!e.target.isConnected || e.target.closest(SKIP) || inScroller(e.target, root)) return;
    st = { x: t.clientX, y: t.clientY, at: e.timeStamp, on: false, dx: 0, side: 0, n: null, s: sec(T[i]), id: T[i], prev: T[i - 1], next: T[i + 1] };
  }, { passive: true });

  root.addEventListener('touchmove', e => {
    if (!st) return; if (e.touches.length !== 1 || blocked()) return cancel();
    const t = e.touches[0], dx = t.clientX - st.x, dy = t.clientY - st.y;
    if (!st.on) {
      if (Math.hypot(dx, dy) < LOCK) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5) { st = null; return; } // 위아래로 읽는 중
      st.on = true; root.classList.add('sw-on'); document.body.classList.add('swiping');
    }
    st.dx = dx; if (dx) peek(dx < 0 ? 1 : -1);
    shift(Math.round(st.n ? dx : dx * .2)); // 더 넘어갈 탭이 없으면 뻑뻑하게
  }, { passive: true });

  root.addEventListener('touchend', e => {
    if (!st) return; const { on, dx, id, n, at } = st; if (!on) { st = null; return; }
    const far = Math.abs(dx) >= GO || (Math.abs(dx) >= FLICK && e.timeStamp - at < 250);
    finish(n && far && current() === id ? n.dataset.v : null);
  }, { passive: true });
  root.addEventListener('touchcancel', cancel, { passive: true });
  // 다른 길(메뉴, 뒤로 가기)로 탭이 바뀌면 남은 표시를 치워요
  addEventListener('hashchange', () => { cancel(); ending?.(); root.querySelectorAll('.sw-still:not(.on)').forEach(x => x.classList.remove('sw-still')); });

  // 두 손가락으로 확대한 동안에는 한 손가락으로 화면을 옆으로 옮겨 볼 수 있게 해요
  window.visualViewport?.addEventListener('resize', () => root.classList.toggle('zoomed', visualViewport.scale > 1.02));
}
