/* ==========================================================================
   shared.js — Centralized utilities for Jonathan Ie's project pages

   Sections:
     1. Curriculum registry  — built-in HSK sheets, built-in TOEIC (English)
                               lists from toeic.js, and any Google Sheet link
                               a visitor pastes (saved in their browser).
                               Every level has a `lang` ('zh' or 'en'); games
                               only see Mandarin unless they opt in to English.
     2. Vocabulary fetching  — keyless gviz CSV export, cached, validated.
     3. Level <select> + "Add a sheet link" dialog, shared by every game.
     4. Learning progress    — per-word Leitner boxes shared across games.
     5. Pinyin & tone tools  — syllable splitting, tone detection, colouring.
     6. Speech               — browser text-to-speech for Mandarin.
     7. Misc helpers         — shuffle, escapeHtml.
   ========================================================================== */

/* ==========================================================================
   1. Curriculum registry
   ========================================================================== */

/**
 * Vocabulary sheets are fetched via Google's public "gviz" CSV export.
 * This requires ZERO API key — the source spreadsheet just needs to be
 * shared as "Anyone with the link can view" (Share -> General access).
 *
 * Sheet layout (any tab):  A = Chinese word · B = pinyin · C = meaning.
 * A header row is optional and detected automatically.
 */
const VOCAB_SHEET_NAME = 'vocabs';
const VOCAB_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const VOCAB_CACHE_PREFIX = 'vocabCache2:';
const CUSTOM_SHEETS_KEY = 'customVocabSheets';
const ACTIVE_SHEET_KEY = 'activeVocabSheet';
const ADD_SHEET_OPTION = '__add_sheet__';
const ACTIVE_SHEET_EN_KEY = 'activeVocabSheetEn';
const ACTIVE_LANG_KEY = 'activeVocabLang';

/** Built-in curricula (their vocab lives on a tab named "vocabs"). */
const BUILTIN_LEVELS = [
  { id: '1wOdT3XP0XFnD4OHEjOwvMhk4pKqRAU3TZ9sHzKuJFkU', label: 'HSK 1' },
  { id: '1F4-cr9gya_fc8N-MlcwngH9oAwXLVbq-Cqcljww522k', label: 'HSK 2' },
  { id: '18qSMMc3F8NXKWOEFAflddZYYP-swUkqgziX0RRtioYk', label: 'HSK 3' },
  { id: '1xSrE6yfKhaOhhKn1uoy8M0oi1rdvsqlLlLLLccuiTTQ', label: 'HSK 4' },
  { id: '1tL5c0P0iNlx-lBSuI3P_4Nwr5R39pD505G4P6ekMR58', label: 'HSK 5' },
  { id: '1w_nu8tAJ6Gqts7gHyeL79e6LYPfQaVfUkMkY2MbeOdI', label: "Jojo's Level" },
].map(l => ({ ...l, lang: 'zh' }));

/**
 * Built-in English curricula, by TOEIC certificate colour band. Their words
 * (and TOEIC Part 5-style sentence items) live in toeic.js — no sheet needed.
 * Only games that pass { langs: ['zh', 'en'] } to populateLevelSelect see them.
 */
const TOEIC_LEVELS = [
  { id: 'toeic-brown', label: 'TOEIC Brown · 220–465', lang: 'en' },
  { id: 'toeic-green', label: 'TOEIC Green · 470–725', lang: 'en' },
  { id: 'toeic-blue',  label: 'TOEIC Blue · 730–855',  lang: 'en' },
  { id: 'toeic-gold',  label: 'TOEIC Gold · 860–990',  lang: 'en' },
];

const LANG_NAMES = { zh: 'Mandarin', en: 'English' };

/**
 * Every selectable curriculum: built-ins followed by the visitor's own
 * saved sheet links. Entries: { id, label, custom? }. `id` is the value
 * every game passes to fetchVocabularyFromSheet() — for custom sheets it
 * is "<spreadsheetId>~<gid>".
 */
const VOCAB_LEVELS = [...BUILTIN_LEVELS, ...TOEIC_LEVELS].map(l => ({ ...l }));

function readCustomSheets() {
  try {
    const list = JSON.parse(localStorage.getItem(CUSTOM_SHEETS_KEY) || '[]');
    return Array.isArray(list) ? list.filter(s => s && s.id && s.label) : [];
  } catch {
    return [];
  }
}

function writeCustomSheets(list) {
  try { localStorage.setItem(CUSTOM_SHEETS_KEY, JSON.stringify(list)); } catch { /* not persisted */ }
}

function syncCustomLevels() {
  for (let i = VOCAB_LEVELS.length - 1; i >= 0; i--) {
    if (VOCAB_LEVELS[i].custom) VOCAB_LEVELS.splice(i, 1);
  }
  readCustomSheets().forEach(s => VOCAB_LEVELS.push({ id: s.id, label: s.label, custom: true, lang: s.lang === 'en' ? 'en' : 'zh' }));
}

/** 'zh' or 'en' for a level key (unknown keys count as Mandarin). */
function levelLang(key) {
  const found = VOCAB_LEVELS.find(l => l.id === key);
  return found ? found.lang : 'zh';
}

function isToeicLevel(key) {
  return TOEIC_LEVELS.some(l => l.id === key);
}

/**
 * Accepts a full Google Sheets URL (…/spreadsheets/d/<ID>/edit#gid=<GID>)
 * or a bare spreadsheet ID. Returns { sheetId, gid } or null.
 */
function parseSheetLink(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  const idMatch = text.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  const sheetId = idMatch ? idMatch[1] : (/^[a-zA-Z0-9_-]{20,}$/.test(text) ? text : null);
  if (!sheetId) return null;
  const gidMatch = text.match(/[#&?]gid=(\d+)/);
  return { sheetId, gid: gidMatch ? gidMatch[1] : '0' };
}

function levelKeyFor(sheetId, gid) {
  return `${sheetId}~${gid || '0'}`;
}

/** Resolve a level key to what the fetcher needs. */
function resolveLevelKey(key) {
  if (isToeicLevel(key)) return { sheetId: null, gid: null, builtin: true, inline: true };
  const builtin = BUILTIN_LEVELS.find(l => l.id === key);
  if (builtin) return { sheetId: key, gid: null, builtin: true };
  const [sheetId, gid] = String(key).split('~');
  return { sheetId, gid: gid || '0', builtin: false };
}

/** Save a custom sheet link. Returns its level key. */
function addCustomSheet(link, label, lang = 'zh') {
  const parsed = parseSheetLink(link);
  if (!parsed) throw new Error('That does not look like a Google Sheets link.');
  const id = levelKeyFor(parsed.sheetId, parsed.gid);
  const list = readCustomSheets().filter(s => s.id !== id);
  const cleanLabel = String(label || '').trim().slice(0, 40) || `My sheet ${list.length + 1}`;
  list.push({ id, label: cleanLabel, addedAt: Date.now(), lang: lang === 'en' ? 'en' : 'zh' });
  writeCustomSheets(list);
  syncCustomLevels();
  return id;
}

function removeCustomSheet(key) {
  const lang = levelLang(key);
  writeCustomSheets(readCustomSheets().filter(s => s.id !== key));
  syncCustomLevels();
  try {
    if (localStorage.getItem(activeKeyFor(lang)) === key) localStorage.removeItem(activeKeyFor(lang));
  } catch { /* ignore */ }
}

function getLevelLabel(key) {
  const found = VOCAB_LEVELS.find(l => l.id === key);
  return found ? found.label : 'Custom sheet';
}

function activeKeyFor(lang) {
  return lang === 'en' ? ACTIVE_SHEET_EN_KEY : ACTIVE_SHEET_KEY;
}

/**
 * The curriculum the visitor last picked (shared by every game). Mandarin and
 * English choices are remembered separately, so picking a TOEIC list in an
 * English-capable game never changes what the Mandarin-only games load.
 * Pass { langs: ['zh', 'en'] } to get the most recent choice of either.
 */
function getActiveLevel({ langs = ['zh'] } = {}) {
  const ok = key => key && VOCAB_LEVELS.some(l => l.id === key && langs.includes(l.lang));
  try {
    const last = localStorage.getItem(ACTIVE_LANG_KEY);
    const order = langs.includes(last) ? [last, ...langs.filter(l => l !== last)] : langs;
    for (const lang of order) {
      const key = localStorage.getItem(activeKeyFor(lang));
      if (ok(key)) return key;
    }
  } catch { /* ignore */ }
  return (VOCAB_LEVELS.find(l => langs.includes(l.lang)) || VOCAB_LEVELS[0]).id;
}

function setActiveLevel(key) {
  const lang = levelLang(key);
  try {
    localStorage.setItem(activeKeyFor(lang), key);
    localStorage.setItem(ACTIVE_LANG_KEY, lang);
  } catch { /* ignore */ }
}

/** A link that opens `page` with this curriculum pre-loaded. */
function curriculumShareLink(key, page = '') {
  const { sheetId, gid, builtin } = resolveLevelKey(key);
  const base = new URL(page || location.pathname, location.href);
  base.search = '';
  base.hash = '';
  if (!builtin) {
    base.searchParams.set('sheet', `https://docs.google.com/spreadsheets/d/${sheetId}/edit#gid=${gid}`);
    base.searchParams.set('name', getLevelLabel(key));
    if (levelLang(key) === 'en') base.searchParams.set('lang', 'en');
  } else {
    base.searchParams.set('level', getLevelLabel(key));
  }
  return base.toString();
}

/**
 * ?sheet=<google sheets link or id>&name=<label>  → adds + activates it
 *                                                  (&lang=en for an English list).
 * ?level=HSK 2                                     → activates a built-in.
 * Lets a teacher share one link that sets every game to their word list.
 */
function applyCurriculumFromUrl() {
  try {
    const params = new URLSearchParams(location.search);
    const sheet = params.get('sheet');
    if (sheet && parseSheetLink(sheet)) {
      setActiveLevel(addCustomSheet(sheet, params.get('name') || 'Shared sheet', params.get('lang') === 'en' ? 'en' : 'zh'));
      return;
    }
    const level = params.get('level');
    if (level) {
      const found = VOCAB_LEVELS.find(l => l.label.toLowerCase() === level.toLowerCase());
      if (found) setActiveLevel(found.id);
    }
  } catch { /* ignore malformed params */ }
}

syncCustomLevels();
applyCurriculumFromUrl();

/* ==========================================================================
   2. Vocabulary fetching
   ========================================================================== */

/**
 * Small offline sample so a game never hard-fails if a sheet is
 * unreachable (network hiccup, sharing misconfigured, wrong ID, etc).
 */
const FALLBACK_VOCAB = [
  { vocab: '你好', pinyin: 'nǐ hǎo', meaning: 'hello', pass: 0 },
  { vocab: '谢谢', pinyin: 'xiè xie', meaning: 'thank you', pass: 0 },
  { vocab: '再见', pinyin: 'zài jiàn', meaning: 'goodbye', pass: 0 },
  { vocab: '朋友', pinyin: 'péng yǒu', meaning: 'friend', pass: 0 },
  { vocab: '学习', pinyin: 'xué xí', meaning: 'to study', pass: 0 },
  { vocab: '水', pinyin: 'shuǐ', meaning: 'water', pass: 0 },
  { vocab: '老师', pinyin: 'lǎo shī', meaning: 'teacher', pass: 0 },
  { vocab: '书', pinyin: 'shū', meaning: 'book', pass: 0 },
  { vocab: '吃饭', pinyin: 'chī fàn', meaning: 'to eat a meal', pass: 0 },
  { vocab: '喝茶', pinyin: 'hē chá', meaning: 'to drink tea', pass: 0 },
  { vocab: '中国', pinyin: 'zhōng guó', meaning: 'China', pass: 0 },
  { vocab: '学生', pinyin: 'xué sheng', meaning: 'student', pass: 0 },
  { vocab: '妈妈', pinyin: 'mā ma', meaning: 'mom', pass: 0 },
  { vocab: '猫', pinyin: 'māo', meaning: 'cat', pass: 0 },
  { vocab: '狗', pinyin: 'gǒu', meaning: 'dog', pass: 0 },
  { vocab: '大', pinyin: 'dà', meaning: 'big', pass: 0 },
  { vocab: '小', pinyin: 'xiǎo', meaning: 'small', pass: 0 },
  { vocab: '天气', pinyin: 'tiān qì', meaning: 'weather', pass: 0 },
  { vocab: '电脑', pinyin: 'diàn nǎo', meaning: 'computer', pass: 0 },
  { vocab: '手机', pinyin: 'shǒu jī', meaning: 'mobile phone', pass: 0 },
];

const FALLBACK_VOCAB_EN = [
  ['schedule', 'n.', 'a plan of times for events or tasks'],
  ['deadline', 'n.', 'the latest time to finish something'],
  ['colleague', 'n.', 'a person you work with'],
  ['receipt', 'n.', 'a paper showing that you have paid'],
  ['invoice', 'n.', 'a bill listing goods and the amount owed'],
  ['postpone', 'v.', 'to move to a later time'],
  ['negotiate', 'v.', 'to discuss in order to reach an agreement'],
  ['available', 'adj.', 'free to be used or seen'],
  ['refund', 'n.', 'money given back to a customer'],
  ['venue', 'n.', 'the place where an event happens'],
  ['submit', 'v.', 'to hand in for approval'],
  ['urgent', 'adj.', 'needing attention immediately'],
].map(([vocab, pos, meaning]) => ({ vocab, pinyin: '', pos, meaning, pass: 0, lang: 'en' }));

/** Last fetch error per level key (null when the last fetch succeeded). */
const vocabFetchErrors = {};

/**
 * Minimal RFC4180-ish CSV parser (handles quoted fields, embedded commas
 * and escaped quotes) — enough for Google's gviz CSV export.
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuotes = false;
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else {
      field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.length && r.some(cell => cell !== ''));
}

function vocabCacheGet(key) {
  try {
    const raw = localStorage.getItem(VOCAB_CACHE_PREFIX + key);
    if (!raw) return null;
    const { ts, data } = JSON.parse(raw);
    if (Date.now() - ts > VOCAB_CACHE_TTL_MS) return null;
    return data;
  } catch {
    return null;
  }
}

function vocabCacheSet(key, data) {
  try {
    localStorage.setItem(VOCAB_CACHE_PREFIX + key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    /* storage full/unavailable — caching is a nice-to-have, not required */
  }
}

const HAN_RE = /\p{Script=Han}/u;

function looksLikeHeaderRow(row) {
  const a = (row[0] || '').trim();
  const b = (row[1] || '').trim();
  if (/^(vocab|word|chinese|hanzi|character|term|english|汉字|漢字|词|詞|中文|生词|生詞)/i.test(a)) return true;
  if (/^pinyin$|^拼音$|^(part of speech|pos|type)$/i.test(b)) return true;
  return false;
}

/**
 * Turn raw CSV rows into vocab items.
 *   Mandarin: A word, B pinyin, C meaning, D pass.
 *   English:  A word, B part of speech (optional), C meaning.
 */
function rowsToVocab(rows, lang = 'zh') {
  if (rows.length && looksLikeHeaderRow(rows[0])) rows = rows.slice(1);
  const seen = new Set();
  const data = [];
  rows.forEach(r => {
    const item = lang === 'en'
      ? { vocab: (r[0] || '').trim(), pinyin: '', pos: (r[1] || '').trim(), meaning: (r[2] || '').trim(), pass: 0, lang: 'en' }
      : {
        vocab: (r[0] || '').trim(),
        pinyin: (r[1] || '').trim().normalize('NFC'),
        meaning: (r[2] || '').trim(),
        pass: parseInt(r[3], 10) || 0,
      };
    if (!item.vocab || (!item.pinyin && !item.meaning)) return;
    if (lang === 'en' && !item.meaning) return;
    if (seen.has(item.vocab)) return;
    seen.add(item.vocab);
    data.push(item);
  });
  return data;
}

async function fetchSheetCsv(sheetId, { sheetName, gid }) {
  const tab = sheetName ? `sheet=${encodeURIComponent(sheetName)}` : `gid=${encodeURIComponent(gid || '0')}`;
  const url = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/gviz/tq?tqx=out:csv&headers=0&range=A1:D&${tab}`;
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} — is the sheet shared as "Anyone with the link"?`);
  const text = await res.text();
  if (/^\s*</.test(text)) throw new Error('Google returned a sign-in page — share the sheet as "Anyone with the link can view".');
  return text;
}

/**
 * Load a curriculum. Never throws; reports problems via the result.
 * @returns {Promise<{words: Array, error: string|null, fallback: boolean}>}
 */
async function loadVocabulary(levelKey, opts = {}) {
  const { forceRefresh = false } = opts;
  const key = levelKey || getActiveLevel();
  const lang = opts.lang || levelLang(key);
  const fallbackList = lang === 'en' ? FALLBACK_VOCAB_EN : FALLBACK_VOCAB;

  if (isToeicLevel(key)) {
    const list = typeof TOEIC_VOCAB !== 'undefined' && TOEIC_VOCAB[key];
    if (list && list.length) {
      vocabFetchErrors[key] = null;
      return { words: list.map(w => ({ ...w })), error: null, fallback: false };
    }
    vocabFetchErrors[key] = 'The TOEIC word list (toeic.js) did not load.';
    return { words: fallbackList, error: vocabFetchErrors[key], fallback: true };
  }

  if (!forceRefresh) {
    const cached = vocabCacheGet(key);
    if (cached && cached.length) {
      vocabFetchErrors[key] = null;
      return { words: cached, error: null, fallback: false };
    }
  }

  const { sheetId, gid, builtin } = resolveLevelKey(key);
  try {
    let text;
    if (builtin) {
      try {
        text = await fetchSheetCsv(sheetId, { sheetName: VOCAB_SHEET_NAME });
      } catch {
        text = await fetchSheetCsv(sheetId, { gid: '0' });
      }
    } else {
      text = await fetchSheetCsv(sheetId, { gid });
    }
    const data = rowsToVocab(parseCsv(text), lang);
    if (!data.length) {
      throw new Error(lang === 'en'
        ? 'No words found. Put the English word in column A, the part of speech in B (optional) and the meaning in C.'
        : 'No words found. Put Chinese in column A, pinyin in B and the meaning in C.');
    }
    vocabCacheSet(key, data);
    vocabFetchErrors[key] = null;
    return { words: data, error: null, fallback: false };
  } catch (err) {
    console.error('[shared.js] Vocabulary fetch failed, using offline sample list:', err);
    vocabFetchErrors[key] = err.message || String(err);
    return { words: fallbackList, error: vocabFetchErrors[key], fallback: true };
  }
}

/**
 * Backwards-compatible fetcher used by the older games: resolves to the word
 * array (or the offline sample, with a small on-page notice, on failure).
 */
async function fetchVocabularyFromSheet(levelKey, opts = {}) {
  const result = await loadVocabulary(levelKey, opts);
  if (result.fallback && typeof document !== 'undefined') {
    showVocabNotice(`Couldn't load "${getLevelLabel(levelKey)}" (${result.error}) — playing with a small sample list instead.`);
  }
  return result.words;
}

/* ==========================================================================
   3. Level <select> + "Add a sheet link" dialog
   ========================================================================== */

let sharedUiStylesInjected = false;

function injectSharedUiStyles() {
  if (sharedUiStylesInjected || typeof document === 'undefined') return;
  sharedUiStylesInjected = true;
  const style = document.createElement('style');
  style.textContent = `
    .tone-1{color:#ff5d5d}.tone-2{color:#f7a531}.tone-3{color:#35c46a}.tone-4{color:#4c95ff}.tone-5{color:#9aa4b2}
    .cv-notice{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:9000;max-width:min(92vw,560px);
      background:rgba(60,22,10,.94);color:#ffe3cf;border:1px solid #f97316;border-radius:14px;padding:10px 40px 10px 14px;
      font:500 .85rem/1.45 Inter,system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.4)}
    .cv-notice button{position:absolute;top:6px;right:8px;background:none;border:0;color:inherit;font-size:1.1rem;cursor:pointer}
    .cv-dialog-overlay{position:fixed;inset:0;z-index:9500;background:rgba(2,6,16,.72);backdrop-filter:blur(4px);
      display:flex;align-items:center;justify-content:center;padding:16px}
    .cv-dialog{width:min(94vw,500px);max-height:88vh;overflow:auto;background:#101d3f;color:#e8edf5;border:1px solid rgba(255,255,255,.12);
      border-radius:20px;padding:22px;box-shadow:0 20px 60px rgba(0,0,0,.5);font:400 .95rem/1.5 Inter,system-ui,sans-serif}
    .cv-dialog h2{font:700 1.25rem Outfit,Inter,sans-serif;margin:0 0 6px}
    .cv-dialog p{margin:0 0 12px;color:#8fa4c4;font-size:.85rem}
    .cv-dialog label{display:block;font-size:.8rem;color:#8fa4c4;margin:10px 0 4px}
    .cv-dialog input{width:100%;box-sizing:border-box;min-height:42px;padding:9px 12px;border-radius:10px;border:1px solid rgba(255,255,255,.14);
      background:rgba(255,255,255,.05);color:inherit;font:inherit}
    .cv-dialog__row{display:flex;gap:8px;justify-content:flex-end;margin-top:16px;flex-wrap:wrap}
    .cv-dialog button{min-height:40px;padding:8px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:transparent;
      color:inherit;font:600 .9rem Inter,system-ui,sans-serif;cursor:pointer}
    .cv-dialog button.cv-primary{background:linear-gradient(135deg,#3b8bff,#245ecf);border-color:transparent}
    .cv-dialog button:disabled{opacity:.5;cursor:wait}
    .cv-dialog__status{margin-top:12px;font-size:.85rem;min-height:1.2em}
    .cv-dialog__status.is-error{color:#ff8a8a}.cv-dialog__status.is-ok{color:#6ee7a0}
    .cv-dialog__preview{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
    .cv-dialog__preview span{padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.07);font-size:.85rem}
    .cv-dialog__saved{list-style:none;margin:6px 0 0;padding:0;display:flex;flex-direction:column;gap:6px}
    .cv-dialog__saved li{display:flex;align-items:center;gap:8px;padding:6px 10px;border-radius:10px;background:rgba(255,255,255,.04)}
    .cv-dialog__saved li span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cv-dialog__saved li button{min-height:30px;padding:2px 10px;font-size:.8rem}
    .cv-dialog code{background:rgba(255,255,255,.08);padding:1px 6px;border-radius:6px}
    .cv-dialog__langs{display:flex;gap:16px;margin:4px 0 2px}
    .cv-dialog__langs label{display:flex;align-items:center;gap:6px;margin:0;color:inherit;font-size:.9rem;cursor:pointer}
    .cv-dialog__langs input{width:auto;min-height:0}
  `;
  document.head.appendChild(style);
}

function showVocabNotice(message) {
  if (typeof document === 'undefined') return;
  injectSharedUiStyles();
  document.querySelectorAll('.cv-notice').forEach(n => n.remove());
  const el = document.createElement('div');
  el.className = 'cv-notice';
  el.setAttribute('role', 'status');
  el.innerHTML = `${escapeHtml(message)}<button type="button" aria-label="Dismiss">×</button>`;
  el.querySelector('button').addEventListener('click', () => el.remove());
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 12000);
}

/**
 * Modal for pasting a Google Sheets link. Validates the sheet (fetches it and
 * previews a few words) before saving. Resolves to the new level key, or null
 * if the visitor cancelled.
 */
function openSheetLinkDialog({ langs = ['zh'] } = {}) {
  injectSharedUiStyles();
  const offerEnglish = langs.includes('en');
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = 'cv-dialog-overlay';
    overlay.innerHTML = `
      <div class="cv-dialog" role="dialog" aria-modal="true" aria-labelledby="cv-dialog-title">
        <h2 id="cv-dialog-title">Use your own word list</h2>
        <p id="cv-sheet-help"></p>
        ${offerEnglish ? `
        <div class="cv-dialog__langs" role="radiogroup" aria-label="Language of the list">
          <label><input type="radio" name="cv-sheet-lang" value="zh" checked /> Mandarin</label>
          <label><input type="radio" name="cv-sheet-lang" value="en" /> English</label>
        </div>` : ''}
        <label for="cv-sheet-link">Google Sheets link</label>
        <input id="cv-sheet-link" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" autocomplete="off" spellcheck="false" />
        <label for="cv-sheet-name">Name (optional)</label>
        <input id="cv-sheet-name" type="text" maxlength="40" placeholder="e.g. Chapter 3 words" />
        <div class="cv-dialog__status" id="cv-sheet-status" aria-live="polite"></div>
        <div class="cv-dialog__preview" id="cv-sheet-preview"></div>
        <div id="cv-sheet-saved-wrap"></div>
        <div class="cv-dialog__row">
          <button type="button" id="cv-sheet-cancel">Cancel</button>
          <button type="button" class="cv-primary" id="cv-sheet-add">Load &amp; use</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const linkInput = overlay.querySelector('#cv-sheet-link');
    const nameInput = overlay.querySelector('#cv-sheet-name');
    const status = overlay.querySelector('#cv-sheet-status');
    const preview = overlay.querySelector('#cv-sheet-preview');
    const addBtn = overlay.querySelector('#cv-sheet-add');
    const savedWrap = overlay.querySelector('#cv-sheet-saved-wrap');
    const help = overlay.querySelector('#cv-sheet-help');
    const chosenLang = () => {
      const checked = overlay.querySelector('input[name="cv-sheet-lang"]:checked');
      return checked && checked.value === 'en' ? 'en' : 'zh';
    };
    function renderHelp() {
      help.innerHTML = chosenLang() === 'en'
        ? 'Paste a Google Sheets link. Column <code>A</code> = English word, <code>B</code> = part of speech (optional), <code>C</code> = meaning. Share it as <b>Anyone with the link → Viewer</b>. It\'s saved in this browser.'
        : 'Paste a Google Sheets link. Column <code>A</code> = Chinese, <code>B</code> = pinyin, <code>C</code> = meaning. Share it as <b>Anyone with the link → Viewer</b>. It\'s saved in this browser and every game can use it.';
    }
    renderHelp();
    overlay.querySelectorAll('input[name="cv-sheet-lang"]').forEach(r => r.addEventListener('change', renderHelp));

    function renderSaved() {
      const saved = readCustomSheets().filter(s => langs.includes(s.lang === 'en' ? 'en' : 'zh'));
      savedWrap.innerHTML = saved.length
        ? `<label>Your saved sheets</label><ul class="cv-dialog__saved">${saved.map(s =>
            `<li><span>${escapeHtml(s.label)}</span><button type="button" data-remove="${escapeHtml(s.id)}">Remove</button></li>`).join('')}</ul>`
        : '';
    }
    renderSaved();
    savedWrap.addEventListener('click', e => {
      const id = e.target.getAttribute && e.target.getAttribute('data-remove');
      if (id) { removeCustomSheet(id); renderSaved(); }
    });

    function close(result) {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
      resolve(result);
    }
    function onKey(e) { if (e.key === 'Escape') close(null); }
    document.addEventListener('keydown', onKey);
    overlay.addEventListener('click', e => { if (e.target === overlay) close(null); });
    overlay.querySelector('#cv-sheet-cancel').addEventListener('click', () => close(null));

    async function submit() {
      const parsed = parseSheetLink(linkInput.value);
      preview.innerHTML = '';
      if (!parsed) {
        status.className = 'cv-dialog__status is-error';
        status.textContent = 'Paste the full link from your browser address bar (it contains /spreadsheets/d/…).';
        return;
      }
      addBtn.disabled = true;
      status.className = 'cv-dialog__status';
      status.textContent = 'Checking your sheet…';
      const key = levelKeyFor(parsed.sheetId, parsed.gid);
      const lang = chosenLang();
      const result = await loadVocabulary(key, { forceRefresh: true, lang });
      addBtn.disabled = false;
      if (result.fallback) {
        status.className = 'cv-dialog__status is-error';
        status.textContent = `Couldn't read that sheet: ${result.error}`;
        return;
      }
      const words = result.words;
      status.className = 'cv-dialog__status is-ok';
      status.textContent = `✓ Found ${words.length} words.`;
      preview.innerHTML = words.slice(0, 5)
        .map(w => lang === 'en'
          ? `<span>${escapeHtml(w.vocab)}${w.pos ? ` · <i>${escapeHtml(w.pos)}</i>` : ''} · ${escapeHtml(w.meaning)}</span>`
          : `<span>${escapeHtml(w.vocab)} · ${pinyinHtml(w.pinyin)} · ${escapeHtml(w.meaning)}</span>`).join('');
      const savedKey = addCustomSheet(linkInput.value, nameInput.value, lang);
      setActiveLevel(savedKey);
      setTimeout(() => close(savedKey), 900);
    }
    addBtn.addEventListener('click', submit);
    linkInput.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    linkInput.focus();
  });
}

function selectLangs(selectEl) {
  const langs = String(selectEl.dataset.cvLangs || 'zh').split(',').filter(l => l === 'zh' || l === 'en');
  return langs.length ? langs : ['zh'];
}

function fillLevelOptions(selectEl, selected) {
  const langs = selectLangs(selectEl);
  const levels = VOCAB_LEVELS.filter(l => langs.includes(l.lang));
  const opt = l => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.label)}</option>`;
  const group = (label, list) => (list.length ? `<optgroup label="${escapeHtml(label)}">${list.map(opt).join('')}</optgroup>` : '');
  const customs = levels.filter(l => l.custom);
  const customLabel = l => (langs.length > 1 ? { ...l, label: `${l.label} (${LANG_NAMES[l.lang]})` } : l);
  selectEl.innerHTML =
    (langs.length > 1
      ? group('Mandarin · HSK', levels.filter(l => !l.custom && l.lang === 'zh')) +
        group('English · TOEIC', levels.filter(l => !l.custom && l.lang === 'en'))
      : group('Built-in', levels.filter(l => !l.custom))) +
    group('My sheets', customs.map(customLabel)) +
    `<option value="${ADD_SHEET_OPTION}">➕ Use my own Google Sheet link…</option>`;
  selectEl.value = levels.some(l => l.id === selected) ? selected : (levels[0] || VOCAB_LEVELS[0]).id;
}

/**
 * Fill a <select> with every curriculum (built-in + saved sheet links) and an
 * "add a sheet link" entry that opens the paste dialog. The choice is
 * remembered and shared across all games. Returns the element for chaining.
 * Pass { langs: ['zh', 'en'] } to also offer the English (TOEIC) lists.
 */
function populateLevelSelect(selectEl, { langs } = {}) {
  injectSharedUiStyles();
  if (langs || !selectEl.dataset.cvLangs) selectEl.dataset.cvLangs = (langs || ['zh']).join(',');
  fillLevelOptions(selectEl, getActiveLevel({ langs: selectLangs(selectEl) }));
  if (selectEl.dataset.cvWired) return selectEl;
  selectEl.dataset.cvWired = '1';
  let previous = selectEl.value;
  // Capture phase so the game's own change handlers never see the sentinel value.
  selectEl.addEventListener('change', async e => {
    if (selectEl.value !== ADD_SHEET_OPTION) {
      previous = selectEl.value;
      setActiveLevel(previous);
      return;
    }
    e.stopImmediatePropagation();
    const key = await openSheetLinkDialog({ langs: selectLangs(selectEl) });
    document.querySelectorAll('select[data-cv-wired]').forEach(s => {
      fillLevelOptions(s, s === selectEl ? (key || previous) : s.value);
    });
    previous = selectEl.value;
    if (key) selectEl.dispatchEvent(new Event('change'));
  }, true);
  return selectEl;
}

/* ==========================================================================
   4. Learning progress (shared across every game, per curriculum)

   Each word sits in a Leitner box 0–5. Correct answers move it up a box,
   mistakes drop it back to box 1. Box ≥ 4 counts as "mastered". Games use
   pickStudyWords() so shaky and unseen words come up more often.
   ========================================================================== */

const PROGRESS_PREFIX = 'vocabProgress:';

function getProgress(levelKey) {
  try { return JSON.parse(localStorage.getItem(PROGRESS_PREFIX + levelKey) || '{}') || {}; } catch { return {}; }
}

function saveProgress(levelKey, progress) {
  try { localStorage.setItem(PROGRESS_PREFIX + levelKey, JSON.stringify(progress)); } catch { /* ignore */ }
}

/** Record one answer for a word. Returns the word's new box (0–5). */
function recordAnswer(levelKey, vocab, correct) {
  if (!levelKey || !vocab) return 0;
  const progress = getProgress(levelKey);
  const s = progress[vocab] || { box: 0, seen: 0, right: 0, last: 0 };
  s.seen++;
  if (correct) { s.right++; s.box = Math.min(5, s.box + 1); }
  else s.box = 1;
  s.last = Date.now();
  progress[vocab] = s;
  saveProgress(levelKey, progress);
  return s.box;
}

function wordBox(levelKey, vocab) {
  const s = getProgress(levelKey)[vocab];
  return s ? s.box : 0;
}

/**
 * Weighted random pick of `n` distinct words: unseen and low-box words are
 * much more likely, mastered words still appear occasionally for review.
 */
function pickStudyWords(words, n, levelKey) {
  const progress = levelKey ? getProgress(levelKey) : {};
  const now = Date.now();
  const pool = words.map(w => {
    const s = progress[w.vocab];
    let weight;
    if (!s) weight = 4;
    else {
      const daysAgo = (now - s.last) / 86400000;
      weight = (6 - s.box) * (1 + Math.min(daysAgo, 7) / 2);
    }
    return { w, key: Math.pow(Math.random(), 1 / weight) };
  });
  pool.sort((a, b) => b.key - a.key);
  return pool.slice(0, Math.min(n, pool.length)).map(p => p.w);
}

function progressSummary(levelKey, words) {
  const progress = getProgress(levelKey);
  let seen = 0; let mastered = 0;
  words.forEach(w => {
    const s = progress[w.vocab];
    if (s) { seen++; if (s.box >= 4) mastered++; }
  });
  return { total: words.length, seen, mastered };
}

/* ==========================================================================
   4b. Drill sets ("learn these 10 words, then play")

   Before a game starts, the player gets a small set of words to study. The
   game then plays only those words, so a session is a focused drill instead
   of a random sample of the whole list. The set is remembered per curriculum
   until the player shuffles it. Clicking a word means "I know this one": it is
   swapped for a fresh word and kept out of future picks for a while.
   ========================================================================== */

const STUDY_SET_SIZE = 10;
const STUDY_SET_PREFIX = 'studySet:';
const STUDY_KNOWN_PREFIX = 'studyKnown:';
const STUDY_KNOWN_LIMIT = 400;

function readJsonList(key) {
  try { const v = JSON.parse(localStorage.getItem(key) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function writeJsonList(key, list) {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch { /* ignore */ }
}

/** Words the player marked as "already know" on this curriculum (most recent last). */
function getKnownWords(levelKey) {
  return readJsonList(STUDY_KNOWN_PREFIX + levelKey);
}
function markWordKnown(levelKey, vocab) {
  const list = getKnownWords(levelKey).filter(v => v !== vocab);
  list.push(vocab);
  writeJsonList(STUDY_KNOWN_PREFIX + levelKey, list.slice(-STUDY_KNOWN_LIMIT));
}

/**
 * Pick `n` fresh words, avoiding `exclude` (vocab strings) and, while there are
 * enough other words, the ones marked as known. Weighted by learning progress.
 */
function pickFreshWords(words, n, levelKey, exclude = []) {
  if (n <= 0) return [];
  const skip = new Set(exclude);
  const known = new Set(getKnownWords(levelKey));
  const tiers = [
    words.filter(w => !skip.has(w.vocab) && !known.has(w.vocab)),
    words.filter(w => !skip.has(w.vocab) && known.has(w.vocab)),
  ];
  const out = [];
  for (const tier of tiers) {
    if (out.length >= n) break;
    out.push(...pickStudyWords(tier, n - out.length, levelKey));
  }
  return out;
}

function saveStudySet(levelKey, set) {
  writeJsonList(STUDY_SET_PREFIX + levelKey, set.map(w => w.vocab));
}

/**
 * The saved drill set for a curriculum, topped up to `size` if words went
 * missing (e.g. the sheet changed). No UI. Use it where a picker makes no
 * sense, e.g. a quick rematch.
 */
function getStudySet(levelKey, words, size = STUDY_SET_SIZE) {
  const byVocab = new Map(words.map(w => [w.vocab, w]));
  const n = Math.min(size, words.length);
  const set = readJsonList(STUDY_SET_PREFIX + levelKey).map(v => byVocab.get(v)).filter(Boolean).slice(0, n);
  if (set.length < n) set.push(...pickFreshWords(words, n - set.length, levelKey, set.map(w => w.vocab)));
  saveStudySet(levelKey, set);
  return set;
}

function injectStudySetStyles() {
  if (typeof document === 'undefined' || document.getElementById('cv-study-styles')) return;
  const style = document.createElement('style');
  style.id = 'cv-study-styles';
  // Colours are custom properties so a game can restyle the panel from its own CSS.
  style.textContent = `
    :where(.cv-study-overlay){--cvs-bg:#0f1a36;--cvs-card:rgba(255,255,255,.045);--cvs-card-hover:rgba(255,255,255,.08);
      --cvs-line:rgba(255,255,255,.1);--cvs-text:#eef2f9;--cvs-muted:#8fa3c3;--cvs-accent:#5b9dff;--cvs-accent-ink:#fff;
      --cvs-swap:#f5b54a;--cvs-font:Inter,system-ui,sans-serif;--cvs-display:Outfit,Inter,system-ui,sans-serif;
      --cvs-word:"Noto Sans SC","PingFang SC","Microsoft YaHei",Outfit,Inter,sans-serif;
      position:fixed;inset:0;z-index:9400;display:flex;align-items:center;justify-content:center;padding:14px;
      background:rgba(2,6,16,.74);backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);animation:cvs-fade .18s ease-out}
    @keyframes cvs-fade{from{opacity:0}}
    @keyframes cvs-rise{from{opacity:0;transform:translateY(10px) scale(.985)}}
    @keyframes cvs-in{from{opacity:0;transform:scale(.94)}}
    .cv-study{width:min(96vw,760px);max-height:min(92vh,900px);display:flex;flex-direction:column;background:var(--cvs-bg);
      color:var(--cvs-text);border:1px solid var(--cvs-line);border-radius:20px;box-shadow:0 24px 70px rgba(0,0,0,.5);
      font:400 .95rem/1.45 var(--cvs-font);animation:cvs-rise .22s ease-out;overflow:hidden}
    .cv-study__head{padding:20px 22px 12px}
    .cv-study__eyebrow{font:700 .68rem/1 var(--cvs-font);letter-spacing:.14em;text-transform:uppercase;color:var(--cvs-accent);margin:0 0 8px}
    .cv-study__head h2{font:700 1.35rem/1.2 var(--cvs-display);margin:0 0 6px;color:var(--cvs-text)}
    .cv-study__head p{margin:0;color:var(--cvs-muted);font-size:.86rem;max-width:58ch}
    .cv-study__list{list-style:none;margin:0;padding:4px 22px 14px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;
      overflow:auto;overscroll-behavior:contain}
    .cv-study__item{position:relative;min-width:0}
    .cv-study__card{all:unset;box-sizing:border-box;width:100%;min-height:66px;display:grid;grid-template-columns:22px minmax(0,1fr);
      column-gap:10px;align-items:center;padding:10px 46px 10px 12px;border-radius:13px;background:var(--cvs-card);
      border:1px solid var(--cvs-line);cursor:pointer;transition:background .15s,border-color .15s,transform .15s;color:inherit}
    .cv-study__card:hover{background:var(--cvs-card-hover);border-color:color-mix(in srgb,var(--cvs-swap) 55%,transparent)}
    .cv-study__card:active{transform:scale(.985)}
    .cv-study__card:focus-visible{outline:2px solid var(--cvs-accent);outline-offset:2px}
    .cv-study__num{font:600 .7rem/1 var(--cvs-font);color:var(--cvs-muted);font-variant-numeric:tabular-nums;align-self:start;padding-top:5px}
    .cv-study__body{min-width:0;display:flex;flex-direction:column;gap:2px}
    .cv-study__line{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;min-width:0}
    .cv-study__word{font:600 1.2rem/1.2 var(--cvs-word);color:var(--cvs-text);overflow-wrap:anywhere}
    .cv-study__item.is-en .cv-study__word{font-family:var(--cvs-display);font-size:1.08rem}
    .cv-study__sub{font-size:.85rem;color:var(--cvs-muted)}
    .cv-study__sub i{font-style:italic}
    .cv-study__meaning{font-size:.84rem;color:var(--cvs-muted);overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
    .cv-study__hint{position:absolute;right:46px;top:8px;font:700 .62rem/1 var(--cvs-font);letter-spacing:.08em;text-transform:uppercase;
      color:var(--cvs-swap);opacity:0;transition:opacity .15s;pointer-events:none}
    .cv-study__card:hover .cv-study__hint,.cv-study__card:focus-visible .cv-study__hint{opacity:1}
    .cv-study__say{all:unset;box-sizing:border-box;position:absolute;right:8px;top:50%;transform:translateY(-50%);width:32px;height:32px;
      display:grid;place-items:center;border-radius:50%;color:var(--cvs-muted);cursor:pointer;transition:background .15s,color .15s}
    .cv-study__say:hover{background:var(--cvs-card-hover);color:var(--cvs-text)}
    .cv-study__say:focus-visible{outline:2px solid var(--cvs-accent)}
    .cv-study__say svg{width:17px;height:17px}
    .cv-study__item.is-new .cv-study__card{animation:cvs-in .26s ease-out;border-color:color-mix(in srgb,var(--cvs-swap) 70%,transparent)}
    .cv-study__foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:14px 22px 18px;border-top:1px solid var(--cvs-line)}
    .cv-study__meta{flex:1 1 180px;font-size:.8rem;color:var(--cvs-muted);min-width:0}
    .cv-study__foot button{min-height:42px;padding:9px 18px;border-radius:999px;border:1px solid var(--cvs-line);background:transparent;
      color:var(--cvs-text);font:600 .9rem var(--cvs-font);cursor:pointer;transition:background .15s,filter .15s;white-space:nowrap}
    .cv-study:focus{outline:none}
    .cv-study__foot button:not(.cv-study__go):hover{background:var(--cvs-card-hover)}
    .cv-study__foot button:focus-visible{outline:2px solid var(--cvs-accent);outline-offset:2px}
    .cv-study__foot .cv-study__go{background:var(--cvs-accent);color:var(--cvs-accent-ink);border-color:transparent}
    .cv-study__foot .cv-study__go:hover{filter:brightness(1.08)}
    @media (max-width:640px){
      .cv-study-overlay{padding:0;align-items:flex-end}
      .cv-study{width:100%;max-height:94dvh;border-radius:20px 20px 0 0}
      .cv-study__head{padding:18px 16px 10px}
      .cv-study__head h2{font-size:1.18rem}
      .cv-study__list{grid-template-columns:1fr;padding:2px 16px 12px;gap:6px}
      .cv-study__card{min-height:58px;padding:8px 44px 8px 10px}
      .cv-study__hint{display:none}
      .cv-study__foot{padding:12px 16px calc(14px + env(safe-area-inset-bottom))}
      .cv-study__meta{flex-basis:100%}
      .cv-study__foot button{flex:1 1 auto;padding:9px 12px}
      .cv-study__foot .cv-study__go{flex-grow:1.6}
    }
    @media (prefers-reduced-motion:reduce){.cv-study-overlay,.cv-study,.cv-study__item.is-new .cv-study__card{animation:none}}
  `;
  document.head.appendChild(style);
}

const SPEAKER_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>';

/**
 * Show the "learn these words" panel before a game. Resolves to the chosen
 * set (array of word objects), or null if the player backed out.
 *
 *   const set = await openStudySet({ levelKey, words });
 *   if (!set) return;            // stay on the setup screen
 *   startGame(set, words);       // play the set; use `words` only for decoys
 *
 * Options: size (default 10), title, intro, startLabel, cancelLabel,
 * className (extra class on the overlay, for per-game theming).
 */
function openStudySet({ levelKey, words, size = STUDY_SET_SIZE, title, intro, startLabel = 'Start drill', cancelLabel = 'Back', className = '' } = {}) {
  injectStudySetStyles();
  const lang = levelLang(levelKey);
  let set = getStudySet(levelKey, words, size);
  const canSwap = words.length > set.length;
  return new Promise(resolve => {
    const overlay = document.createElement('div');
    overlay.className = `cv-study-overlay ${className}`.trim();
    overlay.innerHTML = `
      <div class="cv-study" role="dialog" tabindex="-1" aria-modal="true" aria-labelledby="cv-study-title" aria-describedby="cv-study-intro">
        <div class="cv-study__head">
          <div class="cv-study__eyebrow">${escapeHtml(getLevelLabel(levelKey))} · Drill set</div>
          <h2 id="cv-study-title">${escapeHtml(title || `Learn these ${set.length} words`)}</h2>
          <p id="cv-study-intro">${escapeHtml(intro || (canSwap
            ? 'The game will only use these words. Read them and listen to each one, then start. Already know a word? Click it to swap it for a new one.'
            : 'The game will only use these words. Read them and listen to each one, then start.'))}</p>
        </div>
        <ol class="cv-study__list" aria-live="polite"></ol>
        <div class="cv-study__foot">
          <span class="cv-study__meta"></span>
          <button type="button" class="cv-study__back">${escapeHtml(cancelLabel)}</button>
          ${canSwap ? '<button type="button" class="cv-study__shuffle">Shuffle all</button>' : ''}
          <button type="button" class="cv-study__go">${escapeHtml(startLabel)} →</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const list = overlay.querySelector('.cv-study__list');
    const meta = overlay.querySelector('.cv-study__meta');

    function itemHtml(w, i) {
      const isEn = (w.lang || lang) === 'en';
      const sub = isEn
        ? (w.pos ? `<i>${escapeHtml(w.pos)}</i>` : '')
        : (w.pinyin ? pinyinHtml(w.pinyin) : '');
      const label = `${w.vocab}${w.meaning ? `, ${w.meaning}` : ''}. ${canSwap ? 'Click to swap for a new word.' : ''}`;
      return `
        <li class="cv-study__item${isEn ? ' is-en' : ''}" data-i="${i}">
          <button type="button" class="cv-study__card" ${canSwap ? '' : 'disabled'} aria-label="${escapeHtml(label)}">
            <span class="cv-study__num">${String(i + 1).padStart(2, '0')}</span>
            <span class="cv-study__body">
              <span class="cv-study__line"><span class="cv-study__word">${escapeHtml(w.vocab)}</span>${sub ? `<span class="cv-study__sub">${sub}</span>` : ''}</span>
              <span class="cv-study__meaning">${escapeHtml(w.meaning || '')}</span>
            </span>
            ${canSwap ? '<span class="cv-study__hint">↻ I know it</span>' : ''}
          </button>
          <button type="button" class="cv-study__say" aria-label="Listen to ${escapeHtml(w.vocab)}">${SPEAKER_SVG}</button>
        </li>`;
    }
    function renderMeta() {
      const known = new Set(getKnownWords(levelKey));
      const fresh = words.filter(w => !known.has(w.vocab)).length;
      meta.textContent = canSwap
        ? `${words.length} words in this list · ${words.length - fresh} marked as known`
        : `${words.length} words in this list`;
    }
    function render() {
      list.innerHTML = set.map(itemHtml).join('');
      renderMeta();
    }
    function swap(i) {
      const old = set[i];
      markWordKnown(levelKey, old.vocab);
      const [next] = pickFreshWords(words, 1, levelKey, set.map(w => w.vocab));
      if (!next) return;
      set = set.slice();
      set[i] = next;
      saveStudySet(levelKey, set);
      const li = list.querySelector(`.cv-study__item[data-i="${i}"]`);
      const tmp = document.createElement('div');
      tmp.innerHTML = itemHtml(next, i).trim();
      const fresh = tmp.firstElementChild;
      fresh.classList.add('is-new');
      li.replaceWith(fresh);
      fresh.querySelector('.cv-study__card').focus({ preventScroll: true });
      renderMeta();
    }
    function shuffleAll() {
      set = pickFreshWords(words, set.length, levelKey, set.map(w => w.vocab));
      if (set.length < Math.min(size, words.length)) {
        set.push(...pickFreshWords(words, Math.min(size, words.length) - set.length, levelKey, set.map(w => w.vocab)));
      }
      saveStudySet(levelKey, set);
      render();
      list.querySelectorAll('.cv-study__item').forEach(li => li.classList.add('is-new'));
      list.scrollTop = 0;
    }
    function close(result) {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(result);
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
    }

    list.addEventListener('click', e => {
      const li = e.target.closest('.cv-study__item');
      if (!li) return;
      const i = Number(li.dataset.i);
      if (e.target.closest('.cv-study__say')) {
        speakWord({ ...set[i], lang: set[i].lang || lang });
        return;
      }
      if (canSwap && e.target.closest('.cv-study__card')) swap(i);
    });
    overlay.querySelector('.cv-study__back').addEventListener('click', () => close(null));
    const shuffleBtn = overlay.querySelector('.cv-study__shuffle');
    if (shuffleBtn) shuffleBtn.addEventListener('click', shuffleAll);
    overlay.querySelector('.cv-study__go').addEventListener('click', () => { saveStudySet(levelKey, set); close(set.slice()); });
    document.addEventListener('keydown', onKey, true);

    render();
    overlay.querySelector('.cv-study').focus({ preventScroll: true });
  });
}

/* ==========================================================================
   5. Pinyin & tone tools
   ========================================================================== */

const TONE_MARK_MAP = {
  ā: ['a', 1], á: ['a', 2], ǎ: ['a', 3], à: ['a', 4],
  ē: ['e', 1], é: ['e', 2], ě: ['e', 3], è: ['e', 4],
  ī: ['i', 1], í: ['i', 2], ǐ: ['i', 3], ì: ['i', 4],
  ō: ['o', 1], ó: ['o', 2], ǒ: ['o', 3], ò: ['o', 4],
  ū: ['u', 1], ú: ['u', 2], ǔ: ['u', 3], ù: ['u', 4],
  ǖ: ['ü', 1], ǘ: ['ü', 2], ǚ: ['ü', 3], ǜ: ['ü', 4],
  ḿ: ['m', 2], ń: ['n', 2], ň: ['n', 3], ǹ: ['n', 4],
};

const TONE_COLORS = { 1: '#ff5d5d', 2: '#f7a531', 3: '#35c46a', 4: '#4c95ff', 5: '#9aa4b2' };
const TONE_NAMES = { 1: 'flat ˉ', 2: 'rising ˊ', 3: 'dipping ˇ', 4: 'falling ˋ', 5: 'neutral ·' };

const PINYIN_SYLLABLE_RE = /^(?:(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?(?:iang|iong|uang|ueng|ang|eng|ing|ong|uai|uan|üan|van|ian|iao|ai|ei|ao|ou|an|en|er|in|un|ün|vn|ia|ie|iu|ua|uo|ue|üe|ve|ui|a|o|e|i|u|ü|v)|ng|n|m|r)$/;

/** Base letters (no tone marks, lower-case, ü kept). Length-preserving. */
function stripToneMarks(s) {
  return Array.from(String(s).normalize('NFC').toLowerCase())
    .map(c => (TONE_MARK_MAP[c] ? TONE_MARK_MAP[c][0] : c)).join('');
}

/** Tone number (1–5) of a single syllable: marks or trailing digit. */
function syllableTone(syl) {
  const s = String(syl).normalize('NFC').toLowerCase();
  const digit = s.match(/([1-5])$/);
  if (digit) return +digit[1];
  for (const c of s) if (TONE_MARK_MAP[c]) return TONE_MARK_MAP[c][1];
  return 5;
}

/** Split a run of letters (e.g. "nǐhǎo") into exactly/at best pinyin syllables. */
function segmentPinyinRun(run, targetCount) {
  const base = stripToneMarks(run).replace(/[1-5]/g, m => m); // keep digits in place
  const chars = Array.from(run);
  const baseChars = Array.from(base);
  const n = baseChars.length;
  // memo[i] = best list of syllables for suffix starting at i
  const memo = new Map();
  function solve(i, remaining) {
    if (i === n) return remaining === 0 || remaining == null ? [] : null;
    if (remaining === 0) return null;
    const k = `${i}|${remaining}`;
    if (memo.has(k)) return memo.get(k);
    let best = null;
    for (let len = Math.min(7, n - i); len >= 1; len--) {
      let piece = baseChars.slice(i, i + len).join('');
      let end = i + len;
      if (/[1-5]/.test(baseChars[end] || '')) end++; // swallow numeric tone
      if (!PINYIN_SYLLABLE_RE.test(piece)) continue;
      const rest = solve(end, remaining == null ? null : remaining - 1);
      if (rest) {
        const candidate = [chars.slice(i, end).join(''), ...rest];
        if (!best || candidate.length < best.length) best = candidate;
        if (remaining != null) break;
      }
    }
    memo.set(k, best);
    return best;
  }
  return solve(0, targetCount == null ? null : targetCount) || [run];
}

/**
 * Split a pinyin string into syllables. When `targetCount` is given (the
 * number of Chinese characters) it tries hard to return exactly that many.
 */
function splitPinyin(pinyin, targetCount) {
  const tokens = String(pinyin || '').normalize('NFC').trim()
    .split(/[\s'’\-·,，.。/;；]+/).filter(Boolean);
  if (targetCount == null || tokens.length === targetCount) {
    return tokens.length === 1 && targetCount == null ? segmentPinyinRun(tokens[0]) : tokens;
  }
  if (tokens.length > targetCount) return tokens;
  // Too few tokens: some are glued together ("nǐhǎo"). Split the longest ones.
  let result = tokens.slice();
  for (let guard = 0; guard < 8 && result.length < targetCount; guard++) {
    let bestIdx = -1; let bestSplit = null;
    result.forEach((t, idx) => {
      if (bestSplit) return;
      const parts = segmentPinyinRun(t);
      if (parts.length > 1) { bestIdx = idx; bestSplit = parts; }
    });
    if (!bestSplit) break;
    result.splice(bestIdx, 1, ...bestSplit);
  }
  if (result.length !== targetCount && tokens.length === 1) {
    const exact = segmentPinyinRun(tokens[0], targetCount);
    if (exact.length === targetCount) return exact;
  }
  return result;
}

/** Array of the Chinese characters in a word (drops punctuation/latin). */
function hanziChars(word) {
  return Array.from(String(word || '')).filter(c => HAN_RE.test(c));
}

/**
 * Pair each Chinese character with its pinyin syllable and tone.
 * Returns [{ char, syl, tone }] or null if they can't be aligned.
 */
function alignPinyin(word, pinyin) {
  const chars = hanziChars(word);
  if (!chars.length) return null;
  const syls = splitPinyin(pinyin, chars.length);
  if (syls.length !== chars.length) return null;
  return chars.map((char, i) => ({ char, syl: syls[i], tone: syllableTone(syls[i]) }));
}

/** Pinyin as HTML with each syllable coloured by tone (.tone-1 … .tone-5). */
function pinyinHtml(pinyin) {
  injectSharedUiStyles();
  return String(pinyin || '').normalize('NFC').split(/(\s+)/).map(part => {
    if (!part.trim()) return part;
    const syls = segmentPinyinRun(part);
    return syls.map(s => `<span class="tone-${syllableTone(s)}">${escapeHtml(s)}</span>`).join('');
  }).join('');
}

/* ==========================================================================
   6. Speech (browser TTS — free, no key; quality depends on the device)
   ========================================================================== */

let zhVoice = null;
let zhVoiceChecked = false;

function findChineseVoice() {
  if (typeof speechSynthesis === 'undefined') return null;
  const voices = speechSynthesis.getVoices();
  if (!voices.length) return null;
  zhVoiceChecked = true;
  const score = v => {
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    if (!/^(zh|cmn)/.test(lang)) return -1;
    let s = 0;
    if (/zh-cn|cmn-hans/.test(lang)) s += 4;
    if (/google|natural|neural|online/i.test(v.name)) s += 2;
    if (/zh-tw|zh-hk|yue/.test(lang)) s -= 1;
    return s;
  };
  zhVoice = voices.filter(v => score(v) >= 0).sort((a, b) => score(b) - score(a))[0] || null;
  return zhVoice;
}

if (typeof speechSynthesis !== 'undefined') {
  findChineseVoice();
  speechSynthesis.addEventListener && speechSynthesis.addEventListener('voiceschanged', findChineseVoice);
}

/** Resolves true when a Mandarin voice is available on this device. */
function hasChineseVoice(timeoutMs = 1500) {
  if (typeof speechSynthesis === 'undefined') return Promise.resolve(false);
  if (zhVoice || findChineseVoice()) return Promise.resolve(true);
  return new Promise(resolve => {
    const start = Date.now();
    const poll = setInterval(() => {
      if (findChineseVoice() || Date.now() - start > timeoutMs) {
        clearInterval(poll);
        resolve(!!zhVoice);
      }
    }, 150);
  });
}

/** Speak Chinese text. Returns false if speech isn't possible here. */
function speakChinese(text, { rate = 0.85, interrupt = true } = {}) {
  if (typeof speechSynthesis === 'undefined' || !text) return false;
  const voice = zhVoice || findChineseVoice();
  if (!voice && zhVoiceChecked) return false;
  try {
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice ? voice.lang : 'zh-CN';
    if (voice) u.voice = voice;
    u.rate = rate;
    speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

let enVoice = null;

function findEnglishVoice() {
  if (typeof speechSynthesis === 'undefined') return null;
  const voices = speechSynthesis.getVoices();
  const score = v => {
    const lang = (v.lang || '').toLowerCase().replace('_', '-');
    if (!/^en/.test(lang)) return -1;
    let s = 0;
    if (/en-us|en-gb/.test(lang)) s += 2;
    if (/google|natural|neural|online/i.test(v.name)) s += 2;
    return s;
  };
  enVoice = voices.filter(v => score(v) >= 0).sort((a, b) => score(b) - score(a))[0] || null;
  return enVoice;
}

/** Speak English text. Returns false if speech isn't possible here. */
function speakEnglish(text, { rate = 0.95, interrupt = true } = {}) {
  if (typeof speechSynthesis === 'undefined' || !text) return false;
  const voice = enVoice || findEnglishVoice();
  try {
    if (interrupt) speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = voice ? voice.lang : 'en-US';
    if (voice) u.voice = voice;
    u.rate = rate;
    speechSynthesis.speak(u);
    return true;
  } catch {
    return false;
  }
}

/** Speak a vocab item in its own language. */
function speakWord(item, opts) {
  if (!item) return false;
  return item.lang === 'en' ? speakEnglish(item.vocab, opts) : speakChinese(item.vocab, opts);
}

/* ==========================================================================
   7. Misc helpers
   ========================================================================== */

/**
 * Fisher-Yates shuffle (returns a new array).
 */
function shuffleArray(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Escape HTML special characters to prevent XSS.
 */
function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
  );
}
