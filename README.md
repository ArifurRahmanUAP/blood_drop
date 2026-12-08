# DropShare – blood donation network

A static site for GitHub Pages, backed by Firebase Auth and Firestore.

**Features:** email and Google sign-in, donor profiles with eligibility countdown, donor search with blood-group compatibility, live blood requests (urgency, pledge, share, call, WhatsApp, mark fulfilled), donation camps with RSVP, donation log with badges, critical-request browser alerts, eligibility checker, compatibility chart, dark mode.

## Setup
1. Create a project at https://console.firebase.google.com.
2. **Authentication → Sign-in method:** enable Email/Password and Google.
3. **Firestore Database:** create it, then paste `firestore.rules` into the Rules tab and publish.
4. **Project settings → Your apps → Web:** copy the config into `firebase-config.js`.
5. **Authentication → Settings → Authorized domains:** add `YOUR-USERNAME.github.io`.
6. Push these files to a repo, then **Settings → Pages → Deploy from branch → main / root**.

Test locally with `python3 -m http.server` (ES modules need a server, not `file://`).

## Notes
- Change `GAP` in `app.js` to match your country's donation interval.
- Alerts only fire while the site is open. Background push needs Cloud Functions and FCM.
- Donor search filters in the browser, which suits a few hundred donors. For more, add a `city` index and query by it.
- Phone numbers are visible to signed-in users only. Add your own privacy notice before launch.
