// 저장소: claude.ai 안에서 열면 계정 클라우드(폰·태블릿 자동 동기화), 그 밖에서는 이 브라우저(localStorage)
// 모든 목록은 data/users/<내 id>/lists/<이름>/<문서 id> 에 문서 하나씩 저장합니다.
export const LISTS = ['accounts', 'history', 'settings', 'yenLots', 'yenRates', 'ipos', 'ipoFeed', 'loans', 'brokers', 'solEntries', 'solMembers'];

const LS = 'asset-dashboard-v2';
const data = Object.fromEntries(LISTS.map(n => [n, new Map()]));
let cloud = null, base = '', listeners = [], mode = 'local';
const ready = {};

export const all = n => [...data[n].values()];
export const get = (n, id) => data[n].get(id);
export const storeMode = () => mode;
export const onChange = cb => listeners.push(cb);
const emit = n => listeners.forEach(cb => cb(n));

function loadLocal() {
  try {
    const j = JSON.parse(localStorage.getItem(LS) || '{}');
    for (const n of LISTS) for (const o of j[n] || []) data[n].set(o.id, o);
  } catch { }
}
function saveLocal() {
  if (mode !== 'local') return;
  try { localStorage.setItem(LS, JSON.stringify(Object.fromEntries(LISTS.map(n => [n, all(n)])))); } catch { }
}
loadLocal();

const clean = o => JSON.parse(JSON.stringify(o));
export async function put(n, o) {
  data[n].set(o.id, o); emit(n);
  if (cloud) { const { id, ...rest } = o; await cloud.doc(`${base}/lists/${n}/${id}`).set(clean(rest)); }
  else saveLocal();
}
export async function del(n, id) {
  const old = data[n].get(id); data[n].delete(id); emit(n);
  if (cloud) await cloud.doc(`${base}/lists/${n}/${id}`).delete();
  else saveLocal();
  return old;
}
export async function putMany(n, list) { for (const o of list) await put(n, o); }

/** claude.ai 저장소 연결. 연결되면 'cloud', 아니면 'local' */
export async function connect(onStatus) {
  const c = window.claude;
  if (!c?.use) { onStatus('local'); return; }
  try {
    const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
    if (!db || !user) { onStatus('local'); return; }
    base = 'data/users/' + await user.id();
    const timer = setTimeout(() => onStatus('slow'), 10000);
    let got = 0;
    for (const n of LISTS) {
      db.collection(`${base}/lists/${n}`).onSnapshot(s => {
        if (s.metadata?.fromCache && !s.docs.length && !ready[n]) return;
        const m = new Map(); for (const d of s.docs) m.set(d.id, { ...d.data(), id: d.id });
        data[n] = m;
        if (!ready[n]) { ready[n] = true; if (++got === LISTS.length) { clearTimeout(timer); cloud = db; mode = 'cloud'; onStatus('cloud'); } }
        emit(n);
      }, () => { clearTimeout(timer); onStatus('error'); });
    }
  } catch { onStatus('local'); }
}

export async function sampleApi() { try { return await window.claude?.use?.('sample'); } catch { return null; } }

/** 전체 백업 / 복원 */
export const exportAll = () => ({ app: '자산 대시보드', v: 2, at: new Date().toISOString(), ...Object.fromEntries(LISTS.map(n => [n, all(n)])) });
export async function importAll(v) {
  let k = 0;
  for (const n of LISTS) for (const o of Array.isArray(v[n]) ? v[n] : []) if (o && o.id) { await put(n, o); k++; }
  return k;
}
export async function wipeAll() { for (const n of LISTS) for (const id of [...data[n].keys()]) await del(n, id); }
