#!/usr/bin/env python3
"""함께 쓰는 가계부 코멘트(매주·매달)에 쓸 숫자를 뽑고, 다 쓴 글을 저장하는 도구.
두 사람이 같이 보는 글이라 서로 나눈 합계(homes/<id>/sums)만 읽어요. 개인 가계부 내역·자산·대출은 읽지 않아요. 쓰기는 homes/<id>/notes 뿐.

  python3 tools/homenote.py stats <uid> week|month              → 지난주(월~일) 또는 지난달의 둘이 합친 숫자 JSON
  python3 tools/homenote.py save  <uid> week|month note.json    → {"points": [문장…], "tips": [문장…]} 저장
"""
import json, os, subprocess, sys, time
from datetime import date, datetime, timedelta, timezone

FS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fs.py')
FIXED = ['주거·관리비', '통신', '보험', '구독']
TODAY = datetime.now(timezone(timedelta(hours=9))).date()
MON = TODAY - timedelta(days=TODAY.weekday() + 7)   # 지난주 월요일

def fs(*a):
    r = subprocess.run([sys.executable, FS, *a], capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr.strip() or 'fs.py 실패')
    return r.stdout

def back(ym, k):
    n = int(ym[:4]) * 12 + int(ym[5:]) - 1 - k
    return f'{n // 12}-{n % 12 + 1:02d}'

LAST = back(TODAY.isoformat()[:7], 1)

def home(uid):
    h = (json.loads(fs('get', uid, 'settings/home')) or {}).get('home') or sys.exit('함께 쓰는 가계부 없음')
    d = json.loads(fs('get', '-', f'homes/{h}')) or {}
    if len(d.get('members') or []) < 2: sys.exit('아직 혼자 쓰는 가계부')
    return h, d

def joined(sums, store, key):
    """둘이 합친 숫자. 누가 얼마 썼는지는 일부러 내보내지 않아요."""
    l = [s[store][key] for s in sums if key in (s.get(store) or {})]
    t = lambda k: round(sum(v.get(k) or 0 for v in l)); i, o = t('i'), t('o'); cats = {}
    for v in l:
        for c, x in (v.get('c') or {}).items():
            if c.startswith('out:'): cats[c[4:]] = cats.get(c[4:], 0) + round(x)
    return {'수입': i, '지출': o, '남은돈': i - o, '지출건수': sum(v.get('n', 10 if v.get('o') else 0) for v in l), '저축률%': round((i - o) / i * 100) if i > 0 else None,
            '공동지출': t('j'), '고정비': sum(cats.get(c, 0) for c in FIXED), '분류별지출': dict(sorted(cats.items(), key=lambda x: -x[1]))}

def fair(sums, store, key, least):
    """앱(js/homenote.js)과 같은 기준: 모두가 가계부를 쓴 주·달만 비교해요"""
    return all(((s.get(store) or {}).get(key) or {}).get('o', 0) > 0 for s in sums) and joined(sums, store, key)['지출건수'] >= least

def stats(uid, kind):
    h, d = home(uid); store = 'weeks' if kind == 'week' else 'months'
    by = {s['id']: s for s in json.loads(fs('list', '-', f'homes/{h}/sums'))}; sums = [by.get(m, {}) for m in d['members']]
    if any(not s.get(store) for s in sums): sys.exit('아직 숫자를 올리지 않은 사람이 있음 (앱을 한 번 열어야 함)')
    at = min(s.get('at') or 0 for s in sums)
    out = {'오늘': TODAY.isoformat(), '두 사람 숫자가 모두 올라온 시각': datetime.fromtimestamp(at / 1000, timezone(timedelta(hours=9))).strftime('%Y-%m-%d %H:%M')}
    # 기록이 너무 적은 주·달은 가계부를 제대로 안 쓴 때라 비교에서 뺌
    if kind == 'week':
        out['지난주'] = {'기간': [MON.isoformat(), (MON + timedelta(days=6)).isoformat()], **joined(sums, store, MON.isoformat())}
        prev = [(MON - timedelta(days=7 * k)).isoformat() for k in range(1, 5)]
        out['비교할 이전 주(월요일 날짜)'] = {k: joined(sums, store, k) for k in prev if fair(sums, store, k, 5)}
    else:
        out['지난달'] = {'달': LAST, **joined(sums, store, LAST)}
        out['비교할 이전 달'] = {k: joined(sums, store, k) for k in (back(LAST, n) for n in range(1, 6)) if fair(sums, store, k, 10)}
    try: old = json.loads(fs('list', '-', f'homes/{h}/notes'))
    except SystemExit: old = []
    out['예전 코멘트(같은 말 피하기)'] = [{'id': n['id'], 'tips': n.get('tips')} for n in sorted(old, key=lambda n: n.get('at') or 0)[-3:]]
    print(json.dumps(out, ensure_ascii=False, indent=1))

def save(uid, kind, path):
    d = json.load(open(path)); good = lambda l, n: isinstance(l, list) and 2 <= len(l) <= n and all(isinstance(x, str) and 0 < len(x.strip()) <= 300 for x in l)
    if not (good(d.get('points'), 6) and good(d.get('tips'), 5)): sys.exit('형식 오류: points(2~6문장)와 tips(2~5문장), 문장마다 300자 이내')
    h, _ = home(uid); key = 'w-' + MON.isoformat() if kind == 'week' else 'm-' + LAST
    print(fs('set', '-', f'homes/{h}/notes/{key}', json.dumps({'points': d['points'], 'tips': d['tips'], 'at': int(time.time() * 1000)}, ensure_ascii=False)).strip())

if __name__ == '__main__':
    a = sys.argv[1:]
    if len(a) == 3 and a[0] == 'stats' and a[2] in ('week', 'month'): stats(*a[1:])
    elif len(a) == 4 and a[0] == 'save' and a[2] in ('week', 'month'): save(*a[1:])
    else: sys.exit(__doc__)
