// U-ACCESS : noyau (connexion, profil, accueil, navigation, rôles).
import { auth, db, au, fs, S, $, esc, initial, hueOf, toast, errMsg, fillSel, allUnis, cityOf, FACS, PROMOS, ACAD, TAGS, SEEKS, svg, shareApp } from "./u-shared.js";
import { startMeet, stopMeet, onViewShown } from "./u-meet.js";
import { startAdmin, stopAdmin } from "./u-admin.js";
const { doc, getDoc, getDocs, setDoc, updateDoc, collection, query, orderBy, limit, onSnapshot, serverTimestamp } = fs;

try { S.ageOk = sessionStorage.getItem("uaccess18") === "1" || sessionStorage.getItem("mbote18") === "1"; } catch (e) { S.ageOk = false; }
let profUnsub = null, started = false, view = "home", setupReady = false, editReady = false, annCache = null;
const tagsState = {};

/* ---------- écrans ---------- */
const SCREENS = ["loading", "gate", "auth", "setup", "status", "main"];
function screen(n) {
  SCREENS.forEach(s => { $("s-" + s).hidden = (s !== n); });
  $("nav").hidden = (n !== "main");
  if (n !== "main") $("chat").hidden = true;
}
function route() {
  if (!S.authReady) return screen("loading");
  if (!S.ageOk) return screen("gate");
  if (!S.user) { stopApp(); return screen("auth"); }
  if (S.profile === undefined) return screen("loading");
  if (S.profile === null) { stopApp(); screen("setup"); initSetup(); return; }
  if (S.profile.status !== "verified") { stopApp(); showStatus(); return screen("status"); }
  screen("main"); startApp();
}
function showStatus() {
  const T = {
    pending: ["Profil en cours de validation", "L'équipe vérifie votre carte d'étudiant. Cette page se met à jour toute seule quand votre profil est validé. Revenez bientôt."],
    rejected: ["Profil non validé", "Votre carte d'étudiant n'a pas pu être vérifiée (photo illisible ou informations différentes). Contactez l'équipe U-ACCESS pour recommencer."],
    suspended: ["Compte suspendu", "Votre compte est suspendu suite à des signalements. Contactez l'équipe U-ACCESS si vous pensez à une erreur."]
  }[S.profile.status] || ["Compte indisponible", "Contactez l'équipe U-ACCESS."];
  $("stTitle").textContent = T[0]; $("stText").textContent = T[1];
}

/* ---------- âge ---------- */
$("yes18").onclick = () => { S.ageOk = true; try { sessionStorage.setItem("uaccess18", "1"); } catch (e) { /* stockage indisponible */ } route(); };
$("no18").onclick = () => { $("refuse").textContent = "U-ACCESS est pour l'instant réservé aux adultes. Merci de votre honnêteté."; };

/* ---------- authentification ---------- */
let mode = "in";
function setMode(m) {
  mode = m;
  $("modeIn").setAttribute("aria-pressed", String(m === "in")); $("modeUp").setAttribute("aria-pressed", String(m === "up"));
  $("aSubmit").textContent = m === "in" ? "Se connecter" : "Créer mon compte";
  $("aPass").autocomplete = m === "in" ? "current-password" : "new-password";
  $("aErr").textContent = "";
}
$("modeIn").onclick = () => setMode("in"); $("modeUp").onclick = () => setMode("up");
$("authForm").onsubmit = async e => {
  e.preventDefault(); const b = $("aSubmit"); b.disabled = true; $("aErr").textContent = "";
  try {
    const em = $("aEmail").value.trim(), pw = $("aPass").value;
    if (mode === "in") await au.signInWithEmailAndPassword(auth, em, pw); else await au.createUserWithEmailAndPassword(auth, em, pw);
  } catch (er) { $("aErr").textContent = errMsg(er); }
  b.disabled = false;
};
$("aForgot").onclick = async () => {
  const em = $("aEmail").value.trim();
  if (!em) { $("aErr").textContent = "Écrivez d'abord votre adresse e-mail."; return; }
  try { await au.sendPasswordResetEmail(auth, em); $("aErr").textContent = ""; toast("E-mail de réinitialisation envoyé. Vérifiez aussi vos spams."); }
  catch (er) { $("aErr").textContent = errMsg(er); }
};
const logout = () => au.signOut(auth);
$("logoutBtn").onclick = logout; $("stOut").onclick = logout; $("setupOut").onclick = logout;

async function loadRole(u) {
  S.staff = null; S.adminInfo = "";
  try {
    const s = await getDoc(doc(db, "staff", u.uid));
    if (s.exists() && ["admin", "moderator"].includes(s.data().role)) S.staff = s.data().role;
  } catch (e) { /* pas de document staff */ }
  try {
    const a = await getDoc(doc(db, "config", "admin"));
    if (!a.exists()) S.adminInfo = "config/admin introuvable.";
    else {
      const v = String(a.data().uid === undefined ? "" : a.data().uid).trim();
      if (v === u.uid) S.staff = "admin";
      S.adminInfo = "config/admin.uid = " + (v || "(vide)") + (v === u.uid ? " (correspond)" : " (ne correspond pas)");
    }
  } catch (e) { S.adminInfo = "Lecture de config/admin impossible : " + (e.code || e.message); }
}
async function loadUnis() {
  try { const s = await getDocs(collection(db, "universities")); S.unis = s.docs.map(d => d.data()); } catch (e) { S.unis = []; }
}

au.onAuthStateChanged(auth, async u => {
  S.authReady = true; S.user = u; S.staff = null; setupReady = false; editReady = false; annCache = null;
  if (profUnsub) { profUnsub(); profUnsub = null; }
  if (!u) { S.profile = undefined; route(); return; }
  S.profile = undefined; route();
  await Promise.all([loadRole(u), loadUnis()]);
  profUnsub = onSnapshot(doc(db, "users", u.uid),
    s => { S.profile = s.exists() ? { id: s.id, ...s.data() } : null; route(); if (started) renderHome(); },
    er => { toast(errMsg(er)); S.profile = null; route(); });
});

/* ---------- formulaire de profil (inscription et modification) ---------- */
function formHTML(p, withCard) {
  return `<div class="two"><div class="field"><label for="${p}last">Nom</label><input type="text" id="${p}last" maxlength="40" autocomplete="family-name"></div>
<div class="field"><label for="${p}post">Postnom</label><input type="text" id="${p}post" maxlength="40"></div></div>
<div class="two"><div class="field"><label for="${p}name">Prénom</label><input type="text" id="${p}name" maxlength="40" autocomplete="given-name"></div>
<div class="field"><label for="${p}age">Âge (18 min.)</label><input type="number" id="${p}age" min="18" max="99"></div></div>
<div class="field"><label for="${p}uni">Université</label><select id="${p}uni"></select></div>
<div class="two"><div class="field"><label for="${p}fac">Faculté</label><select id="${p}fac"></select></div>
<div class="field"><label for="${p}dept">Département ou filière</label><input type="text" id="${p}dept" maxlength="60"></div></div>
<div class="two"><div class="field"><label for="${p}year">Promotion</label><select id="${p}year"></select></div>
<div class="field"><label for="${p}acad">Année académique</label><select id="${p}acad"></select></div></div>
<div class="field"><label for="${p}seek">Je cherche</label><select id="${p}seek"></select></div>
<div class="field"><span class="lbl">Centres d'intérêt (jusqu'à 5)</span><div class="chips" id="${p}tags"></div></div>
<div class="field"><label for="${p}bio">À propos de moi</label><textarea id="${p}bio" maxlength="240"></textarea></div>` +
    (withCard ? `<div class="field"><label for="${p}card">Photo de votre carte d'étudiant</label><input type="file" id="${p}card" accept="image/*"><p class="hint">Vue uniquement par l'équipe de validation. Elle n'apparaît jamais sur votre profil.</p><img id="${p}preview" class="preview" alt="Aperçu de la carte" hidden></div>` : "");
}
function initForm(p, v) {
  fillSel($(p + "uni"), allUnis().map(u => [u[0], u[0] + " · " + u[1]]));
  fillSel($(p + "fac"), FACS.map(f => [f, f]));
  fillSel($(p + "year"), PROMOS.map(y => [y, y]));
  fillSel($(p + "acad"), ACAD.map(y => [y, y]));
  fillSel($(p + "seek"), SEEKS.map(s => [s, s]));
  $(p + "last").value = v.lastName || ""; $(p + "post").value = v.postName || "";
  $(p + "name").value = v.name || ""; $(p + "age").value = v.age || ""; $(p + "dept").value = v.dept || "";
  $(p + "uni").value = v.uni || "UNIKIN"; $(p + "fac").value = v.fac || FACS[0]; $(p + "year").value = v.year || "L1";
  $(p + "acad").value = v.acadYear || ACAD[0]; $(p + "seek").value = v.seek || SEEKS[0]; $(p + "bio").value = v.bio || "";
  tagsState[p] = (v.tags || []).slice();
  drawTags(p);
}
function drawTags(p) {
  const w = $(p + "tags"); w.innerHTML = "";
  TAGS.forEach(t => {
    const b = document.createElement("button"); b.type = "button"; b.className = "chip"; b.textContent = t;
    b.setAttribute("aria-pressed", String(tagsState[p].includes(t)));
    b.onclick = () => {
      const i = tagsState[p].indexOf(t);
      if (i > -1) tagsState[p].splice(i, 1); else if (tagsState[p].length < 5) tagsState[p].push(t); else toast("5 centres d'intérêt au maximum.");
      drawTags(p);
    };
    w.appendChild(b);
  });
}
function readForm(p) {
  const lastName = $(p + "last").value.trim(), postName = $(p + "post").value.trim(), name = $(p + "name").value.trim();
  const age = parseInt($(p + "age").value, 10);
  if (name.length < 2) throw new Error("Écrivez votre prénom.");
  if (lastName.length < 2) throw new Error("Écrivez votre nom.");
  if (!(age >= 18 && age <= 99)) throw new Error("Il faut avoir 18 ans ou plus pour utiliser U-ACCESS.");
  if (!tagsState[p].length) throw new Error("Choisissez au moins un centre d'intérêt.");
  return {
    lastName, postName, name, age, uni: $(p + "uni").value, fac: $(p + "fac").value, dept: $(p + "dept").value.trim().slice(0, 60),
    year: $(p + "year").value, acadYear: $(p + "acad").value, seek: $(p + "seek").value, tags: tagsState[p].slice(), bio: $(p + "bio").value.trim().slice(0, 240)
  };
}
async function compress(file) {
  const url = URL.createObjectURL(file);
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Image illisible. Choisissez une photo JPG ou PNG.")); i.src = url; });
  const k = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  let q = .7, d = c.toDataURL("image/jpeg", q);
  while (d.length > 600000 && q > .3) { q -= .1; d = c.toDataURL("image/jpeg", q); }
  return d;
}
function initSetup() {
  if (setupReady) return; setupReady = true;
  $("setupFields").innerHTML = formHTML("su-", true);
  initForm("su-", {});
  $("su-card").onchange = e => { const f = e.target.files[0], im = $("su-preview"); if (f) { im.src = URL.createObjectURL(f); im.hidden = false; } else im.hidden = true; };
}
$("setupForm").onsubmit = async e => {
  e.preventDefault(); const b = $("setupSubmit"), er = $("setupErr"); er.textContent = "";
  try {
    const v = readForm("su-"), f = $("su-card").files[0];
    if (!f) throw new Error("Ajoutez la photo de votre carte d'étudiant.");
    b.disabled = true; b.textContent = "Envoi en cours…";
    const img = await compress(f);
    await setDoc(doc(db, "cards", S.user.uid), { img, at: serverTimestamp() });
    await setDoc(doc(db, "users", S.user.uid), { ...v, status: "pending", createdAt: serverTimestamp() });
  } catch (x) { er.textContent = errMsg(x); }
  b.disabled = false; b.textContent = "Envoyer pour validation";
};
$("editForm").onsubmit = async e => {
  e.preventDefault(); const er = $("editErr"), b = $("editSubmit"); er.style.color = "var(--red)"; er.textContent = "";
  try { const v = readForm("ed-"); b.disabled = true; await updateDoc(doc(db, "users", S.user.uid), v); er.style.color = "var(--ok)"; er.textContent = "Profil enregistré."; }
  catch (x) { er.textContent = errMsg(x); }
  b.disabled = false;
};

/* ---------- application principale ---------- */
function startApp() {
  const staff = !!S.staff;
  $("navAdmin").hidden = !staff;
  $("navIn").style.gridTemplateColumns = "repeat(" + (staff ? 5 : 4) + ",1fr)";
  const tag = $("roleTag"); tag.hidden = !staff; tag.textContent = S.staff === "admin" ? "Admin" : "Modérateur";
  $("diag").textContent = "Identifiant : " + S.user.uid + "\n" + (S.adminInfo || "");
  $("meMail").textContent = S.user.email || "";
  if (!editReady) { editReady = true; $("editFields").innerHTML = formHTML("ed-", false); initForm("ed-", S.profile); }
  if (started) return;
  started = true;
  renderHome();
  startMeet();
  if (staff) startAdmin();
  show(view === "admin" && !staff ? "home" : view);
}
function stopApp() {
  if (!started) return;
  started = false; stopMeet(); stopAdmin();
}

const VIEWS = ["home", "meet", "msgs", "me", "admin"];
function show(v) {
  view = v;
  VIEWS.forEach(k => { $("v-" + k).hidden = (k !== v); });
  document.querySelectorAll("#navIn button").forEach(b => { if (b.dataset.v === v) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  onViewShown(v);
  window.scrollTo(0, 0);
}
document.querySelectorAll("#navIn button").forEach(b => { b.onclick = () => show(b.dataset.v); });
$("inviteBtn").onclick = shareApp;

/* ---------- accueil (U-HOME) ---------- */
const MODULES = [
  ["meet", "U-MEET", "Rencontrez des étudiants vérifiés", true],
  ["library", "U-LIBRARY", "Cours, TP et examens", false],
  ["learn", "U-LEARN", "Parcours et exercices", false],
  ["notebook", "U-NOTEBOOK", "Vos notes, même hors ligne", false],
  ["relax", "U-RELAX", "Quiz et jeux éducatifs", false],
  ["campus", "U-CAMPUS", "Annuaire, stages, bourses", false],
  ["assist", "U-ASSIST", "Assistant intelligent", false]
];
async function getAnns() {
  if (annCache) return annCache;
  try {
    const s = await getDocs(query(collection(db, "announcements"), orderBy("at", "desc"), limit(3)));
    annCache = s.docs.map(d => d.data());
  } catch (e) { annCache = []; }
  return annCache;
}
function renderHome() {
  const p = S.profile, b = $("homeBody");
  if (!p) return;
  const incomplete = !p.lastName || !p.dept || !p.acadYear;
  const full = [p.name, p.postName, p.lastName].filter(Boolean).join(" ");
  b.innerHTML = '<div class="hello"><span class="eyebrow">Bienvenue</span><h2>Mbote, ' + esc(p.name) + '</h2></div>' +
    '<div class="card prof"><div class="avatar" style="--h:' + hueOf(S.user.uid) + '" aria-hidden="true">' + esc(initial(p.name)) + '</div><div class="meta"><strong>' + esc(full) + '</strong>' +
    '<span class="l">' + esc(p.uni) + ' · ' + esc(cityOf(p.uni)) + '</span><span class="l">' + esc(p.fac) + (p.dept ? ' · ' + esc(p.dept) : '') + ' · ' + esc(p.year) + '</span></div></div>' +
    (incomplete ? '<div class="notice"><span>Complétez votre profil : nom, filière et année académique.</span><button class="btn small primary" id="goComplete" type="button">Compléter</button></div>' : '') +
    '<h3 class="sec">Annonces</h3><div id="annBox"><p class="hint">Chargement…</p></div>' +
    '<h3 class="sec">Modules</h3><div class="mods" id="mods"></div>';
  const g = $("goComplete"); if (g) g.onclick = () => show("me");
  const mods = $("mods");
  MODULES.forEach(([k, name, desc, on]) => {
    const el = document.createElement("button"); el.type = "button"; el.className = "mod" + (on ? " on" : "");
    el.innerHTML = '<span class="ic">' + svg(k) + '</span><strong>' + esc(name) + '</strong><span class="d">' + esc(desc) + '</span>' + (on ? '' : '<span class="soon">Bientôt</span>');
    el.onclick = () => { if (on) show("meet"); else toast(name + " arrive dans une prochaine version."); };
    mods.appendChild(el);
  });
  getAnns().then(list => {
    const box = $("annBox"); if (!box) return;
    box.innerHTML = "";
    if (!list.length) { box.innerHTML = '<p class="hint">Aucune annonce pour le moment.</p>'; return; }
    list.forEach(a => {
      const d = document.createElement("div"); d.className = "ann";
      d.innerHTML = '<strong>' + esc(a.title) + '</strong><p>' + esc(a.body) + '</p><small>' + esc(a.at && a.at.toDate ? a.at.toDate().toLocaleDateString("fr-FR") : "") + '</small>';
      box.appendChild(d);
    });
  });
}

/* ---------- hors ligne et installation ---------- */
if ("serviceWorker" in navigator) { window.addEventListener("load", () => { navigator.serviceWorker.register("u-sw.js").catch(() => {}); }); }

route();
