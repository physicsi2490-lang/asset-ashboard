#!/usr/bin/env python3
"""꾸미기 테마 글꼴 CSS 만들기: css/font-<테마>.css

구글 글꼴 CSS(글자를 잘게 나눠 필요한 조각만 받는 방식)를 받아 이름을 'T <테마>' 로 바꾸고,
글꼴마다 다른 겉보기 크기를 size-adjust 로 맞춰요. 테마를 고른 사람만 이 파일을 받아요.
쓰는 법: python3 tools/themefonts.py  (네트워크: fonts.googleapis.com)
"""
import re, urllib.request, pathlib
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
# 테마: [(구글 글꼴, 원래 굵기, 앱에서 쓸 굵기, 덧붙일 값)]
FONTS = {
    'diary': [('Gaegu', 400, '100 500', 'size-adjust:116%;'), ('Gaegu', 700, '600 900', 'size-adjust:116%;')],
    'ribbon': [('Gowun Dodum', 400, '100 500', ''), ('Jua', 400, '600 900', 'size-adjust:102%;')],
    'candy': [('Dongle', 400, '100 500', 'size-adjust:158%;ascent-override:64%;descent-override:22%;line-gap-override:0%;'),
              ('Dongle', 700, '600 900', 'size-adjust:158%;ascent-override:64%;descent-override:22%;line-gap-override:0%;')],
    'letter': [('Gowun Batang', 400, '100 500', ''), ('Gowun Batang', 700, '600 900', '')],
}
root = pathlib.Path(__file__).resolve().parent.parent / 'css'
for theme, faces in FONTS.items():
    out = [f"/* tools/themefonts.py 가 만든 파일 (직접 고치지 마세요). 글꼴: {', '.join(dict.fromkeys(f[0] for f in faces))} — SIL OFL 1.1, Google Fonts */"]
    for fam, w, use, extra in faces:
        q = fam.replace(' ', '+') + (f':wght@{w}' if fam in ('Gaegu', 'Dongle', 'Gowun Batang') else '')
        css = urllib.request.urlopen(urllib.request.Request(f'https://fonts.googleapis.com/css2?family={q}&display=swap', headers={'User-Agent': UA})).read().decode()
        for src, rng in re.findall(r'src: (url\([^)]*\) format\(\'woff2\'\));\s*unicode-range: ([^;]*);', css):
            out.append(f"@font-face{{font-family:'T {theme}';font-weight:{use};font-display:swap;{extra}src:{src};unicode-range:{rng.replace(', ', ',')}}}")
    (root / f'font-{theme}.css').write_text('\n'.join(out) + '\n')
    print(theme, len(out) - 1)
G = 'https://cdn.jsdelivr.net/npm/galmuri@2.40.3/dist/'
(root / 'font-retro.css').write_text(f"""/* 글꼴: 갈무리11 — SIL OFL 1.1, Lee Minseo (quiple.dev) */
@font-face{{font-family:'T retro';font-weight:100 500;font-display:swap;size-adjust:94%;src:url({G}Galmuri11.woff2) format('woff2')}}
@font-face{{font-family:'T retro';font-weight:600 900;font-display:swap;size-adjust:94%;src:url({G}Galmuri11-Bold.woff2) format('woff2')}}
""")
