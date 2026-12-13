// U-ACCESS : connexion Firebase, constantes et petits outils partagés par tous les modules.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import * as au from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import * as fs from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyC4t7I6QyPMR5lEu7iAXCkBLH2p3EfnEls",
  authDomain: "mbote-campus.firebaseapp.com",
  projectId: "mbote-campus",
  storageBucket: "mbote-campus.firebasestorage.app",
  messagingSenderId: "219401817268",
  appId: "1:219401817268:web:4b04b3ff99d1c94e881be1"
};

export const app = initializeApp(firebaseConfig);
export const auth = au.getAuth(app);

// Cache local persistant : les données déjà lues ne sont pas relues, ce qui économise le quota gratuit.
const db = (() => {
  try {
    return fs.initializeFirestore(app, { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
  } catch (e) {
    return fs.getFirestore(app);
  }
})();
export { db, au, fs };

/* ---------- état partagé ---------- */
export const S = { authReady: false, ageOk: false, user: null, profile: undefined, staff: null, adminInfo: "", unis: [] };

/* ---------- listes ---------- */
export const BASE_UNIS = [
  ["UNIKIN", "Kinshasa", "Université de Kinshasa"],
  ["UPN", "Kinshasa", "Université Pédagogique Nationale"],
  ["UCC", "Kinshasa", "Université Catholique du Congo"],
  ["UPC", "Kinshasa", "Université Protestante au Congo"],
  ["ISTM Kin", "Kinshasa", "Institut Supérieur des Techniques Médicales de Kinshasa"],
  ["UNPP", "RDC", "UNPP"],
  ["UNILU", "Lubumbashi", "Université de Lubumbashi"],
  ["UNIKOL", "Kolwezi", "Université de Kolwezi"],
  ["UNIKIS", "Kisangani", "Université de Kisangani"],
  ["UNIGOM", "Goma", "Université de Goma"],
  ["ULPGL", "Goma", "Université Libre des Pays des Grands Lacs"],
  ["UOB", "Bukavu", "Université Officielle de Bukavu"],
  ["UCB", "Bukavu", "Université Catholique de Bukavu"],
  ["UCBC", "Beni", "Université Chrétienne Bilingue du Congo"],
  ["UNIKAN", "Kananga", "Université de Kananga"],
  ["UM", "Mbuji-Mayi", "Université de Mbujimayi"],
  ["Autre", "RDC", "Autre université ou institut supérieur"]
];
export function allUnis() {
  const map = new Map(BASE_UNIS.map(u => [u[0], u]));
  S.unis.forEach(u => { if (u.sigle) map.set(u.sigle, [u.sigle, u.city || "RDC", u.name || u.sigle]); });
  return [...map.values()];
}
export const cityOf = s => (allUnis().find(u => u[0] === s) || [0, "RDC"])[1];
export const FACS = ["Droit", "Médecine", "Pharmacie", "Polytechnique", "Économie et gestion", "Sciences", "Informatique", "Agronomie", "Lettres", "Psychologie et sciences de l'éducation", "Sciences sociales", "Techniques médicales", "Autre"];
export const PROMOS = ["L1", "L2", "L3", "M1", "M2", "Doctorat"];
export const ACAD = ["2025-2026", "2026-2027", "2027-2028"];
export const TAGS = ["Groupes d'étude", "Stages et emplois", "Entrepreneuriat", "Tech", "Débats", "Lecture", "Cinéma", "Foot", "Musique", "Danse", "Bénévolat", "Art et design"];
export const SEEKS = ["Amis sur le campus", "Partenaires de révision", "Réseau pour stages", "Équipe de projet", "Club ou activité"];

/* ---------- outils ---------- */
export const $ = id => document.getElementById(id);
export const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const initial = n => (String(n || "?").trim().charAt(0) || "?").toUpperCase();
export const hueOf = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) % 360; return 175 + (h % 90); };

export function toast(t) {
  const el = $("toast"); el.textContent = t; el.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, 3800);
}
export function fillSel(sel, items) {
  sel.innerHTML = "";
  items.forEach(([v, t]) => { const o = document.createElement("option"); o.value = v; o.textContent = t; sel.appendChild(o); });
}
export function errMsg(e) {
  const c = (e && e.code) || "";
  const m = {
    "auth/email-already-in-use": "Cette adresse e-mail a déjà un compte. Choisissez Connexion.",
    "auth/invalid-email": "Adresse e-mail invalide.",
    "auth/weak-password": "Mot de passe trop court (6 caractères minimum).",
    "auth/invalid-credential": "E-mail ou mot de passe incorrect.",
    "auth/user-not-found": "E-mail ou mot de passe incorrect.",
    "auth/wrong-password": "E-mail ou mot de passe incorrect.",
    "auth/too-many-requests": "Trop d'essais. Réessayez dans quelques minutes.",
    "auth/network-request-failed": "Pas de connexion internet. Vérifiez votre réseau.",
    "auth/unauthorized-domain": "Ce site n'est pas encore autorisé dans Firebase (Authentication, Paramètres, Domaines autorisés).",
    "permission-denied": "Accès refusé. Vérifiez que les règles de sécurité Firestore sont publiées.",
    "resource-exhausted": "Le quota gratuit du jour est atteint. Réessayez demain.",
    "unavailable": "Service indisponible. Vérifiez votre connexion."
  };
  return m[c] || (e && e.message) || "Une erreur est survenue.";
}
export async function shareApp() {
  const url = location.origin + location.pathname;
  const data = { title: "U-ACCESS", text: "Rejoins U-ACCESS, la plateforme des étudiants des universités de la RDC.", url };
  try {
    if (navigator.share) await navigator.share(data);
    else { await navigator.clipboard.writeText(url); toast("Lien copié."); }
  } catch (e) { /* partage annulé */ }
}

const ICONS = {
  meet: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3 3-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M16 15c3 0 5 1.5 5 4"/>',
  library: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M19 19v2H6"/>',
  learn: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  notebook: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6"/>',
  relax: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><path d="M9 9h.01M15 9h.01"/>',
  campus: '<path d="M3 21h18M5 21V8l7-5 7 5v13"/><path d="M9 21v-6h6v6"/>',
  assist: '<path d="M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z"/>'
};
export const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[k] || ""}</svg>`;
