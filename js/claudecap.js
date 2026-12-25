// 캡처를 Claude(웹 페이지)가 읽고, 읽은 값만 앱으로 받아 확인 화면에 띄워요.
//   앱 📷 버튼 → Claude 「굴려굴려 캡처 읽기」 페이지에서 사진·부분 고르고 「읽기」
//   → 앱 주소 #cap=<z|j><base64url(JSON {v,k,items})> 로 돌아옴 → 탭별 확인 화면 → 저장
// 추가 요금·API 키 없이 본인 Claude 계정으로 읽어요. # 뒤의 값은 서버로 전송되지 않아요.
import * as db from './db.js?v=202612251100';

const PAGE = 'https://claude.ai/artifact/CX3dBKPJHqdwuxrEbMyb7U';
const OWNER = 'UWcK5RMnfTQnPYfxHeMhQjqJiNB2'; // 이 페이지를 열 수 있는 사람 (firestore.rules 와 같은 값)
export const KINDS = ['book', 'sol', 'yen', 'usd', 'ipo', 'event'];
const KEY = 'capIn';

/** 캡처를 Claude로 읽을까요? 설정에서 고른 값, 없으면 주인 계정만 켜짐 (다른 가입자는 페이지를 열 수 없어요) */
export const on = () => { const v = db.get('settings', 'ui')?.capBy; return v ? v === 'claude' : db.fbUser()?.uid === OWNER; };
export const pageUrl = kind => PAGE + '#' + kind;
/** Claude 캡처 페이지 열기. 누른 순간 바로 불러야 새 창이 막히지 않아요 */
export function openCapture(kind) { const a = document.createElement('a'); a.href = pageUrl(kind); a.target = '_blank'; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove(); }
/** 📷 버튼: Claude로 읽으면 링크, 아니면 사진 고르기 칸 */
export const button = (kind, inputId, text) => on()
  ? `<a class="btn pri" href="${pageUrl(kind)}" target="_blank" rel="noopener">${text}</a>`
  : `<label class="btn pri file">${text}<input type="file" id="${inputId}" accept="image/*" multiple hidden></label>`;

/* ---------- 받기 ---------- */
/** 주소에 값이 실려 왔으면 잠깐 보관하고(로그인·불러오기 뒤에 쓰려고) 갈 탭 이름을 돌려줘요 */
export function stash(hash) {
  const m = String(hash).match(/^#cap=([zj])([\w-]+)$/); if (!m) return false;
  try { sessionStorage.setItem(KEY, m[1] + m[2]); } catch { }
  return true;
}
export async function decode(code) {
  const s = atob(code.slice(1).replace(/-/g, '+').replace(/_/g, '/')); let b = Uint8Array.from(s, c => c.charCodeAt(0));
  if (code[0] === 'z') b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
  const o = JSON.parse(new TextDecoder().decode(b));
  if (!KINDS.includes(o?.k) || !Array.isArray(o.items)) throw new Error('format');
  return { kind: o.k, items: o.items.filter(x => x && typeof x === 'object').slice(0, 200) };
}
/** 보관해 둔 값 꺼내기 (한 번만). 없으면 null, 깨졌으면 { bad: true } */
export async function take() {
  let c = null; try { c = sessionStorage.getItem(KEY); sessionStorage.removeItem(KEY); } catch { }
  if (!c) return null;
  try { return await decode(c); } catch (e) { console.error(e); return { bad: true }; }
}
