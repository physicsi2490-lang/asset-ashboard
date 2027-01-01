#!/usr/bin/env python3
"""앱 「이벤트 → 찾기」에 보여 줄, 지금 열린 증권사 이벤트 목록 (shared/event/feed).

  python3 tools/eventfeed.py list            아직 안 끝난 이벤트 출력
  python3 tools/eventfeed.py save 파일.json  [{...}, ...] 를 검사한 뒤 저장 (같은 id는 통째로 바뀜, 목록에 없는 것은 그대로)

항목: id(영문 소문자·숫자·-), broker, title(40자 안), type(move 주식 옮기기|cash 현금 넣기|repeat 매주·매달|salary 매달 월급으로 입금|etc),
  fit(loan 대출로 잠깐 옮기기 좋음|cash 여윳돈|lock 연금·ISA처럼 묶이는 돈), reward(혜택 한 줄), evEnd(YYYY-MM-DD),
  sources [{name, url(https)}] 는 꼭 필요. 있으면: evStart, evEndNote, holdTo(유지 마지막 날), rule(last|all, 확인된 때만), every(week|month),
  only(대상 제한, 예: 새 고객만), cond(조건), pay(지급 시기), note(주의할 점), tiers [{amt 옮길 금액, won 상금}],
  unit {per 이 금액마다, won 상금, max 최대 상금, min 최소 금액}, bonus [{amt 이 금액 이상이면, won 더 주는 돈}],
  tradeAmt(매번 넣거나 거래할 금액), per(each 회차마다|all 끝나고 한 번), word(입금 내역에 쓸 말, 예: 월급), day(매달 넣을 날).
안내문은 id "notice": {title, text, url, until}. checkedAt 은 저장한 날로 자동으로 들어가요. 확인 못 한 값은 비워 두세요.
"""
import datetime as D, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fs

TODAY = D.datetime.now(D.timezone(D.timedelta(hours=9))).date().isoformat()
KEYS = {'broker', 'title', 'type', 'fit', 'reward', 'evStart', 'evEnd', 'evEndNote', 'holdTo', 'rule', 'every', 'only', 'cond', 'pay', 'note', 'tiers', 'unit', 'bonus', 'tradeAmt', 'per', 'word', 'day', 'sources'}

def day(s):
    try: return D.date.fromisoformat(s).isoformat() == s
    except (TypeError, ValueError): return False

def problems(o):
    if not re.fullmatch(r'[a-z0-9][a-z0-9-]{1,60}', str(o.get('id') or '')): return ['id 형식']
    if o['id'] == 'notice': return [] if o.get('text') and str(o.get('url')).startswith('https://') and day(o.get('until')) else ['notice에는 text, https url, until이 필요']
    P = [f'{k} 없음' for k in ('broker', 'title', 'reward') if not o.get(k)] + [f'모르는 항목 {k}' for k in o if k not in KEYS | {'id', 'checkedAt'}]
    if o.get('type') not in ('move', 'cash', 'repeat', 'salary', 'etc'): P.append('type')
    if o.get('fit') not in ('loan', 'cash', 'lock'): P.append('fit')
    if o.get('rule') not in (None, '', 'last', 'all'): P.append('rule')
    if not day(o.get('evEnd')) or o['evEnd'] < TODAY: P.append('evEnd가 없거나 지남')
    P += [f'{k} 날짜' for k in ('evStart', 'holdTo') if o.get(k) and not day(o[k])]
    S = o.get('sources') or []
    if not S or any(not str(s.get('url')).startswith('https://') or not s.get('name') for s in S): P.append('sources에 이름과 https 주소가 필요')
    if any(not (isinstance(t.get('amt'), int) and isinstance(t.get('won'), int)) for t in o.get('tiers') or []): P.append('tiers')
    if any(k in o and not (isinstance(o[k], int) and o[k] > 0) for k in ('tradeAmt', 'day')): P.append('tradeAmt, day는 0보다 큰 정수')
    if o.get('per') not in (None, '', 'each', 'all'): P.append('per')
    if any(not (isinstance(t.get('amt'), int) and isinstance(t.get('won'), int)) for t in o.get('bonus') or []): P.append('bonus')
    if (u := o.get('unit')) and not (isinstance(u, dict) and all(isinstance(u.get(k), int) and u[k] > 0 for k in ('per', 'won')) and all(isinstance(u.get(k, 0), int) for k in ('max', 'min'))): P.append('unit')
    return P

def main():
    cmd = (sys.argv[1:] or ['list'])[0]
    base = f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/shared/event/feed"
    if cmd == 'save':
        L = json.load(open(sys.argv[2], encoding='utf-8')); bad = [(o.get('id'), p) for o in L if (p := problems(o))]
        if bad: sys.exit('저장 안 함: ' + '; '.join(f"{i}: {', '.join(p)}" for i, p in bad))
        t = fs.token()
        for o in L:
            v = {**o, 'checkedAt': TODAY}; i = v.pop('id'); fs._req(f'{base}/{i}', {'fields': {k: fs.enc(x) for k, x in v.items()}}, method='PATCH', token=t)
        print(f'ok {len(L)}개 저장')
    elif cmd == 'list':
        j = fs._req(base + '?pageSize=300', token=fs.token()) or {}
        print(json.dumps([d for d in map(fs.doc_out, j.get('documents', [])) if d['id'] == 'notice' or d.get('evEnd', '') >= TODAY], ensure_ascii=False, indent=1))
    else: sys.exit('unknown command')

if __name__ == '__main__': main()
