#!/usr/bin/env python3
"""상장일 아침 폰 알림(웹 푸시)과, 아침 작업이 오늘 할 일이 있는지 확인하는 도구.

  python3 tools/ipopush.py check        오늘 상장 종목, 일정 갱신이 필요한지 출력. 증권사 이벤트에서 오늘 할 일이 있으면 폰 알림을 보냄 (--dry: 안 보냄)
  python3 tools/ipopush.py send [--at 08:00] [--dry]   오늘 상장하는 내 종목 알림 보내기 (--at: 그 시각까지 기다림, 최대 9분)

앱이 users/<주인>/settings/push {pub, key, subs}, settings/ipoNext {rate, items} 를 올려 두고,
클로드의 예상은 shared/ipo/feed/<id>.outlook {lo, hi, mood, ...} 에서 읽어요. 비밀값은 출력하지 않아요.
필요: pip install cryptography (환경 변수는 tools/fs.py 와 같음)
"""
import base64, datetime as D, json, os, struct, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fs

OWNER = 'UWcK5RMnfTQnPYfxHeMhQjqJiNB2'
KST = D.timezone(D.timedelta(hours=9))
now = lambda: D.datetime.now(KST)
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()
unb = lambda s: base64.urlsafe_b64decode(s + '=' * (-len(s) % 4))
won = lambda n: f'{round(n):,}'

def base(): return f"https://firestore.googleapis.com/v1/projects/{os.environ['FB_PROJECT_ID']}/databases/(default)/documents/"
def get(t, path):
    j = fs._req(base() + path, token=t); return fs.doc_out(j) if j else {}
def feed(t):
    out, page = [], ''
    while True:
        j = fs._req(base() + 'shared/ipo/feed?pageSize=300' + (f'&pageToken={page}' if page else ''), token=t) or {}
        out += [fs.doc_out(d) for d in j.get('documents', [])]; page = j.get('nextPageToken')
        if not page: return out

def encrypt(payload, p256dh, auth, key=None, salt=None):
    """RFC 8291 (aes128gcm)"""
    from cryptography.hazmat.primitives import hashes, serialization as S
    from cryptography.hazmat.primitives.asymmetric import ec
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    from cryptography.hazmat.primitives.kdf.hkdf import HKDF
    ua, auth, salt = unb(p256dh), unb(auth), salt or os.urandom(16)
    key = key or ec.generate_private_key(ec.SECP256R1())
    pub = key.public_key().public_bytes(S.Encoding.X962, S.PublicFormat.UncompressedPoint)
    h = lambda salt, ikm, info, n: HKDF(hashes.SHA256(), n, salt, info).derive(ikm)
    ikm = h(auth, key.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua)), b'WebPush: info\0' + ua + pub, 32)
    cek, nonce = h(salt, ikm, b'Content-Encoding: aes128gcm\0', 16), h(salt, ikm, b'Content-Encoding: nonce\0', 12)
    return salt + struct.pack('>IB', 4096, len(pub)) + pub + AESGCM(cek).encrypt(nonce, payload + b'\x02', None)

def vapid(endpoint, pub, d):
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.primitives.asymmetric import ec, utils
    u = urllib.parse.urlsplit(endpoint)
    head = b64(b'{"typ":"JWT","alg":"ES256"}') + '.' + b64(json.dumps({'aud': f'{u.scheme}://{u.netloc}', 'exp': int(time.time()) + 43200, 'sub': 'https://physicsi2490-lang.github.io/asset-ashboard/'}).encode())
    r, s = utils.decode_dss_signature(ec.derive_private_key(int.from_bytes(unb(d), 'big'), ec.SECP256R1()).sign(head.encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={head}.{b64(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={pub}"

def push(p, msg):
    ok = 0
    for dev, s in (p.get('subs') or {}).items():
        host = urllib.parse.urlsplit(s['endpoint'])
        if host.scheme != 'https': continue
        r = urllib.request.Request(s['endpoint'], data=encrypt(json.dumps(msg, ensure_ascii=False).encode(), s['keys']['p256dh'], s['keys']['auth']), method='POST',
                                   headers={'TTL': '14400', 'Urgency': 'high', 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', 'Authorization': vapid(s['endpoint'], p['pub'], p['key'])})
        try:
            with urllib.request.urlopen(r, timeout=30): ok += 1
        except urllib.error.HTTPError as e: print(f'FAIL 기기 {dev}: HTTP {e.code}' + (' (알림 주소가 만료됨: 앱에서 알림을 다시 켜야 해요)' if e.code in (404, 410) else ''))
        except OSError as e: print(f'FAIL 기기 {dev}: {host.netloc} {e}')
    return ok

def message(it, rate, look):
    L, a, be = [], it.get('alloc'), it.get('be')
    if a: L.append(f'배정 {won(a)}주 · 손익분기점 {won(be)}원')
    elif a is None: L.append('배정 주수를 앱에 넣으면 손익분기점이 나와요')
    if look and look.get('hi'):
        f = lambda p: a * (p * (1 - rate / 100) - it['price']) - it['cost']
        sg = lambda v: ('+' if v >= 0 else '−') + won(abs(v))
        L.append(f"예상 {won(look['lo'])}~{won(look['hi'])}원" + (f" · 분위기 {look['mood']}" if look.get('mood') else ''))
        if a: L.append(f"{it.get('who') or '내'} 수익 약 {sg(f(look['lo']))}~{sg(f(look['hi']))}원")
    return {'title': f"오늘 상장 · {it['name']}" + (f" ({it['who']})" if it.get('who') else ''), 'body': '\n'.join(L), 'tag': 'ipo-' + it['id'] + ('-' + it['who'] if it.get('who') else ''), 'url': './#ipo'}

def events(t, today):
    """이벤트·카드테크에서 오늘 할 일. 앱이 settings/eventNext {items: [{d, t, b, tag, url}]} 에 날짜별 문구를 만들어 둬요. 내용은 출력하지 않아요"""
    L = [i for i in get(t, f'users/{OWNER}/settings/eventNext').get('items') or [] if i.get('d') == today]
    if not L: return '없음'
    p = get(t, f'users/{OWNER}/settings/push')
    if not p.get('subs'): return f'{len(L)}건 있지만 앱 알림이 꺼져 있음'
    if '--dry' in sys.argv: return f'{len(L)}건 (보내지 않음)'
    return f"{len(L)}건, 기기에 {sum(push(p, {'title': i['t'], 'body': i['b'], 'tag': i['tag'], 'url': i.get('url') or './#event'}) for i in L)}번 보냄"

def main():
    cmd, today = (sys.argv[1:] or ['check'])[0], now().date().isoformat()
    t = fs.token(); F = feed(t)
    if cmd == 'check':
        lst = [f for f in F if f.get('listing') == today]
        print('오늘 상장:', ', '.join(f"{f['name']}({f['id']})" for f in lst) or '없음')
        try: print('이벤트 알림:', events(t, today))
        except Exception as e: print('이벤트 알림 실패:', type(e).__name__, file=sys.stderr)
        last = max([f.get('updatedAt') or '' for f in F] or [''])[:10]
        lim = lambda n: (now().date() + D.timedelta(days=n)).isoformat()
        soon = [f for f in F if today <= (f.get('subStart') or '') <= lim(3) and f.get('status') not in ('철회', '연기') and (not f.get('price') or not any(u.get('base') or u.get('limits') for u in f.get('underwriters') or []))]
        wait = [f for f in F if not f.get('listing') and lim(-14) <= (f.get('refund') or '') <= today and f.get('status') not in ('철회', '연기')]
        try: # 새로 상장한 종목을 공모주 목록에 더해 둬요 (캡처 짝짓기용)
            import ipodir; ipodir.update()
        except Exception as e: print('상장 목록은 다음에 갱신:', e, file=sys.stderr)
        print('일정 갱신:', '필요' if last <= lim(-2) or soon or wait else '필요 없음', f'(마지막 {last}' + ''.join(f", {n}: {'/'.join(f['name'] for f in L)}" for n, L in (('청약 임박 정보 부족', soon), ('상장일 미정', wait)) if L) + ')')
    elif cmd == 'send':
        if '--at' in sys.argv:
            h, m = map(int, sys.argv[sys.argv.index('--at') + 1].split(':')); w = (now().replace(hour=h, minute=m, second=0) - now()).total_seconds()
            if w > 0: time.sleep(min(w, 540))
        nx, p, looks = get(t, f'users/{OWNER}/settings/ipoNext'), get(t, f'users/{OWNER}/settings/push'), {f['id']: f.get('outlook') for f in F}
        mine = [i for i in nx.get('items') or [] if i['listing'] == today and i.get('alloc') != 0]
        if not mine: print('오늘 상장하는 내 종목 없음'); return
        if not p.get('subs'): print('앱 알림이 꺼져 있음 (앱 공모주 → 알림 받기)'); return
        for i in mine:
            msg = message(i, nx.get('rate') or 0.215, looks.get(i['id']))
            print(json.dumps(msg, ensure_ascii=False) if '--dry' in sys.argv else f"{i['name']}: 기기 {push(p, msg)}대에 보냄")
    else: sys.exit('unknown command')

if __name__ == '__main__': main()
