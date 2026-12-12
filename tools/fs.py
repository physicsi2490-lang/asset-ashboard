#!/usr/bin/env python3
"""자동 작업(예약 작업)이 Firebase Firestore를 읽고 쓰는 작은 도구.

필요한 환경 변수: FB_API_KEY, FB_PROJECT_ID, FB_BOT_PASSWORD (봇 이메일은 BOT_EMAIL, 보안 규칙과 같아야 함)
사용법 (경로는 users/<uid>/ 아래 "목록/문서" 형식. uid 자리에 - 를 쓰면 최상위 경로, 예: - shared/ipo/feed):
  python3 tools/fs.py list  <uid> yenLots            → JSON 배열 [{id, ...}]
  python3 tools/fs.py get   <uid> settings/yen       → JSON 객체 (없으면 null)
  python3 tools/fs.py set   <uid> yenRates/2026-12-12 '{"rate":822.4}'   → 문서 전체 덮어쓰기
  python3 tools/fs.py merge <uid> settings/yen '{"tossOffset":0.17}'     → 주어진 필드만 바꾸기
"""
import json, os, sys, urllib.request, urllib.parse

BOT_EMAIL = 'gulyeo-bot@example.com'

def _req(url, data=None, method=None, token=None):
    h = {'Content-Type': 'application/json'}
    if token: h['Authorization'] = 'Bearer ' + token
    r = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None, headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=30) as res: return json.loads(res.read() or b'{}')
    except urllib.error.HTTPError as e:
        if e.code == 404: return None
        sys.exit(f'HTTP {e.code}: {e.read().decode()[:500]}')

def token():
    k = os.environ['FB_API_KEY']
    j = _req(f'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key={k}',
             {'email': BOT_EMAIL, 'password': os.environ['FB_BOT_PASSWORD'], 'returnSecureToken': True})
    return j['idToken']

def enc(v):
    if v is None: return {'nullValue': None}
    if isinstance(v, bool): return {'booleanValue': v}
    if isinstance(v, int): return {'integerValue': str(v)}
    if isinstance(v, float): return {'doubleValue': v}
    if isinstance(v, str): return {'stringValue': v}
    if isinstance(v, list): return {'arrayValue': {'values': [enc(x) for x in v]}}
    if isinstance(v, dict): return {'mapValue': {'fields': {k: enc(x) for k, x in v.items()}}}
    raise TypeError(type(v))

def dec(v):
    t, x = next(iter(v.items()))
    if t == 'nullValue': return None
    if t == 'integerValue': return int(x)
    if t == 'arrayValue': return [dec(y) for y in x.get('values', [])]
    if t == 'mapValue': return {k: dec(y) for k, y in x.get('fields', {}).items()}
    return x

def doc_out(d):
    return {'id': d['name'].rsplit('/', 1)[1], **{k: dec(v) for k, v in d.get('fields', {}).items()}}

def main():
    cmd, uid, path = sys.argv[1:4]
    base = f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/" + (path if uid == '-' else f"users/{uid}/{path}")
    t = token()
    if cmd == 'list':
        out, page = [], ''
        while True:
            j = _req(base + '?pageSize=300' + (f'&pageToken={page}' if page else ''), token=t) or {}
            out += [doc_out(d) for d in j.get('documents', [])]
            page = j.get('nextPageToken')
            if not page: break
        print(json.dumps(out, ensure_ascii=False))
    elif cmd == 'get':
        j = _req(base, token=t); print(json.dumps(doc_out(j) if j else None, ensure_ascii=False))
    elif cmd in ('set', 'merge'):
        data = json.loads(sys.argv[4]); data.pop('id', None)
        url = base
        if cmd == 'merge': url += '?' + '&'.join('updateMask.fieldPaths=' + urllib.parse.quote(f'`{k}`' if not k.isidentifier() else k) for k in data)
        j = _req(url, {'fields': {k: enc(v) for k, v in data.items()}}, method='PATCH', token=t)
        print('ok', j['name'].rsplit('/', 1)[1])
    else: sys.exit('unknown command')

if __name__ == '__main__': main()
