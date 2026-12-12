#!/usr/bin/env python3
"""주식 시세 자동 갱신 (예약 작업이 실행).

앱 사용자가 보유 종목을 저장하면 shared/prices/want/<코드> 에 종목 코드만 올라옵니다(누가 가졌는지는 없음).
이 스크립트는 그 목록의 현재가를 가져와 shared/prices/items/<코드> 에 씁니다. 앱은 이 값을 읽어 평가금액을 계산해요.
- 한국 종목(6자리 코드, 예 005930·069500): 네이버 증권 m.stock.naver.com
- 해외 종목(티커, 예 AAPL·QQQ): Yahoo Finance (클라우드에서 429로 자주 막혀 불안정)
- 원·달러 환율(USDKRW): wise.com 실시간 환율 (안 되면 네이버 증권 환율)
사용법: python3 tools/prices.py            → 마지막 줄에 요약, 실패한 코드는 "FAIL 코드 이유"로 출력
        python3 tools/prices.py --dry      → 가져오기만 하고 쓰지 않음
필요 환경 변수: fs.py와 같음. 네트워크 허용: m.stock.naver.com, wise.com, query1.finance.yahoo.com
"""
import json, os, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
import fs

UA = {'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'}
BASE = lambda: f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/shared/prices"
is_kr = lambda c: bool(re.fullmatch(r'\d[0-9A-Z]{5}', c))

def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
        return json.loads(r.read())

def num(v):
    if v is None: return None
    if isinstance(v, (int, float)): return float(v)
    v = str(v).replace(',', '').strip()
    try: return float(v)
    except ValueError: return None

def naver(code):
    j = get_json(f'https://m.stock.naver.com/api/stock/{code}/basic')
    price = num(j.get('closePrice'))
    if not price: raise ValueError('가격 없음')
    diff = num(j.get('compareToPreviousClosePrice')) or 0
    return {'code': code, 'market': 'KR', 'name': j.get('stockName') or code, 'price': price, 'prev': price - diff,
            'currency': 'KRW', 'status': j.get('marketStatus') or '', 'src': 'naver'}

def yahoo(sym):
    j = get_json(f'https://query1.finance.yahoo.com/v8/finance/chart/{sym}?range=1d&interval=1d')
    m = j['chart']['result'][0]['meta']
    price = num(m.get('regularMarketPrice'))
    if not price: raise ValueError('가격 없음')
    return {'code': sym, 'market': 'US', 'name': m.get('shortName') or m.get('longName') or sym, 'price': price,
            'prev': num(m.get('chartPreviousClose') or m.get('previousClose')) or price, 'currency': m.get('currency') or 'USD', 'src': 'yahoo'}

def overseas(c):
    """해외 종목은 Yahoo (stooq은 2026-12 기준 봇 확인 화면으로 막힘). 429면 잠깐 쉬고 한 번 더."""
    try: return yahoo(c)
    except Exception as e1:
        time.sleep(4)
        try: return yahoo(c)
        except Exception as e2: raise ValueError(f'yahoo: {e2}')

def wise_fx():
    """wise.com 무료 실시간 환율 (USD→KRW). 전일 값은 24시간 전 시세로."""
    j = get_json('https://wise.com/rates/live?source=USD&target=KRW')
    price = num(j.get('value'))
    if not price: raise ValueError('가격 없음')
    d = {'code': 'USDKRW', 'market': 'FX', 'name': '원/달러 환율', 'price': price, 'currency': 'KRW', 'src': 'wise'}
    try:
        h = get_json('https://wise.com/rates/history+live?source=USD&target=KRW&length=2&resolution=hourly&unit=day')
        day = [x for x in h if num(x.get('value')) and x.get('time', 0) <= j.get('time', 0) - 86400000 + 3600000]
        if day: d['prev'] = num(day[-1]['value'])
    except Exception: pass
    return d

def naver_fx():
    j = get_json('https://m.stock.naver.com/front-api/marketIndex/productDetail?category=exchange&reutersCode=FX_USDKRW')['result']
    price = num(j.get('closePrice'))
    if not price: raise ValueError('가격 없음')
    diff = num(j.get('fluctuations')) or 0
    return {'code': 'USDKRW', 'market': 'FX', 'name': '원/달러 환율', 'price': price, 'prev': price - diff, 'currency': 'KRW', 'src': 'naver'}

def usdkrw():
    errs = []
    for f in (wise_fx, naver_fx):
        try: return f()
        except Exception as e: errs.append(f'{f.__name__}: {e}')
    raise ValueError(' / '.join(errs))

def main():
    dry = '--dry' in sys.argv
    t = fs.token()
    want, page = [], ''
    while True:
        j = fs._req(BASE() + '/want?pageSize=300' + (f'&pageToken={page}' if page else ''), token=t) or {}
        want += [fs.doc_out(d)['id'] for d in j.get('documents', [])]
        page = j.get('nextPageToken')
        if not page: break
    codes = sorted({c.strip().upper() for c in want if c.strip()})
    if any(not is_kr(c) for c in codes): codes.append('USDKRW')
    ok, fail = [], []
    for c in codes:
        try:
            d = usdkrw() if c == 'USDKRW' else naver(c) if is_kr(c) else overseas(c)
            if "prev" not in d:  # 전일 값이 없으면, 날짜가 바뀌면 지난 값을 전일 종가로 씀
                old = fs._req(f'{BASE()}/items/{c}', token=t)
                o = fs.doc_out(old) if old else {}
                if o.get('price') and o.get('date') and d.get('date') and o['date'] < d['date']: d['prev'] = o['price']
                elif o.get('prev') and o.get('date') == d.get('date'): d['prev'] = o['prev']
            d['at'] = int(time.time() * 1000)
            if not dry:
                fs._req(f'{BASE()}/items/{c}', {'fields': {k: fs.enc(v) for k, v in d.items()}}, method='PATCH', token=t)
            ok.append(f"{c} {d['name']} {d['price']:,.2f}")
        except Exception as e:
            fail.append(c); print('FAIL', c, str(e)[:120])
        time.sleep(0.3)
    for line in ok: print('OK', line)
    print(f'요약: 종목 {len(codes)}개 중 {len(ok)}개 갱신, 실패 {len(fail)}개' + (f' ({", ".join(fail)})' if fail else ''))

if __name__ == '__main__': main()
