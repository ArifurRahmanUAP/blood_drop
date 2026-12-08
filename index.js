const { setGlobalOptions } = require("firebase-functions/v2");
const { onDocumentCreated } = require("firebase-functions/v2/firestore");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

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
