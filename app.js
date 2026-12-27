'use strict';

const API = 'https://www.omdbapi.com/';
const STORE_KEY = 'anilog.v1';
const CACHE_PREFIX = 'anilog.cache.';
const CACHE_TTL = 24 * 60 * 60 * 1000;
const STATUSES = [
  { key: 'plan', label: 'Plan to watch' },
  { key: 'watching', label: 'Watching' },
  { key: 'watched', label: 'Watched' },
];
const STATUS_LABEL = { plan: 'Plan to watch', watching: 'Watching', watched: 'Watched' };
// Minimal look: a test switch only the app's owner sees, saved on this device only.
const MIN_KEY = 'anilog.min';
// Crunchyroll question / automatic import (friend pages opt in with data-crask, data-crgist, data-crfile).
const CRASK_KEY = 'anilog.crask';
const APP_VERSION = '2.8';
const SEEN_KEY = 'anilog.seenversion';
const PATCH_NOTES = [
  { v: '2.8', date: 'Dec 27, 2026', added: [
      'Your streak now counts manga too: a day you read a chapter keeps the streak going even if you didn’t watch anything. (The manga-only Reading streak stays in manga stats.)',
    ] },
  { v: '2.7', date: 'Dec 26, 2026', added: [
      'Manga picks for you: For You now recommends manga based on the manga you’ve read and rated, with its own top-genre filters.',
    ] },
  { v: '2.6', date: 'Dec 25, 2026', added: [
      'Pick your colors: Settings → Appearance now has the accent color and background (Black / Dark / Dim) in the minimal look too, not just the original look.',
    ] },
  { v: '2.5', date: 'Dec 25, 2026', added: [
      '“What should I watch?” got a makeover: tap Pick for me and your pick shows up big — its poster, score and genres — with a cleaner My list / Something new switch and tidier filters.',
    ] },
  { v: '2.3', date: 'Dec 24, 2026', fixed: [
      'The duplicate finder catches more Japanese/English pairs, even when the Japanese title is spelled differently (like Toumei and Tomei).',
    ] },
  { v: '2.2', date: 'Dec 24, 2026', fixed: [
      'This What’s new screen now stays put until you tap Got it: the app behind it can’t scroll or be tapped.',
    ] },
  { v: '2.1', date: 'Dec 24, 2026', fixed: [
      'The duplicate finder now catches a show saved under its Japanese name and its English name (like Shingeki no Kyojin and Attack on Titan).',
    ] },
  { v: '2.0', date: 'Dec 24, 2026', added: [
      'Crunchyroll watchlist: shows you add to your watchlist on Crunchyroll show up in Plan to watch by themselves.',
      'Duplicate finder: if a show is in your library twice, Library says so. Tap Review to merge them, keeping episodes, rating, note and ranking spot from both.',
    ] },
  { v: '1.9', date: 'Dec 24, 2026', fixed: [
      'Where to watch shows the same colored buttons in the minimal look as in the original look.',
    ] },
  { v: '1.8', date: 'Dec 24, 2026', added: [
      'Robert’s Crunchyroll is connected: episodes he finishes get ticked by themselves.',
    ] },
  { v: '1.7', date: 'Dec 24, 2026', fixed: [
      'For You no longer crashes on some iPhones when you scroll down.',
      'The “What should I watch?” box looks right again in both looks.',
      '“Something new” works again instead of saying it couldn’t find anything.',
    ], added: [
      'Crunchyroll “Sync now” gets your latest episodes right away instead of waiting for the next automatic check.',
      'Patch notes (this screen). Your version is at the bottom of Settings; tap it to see these again.',
    ] },
  { v: '1.6', date: 'Dec 23, 2026', fixed: [
      'Library no longer zooms in or slides sideways on iPhone.',
      'Anime/Manga tabs aren’t squished anymore; Genre and Sort are small menus beside them.',
    ], added: [
      'New minimal look is the default. Switch back in Settings → Appearance.',
      'Manga: chapter counter, chapters left, latest chapters update by themselves, and manga stats.',
      'Watch order for a whole franchise, in release order with your progress ticked.',
      'Up next row on Library with air times and a “Today” label.',
      'Crunchyroll: bring in your watch history and finished episodes get ticked.',
    ] },
  { v: '1.5', date: 'Dec 22, 2026', fixed: [
      'Tapping a show no longer opens a different show.',
      'Stats covers stop flickering on big libraries.',
    ], added: [
      'Friends: notes that float around the poster, hearts on notes, recommend a show to a friend.',
      'Friend profiles with everything they’ve watched, plus a Friends card on show pages.',
      'Stats: hours this week, month and year, streak, top genres.',
      '“Wrong show?” link to fix a bad match.',
    ] },
];
const CR_GIST = document.documentElement.dataset.crgist || '', CR_GFILE = document.documentElement.dataset.crfile || '';
// Minimal look is the default; Settings → Appearance can switch back to the original look.
let MIN = true;
try { MIN = localStorage.getItem(MIN_KEY) !== '0'; } catch {}
document.documentElement.classList.toggle('min', MIN);
const MANGA_LABEL = { plan: 'Plan to read', watching: 'Reading', watched: 'Read' };
const isManga = it => !!it && it.type === 'manga';
// A manga's chapter count: AniList's (finished series), else the latest chapter you set.
const chTotalOf = (it, id = it && it.id) => (it && it.chTotal) || mangaLatest(id, it);

// Latest chapters of popular ongoing manga, refreshed daily by a GitHub job (data/chapters.json,
// from MangaDex). Entry: [latest chapter, weekly release day or -1, last release date].
let chapData = null, chapLoading = false;
try { const c = JSON.parse(localStorage.getItem('anilog.cache.chapters')); if (c && c.m) chapData = c; } catch {}
function loadChapData() {
  if (chapLoading || (chapData && Date.now() - (chapData.fetched || 0) < 6 * 3600e3)) return;
  chapLoading = true;
  fetch(APP_BASE + 'data/chapters.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !d.m) return;
    chapData = { ...d, fetched: Date.now() };
    try { localStorage.setItem('anilog.cache.chapters', JSON.stringify(chapData)); } catch {}
    const r = parseRoute(), typing = document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (typing) return;
    if (r.name === 'title' && r.id.startsWith('mg')) drawChapters();
    else if (r.name === 'library' && libMode === 'manga' && !search.q) viewLibrary();
    else if (r.name === 'stats') viewStats();
  }).catch(() => {}).finally(() => { chapLoading = false; });
}
function autoCh(id) {
  const e = chapData && id && chapData.m[String(id).replace(/^mg/, '')];
  if (!e) return 0;
  return e[1] >= 0 ? latestCh({ chMax: e[0], chDay: e[1], chAt: chapData.t * 1000 }) : e[0];
}
// Your own number wins if you set it after the last automatic update; otherwise the higher one.
function mangaLatest(id, it) {
  const auto = autoCh(id), mine = latestCh(it);
  if (mine && (!auto || (it.chAt || 0) > (chapData ? chapData.t * 1000 : 0))) return mine;
  return Math.max(auto, mine);
}
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// The latest chapter you set, plus one for every release day that has passed since.
function latestCh(it) {
  if (!it || !it.chMax) return 0;
  if (!Number.isInteger(it.chDay) || !it.chAt) return it.chMax;
  const d = new Date(it.chAt), today = new Date();
  d.setHours(0, 0, 0, 0); today.setHours(0, 0, 0, 0);
  let n = 0;
  for (let i = 0; i < 3650 && d < today; i++) { d.setDate(d.getDate() + 1); if (d.getDay() === it.chDay) n++; }
  return it.chMax + n;
}
const stLabel = (it, st = it && it.status) => (isManga(it) ? MANGA_LABEL : STATUS_LABEL)[st];
const TABS = { library: 'Library', rank: 'Ranking', discover: 'For You', friends: 'Friends', settings: 'Settings' };

// Where app.js lives (the main app or a friend's page one folder down), for data/ files.
const APP_BASE = new URL('.', (document.currentScript && document.currentScript.src) || location.href).href;
const view = document.getElementById('view');
const titleEl = document.getElementById('title');
const backBtn = document.getElementById('back');
const $ = (sel, root = document) => root.querySelector(sel);

/* ---------------- theme ---------------- */

const ACCENTS = [['violet', '#9d8cff'], ['blue', '#6aa8ff'], ['teal', '#3fd0c0'], ['green', '#5fd38d'], ['gold', '#ffc94d'], ['orange', '#ff9f5a'], ['red', '#ff6b6b'], ['pink', '#ff7ab6']];
const TONES = [['black', 'Black'], ['dark', 'Dark'], ['dim', 'Dim']];
const TONE_BG = { black: '#000000', dark: '#0c0c10', dim: '#1c1d24' };
let theme = (() => { try { return { accent: 'violet', tone: 'dark', ...JSON.parse(localStorage.getItem('anilog.theme')) }; } catch { return { accent: 'violet', tone: 'dark' }; } })();
function applyTheme() {
  const hex = (ACCENTS.find(a => a[0] === theme.accent) || ACCENTS[0])[1];
  const n = parseInt(hex.slice(1), 16);
  const root = document.documentElement;
  root.style.setProperty('--accent', hex);
  root.style.setProperty('--accent-soft', `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, 0.16)`);
  root.dataset.tone = TONE_BG[theme.tone] ? theme.tone : 'dark';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = TONE_BG[root.dataset.tone];
}
function saveTheme() {
  try { localStorage.setItem('anilog.theme', JSON.stringify(theme)); } catch {}
  applyTheme();
}
applyTheme();

/* ---------------- utils ---------------- */

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function num(x) {
  const n = parseFloat(x);
  return Number.isFinite(n) && n > 0 ? n : null;
}
function fmt(n) { return n == null ? '–' : n.toFixed(1); }
function rClass(n) {
  if (n == null) return 'rna';
  if (n >= 9) return 'r9';
  if (n >= 8) return 'r8';
  if (n >= 7) return 'r7';
  if (n >= 6) return 'r6';
  if (n >= 5) return 'r5';
  return 'r4';
}
function pill(n) { return `<span class="pill ${rClass(n)}">${fmt(n)}</span>`; }
function hue(str) {
  let h = 0;
  for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
function initials(t) {
  return esc(String(t || '').split(/\s+/).filter(w => /^[\p{L}\p{N}]/u.test(w)).slice(0, 2).map(w => [...w][0]).join('').toUpperCase());
}
function posterHTML(src, cls = '', title = '') {
  const h = hue(title);
  const ph = `<span class="ph" style="--h:${h}">${initials(title)}</span>`;
  return `<div class="poster ${cls}">${ph}${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : ''}</div>`;
}
// Which friends left a note on a show: built from the friend profiles saved on this device.
let noteIdx = null;
function friendNoteIndex() {
  if (noteIdx) return noteIdx;
  const byId = new Map(), byTitle = new Map();
  const add = (m, k, who) => { if (!k) return; const l = m.get(k) || []; if (!l.some(w => w.code === who.code)) l.push(who); m.set(k, l); };
  for (const f of state.friends) {
    const p = friendProfile(f.code);
    if (!p || !Array.isArray(p.lib)) continue;
    const who = { code: f.code, name: p.name || f.name || 'Friend' };
    for (const e of p.lib) if (e.note) { add(byId, e.id, who); add(byTitle, normTitle(e.title), who); }
  }
  return (noteIdx = { byId, byTitle });
}
function noteBadge(id, ...titles) {
  if (!state.friends.length) return '';
  const idx = friendNoteIndex();
  const seen = new Map();
  for (const w of (id && idx.byId.get(id)) || []) seen.set(w.code, w);
  for (const t of titles) for (const w of idx.byTitle.get(normTitle(t)) || []) seen.set(w.code, w);
  const who = [...seen.values()];
  if (!who.length) return '';
  const label = who.length === 1 ? initials(who[0].name) || '1' : String(who.length);
  return `<span class="nbadge" title="${esc(who.map(w => w.name).join(', '))} left a note"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v10H9l-5 4z"/></svg>${esc(label)}</span>`;
}
function tileHTML(href, { poster, title, sub, tl = '', tr = '' }) {
  const m = /#\/title\/((?:tt|al)\d+)$/.exec(href);
  return `<a class="tile" href="${href}">
    <div class="tposter">${posterHTML(poster, 'fill', title)}${tl ? `<span class="tl">${tl}</span>` : ''}${tr ? `<span class="tr">${tr}</span>` : ''}${noteBadge(m && m[1], title)}</div>
    <div class="tname">${esc(title)}</div>
    ${sub ? `<div class="tsub">${esc(sub)}</div>` : ''}
  </a>`;
}
function cleanPoster(p) { return typeof p === 'string' && /^https?:\/\//.test(p) ? p : ''; }
function avg(eps) {
  const r = eps.map(e => e.r).filter(v => v != null);
  return r.length ? r.reduce((a, b) => a + b, 0) / r.length : null;
}
function fmtDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
  if (!m) return '';
  const d = new Date(+m[1], +m[2] - 1, +m[3]);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}
let toastTimer;
function toast(msg, action) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toastbtn';
    b.textContent = action.label;
    b.addEventListener('click', () => { t.hidden = true; clearTimeout(toastTimer); action.run(); });
    t.appendChild(b);
  }
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, action ? 5000 : 2200);
}
// Two-tap confirm on a button: first tap arms it, second tap runs fn.
function confirmTap(btn, armedText, fn) {
  btn.addEventListener('click', () => {
    if (btn.dataset.armed) { fn(); return; }
    const orig = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = armedText;
    setTimeout(() => {
      if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = orig; }
    }, 3000);
  });
}
// Hide broken poster images so the grey placeholder shows instead.
document.addEventListener('error', e => {
  if (e.target && e.target.tagName === 'IMG') e.target.style.visibility = 'hidden';
}, true);

/* ---------------- state ---------------- */

function normalizeState(s) {
  const out = { apiKey: '', items: {}, rank: [], deleted: {}, rankAt: 0, name: '', friends: [], sent: [], dismissed: {}, hidden: {}, hearts: {} };
  // hearts: "<friend code>:<their show id>" -> { on, t, n }; n fingerprints the note, so a heart lapses when the note changes.
  if (s && s.hearts && typeof s.hearts === 'object') for (const [k, v] of Object.entries(s.hearts)) {
    if (/^[0-9a-f]{20,40}:(tt|al|mg)\d+$/i.test(k) && v && typeof v === 'object' && Number(v.t) > 0 && typeof v.n === 'string') out.hearts[k] = { on: !!v.on, t: Number(v.t), n: v.n.slice(0, 12) };
  }
  // hidden: AniList id -> { on, t, title }; "on: false" entries remember an un-hide so sync doesn't undo it.
  if (s && s.hidden && typeof s.hidden === 'object') for (const [k, v] of Object.entries(s.hidden)) {
    if (/^\d+$/.test(k) && v && typeof v === 'object' && Number(v.t) > 0) out.hidden[k] = { on: !!v.on, t: Number(v.t), title: String(v.title || '').slice(0, 120) };
  }
  if (s && Array.isArray(s.sent)) {
    const cutoff = Date.now() - 60 * 24 * 60 * 60 * 1000;
    out.sent = s.sent.filter(r => r && /^[0-9a-f]{20,40}$/i.test(r.to) && /^(tt|al|mg)\d+$/.test(r.id) && Number(r.at) > cutoff)
      .map(r => ({ to: r.to, id: r.id, title: String(r.title || ''), year: String(r.year || ''), poster: cleanPoster(r.poster), at: Number(r.at) })).slice(-40);
  }
  if (s && s.dismissed && typeof s.dismissed === 'object') for (const k of Object.keys(s.dismissed)) if (/^[0-9a-f]{20,40}:(tt|al|mg)\d+$/i.test(k)) out.dismissed[k] = true;
  if (typeof s === 'object' && s && typeof s.name === 'string') out.name = s.name.trim().slice(0, 40);
  if (s && Array.isArray(s.friends)) {
    const seen = new Set();
    for (const f of s.friends) {
      if (f && /^[0-9a-f]{20,40}$/i.test(f.code) && !seen.has(f.code)) { seen.add(f.code); out.friends.push({ code: f.code, name: String(f.name || '').slice(0, 40) }); }
    }
  }
  if (!s || typeof s !== 'object') return out;
  if (typeof s.apiKey === 'string') out.apiKey = s.apiKey.trim();
  if (s.items && typeof s.items === 'object') {
    for (const [id, it] of Object.entries(s.items)) {
      if (!/^(tt|al|mg)\d+$/.test(id) || !it || typeof it !== 'object') continue;
      const eps = {};
      if (it.eps && typeof it.eps === 'object') {
        // A tick is either a date (ms) or true for ticks made before dates were saved.
        for (const k of Object.keys(it.eps)) if (/^\d+x\d+$/.test(k) && it.eps[k]) eps[k] = Number(it.eps[k]) > 1e12 ? Number(it.eps[k]) : true;
      }
      const r = Number(it.myRating);
      out.items[id] = {
        id,
        title: typeof it.title === 'string' && it.title ? it.title : id,
        year: typeof it.year === 'string' ? it.year : '',
        poster: cleanPoster(it.poster),
        type: it.type === 'movie' || it.type === 'manga' ? it.type : 'series',
        imdbRating: typeof it.imdbRating === 'string' ? it.imdbRating : 'N/A',
        status: STATUS_LABEL[it.status] ? it.status : 'plan',
        myRating: Number.isInteger(r) && r >= 1 && r <= 10 ? r : null,
        addedAt: Number.isFinite(Number(it.addedAt)) && Number(it.addedAt) > 0 ? Number(it.addedAt) : Date.now(),
        eps,
      };
      if (Number.isInteger(it.ch) && it.ch > 0) out.items[id].ch = Math.min(it.ch, 99999);
      // chTotal: chapter count from AniList (finished manga). chMax: latest chapter you set yourself (still coming out).
      for (const f of ['chTotal', 'chMax']) if (Number.isInteger(it[f]) && it[f] > 0) out.items[id][f] = Math.min(it[f], 99999);
      // chDay: weekday new chapters come out (0 = Sunday); chAt: when chMax was set. Latest = chMax + release days since.
      if (Number.isInteger(it.chDay) && it.chDay >= 0 && it.chDay <= 6) out.items[id].chDay = it.chDay;
      if (Number(it.chAt) > 1e12) out.items[id].chAt = Number(it.chAt);
      // chd: chapters read per day ("2026-12-24": 5), for manga stats.
      if (it.chd && typeof it.chd === 'object') {
        const chd = {};
        for (const [k, v] of Object.entries(it.chd).sort().slice(-400)) if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Number.isInteger(v) && v > 0) chd[k] = Math.min(v, 9999);
        if (Object.keys(chd).length) out.items[id].chd = chd;
      }
      if (Number(it.importedAt) > 0) out.items[id].importedAt = Number(it.importedAt);
      if (Number(it.watchedAt) > 1e12) out.items[id].watchedAt = Number(it.watchedAt);
      if (typeof it.note === 'string' && it.note.trim()) out.items[id].note = it.note.trim().slice(0, NOTE_MAX);
      const u = Number(it.updatedAt);
      out.items[id].updatedAt = Number.isFinite(u) && u > 0 ? u : out.items[id].addedAt;
    }
  }
  if (s.deleted && typeof s.deleted === 'object') {
    const cutoff = Date.now() - 180 * 24 * 60 * 60 * 1000;
    for (const [id, t] of Object.entries(s.deleted)) {
      if (/^(tt|al|mg)\d+$/.test(id) && Number(t) > cutoff && !out.items[id]) out.deleted[id] = Number(t);
    }
  }
  if (Number(s.rankAt) > 0) out.rankAt = Number(s.rankAt);
  if (Array.isArray(s.rank)) out.rank = [...new Set(s.rank.filter(id => typeof id === 'string' && out.items[id]))];
  syncRank(out);
  return out;
}

// Rank holds exactly the watched items: drop others, append any missing.
function syncRank(s) {
  const watched = Object.values(s.items).filter(i => i.status === 'watched' && !isManga(i));
  const ids = new Set(watched.map(i => i.id));
  const rank = s.rank.filter(id => ids.has(id));
  const inRank = new Set(rank);
  watched.sort((a, b) => a.addedAt - b.addedAt).forEach(i => { if (!inRank.has(i.id)) rank.push(i.id); });
  s.rank = rank;
}

// Insert a newly watched title by its rating (after everything rated equal or higher).
function placeInRank(id) {
  if (isManga(state.items[id])) return; // manga isn't ranked with anime
  state.rank = state.rank.filter(x => x !== id);
  const r = state.items[id].myRating;
  let idx = state.rank.length;
  if (r != null) {
    const i = state.rank.findIndex(x => {
      const o = state.items[x] && state.items[x].myRating;
      return o == null || o < r;
    });
    if (i !== -1) idx = i;
  }
  state.rank.splice(idx, 0, id);
}

function loadState() {
  try { return normalizeState(JSON.parse(localStorage.getItem(STORE_KEY))); }
  catch { return normalizeState(null); }
}
/* Backup copy in IndexedDB. iOS can wipe localStorage on its own; if that
   happens, boot restores the library from here. */
function idb() {
  return new Promise((res, rej) => {
    if (!('indexedDB' in window)) return rej(new Error('no idb'));
    const r = indexedDB.open('anilog', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function backupWrite(str) {
  idb().then(db => {
    const tx = db.transaction('kv', 'readwrite');
    tx.objectStore('kv').put(str, 'state');
    tx.oncomplete = tx.onerror = () => db.close();
  }).catch(() => {});
}
function backupRead() {
  return idb().then(db => new Promise(res => {
    const r = db.transaction('kv').objectStore('kv').get('state');
    r.onsuccess = () => { db.close(); res(r.result || null); };
    r.onerror = () => { db.close(); res(null); };
  })).catch(() => null);
}

/* Change stamps: each item records when the user last changed it, deleted
   items leave a dated marker, and the ranking order has its own date. Sync
   uses these to merge two devices without losing either side's edits. */
const NOTE_MAX = 60;
const itemBody = it => JSON.stringify([it.status, it.myRating, it.eps, it.addedAt, it.note || '', it.ch || 0, it.chd || null, it.chMax || 0, it.chDay ?? -1, it.chAt || 0]);
function snapOf(s) {
  const body = {}, at = {};
  for (const [id, it] of Object.entries(s.items)) { body[id] = itemBody(it); at[id] = it.updatedAt; }
  return { body, at, rank: JSON.stringify(s.rank), rankAt: s.rankAt };
}
let snap = null;
function stamp() {
  const now = Date.now();
  const dirty = syncCfg.token ? (syncCfg.dirtyItems = syncCfg.dirtyItems || {}) : null;
  let marked = false;
  for (const [id, it] of Object.entries(state.items)) {
    if (snap.body[id] !== itemBody(it) && (it.updatedAt == null || it.updatedAt === snap.at[id])) {
      it.updatedAt = Math.max(now, (snap.at[id] || 0) + 1);
      if (dirty) { dirty[id] = it.updatedAt; marked = true; }
    }
    delete state.deleted[id];
  }
  for (const id of Object.keys(snap.body)) {
    if (!state.items[id] && !(state.deleted[id] >= snap.at[id])) {
      state.deleted[id] = Math.max(now, (snap.at[id] || 0) + 1);
      if (dirty) { dirty[id] = state.deleted[id]; marked = true; }
    }
  }
  if (marked) saveSyncCfg();
  if (JSON.stringify(state.rank) !== snap.rank && state.rankAt === snap.rankAt) {
    // Always newer than anything seen from GitHub, even if another device's clock runs ahead.
    state.rankAt = Math.max(now, (syncCfg.remoteRankAt || 0) + 1, (state.rankAt || 0) + 1);
    if (syncCfg.token) { syncCfg.rankDirty = state.rankAt; saveSyncCfg(); }
  }
  snap = snapOf(state);
}

function save() {
  if (!state.deleted) state.deleted = {};
  stamp();
  scheduleSync();
  const str = JSON.stringify(state);
  backupWrite(str);
  try { localStorage.setItem(STORE_KEY, str); return true; }
  catch {
    clearDiskCache();
    try { localStorage.setItem(STORE_KEY, str); return true; }
    catch { toast('Could not save — device storage is full'); return false; }
  }
}

let state = loadState();
snap = snapOf(state);

/* ---------------- OMDb API + cache ---------------- */

class ApiError extends Error {
  constructor(message, kind) {
    super(message);
    this.kind = kind; // 'network' | 'notfound' | 'key' | 'limit' | 'other'
  }
}

async function omdb(params, key = state.apiKey) {
  if (!key) throw new ApiError('Add your OMDb API key in Settings first.', 'key');
  const url = new URL(API);
  url.searchParams.set('apikey', key);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  let res;
  try { res = await fetch(url.toString()); }
  catch { throw new ApiError('Network error — check your connection.', 'network'); }
  let data;
  // OMDb sends errors as JSON with non-200 codes (e.g. 401), so always parse the body.
  try { data = await res.json(); }
  catch { throw new ApiError(`Unexpected response from OMDb (HTTP ${res.status}).`, 'other'); }
  if (!data || data.Response === 'False') {
    const msg = (data && data.Error) || 'Unknown OMDb error.';
    let kind = 'other';
    if (/not found/i.test(msg)) kind = 'notfound';
    else if (/api key/i.test(msg)) kind = 'key';
    else if (/limit/i.test(msg)) kind = 'limit';
    throw new ApiError(msg, kind);
  }
  return data;
}

const mem = new Map();
function cacheRead(id) {
  if (mem.has(id)) return mem.get(id);
  try {
    const e = JSON.parse(localStorage.getItem(CACHE_PREFIX + id));
    if (e && e.d && e.s && typeof e.t === 'number') { mem.set(id, e); return e; }
  } catch {}
  return null;
}
function cacheWrite(id, e) {
  mem.set(id, e);
  const str = JSON.stringify(e);
  try { localStorage.setItem(CACHE_PREFIX + id, str); }
  catch {
    clearDiskCache();
    mem.set(id, e);
    try { localStorage.setItem(CACHE_PREFIX + id, str); } catch {}
  }
}
function clearDiskCache() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) keys.push(k);
  }
  keys.forEach(k => localStorage.removeItem(k));
  mem.clear();
}

async function loadTitle(id) {
  const old = cacheRead(id);
  if (old && Date.now() - old.t < CACHE_TTL) return old;
  try {
    const d = await omdb({ i: id, plot: 'full' });
    const e = { t: Date.now(), d, s: {} };
    cacheWrite(id, e);
    return e;
  } catch (err) {
    if (old && err.kind === 'network') return old; // offline: use stale data
    throw err;
  }
}

function seasonCount(d) {
  if (!d || d.Type !== 'series') return 0;
  const n = parseInt(d.totalSeasons, 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 80) : 1;
}

function cleanEpisodes(list) {
  const seen = new Set();
  const out = [];
  for (const ep of Array.isArray(list) ? list : []) {
    const e = parseInt(ep.Episode, 10);
    if (!Number.isFinite(e) || seen.has(e)) continue;
    seen.add(e);
    out.push({ e, t: ep.Title && ep.Title !== 'N/A' ? ep.Title : `Episode ${e}`, r: num(ep.imdbRating), d: ep.Released || '' });
  }
  return out.sort((a, b) => a.e - b.e);
}

async function mapLimit(arr, n, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(n, arr.length) }, async () => {
    while (i < arr.length) { const k = i++; await fn(arr[k]); }
  });
  await Promise.all(workers);
}

// Fetches any seasons not cached yet. Returns a list of error messages (empty if all fine).
async function loadSeasons(id, e) {
  const n = seasonCount(e.d);
  const need = [];
  for (let k = 1; k <= n; k++) if (!Array.isArray(e.s[k])) need.push(k);
  const errors = [];
  await mapLimit(need, 4, async k => {
    try {
      const r = await omdb({ i: id, Season: k });
      e.s[k] = cleanEpisodes(r.Episodes);
    } catch (err) {
      if (err.kind === 'notfound') e.s[k] = [];
      else errors.push(`Season ${k}: ${err.message}`);
    }
  });
  if (need.length) cacheWrite(id, e);
  return errors;
}

/* ---------------- router ---------------- */

let renderToken = 0;
let currentKey = null;
let lastTab = 'library';
let cameFromTab = false;
const scrollPos = {};

function parseRoute() {
  const [name, arg] = location.hash.replace(/^#\/?/, '').split('/');
  if (name === 'title' && /^(tt|al|mg)\d+$/.test(arg || '')) return { name: 'title', id: arg };
  if (name === 'stats') return { name: 'stats' };
  if (name === 'search') return { name: 'library' };
  if (name === 'friend' && /^[0-9a-f]{20,40}$/i.test(arg || '')) return { name: 'friend', code: arg };
  if (name === 'friends' && arg === 'add') return { name: 'friends', add: location.hash.split('/')[3] || '' };
  if (TABS[name]) return { name };
  return { name: 'library' };
}

function render() {
  const r = parseRoute();
  const key = r.name === 'title' ? 'title/' + r.id : r.name === 'friend' ? 'friend/' + r.code : r.name;
  if (currentKey && currentKey !== key) scrollPos[currentKey] = window.scrollY;
  const sub = r.name === 'title' || r.name === 'stats' || r.name === 'friend';
  if (sub) {
    if (currentKey !== key) cameFromTab = currentKey !== null && !currentKey.startsWith('title/');
  } else {
    lastTab = r.name;
  }
  currentKey = key;
  const token = ++renderToken;

  const activeTab = sub ? lastTab : r.name;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === activeTab));
  backBtn.hidden = !sub;
  titleEl.textContent = r.name === 'title' ? '' : r.name === 'stats' ? 'Your stats' : r.name === 'friend' ? '' : TABS[r.name];

  if (r.name === 'title') { viewTitle(r.id, token); window.scrollTo(0, 0); return; }
  if (r.name === 'stats') { viewStats(); window.scrollTo(0, 0); return; }
  if (r.name === 'friend') { viewFriendPage(r.code); window.scrollTo(0, 0); return; }
  ({ library: viewLibrary, rank: viewRank, discover: viewDiscover, friends: viewFriends, settings: viewSettings })[r.name](r);
  window.scrollTo(0, scrollPos[key] || 0);
}

backBtn.addEventListener('click', () => {
  if (cameFromTab) history.back();
  else location.hash = '#/' + lastTab;
});
window.addEventListener('hashchange', render);

function keyNeeded() {
  return `<div class="empty"><p>To search and see IMDb ratings, add your free OMDb API key.</p><a class="btn" href="#/settings">Open Settings</a></div>`;
}

/* ---------------- library ---------------- */

let libFilter = 'all';
let libSort = 'added';
let libGenre = '';
let libMode = (() => { try { return localStorage.getItem('anilog.libmode') === 'manga' ? 'manga' : 'anime'; } catch { return 'anime'; } })();
const yearOf = i => { const m = /\d{4}/.exec(i.year || ''); return m ? Number(m[0]) : null; };
const genresOf = id => { const c = alCacheGet(id); return (c && c.m && c.m.genres) || []; };

function sortItems(list, how) {
  const byNull = (a, b, f) => {
    const x = f(a), y = f(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x;
  };
  const l = list.slice();
  if (how === 'mine') l.sort((a, b) => byNull(a, b, i => i.myRating) || b.addedAt - a.addedAt);
  else if (how === 'imdb') l.sort((a, b) => byNull(a, b, i => num(i.imdbRating)) || b.addedAt - a.addedAt);
  else if (how === 'title') l.sort((a, b) => a.title.localeCompare(b.title));
  else if (how === 'year') l.sort((a, b) => byNull(a, b, yearOf) || a.title.localeCompare(b.title));
  else l.sort((a, b) => b.addedAt - a.addedAt);
  return l;
}

function itemRow(i, extra = '') {
  return `<a class="row" href="#/title/${i.id}">
    ${posterHTML(i.poster, '', i.title)}
    <div class="meta">
      <div class="name">${esc(i.title)}</div>
      <div class="sub">${esc([i.year, STATUS_LABEL[i.status]].filter(Boolean).join(' · '))}</div>
      <div class="scores"><span class="lbl">IMDb</span>${pill(num(i.imdbRating))}<span class="lbl">You</span><span class="mine">${i.myRating ?? '–'}</span></div>
    </div>
    ${extra}<span class="chev">›</span>
  </a>`;
}

function viewLibrary() {
  const manga = libMode === 'manga';
  if (manga) loadChapData();
  const everything = Object.values(state.items);
  const items = everything.filter(i => isManga(i) === manga);
  const counts = { all: items.length, watching: 0, watched: 0, plan: 0 };
  items.forEach(i => counts[i.status]++);
  const filters = manga ? [['all', 'All'], ['watching', 'Reading'], ['watched', 'Read'], ['plan', 'Plan']] : [['all', 'All'], ['watching', 'Watching'], ['watched', 'Watched'], ['plan', 'Plan']];
  // [key, menu text, short text shown on the picker]
  const sorts = [['added', 'Recently added', 'Recent'], ['mine', 'My rating', 'My rating'], ['imdb', manga ? 'Score' : 'IMDb rating', manga ? 'Score' : 'IMDb'], ['title', 'Title', 'A–Z'], ['year', 'Year', 'Year']];
  const genres = [...new Set(items.flatMap(i => genresOf(i.id)))].sort();
  if (libGenre && !genres.includes(libGenre)) libGenre = '';

  view.innerHTML = `${searchBarHTML()}<div id="libbody"></div>`;
  for (const f of state.friends) loadFriend(f.code);
  const body = $('#libbody');
  mountSearch();
  if (!everything.length) {
    body.innerHTML = `<div class="empty"><p>Your library is empty. Search for an anime above to add it, or import your list in Settings.</p></div>`;
    return;
  }
  body.innerHTML = `
    <div class="libtop"><div class="libmode modesw"><button type="button" data-mode="anime" class="${manga ? '' : 'on'}">Anime</button><button type="button" data-mode="manga" class="${manga ? 'on' : ''}">Manga</button></div>
      <span class="picks">
        ${genres.length ? `<label class="lpick"><span>${esc(libGenre || 'Genre')}</span><select id="libgenre" aria-label="Genre"><option value="" data-s="Genre">All genres</option>${genres.map(g => `<option ${g === libGenre ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></label>` : ''}
        <label class="lpick"><span>${esc((sorts.find(([k]) => k === libSort) || sorts[0])[2])}</span><select id="libsort" aria-label="Sort">${sorts.map(([k, l, sh]) => `<option value="${k}" data-s="${sh}" ${k === libSort ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      </span></div>
    ${manga ? mangaStrip() : `${statsStrip()}<div id="dupslot">${dupLine()}</div>
    <div id="upnext"></div>`}
    <div class="seg">${filters.map(([k, l]) => `<button type="button" data-filter="${k}" class="${k === libFilter ? 'on' : ''}">${l} <span class="count">${counts[k]}</span></button>`).join('')}</div>
    <div id="libgrid"></div>`;

  const dupSlot = $('#dupslot');
  if (dupSlot) { dupSlot.addEventListener('click', e => { if (e.target.closest('#dupopen')) openDuplicates(); }); setTimeout(dupFill, 2500); }
  const drawGrid = () => {
    let list = libFilter === 'all' ? items : items.filter(i => i.status === libFilter);
    if (libGenre) list = list.filter(i => genresOf(i.id).includes(libGenre));
    list = sortItems(list, libSort);
    $('#libgrid').innerHTML = list.length ? `<div class="grid">${list.map(i => tileHTML(`#/title/${i.id}`, {
      poster: i.poster, title: i.title,
      sub: [libSort === 'year' ? i.year : libFilter === 'all' ? stLabel(i) : i.year,
        isManga(i) && i.status === 'watching' && i.ch ? (chTotalOf(i) ? `${Math.max(0, chTotalOf(i) - i.ch)} left` : `Ch ${i.ch}`) : ''].filter(Boolean).join(' · '),
      tl: num(i.imdbRating) != null ? `<span class="pill ${rClass(num(i.imdbRating))}">${fmt(num(i.imdbRating))}</span>` : '',
      tr: i.myRating != null ? `<span class="you">★ ${i.myRating}</span>` : '',
    })).join('')}</div>` : `<div class="empty"><p>${libGenre ? 'Nothing matches.' : manga && !items.length ? 'No manga yet. Search above to add some.' : 'Nothing in this list yet.'}</p></div>`;
  };
  drawGrid();
  body.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.mode === libMode) return;
    libMode = b.dataset.mode;
    try { localStorage.setItem('anilog.libmode', libMode); } catch {}
    libFilter = 'all'; libGenre = '';
    search.seq++; search.q = ''; search.results = []; search.more = false; search.loading = false; search.error = '';
    viewLibrary();
  }));
  drawUpNext();
  const airing = manga ? [] : items.filter(i => i.status === 'watching' && i.type === 'series');
  if (airing.length) loadAiring(airing).then(() => { if (parseRoute().name === 'library') drawUpNext(); });

  body.querySelectorAll('[data-filter]').forEach(b => b.addEventListener('click', () => {
    libFilter = b.dataset.filter;
    body.querySelectorAll('[data-filter]').forEach(x => x.classList.toggle('on', x === b));
    drawGrid();
  }));
  // Compact pickers: the visible text follows the menu's choice.
  body.querySelectorAll('.lpick select').forEach(sel => sel.addEventListener('change', () => { const o = sel.selectedOptions[0]; sel.previousElementSibling.textContent = o.dataset.s || o.text; }));
  $('#libsort').addEventListener('change', e => { libSort = e.target.value; drawGrid(); });
  const gs = $('#libgenre');
  if (gs) gs.addEventListener('change', e => { libGenre = e.target.value; drawGrid(); });
}

/* ---------------- ranking ---------------- */

const GRIP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14M5 12h14M5 16h14"/></svg>';

function viewRank() {
  const ids = state.rank;
  if (!ids.length) {
    view.innerHTML = `<div class="empty"><p>Mark titles as <strong>Watched</strong> and they’ll show up here so you can rank them.</p><a class="btn" href="#/library">Go to Library</a></div>`;
    return;
  }
  view.innerHTML = `
    <div class="toolbar"><span class="sub">Hold a show and drag to reorder</span><button type="button" class="btn ghost small" id="sortrank">Sort by my rating</button></div>
    <div class="list rank" id="ranklist">${ids.map((id, n) => {
      const i = state.items[id];
      return `<div class="row rrow" data-id="${id}">
        <span class="rnum">${n + 1}</span>
        ${posterHTML(i.poster, '', i.title)}
        <a class="meta" href="#/title/${id}">
          <div class="name">${esc(i.title)}</div>
          <div class="scores"><span class="lbl">IMDb</span>${pill(num(i.imdbRating))}<span class="lbl">You</span><span class="mine">${i.myRating ?? '–'}</span></div>
        </a>
        <span class="handle" role="button" aria-label="Drag to reorder">${GRIP}</span>
      </div>`;
    }).join('')}</div>`;

  confirmTap($('#sortrank'), 'Tap again to re-sort', () => {
    const pos = new Map(state.rank.map((id, i) => [id, i]));
    state.rank.sort((a, b) => {
      const x = state.items[a].myRating, y = state.items[b].myRating;
      if (x == null && y == null) return pos.get(a) - pos.get(b);
      if (x == null) return 1;
      if (y == null) return -1;
      return y - x || pos.get(a) - pos.get(b);
    });
    save();
    viewRank();
    toast('Sorted by your rating');
  });
  enableDrag($('#ranklist'));
}

function enableDrag(list) {
  // Start dragging a row; returns move(y) and end() for whichever input drives it.
  const begin = (row, clientY) => {
    const rows = [...list.children];
    const from = rows.indexOf(row);
    const h = row.getBoundingClientRect().height;
    const startY = clientY + window.scrollY;
    const topEdge = document.getElementById('topbar').getBoundingClientRect().bottom + 60;
    const bottomEdge = () => window.innerHeight - document.getElementById('tabs').offsetHeight - 60;
    let lastY = clientY, to = from, raf = 0, done = false;
    row.classList.add('dragging');
    document.body.classList.add('dragging-active');
    const update = () => {
      const dy = lastY + window.scrollY - startY;
      row.style.transform = `translateY(${dy}px) scale(1.02)`;
      to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      rows.forEach((r, i) => {
        if (r === row) return;
        let shift = 0;
        if (from < to && i > from && i <= to) shift = -h;
        else if (from > to && i >= to && i < from) shift = h;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const autoscroll = () => {
      let v = 0;
      if (lastY < topEdge) v = -Math.min(14, (topEdge - lastY) / 4 + 2);
      else if (lastY > bottomEdge()) v = Math.min(14, (lastY - bottomEdge()) / 4 + 2);
      if (v) {
        const before = window.scrollY;
        window.scrollBy(0, v);
        if (window.scrollY !== before) update();
      }
      raf = requestAnimationFrame(autoscroll);
    };
    raf = requestAnimationFrame(autoscroll);
    update();
    return {
      move(y) { lastY = y; update(); },
      end() {
        if (done) return;
        done = true;
        cancelAnimationFrame(raf);
        document.body.classList.remove('dragging-active');
        if (to !== from) {
          const ids = rows.map(r => r.dataset.id);
          const [moved] = ids.splice(from, 1);
          ids.splice(to, 0, moved);
          state.rank = ids;
          save();
        }
        const y = window.scrollY;
        viewRank();
        window.scrollTo(0, y);
      },
    };
  };

  // A tap right after a drag would open the show; swallow it.
  let quietUntil = 0;
  list.addEventListener('click', e => { if (Date.now() < quietUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
  list.addEventListener('contextmenu', e => e.preventDefault());

  // Touch: the ≡ handle drags at once; anywhere else on a row, press and hold first.
  let drag = null, hold = 0, holdAt = null;
  const HOLD_MS = 300;
  const stopHold = () => { clearTimeout(hold); hold = 0; holdAt = null; };
  list.addEventListener('touchstart', e => {
    if (e.touches.length !== 1 || drag) return;
    const t = e.touches[0];
    const row = e.target.closest('.rrow');
    if (!row) return;
    if (e.target.closest('.handle')) {
      if (e.cancelable) e.preventDefault();
      drag = begin(row, t.clientY);
      return;
    }
    holdAt = { x: t.clientX, y: t.clientY, row };
    hold = setTimeout(() => {
      hold = 0;
      if (!holdAt) return;
      drag = begin(holdAt.row, holdAt.y);
      if (navigator.vibrate) navigator.vibrate(10);
    }, HOLD_MS);
  }, { passive: false });
  list.addEventListener('touchmove', e => {
    const t = e.touches[0];
    if (drag) { if (e.cancelable) e.preventDefault(); drag.move(t.clientY); return; }
    // Finger moved before the hold finished: it's a scroll, not a drag.
    if (holdAt && Math.hypot(t.clientX - holdAt.x, t.clientY - holdAt.y) > 10) stopHold();
  }, { passive: false });
  const touchEnd = () => {
    stopHold();
    if (drag) { drag.end(); drag = null; quietUntil = Date.now() + 400; }
  };
  list.addEventListener('touchend', touchEnd);
  list.addEventListener('touchcancel', touchEnd);

  // Mouse and pen: drag by the handle.
  list.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return;
    const handle = e.target.closest('.handle');
    if (!handle || e.button !== 0) return;
    e.preventDefault();
    const d = begin(handle.closest('.rrow'), e.clientY);
    try { handle.setPointerCapture(e.pointerId); } catch {}
    const move = ev => d.move(ev.clientY);
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      d.end();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  });
}

/* ---------------- search ---------------- */

const search = { q: '', type: '', results: [], total: 0, page: 0, error: '', loading: false, seq: 0 };
let pendingQuery = null;

function searchBarHTML() {
  const types = [['', 'All'], ['series', 'Series'], ['movie', 'Movies']];
  return `
    <div class="searchbar"><input id="q" type="search" placeholder="${libMode === 'manga' ? 'Search manga, e.g. Berserk' : 'Search anime, e.g. Frieren'}" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="${esc(search.q)}"><button type="button" id="qclear" class="qclear" aria-label="Clear search"${search.q ? '' : ' hidden'}>&times;</button></div>
    <div id="searchpane"><div class="seg" id="stype"${libMode === 'manga' ? ' style="display:none"' : ''}>${types.map(([k, l]) => `<button type="button" data-type="${k}" class="${k === search.type ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="sres"></div></div>`;
}
// While there's text in the bar, results replace the library; empty bar = library.
function syncSearchPane() {
  const q = $('#q'), pane = $('#searchpane'), body = $('#libbody');
  if (!q || !pane) return;
  const searching = q.value.trim().length > 0;
  const focusedEmpty = !searching && document.activeElement === q && recentSearches().length;
  pane.hidden = !searching && !focusedEmpty;
  $('#stype').hidden = !searching;
  if (body) body.hidden = searching;
}
function mountSearch() {
  const q = $('#q');
  const clear = $('#qclear');
  let timer;
  clear.addEventListener('click', () => {
    clearTimeout(timer);
    q.value = '';
    clear.hidden = true;
    runSearch('', 1);
    syncSearchPane();
  });
  q.addEventListener('input', () => {
    clear.hidden = !q.value;
    clearTimeout(timer);
    syncSearchPane();
    timer = setTimeout(() => runSearch(q.value, 1), 400);
  });
  q.addEventListener('focus', syncSearchPane);
  // Delay so a tap on a recent search lands before the list hides.
  q.addEventListener('blur', () => setTimeout(syncSearchPane, 250));
  q.addEventListener('keydown', e => {
    if (e.key === 'Enter') { clearTimeout(timer); rememberSearch(q.value); runSearch(q.value, 1); q.blur(); }
  });
  view.querySelectorAll('[data-type]').forEach(b => b.addEventListener('click', () => {
    search.type = b.dataset.type;
    view.querySelectorAll('[data-type]').forEach(x => x.classList.toggle('on', x === b));
    clearTimeout(timer);
    runSearch(q.value, 1);
  }));
  renderResults();
  syncSearchPane();
  if (pendingQuery) { const pq = pendingQuery; pendingQuery = null; q.value = pq; clear.hidden = false; syncSearchPane(); runSearch(pq, 1); }
}

async function runSearch(raw, page) {
  const q = raw.trim();
  const seq = ++search.seq;
  if (page === 1) { search.q = q; search.results = []; search.more = false; search.page = 0; }
  search.error = '';
  if (q.length < 2) { search.loading = false; renderResults(); return; }
  search.loading = true;
  renderResults();
  try {
    const data = libMode === 'manga'
      ? await al(`query($s: String, $p: Int) { Page(page: $p, perPage: 24) { pageInfo { hasNextPage } media(search: $s, type: MANGA, isAdult: false, format_in: [MANGA, ONE_SHOT], sort: [SEARCH_MATCH, POPULARITY_DESC]) { id format title { romaji english } averageScore startDate { year } coverImage { large } } } }`, { s: q, p: page })
      : await animeSearch(q, page);
    if (seq !== search.seq) return;
    const seen = new Set(search.results.map(m => m.id));
    for (const m of data.Page.media) if (!seen.has(m.id)) { seen.add(m.id); search.results.push(m); }
    search.more = !!data.Page.pageInfo.hasNextPage;
    search.page = page;
  } catch (err) {
    if (seq !== search.seq) return;
    search.error = err.message;
  }
  search.loading = false;
  renderResults();
}

function animeSearch(q, page) {
  {
    // AniList only lists anime, so nothing else can show up here.
    const fmt = search.type === 'movie' ? '[MOVIE]' : search.type === 'series' ? '[TV, TV_SHORT, ONA, OVA]' : '[TV, TV_SHORT, ONA, OVA, MOVIE, SPECIAL]';
    return al(`query($s: String, $p: Int) { Page(page: $p, perPage: 24) { pageInfo { hasNextPage } media(search: $s, type: ANIME, isAdult: false, format_in: ${fmt}, sort: [SEARCH_MATCH, POPULARITY_DESC]) { ${AL_FIELDS} } } }`, { s: q, p: page });
  }
}

// Recent searches, kept on this device only.
const RECENT_KEY = 'anilog.recent';
const recentSearches = () => { try { const r = JSON.parse(localStorage.getItem(RECENT_KEY)); return Array.isArray(r) ? r.filter(x => typeof x === 'string').slice(0, 8) : []; } catch { return []; } };
function rememberSearch(q) {
  q = String(q || '').trim();
  if (q.length < 2) return;
  const list = [q, ...recentSearches().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 8);
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {}
}

function libraryMatch(m) {
  let tt = null;
  try { tt = localStorage.getItem(CACHE_PREFIX + 'almap2.' + m.id); } catch {}
  if (tt && state.items[tt]) return state.items[tt];
  const names = [normTitle(m.title && m.title.english), normTitle(m.title && m.title.romaji)].filter(Boolean);
  return Object.values(state.items).find(i => !isManga(i) && names.includes(normTitle(i.title))) || null;
}
function mgTile(m) {
  const sc = m.averageScore ? m.averageScore / 10 : null, id = 'mg' + m.id, lib = state.items[id];
  return tileHTML('#/title/' + id, { poster: m.coverImage && m.coverImage.large, title: alName(m),
    sub: [m.startDate && m.startDate.year, m.format === 'ONE_SHOT' ? 'One-shot' : 'Manga'].filter(Boolean).join(' · '),
    tl: sc ? pill(sc) : '', tr: lib ? `<span class="you">${stLabel(lib)}</span>` : '' });
}
function renderResults() {
  const box = $('#sres');
  if (!box) return;
  const s = search;
  let html = '';
  if (s.error) html += `<div class="notice err">${esc(s.error)}</div>`;
  if (s.results.length) {
    html += `<div class="grid">${s.results.map(m => {
      if (libMode === 'manga') return mgTile(m);
      const lib = libraryMatch(m);
      const fmtLabel = m.format === 'MOVIE' ? 'Movie' : m.format === 'SPECIAL' ? 'Special' : m.format === 'OVA' ? 'OVA' : 'Series';
      return alTile(m, [m.seasonYear, fmtLabel].filter(Boolean).join(' · '), { hide: false, tr: lib ? `<span class="you">${STATUS_LABEL[lib.status]}</span>` : '' });
    }).join('')}</div>`;
    if (s.more) {
      html += `<div class="more"><button type="button" class="btn ghost" id="loadmore" ${s.loading ? 'disabled' : ''}>${s.loading ? 'Loading…' : 'Load more'}</button></div>`;
    }
  } else if (s.loading) {
    html += `<div class="loading">Searching…</div>`;
  } else if (s.q.length >= 2 && !s.error && s.page) {
    html += `<div class="empty"><p>No anime found for “${esc(s.q)}”. Try the English or Japanese title.</p></div>`;
  } else if (!s.q) {
    const recent = recentSearches();
    html += recent.length
      ? `<div class="recent"><div class="recenthead"><span class="lbl">Recent</span><button type="button" class="link" id="clearrecent">Clear</button></div>
         <div class="chips flush">${recent.map(r => `<button type="button" data-recent="${esc(r)}">${esc(r)}</button>`).join('')}</div></div>`
      : '';
  }
  box.innerHTML = html;
  box.querySelectorAll('[data-recent]').forEach(b => b.addEventListener('click', () => {
    const q = $('#q'), qc = $('#qclear');
    if (q) q.value = b.dataset.recent;
    if (qc) qc.hidden = false;
    rememberSearch(b.dataset.recent);
    syncSearchPane();
    runSearch(b.dataset.recent, 1);
  }));
  const cr = $('#clearrecent');
  if (cr) cr.addEventListener('click', () => { try { localStorage.removeItem(RECENT_KEY); } catch {} renderResults(); });
  box.querySelectorAll('[data-q]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); rememberSearch(search.q); openAniList(a); }));
  const more = $('#loadmore');
  if (more) more.addEventListener('click', () => runSearch(s.q, s.page + 1));
}

/* ---------------- title detail ---------------- */

let detail = null;

function snapshotFrom(d) {
  return {
    title: d.Title || '',
    year: d.Year && d.Year !== 'N/A' ? d.Year : '',
    poster: cleanPoster(d.Poster),
    type: d.Type === 'movie' || d.Type === 'manga' ? d.Type : 'series',
    imdbRating: d.imdbRating || 'N/A',
    ...(d.Type === 'manga' && d.chapters ? { chTotal: d.chapters } : {}),
  };
}

function refreshSnapshot(id, d) {
  const it = state.items[id];
  if (!it) return;
  Object.assign(it, snapshotFrom(d));
  save();
}

// Returns the library item, creating it if needed. `created` tells the caller it is new.
function ensureItem(id, status) {
  if (state.items[id]) return { it: state.items[id], created: false };
  if (!detail || detail.id !== id || !detail.d) return { it: null, created: false };
  const it = { id, ...snapshotFrom(detail.d), status, myRating: null, addedAt: Date.now(), eps: {} };
  state.items[id] = it;
  return { it, created: true };
}

function setStatus(id, status) {
  const { it, created } = ensureItem(id, status);
  if (!it) return;
  const was = created ? null : it.status;
  it.status = status;
  if (status === 'watched' && was !== 'watched') { placeInRank(id); if (!created || it.type === 'movie') it.watchedAt = Date.now(); }
  syncRank(state);
  save();
  if (created) toast(`Added to ${stLabel(it, status)}`);
}

function setRating(id, n) {
  const { it, created } = ensureItem(id, 'watched');
  if (!it) return;
  it.myRating = it.myRating === n && !created ? null : n;
  if (created) placeInRank(id);
  syncRank(state);
  save();
  if (created) toast('Added to Watched');
}

function removeItem(id) {
  const item = state.items[id];
  if (!item) return;
  const copy = JSON.parse(JSON.stringify(item));
  const rankIdx = state.rank.indexOf(id);
  delete state.items[id];
  syncRank(state);
  save();
  toast('Removed from library', { label: 'Undo', run: () => {
    if (state.items[id]) return;
    copy.updatedAt = Date.now(); // newer than the deletion, so sync keeps it
    state.items[id] = copy;
    if (rankIdx >= 0 && copy.status === 'watched') {
      state.rank = state.rank.filter(x => x !== id);
      state.rank.splice(Math.min(rankIdx, state.rank.length), 0, id);
    }
    syncRank(state);
    save();
    const r = parseRoute();
    if (r.name === 'title' && r.id === id) { drawControls(); drawEpisodes(); } else render();
    toast('Restored');
  } });
}

async function loadAniTitle(id) {
  const cached = cacheRead(id);
  if (cached && Date.now() - cached.t < AL_TTL) return cached;
  const data = await al(`query($id: Int) { Media(id: $id, type: ANIME) { id format episodes duration seasonYear startDate { year } endDate { year } status
    title { english romaji } description(asHtml: false) genres averageScore coverImage { large } } }`, { id: Number(id.slice(2)) });
  const m = data.Media;
  const y1 = (m.startDate && m.startDate.year) || m.seasonYear, y2 = m.endDate && m.endDate.year;
  const movie = m.format === 'MOVIE';
  const plot = String(m.description || '').replace(/<[^>]*>/g, ' ').replace(/\(Source:[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
  const d = {
    Title: (m.title && (m.title.english || m.title.romaji)) || 'Untitled', Type: movie ? 'movie' : 'series',
    Year: y1 ? (y2 && y2 !== y1 ? `${y1}–${y2}` : m.status === 'RELEASING' ? `${y1}–` : String(y1)) : '',
    Poster: (m.coverImage && m.coverImage.large) || 'N/A', imdbRating: 'N/A', imdbVotes: 'N/A',
    Genre: (m.genres || []).join(', '), Runtime: m.duration ? `${m.duration} min` : 'N/A', Plot: plot.length > 600 ? plot.slice(0, 597) + '…' : plot || 'N/A',
    totalSeasons: '1', anilist: true, alScore: m.averageScore ? m.averageScore / 10 : null,
  };
  const n = movie ? 0 : Math.min(m.episodes || 0, 500);
  const e = { t: Date.now(), d, s: { 1: Array.from({ length: n }, (_, i) => ({ e: i + 1, t: `Episode ${i + 1}`, r: null, d: '' })) } };
  cacheWrite(id, e);
  return e;
}
async function viewTitle(id, token) {
  if (id.startsWith('al') || id.startsWith('mg')) return viewAniTitle(id, token);
  const cached = cacheRead(id);
  detail = { id, e: cached, d: cached ? cached.d : null, season: null, loadingSeasons: false, seasonErrors: [], error: '' };
  const lib = state.items[id];

  if (detail.d || lib) drawDetail();
  else view.innerHTML = '<div class="loading">Loading…</div>';

  if (!state.apiKey) {
    if (!detail.d && !lib) view.innerHTML = keyNeeded();
    return;
  }
  try {
    const e = await loadTitle(id);
    if (token !== renderToken) return;
    detail.e = e;
    detail.d = e.d;
    refreshSnapshot(id, e.d);
    if (e.d.Type === 'series') detail.loadingSeasons = true;
    drawDetail();
    if (e.d.Type === 'series') {
      const errors = await loadSeasons(id, e);
      if (token !== renderToken) return;
      detail.loadingSeasons = false;
      detail.seasonErrors = errors;
      drawEpisodes();
    }
  } catch (err) {
    if (token !== renderToken) return;
    detail.loadingSeasons = false;
    if (detail.d || state.items[id]) { detail.error = err.message; drawDetail(); }
    else view.innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
  }
}

async function loadMangaTitle(id) {
  const cached = cacheRead(id);
  if (cached && Date.now() - cached.t < AL_TTL) return cached;
  const data = await al(`query($id: Int) { Media(id: $id, type: MANGA) { id format chapters volumes status startDate { year } endDate { year }
    title { english romaji native } description(asHtml: false) genres averageScore coverImage { large } } }`, { id: Number(id.slice(2)) });
  const m = data.Media;
  const y1 = m.startDate && m.startDate.year, y2 = m.endDate && m.endDate.year;
  const plot = String(m.description || '').replace(/<[^>]*>/g, ' ').replace(/\(Source:[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
  const sc = m.averageScore ? m.averageScore / 10 : null;
  const d = {
    Title: (m.title && (m.title.english || m.title.romaji)) || 'Untitled', Type: 'manga', format: m.format || 'MANGA',
    Year: y1 ? (y2 && y2 !== y1 ? `${y1}–${y2}` : m.status === 'RELEASING' ? `${y1}–` : String(y1)) : '',
    Poster: (m.coverImage && m.coverImage.large) || 'N/A', imdbRating: sc ? sc.toFixed(1) : 'N/A', imdbVotes: 'N/A',
    Genre: (m.genres || []).join(', '), Runtime: 'N/A', Plot: plot.length > 600 ? plot.slice(0, 597) + '…' : plot || 'N/A',
    anilist: true, alScore: sc, chapters: m.chapters || 0, volumes: m.volumes || 0, status: m.status || '',
    native: (m.title && m.title.native) || '',
  };
  const e = { t: Date.now(), d, s: {} };
  cacheWrite(id, e);
  return e;
}

async function viewAniTitle(id, token) {
  const cached = cacheRead(id);
  detail = { id, e: cached, d: cached ? cached.d : null, season: null, loadingSeasons: false, seasonErrors: [], error: '' };
  if (detail.d || state.items[id]) { drawDetail(); drawEpisodes(); }
  else view.innerHTML = '<div class="loading">Loading…</div>';
  try {
    const e = await (id.startsWith('mg') ? loadMangaTitle(id) : loadAniTitle(id));
    if (token !== renderToken) return;
    detail.e = e; detail.d = e.d;
    refreshSnapshot(id, e.d);
    drawDetail(); drawEpisodes();
  } catch (err) {
    if (token !== renderToken) return;
    if (detail.d || state.items[id]) { detail.error = err.message; drawDetail(); }
    else view.innerHTML = `<div class="notice err">${esc(err.message)}</div>`;
  }
}
function detailInfo() {
  const d = detail.d;
  if (d) {
    return {
      title: d.Title, year: d.Year, poster: cleanPoster(d.Poster), type: d.Type === 'movie' || d.Type === 'manga' ? d.Type : 'series',
      imdb: num(d.imdbRating), votes: d.imdbVotes, genre: d.Genre, runtime: d.Runtime, plot: d.Plot,
    };
  }
  const i = state.items[detail.id];
  return { title: i.title, year: i.year, poster: i.poster, type: i.type, imdb: num(i.imdbRating) };
}

function drawDetail() {
  const info = detailInfo();
  const ok = v => v && v !== 'N/A';
  view.innerHTML = `
    ${info.poster ? `<div class="backdrop" style="background-image:url('${esc(info.poster.replace(/['"()\\\s]/g, encodeURIComponent))}')"></div>` : `<div class="backdrop" style="--h:${hue(info.title)}"></div>`}
    <section class="hero">
      <div class="posterwrap">${posterHTML(info.poster, 'big', info.title)}<div id="notebubble"></div><div id="friendnotes"></div></div>
      <div class="hmeta">
        <h2>${esc(info.title)}</h2>
        <div class="native" id="native"></div>
        <div class="sub">${esc([info.year, info.type === 'movie' ? 'Movie' : info.type === 'manga' ? (detail.d && detail.d.format === 'ONE_SHOT' ? 'One-shot' : 'Manga') : 'Series', info.runtime].filter(ok).join(' · '))}</div>
        <div class="sub" id="facts"></div>
        <div class="sub airline" id="airline"></div>
        ${ok(info.genre) ? `<div class="sub">${esc(info.genre)}</div>` : ''}
        ${detail.d && detail.d.anilist ? `<div class="imdbbox">${pill(detail.d.alScore)}<div><div class="lbl">AniList score</div><div class="sub">${detail.d.Type === 'manga' ? esc([detail.d.chapters ? detail.d.chapters + ' chapters' : '', detail.d.volumes ? detail.d.volumes + ' volumes' : ''].filter(Boolean).join(' · ')) : 'Not on IMDb'}</div></div></div>` : `<div class="imdbbox">${pill(info.imdb)}<div><div class="lbl">IMDb rating</div>${ok(info.votes) ? `<div class="sub">${esc(info.votes)} votes</div>` : `<div class="sub">${info.imdb == null ? 'Not rated yet' : ''}</div>`}</div></div>`}
        <div class="hacts"><span id="trailerbtn"></span><span id="sendbtn"></span></div>
      </div>
    </section>
    <div id="trailer"></div>
    ${detail.error ? `<div class="notice err">${esc(detail.error)}${detail.d || state.items[detail.id] ? ' Showing saved info.' : ''}</div>` : ''}
    <section class="card" id="controls"></section>
    <section class="card" id="friendseen" hidden></section>
    ${ok(info.plot) ? `<section class="card plot"><p id="plottext">${esc(info.plot)}</p><button type="button" class="link plotmore" id="plotmore" hidden>More</button></section>` : ''}
    <section class="card" id="where" hidden></section>
    <section id="related" hidden></section>
    ${info.type === 'series' ? '<section id="eps"></section>' : ''}
    ${info.type === 'manga' ? '<section class="card" id="chap"></section>' : ''}
    <p class="foot">${detail.id.startsWith('mg') ? `<a href="https://anilist.co/manga/${detail.id.slice(2)}" target="_blank" rel="noopener">View on AniList</a>` : detail.id.startsWith('al') ? `<a href="https://anilist.co/anime/${detail.id.slice(2)}" target="_blank" rel="noopener">View on AniList</a>` : `<a href="https://www.imdb.com/title/${detail.id}/" target="_blank" rel="noopener">View on IMDb</a> · <button type="button" class="link wrongshow" id="wrongshow">Wrong show?</button>`}</p>`;

  if (info.type === 'manga') { const nv = $('#native'); if (nv && detail.d && detail.d.native) nv.textContent = detail.d.native; }
  else loadAniDetails(detail.id, info);
  drawAirLine(info);
  const ws = $('#wrongshow');
  if (ws) ws.addEventListener('click', () => openWrongShow(detail.id, info));
  const pt = $('#plottext'), pm = $('#plotmore');
  if (pt && pt.scrollHeight > pt.clientHeight + 4) {
    pm.hidden = false;
    pm.addEventListener('click', () => { const open = pt.classList.toggle('open'); pm.textContent = open ? 'Less' : 'More'; });
  }
  const controls = $('#controls');
  controls.addEventListener('click', e => {
    const id = detail.id;
    const s = e.target.closest('[data-status]');
    const r = e.target.closest('[data-rate]');
    if (s) { setStatus(id, s.dataset.status); drawControls(); }
    else if (r) { setRating(id, Number(r.dataset.rate)); drawControls(); }
  });
  drawControls();

  const eps = $('#eps');
  if (eps) {
    eps.addEventListener('click', onEpisodesClick);
    drawEpisodes();
  }
}

function drawControls() {
  const box = $('#controls');
  if (!box) return;
  const id = detail.id;
  const lib = state.items[id];
  const canAdd = !!(lib || detail.d);
  box.hidden = !canAdd;
  if (!canAdd) return;
  const mine = lib ? lib.myRating : null;
  const rankIdx = lib && lib.status === 'watched' ? state.rank.indexOf(id) : -1;
  box.innerHTML = `
    <div class="seg">${STATUSES.map(s => `<button type="button" data-status="${s.key}" class="${lib && lib.status === s.key ? 'on' : ''}">${(detail.d ? detail.d.Type === 'manga' : isManga(lib)) ? MANGA_LABEL[s.key] : s.label}</button>`).join('')}</div>
    <div class="ratehead"><span class="lbl">Your rating</span><span class="mine big">${mine ? mine + ' / 10' : 'Not rated'}</span></div>
    <div class="rate">${Array.from({ length: 10 }, (_, i) => i + 1).map(n =>
      `<button type="button" data-rate="${n}" class="${mine && n <= mine ? 'on' : ''} ${mine === n ? 'cur' : ''}" aria-label="Rate ${n}">${n}</button>`).join('')}</div>
    ${lib ? `<div class="ctl-foot"><span class="sub">${rankIdx >= 0 ? `Ranked #${rankIdx + 1} of ${state.rank.length}` : 'In your library'}</span><button type="button" class="link danger" id="remove">Remove</button></div>`
          : `<p class="sub" style="margin:12px 0 0">Pick a status or rating to add it to your library.</p>`}`;
  const rm = $('#remove');
  if (rm) confirmTap(rm, 'Tap again to remove', () => { removeItem(id); drawControls(); drawEpisodes(); });
  drawRecommend();
  drawFriendsSeen();
  drawNote();
  drawChapters();
}

// Count chapters per day so manga gets its own stats. Going back down takes them off today.
const isoDay = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function logChapters(it, delta) {
  if (!delta) return;
  const k = isoDay();
  it.chd = it.chd || {};
  it.chd[k] = Math.max(0, (it.chd[k] || 0) + delta);
  if (!it.chd[k]) delete it.chd[k];
  if (!Object.keys(it.chd).length) delete it.chd;
}

function computeMangaStats(s = state) {
  loadChapData();
  const now = new Date();
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const weekK = isoDay(mon), monthK = isoDay(new Date(now.getFullYear(), now.getMonth(), 1)), yearK = isoDay(new Date(now.getFullYear(), 0, 1));
  const out = { week: 0, month: 0, year: 0, total: 0, streak: 0, best: 0, reading: [], any: false };
  const days = new Set();
  const mangas = Object.values(s.items).filter(isManga);
  out.any = mangas.length > 0;
  for (const it of mangas) {
    out.total += it.ch || 0;
    for (const [k, v] of Object.entries(it.chd || {})) {
      days.add(k);
      if (k >= yearK) out.year += v;
      if (k >= monthK) out.month += v;
      if (k >= weekK) out.week += v;
    }
  }
  // Streak: days in a row with a chapter read, counting back from today (or yesterday).
  let t = Date.now(), cur = 0;
  if (!days.has(isoDay(t))) t -= 864e5;
  while (days.has(isoDay(t))) { cur++; t -= 864e5; }
  let best = 0, run = 0, prev = null;
  for (const k of [...days].sort()) {
    const d = new Date(k + 'T12:00:00').getTime();
    run = prev != null && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
    best = Math.max(best, run); prev = d;
  }
  out.streak = cur; out.best = best;
  out.reading = mangas.filter(i => i.status === 'watching').map(it => {
    const c = cacheRead(it.id), total = chTotalOf(it) || (c && c.d && c.d.chapters) || 0;
    return { it, ch: it.ch || 0, total };
  }).sort((a, b) => (b.it.updatedAt || 0) - (a.it.updatedAt || 0));
  return out;
}

function mangaStrip() {
  const m = computeMangaStats();
  if (!m.any) return '';
  return `<a class="statstrip" href="#/stats">
    <span><strong>${m.week}</strong> ch this week</span>
    <span class="dotsep"></span>
    <span><strong>${m.streak}</strong>-day streak</span>
    <span class="chev">›</span></a>`;
}

// Manga: one stepper for chapters read, instead of an episode list.
function drawChapters() {
  const box = $('#chap');
  if (!box || !detail) return;
  const it = state.items[detail.id], d = detail.d || {};
  loadChapData();
  const own = !d.chapters, total = d.chapters || mangaLatest(detail.id, it), ch = (it && it.ch) || 0;
  const auto = own && autoCh(detail.id) && total === autoCh(detail.id);
  const weekly = own && !auto && it && Number.isInteger(it.chDay) && it.chMax;
  const left = total ? Math.max(0, total - ch) : 0;
  box.innerHTML = `<div class="chaprow"><div><div class="lbl">Chapters read</div>
      <div class="sub">${total ? `of ${total}${own ? ' <button type="button" class="link chset" id="chset">edit</button>' : ''} · ${left ? `${left} left` : 'all caught up'}${weekly ? `<br>+1 every ${WEEKDAYS[it.chDay]}` : auto ? '<br>Updates by itself' : ''}` : `Still coming out · <button type="button" class="link chset" id="chset">Set latest chapter</button>`}</div></div>
    <div class="stepper"><button type="button" data-ch="-1" aria-label="One chapter less">−</button><input id="chin" type="number" inputmode="numeric" min="0" value="${ch}" aria-label="Chapters read"><button type="button" data-ch="1" aria-label="One chapter more">+</button></div></div>
    ${total ? `<div class="chbar"><span style="width:${Math.min(100, ch / total * 100).toFixed(1)}%"></span></div>` : ''}`;
  const setCh = n => {
    n = Math.max(0, Math.round(n) || 0);
    if (total) n = Math.min(n, total);
    const { it, created } = ensureItem(detail.id, 'watching');
    if (!it) return;
    logChapters(it, n - (it.ch || 0));
    if (n) it.ch = n; else delete it.ch;
    if (it.status === 'plan' && n > 0) it.status = 'watching';
    save();
    drawControls();
    if (created) toast('Added to Reading');
    else if (total && n >= total && it.status !== 'watched') toast('All caught up', { label: 'Mark as read', run: () => { setStatus(detail.id, 'watched'); drawControls(); } });
  };
  box.querySelectorAll('[data-ch]').forEach(b => b.addEventListener('click', () => setCh(((state.items[detail.id] || {}).ch || 0) + Number(b.dataset.ch))));
  const cs = $('#chset');
  if (cs) cs.addEventListener('click', () => {
    if (box.querySelector('.chedit')) return;
    const day = it && Number.isInteger(it.chDay) ? it.chDay : -1;
    box.querySelector('.chaprow').insertAdjacentHTML('afterend', `<div class="chedit">Latest chapter <input id="chmax" type="number" inputmode="numeric" min="1" value="${mangaLatest(detail.id, it) || ''}" placeholder="e.g. 380">
      <select id="chday" aria-label="New chapters come out"><option value="-1">Not weekly</option>${WEEKDAYS.map((w, i) => `<option value="${i}" ${i === day ? 'selected' : ''}>Every ${w}</option>`).join('')}</select>
      <button type="button" class="link" id="chok">Done</button></div>`);
    const mi = $('#chmax');
    mi.focus();
    $('#chok').addEventListener('click', () => {
      const v = Math.round(Number(mi.value)) || 0, dd = Number($('#chday').value);
      const { it: item } = ensureItem(detail.id, 'watching');
      if (item) {
        if (v > 0) { item.chMax = Math.min(v, 99999); item.chAt = Date.now(); } else { delete item.chMax; delete item.chAt; }
        if (v > 0 && dd >= 0) item.chDay = dd; else delete item.chDay;
        save();
      }
      drawChapters();
    });
    mi.addEventListener('keydown', e => { if (e.key === 'Enter') $('#chok').click(); });
  });
  const inp = $('#chin');
  inp.addEventListener('change', () => setCh(Number(inp.value)));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); });
}

// A little floating note on the poster, like Instagram notes. Only for shows you've started.
function drawNote(editing = false) {
  const box = $('#notebubble');
  if (!box || !detail) return;
  const it = state.items[detail.id];
  if (!it || (it.status === 'plan' && !it.note)) { box.innerHTML = ''; return; }
  if (editing) {
    box.innerHTML = `<div class="note editing"><input id="noteinput" maxlength="${NOTE_MAX}" placeholder="Thoughts?" value="${esc(it.note || '')}" enterkeyhint="done" autocomplete="off"></div>`;
    const inp = $('#noteinput');
    inp.focus();
    inp.setSelectionRange(inp.value.length, inp.value.length);
    let done = false;
    const finish = () => {
      if (done) return; done = true;
      const v = inp.value.trim().slice(0, NOTE_MAX);
      if (v !== (it.note || '')) { if (v) it.note = v; else delete it.note; save(); }
      drawNote();
    };
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') inp.blur(); if (e.key === 'Escape') { inp.value = it.note || ''; inp.blur(); } });
    inp.addEventListener('blur', finish);
    return;
  }
  const likers = it.note ? noteLikers(it) : [];
  box.innerHTML = (it.note
    ? `<button type="button" class="note" aria-label="Edit note"><span>${esc(it.note)}</span></button>`
    : `<button type="button" class="note empty" aria-label="Add a note">+ Note</button>`)
    + (likers.length ? `<button type="button" class="nlikes" aria-label="Who liked your note">${HEART}${likers.length > 1 ? likers.length : ''}</button>` : '');
  box.querySelector('.note').addEventListener('click', () => drawNote(true));
  const nl = box.querySelector('.nlikes');
  if (nl) nl.addEventListener('click', () => toast(`${listNames(likers)} liked your note`));
}

// Hearts on notes. Yours live in your profile as [friend code, their show id, note fingerprint].
const HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>';
function noteKey(note) {
  let h = 5381;
  for (const ch of String(note)) h = (h * 33 + ch.codePointAt(0)) >>> 0;
  return h.toString(36);
}
const listNames = a => a.length <= 2 ? a.join(' and ') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`;
// Friends who hearted your current note on this item.
function noteLikers(it) {
  if (!syncCfg.profileId || !it.note) return [];
  const n = noteKey(it.note), out = [];
  for (const f of state.friends) {
    const p = friendProfile(f.code);
    if (p && Array.isArray(p.hearts) && p.hearts.some(h => h[0] === syncCfg.profileId && h[1] === it.id && h[2] === n)) out.push(p.name || f.name || 'A friend');
  }
  return out;
}
const heartedNote = (code, id, note) => { const h = state.hearts[code + ':' + id]; return !!(h && h.on && h.n === noteKey(note)); };

// Which friends have this show: matched by id, or by title when one of you has the AniList version.
function friendProfile(code) {
  const d = friendData.get(code);
  if (d && d.p) return d.p;
  try { return JSON.parse(localStorage.getItem(CACHE_PREFIX + 'friend.' + code)); } catch { return null; }
}
function drawFriendsSeen() {
  const box = $('#friendseen');
  if (!box || !detail) return;
  if (!state.friends.length) { box.hidden = true; return; }
  const id = detail.id, name = normTitle(detailInfo().title);
  const rows = [];
  let missingLib = 0;
  for (const f of state.friends) {
    loadFriend(f.code);
    const p = friendProfile(f.code);
    if (!p || !Array.isArray(p.lib)) { missingLib++; continue; }
    const hit = p.lib.find(e => e.id === id) || (name && p.lib.find(e => normTitle(e.title) === name));
    if (hit) rows.push({ f, p, hit });
  }
  drawFriendNotes(rows.filter(r => r.hit.note));
  const order = { watched: 0, watching: 1, plan: 2 };
  rows.sort((a, b) => order[a.hit.status] - order[b.hit.status] || (b.hit.rating || 0) - (a.hit.rating || 0));
  box.hidden = false;
  box.innerHTML = `<h3>Friends</h3>${rows.length ? `<div class="fseen">${rows.map(({ f, p, hit }) => `
      <div class="fseenrow"><div class="avatar sm" style="--h:${hue(f.code)}">${initials(p.name || f.name) || '?'}</div>
        <div class="name">${esc(p.name || f.name || 'Friend')}${hit.note ? `<span class="fnote">${esc(hit.note)}</span>` : ''}</div>
        <div class="fstatus">${STATUS_LABEL[hit.status]}${hit.rating ? ` <span class="you">★ ${hit.rating}</span>` : ''}</div></div>`).join('')}</div>`
    : `<p class="sub">${missingLib === state.friends.length ? 'Your friends’ lists show up here once they open the updated app.' : 'None of your friends have this one yet.'}</p>`}`;
}
// Friends' notes drift around the poster. Tap one to see who wrote it.
function drawFriendNotes(list) {
  const box = $('#friendnotes');
  if (!box) return;
  const shown = list.slice(0, 3);
  box.innerHTML = shown.map(({ f, p, hit }, i) => `
    <button type="button" class="fnbubble slot${i}${heartedNote(f.code, hit.id, hit.note) ? ' liked' : ''}" data-who="${esc(p.name || f.name || 'Friend')}" data-note="${esc(hit.note)}" data-code="${esc(f.code)}" data-id="${esc(hit.id)}">
      <span class="avatar xs" style="--h:${(hue(f.code) + i * 137) % 360}">${initials(p.name || f.name) || '?'}</span><span class="fntext">${esc(hit.note)}</span><span class="fnheart" role="button" aria-label="Like note">${HEART}</span>
    </button>`).join('');
  box.querySelectorAll('.fnbubble').forEach(b => b.addEventListener('click', e => {
    if (e.target.closest('.fnheart')) {
      const k = b.dataset.code + ':' + b.dataset.id;
      const on = !b.classList.contains('liked');
      state.hearts[k] = { on, t: Date.now(), n: noteKey(b.dataset.note) };
      b.classList.toggle('liked', on);
      save();
      if (on && !syncCfg.profileId) toast('Turn on GitHub sync so your friend sees it');
      return;
    }
    const open = b.classList.toggle('open');
    box.querySelectorAll('.fnbubble').forEach(o => { if (o !== b) o.classList.remove('open'); });
    b.querySelector('.fntext').textContent = open ? `${b.dataset.who}: ${b.dataset.note}` : b.dataset.note;
  }));
}
// Send a show to friends, Instagram-style: a paper plane in the header opens a sheet of faces.
const PLANE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
function drawRecommend() {
  const box = $('#sendbtn');
  if (!box) return;
  if (!state.friends.length) { box.innerHTML = ''; return; }
  const n = state.sent.filter(r => r.id === detail.id).length;
  box.innerHTML = `<button type="button" class="sendbtn${n ? ' sent' : ''}" aria-label="Send to a friend">${PLANE}</button>`;
  box.firstChild.addEventListener('click', openSendSheet);
}

function openSendSheet() {
  if (!syncCfg.token) return toast('Turn on GitHub sync in Settings to send shows to friends');
  const id = detail.id, info = detailInfo();
  const picked = new Set();
  const wasSent = code => state.sent.some(r => r.to === code && r.id === id);
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="Send to">
    <div class="grab"></div>
    <div class="sheethead">${posterHTML(info.poster, 'thumb', info.title)}<div><div class="lbl">Send</div><div class="sub">${esc(info.title)}</div></div></div>
    <div class="sendgrid">${state.friends.map(f => `
      <button type="button" class="sendto" data-to="${esc(f.code)}">
        <span class="avatar" style="--h:${hue(f.code)}">${initials(f.name) || '?'}<span class="tick">${CHECK}</span></span>
        <span class="nm">${esc(f.name || 'Friend')}</span><span class="st"></span>
      </button>`).join('')}</div>
    <button type="button" class="btn sendgo" disabled>Send</button>
  </div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('in'));
  const close = () => { sheet.classList.remove('in'); setTimeout(() => sheet.remove(), 220); };
  const go = sheet.querySelector('.sendgo');
  const paint = () => {
    sheet.querySelectorAll('.sendto').forEach(b => {
      const to = b.dataset.to, sent = wasSent(to);
      b.classList.toggle('on', picked.has(to) || sent);
      b.classList.toggle('done', sent);
      b.querySelector('.st').textContent = sent ? 'Sent · undo' : '';
    });
    go.disabled = !picked.size;
    go.textContent = picked.size > 1 ? `Send to ${picked.size}` : 'Send';
  };
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  sheet.querySelectorAll('.sendto').forEach(b => b.addEventListener('click', () => {
    const to = b.dataset.to;
    if (wasSent(to)) {
      state.sent = state.sent.filter(r => !(r.to === to && r.id === id));
      save(); drawRecommend();
    } else if (picked.has(to)) picked.delete(to); else picked.add(to);
    paint();
  }));
  go.addEventListener('click', () => {
    const at = Date.now();
    for (const to of picked) state.sent.push({ to, id, title: info.title, year: info.year || '', poster: info.poster || '', at });
    const names = [...picked].map(c => (state.friends.find(f => f.code === c) || {}).name || 'friend');
    save(); drawRecommend(); close();
    toast(`Sent to ${listNames(names)}`);
  });
  paint();
}

// "Wrong show?": the IMDb match is off. Pick the right one from AniList; taps and the
// library entry then go to that AniList page from now on.
function almapKeysFor(tt) {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(CACHE_PREFIX + 'almap2.') && localStorage.getItem(k) === tt) out.push(k);
    }
  } catch {}
  return out;
}

const FORMAT_LABEL = { TV: 'TV', TV_SHORT: 'TV short', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA', SPECIAL: 'Special', MUSIC: 'Music' };
function openWrongShow(tt, info) {
  const from = almapKeysFor(tt).map(k => Number(k.split('.').pop())).filter(Boolean);
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="Find the right show">
    <div class="grab"></div>
    <div class="lbl" style="margin-bottom:10px">Which show did you mean?</div>
    <div class="searchbar flush"><input type="search" id="wsq" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search" value="${esc(info.title)}"></div>
    <div class="wslist" id="wslist"><div class="loading">Searching…</div></div>
  </div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('in'));
  const close = () => { sheet.classList.remove('in'); setTimeout(() => sheet.remove(), 220); };
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  const list = sheet.querySelector('#wslist'), q = sheet.querySelector('#wsq');
  let seq = 0, timer = 0;
  const run = async () => {
    const my = ++seq, text = q.value.trim();
    if (!text && !from.length) { list.innerHTML = ''; return; }
    const F = 'id format seasonYear title { english romaji } coverImage { large }';
    let data;
    try {
      data = await al(`query($s: String, $ids: [Int]) { ${text ? `p: Page(perPage: 8) { media(search: $s, type: ANIME) { ${F} } }` : ''} ${from.length ? `f: Page(perPage: 5) { media(id_in: $ids, type: ANIME) { ${F} } }` : ''} }`,
        { s: text || null, ids: from.length ? from : null });
    } catch (err) { if (my === seq) list.innerHTML = `<p class="sub bad">${esc(err.message)}</p>`; return; }
    if (my !== seq) return;
    const seen = new Set();
    const ms = [...((data.f && data.f.media) || []), ...((data.p && data.p.media) || [])].filter(m => !seen.has(m.id) && seen.add(m.id));
    list.innerHTML = ms.length ? ms.map(m => `<button type="button" class="wsrow" data-al="${m.id}">${posterHTML(m.coverImage && m.coverImage.large, '', alName(m))}
      <span><span class="upttl">${esc(alName(m))}</span><span class="sub">${esc([m.seasonYear, FORMAT_LABEL[m.format] || ''].filter(Boolean).join(' · '))}</span></span></button>`).join('')
      : '<p class="sub">Nothing found. Try another name.</p>';
    list.querySelectorAll('[data-al]').forEach(b => b.addEventListener('click', () => { close(); fixWrongShow(tt, Number(b.dataset.al)); }));
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 300); });
  run();
}

async function fixWrongShow(tt, alId) {
  const nid = 'al' + alId;
  try {
    for (const k of almapKeysFor(tt)) localStorage.setItem(k, nid);
    localStorage.setItem(CACHE_PREFIX + 'almap2.' + alId, nid);
  } catch {}
  const old = state.items[tt];
  if (old) {
    if (!state.items[nid]) {
      let snap = {};
      try { snap = snapshotFrom((await loadAniTitle(nid)).d); } catch {}
      state.items[nid] = { ...old, ...snap, id: nid, imdbRating: 'N/A', updatedAt: Date.now() };
    }
    delete state.items[tt];
    state.deleted[tt] = Date.now();
    state.rank = state.rank.map(x => x === tt ? nid : x);
    syncRank(state);
    save();
    toast('Fixed. Your library now uses the right show');
  }
  location.hash = '#/title/' + nid;
}

/* ---------------- duplicates ----------------
   The same show can end up in the library twice: once as its IMDb page (tt…) and once
   as an AniList-only page (al…), or twice under the same name. Merge keeps the IMDb one. */
const DUPOK_KEY = 'anilog.dupok';
const dupKey = (a, b) => [a, b].sort().join('|');
function findDuplicates() {
  let ok = [];
  try { ok = JSON.parse(localStorage.getItem(DUPOK_KEY)) || []; } catch {}
  const okSet = new Set(ok);
  const items = Object.values(state.items).filter(i => !isManga(i));
  const pairs = [], used = new Set();
  const add = (a, b) => {
    if (!a || !b || a.id === b.id || isManga(a) || isManga(b) || used.has(a.id) || used.has(b.id) || okSet.has(dupKey(a.id, b.id))) return;
    const keep = a.id.startsWith('tt') && !b.id.startsWith('tt') ? a : b.id.startsWith('tt') && !a.id.startsWith('tt') ? b : (a.addedAt || 0) <= (b.addedAt || 0) ? a : b;
    pairs.push([keep, keep === a ? b : a]);
    used.add(a.id); used.add(b.id);
  };
  const ls = k => { try { return localStorage.getItem(CACHE_PREFIX + k); } catch { return null; } };
  for (const it of items) {
    if (it.id.startsWith('al')) {
      // The app now opens this AniLog show as an IMDb page.
      const tt = ls('almap2.' + it.id.slice(2));
      if (tt && tt.startsWith('tt')) add(state.items[tt], it);
    } else if (it.id.startsWith('tt')) {
      // This IMDb page's AniList match is also in the library on its own.
      try { const c = JSON.parse(ls('aldetail.' + it.id)); if (c && c.x && c.x.alId) add(it, state.items['al' + c.x.alId]); } catch {}
    }
  }
  // Same AniList show, or any matching English/romaji title; same kind, and not years apart (remakes keep their own entry).
  const byKey = new Map(), alNames = alTitlesGet();
  for (const it of items) {
    const kind = it.type === 'movie' ? 'm' : 's';
    const { alId, names } = dupKeys(it, alNames);
    const keys = [...(alId ? ['id:' + alId] : []), ...names.map(n => 'n:' + n)].map(k => kind + '|' + k);
    for (const k of keys) {
      const o = byKey.get(k);
      if (!o) { byKey.set(k, it); continue; }
      if (o === it) continue;
      const y1 = yearOf(o), y2 = yearOf(it);
      if (k.includes('|id:') || !(y1 && y2 && Math.abs(y1 - y2) > 1)) { add(o, it); break; }
    }
  }
  return pairs;
}
// Romaji is spelled more than one way (Toumei/Tomei, Game wo/Game o, Shōnen/Shounen/Shonen): compare a smoothed form.
const romajiKey = t => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/\bwo\b/g, 'o').replace(/ou/g, 'o').replace(/oo/g, 'o').replace(/uu/g, 'u').replace(/[^\p{L}\p{N}]+/gu, '');
const AL_TITLES_KEY = CACHE_PREFIX + 'dupnames';
function alTitlesGet() { try { return JSON.parse(localStorage.getItem(AL_TITLES_KEY)) || {}; } catch { return {}; } }
// AniList id and every known title of a library show.
function dupKeys(it, alNames = alTitlesGet()) {
  const c = alCacheGet(it.id), m = c && c.m;
  const own = it.id.startsWith('al') ? Number(it.id.slice(2)) : null;
  const names = [it.title];
  if (m && m.title && (!own || m.id === own)) names.push(m.title.english, m.title.romaji);
  if (own && alNames[own]) names.push(...alNames[own]);
  return { alId: own || (m && m.id) || null, names: [...new Set(names.map(romajiKey).filter(n => n.length >= 2))] };
}
// Library fills in what the duplicate check needs: AniList lookups for shows not matched yet, and the
// exact English/romaji titles of AniList-only entries (by id, no search). Then it redraws the duplicates line.
let dupFilling = false;
async function dupFill() {
  if (dupFilling) return;
  dupFilling = true;
  try {
    const all = Object.values(state.items).filter(i => !isManga(i));
    const names = alTitlesGet();
    const ids = all.filter(i => i.id.startsWith('al') && !names[i.id.slice(2)]).map(i => Number(i.id.slice(2))).filter(Boolean);
    for (let k = 0; k < ids.length; k += 50) {
      const r = await al(`query($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids) { id title { english romaji } synonyms } } }`, { ids: ids.slice(k, k + 50) });
      for (const m of r.Page.media) names[m.id] = [m.title.english, m.title.romaji, ...(m.synonyms || []).filter(x => /^[\x20-\x7e]+$/.test(x))].filter(Boolean);
    }
    if (ids.length) try { localStorage.setItem(AL_TITLES_KEY, JSON.stringify(names)); } catch {}
    const todo = all.filter(i => !alCacheGet(i.id));
    if (todo.length) await matchLibrary(todo.slice(0, 60));
  } catch {}
  dupFilling = false;
  const slot = document.getElementById('dupslot');
  if (slot) slot.innerHTML = dupLine();
}
const ST_ORDER = { plan: 0, watching: 1, watched: 2 };
function mergeDup(keep, drop) {
  keep.eps = keep.eps || {}; state.deleted = state.deleted || {};
  const dropNewer = (drop.updatedAt || 0) > (keep.updatedAt || 0);
  if ((ST_ORDER[drop.status] || 0) > (ST_ORDER[keep.status] || 0)) keep.status = drop.status;
  if (drop.myRating != null && (keep.myRating == null || dropNewer)) keep.myRating = drop.myRating;
  if (drop.note && (!keep.note || dropNewer)) keep.note = drop.note;
  for (const [k, v] of Object.entries(drop.eps || {})) {
    const cur = keep.eps[k];
    if (!cur || (typeof v === 'number' && (typeof cur !== 'number' || v < cur))) keep.eps[k] = v;
  }
  keep.addedAt = Math.min(keep.addedAt || Date.now(), drop.addedAt || Date.now());
  // Ranking keeps whichever of the two sat higher.
  state.rank = [...new Set(state.rank.map(x => x === drop.id ? keep.id : x))];
  delete state.items[drop.id];
  state.deleted[drop.id] = Date.now();
  if (drop.id.startsWith('al') && keep.id.startsWith('tt')) { try { localStorage.setItem(CACHE_PREFIX + 'almap2.' + drop.id.slice(2), keep.id); } catch {} }
}
function dupLine() {
  const n = findDuplicates().length;
  if (!n) return '';
  return `<div class="dupline"><span>${n === 1 ? 'A show is' : n + ' shows are'} in your library twice.</span><button type="button" class="link" id="dupopen">Review</button></div>`;
}
function openDuplicates() {
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap';
  document.body.appendChild(sheet);
  const close = () => { sheet.classList.remove('in'); setTimeout(() => sheet.remove(), 220); render(); };
  const src = it => it.id.startsWith('tt') ? 'IMDb' : 'AniList';
  const desc = it => [src(it), it.year, STATUS_LABEL[it.status], it.myRating != null ? '★ ' + it.myRating : '', Object.keys(it.eps || {}).length ? Object.keys(it.eps).length + (Object.keys(it.eps).length === 1 ? ' ep' : ' eps') : ''].filter(Boolean).join(' · ');
  const draw = () => {
    const pairs = findDuplicates();
    if (!pairs.length) { close(); return; }
    sheet.innerHTML = `<div class="sheet dupsheet" role="dialog" aria-label="Duplicates"><div class="grab"></div>
      <h3>In your library twice</h3>
      <p class="sub">Merging keeps one entry with everything from both: episodes, rating, note and ranking spot.</p>
      <div class="duplist">${pairs.map(([k, d], i) => `<div class="duprow">
        ${posterHTML(k.poster || d.poster, '', k.title)}
        <div class="dupmeta"><div class="name">${esc(k.title)}</div><div class="sub">${esc(desc(k))}</div><div class="sub">${esc(d.title !== k.title ? d.title + ' · ' : '')}${esc(desc(d))}</div>
          <div class="dupacts"><button type="button" class="btn" data-merge="${i}">Merge</button><button type="button" class="link" data-ok="${i}">Not the same</button></div></div>
      </div>`).join('')}</div>
      ${pairs.length > 1 ? '<div class="btnrow"><button type="button" class="btn" data-all>Merge all</button></div>' : ''}
    </div>`;
    sheet.onclick = e => {
      if (e.target === sheet) return close();
      const m = e.target.closest('[data-merge]'), o = e.target.closest('[data-ok]'), all = e.target.closest('[data-all]');
      if (m) { const [k, d] = pairs[+m.dataset.merge]; mergeDup(k, d); syncRank(state); save(); toast('Merged'); draw(); }
      else if (o) {
        const [k, d] = pairs[+o.dataset.ok];
        let ok = []; try { ok = JSON.parse(localStorage.getItem(DUPOK_KEY)) || []; } catch {}
        ok.push(dupKey(k.id, d.id)); try { localStorage.setItem(DUPOK_KEY, JSON.stringify(ok)); } catch {}
        draw();
      } else if (all) { pairs.forEach(([k, d]) => mergeDup(k, d)); syncRank(state); save(); toast(`Merged ${pairs.length}`); close(); }
    };
  };
  draw();
  requestAnimationFrame(() => sheet.classList.add('in'));
}

// Drop old saved pages so storage never fills up. Library shows keep theirs.
function trimCache() {
  const keep = new Set(Object.keys(state.items));
  const now = Date.now(), MAX_AGE = 30 * 864e5, MAX_KEEP = 300;
  const old = [], rest = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(CACHE_PREFIX)) continue;
      const name = k.slice(CACHE_PREFIX.length);
      if (name.startsWith('almap.')) { old.push(k); continue; } // replaced by almap2
      if (/^(almap2\.|friend\.|dupnames$)/.test(name)) continue; // tiny, or needed for Friends / duplicates
      const id = name.replace(/^(al|aldetail|air)\./, '');
      if (keep.has(id) && !name.startsWith('air.')) continue;
      let t = 0;
      try { t = Number((JSON.parse(localStorage.getItem(k)) || {}).t) || 0; } catch {}
      (now - t > MAX_AGE ? old : rest).push({ k, t });
    }
    rest.sort((a, b) => b.t - a.t).slice(MAX_KEEP).forEach(e => old.push(e));
    for (const e of old) { const k = typeof e === 'string' ? e : e.k; localStorage.removeItem(k); mem.delete(k.slice(CACHE_PREFIX.length)); }
  } catch {}
}

const CHECK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function availableSeasons() {
  const e = detail.e;
  if (!e || !detail.d) return [];
  const out = [];
  for (let k = 1; k <= seasonCount(detail.d); k++) if (Array.isArray(e.s[k]) && e.s[k].length) out.push(k);
  return out;
}

function drawEpisodes() {
  const box = $('#eps');
  if (!box) return;
  if (!detail.d) {
    box.innerHTML = state.apiKey ? '' : `<div class="card muted">Add your OMDb key in Settings to load episode ratings.</div>`;
    return;
  }
  const seasons = availableSeasons();
  const errs = detail.seasonErrors;
  const errHTML = errs.length ? `<div class="notice err">Some seasons didn’t load: ${esc(errs.slice(0, 3).join(' · '))}${errs.length > 3 ? ' …' : ''}</div>` : '';

  if (!seasons.length) {
    let msg = detail.d.anilist ? 'AniList doesn’t list the episodes for this one yet.' : 'No episode data on IMDb for this title.';
    if (detail.loadingSeasons) msg = 'Loading episode ratings…';
    box.innerHTML = `<h3 class="sec">Episodes</h3>${errs.length ? errHTML : `<div class="card muted">${msg}</div>`}`;
    return;
  }
  if (!seasons.includes(detail.season)) detail.season = seasons[0];
  const sel = detail.season;
  const s = detail.e.s;
  const eps = s[sel];
  const lib = state.items[detail.id];
  const watchedIn = eps.filter(ep => lib && lib.eps[`${sel}x${ep.e}`]).length;
  const allAvg = avg(seasons.flatMap(k => s[k]));
  const maxLen = Math.max(...seasons.map(k => s[k].length));
  const cols = Array.from({ length: maxLen }, (_, i) => i + 1);

  const rated = seasons.some(k => s[k].some(ep => ep.r != null));
  box.innerHTML = `
    <h3 class="sec">${rated ? 'Episode ratings' : 'Episodes'}</h3>
    <p class="hint">${seasons.length} season${seasons.length === 1 ? '' : 's'} · ${seasons.reduce((n, k) => n + s[k].length, 0)} episodes${rated ? ` · average ${fmt(allAvg)}` : ''}${detail.loadingSeasons ? ' · loading more…' : ''}</p>
    ${errHTML}
    ${rated ? `<div class="heat-wrap"><table class="heat">
      <thead><tr><th></th>${cols.map(c => `<th>${c}</th>`).join('')}</tr></thead>
      <tbody>${seasons.map(k => `<tr><th><button type="button" data-season="${k}" class="${k === sel ? 'on' : ''}">S${k}</button></th>${cols.map(c => {
        const ep = s[k][c - 1];
        return ep ? `<td class="${rClass(ep.r)}" data-season="${k}" title="S${k} E${ep.e}">${ep.r == null ? '' : ep.r.toFixed(1)}</td>` : '<td class="blank"></td>';
      }).join('')}</tr>`).join('')}</tbody>
    </table></div>` : ''}
    ${seasons.length > 1 ? `<div class="chips">${seasons.map(k => `<button type="button" data-season="${k}" class="${k === sel ? 'on' : ''}">Season ${k}</button>`).join('')}</div>` : ''}
    <div class="season-head">
      <div><strong>Season ${sel}</strong> <span class="sub">${rated ? `· avg ${fmt(avg(eps))}` : ''}${lib ? ` · ${watchedIn}/${eps.length} seen` : ''}</span></div>
      <button type="button" class="link" id="markseason">${eps.length && watchedIn === eps.length ? 'Unmark all' : 'Mark all seen'}</button>
    </div>
    <div class="list">${eps.map(ep => {
      const k = `${sel}x${ep.e}`;
      const seen = !!(lib && lib.eps[k]);
      const date = fmtDate(ep.d);
      return `<div class="row ep ${seen ? 'done' : ''}">
        <button type="button" class="tick ${seen ? 'on' : ''}" data-ep="${k}" aria-label="Mark episode ${ep.e} seen">${CHECK}</button>
        <div class="meta"><div class="name"><span class="epn">E${ep.e}</span>${esc(ep.t)}</div>${date ? `<div class="sub">${esc(date)}</div>` : ''}</div>
        ${pill(ep.r)}
      </div>`;
    }).join('')}</div>`;
}

function onEpisodesClick(e) {
  const seasonBtn = e.target.closest('[data-season]');
  if (seasonBtn) {
    detail.season = Number(seasonBtn.dataset.season);
    drawEpisodes();
    const head = $('.season-head');
    if (head && seasonBtn.tagName === 'TD') head.scrollIntoView({ behavior: 'smooth', block: 'center' });
    return;
  }
  const tick = e.target.closest('[data-ep]');
  const mark = e.target.closest('#markseason');
  if (!tick && !mark) return;
  const { it, created } = ensureItem(detail.id, 'watching');
  if (!it) return;
  if (tick) {
    const k = tick.dataset.ep;
    if (it.eps[k]) delete it.eps[k]; else it.eps[k] = Date.now();
  } else {
    const sel = detail.season;
    const keys = detail.e.s[sel].map(ep => `${sel}x${ep.e}`);
    const all = keys.every(k => it.eps[k]);
    keys.forEach(k => { if (all) delete it.eps[k]; else it.eps[k] = true; });
  }
  save();
  if (created) { toast('Added to Watching'); drawControls(); }
  drawEpisodes();
}

/* ---------------- settings ---------------- */



function viewSettings() {
  const items = Object.values(state.items);
  view.innerHTML = `
    <section class="card">
      <h3>IMDb ratings</h3>
      <p class="sub">Ratings come from IMDb through the free OMDb API. Get a free key, open the activation link they email you, then paste the key here.</p>
      <p><a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noopener">Get a free OMDb key ↗</a></p>
      <div class="field">
        <input id="key" type="text" placeholder="Your API key" value="${esc(state.apiKey)}" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        <button type="button" class="btn" id="savekey">Save</button>
      </div>
      <p class="sub" id="keystatus">${state.apiKey ? 'Key saved.' : 'No key yet.'}</p>
    </section>

    ${syncCard()}

    <section class="card">
      <h3>Import from AniList or MyAnimeList</h3>
      <p class="sub">Adds shows from your list that aren’t in your library yet. Each one is matched on IMDb, so this needs your OMDb key.</p>
      <div class="field"><input id="aluser" type="text" placeholder="AniList username" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="button" class="btn" id="alimport">Import</button></div>
      <p class="sub" style="margin-top:12px">MyAnimeList: <a href="https://myanimelist.net/panel.php?go=export" target="_blank" rel="noopener">export your list ↗</a>, then pick the downloaded file.</p>
      <div class="btnrow"><label class="btn ghost filelabel">Choose MAL file<input type="file" id="malfile" accept=".xml,.gz,application/xml,text/xml,application/gzip"></label></div>
      <div id="importlog"></div>
    </section>

    <section class="card">
      <h3>Crunchyroll</h3>
      <p class="sub" id="crline">${crLine() || 'Copy your watch history with the Chrome extension (<strong>Copy watch history</strong>) and paste it here. Finished episodes get ticked.'}</p>
      <div class="btnrow">${crConnected() ? '<button type="button" class="btn" id="crsync">Sync now</button>' : ''}<button type="button" class="btn ${crConnected() ? 'ghost' : ''}" id="crpaste">Paste from Crunchyroll</button><label class="btn ghost filelabel">Choose file<input type="file" id="crfile" accept=".json,application/json"></label></div>
      <div id="crbox"></div>
      <div id="crlog"></div>
    </section>
    ${syncCfg.vizChecked ? `<section class="card">
      <h3>Shonen Jump</h3>
      <p class="sub" id="vizline">${vizLine()}</p>
      <div class="btnrow"><button type="button" class="btn" id="vizsync">Sync now</button></div>
    </section>` : ''}

    <section class="card">
      <h3>Backup</h3>
      <p class="sub">${syncCfg.token ? 'Your library also syncs to GitHub. You can still export a file copy.' : 'Your library is stored on this device only. Export a backup now and then so you don’t lose it, or turn on GitHub sync above.'}</p>
      <div class="btnrow">
        <button type="button" class="btn" id="export">Export backup</button>
        <label class="btn ghost filelabel">Import backup<input type="file" id="file" accept=".json,application/json"></label>
      </div>
      <div id="importbox"></div>
    </section>

    <section class="card">
      <h3>Appearance</h3>
      <div class="labrow"><div><div class="name">Minimal look</div><div class="sub">${MIN ? 'Turn off for the original look.' : 'Clean dark purple, less on screen.'}</div></div>
        <button type="button" class="switch${MIN ? ' on' : ''}" id="mintoggle" role="switch" aria-checked="${MIN}" aria-label="Minimal look"><span></span></button></div>
      <div class="lbl" style="margin:16px 0 8px">Accent color</div>
      <div class="swatches">${ACCENTS.map(([k, hex]) => `<button type="button" class="swatch ${theme.accent === k ? 'on' : ''}" data-accent="${k}" style="--sw:${hex}" aria-label="${k}"></button>`).join('')}</div>
      <div class="lbl" style="margin:16px 0 8px">Background</div>
      <div class="seg flushseg">${TONES.map(([k, l]) => `<button type="button" data-tone="${k}" class="${theme.tone === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    </section>

    <section class="card">
      <h3>Hidden from For You</h3>
      ${hiddenCount()
        ? `<p class="sub">${hiddenCount()} show${hiddenCount() === 1 ? '' : 's'} you marked Not interested won’t be recommended.</p>
           <div class="btnrow"><button type="button" class="btn ghost" id="unhide">Show them again</button></div>`
        : '<p class="sub">Tap the × on any For You poster to stop seeing it.</p>'}
    </section>

    <section class="card">
      <h3>Install on iPhone</h3>
      <p class="sub">Open this page in Safari, tap the Share button, then <strong>Add to Home Screen</strong>. AniLog then opens full-screen like a regular app.</p>
    </section>

    <section class="card">
      <h3>Cached data</h3>
      <p class="sub">IMDb info is cached for 24 hours so it loads fast and works offline.</p>
      <div class="btnrow"><button type="button" class="btn ghost" id="clearcache">Clear cache</button></div>
    </section>

    <p class="foot">${items.length} titles · ${items.filter(i => i.status === 'watched').length} watched<br><button type="button" class="link" id="patchnotes">AniLog ${APP_VERSION} · What’s new</button></p>`;

  $('#patchnotes').addEventListener('click', showPatchNotes);
  const keyInput = $('#key');
  const status = $('#keystatus');
  const mt = $('#mintoggle');
  if (mt) mt.addEventListener('click', () => {
    MIN = !MIN;
    try { localStorage.setItem(MIN_KEY, MIN ? '1' : '0'); } catch {}
    document.documentElement.classList.toggle('min', MIN);
    viewSettings();
  });
  const saveBtn = $('#savekey');
  saveBtn.addEventListener('click', async () => {
    const k = keyInput.value.trim();
    if (!k) {
      state.apiKey = '';
      save();
      status.className = 'sub';
      status.textContent = 'Key removed.';
      return;
    }
    saveBtn.disabled = true;
    status.className = 'sub';
    status.textContent = 'Checking key…';
    try {
      await omdb({ i: 'tt0388629' }, k);
      state.apiKey = k;
      save();
      status.className = 'sub ok';
      status.textContent = 'Key works. You’re all set.';
    } catch (err) {
      if (err.kind === 'key') {
        status.className = 'sub bad';
        status.textContent = `OMDb rejected this key (“${err.message}”). If you just signed up, open the activation link in your email first.`;
      } else {
        state.apiKey = k;
        save();
        status.className = 'sub bad';
        status.textContent = `Saved, but couldn’t verify it: ${err.message}`;
      }
    }
    saveBtn.disabled = false;
  });

  bindSyncCard();
  view.querySelectorAll('[data-accent]').forEach(b => b.addEventListener('click', () => { theme.accent = b.dataset.accent; saveTheme(); viewSettings(); }));
  view.querySelectorAll('[data-tone]').forEach(b => b.addEventListener('click', () => { theme.tone = b.dataset.tone; saveTheme(); viewSettings(); }));
  const uh = $('#unhide');
  if (uh) confirmTap(uh, 'Tap again to confirm', () => { const now = Date.now(); for (const h of Object.values(state.hidden)) if (h.on) { h.on = false; h.t = now; } save(); toast('Hidden shows are back'); viewSettings(); });
  $('#alimport').addEventListener('click', () => importAniList($('#aluser').value.trim()));
  $('#malfile').addEventListener('change', importMalFile);
  const vizBtn = $('#vizsync');
  if (vizBtn) vizBtn.addEventListener('click', async () => {
    vizBtn.disabled = true; vizBtn.textContent = 'Starting…';
    let res = false;
    try { res = await vizSyncNow(t => { vizBtn.textContent = t; }); } catch {}
    vizBtn.disabled = false; vizBtn.textContent = 'Sync now';
    drawVizLine();
    if (res === 'nokey') { if (crSyncBtn) crKeyBox(); else toast('Needs a GitHub key that can run jobs'); return; }
    toast(res === 'done' ? 'Synced with Shonen Jump' : res === 'slow' ? 'Still running on GitHub, check back in a minute' : 'Could not reach Shonen Jump');
  });
  const crSyncBtn = $('#crsync');
  if (crSyncBtn) crSyncBtn.addEventListener('click', async () => {
    crSyncBtn.disabled = true; crSyncBtn.textContent = 'Starting…';
    let res = false;
    try { res = await crSyncNow(t => { crSyncBtn.textContent = t; }); } catch {}
    crSyncBtn.disabled = false; crSyncBtn.textContent = 'Sync now';
    drawCrLine();
    if (res === 'nokey') return crKeyBox();
    toast(res === 'done' ? 'Synced with Crunchyroll' : res === 'slow' ? 'Still running on GitHub, check back in a minute' : 'Could not reach Crunchyroll');
  });
  // The sync key only reads gists; starting the GitHub job needs a key with Actions access to the repo.
  function crKeyBox() {
    $('#crbox').innerHTML = `<p class="sub" style="margin-top:12px">To start the sync right away, GitHub needs a key that can run the job. <a href="https://github.com/settings/personal-access-tokens/new?name=AniLog%20Crunchyroll&amp;description=Lets%20AniLog%20start%20the%20Crunchyroll%20sync&amp;target_name=${CR_REPO.split('/')[0]}&amp;expires_in=none&amp;actions=write" target="_blank" rel="noopener">Create one ↗</a>, pick <strong>Only select repositories → anilog</strong>, then paste it here.</p>
      <div class="field"><input id="crkey" type="password" placeholder="github_pat_…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="button" class="btn" id="crkeysave">Save</button></div>`;
    $('#crkeysave').addEventListener('click', () => {
      const k = $('#crkey').value.trim();
      if (!k) return;
      syncCfg.crKey = k; saveSyncCfg();
      $('#crbox').innerHTML = '';
      crSyncBtn.click();
    });
  }
  $('#crpaste').addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch {}
    if (text && /anilog-cr/.test(text)) return importCrunchyroll(text);
    // No clipboard access: paste by hand.
    $('#crbox').innerHTML = `<textarea id="crtext" class="crtext" placeholder="Paste here"></textarea><div class="btnrow"><button type="button" class="btn" id="crgo">Import</button></div>`;
    $('#crtext').focus();
    $('#crgo').addEventListener('click', () => importCrunchyroll($('#crtext').value));
  });
  $('#crfile').addEventListener('change', async e => {
    const f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (f) importCrunchyroll(await f.text());
  });
  $('#export').addEventListener('click', exportBackup);
  $('#file').addEventListener('change', onImportFile);
  confirmTap($('#clearcache'), 'Tap again to clear', () => {
    clearDiskCache();
    toast('Cache cleared');
    viewSettings();
  });
}

async function exportBackup() {
  const data = { app: 'anilog', version: 1, exportedAt: new Date().toISOString(), items: state.items, rank: state.rank };
  const name = `anilog-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(data, null, 2);
  try {
    const file = new File([json], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'AniLog backup' });
      return;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function onImportFile(e) {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const box = $('#importbox');
  const reader = new FileReader();
  reader.onload = () => {
    let parsed;
    try { parsed = JSON.parse(reader.result); } catch { parsed = null; }
    const next = parsed && typeof parsed === 'object'
      ? normalizeState({ apiKey: state.apiKey, items: parsed.items, rank: parsed.rank, deleted: state.deleted })
      : null;
    const n = next ? Object.keys(next.items).length : 0;
    if (!n) {
      box.innerHTML = `<p class="sub bad">That file isn’t an AniLog backup (no titles found).</p>`;
      return;
    }
    box.innerHTML = `<p class="sub">Replace your current library (${Object.keys(state.items).length} titles) with ${n} titles from the backup?</p>
      <div class="btnrow"><button type="button" class="btn danger" id="doimport">Replace</button><button type="button" class="btn ghost" id="cancelimport">Cancel</button></div>`;
    $('#doimport').addEventListener('click', () => {
      state = next;
      save();
      toast(`Imported ${n} titles`);
      viewSettings();
    });
    $('#cancelimport').addEventListener('click', () => { box.innerHTML = ''; });
  };
  reader.onerror = () => { box.innerHTML = `<p class="sub bad">Couldn’t read that file.</p>`; };
  reader.readAsText(file);
}

/* ---------------- Stats ----------------
   Built from episodes you tick (each tick saves its date) and movies you mark
   Watched. Episode length comes from AniList, then IMDb, else 24 minutes. */

function minutesPerEp(it) {
  const c = alCacheGet(it.id);
  if (c && c.m && c.m.duration) return c.m.duration;
  const e = cacheRead(it.id);
  const rt = e && e.d && parseInt(e.d.Runtime, 10);
  if (rt > 0) return it.type === 'movie' ? rt : Math.min(rt, 60);
  return it.type === 'movie' ? 100 : 24;
}
function episodeTotal(it) {
  const e = cacheRead(it.id);
  if (e && e.s) {
    const n = Object.values(e.s).reduce((a, list) => a + (Array.isArray(list) ? list.length : 0), 0);
    if (n) return n;
  }
  const c = alCacheGet(it.id);
  return (c && c.m && c.m.episodes) || 0;
}
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function fmtHours(min) {
  if (!min) return '0h';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? (m ? `${h}h ${m}m` : `${h}h`) : `${m}m`;
}

function computeStats(s = state) {
  const now = new Date();
  const startWeek = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime(); // Monday
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const startYear = new Date(now.getFullYear(), 0, 1).getTime();
  const out = { week: 0, month: 0, year: 0, weekEps: 0, monthEps: 0, yearEps: 0, days: new Set() };
  const add = (t, min, isEp) => {
    out.days.add(dayKey(t));
    if (t >= startYear) { out.year += min; if (isEp) out.yearEps++; }
    if (t >= startMonth) { out.month += min; if (isEp) out.monthEps++; }
    if (t >= startWeek) { out.week += min; if (isEp) out.weekEps++; }
  };
  for (const it of Object.values(s.items)) {
    const per = minutesPerEp(it);
    for (const v of Object.values(it.eps || {})) if (typeof v === 'number') add(v, per, true);
    if (it.type === 'movie' && it.status === 'watched' && it.watchedAt) add(it.watchedAt, per, false);
  }
  // A day with manga read counts toward the streak too (chapter days are ISO keys;
  // convert them to dayKey's format). Reading doesn't add to watch-time totals.
  for (const it of Object.values(s.items)) {
    if (!isManga(it)) continue;
    for (const k of Object.keys(it.chd || {})) {
      const [y, mo, d] = k.split('-').map(Number);
      if (y && mo) out.days.add(dayKey(new Date(y, mo - 1, d).getTime()));
    }
  }
  // Streak: days in a row with something watched or read, counting back from today (or yesterday).
  const day = 24 * 60 * 60 * 1000;
  let cur = 0, t = Date.now();
  if (!out.days.has(dayKey(t))) t -= day;
  while (out.days.has(dayKey(t))) { cur++; t -= day; }
  const sorted = [...out.days].map(k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m, d).getTime(); }).sort((a, b) => a - b);
  let best = 0, run = 0;
  sorted.forEach((d, i) => { run = i && Math.round((d - sorted[i - 1]) / day) === 1 ? run + 1 : 1; best = Math.max(best, run); });
  out.streak = cur; out.best = best;
  // Top genres: what you watch, weighted by how much you liked it.
  const g = {};
  for (const it of Object.values(s.items)) {
    if (it.status === 'plan') continue;
    const w = it.myRating != null ? Math.max(0.5, it.myRating - 4) : 2;
    for (const x of genresOf(it.id)) g[x] = (g[x] || 0) + w;
  }
  out.genres = Object.entries(g).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => k);
  out.top5 = s.rank.slice(0, 5).map(id => s.items[id]).filter(Boolean);
  out.watching = Object.values(s.items).filter(i => i.status === 'watching' && !isManga(i))
    .map(it => { const seen = Object.keys(it.eps || {}).length, total = episodeTotal(it); return { it, seen, total, left: total ? Math.max(0, total - seen) : null }; })
    .sort((a, b) => (b.it.updatedAt || 0) - (a.it.updatedAt || 0));
  return out;
}

/* ---------------- Up next + airing ----------------
   One row at the top of the Library: the next episode of each show you're watching,
   with a tick to mark it watched. Air times come from AniList (newest airing season). */

const AIR_TTL = 6 * 60 * 60 * 1000;
function airGet(id) {
  try {
    const c = JSON.parse(localStorage.getItem(CACHE_PREFIX + 'air.' + id));
    // Stale after 6 hours, or as soon as the episode we know about has aired.
    if (c && Date.now() - c.t < AIR_TTL && (!c.a || c.a.at * 1000 > Date.now())) return c;
  } catch {}
  return null;
}
const airOf = id => { const c = airGet(id); return c ? c.a : null; };

let airLoading = false;
async function loadAiring(items) {
  const todo = items.filter(it => !airGet(it.id)).slice(0, 24);
  if (!todo.length || airLoading) return;
  airLoading = true;
  try {
    for (let i = 0; i < todo.length; i += 8) {
      const chunk = todo.slice(i, i + 8);
      const vars = {}, defs = [], parts = [];
      chunk.forEach((it, k) => {
        vars['s' + k] = it.title; defs.push(`$s${k}: String`);
        parts.push(`a${k}: Page(perPage: 6) { media(search: $s${k}, type: ANIME, format_in: [TV, TV_SHORT, ONA], status_in: [RELEASING, NOT_YET_RELEASED]) { id title { english romaji } nextAiringEpisode { episode airingAt } } }`);
      });
      let data;
      try { data = await al(`query(${defs.join(', ')}) { ${parts.join(' ')} }`, vars); } catch { break; }
      chunk.forEach((it, k) => {
        const want = seriesKey(it.title), alId = it.id.startsWith('al') ? Number(it.id.slice(2)) : 0;
        const list = ((data['a' + k] && data['a' + k].media) || []).filter(m => m.nextAiringEpisode);
        const m = list.find(m => m.id === alId) || list.find(m => want.length >= 3 && seriesKeys(m).concat(normTitle(alName(m))).includes(want))
          || list.find(m => normTitle(alName(m)) === normTitle(it.title))
          || (want.length >= 5 ? list.find(m => [m.title.english, m.title.romaji].some(t => normTitle(t).includes(want))) : null);
        const a = m ? { ep: m.nextAiringEpisode.episode, at: m.nextAiringEpisode.airingAt } : null;
        try { localStorage.setItem(CACHE_PREFIX + 'air.' + it.id, JSON.stringify({ t: Date.now(), a })); } catch {}
      });
    }
  } finally { airLoading = false; }
}

// "Ep 8 today, 9:30 PM" / "Ep 8 tomorrow" / "Ep 8 in 3d 4h"
function airText(a) {
  const at = new Date(a.at * 1000), now = new Date();
  const day = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(at) - day(now)) / 864e5);
  const time = at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (days <= 0) return { today: true, text: `Ep ${a.ep} today, ${time}` };
  if (days === 1) return { today: false, text: `Ep ${a.ep} tomorrow, ${time}` };
  const h = Math.max(0, Math.round((at - now) / 36e5));
  return { today: false, text: `Ep ${a.ep} in ${Math.floor(h / 24)}d ${h % 24}h` };
}

// The episode after the last one you ticked; done when you've caught up with what's out.
function nextEp(it) {
  const e = cacheRead(it.id), s = (e && e.s) || {};
  const total = e && e.d ? seasonCount(e.d) : 0;
  let best = null;
  for (const k of Object.keys(it.eps || {})) {
    const [a, b] = k.split('x').map(Number);
    if (!best || a > best[0] || (a === best[0] && b > best[1])) best = [a, b];
  }
  let sn = best ? best[0] : 1, ep = best ? best[1] + 1 : 1;
  const out = () => {
    const list = s[sn];
    if (!Array.isArray(list) || !list.length) return false;
    const x = list.find(y => y.e === ep);
    if (!x) return true;
    const rel = Date.parse(x.d);
    return Number.isFinite(rel) && rel > Date.now();
  };
  if (out()) {
    const nxt = s[sn + 1];
    if (sn < total && Array.isArray(nxt) && nxt.length) { sn++; ep = nxt[0].e; if (out()) return { sn, ep, done: true }; }
    else return { sn, ep, done: true };
  }
  return { sn, ep, multi: total > 1 || sn > 1 };
}

function drawAirLine(info) {
  const box = $('#airline');
  if (!box || !detail || info.type !== 'series') return;
  const id = detail.id;
  const show = () => { const a = airOf(id); if (a && detail && detail.id === id && $('#airline')) { const x = airText(a); $('#airline').innerHTML = `${x.today ? '<b>Today</b> · ' : ''}${esc(x.today ? x.text.replace(/ today,/, ',') : x.text)}`; } };
  if (airGet(id)) return show();
  loadAiring([{ id, title: info.title }]).then(show);
}

function drawUpNext() {
  const box = $('#upnext');
  if (!box) return;
  const lastTick = it => Math.max(it.updatedAt || 0, ...Object.values(it.eps || {}).map(Number).filter(n => n > 1e12));
  const cards = Object.values(state.items).filter(it => it.status === 'watching' && it.type === 'series').map(it => {
    const n = nextEp(it), a = airOf(it.id), air = a ? airText(a) : null;
    return { it, n, air, t: lastTick(it) };
  }).filter(c => !c.n.done || c.air)
    .sort((x, y) => (y.air && y.air.today ? 1 : 0) - (x.air && x.air.today ? 1 : 0) || y.t - x.t).slice(0, 10);
  if (!cards.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<div class="upnext">${cards.map(({ it, n, air }) => `
    <div class="upcard${air && air.today ? ' today' : ''}">
      <a href="#/title/${it.id}" class="upmain">${posterHTML(it.poster, '', it.title)}
        <span class="uptext"><span class="upttl">${esc(it.title)}</span>
          <span class="upep">${n.done ? 'Caught up' : `${n.multi ? `S${n.sn} · ` : ''}Ep ${n.ep}`}</span>
          ${air ? `<span class="upair">${air.today ? '<b>Today</b> · ' : ''}${esc(air.today ? air.text.replace(/ today,/, ',') : air.text)}</span>` : ''}</span></a>
      ${n.done ? '' : `<button type="button" class="uptick" data-tick="${it.id}" data-k="${n.sn}x${n.ep}" aria-label="Mark episode ${n.ep} watched">${CHECK}</button>`}
    </div>`).join('')}</div>`;
  box.querySelectorAll('[data-tick]').forEach(b => b.addEventListener('click', () => {
    const it = state.items[b.dataset.tick], k = b.dataset.k;
    if (!it) return;
    it.eps[k] = Date.now();
    save();
    b.classList.add('ok');
    setTimeout(drawUpNext, 350);
    toast(`Ep ${k.split('x')[1]} watched`, { label: 'Undo', run: () => { delete it.eps[k]; save(); drawUpNext(); } });
  }));
}

function statsStrip() {
  if (!Object.keys(state.items).length) return '';
  const st = computeStats();
  return `<a class="statstrip" href="#/stats">
    <span><strong>${fmtHours(st.week)}</strong> this week</span>
    <span class="dotsep"></span>
    <span><strong>${st.streak}</strong>-day streak</span>
    <span class="chev">›</span></a>`;
}

function viewStats() {
  const st = computeStats();
  const any = st.year > 0 || st.days.size > 0;
  view.innerHTML = `
    <div class="statgrid">
      <div class="stat"><div class="lbl">This week</div><div class="big">${fmtHours(st.week)}</div><div class="sub">${st.weekEps} ep${st.weekEps === 1 ? '' : 's'}</div></div>
      <div class="stat"><div class="lbl">This month</div><div class="big">${fmtHours(st.month)}</div><div class="sub">${st.monthEps} ep${st.monthEps === 1 ? '' : 's'}</div></div>
      <div class="stat"><div class="lbl">This year</div><div class="big">${fmtHours(st.year)}</div><div class="sub">${st.yearEps} ep${st.yearEps === 1 ? '' : 's'}</div></div>
      <div class="stat"><div class="lbl">Streak</div><div class="big">${st.streak} day${st.streak === 1 ? '' : 's'}</div><div class="sub">Best: ${st.best}</div></div>
    </div>
    ${any ? '' : '<p class="hint">Tick episodes on a show’s page as you watch them, and your hours and streak fill in here.</p>'}

    <h2 class="sec">Currently watching</h2>
    ${st.watching.length ? `<div class="list">${st.watching.map(w => `<a class="row" href="#/title/${w.it.id}">${posterHTML(w.it.poster, '', w.it.title)}
      <div class="meta"><div class="name">${esc(w.it.title)}</div>
      <div class="sub">${w.total ? `Ep ${Math.min(w.seen, w.total)} of ${w.total} · ${w.left ? `${w.left} left` : 'all caught up'}` : `${w.seen} ep${w.seen === 1 ? '' : 's'} watched`}</div>
      ${w.total ? `<div class="bar"><span style="width:${Math.min(100, Math.round(w.seen / w.total * 100))}%"></span></div>` : ''}</div></a>`).join('')}</div>`
      : '<p class="hint">Nothing marked as Watching right now.</p>'}

    <h2 class="sec">Top genres</h2>
    ${st.genres.length ? `<div class="chips flush pad">${st.genres.map((g, i) => `<span class="chipstatic">${i + 1}. ${esc(g)}</span>`).join('')}</div>`
      : '<p class="hint">Open the For You tab once so the app can look up your genres.</p>'}

    <h2 class="sec">Your top 5</h2>
    ${st.top5.length ? `<div class="mini pad">${st.top5.map((it, i) => `<a class="mtile" href="#/title/${it.id}"><div class="tposter">${posterHTML(it.poster, 'fill', it.title)}<span class="rk">${i + 1}</span></div><div class="tname">${esc(it.title)}</div></a>`).join('')}</div>`
      : '<p class="hint">Mark shows as Watched to rank them.</p>'}

    ${(() => {
      const m = computeMangaStats();
      if (!m.any) return '';
      return `<h2 class="sec">Manga</h2>
      <div class="statgrid">
        <div class="stat"><div class="lbl">This week</div><div class="big">${m.week}</div><div class="sub">chapter${m.week === 1 ? '' : 's'}</div></div>
        <div class="stat"><div class="lbl">This month</div><div class="big">${m.month}</div><div class="sub">chapter${m.month === 1 ? '' : 's'}</div></div>
        <div class="stat"><div class="lbl">This year</div><div class="big">${m.year}</div><div class="sub">${m.total} read in all</div></div>
        <div class="stat"><div class="lbl">Reading streak</div><div class="big">${m.streak} day${m.streak === 1 ? '' : 's'}</div><div class="sub">Best: ${m.best}</div></div>
      </div>
      ${m.reading.length ? `<div class="list" style="margin-top:12px">${m.reading.map(r => `<a class="row" href="#/title/${r.it.id}">${posterHTML(r.it.poster, '', r.it.title)}
        <div class="meta"><div class="name">${esc(r.it.title)}</div>
        <div class="sub">${r.total ? `Ch ${Math.min(r.ch, r.total)} of ${r.total} · ${r.total > r.ch ? `${r.total - r.ch} left` : 'all caught up'}` : `${r.ch} chapter${r.ch === 1 ? '' : 's'} read`}</div>
        ${r.total ? `<div class="bar"><span style="width:${Math.min(100, Math.round(r.ch / r.total * 100))}%"></span></div>` : ''}</div></a>`).join('')}</div>` : ''}
      ${m.year ? '' : '<p class="hint">Use the chapter counter on a manga’s page and your chapters and streak fill in here.</p>'}`;
    })()}

    <p class="foot">Hours count episodes you tick and movies you mark Watched, using each show’s episode length.</p>`;
  // Make sure episode lengths and genres are known, then redraw once.
  const need = Object.values(state.items).filter(it => { if (isManga(it)) return false; if (it.status === 'plan') return false; const c = alCacheGet(it.id); return !(c && (c.m === null || (c.m && c.m.v === 2))); });
  // Look up missing shows at most once a minute. A big library can hit AniList's
  // rate limit partway; redrawing and retrying right away made covers flicker.
  if (need.length && !viewStats.loading && Date.now() - (viewStats.tried || 0) > 60000) {
    viewStats.loading = true;
    viewStats.tried = Date.now();
    matchLibrary(need).catch(() => {}).then(found => {
      viewStats.loading = false;
      if (found && Object.keys(found).length && parseRoute().name === 'stats') viewStats();
    });
  }
}

/* ---------------- For You (AniList) ----------------
   Recommendations come from AniList's free public API (no key). Each library
   title is matched on AniList by name; its genres and fan recommendations are
   weighted by how much you liked it. */

const AL_API = 'https://graphql.anilist.co';
const AL_TTL = 7 * 24 * 60 * 60 * 1000;
const AL_GENRES = ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Horror', 'Mahou Shoujo', 'Mecha', 'Music', 'Mystery', 'Psychological', 'Romance', 'Sci-Fi', 'Slice of Life', 'Sports', 'Supernatural', 'Thriller'];
const AL_FIELDS = 'id title { romaji english } genres averageScore seasonYear format episodes duration coverImage { large }';
const disc = { key: '', loading: false, error: '', picks: [], genres: [], pick: '', browse: '', browseList: null, browseErr: '', browseLoading: false, trending: null };
const alMem = new Map();

async function al(query, variables) {
  let res;
  try {
    res = await fetch(AL_API, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ query, variables }) });
  } catch { throw new ApiError('No connection to AniList.', 'network'); }
  if (res.status === 429) throw new ApiError('AniList is busy right now. Try again in a minute.', 'limit');
  let body = null;
  try { body = await res.json(); } catch {}
  if (!body || !body.data) throw new ApiError(`AniList error (HTTP ${res.status}).`, 'other');
  return body.data;
}

function alCacheGet(id) {
  try {
    const e = JSON.parse(localStorage.getItem(CACHE_PREFIX + 'al.' + id));
    if (e && Date.now() - e.t < AL_TTL) return e;
  } catch {}
  return null;
}
function alCachePut(id, m) {
  try { localStorage.setItem(CACHE_PREFIX + 'al.' + id, JSON.stringify({ t: Date.now(), m })); } catch {}
}
const alName = m => (m.title && (m.title.english || m.title.romaji)) || '';
const normTitle = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// "Attack on Titan Season 3 Part 2" -> "attackontitan", so sequels count as the same series.
const seriesKey = t => normTitle(String(t || '').split(/[:(\-–—]|\s(?:season|part|the movie|movie|\d)/i)[0]);
function seriesKeys(m) { return [seriesKey(m.title && m.title.english), seriesKey(m.title && m.title.romaji)].filter(k => k.length >= 4); }

// Find each library title on AniList (10 per request), with its recommendations.
async function matchLibrary(items) {
  const out = {};
  const todo = [];
  for (const it of items) {
    const c = alCacheGet(it.id);
    // Older cache entries could be a short spin-off with the same name; look those up again once.
    if (c && (c.m === null || c.m.v === 2)) out[it.id] = c.m; else todo.push(it);
  }
  for (let i = 0; i < todo.length; i += 6) {
    const chunk = todo.slice(i, i + 6);
    const vars = {}, defs = [], parts = [];
    chunk.forEach((it, k) => {
      vars['s' + k] = it.title;
      defs.push(`$s${k}: String`);
      // Page(...) returns an empty list for an unknown title; Media(...) would fail the whole batch.
      // Several entries can share a name (minis, specials): take the most popular of the top matches.
      const fmt = it.type === 'movie' ? '[MOVIE]' : '[TV, TV_SHORT, ONA, OVA]';
      parts.push(`a${k}: Page(perPage: 4) { media(search: $s${k}, type: ANIME, format_in: ${fmt}) { popularity ${AL_FIELDS} recommendations(sort: RATING_DESC, perPage: 10) { nodes { rating mediaRecommendation { ${AL_FIELDS} isAdult } } } } }`);
    });
    let data;
    try { data = await al(`query(${defs.join(', ')}) { ${parts.join(' ')} }`, vars); }
    catch (err) { if (Object.keys(out).length) break; throw err; }
    chunk.forEach((it, k) => {
      const pg = data['a' + k];
      const m = (pg && pg.media && pg.media.slice().sort((p, q) => (q.popularity || 0) - (p.popularity || 0))[0]) || null;
      const slim = m && {
        v: 2, id: m.id, title: m.title, genres: m.genres || [], episodes: m.episodes || 0, duration: m.duration || 0,
        recs: ((m.recommendations && m.recommendations.nodes) || [])
          .filter(n => n.mediaRecommendation && !n.mediaRecommendation.isAdult)
          .map(n => ({ rating: n.rating || 0, m: { ...n.mediaRecommendation, isAdult: undefined } })),
      };
      alCachePut(it.id, slim);
      out[it.id] = slim;
    });
  }
  return out;
}

function itemWeight(it) {
  if (it.myRating != null) return it.myRating - 5.5;
  if (it.status === 'watched') return 1.5;
  if (it.status === 'watching') return 1.2;
  return 0.4;
}

async function buildPicks() {
  const items = Object.values(state.items).filter(i => !isManga(i));
  const key = items.map(i => i.id + i.status + i.myRating).sort().join();
  if (key === disc.key && !disc.error) return;
  disc.loading = true; disc.error = ''; drawDiscover();
  try {
    const matched = await matchLibrary(items);
    const owned = new Set(), ownedNames = new Set(items.map(i => normTitle(i.title)));
    const ownedSeries = new Set(items.map(i => seriesKey(i.title)).filter(k => k.length >= 4));
    Object.values(matched).forEach(m => { if (m) { owned.add(m.id); ownedNames.add(normTitle(m.title.english)); ownedNames.add(normTitle(m.title.romaji)); seriesKeys(m).forEach(k => ownedSeries.add(k)); } });
    const g = {};
    const picks = new Map();
    for (const it of items) {
      const m = matched[it.id];
      if (!m) continue;
      const w = itemWeight(it);
      m.genres.forEach(x => { g[x] = (g[x] || 0) + w; });
      if (w <= 0) continue;
      for (const r of m.recs) {
        const rm = r.m;
        if (owned.has(rm.id) || ownedNames.has(normTitle(rm.title.english)) || ownedNames.has(normTitle(rm.title.romaji))) continue;
        if (seriesKeys(rm).some(k => ownedSeries.has(k))) continue;
        const p = picks.get(rm.id) || { m: rm, score: 0, because: null, bw: -1 };
        p.score += w * Math.log2(2 + Math.max(0, r.rating));
        if (w > p.bw) { p.bw = w; p.because = it.title; }
        picks.set(rm.id, p);
      }
    }
    const top = Math.max(1, ...Object.values(g));
    for (const p of picks.values()) {
      const fit = (p.m.genres || []).reduce((a, x) => a + Math.max(0, g[x] || 0), 0) / top;
      p.score *= 1 + 0.15 * fit;
      p.score += (p.m.averageScore || 60) / 100;
    }
    disc.genres = Object.entries(g).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
    const seen = new Set();
    disc.picks = [...picks.values()].sort((a, b) => b.score - a.score).filter(p => {
      const ks = seriesKeys(p.m);
      if (ks.some(k => seen.has(k))) return false;
      ks.forEach(k => seen.add(k));
      return true;
    }).slice(0, 40);
    disc.owned = { ids: owned, names: ownedNames, series: ownedSeries };
    if (disc.pick && !disc.genres.includes(disc.pick)) disc.pick = '';
    disc.key = key;
  } catch (err) {
    disc.error = err.message;
  }
  disc.loading = false;
  drawDiscover();
}

/* Manga picks: same idea as the anime engine, but each manga already carries its
   AniList id (the library id is "mg" + AniList id), so no name matching is needed.
   Recommendations are filtered to manga only. */
const discM = { key: '', loading: false, error: '', picks: [], genres: [], pick: '' };
const notHiddenM = m => !(state.hidden['mg' + m.id] && state.hidden['mg' + m.id].on);

async function matchManga(items) {
  const out = {};
  const todo = [];
  for (const it of items) {
    const c = alCacheGet(it.id);
    if (c && (c.m === null || c.m.v === 2)) out[it.id] = c.m; else todo.push(it);
  }
  for (let i = 0; i < todo.length; i += 6) {
    const chunk = todo.slice(i, i + 6);
    const vars = {}, defs = [], parts = [];
    chunk.forEach((it, k) => {
      vars['m' + k] = Number(it.id.slice(2));
      defs.push(`$m${k}: Int`);
      parts.push(`b${k}: Page(perPage: 1) { media(id: $m${k}, type: MANGA) { ${AL_FIELDS} recommendations(sort: RATING_DESC, perPage: 10) { nodes { rating mediaRecommendation { ${AL_FIELDS} type isAdult } } } } }`);
    });
    let data;
    try { data = await al(`query(${defs.join(', ')}) { ${parts.join(' ')} }`, vars); }
    catch (err) { if (Object.keys(out).length) break; throw err; }
    chunk.forEach((it, k) => {
      const pg = data['b' + k];
      const m = (pg && pg.media && pg.media[0]) || null;
      const slim = m && {
        v: 2, id: m.id, title: m.title, genres: m.genres || [],
        recs: ((m.recommendations && m.recommendations.nodes) || [])
          .filter(n => n.mediaRecommendation && !n.mediaRecommendation.isAdult && n.mediaRecommendation.type === 'MANGA')
          .map(n => ({ rating: n.rating || 0, m: { ...n.mediaRecommendation, isAdult: undefined, type: undefined } })),
      };
      alCachePut(it.id, slim);
      out[it.id] = slim;
    });
  }
  return out;
}

async function buildMangaPicks() {
  const items = Object.values(state.items).filter(i => isManga(i) && /^mg\d+$/.test(i.id));
  const key = items.map(i => i.id + i.status + i.myRating).sort().join();
  if (!items.length) { discM.picks = []; discM.genres = []; discM.key = key; return; }
  if (key === discM.key && !discM.error) return;
  discM.loading = true; discM.error = ''; drawDiscover();
  try {
    const matched = await matchManga(items);
    const owned = new Set(items.map(i => Number(i.id.slice(2))));
    const ownedNames = new Set(items.map(i => normTitle(i.title)));
    const ownedSeries = new Set(items.map(i => seriesKey(i.title)).filter(k => k.length >= 4));
    Object.values(matched).forEach(m => { if (m) { owned.add(m.id); ownedNames.add(normTitle(m.title.english)); ownedNames.add(normTitle(m.title.romaji)); seriesKeys(m).forEach(k => ownedSeries.add(k)); } });
    const g = {};
    const picks = new Map();
    for (const it of items) {
      const m = matched[it.id];
      if (!m) continue;
      const w = itemWeight(it);
      m.genres.forEach(x => { g[x] = (g[x] || 0) + w; });
      if (w <= 0) continue;
      for (const r of m.recs) {
        const rm = r.m;
        if (owned.has(rm.id) || ownedNames.has(normTitle(rm.title.english)) || ownedNames.has(normTitle(rm.title.romaji))) continue;
        if (seriesKeys(rm).some(k => ownedSeries.has(k))) continue;
        const p = picks.get(rm.id) || { m: rm, score: 0, because: null, bw: -1 };
        p.score += w * Math.log2(2 + Math.max(0, r.rating));
        if (w > p.bw) { p.bw = w; p.because = it.title; }
        picks.set(rm.id, p);
      }
    }
    const top = Math.max(1, ...Object.values(g));
    for (const p of picks.values()) {
      const fit = (p.m.genres || []).reduce((a, x) => a + Math.max(0, g[x] || 0), 0) / top;
      p.score *= 1 + 0.15 * fit;
      p.score += (p.m.averageScore || 60) / 100;
    }
    discM.genres = Object.entries(g).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k]) => k);
    const seen = new Set();
    discM.picks = [...picks.values()].sort((a, b) => b.score - a.score).filter(p => {
      const ks = seriesKeys(p.m);
      if (ks.some(k => seen.has(k))) return false;
      ks.forEach(k => seen.add(k));
      return true;
    }).slice(0, 40);
    if (discM.pick && !discM.genres.includes(discM.pick)) discM.pick = '';
    discM.key = key;
  } catch (err) {
    discM.error = err.message;
  }
  discM.loading = false;
  drawDiscover();
}

// A manga pick poster: links straight to its AniList-backed manga page, with its own hide.
function mangaPickTile(m, sub) {
  const sc = m.averageScore ? m.averageScore / 10 : null;
  const scHTML = sc ? `<span class="pill al ${rClass(sc)}" title="AniList score">${fmt(sc)}<small>AL</small></span>` : '';
  const id = 'mg' + m.id;
  return `<a class="tile" href="#/title/${id}">
    <div class="tposter">${posterHTML(m.coverImage && m.coverImage.large, 'fill', alName(m))}${scHTML ? `<span class="tl">${scHTML}</span>` : ''}<button type="button" class="hidebtn" data-mghide="${id}" data-title="${esc(alName(m))}" aria-label="Not interested">&times;</button></div>
    <div class="tname">${esc(alName(m))}</div>
    <div class="tsub">${esc(sub)}</div>
  </a>`;
}

async function loadBrowse(genre) {
  disc.browse = genre; disc.browseList = null; disc.browseErr = ''; disc.browseLoading = true;
  drawDiscover();
  const ck = genre || '__trending';
  try {
    if (!alMem.has(ck)) {
      const q = genre
        ? `query($g: String) { Page(perPage: 30) { media(type: ANIME, genre: $g, isAdult: false, sort: [POPULARITY_DESC]) { ${AL_FIELDS} } } }`
        : `query { Page(perPage: 30) { media(type: ANIME, isAdult: false, sort: [TRENDING_DESC]) { ${AL_FIELDS} } } }`;
      const data = await al(q, genre ? { g: genre } : {});
      alMem.set(ck, data.Page.media);
    }
    if (disc.browse === genre) disc.browseList = alMem.get(ck);
  } catch (err) {
    if (disc.browse === genre) disc.browseErr = err.message;
  }
  if (disc.browse === genre) { disc.browseLoading = false; drawDiscover(); }
}

const notHidden = m => !(state.hidden[m.id] && state.hidden[m.id].on);
const hiddenCount = () => Object.values(state.hidden).filter(h => h.on).length;
// The score badge on an AniList poster: the IMDb rating when we already know which IMDb
// show it is (so it matches the show page), otherwise AniList's own score, marked "AL".
function scoreBadge(m) {
  let tt = null;
  try { tt = localStorage.getItem(CACHE_PREFIX + 'almap2.' + m.id); } catch {}
  if (!tt) { const lib = libraryMatch(m); if (lib) tt = lib.id; }
  if (tt && tt.startsWith('tt')) {
    const c = cacheRead(tt), it = state.items[tt];
    const r = num(c && c.d ? c.d.imdbRating : it ? it.imdbRating : null);
    if (r != null) return `<span class="pill ${rClass(r)}">${fmt(r)}</span>`;
  }
  const sc = m.averageScore ? m.averageScore / 10 : null;
  return sc ? `<span class="pill al ${rClass(sc)}" title="AniList score">${fmt(sc)}<small>AL</small></span>` : '';
}

function alTile(m, sub, opts = {}) {
  const hide = opts.hide !== false;
  const sc = scoreBadge(m);
  return `<a class="tile" href="#/library" data-q="${esc(alName(m))}" data-al="${m.id}" data-en="${esc((m.title && m.title.english) || '')}" data-ro="${esc((m.title && m.title.romaji) || '')}" data-movie="${m.format === 'MOVIE' ? 1 : ''}" data-year="${m.seasonYear || ''}">
    <div class="tposter">${posterHTML(m.coverImage && m.coverImage.large, 'fill', alName(m))}${sc ? `<span class="tl">${sc}</span>` : ''}${hide ? `<button type="button" class="hidebtn" data-hide="${m.id}" data-title="${esc(alName(m))}" aria-label="Not interested">&times;</button>` : ''}${opts.tr ? `<span class="tr">${opts.tr}</span>` : ''}${noteBadge(null, m.title && m.title.english, m.title && m.title.romaji)}</div>
    <div class="tname">${esc(alName(m))}</div>
    <div class="tsub">${esc(sub)}</div>
  </a>`;
}

function notOwned(m) {
  const o = disc.owned;
  if (!o) return !Object.values(state.items).some(i => normTitle(i.title) === normTitle(alName(m)));
  return !o.ids.has(m.id) && !o.names.has(normTitle(m.title.english)) && !o.names.has(normTitle(m.title.romaji)) && !seriesKeys(m).some(k => o.series.has(k));
}

let pickKind = '', pickGenre = '', pickResult = null, pickSrc = '', pickNew = null, pickBusy = false;
const planItems = () => Object.values(state.items).filter(i => i.status === 'plan' && !isManga(i));
function randomPick() {
  let pool = planItems();
  if (pickKind) pool = pool.filter(i => i.type === pickKind);
  if (pickGenre) pool = pool.filter(i => genresOf(i.id).includes(pickGenre));
  if (pool.length > 1 && pickResult) pool = pool.filter(i => i.id !== pickResult);
  pickResult = pool.length ? pool[Math.floor(Math.random() * pool.length)].id : '';
}

// "Something new": your personal picks first, then popular AniList shows.
async function randomNew() {
  const fits = m => notHidden(m) && (!pickKind || (pickKind === 'movie') === (m.format === 'MOVIE'))
    && (!pickGenre || (m.genres || []).includes(pickGenre)) && notOwned(m) && (!pickNew || m.id !== pickNew.id);
  let pool = disc.picks.map(p => p.m).filter(fits).slice(0, 30);
  if (pool.length < 3) {
    pickBusy = true; drawDiscover();
    try {
      const fmt = pickKind === 'movie' ? '[MOVIE]' : pickKind === 'series' ? '[TV, TV_SHORT, ONA]' : '[TV, TV_SHORT, ONA, MOVIE]';
      const page = 1 + Math.floor(Math.random() * 6);
      const data = await al(`query($p: Int${pickGenre ? ', $g: String' : ''}) { Page(page: $p, perPage: 50) { media(type: ANIME, isAdult: false, sort: [POPULARITY_DESC], format_in: ${fmt}${pickGenre ? ', genre: $g' : ''}) { ${AL_FIELDS} } } }`, pickGenre ? { g: pickGenre, p: page } : { p: page });
      pool = pool.concat(data.Page.media.filter(fits));
    } catch (err) { toast(err.message); }
    pickBusy = false;
  }
  pickNew = pool.length ? pool[Math.floor(Math.random() * pool.length)] : false;
  drawDiscover();
}

// A chevron used on the reveal card's "Open" affordance.
const PICK_CHEV = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const PICK_SPARK = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3l1.8 5L19 10l-5.2 1.9L12 17l-1.8-5.1L5 10l5.2-2z" fill="currentColor"/><path d="M18.5 15l.7 2 2 .8-2 .8-.7 2-.8-2-2-.8 2-.8z" fill="currentColor" opacity="0.75"/></svg>';

// The cinematic reveal card shared by both "My list" and "Something new".
function pickReveal(o) {
  const attrs = o.data ? Object.entries(o.data).map(([k, v]) => `data-${k}="${esc(v)}"`).join(' ') : '';
  return `<a class="pickshow reveal" href="${o.href}" ${attrs}>
    ${o.cover ? `<div class="pickglow" style="background-image:url('${esc(o.cover)}')"></div>` : ''}
    <div class="pickrow">
      <div class="pickposter">${posterHTML(o.cover, 'big', o.title)}${o.score ? `<span class="tl">${o.score}</span>` : ''}</div>
      <div class="pickinfo">
        <div class="pickeyebrow">Tonight’s pick</div>
        <div class="pickname">${esc(o.title)}</div>
        ${o.meta ? `<div class="pickmeta">${esc(o.meta)}</div>` : ''}
        ${o.genres ? `<div class="pickgenres">${o.genres.map(g => `<span class="pickgenre">${esc(g)}</span>`).join('')}</div>` : ''}
        <span class="pickcta">${o.cta || 'Open'}${PICK_CHEV}</span>
      </div>
    </div>
  </a>`;
}

function pickHTML() {
  const plan = planItems();
  const src = pickSrc || (plan.length ? 'list' : 'new');
  const genres = src === 'list' ? [...new Set(plan.flatMap(i => genresOf(i.id)))].sort() : AL_GENRES;
  if (pickGenre && !genres.includes(pickGenre)) pickGenre = '';
  let stage = '', shown = false;
  if (src === 'list') {
    const it = pickResult ? state.items[pickResult] : null;
    if (!plan.length) stage = `<div class="pickmsg"><p class="sub">Your <strong>Plan to watch</strong> list is empty. Add shows to it, or try <strong>Something new</strong>.</p></div>`;
    else if (pickResult === '') stage = `<div class="pickmsg"><p class="sub">Nothing in Plan to watch matches that. Try another filter.</p></div>`;
    else if (it) {
      shown = true;
      stage = pickReveal({
        href: `#/title/${it.id}`,
        cover: it.poster,
        title: it.title,
        meta: [it.year, it.type === 'movie' ? 'Movie' : 'Series'].filter(Boolean).join(' · '),
        genres: genresOf(it.id).slice(0, 3),
        score: num(it.imdbRating) != null ? pill(num(it.imdbRating)) : '',
      });
    }
  } else if (pickBusy) {
    stage = `<div class="pickmsg loadingrow"><span class="spin1"></span><p class="sub">Finding something…</p></div>`;
  } else if (pickNew === false) {
    stage = `<div class="pickmsg"><p class="sub">Couldn’t find anything new that matches. Try another genre.</p></div>`;
  } else if (pickNew) {
    shown = true;
    const m = pickNew;
    stage = pickReveal({
      href: '#/library',
      data: { q: alName(m), al: m.id, en: (m.title && m.title.english) || '', ro: (m.title && m.title.romaji) || '', movie: m.format === 'MOVIE' ? 1 : '', year: m.seasonYear || '' },
      cover: m.coverImage && m.coverImage.large,
      title: alName(m),
      meta: [m.seasonYear, m.format === 'MOVIE' ? 'Movie' : 'Series'].filter(Boolean).join(' · '),
      genres: (m.genres || []).slice(0, 3),
      score: scoreBadge(m),
      cta: 'See details',
    });
  }
  // Nothing picked yet (mainly the "Something new" source before a tap): a clean prompt.
  if (!stage) {
    stage = `<div class="pickempty">
      <div class="pickh">${src === 'list' ? 'One from your list' : 'Something new'}</div>
      <p class="sub">Can’t decide? Tap Pick for me and I’ll choose.</p>
    </div>`;
  }
  const disabled = pickBusy || (src === 'list' && !plan.length);
  return `<section class="card pick">
    <h3>What should I watch?</h3>
    <div class="seg pickseg">${[['list', 'My list'], ['new', 'Something new']].map(([k, l]) => `<button type="button" data-src="${k}" class="${src === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="chips flush" id="pickkind">${[['', 'Anything'], ['series', 'Series'], ['movie', 'Movie']].map(([k, l]) => `<button type="button" data-kind="${k}" class="${pickKind === k ? 'on' : ''}">${l}</button>`).join('')}
      ${genres.length ? `<select id="pickgenre" class="chipselect" aria-label="Genre"><option value="">Any genre</option>${genres.map(g => `<option ${g === pickGenre ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select>` : ''}</div>
    <div class="pickstage">${stage}</div>
    <div class="btnrow"><button type="button" class="btn pickgo" id="dopick" ${disabled ? 'disabled' : ''}>${PICK_SPARK}<span>${shown ? 'Pick again' : 'Pick for me'}</span></button></div>
  </section>`;
}

const SEASONS = ['WINTER', 'SPRING', 'SUMMER', 'FALL'];
function seasonAt(offset) {
  const d = new Date();
  let i = Math.floor(d.getMonth() / 3) + offset, y = d.getFullYear();
  while (i > 3) { i -= 4; y++; }
  return { season: SEASONS[i], year: y, label: SEASONS[i][0] + SEASONS[i].slice(1).toLowerCase() + ' ' + y };
}
const seasonState = { which: 0, list: null, loading: false, err: '' };
async function loadSeason(which) {
  seasonState.which = which; seasonState.list = null; seasonState.err = ''; seasonState.loading = true;
  drawDiscover();
  const { season, year } = seasonAt(which);
  const ck = `season:${season}:${year}`;
  try {
    if (!alMem.has(ck)) {
      const data = await al(`query($s: MediaSeason, $y: Int) { Page(perPage: 40) { media(type: ANIME, season: $s, seasonYear: $y, isAdult: false, sort: [POPULARITY_DESC], format_in: [TV, TV_SHORT, ONA, MOVIE]) { ${AL_FIELDS} startDate { month day } } } }`, { s: season, y: year });
      alMem.set(ck, data.Page.media);
    }
    if (seasonState.which === which) seasonState.list = alMem.get(ck);
  } catch (err) { if (seasonState.which === which) seasonState.err = err.message; }
  if (seasonState.which === which) { seasonState.loading = false; drawDiscover(); }
}
function seasonHTML() {
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const body = seasonState.loading ? '<div class="loading">Loading…</div>'
    : seasonState.err ? `<div class="notice err">${esc(seasonState.err)}</div>`
    : seasonState.list ? `<div class="grid">${seasonState.list.filter(notHidden).map(m => alTile(m,
        seasonState.which === 1 && m.startDate && m.startDate.month ? `Starts ${MON[m.startDate.month - 1]}${m.startDate.day ? ' ' + m.startDate.day : ''}` : (m.genres || []).slice(0, 2).join(' · '))).join('')}</div>` : '';
  return `<h2 class="sec">Season chart</h2>
    <div class="chips" id="seasonsel">${[0, 1].map(w => `<button type="button" data-season="${w}" class="${seasonState.which === w ? 'on' : ''}">${w ? 'Next' : 'This season'} · ${seasonAt(w).label}</button>`).join('')}</div>
    ${body}`;
}

function drawDiscover() {
  if (parseRoute().name !== 'discover') return;
  const hasLib = Object.keys(state.items).length > 0;
  let picksHTML = '';
  if (hasLib) {
    if (disc.loading && !disc.picks.length) picksHTML = `<div class="loading">Finding picks for you…</div>`;
    else if (disc.error && !disc.picks.length) picksHTML = `<div class="notice err">${esc(disc.error)}</div>`;
    else {
      const list = disc.picks.filter(p => notHidden(p.m) && (!disc.pick || (p.m.genres || []).includes(disc.pick))).slice(0, 18);
      picksHTML = list.length
        ? `<div class="grid">${list.map(p => alTile(p.m, 'Like ' + p.because)).join('')}</div>`
        : `<p class="hint">${disc.picks.length ? 'No picks in this genre yet.' : 'Rate a few shows you’ve watched and picks will show up here.'}</p>`;
    }
  }
  const hasManga = Object.values(state.items).some(isManga);
  let mangaPicksHTML = '';
  if (hasManga) {
    if (discM.loading && !discM.picks.length) mangaPicksHTML = `<div class="loading">Finding manga for you…</div>`;
    else if (discM.error && !discM.picks.length) mangaPicksHTML = `<div class="notice err">${esc(discM.error)}</div>`;
    else {
      const list = discM.picks.filter(p => notHiddenM(p.m) && (!discM.pick || (p.m.genres || []).includes(discM.pick))).slice(0, 18);
      mangaPicksHTML = list.length
        ? `<div class="grid">${list.map(p => mangaPickTile(p.m, 'Like ' + p.because)).join('')}</div>`
        : `<p class="hint">${discM.picks.length ? 'No manga picks in this genre yet.' : 'Add and rate some manga and picks will show up here.'}</p>`;
    }
  }
  const bl = disc.browseList ? disc.browseList.filter(m => notOwned(m) && notHidden(m)).slice(0, 24) : [];
  view.innerHTML = `
    ${pickHTML()}
    ${hasLib ? `
      <h2 class="sec">Your top genres</h2>
      ${disc.genres.length ? `<div class="chips" id="pickg"><button type="button" data-g="" class="${disc.pick ? '' : 'on'}">All</button>${disc.genres.map(x => `<button type="button" data-g="${esc(x)}" class="${disc.pick === x ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>` : `<p class="hint">${disc.loading ? 'Working it out…' : 'Rate some shows to see your top genres.'}</p>`}
      <h2 class="sec">Picks for you</h2>
      ${picksHTML}` : `<div class="notice">Add and rate a few shows in your library to get personal picks. Here’s what’s popular in the meantime.</div>`}
    ${hasManga ? `
      <h2 class="sec">Manga picks for you</h2>
      ${discM.genres.length ? `<div class="chips" id="pickmg"><button type="button" data-mg="" class="${discM.pick ? '' : 'on'}">All</button>${discM.genres.map(x => `<button type="button" data-mg="${esc(x)}" class="${discM.pick === x ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>` : ''}
      ${mangaPicksHTML}` : ''}
    ${seasonHTML()}
    <h2 class="sec">${disc.browse ? 'Popular in ' + esc(disc.browse) : 'Trending now'}</h2>
    <div class="chips" id="browseg"><button type="button" data-b="" class="${disc.browse ? '' : 'on'}">Trending</button>${AL_GENRES.map(x => `<button type="button" data-b="${esc(x)}" class="${disc.browse === x ? 'on' : ''}">${esc(x)}</button>`).join('')}</div>
    ${disc.browseLoading ? '<div class="loading">Loading…</div>' : disc.browseErr ? `<div class="notice err">${esc(disc.browseErr)}</div>` : `<div class="grid">${bl.map(m => alTile(m, (m.genres || []).slice(0, 2).join(' · '))).join('')}</div>`}
    <p class="foot">Recommendations from <a href="https://anilist.co" target="_blank" rel="noopener">AniList</a>.</p>`;

  view.querySelectorAll('[data-g]').forEach(b => b.addEventListener('click', () => { disc.pick = b.dataset.g; drawDiscover(); }));
  view.querySelectorAll('[data-mg]').forEach(b => b.addEventListener('click', () => { discM.pick = b.dataset.mg; drawDiscover(); }));
  view.querySelectorAll('[data-mghide]').forEach(b => b.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    const id = b.dataset.mghide;
    state.hidden[id] = { on: true, t: Date.now(), title: b.dataset.title || '' };
    save();
    drawDiscover();
    toast('Hidden from For You', { label: 'Undo', run: () => { state.hidden[id] = { ...state.hidden[id], on: false, t: Date.now() }; save(); drawDiscover(); } });
  }));
  const pickSrcNow = () => pickSrc || (planItems().length ? 'list' : 'new');
  view.querySelectorAll('[data-src]').forEach(b => b.addEventListener('click', () => { pickSrc = b.dataset.src; drawDiscover(); }));
  view.querySelectorAll('[data-kind]').forEach(b => b.addEventListener('click', () => { pickKind = b.dataset.kind; pickResult = null; pickNew = null; drawDiscover(); }));
  const pg = $('#pickgenre');
  if (pg) pg.addEventListener('change', () => { pickGenre = pg.value; pickResult = null; pickNew = null; drawDiscover(); });
  const dp = $('#dopick');
  if (dp) dp.addEventListener('click', () => { if (pickSrcNow() === 'list') { randomPick(); drawDiscover(); } else randomNew(); });
  view.querySelectorAll('[data-season]').forEach(b => b.addEventListener('click', () => loadSeason(Number(b.dataset.season))));
  view.querySelectorAll('[data-b]').forEach(b => b.addEventListener('click', () => loadBrowse(b.dataset.b)));
  view.querySelectorAll('[data-q]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault();
    const hb = e.target.closest('[data-hide]');
    if (hb) {
      e.stopPropagation();
      const id = hb.dataset.hide;
      state.hidden[id] = { on: true, t: Date.now(), title: hb.dataset.title || '' };
      if (pickNew && String(pickNew.id) === id) pickNew = null;
      save();
      drawDiscover();
      toast('Hidden from For You', { label: 'Undo', run: () => { state.hidden[id] = { ...state.hidden[id], on: false, t: Date.now() }; save(); drawDiscover(); } });
      return;
    }
    openAniList(a);
  }));
}

// Find an AniList show on IMDb and open its page; fall back to Search if that fails.
let opening = false;
async function openAniList(a) {
  const alId = a.dataset.al;
  const key = CACHE_PREFIX + 'almap2.' + alId;
  let tt = null;
  try { tt = localStorage.getItem(key); } catch {}
  if (tt) { location.hash = '#/title/' + tt; return; }
  // Not on IMDb (or no OMDb key): open the AniList version of the page instead.
  const fallback = () => {
    try { localStorage.setItem(key, 'al' + alId); } catch {}
    location.hash = '#/title/al' + alId;
  };
  if (!/^\d+$/.test(alId)) return;
  if (!state.apiKey) return fallback();
  if (opening) return;
  opening = true;
  a.classList.add('busy');
  try {
    const d = await findOnImdb({ titles: [a.dataset.en, a.dataset.ro].filter(Boolean), movie: !!a.dataset.movie, year: a.dataset.year });
    if (d && d.imdbID) {
      try { localStorage.setItem(key, d.imdbID); } catch {}
      location.hash = '#/title/' + d.imdbID;
    } else fallback();
  } catch (err) {
    if (err.kind === 'network') toast('No connection.');
    else fallback();
  } finally {
    opening = false;
    a.classList.remove('busy');
  }
}

function viewDiscover() {
  drawDiscover();
  buildPicks();
  buildMangaPicks();
  if (!disc.browseList && !disc.browseLoading && !disc.browseErr) loadBrowse(disc.browse);
  if (!seasonState.list && !seasonState.loading && !seasonState.err) loadSeason(seasonState.which);
}

/* ---------------- Friends ----------------
   Your profile (name, top 5, watching now) lives in its own secret gist; its id
   is your friend code. Friends' profiles are read from GitHub by that code. */

const PROFILE_FILE = 'anilog-profile.json';
const friendData = new Map(); // code -> { p, t, err }

function profileOf(s) {
  const card = it => ({ id: it.id, title: it.title, year: it.year, poster: it.poster, myRating: it.myRating });
  const top5 = s.rank.slice(0, 5).map(id => s.items[id]).filter(Boolean).map(card);
  const watching = Object.values(s.items).filter(i => i.status === 'watching')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 12).map(card);
  // Shows bulk-imported and not touched since don't count as activity.
  const activity = Object.values(s.items).filter(it => !(it.importedAt && (it.updatedAt || 0) - it.importedAt < 60000)).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 15)
    .map(it => ({ ...card(it), status: it.status, at: it.updatedAt || it.addedAt }));
  const recs = (s.sent || []).slice(-30);
  const st = computeStats(s);
  const stats = { week: Math.round(st.week), month: Math.round(st.month), year: Math.round(st.year), streak: st.streak, genres: st.genres };
  const SC = { watched: 'w', watching: 'a', plan: 'p' };
  const lib = Object.values(s.items).map(it => [it.id, SC[it.status] || 'p', it.myRating == null ? 0 : it.myRating, it.title.slice(0, 80), it.note || '', it.poster || '']);
  const hearts = Object.entries(s.hearts || {}).filter(([, v]) => v.on).sort((x, y) => y[1].t - x[1].t).slice(0, 300)
    .map(([k, v]) => { const [to, id] = k.split(':'); return [to, id, v.n]; });
  return { app: 'anilog-profile', version: 1, name: s.name || syncCfg.login || 'AniLog user', top5, watching, activity, recs, stats, lib, hearts,
    watchedCount: Object.values(s.items).filter(i => i.status === 'watched').length };
}

async function pushProfile() {
  const body = JSON.stringify(profileOf(state), null, 1);
  if (body === syncCfg.profileBody && syncCfg.profileId) return;
  const content = JSON.stringify({ ...JSON.parse(body), updatedAt: Date.now() }, null, 1);
  if (!syncCfg.profileId) {
    for (let page = 1; page <= 10 && !syncCfg.profileId; page++) {
      const list = await gh(`/gists?per_page=100&page=${page}`);
      const hit = list.find(g => g.files && g.files[PROFILE_FILE]);
      if (hit) syncCfg.profileId = hit.id;
      if (list.length < 100) break;
    }
  }
  if (syncCfg.profileId) {
    try {
      await gh('/gists/' + syncCfg.profileId, { method: 'PATCH', body: JSON.stringify({ files: { [PROFILE_FILE]: { content } } }) });
    } catch (err) {
      if (err.kind !== 'notfound') throw err;
      syncCfg.profileId = '';
    }
  }
  if (!syncCfg.profileId) {
    const made = await gh('/gists', { method: 'POST', body: JSON.stringify({
      description: 'AniLog profile (top 5 and watching now, shared with friends)', public: false,
      files: { [PROFILE_FILE]: { content } },
    }) });
    syncCfg.profileId = made.id;
  }
  syncCfg.profileBody = body;
  saveSyncCfg();
}

async function fetchFriend(code) {
  const headers = { Accept: 'application/vnd.github+json' };
  if (syncCfg.token) headers.Authorization = 'Bearer ' + syncCfg.token;
  let res;
  try { res = await fetch('https://api.github.com/gists/' + code, { headers, cache: 'no-store' }); }
  catch { throw new ApiError('No connection', 'network'); }
  if (res.status === 404) throw new ApiError('No profile found for that code.', 'notfound');
  if (res.status === 403 || res.status === 429) throw new ApiError('GitHub is limiting requests. Try again later.', 'limit');
  if (!res.ok) throw new ApiError(`GitHub error ${res.status}`, 'other');
  const g = await res.json();
  const f = g.files && g.files[PROFILE_FILE];
  if (!f) throw new ApiError('That code isn’t an AniLog profile.', 'notfound');
  let text = f.content;
  if (f.truncated && f.raw_url) text = await (await fetch(f.raw_url)).text();
  const p = JSON.parse(text);
  if (!p || p.app !== 'anilog-profile') throw new ApiError('That code isn’t an AniLog profile.', 'notfound');
  const clean = list => (Array.isArray(list) ? list : []).filter(c => c && /^(tt|al|mg)\d+$/.test(c.id)).slice(0, 12)
    .map(c => ({ id: c.id, title: String(c.title || ''), year: String(c.year || ''), poster: cleanPoster(c.poster), myRating: Number.isInteger(c.myRating) ? c.myRating : null }));
  const activity = (Array.isArray(p.activity) ? p.activity : []).filter(c => c && /^(tt|al|mg)\d+$/.test(c.id) && STATUS_LABEL[c.status]).slice(0, 15)
    .map(c => ({ ...clean([c])[0], status: c.status, at: Number(c.at) || 0 }));
  const recs = (Array.isArray(p.recs) ? p.recs : []).filter(r => r && /^(tt|al|mg)\d+$/.test(r.id) && typeof r.to === 'string').slice(-30)
    .map(r => ({ to: r.to, id: r.id, title: String(r.title || ''), year: String(r.year || ''), poster: cleanPoster(r.poster), at: Number(r.at) || 0 }));
  const ps = p.stats && typeof p.stats === 'object' ? p.stats : null;
  const stats = ps ? { week: Number(ps.week) || 0, month: Number(ps.month) || 0, year: Number(ps.year) || 0, streak: Number(ps.streak) || 0,
    genres: (Array.isArray(ps.genres) ? ps.genres : []).filter(g => typeof g === 'string').slice(0, 3) } : null;
  const LS = { w: 'watched', a: 'watching', p: 'plan' };
  const lib = (Array.isArray(p.lib) ? p.lib : []).filter(e => Array.isArray(e) && /^(tt|al|mg)\d+$/.test(e[0]) && LS[e[1]]).slice(0, 5000)
    .map(e => ({ id: e[0], status: LS[e[1]], rating: Number.isInteger(e[2]) && e[2] >= 1 && e[2] <= 10 ? e[2] : null, title: String(e[3] || ''), note: String(e[4] || '').slice(0, NOTE_MAX), poster: cleanPoster(e[5]) }));
  const hearts = (Array.isArray(p.hearts) ? p.hearts : []).filter(h => Array.isArray(h) && typeof h[0] === 'string' && /^(tt|al|mg)\d+$/.test(h[1]) && typeof h[2] === 'string').slice(0, 300)
    .map(h => [h[0], h[1], h[2]]);
  return { name: String(p.name || 'Friend').slice(0, 40), top5: clean(p.top5).slice(0, 5), watching: clean(p.watching), activity, recs, stats, lib, hearts,
    watchedCount: Number(p.watchedCount) || 0, updatedAt: Number(p.updatedAt) || 0 };
}

async function loadFriend(code, force = false) {
  const cur = friendData.get(code);
  if (cur && cur.loading) return;
  const beforeLib = JSON.stringify((friendProfile(code) || {}).lib || null);
  if (cur && cur.p && !force && Date.now() - cur.t < 5 * 60 * 1000) return;
  friendData.set(code, { ...(cur || {}), loading: true });
  try {
    const p = await fetchFriend(code);
    friendData.set(code, { p, t: Date.now() });
    try { localStorage.setItem(CACHE_PREFIX + 'friend.' + code, JSON.stringify(p)); } catch {}
    const f = state.friends.find(x => x.code === code);
    if (f && f.name !== p.name) { f.name = p.name; save(); }
  } catch (err) {
    let old = null;
    try { old = JSON.parse(localStorage.getItem(CACHE_PREFIX + 'friend.' + code)); } catch {}
    friendData.set(code, { p: (cur && cur.p) || old, t: Date.now(), err: err.message });
  }
  noteIdx = null;
  drawFriends();
  const rt = parseRoute().name;
  const typing = document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
  if (rt === 'library' && !typing && JSON.stringify((friendProfile(code) || {}).lib || null) !== beforeLib) render();
  if (parseRoute().name === 'title') { drawFriendsSeen(); if (!$('#noteinput')) drawNote(); }
  if (parseRoute().name === 'friend' && parseRoute().code === code) drawFriendPage(code);
}

function codeFrom(text) {
  const m = String(text || '').match(/[0-9a-f]{20,40}/i);
  return m ? m[0].toLowerCase() : '';
}

async function addFriend(raw) {
  const code = codeFrom(raw);
  const st = $('#friendmsg');
  const say = (t, bad) => { if (st) { st.className = 'sub ' + (bad ? 'bad' : 'ok'); st.textContent = t; } else toast(t); };
  if (!code) return say('That doesn’t look like a friend code or link.', true);
  if (code === syncCfg.profileId) return say('That’s your own code.', true);
  if (state.friends.some(f => f.code === code)) return say('Already in your friends.', false);
  say('Looking up…', false);
  try {
    const p = await fetchFriend(code);
    state.friends.push({ code, name: p.name });
    friendData.set(code, { p, t: Date.now() });
    save();
    toast(`Added ${p.name}`);
    drawFriends();
  } catch (err) { say(err.message, true); }
}

function shareLink() {
  return location.origin + location.pathname + '#/friends/add/' + syncCfg.profileId;
}

let friendFilter = 'watched';
function viewFriendPage(code) {
  if (!state.friends.some(f => f.code === code)) { view.innerHTML = '<div class="empty"><p>That person isn’t in your friends.</p></div>'; return; }
  friendFilter = 'watched';
  drawFriendPage(code);
  loadFriend(code);
}
function drawFriendPage(code) {
  const f = state.friends.find(x => x.code === code);
  if (!f) return;
  const p = friendProfile(code);
  const name = (p && p.name) || f.name || 'Friend';
  titleEl.textContent = name;
  if (!p) { view.innerHTML = '<div class="loading">Loading…</div>'; return; }
  if (!Array.isArray(p.lib)) { view.innerHTML = `<div class="empty"><p>${esc(name)}’s full list shows up once they open the updated app.</p></div>`; return; }
  const counts = { watched: 0, watching: 0, plan: 0 };
  p.lib.forEach(e => counts[e.status]++);
  const filters = [['watched', 'Watched'], ['watching', 'Watching'], ['plan', 'Plan']];
  const rankOf = new Map((p.top5 || []).map((c, i) => [c.id, i + 1]));
  const list = p.lib.filter(e => e.status === friendFilter)
    .sort((a, b) => (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title));
  const mine = id => state.items[id];
  view.innerHTML = `
    ${p.stats ? `<p class="sub fpagestats">${fmtHours(p.stats.week)} this week · ${p.stats.streak}-day streak${p.stats.genres.length ? ' · loves ' + esc(p.stats.genres.join(', ')) : ''}</p>` : ''}
    <div class="seg">${filters.map(([k, l]) => `<button type="button" data-ff="${k}" class="${k === friendFilter ? 'on' : ''}">${l} <span class="count">${counts[k]}</span></button>`).join('')}</div>
    ${list.length ? `<div class="grid">${list.map(e => tileHTML(`#/title/${e.id}`, {
      poster: e.poster, title: e.title,
      sub: e.note ? `“${e.note}”` : mine(e.id) ? `You: ${STATUS_LABEL[mine(e.id).status]}` : '',
      tl: rankOf.has(e.id) ? `<span class="rk">${rankOf.get(e.id)}</span>` : '',
      tr: e.rating ? `<span class="you">★ ${e.rating}</span>` : '',
    })).join('')}</div>` : `<div class="empty"><p>Nothing here yet.</p></div>`}`;
  view.querySelectorAll('[data-ff]').forEach(b => b.addEventListener('click', () => { friendFilter = b.dataset.ff; drawFriendPage(code); }));
}
function miniRow(list, ranked) {
  return `<div class="mini">${list.map((c, i) => `<a class="mtile" href="#/title/${c.id}">
    <div class="tposter">${posterHTML(c.poster, 'fill', c.title)}${ranked ? `<span class="rk">${i + 1}</span>` : ''}${c.myRating != null ? `<span class="tr"><span class="you">★ ${c.myRating}</span></span>` : ''}</div>
    <div class="tname">${esc(c.title)}</div></a>`).join('')}</div>`;
}

const compareOpen = new Set();
function compareHTML(p) {
  const mine = state.rank.slice(0, 5).map(id => state.items[id]).filter(Boolean);
  const theirs = p.top5;
  const shared = new Set(mine.map(i => i.id).filter(id => theirs.some(t => t.id === id)));
  const cell = c => c ? `<a class="cmpcell ${shared.has(c.id) ? 'same' : ''}" href="#/title/${c.id}">${posterHTML(c.poster, '', c.title)}<span>${esc(c.title)}</span></a>` : '<span class="cmpcell empty">—</span>';
  const rows = Array.from({ length: 5 }, (_, i) => `<div class="cmprow"><span class="cmpn">${i + 1}</span>${cell(mine[i])}${cell(theirs[i])}</div>`).join('');
  const both = Object.values(state.items).filter(i => theirs.some(t => t.id === i.id)).length;
  return `<div class="cmp"><div class="cmprow cmphead"><span class="cmpn"></span><span>You</span><span>${esc(p.name)}</span></div>${rows}
    <p class="sub">${shared.size ? `${shared.size} in both top 5s (highlighted).` : 'No shows in both top 5s.'}${both ? ` ${both} of their top 5 ${both === 1 ? 'is' : 'are'} in your library.` : ''}</p></div>`;
}

function drawFriends() {
  if (parseRoute().name !== 'friends') return;
  const mine = syncCfg.token
    ? (syncCfg.profileId
      ? `<p class="sub">Friends add you with this link. It shows your name, top 5 and what you’re watching.</p>
         <div class="btnrow"><button type="button" class="btn" id="sharecode">Share my link</button><button type="button" class="btn ghost" id="copycode">Copy</button></div>`
      : `<p class="sub">Setting up your profile…</p>`)
    : `<p class="sub">To let friends see your list, turn on GitHub sync first. Adding friends works without it.</p>
       <div class="btnrow"><a class="btn ghost" href="#/settings">Open Settings</a></div>`;
  const cards = state.friends.map(f => {
    const d = friendData.get(f.code) || {};
    const p = d.p;
    const head = `<div class="fhead"><a class="fopen" href="#/friend/${f.code}"><div class="avatar" style="--h:${hue(f.code)}">${initials(p ? p.name : f.name) || '?'}</div>
      <div class="meta"><div class="name">${esc(p ? p.name : f.name || 'Friend')} <span class="chev">›</span></div>
      <div class="sub">${p ? `${p.watchedCount} watched${p.updatedAt ? ' · updated ' + ago(p.updatedAt) : ''}` : d.err ? '' : 'Loading…'}</div>
      ${p && p.stats ? `<div class="sub fstats">${fmtHours(p.stats.week)} this week · ${p.stats.streak}-day streak${p.stats.genres.length ? ' · loves ' + esc(p.stats.genres.join(', ')) : ''}</div>` : ''}</div></a>
      <button type="button" class="link danger" data-unfriend="${f.code}">Remove</button></div>`;
    const err = d.err ? `<p class="sub bad">${esc(d.err)}${p ? ' Showing the last saved copy.' : ''}</p>` : '';
    const body = p ? `
      <div class="lbl fl">Top 5</div>
      ${p.top5.length ? miniRow(p.top5, true) : '<p class="sub">Hasn’t ranked anything yet.</p>'}
      <div class="lbl fl">Watching now</div>
      ${p.watching.length ? miniRow(p.watching, false) : '<p class="sub">Not watching anything right now.</p>'}` : '';
    const cmp = p && compareOpen.has(f.code) ? compareHTML(p) : '';
    const cmpBtn = p ? `<div class="btnrow"><a class="btn small" href="#/friend/${f.code}">${p.lib ? `See all ${p.lib.length} shows` : 'See their list'}</a><button type="button" class="btn ghost small" data-compare="${f.code}">${compareOpen.has(f.code) ? 'Hide comparison' : 'Compare top 5s'}</button></div>` : '';
    return `<section class="card friend">${head}${err}${body}${cmpBtn}${cmp}</section>`;
  }).join('');

  // Recommendations friends sent to you
  const forMe = [];
  if (syncCfg.profileId) for (const f of state.friends) {
    const p = (friendData.get(f.code) || {}).p;
    if (!p) continue;
    for (const r of p.recs) if (r.to === syncCfg.profileId && !state.dismissed[f.code + ':' + r.id] && !state.items[r.id]) forMe.push({ ...r, from: p.name, code: f.code });
  }
  forMe.sort((a, b) => b.at - a.at);
  const recsHTML = forMe.length ? `<h2 class="sec">Recommended to you</h2>
    <div class="list">${forMe.map(r => `<div class="row">
      <a class="meta rowlink" href="#/title/${r.id}">${posterHTML(r.poster, '', r.title)}<div class="meta"><div class="name">${esc(r.title)}</div><div class="sub">From ${esc(r.from)} · ${ago(r.at)}</div></div></a>
      <button type="button" class="qclear inrow" aria-label="Dismiss" data-dismiss="${r.code}:${r.id}">&times;</button></div>`).join('')}</div>` : '';

  // Activity feed across friends
  const VERB = { watched: 'finished', watching: 'is watching', plan: 'wants to watch' };
  const feed = [];
  for (const f of state.friends) {
    const p = (friendData.get(f.code) || {}).p;
    if (p) p.activity.forEach(a => feed.push({ ...a, who: p.name }));
  }
  feed.sort((a, b) => b.at - a.at);
  const feedHTML = feed.length ? `<h2 class="sec">Activity</h2>
    <div class="list">${feed.slice(0, 25).map(a => `<a class="row" href="#/title/${a.id}">${posterHTML(a.poster, '', a.title)}
      <div class="meta"><div class="feedline"><strong>${esc(a.who)}</strong> ${VERB[a.status]} <strong>${esc(a.title)}</strong>${a.status === 'watched' && a.myRating != null ? ` <span class="you">★ ${a.myRating}</span>` : ''}</div>
      <div class="sub">${a.at ? ago(a.at) : ''}</div></div></a>`).join('')}</div>` : '';

  view.innerHTML = `
    <section class="card">
      <h3>Your profile</h3>
      ${syncCfg.token ? `<div class="field"><input id="myname" type="text" maxlength="40" placeholder="Your name" value="${esc(state.name || syncCfg.login || '')}"><button type="button" class="btn ghost" id="savename">Save</button></div>` : ''}
      ${mine}
    </section>
    <section class="card">
      <h3>Add a friend</h3>
      <p class="sub">Paste the link or code your friend sent you.</p>
      <div class="field"><input id="friendcode" type="text" placeholder="Link or code" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"><button type="button" class="btn" id="addfriend">Add</button></div>
      <p class="sub" id="friendmsg"></p>
    </section>
    ${recsHTML}
    ${cards ? `<h2 class="sec">Friends</h2>${cards}` : '<div class="empty"><p>No friends yet. Share your link, or add a friend with theirs.</p></div>'}
    ${feedHTML}`;
  view.querySelectorAll('[data-compare]').forEach(b => b.addEventListener('click', () => {
    const c = b.dataset.compare;
    if (compareOpen.has(c)) compareOpen.delete(c); else compareOpen.add(c);
    drawFriends();
  }));
  view.querySelectorAll('[data-dismiss]').forEach(b => b.addEventListener('click', () => {
    state.dismissed[b.dataset.dismiss] = true;
    save();
    drawFriends();
  }));

  const sn = $('#savename');
  if (sn) sn.addEventListener('click', () => { state.name = $('#myname').value.trim().slice(0, 40); save(); toast('Name saved'); });
  const add = $('#addfriend');
  add.addEventListener('click', () => addFriend($('#friendcode').value));
  $('#friendcode').addEventListener('keydown', e => { if (e.key === 'Enter') addFriend(e.target.value); });
  const shareBtn = $('#sharecode');
  if (shareBtn) shareBtn.addEventListener('click', async () => {
    const url = shareLink();
    try { if (navigator.share) { await navigator.share({ title: 'Add me on AniLog', url }); return; } } catch (err) { if (err && err.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { prompt('Copy your link:', url); }
  });
  const copyBtn = $('#copycode');
  if (copyBtn) copyBtn.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(shareLink()); toast('Link copied'); } catch { toast(shareLink()); }
  });
  view.querySelectorAll('[data-unfriend]').forEach(b => confirmTap(b, 'Tap again', () => {
    state.friends = state.friends.filter(f => f.code !== b.dataset.unfriend);
    save();
    drawFriends();
  }));
}

function viewFriends(r) {
  if (r && r.add) {
    const code = r.add;
    history.replaceState(null, '', '#/friends');
    drawFriends();
    addFriend(code);
  } else drawFriends();
  state.friends.forEach(f => loadFriend(f.code));
  if (syncCfg.token && !syncCfg.profileId) syncNow().then(() => drawFriends());
}

/* ---------------- Where to watch ----------------
   Official streaming links from AniList, matched by the show's title. */

const aniMem = new Map();
const REL_LABEL = { SEQUEL: 'Sequel', PREQUEL: 'Prequel', PARENT: 'Main story', SIDE_STORY: 'Side story', SPIN_OFF: 'Spin-off', ALTERNATIVE: 'Alternate' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function drawAniDetails(id, x) {
  if (detail.id !== id) return;
  const set = (sel, html) => { const el = $(sel); if (el) el.innerHTML = html; };
  if (!x) { const w = $('#where'); if (w) w.hidden = true; return; }

  // One quiet line of facts under the title
  const when = d => d && d.year ? (d.month ? MONTHS[d.month - 1] + ' ' : '') + d.year : '';
  const aired = when(x.start) && x.end && when(x.end) && when(x.end) !== when(x.start) ? `${when(x.start)} – ${when(x.end)}` : when(x.start) + (x.status === 'RELEASING' ? ' – now' : '');
  const eps = x.episodes ? `${x.episodes} ep${x.episodes === 1 ? '' : 's'}` : x.status === 'RELEASING' ? 'Airing' : '';
  set('#native', x.native && x.native !== detailInfo().title ? esc(x.native) : '');
  set('#facts', esc([x.studio, eps, aired].filter(Boolean).join(' · ')));

  // Trailer: only loads when tapped
  set('#trailerbtn', x.trailer ? '<button type="button" class="btn ghost small trailerbtn" id="playtrailer">▶ Trailer</button>' : '');
  const pb = $('#playtrailer');
  if (pb) pb.addEventListener('click', () => {
    const box = $('#trailer');
    if (box.innerHTML) { box.innerHTML = ''; pb.textContent = '▶ Trailer'; return; }
    box.innerHTML = `<div class="card trailer"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(x.trailer)}?autoplay=1&playsinline=1&rel=0" title="Trailer" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
    pb.textContent = '✕ Close trailer';
  });

  // Where to watch
  const box = $('#where');
  if (box) {
    box.hidden = false;
    box.innerHTML = `<h3>Where to watch</h3>${x.links.length
      ? `<div class="where">${x.links.map(l => `<a class="wlink" href="${esc(l.url)}" target="_blank" rel="noopener" style="--c:${esc(l.color || '#9d8cff')}">
          ${l.icon ? `<img src="${esc(l.icon)}" alt="" loading="lazy">` : '<span class="wdot"></span>'}<span>${esc(l.site)}</span>${l.language ? `<span class="wlang">${esc(l.language)}</span>` : ''}</a>`).join('')}</div>
         <p class="sub" style="margin-top:10px">Availability depends on your country.</p>`
      : '<p class="sub">No official streaming links on AniList for this one.</p>'}`;
  }

  // Related seasons and movies: one small row
  const rel = $('#related');
  if (rel) {
    if (!x.related.length) { rel.hidden = true; return; }
    rel.hidden = false;
    const chain = x.related.some(r => WO_EDGES.includes(r.rt));
    const startId = detail.id.startsWith('al') ? Number(detail.id.slice(2)) : x.alId;
    rel.innerHTML = `<div class="sechead"><h2 class="sec">Related</h2>${chain && startId ? '<button type="button" class="link" id="watchorder">Watch order</button>' : ''}</div><div class="mini relrow">${x.related.map(r => `<a class="mtile" href="#/library" data-q="${esc(r.name)}" data-al="${r.id}" data-en="${esc(r.en)}" data-ro="${esc(r.ro)}" data-movie="${r.format === 'MOVIE' ? 1 : ''}">
      <div class="tposter">${posterHTML(r.cover, 'fill', r.name)}</div><div class="tname">${esc(r.name)}</div><div class="tsub">${esc(r.label)}</div></a>`).join('')}</div>`;
    rel.querySelectorAll('[data-q]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); openAniList(a); }));
    const wo = $('#watchorder');
    if (wo) wo.addEventListener('click', () => openWatchOrder(startId));
  }
}

/* ---------------- Watch order ----------------
   Everything connected by sequel/prequel/side story/alternate links on AniList,
   in release order. Specials and music videos are left out. */

const WO_EDGES = ['PREQUEL', 'SEQUEL', 'PARENT', 'SIDE_STORY', 'ALTERNATIVE'];
async function loadFranchise(alId) {
  const ck = CACHE_PREFIX + 'wo.' + alId;
  try { const c = JSON.parse(localStorage.getItem(ck)); if (c && Date.now() - c.t < AL_TTL) return c.list; } catch {}
  const F = 'id format startDate { year month day } title { english romaji } coverImage { large } relations { edges { relationType node { id type format } } }';
  const seen = new Map();
  let todo = [alId];
  for (let round = 0; round < 6 && todo.length && seen.size < 40; round++) {
    const data = await al(`query($ids: [Int]) { Page(perPage: 50) { media(id_in: $ids, type: ANIME) { ${F} } } }`, { ids: todo.slice(0, 50) });
    const next = new Set();
    for (const m of data.Page.media) {
      seen.set(m.id, m);
      for (const e of (m.relations && m.relations.edges) || []) {
        const n = e.node;
        if (n && n.type === 'ANIME' && WO_EDGES.includes(e.relationType) && !seen.has(n.id) && n.format !== 'MUSIC') next.add(n.id);
      }
    }
    todo = [...next].filter(id => !seen.has(id));
  }
  const d = m => { const x = m.startDate || {}; return (x.year || 9999) * 10000 + (x.month || 13) * 100 + (x.day || 32); };
  const list = [...seen.values()].filter(m => m.format !== 'SPECIAL' && m.format !== 'MUSIC').sort((a, b) => d(a) - d(b))
    .map(m => ({ id: m.id, format: m.format, year: (m.startDate && m.startDate.year) || '', en: (m.title && m.title.english) || '', ro: (m.title && m.title.romaji) || '', cover: (m.coverImage && m.coverImage.large) || '' }));
  try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), list })); } catch {}
  return list;
}

// Your status for one entry: the AniList page itself, the IMDb show it opens, the same name,
// or the IMDb series it's a season of (one IMDb show covers every season).
function woStatus(e) {
  const al = state.items['al' + e.id];
  if (al) return al.status;
  let tt = null;
  try { tt = localStorage.getItem(CACHE_PREFIX + 'almap2.' + e.id); } catch {}
  if (tt && state.items[tt]) return state.items[tt].status;
  const names = [normTitle(e.en), normTitle(e.ro)].filter(Boolean);
  const items = Object.values(state.items).filter(i => !isManga(i));
  const same = items.find(i => names.includes(normTitle(i.title)));
  if (same) return same.status;
  if (e.format !== 'MOVIE') {
    const keys = [seriesKey(e.en), seriesKey(e.ro)].filter(k => k.length >= 4);
    const series = items.find(i => i.id.startsWith('tt') && i.type === 'series' && keys.includes(seriesKey(i.title)));
    if (series && series.status === 'watched') return 'watched';
  }
  return null;
}

async function openWatchOrder(alId) {
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-label="Watch order"><div class="grab"></div>
    <div class="lbl">Watch order</div><div class="sub" id="wosub" style="margin:2px 0 12px">Release order</div>
    <div class="wslist" id="wolist"><div class="loading">Loading…</div></div></div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('in'));
  const close = () => { sheet.classList.remove('in'); setTimeout(() => sheet.remove(), 220); };
  sheet.addEventListener('click', e => { if (e.target === sheet) close(); });
  const box = sheet.querySelector('#wolist');
  let list;
  try { list = await loadFranchise(alId); }
  catch (err) { box.innerHTML = `<p class="sub bad">${esc(err.message)}</p>`; return; }
  const FMT = { TV: 'TV', TV_SHORT: 'TV', MOVIE: 'Movie', OVA: 'OVA', ONA: 'ONA' };
  const sts = list.map(woStatus);
  const done = sts.filter(x => x === 'watched').length;
  sheet.querySelector('#wosub').textContent = `Release order · ${done} of ${list.length} watched`;
  box.innerHTML = list.map((e, i) => {
    const name = e.en || e.ro, st = sts[i];
    return `<a class="wsrow worow${e.id === alId ? ' cur' : ''}" href="#/library" data-al="${e.id}" data-en="${esc(e.en)}" data-ro="${esc(e.ro)}" data-movie="${e.format === 'MOVIE' ? 1 : ''}" data-year="${e.year}">
      <span class="wonum">${i + 1}</span>${posterHTML(e.cover, '', name)}
      <span><span class="upttl">${esc(name)}</span><span class="sub">${esc([e.year, FMT[e.format] || ''].filter(Boolean).join(' · '))}</span></span>
      <span class="wost ${st || ''}">${st === 'watched' ? CHECK : st === 'watching' ? 'Watching' : ''}</span></a>`;
  }).join('');
  box.querySelectorAll('[data-al]').forEach(a => a.addEventListener('click', ev => { ev.preventDefault(); close(); openAniList(a); }));
  const cur = box.querySelector('.cur');
  if (cur) cur.scrollIntoView({ block: 'center' });
}

async function loadAniDetails(id, info) {
  if (aniMem.has(id)) return drawAniDetails(id, aniMem.get(id));
  const ck = CACHE_PREFIX + 'aldetail.' + id;
  try {
    const c = JSON.parse(localStorage.getItem(ck));
    // Entries saved before watch order existed lack alId: fetch those again.
    if (c && Date.now() - c.t < AL_TTL && (!c.x || c.x.alId)) { aniMem.set(id, c.x); return drawAniDetails(id, c.x); }
  } catch {}
  const title = info && info.title;
  if (!title) return;
  try {
    const fmt = info.type === 'movie' ? '[MOVIE]' : '[TV, TV_SHORT, ONA, OVA]';
    // Several entries can share a name (specials, shorts); take the most popular of the top matches.
    const data = await al(`query($s: String) { Page(perPage: 5) { media(search: $s, type: ANIME, format_in: ${fmt}) {
      id popularity title { native } episodes status startDate { year month } endDate { year month }
      studios(isMain: true) { nodes { name } } trailer { id site }
      externalLinks { site url type language color icon }
      relations { edges { relationType node { id type format seasonYear title { english romaji } coverImage { large } } } }
    } } }`, { s: title });
    const m = data.Page.media.slice().sort((p, q) => (q.popularity || 0) - (p.popularity || 0))[0];
    let x = null;
    if (m) {
      const seen = new Set();
      x = {
        alId: m.id,
        native: (m.title && m.title.native) || '',
        studio: (m.studios && m.studios.nodes[0] && m.studios.nodes[0].name) || '',
        episodes: m.episodes || 0, status: m.status || '', start: m.startDate, end: m.endDate,
        trailer: m.trailer && m.trailer.site === 'youtube' && /^[\w-]{6,20}$/.test(m.trailer.id) ? m.trailer.id : '',
        links: (m.externalLinks || [])
          .filter(l => l.type === 'STREAMING' && /^https?:\/\//.test(l.url || ''))
          .sort((p, q) => (p.language ? 1 : 0) - (q.language ? 1 : 0))
          .filter(l => !seen.has(l.site) && seen.add(l.site))
          .map(l => ({ site: l.site, url: l.url, color: /^#[0-9a-f]{3,8}$/i.test(l.color || '') ? l.color : '', icon: /^https:\/\/s4\.anilist\.co\//.test(l.icon || '') ? l.icon : '', language: l.language || '' })),
        related: ((m.relations && m.relations.edges) || [])
          .filter(e => REL_LABEL[e.relationType] && e.node && e.node.type === 'ANIME')
          .sort((p, q) => Object.keys(REL_LABEL).indexOf(p.relationType) - Object.keys(REL_LABEL).indexOf(q.relationType))
          .slice(0, 8)
          .map(e => {
            const n = e.node, name = (n.title && (n.title.english || n.title.romaji)) || '';
            const label = REL_LABEL[e.relationType] + (n.format === 'MOVIE' ? ' · Movie' : n.seasonYear ? ' · ' + n.seasonYear : '');
            return { id: n.id, rt: e.relationType, name, en: (n.title && n.title.english) || '', ro: (n.title && n.title.romaji) || '', format: n.format, cover: (n.coverImage && n.coverImage.large) || '', label };
          }),
      };
    }
    aniMem.set(id, x);
    try { localStorage.setItem(ck, JSON.stringify({ t: Date.now(), x })); } catch {}
    drawAniDetails(id, x);
  } catch { /* offline or AniList busy: the extras just stay hidden */ }
}

/* ---------------- Import from AniList / MyAnimeList ---------------- */

let importing = false;
// Crunchyroll watch history (copied by the browser extension): find each show,
// add it as Watching, and tick finished episodes with the date you watched them.
let crImporting = false;
async function importCrunchyroll(text) {
  const log = (h, c = 'sub') => { const el = $('#crlog'); if (el) el.innerHTML = `<p class="${c}" style="margin-top:12px">${h}</p>`; };
  let data;
  try { data = JSON.parse(String(text).trim()); } catch {}
  if (!data || data.app !== 'anilog-cr' || !Array.isArray(data.s)) return void log('That isn’t Crunchyroll history from the extension. Click <strong>Copy watch history</strong> again and paste.', 'sub bad');
  if (crImporting) return false;
  crImporting = true;
  const box = $('#crbox'); if (box) box.innerHTML = '';
  let map = {};
  try { map = JSON.parse(localStorage.getItem('anilog.crmap')) || {}; } catch {}
  const byName = new Map(Object.values(state.items).filter(i => !isManga(i)).map(i => [normTitle(i.title), i.id]));
  let added = 0, ticked = 0, planned = 0, missed = [], stopped = '';
  // Find a Crunchyroll title in the library, or look it up and add it with the given status.
  async function crFind(title, subs, movie, status) {
    let id = map[title] && state.items[map[title]] ? map[title] : byName.get(normTitle(title)) || null;
    if (id) return id;
    let snap = null;
    try {
      if (state.apiKey) {
        const d = await findOnImdb({ titles: [title, ...(subs || [])].filter(Boolean).slice(0, 3), movie });
        if (d && d.imdbID) { id = d.imdbID; snap = d.Title ? d : (await loadTitle(id)).d; }
      }
      if (!id) {
        // Exact name first, else the most popular of the top matches (skips shorts and specials).
        const r = await al(`query($s: String) { Page(perPage: 6) { media(search: $s, type: ANIME, format_in: ${movie ? '[MOVIE]' : '[TV, TV_SHORT, ONA, OVA]'}) { id popularity title { english romaji } } } }`, { s: title });
        const list = r.Page.media, want = normTitle(title);
        const m = list.find(x => normTitle(x.title.english) === want || normTitle(x.title.romaji) === want)
          || list.slice().sort((a, b) => (b.popularity || 0) - (a.popularity || 0))[0];
        if (m) { id = 'al' + m.id; snap = (await loadAniTitle(id)).d; }
      }
    } catch (err) {
      if (err.kind === 'key' || err.kind === 'limit' || err.kind === 'network') throw err;
    }
    if (!id) return null;
    map[title] = id;
    // A watchlist show you removed from AniLog on purpose stays removed.
    if (!state.items[id] && snap && !(status === 'plan' && state.deleted[id])) {
      state.items[id] = { id, ...snapshotFrom(snap), status, myRating: null, addedAt: Date.now(), importedAt: Date.now(), eps: {} };
      if (status === 'plan') planned++; else added++;
    }
    return id;
  }
  const series = data.s.filter(g => g && typeof g.t === 'string' && Array.isArray(g.e)).slice(0, 500);
  for (let i = 0; i < series.length; i++) {
    const g = series[i];
    log(`Matching ${i + 1} of ${series.length}: ${esc(g.t)}…`);
    let id = null;
    try { id = await crFind(g.t, g.st, false, 'watching'); }
    catch (err) { stopped = err.message; break; }
    const it = id && state.items[id];
    if (!it) { missed.push(g.t); continue; }
    map[g.t] = id;
    if (it.status === 'plan') it.status = 'watching';
    for (const [sn, ep, at, done] of g.e) {
      if (!done || !Number.isInteger(ep) || ep < 1) continue;
      const k = `${Number.isInteger(sn) && sn > 0 ? sn : 1}x${ep}`;
      if (!it.eps[k]) { it.eps[k] = at > 1e9 ? at * 1000 : Date.now(); ticked++; }
    }
  }
  // Watchlist: titles that are new since last time go to Plan to watch (ones already in the library stay as they are).
  if (!stopped && Array.isArray(data.w)) {
    let seenW = null;
    try { seenW = JSON.parse(localStorage.getItem('anilog.crwl')); } catch {}
    const seen = new Set(Array.isArray(seenW) ? seenW : []);
    const wl = data.w.filter(w => Array.isArray(w) && typeof w[0] === 'string').slice(0, 300);
    for (const [t, kind] of wl) {
      if (seen.has(t)) continue;
      log(`Watchlist: ${esc(t)}…`);
      try { await crFind(t, [], kind === 'm', 'plan'); }
      catch (err) { stopped = err.message; break; }
      seen.add(t);
    }
    try { localStorage.setItem('anilog.crwl', JSON.stringify([...seen].slice(-1000))); } catch {}
  }
  try { localStorage.setItem('anilog.crmap', JSON.stringify(map)); } catch {}
  syncRank(state);
  save();
  crImporting = false;
  log(`Added <strong>${added}</strong> show${added === 1 ? '' : 's'} and ticked <strong>${ticked}</strong> episode${ticked === 1 ? '' : 's'}.`
    + (planned ? ` <strong>${planned}</strong> from your watchlist went to Plan to watch.` : '')
    + (stopped ? ` Stopped early: ${esc(stopped)} Paste again later for the rest.` : '')
    + (missed.length ? `<br>Couldn’t find (${missed.length}): ${missed.slice(0, 20).map(esc).join(', ')}${missed.length > 20 ? '…' : ''}.` : ''),
    stopped ? 'sub bad' : 'sub ok');
  if (added || ticked || planned) toast(ticked ? `Crunchyroll: ticked ${ticked} episode${ticked === 1 ? '' : 's'}` : added ? `Crunchyroll: added ${added} show${added === 1 ? '' : 's'}` : `Crunchyroll: ${planned} added to Plan to watch`);
  return !stopped;
}

function importLog(html, cls = 'sub') {
  const el = $('#importlog');
  if (el) el.innerHTML = `<p class="${cls}" style="margin-top:12px">${html}</p>`;
}

async function importAniList(user) {
  if (!user) return importLog('Type an AniList username first.', 'sub bad');
  if (importing) return;
  importLog('Loading your AniList list…');
  let data;
  try {
    data = await al(`query($u: String) { MediaListCollection(userName: $u, type: ANIME) { lists { entries { status score(format: POINT_10) media { title { english romaji } format seasonYear } } } } }`, { u: user });
  } catch (err) { return importLog(esc(err.message), 'sub bad'); }
  if (!data.MediaListCollection) return importLog('No AniList user with that name (or their list is private).', 'sub bad');
  const MAP = { CURRENT: 'watching', REPEATING: 'watching', PAUSED: 'watching', COMPLETED: 'watched', PLANNING: 'plan' };
  const entries = [];
  for (const l of data.MediaListCollection.lists || []) for (const e of l.entries || []) {
    if (!MAP[e.status] || !e.media) continue;
    entries.push({ titles: [e.media.title.english, e.media.title.romaji].filter(Boolean), movie: e.media.format === 'MOVIE', status: MAP[e.status], score: e.score || 0 });
  }
  runImport(entries);
}

async function importMalFile(e) {
  const input = e.target;
  const file = input.files && input.files[0];
  input.value = '';
  if (!file || importing) return;
  let text;
  try {
    if (/\.gz$/i.test(file.name)) {
      if (!('DecompressionStream' in window)) return importLog('This browser can’t open .gz files. Unzip it first, then pick the .xml.', 'sub bad');
      text = await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } else text = await file.text();
  } catch { return importLog('Couldn’t read that file.', 'sub bad'); }
  const doc = new DOMParser().parseFromString(text, 'text/xml');
  const MAP = { 'Watching': 'watching', 'On-Hold': 'watching', 'Completed': 'watched', 'Plan to Watch': 'plan' };
  const get = (n, t) => { const x = n.getElementsByTagName(t)[0]; return x ? x.textContent.trim() : ''; };
  const entries = [...doc.getElementsByTagName('anime')].map(n => ({
    titles: [get(n, 'series_title')].filter(Boolean), movie: get(n, 'series_type') === 'Movie',
    status: MAP[get(n, 'my_status')], score: Number(get(n, 'my_score')) || 0,
  })).filter(x => x.status && x.titles.length);
  if (!entries.length) return importLog('That doesn’t look like a MyAnimeList export.', 'sub bad');
  runImport(entries);
}

// Season entries ("Attack on Titan Season 3") belong to one IMDb series.
const baseTitle = t => String(t).replace(/\s*(?:[:(]|-\s).*$/, '').replace(/\s+(?:season\s*\d+|\d+(?:st|nd|rd|th)\s+season|part\s*\d+|ii+|2nd|3rd|final season)\s*$/i, '').trim();

// Does an IMDb title belong to the show we asked for? Compared with the full
// AniList/MAL names, never the shortened ones: "Cyberpunk" must not stand in for
// "Cyberpunk: Edgerunners 2". A word-boundary prefix counts ("A Silent Voice" ↔
// "A Silent Voice: The Movie") when the shorter side has at least two words.
const titleWords = t => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function sameShow(found, wanted) {
  const a = titleWords(found);
  if (!a) return false;
  return wanted.some(w => {
    const b = titleWords(w);
    if (!b) return false;
    if (a === b || a.replace(/ /g, '') === b.replace(/ /g, '')) return true;
    const [s, l] = a.length < b.length ? [a, b] : [b, a];
    return s.includes(' ') && l.startsWith(s + ' ');
  });
}

async function findOnImdb(entry) {
  const tries = [];
  for (const t of entry.titles) { tries.push(t); const b = baseTitle(t); if (b && b !== t) tries.push(b); }
  const year = parseInt(entry.year, 10) || 0;
  const yearOk = y => !year || Math.abs((parseInt(y, 10) || 0) - year) <= 1;
  const fatal = err => err.kind === 'key' || err.kind === 'limit' || err.kind === 'network';
  for (const t of [...new Set(tries)]) {
    try {
      const d = await omdb({ t, type: entry.movie ? 'movie' : 'series' });
      if (d && d.imdbID && yearOk(d.Year) && sameShow(d.Title, entry.titles)) return d;
    } catch (err) { if (fatal(err)) throw err; }
  }
  // Exact title failed: search, and take a result from the right year.
  for (const t of [...new Set(tries)].slice(0, 3)) {
    try {
      const r = await omdb({ s: t });
      const hits = (r.Search || []).filter(x => /^tt\d+$/.test(x.imdbID) && (x.Type === 'series' || x.Type === 'movie') && yearOk(x.Year) && sameShow(x.Title, entry.titles));
      const hit = hits.find(x => x.Type === (entry.movie ? 'movie' : 'series')) || hits[0];
      if (hit) return { imdbID: hit.imdbID };
    } catch (err) { if (fatal(err)) throw err; }
  }
  return null;
}

async function runImport(entries) {
  if (!state.apiKey) return importLog('Add your OMDb key at the top of Settings first.', 'sub bad');
  importing = true;
  const have = new Set(Object.values(state.items).map(i => normTitle(i.title)));
  const todo = entries.filter(e => !e.titles.some(t => have.has(normTitle(t)) || have.has(normTitle(baseTitle(t)))));
  const found = new Map(), missed = [];
  const RANKST = { watching: 3, watched: 2, plan: 1 };
  let stopped = '';
  for (let i = 0; i < todo.length; i++) {
    importLog(`Matching ${i + 1} of ${todo.length} on IMDb…`);
    const e = todo[i];
    let d = null;
    try { d = await findOnImdb(e); }
    catch (err) { stopped = err.message; break; }
    if (!d) { missed.push(e.titles[0]); continue; }
    const prev = found.get(d.imdbID);
    if (!prev) found.set(d.imdbID, { d, status: e.status, score: e.score });
    else {
      if (RANKST[e.status] > RANKST[prev.status]) prev.status = e.status;
      prev.score = Math.max(prev.score, e.score);
    }
  }
  let added = 0;
  const now = Date.now();
  const sorted = [...found.values()].sort((a, b) => b.score - a.score);
  sorted.forEach(({ d, status, score }, k) => {
    if (state.items[d.imdbID]) return;
    state.items[d.imdbID] = { id: d.imdbID, ...snapshotFrom(d), status, myRating: score >= 1 ? Math.min(10, Math.round(score)) : null, addedAt: now - k, importedAt: now, updatedAt: now, eps: {} };
    if (status === 'watched') placeInRank(d.imdbID);
    added++;
  });
  syncRank(state);
  if (added) save();
  importing = false;
  const skipped = entries.length - todo.length;
  importLog(`Added <strong>${added}</strong> show${added === 1 ? '' : 's'}.${skipped ? ` ${skipped} ${skipped === 1 ? 'was' : 'were'} already in your library.` : ''}`
    + (stopped ? ` Stopped early: ${esc(stopped)} Run it again later to add the rest.` : '')
    + (missed.length ? `<br>Couldn’t find on IMDb (${missed.length}): ${missed.slice(0, 30).map(esc).join(', ')}${missed.length > 30 ? '…' : ''}. Add these with Search.` : ''),
    stopped ? 'sub bad' : 'sub ok');
  if (added) toast(`Imported ${added} shows`);
}

/* ---------------- GitHub sync ----------------
   The library is kept in a private (secret) gist on the user's GitHub account.
   The token lives only in this device's storage, never in the gist or backups. */

const SYNC_KEY = 'anilog.sync';
const GIST_FILE = 'anilog-library.json';
let syncCfg = (() => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch { return {}; } })();
let syncBusy = false, syncAgain = false, syncTimer = null;

function saveSyncCfg() { try { localStorage.setItem(SYNC_KEY, JSON.stringify(syncCfg)); } catch {} }

async function gh(path, opts = {}, token = syncCfg.token) {
  let res;
  try {
    res = await fetch('https://api.github.com' + path, {
      ...opts,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    });
  } catch { throw new ApiError('No connection', 'network'); }
  if (res.status === 401) throw new ApiError('GitHub rejected the token (expired or revoked).', 'key');
  if (res.status === 403 || res.status === 404) {
    const e = new ApiError(res.status === 404 ? 'Not found' : 'GitHub refused the request. Make sure the token has the “gist” scope.', res.status === 404 ? 'notfound' : 'key');
    throw e;
  }
  if (!res.ok) throw new ApiError(`GitHub error ${res.status}`, 'other');
  return res.status === 204 ? null : res.json();
}

function syncPayload(s) {
  return JSON.stringify({ app: 'anilog', version: 2, name: s.name, friends: s.friends, sent: s.sent, dismissed: s.dismissed, hidden: s.hidden, hearts: s.hearts, items: s.items, deleted: s.deleted, rank: s.rank, rankAt: s.rankAt }, null, 1);
}

// Merge two libraries: newest change wins per title, deletions win over older edits.
function mergeStates(a, b, keepLocalRank = false, dirtyIds = {}) {
  const out = { apiKey: a.apiKey, items: {}, deleted: {}, rank: [], rankAt: 0, name: a.name || b.name || '', friends: [] };
  const fr = new Map();
  for (const src of [b, a]) for (const f of src.friends || []) fr.set(f.code, f);
  out.friends = [...fr.values()];
  const sent = new Map();
  for (const src of [a, b]) for (const r of src.sent || []) sent.set(r.to + r.id, r);
  out.sent = [...sent.values()].sort((x, y) => x.at - y.at).slice(-40);
  out.dismissed = { ...(b.dismissed || {}), ...(a.dismissed || {}) };
  out.hearts = {};
  for (const src of [a, b]) for (const [k, v] of Object.entries(src.hearts || {})) if (!out.hearts[k] || v.t > out.hearts[k].t) out.hearts[k] = v;
  out.hidden = {};
  for (const src of [a, b]) for (const [k, v] of Object.entries(src.hidden || {})) if (!out.hidden[k] || v.t > out.hidden[k].t) out.hidden[k] = v;
  for (const src of [a, b]) for (const [id, t] of Object.entries(src.deleted)) out.deleted[id] = Math.max(out.deleted[id] || 0, t);
  for (const src of [a, b]) for (const [id, it] of Object.entries(src.items)) {
    const cur = out.items[id];
    if (!cur || it.updatedAt > cur.updatedAt) out.items[id] = it;
  }
  for (const id of Object.keys(out.items)) {
    if (out.deleted[id] >= out.items[id].updatedAt) delete out.items[id]; else delete out.deleted[id];
  }
  // Changes made on this device that haven't reached GitHub yet always win,
  // whatever dates the other copy carries.
  for (const id of Object.keys(dirtyIds)) {
    const remoteAt = Math.max((b.items[id] && b.items[id].updatedAt) || 0, b.deleted[id] || 0);
    if (a.items[id]) {
      out.items[id] = { ...a.items[id], updatedAt: Math.max(a.items[id].updatedAt || 0, remoteAt + 1) };
      delete out.deleted[id];
    } else if (a.deleted[id]) {
      delete out.items[id];
      out.deleted[id] = Math.max(a.deleted[id], remoteAt + 1);
    }
  }
  const first = keepLocalRank ? a : b.rankAt > a.rankAt ? b : a, second = first === a ? b : a;
  out.rankAt = keepLocalRank ? Math.max(a.rankAt, b.rankAt + 1) : first.rankAt;
  out.rank = [...new Set([...first.rank, ...second.rank])].filter(id => out.items[id]);
  syncRank(out);
  return out;
}

async function findOrCreateGist() {
  if (syncCfg.gistId) {
    try { return await gh('/gists/' + syncCfg.gistId); }
    catch (err) { if (err.kind !== 'notfound') throw err; }
  }
  for (let page = 1; page <= 10; page++) {
    const list = await gh(`/gists?per_page=100&page=${page}`);
    const hit = list.find(g => g.files && g.files[GIST_FILE]);
    if (hit) { syncCfg.gistId = hit.id; saveSyncCfg(); return gh('/gists/' + hit.id); }
    if (list.length < 100) break;
  }
  const made = await gh('/gists', { method: 'POST', body: JSON.stringify({
    description: 'AniLog library (synced by the AniLog app)', public: false,
    files: { [GIST_FILE]: { content: syncPayload(state) } },
  }) });
  syncCfg.gistId = made.id; saveSyncCfg();
  return made;
}

async function syncNow({ manual = false } = {}) {
  if (!syncCfg.token) return;
  if (syncBusy) { syncAgain = true; return; }
  syncBusy = true;
  clearTimeout(syncTimer);
  try {
    const gist = await findOrCreateGist();
    const f = gist.files[GIST_FILE];
    let text = f ? f.content : '';
    if (f && f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
    let remote = null;
    try { remote = normalizeState(JSON.parse(text)); } catch {}
    const before = JSON.stringify([state.items, state.rank, state.hidden]);
    const dirty = syncCfg.rankDirty || 0;
    const dirtyItems = { ...(syncCfg.dirtyItems || {}) };
    const merged = remote ? mergeStates(state, remote, !!dirty, dirtyItems) : state;
    if (merged !== state) {
      state = merged;
      snap = snapOf(state);
      try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch {}
      backupWrite(JSON.stringify(state));
    }
    const out = syncPayload(state);
    if (!remote || out !== syncPayload(remote)) {
      await gh('/gists/' + syncCfg.gistId, { method: 'PATCH', body: JSON.stringify({ files: { [GIST_FILE]: { content: out } } }) });
    }
    // The reorder is on GitHub now (unless another one happened mid-sync).
    if ((syncCfg.rankDirty || 0) === dirty) syncCfg.rankDirty = 0;
    for (const [id, t] of Object.entries(dirtyItems)) if (syncCfg.dirtyItems && syncCfg.dirtyItems[id] === t) delete syncCfg.dirtyItems[id];
    syncCfg.remoteRankAt = Math.max(syncCfg.remoteRankAt || 0, state.rankAt || 0);
    await pushProfile();
    setTimeout(() => crFromGist(gist).catch(() => {}), 0);
    setTimeout(() => vizFromGist(gist).catch(() => {}), 0);
    syncCfg.lastSync = Date.now();
    syncCfg.error = '';
    saveSyncCfg();
    if (before !== JSON.stringify([state.items, state.rank, state.hidden])) {
      const r = parseRoute();
      const typing = document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
      if (((r.name === 'library' || r.name === 'settings') && !typing) || r.name === 'rank' || r.name === 'discover') render();
    }
    if (manual) toast('Synced');
  } catch (err) {
    if (err.kind !== 'network' || manual) {
      syncCfg.error = err.message; saveSyncCfg();
      if (manual || err.kind === 'key') toast('Sync failed: ' + err.message);
    }
  } finally {
    syncBusy = false;
    if (parseRoute().name === 'settings') updateSyncStatus();
    if (syncAgain) { syncAgain = false; syncNow(); }
  }
}

function scheduleSync() {
  if (!syncCfg.token) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => syncNow(), 1500);
}

function ago(t) {
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
}

function syncCard() {
  if (!syncCfg.token) return `
    <section class="card" id="synccard">
      <h3>Sync with GitHub</h3>
      <p class="sub">Keep your library in a private gist on your GitHub account, so it survives deleting the app and shows up on every device you connect.</p>
      <p class="sub">1. <a href="https://github.com/settings/tokens/new?scopes=gist&amp;description=AniLog%20sync" target="_blank" rel="noopener">Create a token ↗</a> — only the <strong>gist</strong> box needs to be checked. Pick “No expiration” so you don’t have to redo this.<br>2. Copy the token and paste it here.</p>
      <div class="field">
        <input id="ghtoken" type="password" placeholder="ghp_…" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
        <button type="button" class="btn" id="ghconnect">Connect</button>
      </div>
      <p class="sub" id="syncstatus"></p>
    </section>`;
  return `
    <section class="card" id="synccard">
      <h3>Sync with GitHub</h3>
      <p class="sub">Connected${syncCfg.login ? ' as <strong>' + esc(syncCfg.login) + '</strong>' : ''}. Changes sync automatically.</p>
      <p class="sub" id="syncstatus"></p>
      <div class="btnrow">
        <button type="button" class="btn" id="syncnow">Sync now</button>
        ${syncCfg.gistId ? `<a class="btn ghost" href="https://gist.github.com/${esc(syncCfg.gistId)}" target="_blank" rel="noopener">View gist</a>` : ''}
        <button type="button" class="btn ghost" id="ghdisconnect">Disconnect</button>
      </div>
    </section>`;
}

function updateSyncStatus() {
  const el = $('#syncstatus');
  if (!el || !syncCfg.token) return;
  if (syncBusy) { el.className = 'sub'; el.textContent = 'Syncing…'; return; }
  if (syncCfg.error) { el.className = 'sub bad'; el.textContent = syncCfg.error; return; }
  el.className = 'sub ok';
  el.textContent = syncCfg.lastSync ? 'Last synced ' + ago(syncCfg.lastSync) + '.' : 'Not synced yet.';
}

function bindSyncCard() {
  const connect = $('#ghconnect');
  if (connect) connect.addEventListener('click', async () => {
    const t = $('#ghtoken').value.trim();
    const st = $('#syncstatus');
    if (!t) return;
    connect.disabled = true;
    st.className = 'sub'; st.textContent = 'Checking token…';
    try {
      const me = await gh('/user', {}, t);
      syncCfg = { token: t, login: me.login };
      saveSyncCfg();
      st.textContent = 'Connected. Syncing…';
      await syncNow({ manual: true });
      viewSettings();
    } catch (err) {
      st.className = 'sub bad'; st.textContent = err.message;
      connect.disabled = false;
    }
  });
  const now = $('#syncnow');
  if (now) now.addEventListener('click', () => { syncNow({ manual: true }); updateSyncStatus(); });
  const dis = $('#ghdisconnect');
  if (dis) confirmTap(dis, 'Tap again to disconnect', () => {
    syncCfg = {}; saveSyncCfg();
    toast('Disconnected. Your gist is still on GitHub.');
    viewSettings();
  });
  updateSyncStatus();
}

/* ---------------- pull to refresh ---------------- */

const ptr = document.createElement('div');
ptr.id = 'ptr';
ptr.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v12M6 10l6 6 6-6"/></svg>';
document.body.appendChild(ptr);
const PTR_AT = 70;
let ptrStart = null, ptrDist = 0, ptrBusy = false;

async function refreshCurrent() {
  const name = parseRoute().name;
  const jobs = [new Promise(r => setTimeout(r, 600))];
  if (name === 'friends') {
    jobs.push(...state.friends.map(f => loadFriend(f.code, true)));
    if (syncCfg.token) jobs.push(syncNow());
  } else if (name === 'discover') {
    alMem.clear();
    disc.key = '';
    disc.browseList = null; disc.browseErr = '';
    seasonState.list = null; seasonState.err = '';
    jobs.push(buildPicks(), loadBrowse(disc.browse), loadSeason(seasonState.which));
  }
  await Promise.allSettled(jobs);
  if (name === 'friends') drawFriends();
}

function ptrShow(d) {
  const p = Math.min(d / PTR_AT, 1);
  ptr.style.transform = `translate(-50%, ${Math.min(d, PTR_AT + 20) - 46}px) rotate(${p >= 1 ? 180 : 0}deg)`;
  ptr.style.opacity = String(Math.min(1, d / 30));
}
document.addEventListener('touchstart', e => {
  const name = parseRoute().name;
  if (ptrBusy || document.documentElement.classList.contains('locked') || (name !== 'friends' && name !== 'discover') || window.scrollY > 0 || e.touches.length !== 1) { ptrStart = null; return; }
  ptrStart = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  ptrDist = 0;
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!ptrStart) return;
  const dy = e.touches[0].clientY - ptrStart.y, dx = Math.abs(e.touches[0].clientX - ptrStart.x);
  if (dy <= 0 || dx > dy || window.scrollY > 0) { if (ptrDist) { ptrDist = 0; ptr.style.opacity = '0'; } return; }
  ptrDist = dy * 0.5;
  if (e.cancelable) e.preventDefault();
  ptr.classList.remove('spin');
  ptrShow(ptrDist);
}, { passive: false });
document.addEventListener('touchend', async () => {
  if (!ptrStart) return;
  ptrStart = null;
  if (ptrDist < PTR_AT) { ptr.style.opacity = '0'; ptrDist = 0; return; }
  ptrDist = 0;
  ptrBusy = true;
  ptr.classList.add('spin');
  ptr.style.transform = `translate(-50%, ${PTR_AT - 46}px)`;
  try { await refreshCurrent(); } finally {
    ptrBusy = false;
    ptr.classList.remove('spin');
    ptr.style.opacity = '0';
  }
});

/* ---------------- boot ---------------- */

if (!location.hash) history.replaceState(null, '', '#/library');
render();

// First open on a page that asks (data-crask, Alex's page only): "Do you watch on Crunchyroll?"
// No: never asks again. Yes: how to bring the history in, then off to Stats.
function crAsk() {
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap';
  sheet.innerHTML = `<div class="sheet crask" role="dialog" aria-label="Crunchyroll">
    <div class="grab"></div>
    <div class="crq">
      <h3>Do you watch on Crunchyroll?</h3>
      <p class="sub">AniLog can bring in what you’ve watched and show how much time you spend on anime.</p>
      <div class="btnrow"><button type="button" class="btn" data-a="yes">Yes</button><button type="button" class="btn ghost" data-a="no">No</button></div>
    </div>
    <div class="crhow" hidden>
      <h3>Bring in your Crunchyroll history</h3>
      <ol class="sub">
        <li>On a computer, open <strong>crunchyroll.com</strong> in Chrome and sign in.</li>
        <li>Click the AniLog Crunchyroll extension, then <strong>Copy watch history</strong>.</li>
        <li>Come back here and tap <strong>Paste</strong>. Mac and iPhone share copy and paste.</li>
      </ol>
      <p class="sub">You’ll see what you’re watching, episodes left, hours this week, month and year, your streak, top genres and more. You can do this later in Settings → Crunchyroll.</p>
      <div class="btnrow"><button type="button" class="btn" data-a="paste">Paste</button><button type="button" class="btn ghost" data-a="later">Later</button></div>
      <div id="crbox"></div>
      <div id="crlog"></div>
    </div>
  </div>`;
  document.body.appendChild(sheet);
  requestAnimationFrame(() => sheet.classList.add('in'));
  const close = () => { sheet.classList.remove('in'); setTimeout(() => sheet.remove(), 220); };
  const run = async text => {
    if (await importCrunchyroll(text)) { close(); location.hash = '#/stats'; }
  };
  sheet.addEventListener('click', async e => {
    const a = e.target.closest('[data-a]');
    if (!a) return;
    const act = a.dataset.a;
    if (act === 'no' || act === 'yes') { try { localStorage.setItem(CRASK_KEY, act); } catch {} }
    if (act === 'no' || act === 'later') return close();
    if (act === 'yes' && CR_GIST) { close(); toast('Crunchyroll connected. New episodes come in by themselves.'); crAutoCheck(true); return; }
    if (act === 'yes') { sheet.querySelector('.crq').hidden = true; sheet.querySelector('.crhow').hidden = false; return; }
    if (act === 'paste') {
      let text = '';
      try { text = await navigator.clipboard.readText(); } catch {}
      if (text && /anilog-cr/.test(text)) return run(text);
      const box = sheet.querySelector('#crbox');
      box.innerHTML = `<textarea class="crtext" placeholder="Paste here"></textarea><div class="btnrow"><button type="button" class="btn" data-a="go">Bring it in</button></div>`;
      box.querySelector('textarea').focus();
    }
    if (act === 'go') run(sheet.querySelector('#crbox textarea').value);
  });
}
try {
  if (document.documentElement.dataset.crask && !localStorage.getItem(CRASK_KEY)) setTimeout(crAsk, 800);
} catch {}

/* ---------------- patch notes ----------------
   Bump APP_VERSION and add an entry at the top of PATCH_NOTES on every release:
   everyone sees the new notes once, the next time they open the app. */
function notesHTML(n) {
  const list = (label, xs) => xs && xs.length ? `<div class="pnlabel">${label}</div><ul>${xs.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  return `<div class="pnver"><strong>Version ${esc(n.v)}</strong><span>${esc(n.date)}</span></div>${list('New', n.added)}${list('Fixed', n.fixed)}`;
}
// Blocking: the page behind can't scroll or be tapped until "Got it".
function showPatchNotes() {
  try { localStorage.setItem(SEEN_KEY, APP_VERSION); } catch {}
  const sheet = document.createElement('div');
  sheet.className = 'sheetwrap blocking';
  sheet.innerHTML = `<div class="sheet patchnotes" role="dialog" aria-modal="true" aria-label="What’s new">
    <h3>What’s new</h3>
    <div class="pnbody">${notesHTML(PATCH_NOTES[0])}
      ${PATCH_NOTES.length > 1 ? `<details><summary>Earlier updates</summary>${PATCH_NOTES.slice(1).map(notesHTML).join('')}</details>` : ''}</div>
    <div class="btnrow"><button type="button" class="btn" data-close>Got it</button></div>
  </div>`;
  // Freeze the page where it is (iPhone ignores overflow:hidden on its own) and make everything else inert.
  const y = window.scrollY, body = document.body;
  const behind = [...body.children].filter(el => !el.hasAttribute('inert'));
  behind.forEach(el => el.setAttribute('inert', ''));
  document.documentElement.classList.add('locked');
  Object.assign(body.style, { position: 'fixed', top: -y + 'px', left: '0', right: '0', overflow: 'hidden' });
  body.appendChild(sheet);
  // Only the notes list may scroll; drags anywhere else do nothing.
  sheet.addEventListener('touchmove', e => {
    const list = e.target.closest('.pnbody');
    if (!list || list.scrollHeight <= list.clientHeight) e.preventDefault();
  }, { passive: false });
  sheet.addEventListener('wheel', e => { if (!e.target.closest('.pnbody')) e.preventDefault(); }, { passive: false });
  const btn = sheet.querySelector('[data-close]');
  requestAnimationFrame(() => { sheet.classList.add('in'); btn.focus({ preventScroll: true }); });
  btn.addEventListener('click', () => {
    behind.forEach(el => el.removeAttribute('inert'));
    document.documentElement.classList.remove('locked');
    Object.assign(body.style, { position: '', top: '', left: '', right: '', overflow: '' });
    window.scrollTo(0, y);
    sheet.classList.remove('in');
    setTimeout(() => sheet.remove(), 220);
  });
}
try {
  const seen = localStorage.getItem(SEEN_KEY);
  const newUser = !Object.keys(state.items).length && !syncCfg.token;
  if (newUser && !seen) localStorage.setItem(SEEN_KEY, APP_VERSION);
  // Wait for the Crunchyroll question on Alex's first open, if it's showing.
  else if (seen !== APP_VERSION) setTimeout(function tryShow() {
    if (document.querySelector('.sheetwrap')) return setTimeout(tryShow, 1500);
    showPatchNotes();
  }, 1200);
} catch {}

// Automatic Crunchyroll for a page with data-crgist ("owner/gistid") and data-crfile: a GitHub job
// in the anilog repo keeps that gist up to date; we bring in what's new when the app opens.
let crChecked = 0;
async function crAutoCheck(force = false) {
  if (!CR_GIST || !CR_GFILE || crImporting || (!force && Date.now() - crChecked < 10 * 60e3)) return;
  let ask = null;
  try { ask = localStorage.getItem(CRASK_KEY); } catch {}
  if (ask !== 'yes') return;
  crChecked = Date.now();
  try {
    const r = await fetch(`https://gist.githubusercontent.com/${CR_GIST}/raw/${CR_GFILE}?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return;
    const text = await r.text();
    let at = 0, checked = 0;
    try { const d = JSON.parse(text); at = d.at || 0; checked = d.checked || 0; } catch {}
    if (checked > (syncCfg.crChecked || 0)) { syncCfg.crChecked = checked; saveSyncCfg(); drawCrLine(); }
    if (!at || at <= (syncCfg.crAt || 0)) return;
    if (await importCrunchyroll(text)) { syncCfg.crAt = at; saveSyncCfg(); }
  } catch {}
}
// Your own automatic sync: a GitHub job saves your history as crunchyroll.json in the sync gist.
async function crFromGist(gist) {
  const f = gist && gist.files && gist.files['crunchyroll.json'];
  if (!f || crImporting) return;
  let text = f.content || '';
  if (f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
  let at = 0, checked = 0;
  try { const d = JSON.parse(text); at = d.at || 0; checked = d.checked || 0; } catch {}
  if (!syncCfg.crOwn || checked > (syncCfg.crChecked || 0)) { syncCfg.crOwn = true; syncCfg.crChecked = Math.max(checked, syncCfg.crChecked || 0); saveSyncCfg(); drawCrLine(); }
  if (!at || at <= (syncCfg.crAt || 0)) return;
  if (await importCrunchyroll(text)) { syncCfg.crAt = at; saveSyncCfg(); }
}
// VIZ / Shonen Jump: a GitHub job (tools/vizsync.py) saves the chapters you've read as viz.json in the
// sync gist. New manga go into Reading; chapter counts only ever move up.
async function vizFromGist(gist) {
  const f = gist && gist.files && gist.files['viz.json'];
  if (!f) return;
  let text = f.content || '';
  if (f.truncated && f.raw_url) text = await (await fetch(f.raw_url, { cache: 'no-store' })).text();
  let data;
  try { data = JSON.parse(text); } catch { return; }
  if (!data || data.app !== 'anilog-viz' || !Array.isArray(data.s)) return;
  if ((data.checked || 0) > (syncCfg.vizChecked || 0)) { syncCfg.vizChecked = data.checked; saveSyncCfg(); drawVizLine(); }
  if (!data.at || data.at <= (syncCfg.vizAt || 0)) return;
  const byName = new Map(Object.values(state.items).filter(isManga).map(i => [normTitle(i.title), i.id]));
  let added = 0, moved = 0;
  for (const e of data.s) {
    let ch = Math.round(Number(e.ch) || 0);
    if (!e.id || ch < 1) continue;
    let id = 'mg' + e.id;
    if (!state.items[id]) id = byName.get(normTitle(e.n)) || byName.get(normTitle(e.t)) || id;
    let it = state.items[id];
    const ts = Date.parse(e.ts) || Date.now();
    const total = (it && it.chTotal) || e.c || 0;
    if (total && ch > total) ch = total; // VIZ numbers some side stories on from the main series (Naruto 700+)
    if (!it) {
      if (state.deleted && state.deleted[id] && state.deleted[id] >= ts) continue; // you removed it after reading
      it = state.items[id] = { id, title: e.n || e.t || 'Untitled', year: e.y ? String(e.y) : '', poster: e.p || '', type: 'manga', imdbRating: 'N/A',
        ...(e.c ? { chTotal: e.c } : {}), status: 'watching', myRating: null, addedAt: ts, importedAt: Date.now(), eps: {} };
      added++;
    } else if (ch > (it.ch || 0)) logChapters(it, ch - (it.ch || 0)); // a new series' backlog isn't today's reading
    if (ch > (it.ch || 0)) {
      it.ch = ch;
      if (it.status === 'plan') it.status = 'watching';
      it.updatedAt = Date.now();
      moved++;
    }
  }
  syncCfg.vizAt = data.at; saveSyncCfg();
  if (added || moved) {
    save();
    const r = parseRoute(), typing = document.activeElement && /^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName);
    if (!typing && (r.name === 'library' || r.name === 'stats')) render();
    toast(`Shonen Jump: ${[added ? `${added} new manga` : '', moved ? `${moved} updated` : ''].filter(Boolean).join(', ')}`);
  }
}
// Sync now for VIZ: start its GitHub job, wait for viz.json to change, bring it in.
async function vizSyncNow(onStep) {
  if (!syncCfg.token || !syncCfg.gistId) return false;
  const start = Date.now();
  if (!(await crStartJob('viz.yml'))) return 'nokey';
  if (onStep) onStep('Reading Shonen Jump…');
  while (Date.now() - start < 180e3) {
    await new Promise(r => setTimeout(r, 7000));
    try { await vizFromGist(await gh('/gists/' + syncCfg.gistId)); } catch {}
    if ((syncCfg.vizChecked || 0) > start - 5000) { await syncNow({ manual: false }); return 'done'; }
  }
  return 'slow';
}
function vizLine() {
  return syncCfg.vizChecked ? `<strong>Automatic.</strong> Chapters you read on Shonen Jump update your manga by themselves.<br>Last synced with VIZ: ${ago(syncCfg.vizChecked)}.` : '';
}
function drawVizLine() { const el = document.getElementById('vizline'); if (el) el.innerHTML = vizLine(); }
function crConnected() {
  try { return !!syncCfg.crOwn || (!!CR_GIST && localStorage.getItem(CRASK_KEY) === 'yes'); } catch { return !!syncCfg.crOwn; }
}
// Sync now: start the Crunchyroll job on GitHub, wait for it to finish, then bring in what it read.
const CR_REPO = 'juanvallmib-oss/anilog';
async function crStartJob(wf = 'crunchyroll.yml') {
  for (const k of [syncCfg.crKey, syncCfg.token].filter(Boolean)) {
    try { await gh(`/repos/${CR_REPO}/actions/workflows/${wf}/dispatches`, { method: 'POST', body: JSON.stringify({ ref: 'main' }) }, k); return true; }
    catch (e) { if (e.kind === 'network') throw e; }
  }
  return false;
}
// Returns 'done', 'slow' (job still running), 'nokey' (no key that can start it) or false.
async function crSyncNow(onStep) {
  if (CR_GIST && localStorage.getItem(CRASK_KEY) === 'yes') { crChecked = 0; await crAutoCheck(true); return 'done'; }
  if (!syncCfg.crOwn || !syncCfg.token) return false;
  const start = Date.now();
  if (!(await crStartJob())) { await syncNow({ manual: false }); return 'nokey'; }
  if (onStep) onStep('Reading Crunchyroll…');
  while (Date.now() - start < 180e3) {
    await new Promise(r => setTimeout(r, 7000));
    try { await crFromGist(await gh('/gists/' + syncCfg.gistId)); } catch {}
    if ((syncCfg.crChecked || 0) > start - 5000) { await syncNow({ manual: false }); return 'done'; }
  }
  return 'slow';
}
function crLine() {
  if (!syncCfg.crOwn && (!CR_GIST || localStorage.getItem(CRASK_KEY) !== 'yes')) return '';
  return `<strong>Automatic.</strong> Episodes you finish on Crunchyroll get ticked here by themselves.<br>Last synced with Crunchyroll: ${syncCfg.crChecked ? ago(syncCfg.crChecked) : 'not yet'}.`;
}
function drawCrLine() { const el = document.getElementById('crline'); if (el) el.innerHTML = crLine(); }
setTimeout(() => crAutoCheck(), 2500);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') crAutoCheck(); });

setTimeout(trimCache, 4000);

// Ask the browser not to clear our data when space runs low.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// Restore from the backup if the main copy was wiped; otherwise refresh the backup.
backupRead().then(str => {
  let local = null;
  try { local = localStorage.getItem(STORE_KEY); } catch {}
  if (local == null && str) {
    let restored = null;
    try { restored = normalizeState(JSON.parse(str)); } catch {}
    if (restored && (Object.keys(restored.items).length || restored.apiKey)) {
      state = restored;
      save();
      render();
      toast('Library restored');
      return;
    }
  }
  if (local != null && local !== str) backupWrite(local);
}).finally(() => syncNow());

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') syncNow();
});

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register(document.documentElement.dataset.sw || 'sw.js').catch(() => {});
}
