#!/usr/bin/env python3
"""꾸미기 테마 그림 만들기: css/decoart.css (메뉴 아이콘, 맨 위 카드 그림, 리본·창 단추). 그림을 고칠 때만 다시 돌려요: python3 tools/decoart.py"""
import math, pathlib
def uri(svg): return 'url("data:image/svg+xml,' + ' '.join(svg.split()).replace('%', '%25').replace('#', '%23').replace('<', '%3C').replace('>', '%3E').replace('"', "'") + '")'
def svg(w, h, body, x=0, y=0): return uri(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}">{body}</svg>')

# ---- 메뉴 아이콘: (바깥 모양, 안쪽 선, 바깥에 덧붙는 선) ----
gear = 'M' + 'L'.join(f'{12 + (8.1 + 1.25 * math.cos(8 * a)) * math.cos(a):.2f} {12 + (8.1 + 1.25 * math.cos(8 * a)) * math.sin(a):.2f}' for a in [i * math.tau / 96 for i in range(96)]) + 'z'
coin = 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z'
IC = {
 'home': ('M4 11.3 12 4.4l8 6.9V19a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 19z', 'M12 17.3c-2.7-1.7-3.5-3.1-3-4.2.5-1.1 2.3-1.1 3 .3.7-1.4 2.5-1.4 3-.3.5 1.1-.3 2.5-3 4.2z', ''),
 'book': ('M6.6 3.5h10.8A1.6 1.6 0 0 1 19 5.1v13.8a1.6 1.6 0 0 1-1.6 1.6H6.6A1.6 1.6 0 0 1 5 18.9V5.1a1.6 1.6 0 0 1 1.6-1.6z', 'M9 3.8v16.4M12.2 8.4h3.6M12.2 12h3.6', ''),
 'sol': ('M10.8 4l2 5.4 5.4 2-5.4 2-2 5.4-2-5.4-5.4-2 5.4-2zM18.6 15.4l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z', '', ''),
 'yen': (coin, 'M9 7.8l3 4.2 3-4.2M12 12v4.8M9.6 12.4h4.8M9.6 14.6h4.8', ''),
 'usd': (coin, 'M14.7 9.5c-.5-.9-1.5-1.4-2.7-1.4-1.5 0-2.6.7-2.6 1.9 0 2.7 5.4 1.3 5.4 4 0 1.2-1.2 1.9-2.8 1.9-1.3 0-2.4-.5-2.9-1.4M12 6.5v1.6M12 15.9v1.6', ''),
 'ipo': ('M7.4 4.8h9.2L21 10l-9 9.8L3 10z', 'M3.6 10h16.8M9 10.2l3 8.6M15 10.2l-3 8.6', ''),
 'event': ('M4.6 11.4h14.8V19a1.6 1.6 0 0 1-1.6 1.6H6.2A1.6 1.6 0 0 1 4.6 19zM3.6 7.8h16.8v3.6H3.6z', 'M12 8v12.4', 'M12 7.6C10.6 3.2 6 3 6.3 5.6c.2 1.5 2.7 2 5.7 2zM12 7.6c1.4-4.4 6-4.6 5.7-2-.2 1.5-2.7 2-5.7 2z'),
 'card': ('M4.6 5.6h14.8A1.6 1.6 0 0 1 21 7.2v9.6a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 16.8V7.2a1.6 1.6 0 0 1 1.6-1.6z', 'M3.4 9.8h17.2M6.4 14.8h4', ''),
 'mvno': ('M8 3h8a1.700 1.700 0 0 1 1.700 1.700v14.600A1.700 1.700 0 0 1 16 21H8a1.700 1.700 0 0 1-1.700-1.700V4.700A1.700 1.700 0 0 1 8 3z', 'M6.600 6.600h10.800M6.600 16.800h10.800M11.700 18.900h.6', ''),
 'assets': ('M5 10.6C6 7.6 9 6.1 12 6.1h1.2c1-1.3 2.4-1.9 4-1.9l-.5 2.8c1.2.8 2 1.8 2.4 3.1H21v4.4h-1.9c-.5 1.1-1.2 2-2.1 2.7v2.9h-3v-1.6c-1.4.2-2.8.2-4 0v1.6H7v-2.7C5 16 4.2 13.3 5 10.6z', 'M10 9.3c1.3-.5 2.7-.5 4 0M16.3 11.1v.2', 'M4.7 11.4c-1.5 0-2.2-.8-2-2'),
 'settings': (gear, 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z', ''),
}
def line(k, w): b, d, x = IC[k]; return svg(24, 24, f'<path d="{b}{d}{x}" fill="none" stroke="#000" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round"/>')
def solid(k): b, d, x = IC[k]; return svg(24, 24, f'<mask id="m"><g stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7"><path d="{b}" fill="#fff" stroke="#fff"/><path d="{x}" fill="none" stroke="#fff"/><path d="{d}" fill="none" stroke="#000"/></g></mask><path d="M0 0h24v24H0z" mask="url(#m)"/>')
PX = {
 'home': '.....##.....|....####....|...##..##...|..##....##..|.##......##.|##........##|.#..#..#..#.|.#.######.#.|.#..####..#.|.#...##...#.|.#........#.|.##########.',
 'book': '.##########.|.#.#......#.|.#.#......#.|.#.#.####.#.|.#.#......#.|.#.#.####.#.|.#.#......#.|.#.#.##...#.|.#.#......#.|.#.#......#.|.#.#......#.|.##########.',
 'sol': '....#.......|....#.......|...###......|...###......|.#######....|...###......|...###...#..|....#...###.|....#..#####|........###.|.........#..|............',
 'yen': '...######...|..#......#..|.#.#....#.#.|#...#..#...#|#....##....#|#..######..#|#....##....#|#..######..#|#....##....#|.#...##...#.|..#......#..|...######...',
 'usd': '...######...|..#..##..#..|.#..####..#.|#..#.##.#..#|#..#.##....#|#...####...#|#....##.#..#|#..#.##.#..#|#...####...#|.#...##...#.|..#......#..|...######...',
 'ipo': '............|..########..|.#..#..#..#.|#..#....#..#|############|.#..#..#..#.|.#...##...#.|..#..##..#..|...#.##.#...|....####....|.....##.....|............',
 'event': '..##....##..|.#..#..#..#.|..##.##.##..|############|#....##....#|############|.#...##...#.|.#...##...#.|.#...##...#.|.#...##...#.|.#...##...#.|.##########.',
 'card': '............|............|.##########.|#..........#|############|############|#..........#|#.###......#|#..........#|.##########.|............|............',
 'mvno': '...######...|..#......#..|..########..|..#......#..|..#......#..|..#......#..|..#......#..|..#......#..|..########..|..#......#..|..#..##..#..|...######...',
 'assets': '............|........##..|...######.#.|..#.......#.|#.#.###..#.#|###.......##|.#.........#|.#........##|.#........#.|..#......#..|..#.#..#.#..|..###..###..',
 'settings': '.....##.....|.#.####.#...|.########.#.|..##....##..|.##......##.|###..##..###|###..##..###|.##......##.|..##....##..|.#.######.#.|....####....|.....##.....',
}
def grid(s, c='#000', ox=0, oy=0, z=1): return f'<path fill="{c}" d="' + ''.join(f'M{ox + x * z} {oy + y * z}h{z}v{z}h-{z}z' for y, r in enumerate(s.split('|')) for x, ch in enumerate(r) if ch == '#') + '"/>'
SETS = {'diary': lambda k: line(k, 1.9), 'ribbon': solid, 'candy': solid, 'letter': lambda k: line(k, 1.15), 'retro': lambda k: uri(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12 12" shape-rendering="crispEdges">{grid(PX[k])}</svg>')}

# ---- 리본 ----
def bow(c, d, l): return f'''<path d="M-5 5C-14 16-20 24-30 33l9 1 5 7c6-10 11-20 14-32zM5 5c9 11 15 19 25 28l-9 1-5 7C10 31 5 21 2 9z" fill="{d}"/>
<path d="M-4-2C-16-20-38-25-45-17-51-8-49 12-41 17-31 21-14 11-4 4zM4-2C16-20 38-25 45-17 51-8 49 12 41 17 31 21 14 11 4 4z" fill="{c}"/>
<path d="M-8 0C-18-3-28-5-37-3M-8 3c-9 3-18 6-26 7M8 0c10-3 20-5 29-3M8 3c9 3 18 6 26 7" fill="none" stroke="{d}" stroke-width="2" stroke-linecap="round"/>
<path d="M-34-15c-6 1-9 6-9 13M23-15c6-2 11-2 14 0" fill="none" stroke="{l}" stroke-width="2.6" stroke-linecap="round" opacity=".8"/><rect x="-9" y="-9" width="18" height="19" rx="7.5" fill="{c}"/><rect x="-9" y="-9" width="18" height="19" rx="7.5" fill="none" stroke="{d}" stroke-width="1.6"/>'''
berry = '''<g id="b"><path d="M0-9C10-14 19-7 17 3 15 13 6 22 0 23-6 22-15 13-17 3-19-7-10-14 0-9z" fill="#e8506a"/><g fill="#ffe3a3"><ellipse cx="-8" cy="1" rx="1.2" ry="1.9"/><ellipse cx="0" cy="4" rx="1.2" ry="1.9"/><ellipse cx="8" cy="1" rx="1.2" ry="1.9"/><ellipse cx="-4" cy="11" rx="1.2" ry="1.9"/><ellipse cx="4.500" cy="11" rx="1.2" ry="1.9"/></g><path d="M0-8C-4-5-9-4-12-7-8-8-6-10-5-12-9-13-10-15-10-17-5-17-2-15 0-12 2-15 5-17 10-17 10-15 9-13 5-12 6-10 8-8 12-7 9-4 4-5 0-8z" fill="#6fae5c"/></g>'''
def heart(x, y, s, c, extra=''): return f'<path transform="translate({x} {y}) scale({s})" d="M0 9C-12 1-13-6-9-9.500-5.500-12-1.500-10 0-6 1.500-10 5.500-12 9-9.500 13-6 12 1 0 9z" fill="{c}" {extra}/>'
def star(x, y, s, c, extra=''):
    p = ' '.join(f'{x + s * (1 if i % 2 == 0 else .5) * math.sin(i * math.pi / 5):.1f},{y - s * (1 if i % 2 == 0 else .5) * math.cos(i * math.pi / 5):.1f}' for i in range(10)); return f'<polygon points="{p}" fill="{c}" stroke-linejoin="round" {extra}/>'
def daisy(x, y, s, c='#fff', m='#f7c548', o=''): return f'<g transform="translate({x} {y}) scale({s})">' + ''.join(f'<ellipse rx="5.500" ry="9" cy="-11" transform="rotate({i * 45})" fill="{c}" {o}/>' for i in range(8)) + f'<circle r="6.500" fill="{m}"/></g>'
stk = 'stroke="#fff" stroke-width="5" paint-order="stroke"'  # 스티커처럼 흰 테두리
rose = lambda x, y, s, c, d: f'<g transform="translate({x} {y}) scale({s})"><path d="M0-17C11-19 19-10 17 1 16 12 8 18 0 18S-16 12-17 1C-19-10-11-19 0-17z" fill="{c}"/><path d="M-3-3c0-6 9-6 9 1 0 8-14 8-14-2 0-11 19-12 20 1C13 11-14 13-15-1M-13 7C-7 17 10 16 15 4" fill="none" stroke="{d}" stroke-width="1.6" stroke-linecap="round"/></g>'
leaf = lambda x, y, r, s=1: f'<path transform="translate({x} {y}) rotate({r}) scale({s})" d="M0 0C6-9 18-11 28-5 20 4 9 6 0 0zM0 0C9-3 17-4 24-4.500" fill="#9aa884" stroke="#6f7d5c" stroke-width=".8"/>'
ART = {
 'diary': f'''<g {stk}>{star(120, 34, 13, '#f7c548', stk)}{heart(196, 104, 1.05, '#ee7a68', stk)}</g>
  <g transform="rotate(8 170 50)"><g fill="#fff"><circle cx="172" cy="50" r="38"/></g>{daisy(172, 50, 1.75, '#fdf3ee', '#f7c548', 'stroke="#ecb7a6" stroke-width="1"')}<g fill="none" stroke="#6b4a2b" stroke-width="1.6" stroke-linecap="round"><path d="M167.500 47v1.500M176.500 47v1.500M168.500 53c2 2.500 5 2.500 7 0"/></g></g>
  <path d="M132 88c6-5 10 5 16 0s10 5 16 0" fill="none" stroke="#6fb7a5" stroke-width="3" stroke-linecap="round"/>''',
 'ribbon': f'''<defs>{berry}</defs><path d="M150-4c-6 22-14 30-30 40M172-4c0 24 2 36 8 50M196-4c6 20 8 40 4 76" fill="none" stroke="#7fb56c" stroke-width="2.600" stroke-linecap="round"/>{daisy(150, 30, .95, '#fff', '#f7c548', 'stroke="#f3b6c2" stroke-width="1"')}{daisy(206, 40, .7, '#fff', '#f7c548', 'stroke="#f3b6c2" stroke-width="1"')}<use href="#b" transform="translate(116 48) rotate(16) scale(1.02)"/><use href="#b" transform="translate(178 62) rotate(-8) scale(1.3)"/><use href="#b" transform="translate(204 92) rotate(10) scale(.86)"/>{heart(140, 88, .7, '#f3a3b3')}{heart(88, 26, .5, '#f8c3cd')}''',
 'candy': f'''<path d="M192 78c-6 26 6 34-4 62" fill="none" stroke="#b9a4e6" stroke-width="2"/><path transform="translate(190 46) scale(2.6)" d="M0 12C-12 3-13-5-9-9-5.500-12-1.500-10 0-6.500 1.500-10 5.500-12 9-9 13-5 12 3 0 12z" fill="#ff9ccb"/><path d="M172 32c1-6 5-9 10-9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".85"/>
  <path d="M96 86a16 16 0 0 1 3-31.500 23 23 0 0 1 43-7 18 18 0 0 1 25 17 11 11 0 0 1-2 21.500z" fill="#fff"/><path d="M96 86a16 16 0 0 1-11-26c2 14 14 18 30 18h50a11 11 0 0 1 0 8z" fill="#d9ccfa" opacity=".7"/><g fill="none" stroke="#7a57bd" stroke-width="2" stroke-linecap="round"><path d="M118 64v2M134 64v2M122.500 70c2 2.500 5 2.500 7 0"/></g><circle cx="113" cy="71" r="3.500" fill="#ffc1dc"/><circle cx="139" cy="71" r="3.500" fill="#ffc1dc"/>
  {star(98, 26, 9, '#ffd76a')}{star(210, 104, 6, '#8fe0cf')}<circle cx="146" cy="20" r="4" fill="#9fe3d6"/><circle cx="82" cy="46" r="3" fill="#ffb3d5"/>''',
 'letter': f'''<path d="M214 6C196 40 176 62 128 78M196 36c4 20 2 36-6 54M172 60c-2 14-8 24-16 32" fill="none" stroke="#7f8c69" stroke-width="1.4"/>{leaf(186, 50, -150, .9)}{leaf(198, 44, 60, .85)}{leaf(150, 71, 170, .85)}{leaf(160, 67, 40, .7)}{leaf(206, 22, -165, .8)}{rose(190, 94, .8, '#d8a0a4', '#a55c66')}{rose(174, 40, 1.15, '#c67d85', '#8c3f4c')}{rose(122, 78, .62, '#e6c1bd', '#b9787c')}<g fill="#b8925a"><circle cx="140" cy="46" r="1.800"/><circle cx="146" cy="38" r="1.300"/><circle cx="210" cy="66" r="1.600"/></g>''',
}
H = '.##...##.|####.####|#########|#########|.#######.|..#####..|...###...|....#....'
CUR = '#........|##.......|###......|####.....|#####....|######...|#######..|####.....|##.##....|#..##....|....##...'
ART['retro'] = f'''<g shape-rendering="crispEdges"><g stroke="#3f3d8f" stroke-width="3"><path d="M116 22h88v68h-88z" fill="#efeaff"/><path d="M126 32h68v44h-68z" fill="#bfe6ff"/><path d="M146 90h28v10h-28zM130 100h60v9h-60z" fill="#d9d2f7"/></g><path d="M126 32h68v6h-68z" fill="#fff" opacity=".6"/>{grid(H, '#ff6fae', 146, 42, 3)}<path d="M182 81h8v4h-8z" fill="#7be0b0"/>{grid(H, '#ff9cc6', 78, 26, 2)}{grid(CUR, '#3f3d8f', 190, 84, 3)}</g>'''
MISC = {
 'ribbon': '--bow:' + svg(104, 64, bow('#f08ea1', '#da5a76', '#ffe0e6'), -52, -23),
 'retro': '--winbtn:' + uri('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 14" shape-rendering="crispEdges"><g fill="#fff" stroke="#3f3d8f" stroke-width="2"><path d="M1 1h12v12H1zM19 1h12v12H19zM37 1h12v12H37z"/></g><path d="M4 9h6v2H4zM22 4h6v2h-6zM22 6h1v4h-1zM27 6h1v4h-1zM22 9h6v1h-6zM40 4h2v2h2v-2h2v2h-2v2h2v2h-2v-2h-2v2h-2v-2h2V6h-2z" fill="#3f3d8f"/></svg>'),
}
out = ['/* tools/decoart.py 가 만든 파일 (직접 고치지 마세요) */']
for t, f in SETS.items():
    out.append(f'[data-theme={t}]{{--art:{svg(220, 170, ART[t])};{MISC.get(t, "")}}}')
    out.append(f'html[data-theme={t}]{{' + ';'.join(f'--i-{k}:{f(k)}' for k in IC) + '}')
(pathlib.Path(__file__).resolve().parent.parent / 'css/decoart.css').write_text('\n'.join(out) + '\n')
