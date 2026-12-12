// Gemini(구글 AI) 무료 키로 글·사진을 읽는 작은 도우미.
// 키는 이 기기(브라우저)에만 저장돼요. 서버·백업·GitHub 어디에도 올라가지 않아요.
const K = 'gemKey', KM = 'gemModel';
// 이름이 자주 바뀌어서, 안 되면 다음 모델로 넘어가요. (최신 Flash → 2.5 Flash → 가벼운 Flash-Lite)
const MODELS = ['gemini-flash-latest', 'gemini-2.5-flash', 'gemini-flash-lite-latest', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];
const URL0 = 'https://generativelanguage.googleapis.com/v1beta/models/';

export const getKey = () => { try { return localStorage.getItem(K) || ''; } catch { return ''; } };
export const setKey = v => { try { v ? localStorage.setItem(K, v.trim()) : localStorage.removeItem(K); localStorage.removeItem(KM); } catch { } };
export const model = () => { try { return localStorage.getItem(KM) || ''; } catch { return ''; } };

const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
const sleep = ms => new Promise(r => setTimeout(r, ms));

export function parseJSON(t) {
  t = String(t || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { }
  const i = Math.min(...['[', '{'].map(c => { const k = t.indexOf(c); return k < 0 ? 1e9 : k; })), j = Math.max(t.lastIndexOf(']'), t.lastIndexOf('}'));
  if (i < 1e9 && j > i) try { return JSON.parse(t.slice(i, j + 1)); } catch { }
  throw Object.assign(new Error('AI 답을 읽지 못했어요. 다시 눌러 주세요.'), { code: 'bad_json' });
}

/** prompt(글) + images(Blob 배열)를 보내고 답을 받아요. json:true 면 JSON으로 풀어서 돌려줘요. */
export async function gen(prompt, { images = [], json = true, temp = 0.2 } = {}) {
  const key = getKey(); if (!key) throw Object.assign(new Error('Gemini 키가 없어요'), { code: 'no_key' });
  const parts = [{ text: prompt }];
  for (const b of images) parts.push({ inline_data: { mime_type: b.type || 'image/jpeg', data: await b64(b) } });
  const body = JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: temp, ...(json ? { responseMimeType: 'application/json' } : {}) } });
  const order = [...new Set([model(), ...MODELS].filter(Boolean))];
  let last = null;
  for (const m of order) {
    for (let tryN = 0; tryN < 2; tryN++) {
      let res;
      try { res = await fetch(URL0 + m + ':generateContent', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body }); }
      catch (e) { throw Object.assign(new Error('인터넷 연결을 확인해 주세요'), { code: 'network' }); }
      let d = {}; try { d = await res.json(); } catch { }
      if (res.ok) {
        try { localStorage.setItem(KM, m); } catch { }
        const c = d.candidates?.[0], text = (c?.content?.parts || []).map(p => p.text || '').join('');
        if (!text) throw Object.assign(new Error(c?.finishReason === 'SAFETY' ? 'AI가 이 내용은 답하지 않았어요' : 'AI가 빈 답을 보냈어요. 다시 눌러 주세요.'), { code: 'empty' });
        return json ? parseJSON(text) : text;
      }
      const msg = d.error?.message || '', st = d.error?.status || '';
      if (res.status === 400 && /API key|API_KEY/i.test(msg + JSON.stringify(d.error?.details || ''))) throw Object.assign(new Error('Gemini 키가 맞지 않아요. 설정에서 키를 다시 넣어 주세요.'), { code: 'bad_key' });
      if (res.status === 403) throw Object.assign(new Error('이 키로는 Gemini를 쓸 수 없어요. 키를 새로 만들어 넣어 주세요.'), { code: 'bad_key' });
      last = Object.assign(new Error(res.status === 429 ? '무료 사용량이 잠시 꽉 찼어요. 1분쯤 뒤에 다시 해 주세요. (하루 한도를 다 쓰면 내일 다시 돼요)' : `AI 오류 (${res.status}) ${msg.slice(0, 120)}`), { code: res.status === 429 ? 'rate_limited' : st || 'error', status: res.status });
      if (res.status === 503 && tryN === 0) { await sleep(2500); continue; } // 잠깐 붐빔 → 한 번 더
      break; // 404(모델 없음)·429(이 모델 한도)·그 밖 → 다음 모델
    }
    if (last && ![404, 429, 500, 503].includes(last.status)) throw last;
  }
  throw last || new Error('AI에 연결하지 못했어요');
}
