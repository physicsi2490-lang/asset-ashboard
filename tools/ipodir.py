#!/usr/bin/env python3
"""이미 상장한 공모주 목록 만들기 (캡처에 나온 매도가 공모주인지 가려내고, 공모가·상장일을 채우는 데 써요).

- 새로 상장한 종목: 네이버 증권 m.stock.naver.com 신규상장 목록. 첫 거래일의 기준가(종가 − 전일 대비) = 공모가
- 결과를 Firestore shared/ipo/dir/all 에 {data: "이름|공모가|상장일\\n...", n, at} 로 씁니다. 전에 넣은 종목은 지우지 않고 쌓아요.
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

def update(dry=False):
    base = f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/shared/ipo/dir/all"
    tok = fs.token(); old = fs._req(base, token=tok); old = fs.doc_out(old) if old else {}
    D = {}
    for l in (old.get('data') or '').split('\n'):
        x = l.split('|')
        if len(x) == 3 and x[0] not in SKIP: D[x[0]] = (int(x[1]), x[2])
    new = {c: n for c, n in listed().items() if n not in D and n not in SKIP}
    def one(c):
        try: return first_day(c)
        except Exception as e: print(new[c], e, file=sys.stderr)
    with ThreadPoolExecutor(4) as ex:
        for c, r in zip(new, ex.map(one, new)):
            if r and r[0] > 0: D[new[c]] = r
    for k, v in SEED.items(): D.setdefault(k, v)
    data = '\n'.join(f'{n}|{p}|{d}' for n, (p, d) in sorted(D.items(), key=lambda x: x[1][1], reverse=True))
    if not dry and data != old.get('data'):
        fs._req(base, {'fields': {k: fs.enc(v) for k, v in {'data': data, 'n': len(D), 'at': time.strftime('%Y-%m-%d %H:%M')}.items()}}, 'PATCH', tok)
    return D, len(new)

if __name__ == '__main__':
    D, n = update('--dry' in sys.argv)
    print(f'{len(D)}종목 (새로 확인 {n})')
    if '--dry' in sys.argv:
        for k, v in D.items(): print(k, *v)
