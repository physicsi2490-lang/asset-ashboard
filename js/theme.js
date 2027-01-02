// 앱 테마: 색은 css/app.css, 글꼴·모양까지 바뀌는 꾸미기 테마는 css/deco.css 의 [data-theme=…] 에 있어요. 이 기기에는 바로 켜지게 localStorage 에, 계정에는 settings/ui.theme 에 저장해요.
// 첫 화면이 깜빡이지 않게 index.html 머리의 짧은 스크립트가 같은 localStorage 값을 먼저 읽어 입혀요.
// 기본 테마 = 앱을 처음 만들었을 때 모습(2026-12-12 첫 버전과 같은 색·글꼴). 바꾸거나 지우지 마세요
const BASE = ['gold', '처음 모습 그대로', '앱을 처음 만들었을 때의 남색 바탕과 금색'];
const THEMES = [BASE, ['aurora', '오로라 퍼플'], ['forest', '포레스트'], ['sky', '스카이 블루'], ['blossom', '벚꽃 핑크'],
  ['spring', '봄 · 튤립'], ['summer', '여름 · 바다'], ['autumn', '가을 · 단풍'], ['winter', '겨울 · 눈꽃']];
// 꾸미기 테마 [이름, 한 줄 설명]. 글꼴은 고른 사람만 받아요 (index.html 의 themeFont)
const DECO = [['diary', '다꾸 노트', '손글씨와 마스킹테이프'], ['ribbon', '딸기 리본', '체크무늬와 리본'], ['candy', '솜사탕 젤리', '말랑말랑 동글동글'], ['letter', '부티크 레터', '우아한 편지지와 명조'], ['retro', '레트로 미니룸', '옛날 컴퓨터 창과 도트']];
const isDeco = k => DECO.some(t => t[0] === k);
const KEY = 'theme', root = document.documentElement, known = k => isDeco(k) || THEMES.some(t => t[0] === k);
let wait = null; // 아직 계정에 저장하지 않은 선택

export const current = () => known(root.dataset.theme) ? root.dataset.theme : 'gold';
function apply(k) {
  window.themeFont?.(k); root.dataset.theme = k; localStorage.setItem(KEY, k);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim(); // 폰 맨 위 상태 표시줄 색
}
export function choose(k) { if (known(k)) { wait = k; apply(k); } }
export const pending = () => wait;
export const saved = () => { wait = null; };
/** 다른 기기에서 고른 테마를 따라가요 */
export function fromAccount(k) { if (!wait && known(k) && k !== current()) apply(k); }
const tile = ([k, t, d]) => `<button type="button" role="radio" data-settheme="${k}" aria-checked="${k === current()}"><span class="tpv" data-theme="${k}" aria-hidden="true"><span class="th"><small>번 돈</small><b>+128만</b></span><span class="tc"><i></i><i></i></span><span class="tb"><i></i><i></i><i></i><i></i></span></span><span class="tn"><span class="tnf"${isDeco(k) ? ` style="font-family:'T ${k}'"` : ''}>${t}</span>${d ? `<small>${d}</small>` : ''}</span></button>`;
export function card() {
  DECO.forEach(([k]) => window.themeFont?.(k)); // 미리보기를 그 글꼴로 보여 줘요
  return `<div class="card" role="radiogroup" aria-label="앱 테마"><h2>기본 테마</h2><p class="mut sm">누르면 바로 바뀌고, 로그인한 다른 기기에도 똑같이 적용돼요.</p>
  <div class="themes base">${tile(BASE)}</div>
  <h3 class="thh">꾸미기 테마</h3><p class="mut sm">글꼴, 카드와 버튼 모양, 메뉴 그림까지 통째로 바뀌어요.</p>
  <div class="themes deco">${DECO.map(tile).join('')}</div>
  <h3 class="thh">색 테마</h3><p class="mut sm">기본 모습 그대로 색과 그림만 바뀌어요.</p><div class="themes">${THEMES.slice(1).map(tile).join('')}</div></div>`;
}
/* 꾸미기 테마에서는 버튼을 누를 때 작은 조각이 톡 튀어요 (모양은 --spark) */
document.addEventListener('click', e => {
  if (!e.detail || !isDeco(current()) || !e.target.closest?.('.nav a,button.pri,.fab,[data-settheme]') || matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const cs = getComputedStyle(root), ch = cs.getPropertyValue('--spark').replace(/["']/g, '').trim(), col = ['--gold', '--s2', '--s4', '--s7'];
  for (let i = 0; i < 6; i++) {
    const s = document.createElement('span'), a = -Math.PI * (.12 + .76 * i / 5), r = 34 + Math.random() * 22; s.className = 'spark'; s.textContent = ch; s.setAttribute('aria-hidden', 'true');
    s.style.cssText = `left:${e.clientX}px;top:${e.clientY}px;color:var(${col[i % 4]});--sx:${(Math.cos(a) * r).toFixed(0)}px;--sy:${(Math.sin(a) * r).toFixed(0)}px;--sr:${(Math.random() * 90 - 45).toFixed(0)}deg`;
    document.body.append(s); setTimeout(() => s.remove(), 700);
  }
}, true);
