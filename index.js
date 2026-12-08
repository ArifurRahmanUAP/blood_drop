const { setGlobalOptions } = require("firebase-functions/v2");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { getAuth } = require("firebase-admin/auth");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const nodemailer = require("nodemailer");

// Must match your Firestore location (Firebase console → Firestore → Data). us-central1 suits nam5/us-central.
setGlobalOptions({ region: "us-central1" });
initializeApp();

const SITE = "https://arifurrahmanuap.github.io/blood_drop/#requests";
const G = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];
const TO = { "O-": G, "O+": ["O+", "A+", "B+", "AB+"], "A-": ["A-", "A+", "AB-", "AB+"], "A+": ["A+", "AB+"], "B-": ["B-", "B+", "AB-", "AB+"], "B+": ["B+", "AB+"], "AB-": ["AB-", "AB+"], "AB+": ["AB+"] };

// Sends a push to every device whose donor group can give to the requested group.
exports.notifyCritical = onDocumentCreated("requests/{id}", async event => {
  const r = event.data && event.data.data();
  if (!r || r.urgency !== "critical" || !TO[r.group]) return;
  const groups = G.filter(g => TO[g].includes(r.group));
  const db = getFirestore();
  const snap = await db.collection("pushTokens").where("group", "in", groups).get();
  const tokens = [];
  snap.forEach(d => { if (d.data().uid !== r.ownerId) tokens.push(d.id); });
  for (let i = 0; i < tokens.length; i += 500) {
    const part = tokens.slice(i, i + 500);
    const res = await getMessaging().sendEachForMulticast({
      tokens: part,
      notification: { title: `Critical: ${r.group} blood needed`, body: `${r.units} unit(s) needed in ${r.city}. Tap to help.` },
      webpush: { fcmOptions: { link: SITE } }
    });
    const dead = [];
    res.responses.forEach((x, j) => { if (!x.success && /not-registered|invalid-argument|invalid-registration/.test((x.error && x.error.code) || "")) dead.push(part[j]); });
    await Promise.all(dead.map(t => db.collection("pushTokens").doc(t).delete()));
  }
});

// ---------- Branded verification email (Firebase's own template text is locked) ----------
const GMAIL_USER = defineSecret("GMAIL_USER"), GMAIL_PASS = defineSecret("GMAIL_APP_PASSWORD");
const BASE = "https://arifurrahmanuap.github.io/blood_drop/";
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const page = (name, url) => `<!doctype html><html><body style="margin:0;background:#f6efed;font-family:Arial,Helvetica,sans-serif;color:#201a1c">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#b3122f;color:#fff;padding:22px 28px;font-size:24px;font-weight:bold">DropShare</td></tr>
<tr><td style="padding:28px;line-height:1.6;font-size:16px">
<p style="margin:0 0 14px">Hello ${name},</p>
<p style="margin:0 0 14px">Welcome to DropShare, a community network that connects blood donors with patients who need them.</p>
<p style="margin:0 0 22px">Please confirm your email address to finish setting up your account. Verified members can view contact details, pledge to donate and post blood requests.</p>
<p style="margin:0 0 22px"><a href="${url}" style="background:#b3122f;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold;display:inline-block">Confirm my email</a></p>
<p style="margin:0 0 6px;font-size:13px;color:#75686b">Button not working? Copy this link into your browser:</p>
<p style="margin:0 0 18px;font-size:13px;word-break:break-all"><a href="${url}" style="color:#b3122f">${url}</a></p>
<p style="margin:0;font-size:13px;color:#75686b">This link works once. If you did not create a DropShare account, you can safely ignore this email.</p>
</td></tr>
<tr><td style="background:#faf4f2;padding:16px 28px;font-size:12px;color:#75686b">Thank you for helping save lives.<br>The DropShare team</td></tr>
</table></td></tr></table></body></html>`;

exports.sendVerification = onCall({ secrets: [GMAIL_USER, GMAIL_PASS] }, async req => {
  if (!req.auth) throw new HttpsError("unauthenticated", "Sign in first.");
  const user = await getAuth().getUser(req.auth.uid);
  if (!user.email) throw new HttpsError("failed-precondition", "This account has no email address.");
  if (user.emailVerified) return { already: true };
  const ref = getFirestore().collection("mailLog").doc(user.uid);
  const last = (await ref.get()).data();
  if (last && Date.now() - last.at < 60000) throw new HttpsError("resource-exhausted", "Please wait a minute before asking for another email.");
  await ref.set({ at: Date.now() });
  const code = new URL(await getAuth().generateEmailVerificationLink(user.email)).searchParams.get("oobCode");
  const url = `${BASE}auth-action.html?mode=verifyEmail&oobCode=${encodeURIComponent(code)}&continueUrl=${encodeURIComponent(BASE)}`;
  const mail = nodemailer.createTransport({ service: "gmail", auth: { user: GMAIL_USER.value(), pass: GMAIL_PASS.value() } });
  await mail.sendMail({
    from: `"DropShare" <${GMAIL_USER.value()}>`, to: user.email, subject: "Confirm your email for DropShare",
    text: `Hello,\n\nWelcome to DropShare. Confirm your email address here: ${url}\n\nIf you did not create an account, you can ignore this email.`,
    html: page(esc(user.displayName || user.email.split("@")[0]), url)
  });
  return { sent: true };
});
