// 저장소
// - claude.ai 안에서 열면: Claude 계정 저장소 (data/users/<id>/lists/<이름>/<문서 id>)
// - 그 밖(GitHub Pages 등)에서 firebase-config.js가 채워져 있으면: Firebase Firestore (users/<uid>/<이름>/<문서 id>), 구글 로그인
// - 둘 다 아니면: 이 브라우저(localStorage)
import { firebaseConfig } from './firebase-config.js';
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
  if (cloud) { const { id, ...rest } = o; await cloud.set(n, id, clean(rest)); }
  else saveLocal();
}
export async function del(n, id) {
  const old = data[n].get(id); data[n].delete(id); emit(n);
  if (cloud) await cloud.del(n, id);
  else saveLocal();
  return old;
}
export async function putMany(n, list) { for (const o of list) await put(n, o); }

/** 저장소 연결. onStatus: 'cloud' | 'slow' | 'error' | 'local' | 'login' */
export async function connect(onStatus) {
  const c = window.claude;
  if (c?.use) {
    try {
      const [db, user] = await Promise.all([c.use('db'), c.use('user')]);
      if (db && user) {
        const base = 'data/users/' + await user.id();
        const api = { set: (n, id, v) => db.doc(`${base}/lists/${n}/${id}`).set(v), del: (n, id) => db.doc(`${base}/lists/${n}/${id}`).delete() };
        return subscribe(n => db.collection(`${base}/lists/${n}`), (q, ok, bad) => q.onSnapshot(ok, bad), api, onStatus, 'Claude');
      }
    } catch { }
  }
  if (firebaseConfig) return connectFirebase(onStatus);
  onStatus('local');
}

let fbAuth = null, F = null;
export const provider = () => cloudName;
let cloudName = '';
async function connectFirebase(onStatus) {
  try {
    F = await import('./fb.js');
    const app = F.initializeApp(firebaseConfig);
    fbAuth = F.getAuth(app);
    const fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
    try { await F.getRedirectResult(fbAuth); } catch { }
    let started = false;
    F.onAuthStateChanged(fbAuth, u => {
      if (!u) { if (!started) onStatus('login'); else location.reload(); return; }
      if (started) return; started = true;
      const api = { set: (n, id, v) => F.setDoc(F.doc(fs, 'users', u.uid, n, id), v), del: (n, id) => F.deleteDoc(F.doc(fs, 'users', u.uid, n, id)) };
      user = { email: u.email, uid: u.uid };
      subscribe(n => F.collection(fs, 'users', u.uid, n), (q, ok, bad) => F.onSnapshot(q, ok, bad), api, onStatus, 'Firebase');
    });
  } catch (e) { console.error(e); onStatus('error'); }
}
let user = null;
export const fbUser = () => user;
export async function login() {
  const p = new F.GoogleAuthProvider();
  try { await F.signInWithPopup(fbAuth, p); } catch (e) { if (/popup/.test(e?.code || '')) await F.signInWithRedirect(fbAuth, p); else throw e; }
}
export async function logout() { if (fbAuth) await F.signOut(fbAuth); }

function subscribe(coll, listen, api, onStatus, name) {
  const timer = setTimeout(() => onStatus('slow'), 10000);
  let got = 0;
  for (const n of LISTS) {
    listen(coll(n), s => {
      if (s.metadata?.fromCache && !s.docs.length && !ready[n] && name === 'Claude') return;
      const m = new Map(); for (const d of s.docs) m.set(d.id, { ...d.data(), id: d.id });
      data[n] = m;
      if (!ready[n]) { ready[n] = true; if (++got === LISTS.length) { clearTimeout(timer); cloud = api; mode = 'cloud'; cloudName = name; onStatus('cloud'); } }
      emit(n);
    }, err => { console.error(err); clearTimeout(timer); onStatus('error'); });
  }
}

export async function sampleApi() { try { return await window.claude?.use?.('sample'); } catch { return null; } }

/** 전체 백업 / 복원 */
export const exportAll = () => ({ app: '자산 대시보드', v: 2, at: new Date().toISOString(), ...Object.fromEntries(LISTS.map(n => [n, all(n)])) });
export async function importAll(v) {
  const jobs = [];
  for (const n of LISTS) for (const o of Array.isArray(v[n]) ? v[n] : []) if (o && o.id) jobs.push(put(n, o));
  for (let i = 0; i < jobs.length; i += 50) await Promise.all(jobs.slice(i, i + 50));
  return jobs.length;
}
export async function wipeAll() { for (const n of LISTS) for (const id of [...data[n].keys()]) await del(n, id); }
