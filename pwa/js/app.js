/* MetroWave PWA - start-up, navigation and service worker. GPL-3.0 */
import { h, icon, t, on, emit, settings, loadStrings, loadLibrary, applyTheme, isIos } from './core.js';

await Promise.all([loadStrings(), loadLibrary()]);
const [{ P, restore }, screens, { settingsScreen }, { mountPlayer, closePlayer, playerOpen }, ui] = await Promise.all([
  import('./player.js'), import('./screens.js'), import('./settings.js'), import('./nowplaying.js'), import('./ui.js'),
]);
const { sharedLink, loadLink } = await import('./api.js');

const TABS = [['home', 'home', 'Home', screens.home], ['search', 'search', 'Search', screens.search], ['library', 'library', 'LibraryMusic', screens.library]];
const ROUTES = { artist: screens.artist, collection: screens.collectionScreen, auto: screens.autoScreen, browse: screens.browse, tracks: screens.tracks, history: screens.history_, statistics: screens.statistics, settings: settingsScreen };
const main = document.querySelector('main');
const nav = document.querySelector('nav');
const tabs = {};
let stack = [];
let tab = { SEARCH: 'search', LIBRARY: 'library' }[settings.defaultOpenTab] || 'home';

const encode = ({ data, ...route }) => {
  const r = route.item ? { ...route, item: { ...route.item, description: undefined, items: undefined } } : route;
  return '#' + encodeURIComponent(JSON.stringify(r));
};
const decode = (hash) => {
  try {
    const r = JSON.parse(decodeURIComponent(hash.slice(1)));
    return ROUTES[r?.name] ? r : null;
  } catch {
    return null;
  }
};
function show() {
  const top = stack.at(-1)?.el || tabs[tab];
  for (const el of main.children) el.hidden = el !== top;
  document.body.classList.toggle('deep', stack.length > 0);
  for (const b of nav.children) {
    const active = b.dataset.tab === tab;
    b.classList.toggle('on', active);
    active ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
    b.querySelector('.nav-ic').replaceChildren(icon(`${active ? 'Filled' : 'Outlined'}.${TABS.find(([id]) => id === b.dataset.tab)[2]}`, 24));
  }
}
function openTab(id, params) {
  if (!tabs[id]) {
    tabs[id] = TABS.find(([x]) => x === id)[3](params || {});
    tabs[id].dataset.keep = '1';
    main.append(tabs[id]);
  } else if (id === tab && !stack.length) tabs[id].scrollTo({ top: 0, behavior: 'smooth' });
  tab = id;
  show();
}
function push(route, record = true) {
  const el = ROUTES[route.name](structuredCloneSafe(route));
  el.classList.add('enter');
  stack.push({ route, el });
  main.append(el);
  if (record) history.pushState({ depth: stack.length }, '', encode(route));
  show();
}
function structuredCloneSafe(route) {
  const { data, ...rest } = route;
  return { ...structuredClone(rest), data };
}
function popTo(depth) {
  while (stack.length > depth) stack.pop().el.remove();
  show();
}
on('go', (route) => {
  ui.closeAll();
  closePlayer();
  push(route);
});
addEventListener('popstate', (e) => {
  const depth = e.state?.depth || 0;
  // Back closes a dialog or the player first; the page underneath stays.
  if (depth < stack.length && (ui.overlayOpen() || playerOpen())) {
    ui.overlayOpen() ? ui.closeTop() : closePlayer();
    return history.pushState({ depth: stack.length }, '', stack.length ? encode(stack.at(-1).route) : './');
  }
  if (depth > stack.length) {
    const route = decode(location.hash);
    return route && push(route, false);
  }
  popTo(depth);
});

nav.append(...TABS.map(([id, key]) => h('button', { type: 'button', 'data-tab': id, onclick() {
  if (stack.length) {
    const n = stack.length;
    popTo(0);
    history.go(-n);
  }
  openTab(id);
} }, h('span.nav-ic'), h('span.label-m', {}, t(key)))));

function layout() {
  document.body.classList.toggle('slim-nav', settings.slimNavBar);
  document.body.classList.toggle('float-nav', settings.floatingNavBar);
  document.documentElement.style.zoom = settings.densityScaleFactor;
}
on('setting', (k) => {
  if (/^(themeMode|materialYou|dynamicTheme|selectedTheme|themePalette)/.test(k)) applyTheme();
  if (/NavBar$|^density/.test(k)) layout();
  if (k === 'appLanguage') setTimeout(() => location.reload(), 250);
});
applyTheme();
layout();
mountPlayer();
restore();
emit('player');
emit('track');

/** Opens what a shared MetroWave link points at. A song is listed, so that a tap can start it. */
async function openLinked({ type, src, id }) {
  if (type === 'artist') return push({ name: 'artist', id, src });
  if (type !== 'song') return push({ name: 'collection', item: { id, type, src, title: '', artists: [] } });
  try {
    const song = await loadLink({ type, src, id });
    if (!song) throw new Error('song');
    push({ name: 'tracks', id, title: song.title, data: { items: [song] } });
  } catch {
    ui.toast(t('error_occurred'));
  }
}

const start = decode(location.hash);
const params = new URLSearchParams(location.search);
const shared = params.get('url') || params.get('text')?.match(/https?:\/\/\S+/)?.[0];
if (params.get('tab')) tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : tab;
const linked = sharedLink(params);
history.replaceState({ depth: 0 }, '', './');
if (shared && !linked) openTab('search', { q: shared });
else openTab(tab);
if (start) push(start);
if (linked) openLinked(linked);
document.documentElement.classList.add('ready');

/* ---------- Install and updates ---------- */
let installer = null;
addEventListener('beforeinstallprompt', (e) => (e.preventDefault(), (installer = e)));
on('install', () => (installer ? (installer.prompt(), (installer = null)) : ui.toast(t(isIos ? 'x_install_ios' : 'x_install_other'))));
addEventListener('offline', () => ui.toast(t('x_offline_shell')));
if ('serviceWorker' in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!had) return;
    // Never interrupt music: reload at once only when nothing is playing.
    if (!P.playing) location.reload();
    else ui.toast(t('x_update'), { label: t('x_reload'), run: () => location.reload() });
  });
}
