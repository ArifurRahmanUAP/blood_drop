// Service worker: receives push messages in the background and shows them.
importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js", "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
firebase.initializeApp({
  apiKey: "AIzaSyDhYKEPXkJMKGttLMCHVFN5MoHY01UXgzo",
  authDomain: "blood-drop-f731c.firebaseapp.com",
  projectId: "blood-drop-f731c",
  storageBucket: "blood-drop-f731c.firebasestorage.app",
  messagingSenderId: "138940347199",
  appId: "1:138940347199:web:a0e2e1dfea5887a8b0998a"
});
firebase.messaging(); // shows notification-type messages while the site is closed
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", e => {
  if (e.notification.data && e.notification.data.FCM_MSG) return; // Firebase opens the link itself
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window" }).then(l => l.length ? l[0].focus() : self.clients.openWindow("./#requests")));
});
