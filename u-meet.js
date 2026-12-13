// U-MEET : rencontres entre étudiants vérifiés (ex Mbote Campus), version économe en lectures Firestore.
import { db, fs, S, $, esc, initial, hueOf, toast, errMsg, fillSel, allUnis, FACS, cityOf, shareApp } from "./u-shared.js";
const { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, collection, query, where, orderBy, limit, limitToLast, startAfter, onSnapshot, serverTimestamp, arrayUnion } = fs;

const PAGE = 20;
let started = false, unsubs = [], msgUnsub = null;
let meta = { seen: new Set(), liked: new Set() };
let buf = [], cursor = null, done = false, loading = false, shownId = null, lastMatchId = null;
let chats = [], chatsReady = false, knownChats = new Set(), current = null, reads = {};
const P = {}; // cache des profils déjà lus

const uid = () => S.user.uid;
const me = () => S.profile;
const common = p => (p.tags || []).filter(t => (me().tags || []).includes(t));
const score = p => (p.uni === me().uni ? 2 : 0) + (p.fac === me().fac ? 1 : 0) + common(p).length;

/* ---------- état personnel (déjà vu / déjà connecté) : un seul document ---------- */
async function loadMeta() {
  const ref = doc(db, "users", uid(), "meta", "state");
  const s = await getDoc(ref);
  if (s.exists()) {
    const d = s.data();
    meta = { seen: new Set(d.seen || []), liked: new Set(d.liked || []) };
    return;
  }
  // Première ouverture : on récupère l'ancien état de Mbote Campus, une seule fois.
  const seen = [], liked = [];
  try { (await getDocs(collection(db, "users", uid(), "seen"))).forEach(d => seen.push(d.id)); } catch (e) { /* ancien état absent */ }
  try { (await getDocs(query(collection(db, "likes"), where("from", "==", uid())))).forEach(d => liked.push(d.data().to)); } catch (e) { /* aucun like */ }
  meta = { seen: new Set(seen), liked: new Set(liked) };
  try { await setDoc(ref, { seen, liked }); } catch (e) { /* sera réessayé */ }
}
const saveMeta = (field, id) => setDoc(doc(db, "users", uid(), "meta", "state"), { [field]: arrayUnion(id) }, { merge: true });

/* ---------- démarrage / arrêt ---------- */
export async function startMeet() {
  if (started) return;
  started = true; chatsReady = false; knownChats = new Set(); chats = [];
  try { reads = JSON.parse(localStorage.getItem("mbote-reads-" + uid()) || "{}"); } catch (e) { reads = {}; }
  fillFilters();
  const myUid = uid();
  unsubs.push(onSnapshot(query(collection(db, "chats"), where("members", "array-contains", myUid)), s => {
    chats = s.docs.map(d => ({ id: d.id, ...d.data() }));
    const fresh = chats.filter(c => !knownChats.has(c.id));
    fresh.forEach(c => knownChats.add(c.id));
    if (chatsReady && fresh.length) {
      const c = fresh[0], oid = c.members.find(m => m !== myUid);
      loadProfiles([oid]).then(() => {
        lastMatchId = oid;
        $("matchText").textContent = ((P[oid] && P[oid].name) || "Un étudiant") + " veut aussi faire connaissance. Dites Mbote !";
        $("match").hidden = false;
      });
    }
    chatsReady = true;
    loadProfiles(chats.map(c => c.members.find(m => m !== myUid))).then(renderThreads);
    renderThreads(); updateBadge();
  }, er => toast(errMsg(er))));
  try { await loadMeta(); } catch (e) { toast(errMsg(e)); }
  resetDeck();
}
export function stopMeet() {
  unsubs.forEach(u => u()); unsubs = [];
  started = false; buf = []; cursor = null; done = false; shownId = null;
  meta = { seen: new Set(), liked: new Set() }; chats = [];
  closeChat();
}
export function onViewShown(v) { if (v === "msgs") renderThreads(); }

/* ---------- profils (lecture à la demande) ---------- */
async function loadProfiles(ids) {
  const need = [...new Set(ids)].filter(i => i && !P[i]);
  await Promise.all(need.map(async i => {
    try { const s = await getDoc(doc(db, "users", i)); if (s.exists()) P[i] = { id: i, ...s.data() }; } catch (e) { /* profil non lisible */ }
  }));
}

/* ---------- découvrir ---------- */
function fillFilters() {
  fillSel($("fUni"), [["", "Toutes"]].concat(allUnis().map(u => [u[0], u[0] + " · " + u[1]])));
  fillSel($("fFac"), [["", "Toutes"]].concat(FACS.map(f => [f, f])));
}
$("fUni").onchange = () => resetDeck();
$("fFac").onchange = () => resetDeck();

function resetDeck() { buf = []; cursor = null; done = false; shownId = null; renderDeck(); }
async function fetchPage() {
  if (loading || done) return;
  loading = true;
  try {
    const u = $("fUni").value, f = $("fFac").value;
    const cs = [where("status", "==", "verified")];
    if (u) cs.push(where("uni", "==", u));
    if (f) cs.push(where("fac", "==", f));
    cs.push(limit(PAGE));
    if (cursor) cs.splice(cs.length - 1, 0, startAfter(cursor));
    // Sans orderBy explicite, Firestore ordonne par identifiant : aucun index composite n'est nécessaire.
    const s = await getDocs(query(collection(db, "users"), ...cs));
    if (s.size < PAGE) done = true;
    if (s.size) cursor = s.docs[s.docs.length - 1];
    s.forEach(d => { P[d.id] = { id: d.id, ...d.data() }; buf.push(d.id); });
  } catch (e) { toast(errMsg(e)); done = true; }
  loading = false;
}
const eligible = () => buf.map(i => P[i]).filter(p => p && p.id !== uid() && !meta.seen.has(p.id) && !meta.liked.has(p.id));

async function renderDeck() {
  if (!started) return;
  const d = $("deck");
  let list = eligible();
  while (!list.length && !done) { if (!d.firstChild) d.innerHTML = '<div class="spinner" role="status" aria-label="Chargement"></div>'; await fetchPage(); list = eligible(); }
  list.sort((a, b) => score(b) - score(a));
  const top = list[0];
  if (top && top.id === shownId && d.firstChild && !d.querySelector(".spinner")) return;
  shownId = top ? top.id : null; d.innerHTML = "";
  if (!top) {
    d.innerHTML = '<div class="empty"><h2>Plus de profils pour le moment</h2><p>Aucun autre étudiant ne correspond à cette sélection. Invitez vos camarades ou essayez d\'autres filtres.</p></div>';
    const b = document.createElement("button"); b.className = "btn primary"; b.type = "button"; b.textContent = "Inviter des camarades"; b.onclick = shareApp;
    const r = document.createElement("button"); r.className = "btn ghost"; r.type = "button"; r.textContent = "Réinitialiser les filtres";
    r.onclick = () => { $("fUni").value = ""; $("fFac").value = ""; resetDeck(); };
    d.firstChild.appendChild(b); d.firstChild.appendChild(r); return;
  }
  const p = top, cm = common(p), extra = [];
  if (p.uni === me().uni) extra.push("même université");
  if (p.fac === me().fac) extra.push("même faculté");
  const inc = [cm.length ? cm.length + " centre" + (cm.length > 1 ? "s" : "") + " d'intérêt" : ""].concat(extra).filter(Boolean).join(", ");
  const card = document.createElement("article"); card.className = "card";
  card.innerHTML = '<div class="cover" style="--h:' + hueOf(p.id) + '"><div class="avatar" aria-hidden="true">' + esc(initial(p.name)) + '</div><div><h2>' + esc(p.name) + ', ' + esc(p.age) + '</h2><p>' + esc(p.uni) + ' · ' + esc(cityOf(p.uni)) + '</p><p>' + esc(p.fac) + (p.dept ? ' · ' + esc(p.dept) : '') + ' · ' + esc(p.year) + '</p></div></div>' +
    '<div class="cbody"><p>' + esc(p.bio) + '</p><div class="chips">' + (p.tags || []).map(t => '<span class="chip' + (cm.includes(t) ? ' common' : '') + '">' + esc(t) + '</span>').join("") + '</div>' +
    '<p class="seek">Cherche : <b>' + esc(p.seek) + '</b>' + (inc ? '<br><b>En commun avec vous : ' + esc(inc) + '</b>' : '') + '</p>' +
    '<div id="rep"><button class="link" id="repBtn" type="button">Signaler ce profil</button></div></div>';
  d.appendChild(card);
  const act = document.createElement("div"); act.className = "actions";
  act.innerHTML = '<button class="btn ghost" id="bPass" type="button">Passer</button><button class="btn turq" id="bLike" type="button">Connecter</button>';
  d.appendChild(act);
  $("bPass").onclick = () => { meta.seen.add(p.id); shownId = null; renderDeck(); saveMeta("seen", p.id).catch(e => toast(errMsg(e))); };
  $("bLike").onclick = () => like(p);
  $("repBtn").onclick = () => {
    const r = $("rep"); r.innerHTML = '<div class="reportrow"><span>Signaler et ne plus voir ce profil ?</span></div>';
    const y = document.createElement("button"), n = document.createElement("button");
    y.className = "btn danger small"; y.textContent = "Signaler"; y.type = "button";
    n.className = "btn ghost small"; n.textContent = "Annuler"; n.type = "button";
    y.onclick = async () => { meta.seen.add(p.id); shownId = null; renderDeck(); await report(p.id, "profil"); saveMeta("seen", p.id).catch(() => {}); };
    n.onclick = () => { shownId = null; renderDeck(); };
    r.firstChild.appendChild(y); r.firstChild.appendChild(n);
  };
}

async function report(target, reason) {
  try { await addDoc(collection(db, "reports"), { by: uid(), target, reason, handled: false, at: serverTimestamp() }); toast("Signalement envoyé à l'équipe."); }
  catch (e) { toast(errMsg(e)); }
}

/* ---------- connexion mutuelle ---------- */
const chatId = (a, b) => [a, b].sort().join("_");
async function ensureChat(other) {
  const ref = doc(db, "chats", chatId(uid(), other));
  try {
    const s = await getDoc(ref);
    if (!s.exists()) await setDoc(ref, { members: [uid(), other].sort(), lastText: "Vous êtes connectés. Dites Mbote !", lastFrom: "", lastAt: serverTimestamp() });
  } catch (e) { /* l'autre personne l'a peut-être créé en même temps */ }
}
async function like(p) {
  meta.liked.add(p.id); shownId = null; renderDeck();
  try {
    await setDoc(doc(db, "likes", uid() + "_" + p.id), { from: uid(), to: p.id, at: serverTimestamp() });
    saveMeta("liked", p.id).catch(() => {});
    // Une seule lecture : cette personne m'avait-elle déjà connecté ?
    const back = await getDoc(doc(db, "likes", p.id + "_" + uid()));
    if (back.exists()) {
      await ensureChat(p.id);
      lastMatchId = p.id; knownChats.add(chatId(uid(), p.id));
      $("matchText").textContent = p.name + " veut aussi faire connaissance. Dites Mbote !";
      $("match").hidden = false;
    }
  } catch (e) { meta.liked.delete(p.id); shownId = null; renderDeck(); toast(errMsg(e)); }
}
$("matchClose").onclick = () => { $("match").hidden = true; };
$("matchWrite").onclick = () => { $("match").hidden = true; if (lastMatchId) openChat(lastMatchId); };

/* ---------- messages ---------- */
const ms = t => (t && t.toMillis ? t.toMillis() : Date.now());
const unreadOf = c => c.lastFrom && c.lastFrom !== uid() && ms(c.lastAt) > (reads[c.id] || 0);
function updateBadge() { const n = chats.filter(unreadOf).length; $("badge").textContent = n; $("badge").hidden = !n; }
function markRead(id) { reads[id] = Date.now(); try { localStorage.setItem("mbote-reads-" + uid(), JSON.stringify(reads)); } catch (e) { /* stockage indisponible */ } updateBadge(); }
function renderThreads() {
  if (!started) return;
  const t = $("threads"); t.innerHTML = "";
  if (!chats.length) { t.innerHTML = '<div class="empty"><h2>Pas encore de conversation</h2><p>Appuyez sur Connecter sur un profil. Quand l\'étudiant vous connecte aussi, la discussion s\'ouvre ici.</p></div>'; return; }
  chats.slice().sort((a, b) => ms(b.lastAt) - ms(a.lastAt)).forEach(c => {
    const oid = c.members.find(m => m !== uid()), p = P[oid] || { name: "Étudiant", uni: "" };
    const b = document.createElement("button"); b.className = "thread"; b.type = "button";
    b.innerHTML = '<div class="avatar" style="--h:' + hueOf(oid) + '" aria-hidden="true">' + esc(initial(p.name)) + '</div><div class="t"><strong>' + esc(p.name) + (p.uni ? ' · ' + esc(p.uni) : '') + (unreadOf(c) ? ' <span class="badge">1</span>' : '') + '</strong><span class="l"></span></div>';
    b.querySelector(".l").textContent = c.lastText || "";
    b.onclick = () => openChat(oid); t.appendChild(b);
  });
}
export async function openChat(oid) {
  closeChat();
  await loadProfiles([oid]);
  const id = chatId(uid(), oid), p = P[oid] || { name: "Étudiant", uni: "" };
  current = { id, oid }; $("chatName").textContent = p.name + (p.uni ? " · " + p.uni : "");
  $("chatRepBox").hidden = true; $("chat").hidden = false;
  msgUnsub = onSnapshot(query(collection(db, "chats", id, "messages"), orderBy("at", "asc"), limitToLast(50)), s => {
    const m = $("msgs"); m.innerHTML = "";
    const sy = document.createElement("div"); sy.className = "sys"; sy.textContent = "Restez prudent : ne partagez pas d'argent ni de codes. Pour une première rencontre, choisissez un lieu public."; m.appendChild(sy);
    s.forEach(d => { const x = d.data(), el = document.createElement("div"); el.className = "msg " + (x.from === uid() ? "me" : "them"); el.textContent = x.text; m.appendChild(el); });
    m.scrollTop = m.scrollHeight; markRead(id);
  }, er => toast(errMsg(er)));
  $("chatInput").focus();
}
function closeChat() { if (msgUnsub) { msgUnsub(); msgUnsub = null; } current = null; $("chat").hidden = true; }
$("chatBack").onclick = () => { closeChat(); renderThreads(); };
$("chatForm").onsubmit = async e => {
  e.preventDefault(); const v = $("chatInput").value.trim(); if (!v || !current) return;
  $("chatInput").value = ""; const c = current;
  try {
    await addDoc(collection(db, "chats", c.id, "messages"), { from: uid(), text: v.slice(0, 1000), at: serverTimestamp() });
    await updateDoc(doc(db, "chats", c.id), { lastText: v.slice(0, 120), lastFrom: uid(), lastAt: serverTimestamp() });
  } catch (er) { toast(errMsg(er)); }
};
$("chatRep").onclick = () => { $("chatRepBox").hidden = false; };
$("chatRepNo").onclick = () => { $("chatRepBox").hidden = true; };
$("chatRepYes").onclick = async () => { const o = current && current.oid; if (o) await report(o, "discussion"); closeChat(); renderThreads(); };
