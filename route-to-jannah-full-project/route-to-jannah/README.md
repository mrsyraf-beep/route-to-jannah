# Route To Jannah — Full project starter

Maroon & champagne-gold responsive Telegram Mini App / web app for two people.

## Important scope / honest status
This ZIP contains a complete front-end experience, Firebase email/password auth and personal tracker, plus a Cloudflare Worker pairing API scaffold. It is **not a fully production-certified application**. Pairing requires the Worker and Google service account setup below; security rules must be deployed and tested. Telegram bot notifications, verified Telegram identity-to-Firebase account linking, prayer-time calculation, partner-visible daily checklists, automatic scheduled notifications and App Store/PWA polish are not fully implemented in this release. The scheduled Worker handler is intentionally a safe placeholder and does not send reminders. Do not advertise those as working until implemented and tested.

## 1. Firebase setup
Project ID is prefilled for `route-to-jannah-7a9fe`.
1. Firebase Console → Project settings → General → Your apps → Web app → Config.
2. Copy values into `firebase-config.js` (`apiKey`, `messagingSenderId`, `appId`). Keep `databaseURL` and project values as supplied if they match your console.
3. Authentication → Sign-in method → enable Email/Password.
4. Realtime Database → Rules: publish `database/firebase-rules.json`.
   - Each user can read/write their own `/users/{uid}` subtree.
   - Couple records are readable by authenticated members only; client cannot write couple records.
   - Pairing Worker uses service-account OAuth to write pairing records. Keep the service account private.
5. Authentication → Settings → Authorized domains: add `localhost` for local testing and your deployed GitHub Pages domain.

## 2. Run locally
Open this folder in VS Code. Use Live Server on `index.html` or run `python -m http.server 8000` and visit `http://localhost:8000`. Do not open the HTML by double-clicking.

## 3. Cloudflare Worker (pairing API)
1. Create a Cloudflare account and install Wrangler (`npm install -g wrangler`).
2. Open terminal in `worker/`; run `wrangler login`.
3. Create a Google Cloud service account for the Firebase project with permissions to access Realtime Database (least privilege possible). Download its JSON key. Never commit or upload it publicly.
4. Set Worker secrets:
   - `wrangler secret put FIREBASE_SERVICE_ACCOUNT` → paste the entire service-account JSON as one line.
5. `FIREBASE_API_KEY` and database URL are in `worker/wrangler.toml`; replace the API key placeholder.
6. Deploy: `wrangler deploy`. Copy the Worker URL, then set `workerConfig.baseUrl` in `firebase-config.js` to `https://<worker-name>.<account>.workers.dev`.
7. Pairing endpoints: `POST /api/pair/create`, `POST /api/pair/join`, `POST /api/pair/disconnect`. Requests use Firebase ID token bearer authentication.
8. Before production, restrict CORS to your exact app origin, add rate limits, audit invitation state transitions, and test concurrent joins. Service account key grants powerful access; rotate/revoke it if exposed.

## 4. GitHub Pages
1. Create a private or public GitHub repository. If public, do not commit service-account keys, bot tokens, passwords or `.env` files.
2. Upload frontend files (`index.html`, `styles.css`, `app.js`, `firebase-config.js`, `manifest.webmanifest`) to repo root. `worker/` and service account JSON need not be published with the frontend.
3. Repository Settings → Pages → Deploy from branch → main / root.
4. Add the Pages domain to Firebase Authentication authorized domains.
5. Open the HTTPS GitHub Pages URL.

## 5. Telegram Mini App
1. Create a bot with @BotFather using `/newbot`.
2. In BotFather configure the Mini App / Main App URL to your HTTPS GitHub Pages URL (use the Mini Apps configuration flow shown by BotFather; menu button can also be configured with `/setmenubutton`).
3. The frontend loads Telegram WebApp SDK and expands when opened in Telegram.
4. This release does not yet exchange Telegram initData for a Firebase session. Email/password Firebase login remains active inside the Mini App. Do not trust Telegram user data sent from the browser without server-side initData HMAC validation.

## 6. Current working features
- Responsive maroon/gold UI for desktop, laptop, tablet and phone.
- Firebase email/password registration and login.
- Personal daily checklist, custom activities, progress counts and personal streak.
- Personal calendar/history, 7-day chart and month summary.
- Personal donation ledger and optional commitment amount.
- Settings and browser notification permission request.
- Couple invitation create/join/disconnect API scaffold (requires Cloudflare Worker + service account configuration).

## 7. Known limitations to complete before calling it production-ready
- Couple shared progress view currently shows connection and member names; partner daily records are not exposed through client rules yet.
- Invitation creation/join is privileged via Worker. Add atomic transaction/locking and rate limiting to prevent race conditions before public use.
- Disconnect endpoint should be hardened to verify both members' consent and clear all shared state.
- Reminder times are stored but no background delivery is implemented. Browser notifications only work while the app is open; Telegram scheduled notifications need a bot token stored as a Worker secret and a tested cron dispatcher.
- Streak/report logic is a basic personal calculation, not a religious assessment.
- Add automated tests, CSP/security headers, CORS allowlist, backups and accessibility audit before production.

## Privacy & security
Never put Firebase service account JSON, private keys or Telegram bot token in frontend files or GitHub. Firebase web config is public configuration, but database rules are essential. Do not use public read/write rules. Do not store sensitive personal notes in this app.
