import cfg from "./firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup, GoogleAuthProvider, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, where, orderBy, limit, onSnapshot, arrayUnion, arrayRemove, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const fb = initializeApp(cfg), auth = getAuth(fb), db = getFirestore(fb);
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
const inp = (n, l, t = "text", x = "") => `<label>${l}<input name="${n}" type="${t}" ${x}></label>`;
const sel = (n, l, a, v = "") => `<label>${l}<select name="${n}" required><option value="">Select</option>${a.map(o => `<option ${o == v ? "selected" : ""}>${o}</option>`).join("")}</select></label>`;
const tel = p => String(p || "").replace(/[^\d+]/g, "");
const contact = p => `<a class="btn sm" href="tel:${esc(tel(p))}">Call</a><a class="btn sm ghost" target="_blank" rel="noopener" href="https://wa.me/${esc(tel(p).replace("+", ""))}">WhatsApp</a>`;

let me = null, prof = null, unsub = [], alertSub = null;
const routes = { home, requests, donors, camps, me: account, learn };
const gate = () => { app.innerHTML = `<div class="panel"><h2>Sign in to continue</h2><p>This page uses your account so donors and patients can trust each other.</p><button class="btn" id="g">Sign in</button></div>`; $("#g").onclick = () => $("#auth").showModal(); };
const stream = (col, ord, cb) => unsub.push(onSnapshot(query(collection(db, col), orderBy(ord, ord == "date" ? "asc" : "desc"), limit(100)), s => cb(s.docs.map(d => ({ id: d.id, ...d.data() })))));

onAuthStateChanged(auth, async u => {
  me = u; prof = null; alertSub?.(); alertSub = null;
  if (u) {
    prof = (await getDoc(doc(db, "users", u.uid))).data() || null;
    let first = true;
    alertSub = onSnapshot(query(collection(db, "requests"), orderBy("createdAt", "desc"), limit(20)), s => {
      if (!first && "Notification" in window && Notification.permission == "granted") s.docChanges().forEach(c => {
        const r = c.doc.data();
        if (c.type == "added" && r.urgency == "critical" && prof?.group && TO[prof.group].includes(r.group) && r.ownerId != u.uid) new Notification(`Critical: ${r.group} needed`, { body: `${r.hospital}, ${r.city}` });
      });
      first = false;
    });
  }
  $("#login").hidden = !!u; $("#logout").hidden = !u; route();
});
addEventListener("hashchange", route);
function route() {
  unsub.forEach(f => f()); unsub = [];
  const r = location.hash.slice(1) || "home";
  document.querySelectorAll("nav a").forEach(a => a.classList.toggle("on", a.getAttribute("href") == "#" + r));
  (routes[r] || home)();
}

// ---------- auth dialog ----------
const run = async f => { try { await f(); $("#aerr").textContent = ""; $("#auth").close(); } catch (e) { $("#aerr").textContent = e.message.replace("Firebase: ", ""); } };
$("#login").onclick = () => $("#auth").showModal();
$("#logout").onclick = () => signOut(auth);
$("#in").onclick = () => run(() => signInWithEmailAndPassword(auth, $("#em").value, $("#pw").value));
$("#up").onclick = () => run(async () => { await createUserWithEmailAndPassword(auth, $("#em").value, $("#pw").value); location.hash = "me"; });
$("#go").onclick = () => run(() => signInWithPopup(auth, new GoogleAuthProvider()));
$("#fp").onclick = async () => { try { await sendPasswordResetEmail(auth, $("#em").value); toast("Reset email sent"); } catch (e) { $("#aerr").textContent = "Enter your email first."; } };

// ---------- shared card actions ----------
app.onclick = async e => {
  const b = e.target.closest("[data-a]"); if (!b) return;
  if (!me) return $("#auth").showModal();
  const { a, c, id, f, on } = b.dataset, ref = doc(db, c || "requests", id);
  try {
    if (a == "toggle") {
      if (f == "donors" && !on && prof && !eligible(prof)) return toast(`You can donate again on ${nextDate(prof)}`);
      await updateDoc(ref, { [f]: on ? arrayRemove(me.uid) : arrayUnion(me.uid) });
    } else if (a == "done") await updateDoc(ref, { status: "fulfilled" });
    else if (a == "del") { if (confirm("Delete this permanently?")) await deleteDoc(ref); }
    else if (a == "share") {
      const t = b.dataset.t, u = location.origin + location.pathname + "#requests";
      navigator.share ? navigator.share({ title: "Blood needed", text: t, url: u }) : (await navigator.clipboard.writeText(t + " " + u), toast("Link copied"));
    }
  } catch (err) { toast(err.message); }
};

// ---------- home ----------
function home() {
  app.innerHTML = `<section><h1>Know your type. Find who needs it.</h1><p class="muted">Tap a blood group to see who you can give to and receive from.</p>
  <div class="chips" id="chips">${G.map(g => `<button data-g="${g}">${g}</button>`).join("")}</div><div class="panel" id="compat">Pick a group above.</div></section>
  ${me && !prof ? `<p class="panel">Finish your donor profile so people can find you. <a href="#me">Set up profile</a></p>` : ""}
  <div class="bar"><h2>Open requests</h2><a href="#requests">See all</a></div><div id="urgent" class="grid"></div>`;
  $("#chips").onclick = e => {
    const g = e.target.dataset.g; if (!g) return;
    document.querySelectorAll("#chips button").forEach(b => b.classList.toggle("on", b == e.target));
    $("#compat").innerHTML = `${badge(g)} can give to ${TO[g].map(badge).join(" ")}<br>${badge(g)} can receive from ${FROM(g).map(badge).join(" ")}`;
  };
  if (!me) return $("#urgent").innerHTML = `<p class="muted">Sign in to see live requests.</p>`;
  const rank = { critical: 0, urgent: 1, normal: 2 };
  stream("requests", "createdAt", l => $("#urgent").innerHTML = l.filter(r => r.status == "open").sort((a, b) => rank[a.urgency] - rank[b.urgency]).slice(0, 6).map(reqCard).join("") || `<p class="muted">No open requests right now.</p>`);
}

// ---------- requests ----------
const reqCard = r => {
  const mine = me && r.ownerId == me.uid, pl = me && (r.donors || []).includes(me.uid), d = `data-id="${r.id}" data-c="requests"`;
  return `<article class="card ${esc(r.status)}"><div class="row">${badge(esc(r.group))}<span class="tag ${esc(r.urgency)}">${esc(r.urgency)}</span></div>
  <h3>${esc(r.patient)}</h3><p>${esc(r.units)} unit(s) at ${esc(r.hospital)}, ${esc(r.city)}<br>Needed by ${esc(r.needBy || "as soon as possible")}</p>
  ${r.note ? `<p class="muted">${esc(r.note)}</p>` : ""}
  <div class="row">${contact(r.phone)}<button class="btn sm ghost" data-a="share" data-t="${esc(`${r.group} blood needed at ${r.hospital}, ${r.city}.`)}">Share</button></div>
  <div class="row">${r.status == "open" ? `<button class="btn sm" data-a="toggle" data-f="donors" ${pl ? 'data-on="1"' : ""} ${d}>${pl ? "Withdraw pledge" : "I can donate"}</button>` : "<b>Fulfilled</b>"}
  <span class="muted">${(r.donors || []).length} pledged</span>
  ${mine ? `${r.status == "open" ? `<button class="link" data-a="done" ${d}>Mark fulfilled</button>` : ""}<button class="link" data-a="del" ${d}>Delete</button>` : ""}</div></article>`;
};
function requests() {
  if (!me) return gate();
  app.innerHTML = `<div class="bar"><h2>Blood requests</h2><select id="fg" style="width:auto"><option value="">All groups</option>${G.map(g => `<option>${g}</option>`).join("")}</select></div>
  <details class="panel"><summary>Post a request</summary><form id="rf" class="fm">
  ${inp("patient", "Patient name", "text", "required maxlength=80")}${sel("group", "Blood group needed", G)}${inp("units", "Units", "number", 'min=1 max=20 value=1 required')}
  ${inp("hospital", "Hospital", "text", "required maxlength=100")}${inp("city", "City", "text", "required maxlength=60")}${inp("phone", "Contact phone", "tel", "required")}
  ${inp("needBy", "Needed by", "date", `min="${today()}"`)}${sel("urgency", "Urgency", ["normal", "urgent", "critical"], "normal")}
  <label>Notes<textarea name="note" maxlength="300"></textarea></label><button class="btn">Post request</button></form></details><div id="list" class="grid"></div>`;
  let all = [];
  const draw = () => { const g = $("#fg").value; $("#list").innerHTML = all.filter(r => !g || r.group == g).sort((a, b) => (a.status == "fulfilled") - (b.status == "fulfilled")).map(reqCard).join("") || `<p class="muted">No requests found.</p>`; };
  $("#fg").onchange = draw;
  $("#rf").onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.units = +d.units;
    try { await addDoc(collection(db, "requests"), { ...d, ownerId: me.uid, status: "open", donors: [], createdAt: serverTimestamp() }); e.target.reset(); e.target.closest("details").open = false; toast("Request posted"); } catch (err) { toast(err.message); }
  };
  stream("requests", "createdAt", l => { all = l; draw(); });
}

// ---------- donors ----------
async function donors() {
  if (!me) return gate();
  app.innerHTML = `<h2>Find donors</h2><div class="panel row"><select id="dg" style="width:auto"><option value="">Any group</option>${G.map(g => `<option>${g}</option>`).join("")}</select>
  <input id="dc" placeholder="City" style="width:auto"><label class="row"><input type="checkbox" id="dr"> Include recently donated</label></div><div id="dl" class="grid">Loading…</div>`;
  const s = await getDocs(query(collection(db, "users"), where("available", "==", true), limit(300)));
  const all = s.docs.map(d => ({ id: d.id, ...d.data() })).filter(u => u.group);
  const draw = () => {
    const g = $("#dg").value, c = $("#dc").value.trim().toLowerCase(), r = $("#dr").checked;
    const l = all.filter(u => (!g || TO[u.group].includes(g)) && (!c || (u.city || "").toLowerCase().includes(c)) && (r || eligible(u))).sort((a, b) => (b.group == g) - (a.group == g));
    $("#dl").innerHTML = l.map(u => `<article class="card"><div class="row">${badge(esc(u.group))}<h3>${esc(u.name)}</h3></div><p>${esc(u.city)}<br><span class="muted">${eligible(u) ? "Ready to donate" : "Eligible again " + nextDate(u)}</span></p><div class="row">${contact(u.phone)}</div></article>`).join("") || `<p class="muted">No donors match. Try another city or include recently donated donors.</p>`;
  };
  ["dg", "dc", "dr"].forEach(i => $("#" + i).oninput = draw); draw();
}

// ---------- camps ----------
function camps() {
  if (!me) return gate();
  app.innerHTML = `<h2>Donation camps</h2><details class="panel"><summary>Organise a camp</summary><form id="cf" class="fm">
  ${inp("title", "Camp name", "text", "required maxlength=80")}${inp("date", "Date", "date", `min="${today()}" required`)}${inp("place", "Venue", "text", "required maxlength=100")}${inp("city", "City", "text", "required maxlength=60")}
  <label>Details<textarea name="note" maxlength="300"></textarea></label><button class="btn">Publish camp</button></form></details><div id="cl" class="grid"></div>`;
  $("#cf").onsubmit = async e => { e.preventDefault(); try { await addDoc(collection(db, "camps"), { ...Object.fromEntries(new FormData(e.target)), ownerId: me.uid, going: [], createdAt: serverTimestamp() }); e.target.reset(); toast("Camp published"); } catch (err) { toast(err.message); } };
  stream("camps", "date", l => $("#cl").innerHTML = l.filter(c => c.date >= today()).map(c => {
    const g = (c.going || []).includes(me.uid), d = `data-id="${c.id}" data-c="camps"`;
    return `<article class="card"><h3>${esc(c.title)}</h3><p><b>${new Date(c.date + "T00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" })}</b> at ${esc(c.place)}, ${esc(c.city)}</p>${c.note ? `<p class="muted">${esc(c.note)}</p>` : ""}
    <div class="row"><button class="btn sm ${g ? "ghost" : ""}" data-a="toggle" data-f="going" ${g ? 'data-on="1"' : ""} ${d}>${g ? "Cancel RSVP" : "I'm going"}</button><span class="muted">${(c.going || []).length} going</span>${c.ownerId == me.uid ? `<button class="link" data-a="del" ${d}>Delete</button>` : ""}</div></article>`;
  }).join("") || `<p class="muted">No upcoming camps. Organise the first one.</p>`);
}

// ---------- profile + donation log ----------
function account() {
  if (!me) return gate();
  const p = prof || {};
  app.innerHTML = `<h2>My profile</h2>${prof ? "" : `<p class="panel">Complete your profile so people can find you.</p>`}<div class="two">
  <form id="pf" class="fm panel">${inp("name", "Full name", "text", `value="${esc(p.name)}" required maxlength=80`)}${sel("group", "Blood group", G, p.group)}${inp("city", "City", "text", `value="${esc(p.city)}" required maxlength=60`)}
  ${inp("phone", "Phone with country code", "tel", `value="${esc(p.phone)}" required`)}${inp("lastDonation", "Last donation", "date", `value="${esc(p.lastDonation)}" max="${today()}"`)}
  <label class="chk"><input type="checkbox" name="available" ${p.available !== false ? "checked" : ""}> Show me in donor search</label><button class="btn">Save profile</button></form>
  <div><div class="panel" id="elig"></div><div class="panel" id="stats">No donations logged yet.</div><button class="btn ghost" id="nt">Alert me about critical requests</button></div></div>
  <h3>Donation log</h3><form id="df" class="row panel">${inp("date", "Date", "date", `max="${today()}" required`)}${inp("place", "Where", "text", "required maxlength=100")}<button class="btn">Add donation</button></form><div id="log"></div>`;
  const elig = () => { const q = prof || {}; $("#elig").innerHTML = !q.group ? "Save your profile to see eligibility." : eligible(q) ? "<b>You can donate today.</b>" : `<b>Eligible again ${nextDate(q)}</b><br>${GAP - days(q.lastDonation)} days to go`; }; elig();
  $("#pf").onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target)); d.available = e.target.available.checked; d.email = me.email;
    try { await setDoc(doc(db, "users", me.uid), d, { merge: true }); prof = { ...prof, ...d }; toast("Profile saved"); elig(); } catch (err) { toast(err.message); }
  };
  $("#nt").onclick = async () => { if (!("Notification" in window)) return toast("Not supported on this browser"); toast((await Notification.requestPermission()) == "granted" ? "Alerts on while the site is open" : "Alerts blocked"); };
  $("#df").onsubmit = async e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(e.target));
    try {
      await addDoc(collection(db, "users", me.uid, "donations"), d);
      if (!prof?.lastDonation || d.date > prof.lastDonation) { await setDoc(doc(db, "users", me.uid), { lastDonation: d.date }, { merge: true }); prof = { ...prof, lastDonation: d.date }; elig(); }
      e.target.reset(); toast("Donation added");
    } catch (err) { toast(err.message); }
  };
  unsub.push(onSnapshot(query(collection(db, "users", me.uid, "donations"), orderBy("date", "desc")), s => {
    const l = s.docs.map(d => d.data()), n = l.length, tiers = [[1, "First drop"], [3, "Regular"], [5, "Lifesaver"], [10, "Hero"]];
    if (n) $("#stats").innerHTML = `<b>${n}</b> donation${n > 1 ? "s" : ""}, up to <b>${n * 3}</b> lives helped<br>${tiers.filter(t => n >= t[0]).map(t => `<span class="badge">${t[1]}</span>`).join("")}`;
    $("#log").innerHTML = l.map(d => `<p class="card">${new Date(d.date + "T00:00").toLocaleDateString()} · ${esc(d.place)}</p>`).join("");
  }));
}

// ---------- learn ----------
function learn() {
  const qs = ["I am 18 to 65 years old", "I weigh at least 50 kg", "I feel well today", "No fever or infection in the last 2 weeks", "No tattoo or piercing in the last 6 months", "I am not pregnant or breastfeeding", `I have not donated in the last ${GAP} days`];
  app.innerHTML = `<h2>Can I donate?</h2><div class="panel"><div class="fm" id="qs">${qs.map((q, i) => `<label class="chk"><input type="checkbox" data-i="${i}"> ${q}</label>`).join("")}</div><p id="qr" class="muted">Tick everything that is true for you.</p></div>
  <h2>Who can give to whom</h2><div class="panel" style="overflow-x:auto"><table><tr><th>Group</th><th>Can give to</th><th>Can receive from</th></tr>${G.map(g => `<tr><td>${badge(g)}</td><td>${TO[g].join(", ")}</td><td>${FROM(g).join(", ")}</td></tr>`).join("")}</table></div>
  <h2>Before and after</h2><div class="panel"><details><summary>Before you donate</summary><p>Eat a meal, drink water, sleep well, and bring an ID.</p></details><details><summary>After you donate</summary><p>Rest for 10 minutes, drink extra fluids, and skip heavy exercise for the rest of the day.</p></details><details><summary>How long does it take?</summary><p>The donation takes about 10 minutes. The whole visit takes about an hour.</p></details></div>`;
  $("#qs").onchange = () => { const miss = qs.filter((q, i) => !$(`[data-i="${i}"]`).checked); $("#qr").innerHTML = miss.length ? `Not yet: ${miss.map(esc).join("; ")}.` : "<b>You are likely eligible.</b> Staff will confirm at the centre."; };
}
