// firebase-config.js
// ─────────────────────────────────────────────────────────────
// SETUP INSTRUCTIONS (takes ~3 minutes):
//
// 1. Go to https://console.firebase.google.com
// 2. Click "Add project" → give it a name → continue
// 3. In the project, click the </> (Web) icon to add a Web App
// 4. Register the app → copy the firebaseConfig values below
// 5. In Firebase console: Firestore Database → Create database
//    → Start in test mode → choose your region → Done
//
// Then replace every "YOUR_..." value below with your real values.
// ─────────────────────────────────────────────────────────────

const FIREBASE_CONFIG = {
  apiKey:            "YOUR_API_KEY",
  authDomain:        "YOUR_PROJECT.firebaseapp.com",
  projectId:         "YOUR_PROJECT_ID",
  storageBucket:     "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_SENDER_ID",
  appId:             "YOUR_APP_ID"
};

// ── Do not edit below this line ──────────────────────────────
window.FIREBASE_CONFIG  = FIREBASE_CONFIG;
window.FIREBASE_ENABLED = !FIREBASE_CONFIG.apiKey.includes("YOUR_");
