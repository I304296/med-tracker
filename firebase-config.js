// Firebase configuration for med-tracker
// Project: med-tracker-a7886

const FIREBASE_CONFIG = {
  apiKey: "AIzaSyDWrCw3haJ8MV5Z6hP0JFhURCAkddmxQP8",
  authDomain: "med-tracker-a7886.firebaseapp.com",
  projectId: "med-tracker-a7886",
  storageBucket: "med-tracker-a7886.firebasestorage.app",
  messagingSenderId: "611243717565",
  appId: "1:611243717565:web:f8bb18bf455834221b58d4"
};

// ── VAPID Key for Web Push Notifications ──────────────────────────────────
// HOW TO GET YOUR VAPID KEY:
//   1. Go to https://console.firebase.google.com/project/med-tracker-a7886/settings/cloudmessaging
//   2. Scroll to "Web Push certificates"
//   3. Click "Generate key pair" (if none exists)
//   4. Copy the full "Key pair" string
//   5. Replace "YOUR_VAPID_KEY" below with that string
// ─────────────────────────────────────────────────────────────────────────
window.FIREBASE_VAPID_KEY = "BM_h9frMepGbHkXmQ3FD69WVJ3Zlfvc0H9vvUS6aT0-FanGCwHLmFwOVREPnUF38ybhZBhwtoV4VYjIxBPZdVAE";

// Do not edit below this line
window.FIREBASE_CONFIG = FIREBASE_CONFIG;
window.FIREBASE_ENABLED = true;
