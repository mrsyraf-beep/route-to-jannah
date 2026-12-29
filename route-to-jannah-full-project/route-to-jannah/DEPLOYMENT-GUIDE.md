# Deployment guide — Route To Jannah

## A. Firebase
- Copy Web App config to `firebase-config.js`.
- Enable Email/Password authentication.
- Publish `database/firebase-rules.json`.
- Add localhost and deployed domain to Authorized domains.
- Confirm Spark plan; do not attach billing unless you intentionally choose a paid plan.

## B. Local preview
- VS Code → open project folder → install Live Server → right-click `index.html` → Open with Live Server.
- Register Amir and Umie with separate email addresses.
- Test tick/save and inspect `/users/{uid}/daily/{YYYY-MM-DD}` in Realtime Database.

## C. Worker pairing
See `worker/README` section in root README. Worker requires a service-account JSON stored only as a Cloudflare secret. Do not paste it in ChatGPT or commit it to GitHub.
After deploy, set `workerConfig.baseUrl` in `firebase-config.js`.
Test invitation create and join with two separate accounts.

## D. GitHub Pages
Publish frontend files from repository root via Settings → Pages. Add the HTTPS Pages hostname to Firebase Auth authorized domains.

## E. Telegram
Create bot via @BotFather. Configure Main Mini App URL to GitHub Pages HTTPS URL. Test opening inside Telegram Android/iOS/Desktop.
Telegram initData server verification and Firebase sign-in exchange remain a required next engineering step for Telegram-native identity.

## F. Pre-launch checklist
- [ ] Firebase rules published and tested with two accounts
- [ ] Worker deployed and secrets stored
- [ ] Worker CORS restricted to exact production origin
- [ ] Pairing race-condition and disconnect tests passed
- [ ] No service-account JSON or bot token in public repo
- [ ] GitHub Pages HTTPS working
- [ ] Telegram Mini App URL opens successfully
- [ ] Mobile/tablet/desktop layout tested
- [ ] Reminder delivery implemented and tested before enabling user-facing promises
- [ ] Database backup/restore procedure tested
