// 앱 파일을 기기에 저장해 두는 도우미. 인터넷이 되면 항상 최신 파일을 먼저 받아요.
var C = "meal-ledger-v1";
var FILES = ["./", "index.html", "manifest.webmanifest", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "apple-touch-icon.png", "firebase-config.js"];
self.addEventListener("install", function (e) { e.waitUntil(caches.open(C).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener("activate", function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== C; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(function (r) { var cp = r.clone(); caches.open(C).then(function (c) { c.put(e.request, cp); }); return r; })
    .catch(function () { return caches.match(e.request).then(function (m) { return m || caches.match("index.html"); }); }));
});

// 식사 입력 알림: 서버(FCM)가 보낸 알림을 화면에 띄워요
self.addEventListener("push", function (e) {
  var p = {}; try { p = e.data ? e.data.json() : {}; } catch (x) { p = {}; }
  var d = p.data || p.notification || p;
  var title = d.title || "서울준 식사", body = d.body || "오늘 식사를 아직 안 적었어요";
  e.waitUntil(self.registration.showNotification(title, { body: body, icon: "icon-192.png", badge: "icon-192.png", data: { url: d.url || "./" }, tag: "meal-remind" }));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) if ("focus" in cs[i]) return cs[i].focus();
    return self.clients.openWindow((e.notification.data && e.notification.data.url) || "./");
  }));
});
