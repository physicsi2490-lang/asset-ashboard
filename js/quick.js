// 가계부 빠른 입력: 캡처 사진 글자 읽기(기기 안에서, 무료) + 적거나 말한 글·카드 문자 정리 → 확인 한 번으로 저장.
// AI 서비스나 복사·붙여넣기 없이 앱 안에서 끝나요. 사진 글자 읽기는 Tesseract.js(오픈소스)를 vendor/ocr 에 넣어 씁니다.
import { today, addDays, uid, esc, won } from './util.js?v=202612151630b';

/* ---------- 분류 추측 (가게 이름·낱말) ---------- */
const OUTK = [
  ['구독', /넷플릭스|유튜브\s*프리미엄|유튜브프리미엄|멜론|티빙|웨이브|디즈니|쿠팡와우|네이버플러스|구독|애플\s*뮤직|스포티파이|정기결제/i],
  ['식비', /배민|배달의민족|요기요|쿠팡이츠|김밥|밥|점심|저녁|아침|식당|치킨|피자|국밥|분식|맥도날드|버거|롯데리아|맘스터치|짜장|짬뽕|초밥|고기|삼겹|족발|떡볶이|냉면|칼국수|도시락|한식|중식|일식|천국|반점|식육/],
  ['카페·간식', /커피|카페|스타벅스|스벅|이디야|투썸|메가\s*커피|메가MGC|빽다방|컴포즈|할리스|폴바셋|빵|베이커리|파리바게|뚜레쥬르|편의점|GS25|CU|세븐일레븐|이마트24|아이스크림|배스킨|간식|디저트|도넛/i],
  ['장보기', /마트|이마트|홈플러스|롯데마트|코스트코|트레이더스|시장|장보기|쿠팡|컬리|SSG|노브랜드|하나로|식자재|정육/i],
  ['교통·차량', /택시|카카오\s*T|버스|지하철|교통|티머니|주유|기름|칼텍스|에너지|S-?OIL|오일뱅크|주차|톨비|하이패스|도로공사|KTX|SRT|코레일|기차|세차/i],
  ['주거·관리비', /관리비|월세|전기|가스|수도|한전|아파트/],
  ['통신', /통신|휴대폰|핸드폰|SKT|KT\b|LG\s*U\+|유플러스|인터넷|알뜰폰/i],
  ['의료·건강', /병원|약국|약값|의원|치과|한의원|안과|피부과|정형외과|내과|헬스|필라테스|요가/],
  ['교육', /학원|교보|예스24|알라딘|강의|수업|교재|책/],
  ['경조사·선물', /축의|부의|조의|선물|경조사|생일|꽃/],
  ['여가·여행', /영화|CGV|메가박스|롯데시네마|여행|호텔|숙소|야놀자|여기어때|항공|비행기|노래방|PC방|게임|놀이|캠핑/i],
  ['보험', /보험/],
  ['쇼핑', /옷|신발|다이소|올리브영|무신사|쇼핑|백화점|아울렛|11번가|G마켓|옥션|지그재그|에이블리|네이버페이|스마트스토어|자라|유니클로/i],
];
const INK = [['월급', /월급|급여|상여/], ['이자·배당', /이자|배당/], ['환급·지원금', /환불|취소|캐시백|지원금|환급|돌려받/], ['용돈', /용돈/], ['부수입', /부업|중고|당근|판매|수입|리워드/]];
const INWORD = /입금|월급|급여|상여|환불|승인\s*취소|결제\s*취소|취소\s*승인|캐시백|이자|배당|받음|받았|용돈|환급|지원금/;
export function guessCat(text, kind, cats) {
  for (const c of cats) if (c.length >= 2 && text.includes(c)) return c; // 내가 만든 분류 이름이 들어 있으면 그것
  for (const [c, re] of kind === 'in' ? INK : OUTK) if (re.test(text) && cats.includes(c)) return c;
  return kind === 'in' ? '기타 수입' : '기타 지출';
}

/* ---------- 금액·날짜 ---------- */
const n = s => +String(s).replace(/[^\d.]/g, '') || 0;
/** "4500", "4,500원", "3만2천", "23만원", "1.5만", "만오천원"(일부) → 원 */
export function amountOf(s) {
  s = String(s);
  let m = s.match(/(\d+(?:\.\d+)?)\s*만\s*(?:(\d+)\s*천)?\s*(\d+)?\s*원?/);
  if (m) return Math.round(n(m[1]) * 1e4 + (m[2] ? n(m[2]) * 1e3 : 0) + (m[3] && !m[2] && m[3].length <= 4 ? n(m[3]) : 0));
  m = s.match(/(\d+(?:\.\d+)?)\s*천\s*(\d+)?\s*원?/); if (m) return Math.round(n(m[1]) * 1e3 + (m[2] ? n(m[2]) : 0));
  const won = [...s.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)].map(x => n(x[1])).filter(v => v >= 10);
  if (won.length) return won[0];
  const nums = [...s.replace(/\d{1,2}[./]\d{1,2}(?:[./]\d{1,4})?|\d{1,2}:\d{2}|\(\d{3,4}\)|\d{4}[-*]\d{2,4}/g, ' ').matchAll(/\d{1,3}(?:,\d{3})+|\d{3,}/g)].map(x => n(x[0])).filter(v => v >= 100 && v < 1e9);
  return nums.length ? nums[nums.length - 1] : 0;
}
function fixYear(m, d) { const t = today(), y = +t.slice(0, 4); let s = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; if (s > t) s = `${y - 1}${s.slice(4)}`; return s; }
export function dateOf(s) {
  s = String(s);
  if (/그제|그저께/.test(s)) return addDays(today(), -2);
  if (/어제/.test(s)) return addDays(today(), -1);
  if (/오늘/.test(s)) return today();
  let m = s.match(/(20\d{2})[.\-/년]\s*(\d{1,2})[.\-/월]\s*(\d{1,2})/); if (m && +m[2] <= 12 && +m[3] <= 31) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/); if (m && +m[1] <= 12 && +m[2] <= 31) return fixYear(+m[1], +m[2]);
  m = s.match(/(?:^|[^\d,])(\d{1,2})[./](\d{1,2})(?![\d,])/); if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return fixYear(+m[1], +m[2]);
  return '';
}
const NOISE = /^\s*(\[?web발신\]?|일시불|할부|\d+개월|승인|체크|누적.*|잔액.*|한도.*|합계.*|총\s*\d.*|이용\s*내역|결제\s*내역|카드\s*이용.*|정기결제|자세히.*|더보기|전체|조회|국내|해외|포인트.*|적립.*)\s*$/i;
const PERSON = /^[가-힣]\*[가-힣]$|^[가-힣]{1,2}\*+$/;
function clean(s) {
  return String(s).replace(/\[?web발신\]?/ig, ' ').replace(/[가-힣A-Za-z]*카드\s*\(\d{3,4}\)\s*(승인|취소)?/g, ' ').replace(/\(\d{3,4}\)/g, ' ')
    .replace(/(\d{1,3}(?:,\d{3})+|\d+)\s*원/g, ' ').replace(/\d+(?:\.\d+)?\s*만\s*(\d+\s*천)?\s*원?|\d+\s*천\s*원?/g, ' ')
    .replace(/(20\d{2}\s*[.\-/년]\s*)?\d{1,2}\s*[./월]\s*\d{1,2}\s*일?/g, ' ').replace(/\(\s*[월화수목금토일]\s*\)|[월화수목금토일]요일/g, ' ').replace(/\d{1,2}:\d{2}/g, ' ')
    .replace(/일시불|\d+개월|할부|승인|누적[\d,]*원?|오늘|어제|그제|그저께|공동|같이|우리|개인/g, ' ').replace(/(^|\s)[\d,]{3,}(?=\s|$)/g, ' ').replace(/[·|:]+/g, ' ').replace(/\s+/g, ' ').trim();
}
const isDateLine = l => !!dateOf(l) && !clean(l) && !amountOf(l.replace(/\d{1,2}[./]\d{1,2}|\d{1,2}:\d{2}/g, ''));

/** 사진에서 읽은 글을 거래로 나누기. 반환: [{date, kind, amount, memo, raw}] */
export function parseText(text, { fromImage = false } = {}) {
  text = String(text || '').replace(/\r/g, ''); if (fromImage) text = text.replace(/([가-힣])[ \t]+(?=[가-힣])/g, '$1');
  const lines = text.split(/\n/).map(l => l.trim()).filter(Boolean);
  const sms = /web발신|승인/i.test(text);
  const out = []; let curDate = '';
  // 사진이 아니고 문자도 아니면: 줄마다(또는 쉼표마다) 하나씩
  if (!fromImage && !sms) {
    for (const part of lines.flatMap(l => l.split(/[,，;]\s*(?=[^\d])/))) {
      const amt = amountOf(part); if (!amt) continue;
      out.push({ date: dateOf(part) || today(), kind: INWORD.test(part) ? 'in' : 'out', amount: amt, memo: clean(part), raw: part, joint: /공동|같이|우리/.test(part) });
    }
    return out;
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/누적|잔액|한도|합계|결제\s*예정|총\s*결제|이용\s*가능/.test(l)) continue;
    if (isDateLine(l)) { curDate = dateOf(l); continue; }
    const amt = /\d/.test(l) ? amountOf(l) : 0;
    if (!amt || (!/원/.test(l) && !/\d,\d{3}/.test(l) && fromImage)) continue;
    const smsHere = sms && lines.slice(Math.max(0, i - 3), i + 1).some(x => /web발신|승인/i.test(x));
    let memo = clean(l), date = dateOf(l);
    if (!date && smsHere) for (const k of [i + 1, i + 2]) if (lines[k] && isDateLine(lines[k])) { date = dateOf(lines[k]); break; }
    date = date || curDate;
    const near = k => { const x = lines[k]; return x && !NOISE.test(x) && !PERSON.test(x.trim()) && !amountOf(x) && clean(x) ? clean(x) : ''; };
    if (!memo) {
      const order = smsHere ? [i + 1, i + 2, i + 3, i - 1] : [i - 1, i + 1, i - 2];
      for (const k of order) { if (lines[k] && isDateLine(lines[k])) { date = date || dateOf(lines[k]); continue; } const m2 = near(k); if (m2) { memo = m2; break; } }
    }
    const block = lines.slice(Math.max(0, i - 2), i + 3).join(' ');
    out.push({ date: date || today(), kind: INWORD.test(l) || (smsHere && /취소/.test(block)) ? 'in' : 'out', amount: amt, memo: memo.slice(0, 40), raw: l });
  }
  const seen = new Set(); return out.filter(o => { const k = o.date + o.amount + o.memo; if (seen.has(k)) return false; seen.add(k); return true; });
}

/* ---------- 사진 글자 읽기 (기기 안에서) ---------- */
let wP = null;
const base = new URL('../vendor/ocr/', import.meta.url).href;
function loadScript(src) { return new Promise((ok, no) => { if (window.Tesseract) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
async function worker(onP) {
  if (!wP) wP = (async () => {
    await loadScript(base + 'tesseract.min.js');
    return window.Tesseract.createWorker(['kor', 'eng'], 1, { workerPath: base + 'worker.min.js', corePath: base, langPath: base + 'lang', gzip: true, logger: m => onP?.(m) });
  })().catch(e => { wP = null; throw e; });
  return wP;
}
/** 어두운 화면 캡처는 밝게 뒤집고, 작은 사진은 키워서 읽기 쉽게 */
async function prep(file) {
  const bm = await createImageBitmap(file), sc = bm.width < 900 ? 2 : bm.width > 2000 ? 2000 / bm.width : 1;
  const c = document.createElement('canvas'); c.width = Math.round(bm.width * sc); c.height = Math.round(bm.height * sc);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0, c.width, c.height); bm.close?.();
  const d = g.getImageData(0, 0, c.width, c.height), p = d.data; let sum = 0;
  for (let i = 0; i < p.length; i += 4 * 16) sum += p[i] * .3 + p[i + 1] * .59 + p[i + 2] * .11;
  if (sum / (p.length / 64) < 110) { for (let i = 0; i < p.length; i += 4) { p[i] = 255 - p[i]; p[i + 1] = 255 - p[i + 1]; p[i + 2] = 255 - p[i + 2]; } g.putImageData(d, 0, 0); }
  return c;
}
export async function readImages(files, onStatus) {
  let all = []; const list = [...files];
  onStatus?.('글자 읽기 준비 중… (처음 한 번은 조금 걸려요)');
  const w = await worker(m => { if (m.status === 'loading language traineddata' || m.status === 'loading tesseract core') onStatus?.('글자 읽기 준비 중… (처음 한 번은 조금 걸려요)'); });
  for (let k = 0; k < list.length; k++) {
    onStatus?.(`사진 ${k + 1} / ${list.length}장 읽는 중…`);
    const r = await w.recognize(await prep(list[k]));
    all = all.concat(parseText(r.data.text, { fromImage: true }).map(o => ({ ...o, pic: k + 1 })));
  }
  return all;
}

/** 사진 글자만 읽어서 돌려줘요 (엔화 토스 캡처처럼 다른 규칙으로 정리할 때) */
export async function readTexts(files, onStatus) {
  const out = [], list = [...files];
  onStatus?.('글자 읽기 준비 중… (처음 한 번은 조금 걸려요)');
  const w = await worker();
  for (let k = 0; k < list.length; k++) { onStatus?.(`사진 ${k + 1} / ${list.length}장 읽는 중…`); out.push((await w.recognize(await prep(list[k]))).data.text); }
  return out;
}

/* ---------- 공유받은 사진 (갤러리 → 공유 → 굴려굴려) ---------- */
export async function takeShared() {
  if (!('caches' in window)) return [];
  try {
    const c = await caches.open('gul-share'), keys = await c.keys(), files = [];
    for (const k of keys) { const r = await c.match(k); const b = await r.blob(); files.push(new File([b], 'shared.jpg', { type: b.type || 'image/jpeg' })); await c.delete(k); }
    return files;
  } catch { return []; }
}
export const fmtRow = o => `${o.date.slice(5).replace('-', '/')} · ${esc(o.memo || '내용 없음')} · ${won(o.amount)}`;
export { uid };
