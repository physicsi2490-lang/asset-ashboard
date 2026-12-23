#!/usr/bin/env python3
"""이미 상장한 공모주 목록 만들기 (캡처에 나온 매도가 공모주인지 가려내고, 공모가·상장일을 채우는 데 써요).

- 새로 상장한 종목: 네이버 증권 m.stock.naver.com 신규상장 목록. 첫 거래일의 기준가(종가 − 전일 대비) = 공모가
- 주관사(대표·공동·인수)와 청약·환불 날짜: 같은 사이트의 종목별 공모 페이지(/ipo/A코드)
- 결과를 Firestore shared/ipo/dir/all 에 {data: "이름|공모가|상장일|증권사:역할,...|청약 시작|청약 마감|환불일\\n...", n, at} 로 씁니다. 전에 넣은 종목은 지우지 않고 쌓아요.
- 아직 상장 전인 종목은 같은 형식(상장일 빈칸)으로 up 에 넣어요. 환불일을 공식 날짜로 계산하는 데 써요.
사용법: python3 tools/ipodir.py [--dry]
"""
import json, os, re, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.dirname(__file__))
import fs

UA = {'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'}
API = 'https://m.stock.naver.com/api'
# 신규상장 목록(최근 100개)에서 밀려난 지난 종목. 공모가·상장일은 기사로 확인
SEED = {'티엠씨': (9300, '2025-12-15')}
CODES = {'티엠씨': '217590'}

SKIP = {'한화머시너리앤서비스홀딩스'}  # 분할 상장(공모 없음)

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15) as r: return json.load(r)

def listed():
    out = {}
    for m in ('KOSDAQ', 'KOSPI'):
        for p in (1, 2):
            rows = get(f'{API}/stocks/newStock/{m}?page={p}&pageSize=60').get('stocks') or []
            out.update({s['itemCode']: s['stockName'] for s in rows if s.get('stockEndType') == 'stock' and not re.search(r'\d우B?$|우B?$', s['stockName'])})
            if len(rows) < 60: break
    return out

def first_day(code):
    """(기준가, 첫 거래일). 거래가 너무 오래됐으면(이전상장 등) None"""
    last = None
    for p in range(1, 8):
        rows = get(f'{API}/stock/{code}/price?pageSize=60&page={p}') or []
        if rows: last = rows[-1]
        if len(rows) < 60: break
        time.sleep(.05)
    else: return None
    if not last: return None
    n = lambda s: int(str(s).replace(',', ''))
    return n(last['closePrice']) - n(last['compareToPreviousClosePrice']), last['localTradedAt'][:10]

def detail(code):
    """[증권사:역할, 청약 시작, 마감, 환불일]. 공모 페이지가 없으면 None"""
    with urllib.request.urlopen(urllib.request.Request(f'https://m.stock.naver.com/ipo/A{code}', headers=UA), timeout=20) as r: h = r.read().decode()
    m = re.search(r'__NEXT_DATA__"[^>]*>(.*?)</script>', h, re.S); found = {}
    def walk(x):
        if isinstance(x, dict):
            for k, v in x.items():
                if k in ('joinManagers', 'poEndDate', 'poStartDate', 'refundDate') and v: found.setdefault(k, v)
                walk(v)
        elif isinstance(x, list):
            for v in x: walk(v)
    if m: walk(json.loads(m[1]))
    if not found.get('joinManagers'): return None
    return [','.join(f"{j['orgNm']}:{j.get('orgType') or ''}" for j in found['joinManagers'])] + [found.get(k, '') for k in ('poStartDate', 'poEndDate', 'refundDate')]

def update(dry=False):
    base = f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/shared/ipo/dir/all"
    tok = fs.token(); old = fs._req(base, token=tok); old = fs.doc_out(old) if old else {}
    D, X = {}, {}
    for l in (old.get('data') or '').split('\n'):
        x = l.split('|')
        if len(x) >= 3 and x[0] not in SKIP: D[x[0]] = (int(x[1]), x[2]); X[x[0]] = x[3:] if len(x) == 7 else None
    L = listed(); new = {c: n for c, n in L.items() if n not in D and n not in SKIP}
    def one(c):
        try: return first_day(c)
        except Exception as e: print(new[c], e, file=sys.stderr)
    with ThreadPoolExecutor(4) as ex:
        for c, r in zip(new, ex.map(one, new)):
            if r and r[0] > 0: D[new[c]] = r
    for k, v in SEED.items(): D.setdefault(k, v)
    want = {n: c for c, n in {**L, **{c: n for n, c in CODES.items()}}.items() if n in D and not X.get(n)}
    def two(c):
        try: return detail(c)
        except Exception as e: print(c, e, file=sys.stderr)
    with ThreadPoolExecutor(4) as ex: X.update({n: r for n, r in zip(want, ex.map(two, want.values())) if r})
    U = {l.split('|')[0]: l for l in (old.get('up') or '').split('\n') if l}
    act = {s['itemCode'][1:]: s for s in get(f'{API}/stocks/ipo?page=1&pageSize=60').get('ipoCoInfos') or [] if s.get('poEndDate')}
    with ThreadPoolExecutor(4) as ex:
        for (c, s), r in zip(act.items(), ex.map(two, act)):
            if r: U[s['itemName']] = '|'.join([s['itemName'], str(s.get('poPrice') or 0).replace(',', ''), ''] + r)
    lim = time.strftime('%Y-%m-%d', time.localtime(time.time() - 60 * 86400))
    up = '\n'.join(l for n, l in sorted(U.items()) if n not in D and (l.split('|')[6] or '9') > lim)
    data = '\n'.join('|'.join([n, str(p), d] + (X.get(n) or [])) for n, (p, d) in sorted(D.items(), key=lambda x: x[1][1], reverse=True))
    if not dry and (data, up) != (old.get('data'), old.get('up')):
        fs._req(base, {'fields': {k: fs.enc(v) for k, v in {'data': data, 'up': up, 'n': len(D), 'at': time.strftime('%Y-%m-%d %H:%M')}.items()}}, 'PATCH', tok)
    if dry: print(up)
    return {n: (*v, *(X.get(n) or [])) for n, v in D.items()}, len(new)

if __name__ == '__main__':
    D, n = update('--dry' in sys.argv)
    print(f'{len(D)}종목 (새로 확인 {n})')
    if '--dry' in sys.argv:
        for k, v in D.items(): print(k, *v)
