// 저장소
// - claude.ai 안에서 열면: Claude 계정 저장소 (data/users/<id>/lists/<이름>/<문서 id>)
// - 그 밖(GitHub Pages 등)에서 firebase-config.js가 채워져 있으면: Firebase Firestore (users/<uid>/<이름>/<문서 id>), 구글 로그인
// - 공모주 일정은 shared/ipo/feed (모두 함께 봄), 부수입은 공유 중이면 books/<코드>/
// - 둘 다 아니면: 이 브라우저(localStorage)
import { firebaseConfig } from './firebase-config.js?v=202701020945';
export const LISTS = ['accounts', 'history', 'settings', 'yenLots', 'yenRates', 'usdLots', 'usdRates', 'ipos', 'ipoFeed', 'loans', 'brokers', 'events', 'eventFeed', 'cards', 'mvno', 'mvnoLog', 'solEntries', 'solMembers', 'solInbox', 'book', 'prices'];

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
  if (cloud) { if (READONLY(n)) return; const { id, ...rest } = o; await cloud.set(n, id, clean(rest)); }
  else saveLocal();
}
export async function del(n, id) {
  const old = data[n].get(id); data[n].delete(id); emit(n);
  if (cloud) { if (!READONLY(n)) await cloud.del(n, id); }
  else saveLocal();
  return old;
}
/** 여러 문서를 한 번에 저장: [[목록, id, 값 또는 null(지우기)], …]. Firebase에서는 모두 저장되거나 모두 안 되거나 둘 중 하나예요 */
export async function putAll(items) {
  for (const [n, id, o] of items) o ? data[n].set(id, o) : data[n].delete(id);
  for (const n of new Set(items.map(x => x[0]))) emit(n);
  if (!cloud) return saveLocal();
  const body = o => { const { id, ...rest } = o; return clean(rest); };
  if (cloudName !== 'Firebase') { for (const [n, id, o] of items) await (o ? cloud.set(n, id, body(o)) : cloud.del(n, id)); return; }
  const b = F.writeBatch(FS);
  for (const [n, id, o] of items) { const r = F.doc(FS, ...fbPath(n), id); o ? b.set(r, body(o)) : b.delete(r); }
  await b.commit();
}
/** 서버의 최신 값을 읽어 make(get)이 돌려준 것만 저장. 인터넷이 끊겨 최신 값을 모르면 저장하지 않고 false */
export async function freshSave(refs, make) {
  let read = get;
  if (cloudName === 'Firebase') {
    const m = new Map();
    for (const [n, id] of refs) { const s = await F.getDoc(F.doc(FS, ...fbPath(n), id)); if (s.metadata.fromCache) return false; if (s.exists()) m.set(n + '/' + id, { ...s.data(), id }); }
    read = (n, id) => m.get(n + '/' + id);
  }
  const items = make(read); if (!items) return false;
  await putAll(items); return true;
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

let fbAuth = null, F = null, FS = null, user = null, cloudName = '';
export const provider = () => cloudName;
export const fbUser = () => user;
// 부수입 공유: settings/sol.book 이 있으면 부수입 두 목록은 books/<book>/ 아래에서 함께 씁니다.
// 공모주 일정(ipoFeed)은 모두가 같이 보는 shared/ipo/feed 에 있고, 자동 작업만 씁니다.
const SOL = ['solEntries', 'solMembers'];
let book = null, bookInfo = null, bookUnsub = null, rewatch = null;
export const shareState = () => ({ book, info: bookInfo });
function fbPath(n) {
  if (n === 'ipoFeed') return ['shared', 'ipo', 'feed'];
  if (n === 'eventFeed') return ['shared', 'event', 'feed'];
  if (n === 'prices') return ['shared', 'prices', 'items'];
  if (book && SOL.includes(n)) return ['books', book, n];
  return ['users', user.uid, n];
}
const READONLY = n => cloudName === 'Firebase' && (n === 'ipoFeed' || n === 'prices' || n === 'eventFeed');
/** 보유 종목 코드를 시세 갱신 목록에 올림 (누가 가졌는지는 남기지 않음) */
/** 국내 종목 전체 목록 (예약 작업이 shared/stocklist/items/all 에 "코드|이름" 줄로 넣어 둬요). 하루 동안 기기에 보관 */
export async function stockList() {
  let c = null; try { c = JSON.parse(localStorage.getItem('stocklist') || 'null'); } catch { }
  if (cloudName === 'Firebase' && (!c || Date.now() - c.got > 864e5)) {
    try { const s = await F.getDoc(F.doc(FS, 'shared', 'stocklist', 'items', 'all')); if (s.exists()) { c = { got: Date.now(), data: s.data().data || '' }; localStorage.setItem('stocklist', JSON.stringify(c)); } } catch (e) { console.error(e); }
  }
  return (c?.data || '').split('\n').map(l => l.split('|')).filter(x => x.length >= 2 && x[0]);
}
/** 이미 상장한 공모주 목록 [이름, 공모가, 상장일, 주관사, 청약 시작, 청약 마감, 환불일] (tools/ipodir.py가 shared/ipo/dir/all 에 넣어 둬요). 하루 동안 기기에 보관 */
export async function ipoDir() {
  let c = null; try { c = JSON.parse(localStorage.getItem('ipodir3') || 'null'); } catch { }
  if (cloudName === 'Firebase' && (!c || Date.now() - c.got > 864e5)) {
    try { const s = await F.getDoc(F.doc(FS, 'shared', 'ipo', 'dir', 'all')); if (s.exists()) { c = { got: Date.now(), data: [s.data().data, s.data().up].filter(Boolean).join('\n') }; localStorage.setItem('ipodir3', JSON.stringify(c)); } } catch (e) { console.error(e); }
  }
  return (c?.data || '').split('\n').map(l => l.split('|')).filter(x => x.length >= 3);
}
export async function wantPrice(code, market) {
  if (cloudName !== 'Firebase' || !/^[0-9A-Z가-힣.&\-]{1,12}$/.test(code)) return;
  try { await F.setDoc(F.doc(FS, 'shared', 'prices', 'want', code), { code, market, at: Date.now() }); } catch (e) { console.error(e); }
}
async function connectFirebase(onStatus) {
  try {
    F = await import('./fb.js?v=202701020945');
    const app = F.initializeApp(firebaseConfig);
    fbAuth = F.getAuth(app);
    FS = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
    try { await F.getRedirectResult(fbAuth); } catch { }
    let started = false;
    F.onAuthStateChanged(fbAuth, u => {
      if (!u) { if (!started) onStatus('login'); else location.reload(); return; }
      if (started) return; started = true;
      user = { email: u.email, uid: u.uid, name: u.displayName || (u.email || '').split('@')[0] || '친구' };
      const api = { set: (n, id, v) => F.setDoc(F.doc(FS, ...fbPath(n), id), v), del: (n, id) => F.deleteDoc(F.doc(FS, ...fbPath(n), id)) };
      subscribe(n => F.collection(FS, ...fbPath(n)), (q, ok, bad) => F.onSnapshot(q, ok, bad), api, onStatus, 'Firebase');
      countMe();
      onChange(n => { if (n === 'settings') { useBook(get('settings', 'sol')?.book || null); useHome(get('settings', 'home')?.home || null); } });
    });
  } catch (e) { console.error(e); onStatus('error'); }
}
/* 가입자 수: stats/users {count} 숫자 하나만 모두가 읽어요. 누가 가입했는지는 보이지 않아요.
   처음 로그인한 사람은 stats/users/joined/<uid> 표시를 남기면서 숫자를 1 올려요 (규칙이 한 사람당 한 번만 허용). */
let members = null;
export const memberCount = () => members;
async function countMe() {
  const sref = F.doc(FS, 'stats', 'users'), mref = F.doc(FS, 'stats', 'users', 'joined', user.uid), key = 'joined-' + user.uid;
  F.onSnapshot(sref, d => { members = d.exists() ? d.data().count || 0 : 0; emit('stats'); }, () => { });
  if (localStorage.getItem(key)) return;
  for (let i = 0; i < 6; i++) {
    try {
      const m = await F.getDoc(mref);
      if (m.exists()) break;
      const s = await F.getDoc(sref), n = (s.exists() ? s.data().count || 0 : 0) + 1;
      const b = F.writeBatch(FS); b.set(mref, { at: Date.now() }); b.set(sref, { count: n }); await b.commit();
      break;
    } catch (e) { if (i === 5) { console.error(e); return; } await new Promise(r => setTimeout(r, 400 + Math.random() * 1200)); }
  }
  localStorage.setItem(key, '1');
}
function useBook(b) {
  if (b === book) return;
  book = b; bookInfo = null; bookUnsub?.(); bookUnsub = null;
  if (b) bookUnsub = F.onSnapshot(F.doc(FS, 'books', b), d => { bookInfo = d.exists() ? d.data() : null; emit('book'); }, () => { bookInfo = null; emit('book'); });
  for (const n of SOL) rewatch?.(n);
  emit('book');
}
export async function login() {
  const p = new F.GoogleAuthProvider();
  try { await F.signInWithPopup(fbAuth, p); } catch (e) { if (/popup/.test(e?.code || '')) await F.signInWithRedirect(fbAuth, p); else throw e; }
}
export async function logout() { if (fbAuth) await F.signOut(fbAuth); }

/* ---------- 부수입 공유 ---------- */
async function copyInto(b, entries, members) {
  const items = [...members.map(o => ['solMembers', o]), ...entries.map(o => ['solEntries', o])];
  for (let i = 0; i < items.length; i += 400) {
    const wb = F.writeBatch(FS);
    for (const [n, o] of items.slice(i, i + 400)) { const { id, ...rest } = o; wb.set(F.doc(FS, 'books', b, n, id), clean(rest)); }
    await wb.commit();
  }
}
const solSet = () => get('settings', 'sol') || { id: 'sol' };
/** 새 공유 장부 만들기: 지금 내 부수입 기록을 그대로 옮겨 갑니다. */
export async function createBook() {
  const ref = F.doc(F.collection(FS, 'books')), me = solSet().me || 'me';
  await F.setDoc(ref, { owner: user.uid, members: [user.uid], names: { [user.uid]: user.name }, created: Date.now() });
  const ms = all('solMembers'); const mine = ms.find(m => m.id === me);
  const members = [...ms.filter(m => m.id !== me), { ...(mine || { id: me }), label: mine && mine.label !== '나' ? mine.label : user.name, uid: user.uid }];
  await copyInto(ref.id, all('solEntries'), members);
  await put('settings', { ...solSet(), me, book: ref.id });
  return ref.id;
}
/** 초대 코드로 참여. withMine이면 내 기존 기록도 함께 옮겨 갑니다. */
export async function joinBook(code, withMine) {
  code = String(code || '').trim().replace(/^.*join=/, '');
  if (!/^[A-Za-z0-9]{15,40}$/.test(code)) throw new Error('code');
  const ref = F.doc(FS, 'books', code), d = await F.getDoc(ref);
  if (!d.exists()) throw new Error('code');
  if (!(d.data().members || []).includes(user.uid)) await F.updateDoc(ref, { members: F.arrayUnion(user.uid), ['names.' + user.uid]: user.name });
  const oldMe = solSet().me || 'me', me = 'u-' + user.uid.slice(0, 10);
  const members = [{ id: me, label: user.name, uid: user.uid }];
  let entries = [];
  if (withMine) {
    members.push(...all('solMembers').filter(m => m.id !== oldMe).map(m => ({ ...m, id: m.id === 'me' ? 'm-' + user.uid.slice(0, 6) : m.id })));
    entries = all('solEntries').map(e => ({ ...e, who: e.who === oldMe ? me : e.who === 'me' ? 'm-' + user.uid.slice(0, 6) : e.who }));
  }
  await copyInto(code, entries, members);
  await put('settings', { ...solSet(), me, book: code, personalMe: oldMe });
}
/** 공유 그만하기: 내 개인 장부로 돌아갑니다 (공유 장부의 기록은 남아요). */
export async function leaveBook() {
  const b = book, s = solSet();
  try { await F.updateDoc(F.doc(FS, 'books', b), { members: F.arrayRemove(user.uid) }); } catch (e) { console.error(e); }
  const { book: _, personalMe, ...rest } = s;
  await put('settings', { ...rest, me: personalMe || (s.me?.startsWith('u-') ? 'me' : s.me) || 'me' });
}

/* ---------- 가계부 함께 보기 (homes/<id>) ----------
   서로 승인한 사람끼리(초대 링크 → 참여 요청 → 기존 참여자가 승인) 주·달·분류별 합계만 나눠 봐요.
   각자의 자세한 내역(메모 등)은 공유되지 않아요. 내 합계는 homes/<id>/sums/<내 uid> 에 올립니다. */
let home = null, homeInfo = null, homeUnsub = null, sumsUnsub = null, sums = {}, notesUnsub = null, notes = {}; // notes: Claude가 쓴 매주·매달 코멘트
export const homeState = () => ({ home, info: homeInfo, me: user?.uid, sums, notes, can: cloudName === 'Firebase' && !!user });
function useHome(h) {
  if (h === home) return;
  home = h; homeInfo = null; sums = {}; homeUnsub?.(); homeUnsub = null; sumsUnsub?.(); sumsUnsub = null; notes = {}; notesUnsub?.(); notesUnsub = null;
  if (h) homeUnsub = F.onSnapshot(F.doc(FS, 'homes', h), d => {
    homeInfo = d.exists() ? d.data() : null;
    const member = !!homeInfo?.members?.includes(user.uid);
    if (member && !sumsUnsub) sumsUnsub = F.onSnapshot(F.collection(FS, 'homes', h, 'sums'), s => { sums = Object.fromEntries(s.docs.map(x => [x.id, x.data()])); emit('home'); }, e => { console.error('sums', e); });
    // 못 읽으면(보안 규칙을 아직 안 바꿨을 때) 앱이 계산한 코멘트를 보여 줘요
    if (member && !notesUnsub) notesUnsub = F.onSnapshot(F.collection(FS, 'homes', h, 'notes'), s => { notes = Object.fromEntries(s.docs.map(x => [x.id, x.data()])); emit('home'); }, () => { notes = {}; });
    if (!member && notesUnsub) { notesUnsub(); notesUnsub = null; notes = {}; }
    if (!member && sumsUnsub) { sumsUnsub(); sumsUnsub = null; sums = {}; }
    emit('home');
  }, () => { homeInfo = null; emit('home'); });
  emit('home');
}
const homeId = c => { c = String(c || '').trim().replace(/^.*homejoin=/, ''); if (!/^[A-Za-z0-9]{15,40}$/.test(c)) throw new Error('code'); return c; };
export async function homeCreate() {
  const ref = F.doc(F.collection(FS, 'homes'));
  await F.setDoc(ref, { owner: user.uid, members: [user.uid], pending: [], names: { [user.uid]: user.name }, created: Date.now() });
  await put('settings', { id: 'home', home: ref.id }); return ref.id;
}
export async function homePeek(code) { const d = await F.getDoc(F.doc(FS, 'homes', homeId(code))); return d.exists() ? d.data() : null; }
export async function homeRequest(code) {
  const id = homeId(code), ref = F.doc(FS, 'homes', id), d = await F.getDoc(ref);
  if (!d.exists()) throw new Error('code');
  const v = d.data();
  if (!v.members.includes(user.uid) && !(v.pending || []).includes(user.uid)) await F.updateDoc(ref, { pending: F.arrayUnion(user.uid), ['names.' + user.uid]: user.name });
  await put('settings', { id: 'home', home: id });
}
export async function homeApprove(uid, ok) {
  const ref = F.doc(FS, 'homes', home);
  await F.updateDoc(ref, ok ? { pending: F.arrayRemove(uid), members: F.arrayUnion(uid) } : { pending: F.arrayRemove(uid) });
}
export async function homeLeave() {
  const h = home;
  try { const ref = F.doc(FS, 'homes', h); if (homeInfo?.members?.includes(user.uid)) { try { await F.deleteDoc(F.doc(FS, 'homes', h, 'sums', user.uid)); } catch { } await F.updateDoc(ref, { members: F.arrayRemove(user.uid) }); } else if (homeInfo?.pending?.includes(user.uid)) await F.updateDoc(ref, { pending: F.arrayRemove(user.uid) }); } catch (e) { console.error(e); }
  await del('settings', 'home');
}
let lastSums = '';
export async function homePublish(v) {
  if (!home || !homeInfo?.members?.includes(user.uid)) return;
  const j = JSON.stringify(v); if (j === lastSums) return; lastSums = j;
  try { await F.setDoc(F.doc(FS, 'homes', home, 'sums', user.uid), { ...clean(v), name: user.name, at: Date.now() }); } catch (e) { console.error(e); lastSums = ''; }
}

function subscribe(coll, listen, api, onStatus, name) {
  const timer = setTimeout(() => onStatus('slow'), 10000);
  let got = 0; const unsub = {};
  const watch = n => {
    unsub[n]?.();
    const ok = s => {
      if (s.metadata?.fromCache && !s.docs.length && !ready[n] && name === 'Claude') return;
      const m = new Map(); for (const d of s.docs) m.set(d.id, { ...d.data(), id: d.id });
      data[n] = m;
      if (!ready[n]) { ready[n] = true; if (++got === LISTS.length) { clearTimeout(timer); cloud = api; mode = 'cloud'; cloudName = name; onStatus('cloud'); } }
      emit(n);
    };
    unsub[n] = listen(coll(n), ok, err => {
      console.error(n, err);
      if (n === 'ipoFeed' || n === 'prices' || n === 'eventFeed' || (book && SOL.includes(n))) { data[n] = new Map(); if (!ready[n]) ok({ docs: [] }); else emit(n); return; }
      clearTimeout(timer); onStatus('error');
    });
  };
  rewatch = watch;
  for (const n of LISTS) watch(n);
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
export async function wipeAll() { for (const n of LISTS.filter(n => !READONLY(n) && !(book && SOL.includes(n)))) for (const id of [...data[n].keys()]) await del(n, id); }
