#!/usr/bin/env python3
"""부수입 AI(Claude 페이지) ↔ 굴려굴려(Firebase) 연결용 도구. 예약 작업이 1시간마다 씁니다.

  python3 tools/solsync.py mirror
      → 앱 주인의 부수입 기록을 부수입 AI 페이지의 sol/mirror 문서 모양(JSON)으로 출력
        {"at":ms,"me":"..","members":[{"id","label"}],"rows":"날짜|in/out|분류|어디서|금액|누구|메모\\n..."}
  python3 tools/solsync.py push '<{"id":"..","items":[...]}>'
      → 부수입 AI 에서 보낸 기록 묶음을 users/<주인>/solInbox/<id> 에 저장 (앱에서 확인 후 저장)
"""
import json, subprocess, sys, time, os, re

OWNER = 'UWcK5RMnfTQnPYfxHeMhQjqJiNB2'
FS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fs.py')

def fs(*a):
    r = subprocess.run([sys.executable, FS, *a], capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr or r.stdout)
    try: return json.loads(r.stdout or 'null')
    except ValueError: return r.stdout.strip()

def clean(s): return re.sub(r'[|\n\r]+', ' ', str(s or '')).strip()

def mirror():
    s = fs('get', OWNER, 'settings/sol') or {}
    book = s.get('book')
    if book:
        ents, mems = fs('list', '-', f'books/{book}/solEntries'), fs('list', '-', f'books/{book}/solMembers')
    else:
        ents, mems = fs('list', OWNER, 'solEntries'), fs('list', OWNER, 'solMembers')
    ents.sort(key=lambda e: e.get('date') or '')
    rows = '\n'.join('|'.join([clean(e.get('date')), 'out' if e.get('kind') == 'out' else 'in', clean(e.get('cat')), clean(e.get('source')),
                               str(round(abs(float(e.get('amount') or 0)))), clean(e.get('who')), clean(e.get('memo'))[:60]]) for e in ents)
    members = [{'id': m['id'], 'label': m.get('label') or '가족'} for m in sorted(mems, key=lambda m: m.get('order', 99))]
    print(json.dumps({'at': int(time.time() * 1000), 'me': s.get('me') or 'me', 'members': members, 'rows': rows}, ensure_ascii=False))

def push(raw):
    j = json.loads(raw)
    bid = re.sub(r'[^a-zA-Z0-9-]', '', str(j['id']))[:40]
    items = [{k: it.get(k) for k in ('id', 'who', 'date', 'kind', 'cat', 'source', 'amount', 'memo')} for it in j.get('items', []) if isinstance(it, dict)]
    if not bid or not items: sys.exit('빈 묶음')
    fs('set', OWNER, f'solInbox/{bid}', json.dumps({'items': items, 'at': int(j.get('at') or time.time() * 1000)}, ensure_ascii=False))
    print('OK', bid, len(items))

if __name__ == '__main__':
    {'mirror': lambda: mirror(), 'push': lambda: push(sys.argv[2])}[sys.argv[1]]()
