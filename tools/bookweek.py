#!/usr/bin/env python3
"""가계부 주간 리포트(소비 패턴·조언)에 쓸 숫자를 계산하고, 다 쓴 글을 저장하는 도구. 읽기는 book·solEntries, 쓰기는 settings/bookTips 뿐.

  python3 tools/bookweek.py stats <uid>               → 어제까지 7일(월요일에 돌리면 지난주 월~일)과 이번 달 숫자 JSON
  python3 tools/bookweek.py save  <uid> report.json   → {"patterns": [문장…], "text": "조언"} 를 settings/bookTips 에 저장
"""
import json, os, subprocess, sys
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone

FS = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fs.py')
FIXED = ['주거·관리비', '통신', '보험', '구독']
TODAY = datetime.now(timezone(timedelta(hours=9))).date()
END, START = TODAY - timedelta(days=1), TODAY - timedelta(days=7)

def fs(*a):
    r = subprocess.run([sys.executable, FS, *a], capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr.strip() or 'fs.py 실패')
    return r.stdout

def rows(uid):
    """앱(js/book.js)과 같은 방식: 가계부 + 내 부수입(설정에서 뺐으면 제외)"""
    out = [{**r, 'kind': r.get('kind') if r.get('kind') in ('in', 'inv') else 'out', 'amount': abs(r.get('amount') or 0) if r.get('kind') != 'in' else (r.get('amount') or 0)} for r in json.loads(fs('list', uid, 'book')) if r.get('date')]
    if (json.loads(fs('get', uid, 'settings/book')) or {}).get('withSol', True):
        me = (json.loads(fs('get', uid, 'settings/sol')) or {}).get('me', 'me')
        for r in json.loads(fs('list', uid, 'solEntries')):
            if r.get('who') != me or not r.get('date'): continue
            o = r.get('kind') == 'out'
            out.append({'date': r['date'], 'kind': 'out' if o else 'in', 'cat': '기타 지출' if o else '부수입', 'amount': abs(r.get('amount') or 0) if o else (r.get('amount') or 0), 'memo': r.get('source') or r.get('cat')})
    return out

def summary(l):
    o = [r for r in l if r['kind'] == 'out']; inc = sum(r['amount'] for r in l if r['kind'] == 'in'); exp = sum(r['amount'] for r in o)
    cats = defaultdict(lambda: [0, 0])
    for r in o: cats[r.get('cat') or '기타 지출'][0] += r['amount']; cats[r.get('cat') or '기타 지출'][1] += 1
    return {'수입': inc, '지출': exp, '지출건수': len(o), '저축률%': round((inc - exp) / inc * 100) if inc > 0 else None,
            '분류별지출': {c: {'금액': v, '건수': n, '비중%': round(v / exp * 100) if exp else 0} for c, (v, n) in sorted(cats.items(), key=lambda x: -x[1][0])},
            '투자(예금·적금·주식으로 옮긴 돈, 지출 아님)': sum(r['amount'] for r in l if r['kind'] == 'inv' and not r.get('own')),
            '공동지출': sum(r['amount'] for r in o if r.get('scope') == 'joint'), '고정비': sum(r['amount'] for r in o if r.get('cat') in FIXED)}

def stats(uid):
    E = rows(uid); s = lambda d: d.isoformat(); rng = lambda a, b: [r for r in E if s(a) <= r['date'] <= s(b)]
    wk = rng(START, END); wo = [r for r in wk if r['kind'] == 'out']
    byday = defaultdict(int)
    for r in wo: byday[r['date']] += r['amount']
    ym = s(END)[:7]; months = {}
    y, m = END.year, END.month
    for _ in range(3):
        y, m = (y, m - 1) if m > 1 else (y - 1, 12)
        k = f'{y}-{m:02d}'; l = [r for r in E if r['date'].startswith(k)]
        # 지출 기록이 10건도 안 되는 달은 가계부를 제대로 안 쓴 달이라 비교에서 뺌
        if sum(r['kind'] == 'out' for r in l) >= 10: months[k] = summary(l)
    print(json.dumps({'오늘': s(TODAY), '기간': [s(START), s(END)], '최근7일': summary(wk), '그전7일': summary(rng(START - timedelta(days=7), START - timedelta(days=1))),
        '요일별지출': {f"{s(START + timedelta(days=i))}({'월화수목금토일'[(START + timedelta(days=i)).weekday()]})": byday.get(s(START + timedelta(days=i)), 0) for i in range(7)},
        '최근7일지출내역': [{k: r.get(k) for k in ('date', 'cat', 'amount', 'memo', 'scope')} for r in sorted(wo, key=lambda r: -r['amount'])],
        '이번달(' + ym + ', 어제까지)': summary([r for r in E if r['date'].startswith(ym) and r['date'] <= s(END)]), '비교할지난달': months}, ensure_ascii=False, indent=1))

def save(uid, path):
    d = json.load(open(path)); p, t = d.get('patterns'), d.get('text')
    if not (isinstance(p, list) and p and all(isinstance(x, str) and x.strip() for x in p) and isinstance(t, str) and t.strip()): sys.exit('형식 오류: patterns(문장 목록)와 text(조언)가 필요해요')
    print(fs('set', uid, 'settings/bookTips', json.dumps({'date': TODAY.isoformat(), 'from': START.isoformat(), 'to': END.isoformat(), 'patterns': p, 'text': t}, ensure_ascii=False)).strip())

if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == 'stats': stats(sys.argv[2])
    elif len(sys.argv) == 4 and sys.argv[1] == 'save': save(*sys.argv[2:])
    else: sys.exit(__doc__)
