// 설치형 앱(홈 화면 앱)으로 쓰기 위한 서비스 워커. 파일을 따로 저장하지 않고 늘 인터넷에서 새로 받아요(예전 화면이 남지 않게).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response('<meta charset="utf-8"><body style="background:#0b0e14;color:#ddd;font-family:sans-serif;padding:40px">인터넷에 연결되면 다시 열어 주세요.</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))); });
// 갤러리 「공유 → 굴려굴려」: 받은 사진을 잠깐 보관했다가 가계부 화면에서 읽어요 (설치한 앱에서만)
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'POST' || !u.pathname.endsWith('/share-target')) return;
  e.respondWith((async () => {
    try {
      const fd = await e.request.formData(), c = await caches.open('gul-share'); let k = 0;
      for (const f of fd.getAll('img')) if (f && f.size) await c.put(new Request('./shared/' + Date.now() + '-' + (k++)), new Response(f, { headers: { 'Content-Type': f.type || 'image/jpeg' } }));
    } catch (err) { }
    return Response.redirect(new URL('./?shared=1#book', self.registration.scope).href, 303);
  })());
});
// 상장일 아침 알림 (tools/ipopush.py 가 보내요). 누르면 공모주 탭을 열어요.
self.addEventListener('push', e => { let d = {}; try { d = e.data.json(); } catch { } e.waitUntil(self.registration.showNotification(d.title || '굴려굴려', { body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag || 'ipo', data: d.url || './#ipo' })); });
self.addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => { const u = new URL(e.notification.data || './#ipo', self.registration.scope).href, w = (await self.clients.matchAll({ type: 'window' }))[0]; if (w) { await w.focus(); try { await w.navigate(u); } catch { } } else await self.clients.openWindow(u); })()); });
