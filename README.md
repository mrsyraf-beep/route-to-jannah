# Cloudflare Worker pairing API

This Worker uses Firebase Auth REST `accounts:lookup` to validate a Firebase ID token, then uses a Google service-account OAuth access token to perform privileged RTDB operations.

Required:
- `FIREBASE_SERVICE_ACCOUNT` secret: complete service-account JSON.
- `FIREBASE_API_KEY` var: Firebase web API key.
- `FIREBASE_DATABASE_URL` var.
- Worker deployed via Wrangler.

This is a starter implementation. It should be hardened before public production use: CORS allowlist, rate limits, atomic invitation claims, consent-based disconnect, audit logging and security review. Never expose service-account JSON.
