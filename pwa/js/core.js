/* MetroWave PWA - state, storage, translations, theme. GPL-3.0 */
import { ICONS } from './icons.js';
import { API } from './config.js';
import { makeScheme, scoreSeed } from '../vendor/color.js';

/* ---------- DOM ---------- */
const SVG = 'http://www.w3.org/2000/svg';
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className += ' ' + v;
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c != null && c !== false));
  return el;
}
export function icon(name, size = 24) {
  const [box, path, rule] = ICONS[name] || ICONS['Outlined.MusicNote'];
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', path);
  if (rule) p.setAttribute('fill-rule', rule);
  svg.append(p);
  svg.classList.add('ic');
  return svg;
}

export const lastProblem = { text: null };

/* ---------- Events ---------- */
const listeners = {};
export const on = (name, fn) => {
  (listeners[name] ||= new Set()).add(fn);
  return () => listeners[name].delete(fn);
};
export const emit = (name, data) => listeners[name]?.forEach((fn) => fn(data));
/** Listener that drops itself once its element left the page for good. */
export function bind(el, name, fn) {
  let seen = false;
  const off = on(name, (data) => {
    if (el.isConnected) seen = true;
    else if (seen && !el.dataset.keep) return off();
    fn(data);
  });
  return el;
}

/* ---------- Settings (names and defaults follow Settings.kt) ---------- */
export const isIos = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const DEFAULTS = {
  appLanguage: 'SYSTEM', contentLanguage: 'SYSTEM', contentCountry: 'SYSTEM', hideExplicit: false, explicitOnly: false,
  hideVideoSongs: false, hideShortSongs: false, minimumSongDurationSeconds: 30,
  materialYouEnabled: true, dynamicTheme: true, uiEnhancements: true, themeMode: 'AUTO', selectedThemeColor: '#6750a4',
  themePaletteStyle: 'TONAL_SPOT', libraryGridColumns: 2, densityScaleFactor: 1,
  miniPlayerType: 'EXPRESSIVE', showExpressiveMiniPlayerPreviousButton: true, showExpressiveMiniPlayerPlayPauseButton: true,
  showExpressiveMiniPlayerNextButton: true, showExpressiveMiniPlayerPlaylistButton: false, showExpressiveMiniPlayerLikeButton: false,
  showExpressiveMiniPlayerProgress: false, expressiveMiniPlayerCookieArtwork: true, expressiveMiniPlayerShapeMotion: true,
  playerBackgroundStyle: 'SOLID', sliderStyle: 'WAVY', sliderTrackThicknessDp: 8, useRoundedRectPlayButton: false,
  swipeThumbnail: false, swipeSensitivity: 73, showLyricsOnPlayer: false, showPlayerVideoButton: true,
  audioQuality: 'AUTO', playbackSpeed: 1, varispeed: false, resumeLongTracks: true, persistentQueue: true,
  rememberShuffleAndRepeat: true, shuffleEnabled: false, repeatMode: 0, keepPausedOnSongChange: false, autoSkipNextOnError: false,
  seekDurationSeconds: 10, autoLoadMore: true, preventDuplicateTracksInQueue: false, volume: 1,
  lyricsTextSize: 36, lyricsLineSpacing: 1.3, lyricsClickToSeek: true, lyricsTextPosition: 'CENTER', lyricsAutoScroll: true,
  preferWordSyncedLyrics: false, lyricsProvider: 'AUTO',
  pauseListenHistory: false, pauseSearchHistory: false, hideRecentSearches: false, historyDuration: 30,
  mobileMusicSearchSource: 'AUTO', slimNavBar: false, floatingNavBar: false, defaultOpenTab: 'HOME',
  showLikedPlaylist: true, showDownloadedPlaylist: true, showTopPlaylist: true, libraryFilter: 'ALL', librarySort: 'RECENTLY_ADDED',
  libraryGrid: true, bitChordAddons: [], soundCloudSession: '', soundCloudProfile: null, listenBrainzToken: '', listenBrainzEnabled: false,
  listenBrainzUsername: '', listenBrainzUseNowPlaying: true, matchYouTubeOnSoundCloud: isIos, searchHistory: [], lyricsOffsets: {},
};
const KEY = 'metrowave.settings';
let stored = {};
try {
  stored = JSON.parse(localStorage.getItem(KEY)) || {};
} catch {}
export const settings = new Proxy(
  {},
  {
    get: (_, k) => (k in stored ? stored[k] : DEFAULTS[k]),
    set(_, k, v) {
      stored[k] = v;
      try {
        localStorage.setItem(KEY, JSON.stringify(stored));
      } catch {}
      emit('setting', k);
      emit('setting:' + String(k), v);
      return true;
    },
  },
);
export const exportSettings = () => {
  // Account tokens never leave the device in a backup file.
  const { soundCloudSession, soundCloudProfile, listenBrainzToken, listenBrainzUsername, ...rest } = stored;
  return rest;
};
export function importSettings(data) {
  for (const [k, v] of Object.entries(data || {})) {
    if (k in DEFAULTS && (DEFAULTS[k] === null || typeof v === typeof DEFAULTS[k]) && !/Session|Token|Profile/.test(k)) stored[k] = v;
  }
  localStorage.setItem(KEY, JSON.stringify(stored));
}

/* ---------- Library database ---------- */
let dbPromise;
const openDb = () =>
  (dbPromise ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('metrowave', 1);
    request.onupgradeneeded = () => ['kv', 'audio'].forEach((s) => request.result.createObjectStore(s));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
async function tx(store, mode, run) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const request = run(t.objectStore(store));
    t.oncomplete = () => resolve(request?.result);
    t.onerror = t.onabort = () => reject(t.error);
  });
}
export const audioStore = {
  get: (id) => tx('audio', 'readonly', (s) => s.get(id)),
  put: (id, blob) => tx('audio', 'readwrite', (s) => s.put(blob, id)),
  del: (id) => tx('audio', 'readwrite', (s) => s.delete(id)),
  clear: () => tx('audio', 'readwrite', (s) => s.clear()),
};
const COLLECTIONS = { liked: [], playlists: [], saved: [], songs: [], history: [], plays: [], downloads: [], pinned: [], hidden: [], blocked: [], queue: null };
export const lib = structuredClone(COLLECTIONS);
export async function loadLibrary() {
  for (const key of Object.keys(COLLECTIONS)) {
    try {
      lib[key] = (await tx('kv', 'readonly', (s) => s.get(key))) ?? lib[key];
    } catch {}
  }
}
const pending = new Map();
export function save(key, quiet) {
  clearTimeout(pending.get(key));
  pending.set(key, setTimeout(() => flush(key), 150));
  if (!quiet) emit('library', key);
}
function flush(key) {
  clearTimeout(pending.get(key));
  pending.delete(key);
  return tx('kv', 'readwrite', (s) => s.put(lib[key], key)).catch(() => {});
}
addEventListener('pagehide', () => [...pending.keys()].forEach(flush));
export const exportLibrary = () => ({ app: 'MetroWave PWA', version: 1, settings: exportSettings(), library: { ...lib, downloads: [], queue: null } });
export async function importLibrary(data) {
  if (!data || data.app !== 'MetroWave PWA' || typeof data.library !== 'object') throw new Error('backup');
  for (const key of Object.keys(COLLECTIONS)) {
    if (key === 'downloads' || key === 'queue' || !Array.isArray(data.library[key])) continue;
    lib[key] = data.library[key];
    await flush(key);
  }
  importSettings(data.settings);
}

export const isLiked = (song) => lib.liked.some((s) => s.id === song?.id);
export const isDownloaded = (song) => lib.downloads.some((s) => s.id === song?.id);
export const isSaved = (item) => lib.saved.some((s) => s.id === item?.id);
export const without = (list, id) => list.filter((s) => s.id !== id);
export function toggleSaved(item) {
  lib.saved = isSaved(item) ? without(lib.saved, item.id) : [{ ...slim(item), addedAt: Date.now() }, ...lib.saved];
  save('saved');
}
export const slim = (i) => {
  const { sections, raw, ...rest } = i;
  return rest;
};

/* ---------- Translations ---------- */
let strings = {};
let english = {};
export let locale = 'en';
const EXTRA = {
  en: {
    x_token_help: 'Optional. Music works without signing in or any key; an account only adds your likes and playlists. On a computer, sign in at soundcloud.com, open developer tools (F12) → Application → Cookies → soundcloud.com and copy the value of oauth_token. The token is stored only in this browser and is sent only to SoundCloud through your own site.',
    x_token_label: 'SoundCloud token', x_token_bad: 'SoundCloud did not accept this token.',
    x_match_title: 'Play YouTube tracks from SoundCloud', x_match_desc: 'Looks for the same recording on SoundCloud first, so music keeps playing with the screen locked. YouTube’s own player stops in the background.',
    x_spotify_links: 'Paste a Spotify track, album or playlist link. Searching Spotify by name needs an account, which is not available on the web.',
    x_install: 'Install MetroWave', x_install_ios: 'In Safari tap Share, then “Add to Home Screen”.', x_install_other: 'Open the browser menu and choose “Install app”.',
    x_offline_shell: 'You are offline. Downloaded songs still play.', x_import_link: 'Import from a link', x_import_hint: 'SoundCloud, Spotify or YouTube Music playlist link',
    x_backup: 'Save backup', x_restore: 'Restore backup', x_restore_done: 'Backup restored', x_restore_bad: 'This is not a MetroWave backup file.',
    x_creators: 'MetroWave creators', x_creator: 'Creator', x_dev: 'Developer', x_contributors: 'All contributors on GitHub',
    x_privacy: 'Privacy policy', x_terms: 'Terms of use', x_original: 'Original MetroWave source', x_web_version: 'Web version',
    x_blocked: 'no connection. An ad blocker, browser shield or DNS filter may be blocking this address', x_update: 'A new version is ready', x_reload: 'Reload', x_tap_video: 'Tap the video to start playback', x_storage: 'Storage', x_used: 'Used space', x_no_match: 'No matching recording was found',
    x_download_no: 'This source does not allow saving for offline use', x_signed_in: 'Signed in', x_delete_all: 'Delete all data', x_delete_all_q: 'Delete the library, history, downloads and settings from this device?',
    x_lb_help: 'Paste the user token from listenbrainz.org/settings.', x_untrusted: 'Only add addons you trust. Their server sees what you search for.', x_from: 'Source', x_lyrics_plain: 'These lyrics are not synced',
  },
  pl: {
    x_token_help: 'Opcjonalne. Muzyka działa bez logowania i bez żadnego klucza, konto dodaje tylko Twoje polubienia i playlisty. Na komputerze zaloguj się na soundcloud.com, otwórz narzędzia deweloperskie (F12) → Application → Cookies → soundcloud.com i skopiuj wartość oauth_token. Token zostaje tylko w tej przeglądarce i trafia wyłącznie do SoundCloud przez Twoją stronę.',
    x_token_label: 'Token SoundCloud', x_token_bad: 'SoundCloud nie przyjął tego tokenu.',
    x_match_title: 'Odtwarzaj utwory z YouTube przez SoundCloud', x_match_desc: 'Najpierw szuka tego samego nagrania na SoundCloud, dzięki czemu muzyka gra przy zablokowanym ekranie. Odtwarzacz YouTube zatrzymuje się w tle.',
    x_spotify_links: 'Wklej link do utworu, albumu lub playlisty Spotify. Wyszukiwanie po nazwie wymaga konta, a logowanie do Spotify nie działa w wersji webowej.',
    x_install: 'Zainstaluj MetroWave', x_install_ios: 'W Safari dotknij Udostępnij, a potem „Do ekranu początkowego”.', x_install_other: 'Otwórz menu przeglądarki i wybierz „Zainstaluj aplikację”.',
    x_offline_shell: 'Brak internetu. Pobrane utwory nadal działają.', x_import_link: 'Importuj z linku', x_import_hint: 'Link do playlisty SoundCloud, Spotify lub YouTube Music',
    x_backup: 'Zapisz kopię', x_restore: 'Przywróć kopię', x_restore_done: 'Kopia przywrócona', x_restore_bad: 'To nie jest kopia MetroWave.',
    x_creators: 'Twórcy MetroWave', x_creator: 'Twórca', x_dev: 'Programista', x_contributors: 'Wszyscy współtwórcy na GitHubie',
    x_privacy: 'Polityka prywatności', x_terms: 'Regulamin', x_original: 'Kod źródłowy oryginału', x_web_version: 'Wersja webowa',
    x_blocked: 'brak połączenia. Ten adres może blokować adblock, tarcza przeglądarki albo filtr DNS', x_update: 'Nowa wersja jest gotowa', x_reload: 'Odśwież', x_tap_video: 'Dotknij wideo, aby rozpocząć odtwarzanie', x_storage: 'Pamięć', x_used: 'Zajęte miejsce', x_no_match: 'Nie znaleziono pasującego nagrania',
    x_download_no: 'To źródło nie pozwala na zapis offline', x_signed_in: 'Zalogowano', x_delete_all: 'Usuń wszystkie dane', x_delete_all_q: 'Usunąć bibliotekę, historię, pobrane utwory i ustawienia z tego urządzenia?',
    x_lb_help: 'Wklej token użytkownika z listenbrainz.org/settings.', x_untrusted: 'Dodawaj tylko dodatki, którym ufasz. Ich serwer widzi, czego szukasz.', x_from: 'Źródło', x_lyrics_plain: 'Ten tekst nie jest zsynchronizowany',
    sc_comments: 'Komentarze', add_to_library: 'Dodaj do biblioteki', hide_from_home: 'Ukryj na stronie głównej', hidden_home_items: 'Ukryte na stronie głównej', hidden_home_items_desc: 'Przywróć elementy ukryte na stronie głównej.', hidden_home_items_empty: 'Nic nie jest ukryte', show_again: 'Pokaż ponownie', theme_palette_content: 'Zawartość', soundcloud_recently_played: 'Ostatnio odtwarzane', prefer_word_synced_lyrics: 'Preferuj teksty słowo po słowie', settings_library_grid_columns: 'Kolumny w bibliotece', bitchord_addon_lossless_route: 'Wymaga potwierdzonego wyjścia bezstratnego, niedostępnego w przeglądarce.', bitchord_addon_add: 'Dodaj dodatek', bitchord_addon_url: 'Adres dodatku lub manifestu', bitchord_addon_priority: 'Włączone dodatki są sprawdzane od góry do dołu, przed SoundCloud.', bitchord_addon_invalid_url: 'Wpisz adres HTTPS dodatku lub manifestu.', bitchord_addon_invalid_manifest: 'Pod tym adresem nie ma dodatku z wyszukiwarką muzyki.', bitchord_addon_auth: 'Ten dodatek wymaga autoryzacji, której nie obsługujemy.', bitchord_addon_duplicate: 'Ten dodatek jest już zainstalowany.', bitchord_addon_network: 'Nie udało się połączyć z dodatkiem.', bitchord_addon_enable: 'Włącz %1$s', bitchord_addon_remove: 'Usunąć %1$s?',
    bitchord_addons: 'Dodatki', bitchord_addons_summary: 'Dodatkowe źródła muzyki', soundcloud_account: 'Konto SoundCloud', soundcloud_token_login: 'Zaloguj się tokenem SoundCloud', soundcloud_sign_in: 'Zaloguj się do SoundCloud',
  },
};
export let LOCALES = {};
export async function loadStrings() {
  const get = (code) => fetch(`i18n/${code}.json`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  LOCALES = await get('index');
  const wanted = settings.appLanguage === 'SYSTEM' ? navigator.languages || [navigator.language] : [settings.appLanguage];
  locale = wanted.flatMap((l) => [l, l.split('-')[0]]).find((l) => LOCALES[l]) || 'en';
  [english, strings] = await Promise.all([get('en'), locale === 'en' ? {} : get(locale)]);
  document.documentElement.lang = locale;
  document.documentElement.dir = /^(ar|fa|iw|he|ur)/.test(locale) ? 'rtl' : 'ltr';
}
export function t(key, ...args) {
  const lang = locale.split('-')[0];
  let text = strings[key] ?? EXTRA[lang]?.[key] ?? english[key] ?? EXTRA.en[key] ?? key;
  if (typeof text === 'object') text = text[new Intl.PluralRules(locale).select(Number(args[0]) || 0)] ?? text.other;
  let i = 0;
  return text.replace(/%(?:(\d+)\$)?[sd]/g, (_, n) => args[n ? n - 1 : i++] ?? '').replaceAll('%%', '%');
}

/* ---------- Formatting ---------- */
export function time(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const m = Math.floor(s / 60) % 60;
  const hours = Math.floor(s / 3600);
  return (hours ? `${hours}:${String(m).padStart(2, '0')}` : m) + ':' + String(s % 60).padStart(2, '0');
}
export const compact = (n) => new Intl.NumberFormat(locale, { notation: 'compact' }).format(n);
export const artistLine = (item) => (item.artists || []).map((a) => a.name).join(', ');
export function thumb(url, size = 226) {
  if (!url) return null;
  if (url.includes('sndcdn.com')) return url.replace(/-(large|t\d+x\d+|crop|original)(?=\.\w+$)/, size > 300 ? '-t500x500' : '-t300x300');
  if (/googleusercontent|ggpht/.test(url)) return url.replace(/=(w|s)\d+.*$/, `=w${size}-h${size}-l90-rj`);
  return url;
}

/* ---------- Theme (same colour engine as the app) ---------- */
let artworkSeed = null;
const seedCache = new Map();
const mediaDark = matchMedia('(prefers-color-scheme: dark)');
export const isDark = () => (settings.themeMode === 'AUTO' ? mediaDark.matches : settings.themeMode !== 'LIGHT');
export function applyTheme() {
  const seed = !settings.materialYouEnabled ? settings.selectedThemeColor : (settings.dynamicTheme && artworkSeed) || DEFAULTS.selectedThemeColor;
  const dark = isDark();
  const scheme = makeScheme(seed, dark, settings.themePaletteStyle);
  const black = settings.themeMode === 'PURE_BLACK';
  for (const [name, value] of Object.entries(scheme)) {
    document.documentElement.style.setProperty(`--${name}`, black && /^(background|surface(?!-tint))/.test(name) ? '#000000' : value);
  }
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.documentElement.classList.toggle('dark', dark);
  document.querySelector('meta[name=theme-color]').content = black ? '#000000' : scheme['surface-container'];
  emit('theme');
}
mediaDark.addEventListener('change', applyTheme);
export async function seedFrom(url) {
  if (!url) return null;
  if (seedCache.has(url)) return seedCache.get(url);
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = `${API}/api/img?u=${encodeURIComponent(thumb(url, 120))}`;
  try {
    await image.decode();
    const canvas = h('canvas', { width: 96, height: 96 });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 96, 96);
    const seed = scoreSeed(ctx.getImageData(0, 0, 96, 96).data);
    seedCache.set(url, seed);
    return seed;
  } catch {
    return null;
  }
}
let seedTicket = 0;
export async function themeFromArtwork(url) {
  const ticket = ++seedTicket;
  const seed = settings.materialYouEnabled && settings.dynamicTheme ? await seedFrom(url) : null;
  if (ticket !== seedTicket) return;
  artworkSeed = seed;
  applyTheme();
}
