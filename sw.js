// 설치형 앱(홈 화면 앱)으로 쓰기 위한 서비스 워커. 파일을 따로 저장하지 않고 늘 인터넷에서 새로 받아요(예전 화면이 남지 않게).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => { if (e.request.method === 'GET' && e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => new Response('<meta charset="utf-8"><body style="background:#0b0e14;color:#ddd;font-family:sans-serif;padding:40px">인터넷에 연결되면 다시 열어 주세요.</body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }))); });
