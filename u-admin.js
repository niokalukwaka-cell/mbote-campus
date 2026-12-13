// Panneau du personnel : validation des profils, signalements, annonces, universités, export.
import { db, fs, S, $, esc, toast, errMsg } from "./u-shared.js";
const { doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, orderBy, limit, serverTimestamp } = fs;

let built = false;
const isAdmin = () => S.staff === "admin";

function build() {
  if (built) return; built = true;
  const el = $("v-admin");
  el.innerHTML = `
    <h2 style="margin-bottom:4px">Administration</h2>
    <p class="hint" id="admRole"></p>
    <div class="rowx" style="margin-top:14px"><h3 style="margin:0">Profils à valider</h3><button class="btn ghost small" id="pendRefresh" type="button">Actualiser</button></div>
    <div id="pendingList" style="margin-top:10px"></div>
    <div class="rowx" style="margin-top:22px"><h3 style="margin:0">Signalements</h3><button class="btn ghost small" id="repRefresh" type="button">Actualiser</button></div>
    <div id="reportList" style="margin-top:10px"></div>
    <div id="adminOnly" hidden>
      <h3>Annonces</h3>
      <form id="annForm" class="item">
        <div class="field"><label for="annTitle">Titre</label><input type="text" id="annTitle" maxlength="80"></div>
        <div class="field"><label for="annBody">Message</label><textarea id="annBody" maxlength="500"></textarea></div>
        <button class="btn primary" type="submit">Publier l'annonce</button>
      </form>
      <div id="annList"></div>
      <h3>Ajouter une université</h3>
      <form id="uniForm" class="item">
        <div class="two">
          <div class="field"><label for="uniSigle">Sigle</label><input type="text" id="uniSigle" maxlength="16"></div>
          <div class="field"><label for="uniCity">Ville</label><input type="text" id="uniCity" maxlength="40"></div>
        </div>
        <div class="field"><label for="uniName">Nom complet</label><input type="text" id="uniName" maxlength="120"></div>
        <button class="btn primary" type="submit">Ajouter</button>
      </form>
      <h3>Sauvegarde</h3>
      <p class="hint" style="margin-bottom:10px">Téléchargez une copie des données (profils, signalements, annonces). Faites-le chaque semaine.</p>
      <button class="btn ghost" id="exportBtn" type="button">Exporter en JSON</button>
    </div>`;
  $("pendRefresh").onclick = loadPending;
  $("repRefresh").onclick = loadReports;
  $("annForm").onsubmit = publishAnn;
  $("uniForm").onsubmit = addUni;
  $("exportBtn").onclick = exportAll;
}

export function startAdmin() {
  build();
  $("admRole").textContent = isAdmin() ? "Rôle : administrateur" : "Rôle : modérateur";
  $("adminOnly").hidden = !isAdmin();
  loadPending(); loadReports();
  if (isAdmin()) loadAnns();
}
export function stopAdmin() { /* aucune écoute en continu : rien à fermer */ }

const btn = (row, t, c, fn) => { const b = document.createElement("button"); b.type = "button"; b.className = "btn small " + c; b.textContent = t; b.onclick = fn; row.appendChild(b); return b; };
const day = t => (t && t.toDate ? t.toDate().toLocaleDateString("fr-FR") : "");

async function loadPending() {
  const l = $("pendingList"); l.innerHTML = '<p class="hint">Chargement…</p>';
  try {
    const s = await getDocs(query(collection(db, "users"), where("status", "==", "pending"), limit(20)));
    l.innerHTML = "";
    if (s.empty) { l.innerHTML = '<p class="hint">Aucun profil en attente.</p>'; return; }
    s.forEach(d => {
      const p = d.data(), it = document.createElement("div"); it.className = "item";
      const full = [p.name, p.postName, p.lastName].filter(Boolean).join(" ");
      it.innerHTML = '<p><b>' + esc(full) + ', ' + esc(p.age) + ' ans</b></p><p>' + esc(p.uni) + ' · ' + esc(p.fac) + (p.dept ? ' · ' + esc(p.dept) : '') + ' · ' + esc(p.year) + (p.acadYear ? ' · ' + esc(p.acadYear) : '') + '</p><p class="hint">' + esc(p.bio) + '</p><div class="row"></div><div class="cardbox"></div>';
      const row = it.querySelector(".row"), box = it.querySelector(".cardbox");
      btn(row, "Voir la carte", "ghost", async () => {
        try {
          const c = await getDoc(doc(db, "cards", d.id)); box.innerHTML = "";
          const im = document.createElement("img"); im.className = "preview"; im.alt = "Carte d'étudiant"; im.src = c.exists() ? c.data().img : ""; box.appendChild(im);
        } catch (e) { toast(errMsg(e)); }
      });
      btn(row, "Approuver", "primary", async () => { try { await updateDoc(doc(db, "users", d.id), { status: "verified" }); it.remove(); toast("Profil approuvé."); } catch (e) { toast(errMsg(e)); } });
      btn(row, "Refuser", "danger", async () => { try { await updateDoc(doc(db, "users", d.id), { status: "rejected" }); it.remove(); toast("Profil refusé."); } catch (e) { toast(errMsg(e)); } });
      l.appendChild(it);
    });
  } catch (e) { l.innerHTML = ""; toast(errMsg(e)); }
}

async function loadReports() {
  const l = $("reportList"); l.innerHTML = '<p class="hint">Chargement…</p>';
  try {
    const s = await getDocs(query(collection(db, "reports"), orderBy("at", "desc"), limit(30)));
    l.innerHTML = "";
    const rows = s.docs.filter(d => !d.data().handled);
    if (!rows.length) { l.innerHTML = '<p class="hint">Aucun signalement à traiter.</p>'; return; }
    for (const d of rows) {
      const r = d.data(), it = document.createElement("div"); it.className = "item";
      let t = null; try { const u = await getDoc(doc(db, "users", r.target)); if (u.exists()) t = u.data(); } catch (e) { /* profil non lisible */ }
      it.innerHTML = '<p><b>' + esc(t ? t.name + " · " + t.uni : r.target) + '</b> · ' + esc(r.reason) + ' · ' + esc(day(r.at)) + '</p><div class="row"></div>';
      const row = it.querySelector(".row");
      btn(row, "Suspendre ce profil", "danger", async () => {
        try { await updateDoc(doc(db, "users", r.target), { status: "suspended" }); await updateDoc(doc(db, "reports", d.id), { handled: true }); it.remove(); toast("Profil suspendu."); } catch (e) { toast(errMsg(e)); }
      });
      btn(row, "Classer", "ghost", async () => { try { await updateDoc(doc(db, "reports", d.id), { handled: true }); it.remove(); } catch (e) { toast(errMsg(e)); } });
      l.appendChild(it);
    }
  } catch (e) { l.innerHTML = ""; toast(errMsg(e)); }
}

/* ---------- annonces (administrateur) ---------- */
async function publishAnn(e) {
  e.preventDefault();
  const title = $("annTitle").value.trim(), body = $("annBody").value.trim();
  if (!title || !body) { toast("Remplissez le titre et le message."); return; }
  try {
    await addDoc(collection(db, "announcements"), { title: title.slice(0, 80), body: body.slice(0, 500), by: S.user.uid, at: serverTimestamp() });
    $("annTitle").value = ""; $("annBody").value = ""; toast("Annonce publiée."); loadAnns();
  } catch (x) { toast(errMsg(x)); }
}
async function loadAnns() {
  const l = $("annList"); l.innerHTML = "";
  try {
    const s = await getDocs(query(collection(db, "announcements"), orderBy("at", "desc"), limit(10)));
    s.forEach(d => {
      const a = d.data(), it = document.createElement("div"); it.className = "item";
      it.innerHTML = '<p><b>' + esc(a.title) + '</b> · ' + esc(day(a.at)) + '</p><div class="row"></div>';
      btn(it.querySelector(".row"), "Supprimer", "danger", async () => { try { await deleteDoc(doc(db, "announcements", d.id)); it.remove(); } catch (x) { toast(errMsg(x)); } });
      l.appendChild(it);
    });
  } catch (e) { toast(errMsg(e)); }
}

/* ---------- universités (administrateur) ---------- */
async function addUni(e) {
  e.preventDefault();
  const sigle = $("uniSigle").value.trim(), city = $("uniCity").value.trim(), name = $("uniName").value.trim();
  if (!sigle || !name) { toast("Indiquez au moins le sigle et le nom."); return; }
  const id = sigle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!id) { toast("Sigle invalide."); return; }
  try {
    await setDoc(doc(db, "universities", id), { sigle, city: city || "RDC", name });
    S.unis = S.unis.filter(u => u.sigle !== sigle).concat([{ sigle, city: city || "RDC", name }]);
    $("uniSigle").value = ""; $("uniCity").value = ""; $("uniName").value = ""; toast("Université ajoutée.");
  } catch (x) { toast(errMsg(x)); }
}

/* ---------- export ---------- */
async function exportAll() {
  const b = $("exportBtn"); b.disabled = true; b.textContent = "Préparation…";
  try {
    const out = { exportedAt: new Date().toISOString() };
    for (const c of ["users", "reports", "announcements", "universities"]) {
      const s = await getDocs(collection(db, c)); out[c] = s.docs.map(d => ({ id: d.id, ...d.data() }));
    }
    const blob = new Blob([JSON.stringify(out, null, 1)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = "u-access-sauvegarde-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } catch (e) { toast(errMsg(e)); }
  b.disabled = false; b.textContent = "Exporter en JSON";
}
