# MedTracker — Medication Tracking Web App

A mobile-first web app for tracking medication doses with offline support and optional Firebase cloud sync.

---

## Quick Start

### Option A — Open directly (simplest)
Just open `index.html` in your browser:
```
C:/ml/claude-projects/med-schedule/app/index.html
```
> ⚠️ Notifications require HTTPS or localhost — they won't work over `file://`. Use Option B for full features.

### Option B — Serve locally (recommended, enables notifications)
```bash
cd C:/ml/claude-projects/med-schedule/app
npx serve .
```
Then open `http://localhost:3000` on your phone (must be on same Wi-Fi) or desktop browser.

To access from your phone on the same network:
1. Find your PC's local IP: run `ipconfig` → look for IPv4 (e.g. `192.168.1.42`)
2. Open `http://192.168.1.42:3000` on your phone

---

## Firebase Setup (5 minutes, free)

Required for cloud sync across devices. The app works fully offline without it.

1. Go to [https://console.firebase.google.com](https://console.firebase.google.com)
2. Click **Add project** → give it a name → Continue (disable Analytics if you want) → Create project
3. In your project dashboard, click the **</>** (Web) icon → Register app → copy the `firebaseConfig` object
4. Open `firebase-config.js` and replace each `"YOUR_..."` value with your real values
5. Back in Firebase console: **Firestore Database** → **Create database** → Start in **test mode** → choose your region → Done

Once configured, the "☁ Sync" button in the History tab will push/pull all dose history to Firestore.

---

## Hosting on GitHub Pages (access from any device)

1. Push the `app/` folder to a GitHub repository
2. Go to repo **Settings** → **Pages** → Source: `main` branch, `/app` folder → Save
3. Your app will be live at `https://yourusername.github.io/your-repo/`
4. Open that URL on your phone and tap **Add to Home Screen** for an app-like experience

> ⚠️ GitHub Pages serves over HTTPS, so push notifications will work.

---

## Adding / Editing Medications

1. Open the app → tap **Meds** tab (bottom nav)
2. Tap **+ Add** to add a new medication
3. Fill in: name, brand, dosage, quantity, form, interval (hours), max doses/day, indication, colour, first dose time
4. Tap **Save** — it appears immediately in the schedule

To edit: tap the pencil icon on any medication card.  
To delete: tap the trash icon → confirm.

---

## Notification Permissions

- On first load, the app requests notification permission
- If you tapped "Block" by mistake: browser Settings → Site permissions → Notifications → find the app URL → Allow
- Notifications fire:
  - **15 min before** each scheduled dose
  - **At dose time** (Due Now)
  - **Once** when a dose is overdue
- Notifications require the app to be open (or service worker active on HTTPS)

---

## File Structure

```
app/
├── index.html          — App shell, layout, CSS
├── app.js              — All logic (schedule, storage, UI, notifications, Firebase)
├── sw.js               — Service worker for background notifications
├── firebase-config.js  — Firebase credentials (edit this)
└── README.md           — This file
```

## Data Storage

| Data | Where stored |
|------|-------------|
| Medication list | `localStorage` → key `meds` |
| Dose history | `localStorage` → key `doseHistory` |
| Cloud backup | Firebase Firestore → collection `doseHistory` |

Clearing browser data will erase local history. Firebase keeps a permanent backup once sync is configured.
