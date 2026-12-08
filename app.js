import * as C from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, sendPasswordResetEmail, sendEmailVerification } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, limit, onSnapshot, arrayUnion, arrayRemove, serverTimestamp, getCountFromServer } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { getMessaging, getToken, deleteToken, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";
const cfg = C.default, vapidKey = C.vapidKey;
const fb = initializeApp(cfg), auth = getAuth(fb), db = getFirestore(fb);
async function sendVerify(u) { // branded email via Cloud Function; falls back to Firebase's default email
  try { await httpsCallable(getFunctions(fb, "us-central1"), "sendVerification")(); }
  catch (e) { if (e.code == "functions/resource-exhausted") throw e; await sendEmailVerification(u, { url: location.origin + location.pathname }); }
}
const $ = s => document.querySelector(s), app = $("#app");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const G = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];
const TO = { "O-": G, "O+": ["O+", "A+", "B+", "AB+"], "A-": ["A-", "A+", "AB-", "AB+"], "A+": ["A+", "AB+"], "B-": ["B-", "B+", "AB-", "AB+"], "B+": ["B+", "AB+"], "AB-": ["AB-", "AB+"], "AB+": ["AB+"] };
const FROM = g => G.filter(d => TO[d].includes(g));
const GAP = 90; // days between whole-blood donations; change for your country's rule
const today = () => new Date().toISOString().slice(0, 10);
const days = d => d ? Math.floor((Date.now() - new Date(d)) / 864e5) : null;
const eligible = u => { const n = days(u.lastDonation); return n === null || n >= GAP; };
const nextDate = u => new Date(new Date(u.lastDonation).getTime() + GAP * 864e5).toLocaleDateString();
const badge = g => `<span class="bg">${g}</span>`;
const toast = m => { const t = $("#toast"); t.textContent = m; t.classList.add("on"); setTimeout(() => t.classList.remove("on"), 2800); };
const fail = e => { console.error(e); toast(e.code == "permission-denied" ? "Permission denied. Sign out and back in. If it continues, republish firestore.rules." : e.message); };
const inp = (n, l, t = "text", x = "") => `<label>${l}<input name="${n}" type="${t}" ${x}></label>`;
const sel = (n, l, a, v = "") => `<label>${l}<select name="${n}" required><option value="">Select</option>${a.map(o => `<option ${o == v ? "selected" : ""}>${o}</option>`).join("")}</select></label>`;
const tel = p => String(p || "").replace(/[^\d+]/g, "");
const contact = p => `<a class="btn sm" href="tel:${esc(tel(p))}">Call</a><a class="btn sm ghost" target="_blank" rel="noopener" href="https://wa.me/${esc(tel(p).replace("+", ""))}">WhatsApp</a>`;
const opts = a => a.map(g => `<option>${g}</option>`).join("");
const same = (a, b) => a && b && a.trim().toLowerCase() == b.trim().toLowerCase();
const priv = async (c, id) => (await getDoc(doc(db, c, id, "private", "info"))).data() || {};

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
const pushTok = () => { try { return localStorage.getItem("pushToken"); } catch (e) { return null; } };
const syncPush = async () => { const t = pushTok(); if (t && me && prof?.group) await setDoc(doc(db, "pushTokens", t), { uid: me.uid, group: prof.group, city: prof.city || "", updatedAt: serverTimestamp() }).catch(() => {}); };
async function enablePush() {
  if (!vapidKey) return toast("Add your vapidKey to firebase-config.js first.");
  if (!prof?.group) return toast("Save your profile with a blood group first.");
  if (!("Notification" in window) || !(await isSupported())) return toast("Push isn't supported here. On iPhone, add the site to your Home Screen first.");
  if ((await Notification.requestPermission()) != "granted") return toast("Notifications were not allowed.");
  const reg = await navigator.serviceWorker.register("sw.js"); await navigator.serviceWorker.ready;
  localStorage.setItem("pushToken", await getToken(getMessaging(fb), { vapidKey, serviceWorkerRegistration: reg }));
  await syncPush(); toast("Push alerts are on for this device.");
}
async function disablePush() {
  const t = pushTok();
  if (t) { await deleteDoc(doc(db, "pushTokens", t)).catch(() => {}); await deleteToken(getMessaging(fb)).catch(() => {}); localStorage.removeItem("pushToken"); }
  toast("Push alerts are off.");
}
// In-app toast always; system notification too when permission is granted (works on phones via the service worker).
async function notify(title, body) {
  toast(`${title}: ${body}`);
  if (!("Notification" in window) || Notification.permission != "granted" || pushTok()) return; // push already shows it
  try { const reg = await navigator.serviceWorker?.getRegistration(); reg ? reg.showNotification(title, { body, icon: "" }) : new Notification(title, { body }); } catch (e) { /* ignore */ }
}

let me = null, prof = null, ready = false, unsub = [], alertSub = null, after = null, shown = {};
const routes = { home, requests, donors, camps, me: account, learn };
const needLogin = fn => { after = fn; $("#aerr").textContent = ""; $("#auth").showModal(); };
const stream = (col, ord, cb) => unsub.push(onSnapshot(query(collection(db, col), orderBy(ord, ord == "date" ? "asc" : "desc"), limit(100)), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() }))), e => fail(e)));
const fillSignin = () => document.querySelectorAll("#si").forEach(b => b.onclick = () => needLogin(null));

// ---------- auth + header ----------
const errMsg = e => ({ "auth/invalid-credential": "Wrong email or password.", "auth/email-already-in-use": "That email already has an account. Sign in instead.", "auth/weak-password": "Use at least 6 characters.", "auth/invalid-email": "Enter a valid email.", "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.", "auth/missing-password": "Enter your password.", "auth/popup-closed-by-user": "Sign-in was cancelled.", "auth/unauthorized-domain": "Add this site's domain under Firebase → Authentication → Settings → Authorized domains." }[e.code] || e.message);
const run = async f => { try { await f(); $("#auth").close(); } catch (e) { $("#aerr").textContent = errMsg(e); } };
$("#af").onsubmit = e => { e.preventDefault(); run(() => signInWithEmailAndPassword(auth, $("#em").value, $("#pw").value)); };
$("#up").onclick = () => run(async () => { const c = await createUserWithEmailAndPassword(auth, $("#em").value, $("#pw").value); await sendVerify(c.user); toast("Verification email sent. Check your inbox and spam folder."); });
$("#go").onclick = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()));
$("#cl").onclick = () => { after = null; $("#auth").close(); };
$("#fp").onclick = async () => { try { await sendPasswordResetEmail(auth, $("#em").value); $("#aerr").textContent = "Reset email sent."; } catch (e) { $("#aerr").textContent = "Enter your email first."; } };

let vbDismissed = false;
function banner() {
  const b = $("#vbar"); if (!me || me.emailVerified || vbDismissed) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = `Verify your email to get a Verified badge on your profile. We sent a link to <b>${esc(me.email)}</b>. <button class="link" id="rs">Resend</button> <button class="link" id="ck">I've verified</button> <button class="link" id="lt">Later</button>`;
  $("#lt").onclick = () => { vbDismissed = true; b.hidden = true; };
  $("#rs").onclick = async () => { try { await sendVerify(me); toast("Verification email sent. Check spam too."); } catch (e) { toast(errMsg(e)); } };
  $("#ck").onclick = async () => { await refreshVerified(); if (!me.emailVerified) toast("Not verified yet. Open the link in your email first."); };
}
const syncVerified = async () => { // mark the public profile as verified (rules only allow it when the email is verified)
  if (me?.emailVerified && prof && !prof.verified) try { await setDoc(doc(db, "users", me.uid), { verified: true }, { merge: true }); prof.verified = true; } catch (e) { /* retried next time */ }
};
async function refreshVerified() {
  if (!me || me.emailVerified) return;
  try { await me.reload(); } catch (e) { return; }
  if (me.emailVerified) { await me.getIdToken(true); await syncVerified(); header(); route(); toast("Email verified. Thank you!"); }
}
addEventListener("focus", refreshVerified);
function header() {
  const el = $("#acct"); $("#navme").hidden = !me; banner();
  if (!me) { el.innerHTML = `<button class="btn sm" id="login">Sign in</button>`; $("#login").onclick = () => needLogin(null); return; }
  const n = prof?.name || me.displayName || me.email;
  el.innerHTML = `<a class="who" href="#me" title="My profile"><span class="av">${esc(n[0].toUpperCase())}</span><span class="nm">${esc(n.split(" ")[0])}</span>${prof?.group ? badge(esc(prof.group)) : ""}</a><button class="btn sm ghost" id="logout">Sign out</button>`;
  $("#logout").onclick = async () => { const t = pushTok(); if (t) await deleteDoc(doc(db, "pushTokens", t)).catch(() => {}); await signOut(auth); location.hash = "home"; toast("Signed out"); };
}
onAuthStateChanged(auth, async u => {
  me = u; prof = null; shown = {}; alertSub?.(); alertSub = null;
  if (u) {
    try { await u.reload(); await u.getIdToken(true); } catch (e) { /* offline: keep cached token */ }
    try { prof = (await getDoc(doc(db, "users", u.uid))).data() || null; } catch (e) { fail(e); }
    let first = true;
    alertSub = onSnapshot(query(collection(db, "requests"), orderBy("createdAt", "desc"), limit(20)), s => {
      if (!first) s.docChanges().forEach(c => {
        const r = c.doc.data();
        if (c.type == "added" && r.urgency == "critical" && prof?.group && TO[prof.group].includes(r.group) && r.ownerId != u.uid) notify(`Critical: ${r.group} blood needed`, `in ${r.city}`);
      });
      first = false;
    }, () => {});
  }
  await syncVerified();
  ready = true; header(); syncPush();
  if (u && !prof && location.hash != "#me") { location.hash = "me"; } else route();
  if (u && after) { const f = after; after = null; f(); }
});
addEventListener("hashchange", route);
function route() {
  if (!ready) return;
  unsub.forEach(f => f()); unsub = [];
  const r = location.hash.slice(1) || "home";
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.getAttribute("href") == "#" + r));
  (routes[r] || home)(); fillSignin();
}
app.innerHTML = `<p class="muted">Loading…</p>`;

// ---------- card actions ----------
const detHTML = {
  requests: d => `<p><b>${esc(d.patient)}</b> at ${esc(d.hospital)}</p>${d.note ? `<p class="muted">${esc(d.note)}</p>` : ""}<div class="row">${contact(d.phone)}</div>`,
  camps: d => `<p><b>${esc(d.place)}</b></p>${d.note ? `<p class="muted">${esc(d.note)}</p>` : ""}`,
  users: d => { const n = +d.donations || 0, t = [[10, "Hero"], [5, "Lifesaver"], [3, "Regular"], [1, "First drop"]].find(x => n >= x[0]);
    return `<p>${n ? `<b>${n}</b> donation${n > 1 ? "s" : ""} logged <span class="badge">${t[1]}</span>` : "No donations logged yet"}</p><div class="row">${contact(d.phone)}</div>`; }
};
const detBtn = (c, id) => shown[id] ? `<div class="det">${shown[id]}</div>` : `<button class="btn sm ghost" data-a="det" data-c="${c}" data-id="${id}">${me ? "View details" : "Sign in to view details"}</button><div class="det"></div>`;
app.onclick = async e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  const { a, c, id, f, on } = b.dataset, ref = doc(db, c || "requests", id || "x");
  const act = async () => {
    try {
      if (a == "det") { shown[id] = detHTML[c](await priv(c, id)); b.nextElementSibling.innerHTML = shown[id]; b.remove(); }
      else if (a == "toggle") {
        if (f == "donors" && !prof) { toast("Complete your profile first."); location.hash = "me"; return; }
        if (f == "donors" && !on && !TO[prof.group].includes(b.dataset.g)) return toast(`${prof.group} can’t donate to ${b.dataset.g}.`);
        if (f == "donors" && !on && !eligible(prof)) return toast(`You can donate again on ${nextDate(prof)}`);
        await updateDoc(ref, { [f]: on ? arrayRemove(me.uid) : arrayUnion(me.uid) });
      } else if (a == "done") await updateDoc(ref, { status: "fulfilled" });
      else if (a == "del") { if (confirm("Delete this permanently?")) await deleteDoc(ref); }
    } catch (err) { fail(err); }
  };
  if (a == "share") { const t = b.dataset.t, u = location.origin + location.pathname + "#requests"; return navigator.share ? navigator.share({ title: "Blood needed", text: t, url: u }) : (await navigator.clipboard.writeText(t + " " + u), toast("Link copied")); }
  me ? act() : needLogin(act);
};

// ---------- home ----------
function home() {
  const p = prof, first = (p?.name || me?.displayName || "").split(" ")[0];
  app.innerHTML = `<section>${me ? `<h1>Hi ${esc(first || "there")}.</h1><p class="muted">${!p ? `Finish your profile to get matched with requests. <a href="#me">Set up profile</a>` : eligible(p) ? `You are ${esc(p.group)} and ready to donate.` : `You are ${esc(p.group)}. You can donate again on ${nextDate(p)}.`}</p>` : `<h1>Know your type. Find who needs it.</h1><p class="muted">Browse freely. Sign in to see contact details and pledge.</p><button class="btn" id="si">Sign in or join</button>`}
  <div class="chips" id="chips">${G.map(g => `<button data-g="${g}">${g}</button>`).join("")}</div><div class="panel" id="compat">Pick a group above.</div></section>
  <div class="stats" id="hs"></div>
  <div class="bar"><h2>Open requests</h2><a href="#requests">See all</a></div><div id="urgent" class="grid"></div>`;
  $("#chips").onclick = e => {
    const g = e.target.dataset.g; if (!g) return;
    document.querySelectorAll("#chips button").forEach(b => b.classList.toggle("on", b == e.target));
    $("#compat").innerHTML = `${badge(g)} can give to ${TO[g].map(badge).join(" ")}<br>${badge(g)} can receive from ${FROM(g).map(badge).join(" ")}`;
  };
  if (p?.group) $(`#chips [data-g="${p.group}"]`).click();
  loadStats();
  stream("requests", "createdAt", l => $("#urgent").innerHTML = l.filter(r => r.status == "open").sort(rs).slice(0, 6).map(reqCard).join("") || `<p class="muted">No open requests right now.</p>`);
}

async function loadStats() { // counts come from Firestore aggregation queries, so no documents are downloaded
  const c = q => getCountFromServer(q).then(s => s.data().count).catch(() => "–");
  const U = collection(db, "users"), R = collection(db, "requests");
  const [donors, ver, open, done, camps] = await Promise.all([c(U), c(query(U, where("verified", "==", true))), c(query(R, where("status", "==", "open"))), c(query(R, where("status", "==", "fulfilled"))), c(query(collection(db, "camps"), where("date", ">=", today())))]);
  const el = $("#hs"); if (!el) return;
  el.innerHTML = [[donors, "Registered donors"], [ver, "Verified donors"], [open, "Open requests"], [done, "Requests fulfilled"], [camps, "Upcoming camps"]].map(x => `<div class="stat"><b>${x[0]}</b><span>${x[1]}</span></div>`).join("");
}

// ---------- requests ----------
const rank = { critical: 0, urgent: 1, normal: 2 };
const mt = r => !!(prof?.group && TO[prof.group].includes(r.group));
const rs = (a, b) => (a.status == "fulfilled") - (b.status == "fulfilled") || mt(b) - mt(a) || same(b.city, prof?.city) - same(a.city, prof?.city) || rank[a.urgency] - rank[b.urgency];
const reqCard = r => {
  const mine = me && r.ownerId == me.uid, pl = me && (r.donors || []).includes(me.uid), d = `data-id="${r.id}" data-c="requests"`;
  const m = prof?.group && r.status == "open" && TO[prof.group].includes(r.group);
  const bad = prof?.group && r.status == "open" && !pl && !TO[prof.group].includes(r.group);
  return `<article class="card ${esc(r.status)}"><div class="row">${badge(esc(r.group))}<span class="tag ${esc(r.urgency)}">${esc(r.urgency)}</span>${m ? `<span class="tag match">You can help</span>` : ""}${same(r.city, prof?.city) ? `<span class="tag">Your city</span>` : ""}</div>
  <p>${esc(r.units)} unit(s) needed in <b>${esc(r.city)}</b><br>By ${esc(r.needBy || "as soon as possible")}</p>
  <div class="row">${r.status == "open" ? `<button class="btn sm" data-a="toggle" data-f="donors" data-g="${esc(r.group)}" ${pl ? 'data-on="1"' : ""} ${bad ? "disabled" : ""} ${d}>${pl ? "Withdraw pledge" : bad ? "Not a match" : "I can donate"}</button>` : "<b>Fulfilled</b>"}<span class="muted">${(r.donors || []).length} pledged${bad ? ` · your group ${esc(prof.group)} can’t give to ${esc(r.group)}` : ""}</span>
  <button class="btn sm ghost" data-a="share" data-t="${esc(`${r.group} blood needed in ${r.city}.`)}">Share</button></div>
  ${detBtn("requests", r.id)}
  ${mine ? `<div class="row">${r.status == "open" ? `<button class="link" data-a="done" ${d}>Mark fulfilled</button>` : ""}<button class="link" data-a="del" ${d}>Delete</button></div>` : ""}</article>`;
};
function requests() {
  const p = prof || {};
  app.innerHTML = `<div class="bar"><h2>Blood requests</h2><div class="row"><select id="fg" style="width:auto"><option value="">All groups</option>${opts(G)}</select>${p.group ? `<label class="row"><input type="checkbox" id="fm"> Only ones I can help</label>` : ""}</div></div>
  ${me ? `<details class="panel"><summary>Post a request</summary><form id="rf" class="fm">
  ${inp("patient", "Patient name", "text", "required maxlength=80")}${sel("group", "Blood group needed", G)}${inp("units", "Units", "number", "min=1 max=20 value=1 required")}
  ${inp("hospital", "Hospital", "text", "required maxlength=100")}${inp("city", "City", "text", `required maxlength=60 value="${esc(p.city)}"`)}${inp("phone", "Contact phone", "tel", "required")}
  ${inp("needBy", "Needed by", "date", `min="${today()}"`)}${sel("urgency", "Urgency", ["normal", "urgent", "critical"], "normal")}
  <label>Notes<textarea name="note" maxlength="300"></textarea></label><button class="btn">Post request</button></form></details>` : `<p class="panel">Need blood? <button class="link" id="si">Sign in</button> to post a request.</p>`}<div id="list" class="grid"></div>`;
  let all = [];
  const draw = () => { const g = $("#fg").value, m = $("#fm")?.checked; $("#list").innerHTML = all.filter(r => (!g || r.group == g) && (!m || TO[p.group].includes(r.group))).sort(rs).map(reqCard).join("") || `<p class="muted">No requests found.</p>`; };
  $("#fg").onchange = draw; if ($("#fm")) $("#fm").onchange = draw;
  if ($("#rf")) $("#rf").onsubmit = async e => {
    e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f));
    try {
      const r = await addDoc(collection(db, "requests"), { group: d.group, units: +d.units, urgency: d.urgency, city: d.city, needBy: d.needBy, ownerId: me.uid, status: "open", donors: [], createdAt: serverTimestamp() });
      await setDoc(doc(db, "requests", r.id, "private", "info"), { patient: d.patient, hospital: d.hospital, phone: d.phone, note: d.note });
      f.reset(); f.closest("details").open = false; toast("Request posted");
    } catch (err) { fail(err); }
  };
  stream("requests", "createdAt", l => { all = l; draw(); });
}

// ---------- donors ----------
async function donors() {
  app.innerHTML = `<h2>Find donors</h2>${me ? "" : `<p class="panel">Names are shortened and phone numbers are hidden. <button class="link" id="si">Sign in</button> for full details.</p>`}
  <div class="panel row"><select id="dg" style="width:auto"><option value="">Any group</option>${opts(G)}</select><input id="dc" placeholder="City" style="width:auto"><label class="row"><input type="checkbox" id="dv"> Verified only</label><label class="row"><input type="checkbox" id="dr"> Include recently donated</label></div><div id="dl" class="grid">Loading…</div>`;
  let all = [];
  try { all = (await getDocs(query(collection(db, "users"), where("available", "==", true), limit(300)))).docs.map(d => ({ id: d.id, ...d.data() })).filter(u => u.group); } catch (e) { fail(e); }
  const draw = () => {
    const g = $("#dg").value, c = $("#dc").value.trim().toLowerCase(), r = $("#dr").checked, v = $("#dv").checked;
    const l = all.filter(u => (!g || TO[u.group].includes(g)) && (!c || (u.city || "").toLowerCase().includes(c)) && (r || eligible(u)) && (!v || u.verified)).sort((a, b) => (b.group == g) - (a.group == g) || !!b.verified - !!a.verified);
    $("#dl").innerHTML = l.map(u => `<article class="card"><div class="row">${badge(esc(u.group))}<h3>${esc(me ? u.name : (u.name || "Donor").split(" ")[0])}</h3>${u.verified ? `<span class="tag match" title="Email verified">✓ Verified</span>` : ""}</div><p>${esc(u.city)}<br><span class="muted">${eligible(u) ? "Ready to donate" : "Eligible again " + nextDate(u)}</span></p>${detBtn("users", u.id)}</article>`).join("") || `<p class="muted">No donors match. Try another city or include recently donated donors.</p>`;
  };
  ["dg", "dc", "dr", "dv"].forEach(i => $("#" + i).oninput = draw); draw(); fillSignin();
}

// ---------- camps ----------
function camps() {
  app.innerHTML = `<h2>Donation camps</h2>${me ? `<details class="panel"><summary>Organise a camp</summary><form id="cf" class="fm">
  ${inp("title", "Camp name", "text", "required maxlength=80")}${inp("date", "Date", "date", `min="${today()}" required`)}${inp("place", "Venue", "text", "required maxlength=100")}${inp("city", "City", "text", `required maxlength=60 value="${esc(prof?.city)}"`)}
  <label>Details<textarea name="note" maxlength="300"></textarea></label><button class="btn">Publish camp</button></form></details>` : `<p class="panel">Want to organise or join a camp? <button class="link" id="si">Sign in</button></p>`}<div id="cl" class="grid"></div>`;
  if ($("#cf")) $("#cf").onsubmit = async e => {
    e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f));
    try { const r = await addDoc(collection(db, "camps"), { title: d.title, date: d.date, city: d.city, ownerId: me.uid, going: [], createdAt: serverTimestamp() }); await setDoc(doc(db, "camps", r.id, "private", "info"), { place: d.place, note: d.note }); f.reset(); toast("Camp published"); } catch (err) { fail(err); }
  };
  stream("camps", "date", l => $("#cl").innerHTML = l.filter(c => c.date >= today()).map(c => {
    const g = me && (c.going || []).includes(me.uid), dd = `data-id="${c.id}" data-c="camps"`;
    return `<article class="card"><div class="row">${same(c.city, prof?.city) ? `<span class="tag match">Your city</span>` : ""}</div><h3>${esc(c.title)}</h3><p><b>${new Date(c.date + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</b> in ${esc(c.city)}</p>
    <div class="row"><button class="btn sm ${g ? "ghost" : ""}" data-a="toggle" data-f="going" ${g ? 'data-on="1"' : ""} ${dd}>${g ? "Cancel RSVP" : "I'm going"}</button><span class="muted">${(c.going || []).length} going</span>${me && c.ownerId == me.uid ? `<button class="link" data-a="del" ${dd}>Delete</button>` : ""}</div>${detBtn("camps", c.id)}</article>`;
  }).join("") || `<p class="muted">No upcoming camps.</p>`);
}

// ---------- profile ----------
function account() {
  if (!me) { app.innerHTML = `<div class="panel"><h2>Your profile</h2><p>Sign in to manage your donor profile, log donations and track your requests.</p><button class="btn" id="si">Sign in</button></div>`; return; }
  const p = prof || { name: me.displayName || "" };
  app.innerHTML = `<h2>My profile</h2>${prof ? "" : `<p class="panel">Welcome! Fill this in once so people can find you and we can match you with requests.</p>`}<div class="two">
  <form id="pf" class="fm panel">${inp("name", "Full name", "text", `value="${esc(p.name)}" required maxlength=80`)}${sel("group", "Blood group", G, p.group)}${inp("city", "City", "text", `value="${esc(p.city)}" required maxlength=60`)}
  ${inp("phone", "Phone with country code", "tel", "required")}${inp("lastDonation", "Last donation", "date", `value="${esc(p.lastDonation)}" max="${today()}"`)}
  <label class="chk"><input type="checkbox" name="available" ${p.available !== false ? "checked" : ""}> Show me in donor search</label><p class="muted">Your phone is only shown to signed-in users who tap View details.</p><button class="btn">Save profile</button></form>
  <div><div class="panel" id="elig"></div><div class="panel">${me.emailVerified ? "✓ Your email is verified, so your donor profile shows a Verified badge." : "Verify your email to get a Verified badge on your donor profile."}</div><div class="panel" id="stats">No donations logged yet.</div><button class="btn ghost" id="nt">${pushTok() ? "Turn off push alerts" : "Turn on push alerts"}</button></div></div>
  <h3>Donation log</h3><form id="df" class="row panel">${inp("date", "Date", "date", `max="${today()}" required`)}${inp("place", "Where", "text", "required maxlength=100")}<button class="btn">Add donation</button></form><div id="log"></div>
  <h3>My requests</h3><div id="mine" class="grid"></div><h3>Requests I pledged</h3><div id="pled" class="grid"></div>`;
  priv("users", me.uid).then(d => { if ($("#pf")) $("#pf").phone.value = d.phone || ""; }).catch(() => {});
  const elig = () => { const q = prof || {}; $("#elig").innerHTML = !q.group ? "Save your profile to see eligibility." : eligible(q) ? "<b>You can donate today.</b>" : `<b>Eligible again ${nextDate(q)}</b><br>${GAP - days(q.lastDonation)} days to go`; }; elig();
  $("#pf").onsubmit = async e => {
    e.preventDefault(); const f = e.target, d = Object.fromEntries(new FormData(f)), isNew = !prof;
    const pub = { name: d.name, group: d.group, city: d.city, lastDonation: d.lastDonation, available: f.available.checked, verified: !!me.emailVerified };
    try {
      await setDoc(doc(db, "users", me.uid), pub, { merge: true });
      await setDoc(doc(db, "users", me.uid, "private", "info"), { phone: d.phone, email: me.email }, { merge: true });
      prof = { ...prof, ...pub }; header(); elig(); syncPush(); toast("Profile saved"); if (isNew) location.hash = "home";
    } catch (err) { fail(err); }
  };
  $("#nt").onclick = async () => { try { pushTok() ? await disablePush() : await enablePush(); $("#nt").textContent = pushTok() ? "Turn off push alerts" : "Turn on push alerts"; } catch (err) { fail(err); } };
  $("#df").onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try {
      await addDoc(collection(db, "users", me.uid, "donations"), d);
      if (!prof?.lastDonation || d.date > prof.lastDonation) { await setDoc(doc(db, "users", me.uid), { lastDonation: d.date }, { merge: true }); prof = { ...prof, lastDonation: d.date }; elig(); }
      e.target.reset(); toast("Donation added");
    } catch (err) { fail(err); }
  };
  let synced = -1;
  unsub.push(onSnapshot(query(collection(db, "users", me.uid, "donations"), orderBy("date", "desc")), s => {
    const l = s.docs.map(d => d.data()), n = l.length, tiers = [[1, "First drop"], [3, "Regular"], [5, "Lifesaver"], [10, "Hero"]];
    if (n !== synced) { synced = n; setDoc(doc(db, "users", me.uid, "private", "info"), { donations: n }, { merge: true }).catch(() => {}); } // shown to verified members in View details
    if (n) $("#stats").innerHTML = `<b>${n}</b> donation${n > 1 ? "s" : ""}, up to <b>${n * 3}</b> lives helped<br>${tiers.filter(t => n >= t[0]).map(t => `<span class="badge">${t[1]}</span>`).join("")}`;
    $("#log").innerHTML = l.map(d => `<p class="card">${new Date(d.date + "T00:00").toLocaleDateString()} · ${esc(d.place)}</p>`).join("");
  }));
  stream("requests", "createdAt", l => {
    $("#mine").innerHTML = l.filter(r => r.ownerId == me.uid).map(reqCard).join("") || `<p class="muted">You have not posted any requests.</p>`;
    $("#pled").innerHTML = l.filter(r => (r.donors || []).includes(me.uid)).map(reqCard).join("") || `<p class="muted">You have not pledged to any request.</p>`;
  });
}

// ---------- learn ----------
function learn() {
  const qs = ["I am 18 to 65 years old", "I weigh at least 50 kg", "I feel well today", "No fever or infection in the last 2 weeks", "No tattoo or piercing in the last 6 months", "I am not pregnant or breastfeeding", `I have not donated in the last ${GAP} days`];
  app.innerHTML = `<h2>Can I donate?</h2><div class="panel"><div class="fm" id="qs">${qs.map((q, i) => `<label class="chk"><input type="checkbox" data-i="${i}"> ${q}</label>`).join("")}</div><p id="qr" class="muted">Tick everything that is true for you.</p></div>
  <h2>Who can give to whom</h2><div class="panel" style="overflow-x:auto"><table><tr><th>Group</th><th>Can give to</th><th>Can receive from</th></tr>${G.map(g => `<tr><td>${badge(g)}</td><td>${TO[g].join(", ")}</td><td>${FROM(g).join(", ")}</td></tr>`).join("")}</table></div>
  <h2>Before and after</h2><div class="panel"><details><summary>Before you donate</summary><p>Eat a meal, drink water, sleep well, and bring an ID.</p></details><details><summary>After you donate</summary><p>Rest for 10 minutes, drink extra fluids, and skip heavy exercise for the rest of the day.</p></details><details><summary>How long does it take?</summary><p>The donation takes about 10 minutes. The whole visit takes about an hour.</p></details></div>`;
  $("#qs").onchange = () => { const miss = qs.filter((q, i) => !$(`[data-i="${i}"]`).checked); $("#qr").innerHTML = miss.length ? `Not yet: ${miss.map(esc).join("; ")}.` : "<b>You are likely eligible.</b> Staff will confirm at the centre."; };
}
