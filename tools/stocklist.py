#!/usr/bin/env python3
"""국내 종목 전체 목록 만들기 (앱의 종목 이름 자동완성용, 예약 작업이 가끔 실행).

- 주식(코스피·코스닥): 네이버 증권 m.stock.naver.com 시가총액 목록 (안 되면 finance.naver.com 시가총액 페이지)
- ETF: finance.naver.com ETF 목록
결과를 Firestore shared/stocklist/items/all 에 {data: "코드|이름\\n...", n, at} 로 씁니다. 개인 정보는 없어요.
사용법: python3 tools/stocklist.py [--dry]
네트워크 허용: m.stock.naver.com, finance.naver.com
"""
import json, os, re, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(__file__))
import fs

UA = {'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36'}

def get(url, enc='utf-8'):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=20) as r:
        return r.read().decode(enc, 'replace')

def stocks_mobile(market):
    out, page = {}, 1
    while page < 60:
        j = json.loads(get(f'https://m.stock.naver.com/api/stocks/marketValue/{market}?page={page}&pageSize=100'))
        rows = j.get('stocks') or []
        for s in rows:
            c, n = s.get('itemCode'), s.get('stockName')
            if c and n: out[c] = n
        if len(rows) < 100: break
        page += 1; time.sleep(0.2)
    return out

def stocks_desktop(sosok):
    out, page = {}, 1
    while page < 60:
        h = get(f'https://finance.naver.com/sise/sise_market_sum.naver?sosok={sosok}&page={page}', 'euc-kr')
        rows = re.findall(r'/item/main\.naver\?code=([0-9A-Z]{6})"\s+class="tltle">([^<]+)</a>', h)
        new = {c: n.strip() for c, n in rows if c not in out}
        if not new: break
        out.update(new); page += 1; time.sleep(0.2)
    return out

def etfs():
    j = json.loads(get('https://finance.naver.com/api/sise/etfItemList.nhn', 'euc-kr'))
    return {e['itemcode']: e['itemname'].strip() for e in j['result']['etfItemList'] if e.get('itemcode') and e.get('itemname')}

def main():
    allc, notes = {}, []
    for market, sosok in (('KOSPI', 0), ('KOSDAQ', 1)):
        try: got = stocks_mobile(market)
        except Exception as e1:
            notes.append(f'{market} 모바일 실패: {str(e1)[:80]}')
            try: got = stocks_desktop(sosok)
            except Exception as e2: got = {}; notes.append(f'{market} PC 실패: {str(e2)[:80]}')
        print(f'{market}: {len(got)}개'); allc.update(got)
    try: e = etfs(); print(f'ETF: {len(e)}개'); allc.update(e)
    except Exception as ex: notes.append(f'ETF 실패: {str(ex)[:80]}')
    for n in notes: print('FAIL', n)
    if len(allc) < 500: print(f'요약: 목록이 너무 적어서({len(allc)}개) 저장하지 않았어요'); sys.exit(1)
    data = '\n'.join(f'{c}|{n.replace("|", " ")}' for c, n in sorted(allc.items()))
    if '--dry' not in sys.argv:
        url = f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/shared/stocklist/items/all"
        fs._req(url, {'fields': {'data': fs.enc(data), 'n': fs.enc(len(allc)), 'at': fs.enc(int(time.time() * 1000))}}, method='PATCH', token=fs.token())
    print(f'요약: 종목 {len(allc)}개 저장 ({len(data.encode()) // 1024}KB)')

if __name__ == '__main__': main()
