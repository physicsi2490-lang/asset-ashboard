// 함께 쓰는 가계부 코멘트: 서로 나눈 합계(homes/<id>/sums)만으로 지난주·지난달을 함께 돌아보고 자산을 늘리는 팁을 골라요.
// Claude가 쓴 글(homes/<id>/notes)이 있으면 그 글을, 없으면 여기서 계산한 글을 보여 줘요.
// 두 사람이 같이 보는 글이라 누가 더 썼는지 비교하지 않고, 각자의 자산·대출처럼 나누지 않은 정보는 쓰지 않아요.
import { man, addDays, addMonths } from './util.js?v=202612251100';

const FIXED = ['주거·관리비', '통신', '보험', '구독'];
const LIVING = ['식비', '카페·간식', '장보기', '쇼핑', '여가·여행'];
const oneOff = c => /경조|의료|병원|수리|세금/.test(c); // 어쩌다 한 번 나가는 돈: 줄이라고 하지 않아요
const won = n => man(n) + '원', md = d => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const mondayOf = d => addDays(d, -((new Date(d + 'T00:00').getDay() + 6) % 7));
export const lastWeek = today => addDays(mondayOf(today), -7);

/** 모두의 합계 더하기. n은 지출 건수(예전 버전이 올린 합계에는 없어서 지출이 있으면 충분히 적은 것으로 봐요) */
function join(people, store, key) {
  const r = { i: 0, o: 0, j: 0, n: 0, c: {} };
  for (const p of people) {
    const v = p.s?.[store]?.[key]; if (!v) continue;
    r.i += v.i || 0; r.o += v.o || 0; r.j += v.j || 0; r.n += v.n ?? (v.o ? 10 : 0);
    for (const [k, x] of Object.entries(v.c || {})) if (k.startsWith('out:')) r.c[k.slice(4)] = (r.c[k.slice(4)] || 0) + x;
  }
  return r;
}
/** 비교할 만한 주·달: 모두가 가계부를 쓴 때만 (한 사람이 나중에 시작했으면 지출이 갑자기 는 것처럼 보여서) */
const fair = (people, store, key, min) => join(people, store, key).n >= min && people.every(p => p.s?.[store]?.[key]?.o > 0);
const pick = (r, cats) => cats.reduce((t, c) => t + (r.c[c] || 0), 0);
const avgOf = (l, f) => l.length ? l.reduce((t, r) => t + f(r), 0) / l.length : 0;
const topOf = r => Object.entries(r.c).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]);
/** 평소보다 가장 많이 늘어난 분류 */
const jump = (r, base, min) => topOf(r).filter(([c]) => !oneOff(c) && !FIXED.includes(c)).map(([c, v]) => [c, v, avgOf(base, b => b.c[c] || 0)]).filter(([, v, a]) => a > 0 && v > a * 1.3 && v - a >= min).sort((a, b) => (b[1] - b[2]) - (a[1] - a[2]))[0];
const topLine = (r, k) => topOf(r).slice(0, k).map(([c, v]) => `**${c}** ${won(v)}(${Math.round(v / r.o * 100)}%)`).join(', ');

/** 화면에 보일 달: 보고 있는 지난 달, 이번 달을 보고 있으면 지난달(기록이 거의 없으면 이번 달 지금까지) */
export function noteMonth(people, view, today) {
  const now = today.slice(0, 7); if (view < now) return view;
  const prev = addMonths(now, -1); return join(people, 'months', prev).n >= 10 ? prev : now;
}

export function week(people, today) {
  const key = lastWeek(today), to = addDays(key, 6), r = join(people, 'weeks', key), points = [], tips = [];
  const out = { id: 'w-' + key, title: `지난주 ${md(key)}~${md(to)}`, to, points, tips };
  if (!r.n && !r.i) return out;
  const before = k => addDays(key, -7 * k), okay = k => fair(people, 'weeks', k, 5);
  const base = [1, 2, 3, 4].map(before).filter(okay).map(k => join(people, 'weeks', k)), prev = okay(before(1)) && join(people, 'weeks', before(1));
  points.push(`둘이 합쳐 **${won(r.o)}** 썼${r.i > 0 ? `고, 들어온 돈은 **${won(r.i)}**이에요` : '어요'}.`);
  if (prev) { const d = r.o - prev.o; points.push(Math.abs(d) < prev.o * .05 ? '지출은 그 전주와 비슷했어요.' : `지출이 그 전주보다 **${won(Math.abs(d))}** ${d > 0 ? '늘었어요' : '줄었어요'}.`); }
  if (r.o) points.push(`많이 쓴 곳: ${topLine(r, 3)}`);
  const once = topOf(r).filter(([c]) => oneOff(c)).reduce((t, x) => t + x[1], 0);
  if (once > r.o * .25) points.push(`이 중 **${won(once)}**은 경조사·병원비·수리비처럼 어쩌다 나가는 돈이라, 평소 씀씀이는 **${won(r.o - once)}** 정도예요.`);
  const live = pick(r, LIVING), av = avgOf(base, b => pick(b, LIVING)), up = jump(r, base, 20000);
  if (up) tips.push(`${up[0]} 지출이 평소 한 주(${won(up[2])})보다 많았어요. 이번 주는 ${won(up[2])} 안에서 써 보기로 둘이 정해 보세요.`);
  if (live >= 30000) {
    const goal = Math.max(1e4, Math.floor((av ? Math.min(live, av) : live) * .9 / 1e4) * 1e4), save = Math.round((av - goal) * 52 / 1e4) * 1e4;
    tips.push(`이번 주 생활비(식비·카페·장보기·쇼핑·여가) 목표를 **${won(goal)}**으로 잡아 보세요. ${save >= 1e5 ? `평소보다 줄인 만큼을 1년 이어 가면 약 ${won(save)}이 더 모여요.` : '정해 두면 새는 돈이 줄어요.'}`);
  }
  const turn = Math.round(new Date(key + 'T00:00Z') / 6048e5);
  tips.push(['주말에 10분만 함께 가계부를 열어 이번 주 큰 지출을 미리 이야기해 보세요. 미리 정한 지출은 덜 부담스러워요.',
    '아낀 돈은 생활비 통장에 두지 말고 그 주에 바로 저축 통장으로 옮겨 보세요. 옮겨야 진짜 모여요.',
    '둘이 함께 쓰는 돈은 「공동」으로 표시해 두면 우리 집 기본 생활비가 얼마인지 또렷해져요.',
    '5만원이 넘는 물건은 하루 뒤에 다시 이야기하고 사기로 약속해 보세요. 충동구매가 줄어요.'][turn % 4]);
  return out;
}

export function month(people, ym, today) {
  const now = ym === today.slice(0, 7), n = +ym.slice(5), r = join(people, 'months', ym), points = [], tips = [];
  const to = now ? today : addDays(addMonths(ym, 1) + '-01', -1);
  const out = { id: 'm-' + ym, title: `${ym.slice(0, 4)}년 ${n}월${now ? ' 지금까지' : ' 결산'}`, to, points, tips };
  if (!r.n && !r.i) return out;
  const before = k => addMonths(ym, -k), okay = k => fair(people, 'months', k, 10);
  const base = [1, 2, 3].map(before).filter(okay).map(k => join(people, 'months', k)), prev = okay(before(1)) && join(people, 'months', before(1));
  const net = r.i - r.o, rate = r.i > 0 ? net / r.i : null, so = now ? ' 지금까지' : '';
  points.push(`둘이 합쳐${so} **${won(r.i)}** 벌고 **${won(r.o)}** 써서, ${net >= 0 ? `**${won(net)}** 남겼어요` : `**${won(-net)}** 모자랐어요`}.`);
  if (rate !== null && rate >= 0) points.push(`번 돈의 **${Math.round(rate * 100)}%**를 남겼어요.${now ? ' 달이 끝나기 전이라 바뀔 수 있어요.' : ''}`);
  if (!now && prev) { const d = r.o - prev.o; points.push(Math.abs(d) < prev.o * .05 ? '지출은 그 전달과 비슷했어요.' : `지출이 그 전달보다 **${won(Math.abs(d))}** ${d > 0 ? '늘었어요' : '줄었어요'}.`); }
  if (r.o) points.push(`많이 쓴 곳: ${topLine(r, 3)}`);
  if (r.o && r.j) points.push(`지출 중 공동으로 쓴 돈은 **${won(r.j)}**(${Math.round(r.j / r.o * 100)}%)이에요.`);
  const fixed = pick(r, FIXED);

  if (rate !== null && net > 0) tips.push(rate < .2 ? `월급날 바로 번 돈의 20%(약 ${won(r.i * .2)})를 저축 통장으로 자동이체해 보세요. 쓰고 남은 돈을 모으는 것보다 잘 모여요.`
    : `남긴 ${won(net)}이 생활비로 섞이지 않게, 월급날 자동이체로 저축·투자 통장에 먼저 보내 보세요.`);
  else if (r.i > 0) tips.push('번 돈보다 쓴 돈이 많았어요. 다음 달은 꼭 필요한 지출부터 함께 적고, 나머지로 한 주 생활비를 정해 보세요.');
  const up = now ? null : jump(r, base, 50000);
  if (up) tips.push(`${up[0]} 지출이 최근 평균(${won(up[2])})보다 ${won(up[1] - up[2])} 많았어요. 다음 달 예산을 ${won(up[2])}으로 정하면 그만큼 더 모을 수 있어요.`);
  if (fixed >= 50000) tips.push(`매달 나가는 돈(주거·통신·보험·구독)이 ${won(fixed)}이에요. 안 쓰는 구독과 통신 요금제부터 함께 살펴보세요. 한 번 줄이면 매달 저절로 아껴져요.`);
  const full = (now ? [] : [r]).concat(base), spend = avgOf(full, b => b.o), keep = avgOf(full, b => b.i - b.o);
  if (spend) tips.push(`생활비 3달치(약 ${won(spend * 3)})를 비상금으로 먼저 채워 두면, 급한 일이 생겨도 모으던 저축이나 투자를 깨지 않아도 돼요.`);
  if (full.length > 1 && keep > 0) tips.push(`최근 ${full.length}달처럼 모으면 1년에 약 **${won(keep * 12)}**이에요. 이 돈으로 이루고 싶은 목표를 함께 정해 보세요.`);
  tips.push(n % 2 ? '오래 묶어 둘 돈은 연금저축·IRP처럼 세금을 돌려받는 계좌를 살펴보세요. 중간에 빼면 손해일 수 있으니 여윳돈으로만 하세요.'
    : '투자로 번 돈의 세금을 줄여 주는 ISA 계좌를 살펴보세요. 가입 조건과 의무 기간은 만들기 전에 꼭 확인하세요.');
  tips.splice(5); return out;
}
