// 앱 테마: 색은 css/app.css 의 [data-theme=…] 에 있어요. 이 기기에는 바로 켜지게 localStorage 에, 계정에는 settings/ui.theme 에 저장해요.
// 첫 화면이 깜빡이지 않게 index.html 머리의 짧은 스크립트가 같은 localStorage 값을 먼저 읽어 입혀요.
const THEMES = [['gold', '미드나잇 골드'], ['aurora', '오로라 퍼플'], ['forest', '포레스트'], ['sky', '스카이 블루'], ['blossom', '벚꽃 핑크'],
  ['spring', '봄 · 튤립'], ['summer', '여름 · 바다'], ['autumn', '가을 · 단풍'], ['winter', '겨울 · 눈꽃']];
const KEY = 'theme', root = document.documentElement, known = k => THEMES.some(t => t[0] === k);
let wait = null; // 아직 계정에 저장하지 않은 선택

export const current = () => known(root.dataset.theme) ? root.dataset.theme : 'gold';
function apply(k) {
  root.dataset.theme = k; localStorage.setItem(KEY, k);
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(root).getPropertyValue('--bg').trim(); // 폰 맨 위 상태 표시줄 색
}
export function choose(k) { if (known(k)) { wait = k; apply(k); } }
export const pending = () => wait;
export const saved = () => { wait = null; };
/** 다른 기기에서 고른 테마를 따라가요 */
export function fromAccount(k) { if (!wait && known(k) && k !== current()) apply(k); }
export const card = () => `<div class="card"><h2>앱 테마</h2><p class="mut sm">마음에 드는 모습을 누르면 바로 바뀌어요. 로그인한 다른 기기에도 똑같이 적용돼요.</p>
  <div class="themes" role="radiogroup" aria-label="앱 테마">${THEMES.map(([k, t]) => `<button type="button" role="radio" data-settheme="${k}" aria-checked="${k === current()}"><span class="tpv" data-theme="${k}" aria-hidden="true"><span class="th"><small>번 돈</small><b>+128만</b></span><span class="tc"><i></i><i></i></span><span class="tb"><i></i><i></i><i></i><i></i></span></span><span class="tn">${t}</span></button>`).join('')}</div></div>`;
