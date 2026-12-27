/* MetroWave PWA - home, search, library and detail screens. GPL-3.0 */
import { h, icon, t, on, bind, emit, settings, lib, save, time, compact, artistLine, slim, isSaved, toggleSaved, isDownloaded, isLiked } from './core.js';
import { P, current, playSongs, playSong, download, removeDownload, related } from './player.js';
import { soundCloud, youTube, addons, collection, parseLink, loadLink, visible, scAccount, deadline } from './api.js';
import { row, card, carousel, songGrid, sectionTitle, chips, sentinel, artwork, iconBtn, button, spinner, empty, failed, dropdown, go, press, keyable, itemMenu, openItem, newPlaylist, playlistItem, prompt, dialog, toast, share, artistShape, menuRow, sheet, renamePlaylist, choose } from './ui.js';

/* ---------- Top bars ---------- */
export const topBar = (title, { back = true, actions = [], big } = {}) => h('header.top-bar', { class: big ? 'big' : '' }, back && iconBtn('Default.ArrowBack', t('back'), () => history.back()), typeof title === 'string' ? h('h1.title-l.ell', {}, title) : title, h('span.grow'), actions);
const SOURCES = [['AUTO', 'automatic', 'Outlined.AutoAwesome'], ['YOUTUBE_MUSIC', 'import_source_youtube_music', 'Brand.YouTubeMusic'], ['SPOTIFY', 'import_provider_spotify', 'Brand.Spotify'], ['SOUNDCLOUD', 'music_search_source_soundcloud', 'Brand.SoundCloud']];
function sourceMenu(small) {
  const el = h('button.source-btn', { type: 'button', 'aria-haspopup': 'menu' });
  const sync = () => {
    const [, key, ic] = SOURCES.find(([id]) => id === settings.mobileMusicSearchSource);
    el.replaceChildren(icon(ic, 18), small ? '' : h('span.label-l.ell', {}, t(key)), icon('Rounded.KeyboardArrowDown', 18));
    el.setAttribute('aria-label', t(key));
  };
  el.addEventListener('click', () => dropdown(el, [
    ...SOURCES.map(([id, key, ic]) => ({ icon: ic, label: t(key), active: id === settings.mobileMusicSearchSource, run: () => (settings.mobileMusicSearchSource = id) })), '-',
    { icon: 'Brand.SoundCloud', label: t('soundcloud_account'), run: () => go({ name: 'settings', page: 'soundcloud' }) }, { icon: 'Outlined.Settings', label: t('integrations'), run: () => go({ name: 'settings', page: 'integrations' }) },
  ]));
  sync();
  return bind(el, 'setting:mobileMusicSearchSource', sync);
}
function accountPopup() {
  import('./settings.js').then((m) => m.accountMenu());
}
const mainActions = () => [iconBtn('Outlined.Settings', t('settings'), accountPopup)];

/* ================= Home ================= */
const songById = () => new Map(lib.songs.map((s) => [s.id, s]));
/** Same scoring as SmartSpeedDial.kt: recent, long and same-hour plays weigh more. */
function habits() {
  const songs = songById(), scores = new Map(), now = Date.now(), hour = new Date().getHours();
  for (const p of lib.plays) {
    const age = (now - p.at) / 864e5;
    const apart = Math.abs(new Date(p.at).getHours() - hour);
    const weight = p.ms < 15000 ? -0.3 : p.ms < 30000 ? 0.2 : Math.min(1, Math.max(0.5, p.ms / 180000));
    scores.set(p.id, (scores.get(p.id) || 0) + weight * (Math.min(apart, 24 - apart) <= 2 ? 1.5 : 1) * 0.5 ** (age / 14));
  }
  return [...scores].map(([id, s]) => [songs.get(id), s * (isLiked({ id }) ? 1.25 : 1)]).filter(([song, s]) => song && s > 0).sort((a, b) => b[1] - a[1]);
}
function collections(ranked) {
  const groups = new Map();
  for (const [song, score] of ranked) {
    const a = song.artists?.[0];
    if (!a?.id) continue;
    const g = groups.get(a.id) || { item: { id: a.id, type: 'artist', src: song.src, title: a.name, thumb: a.thumb || song.thumb }, n: 0, score: 0 };
    g.n++;
    g.score += score;
    groups.set(a.id, g);
  }
  return [...groups.values()].filter((g) => g.n > 1).sort((a, b) => b.score - a.score).slice(0, 5).map((g) => g.item);
}
function speedDial(fresh) {
  const ranked = habits();
  const pools = { H: ranked.map(([s]) => s), C: [...collections(ranked), ...lib.playlists.filter((p) => p.songs.length).map(playlistItem)], F: fresh };
  const seen = new Set(), perArtist = {}, out = [];
  const add = (i) => i && !seen.has(i.id) && seen.add(i.id) && out.push(i);
  lib.pinned.forEach(add);
  const take = (k) => {
    while (pools[k].length) {
      const i = pools[k].shift();
      const a = i.type === 'song' && (i.artists?.[0]?.id || i.artists?.[0]?.name);
      if (seen.has(i.id) || (a && (perArtist[a] = (perArtist[a] || 0) + 1) > 3)) continue;
      return i;
    }
  };
  for (let n = 0; out.length < 26 && n < 120; n++) add(['H', 'H', 'C', 'H', 'F', 'H', 'C', 'H', 'F'].slice(n % 9, (n % 9) + 1).concat('H', 'C', 'F').reduce((hit, k) => hit || take(k), null));
  return out;
}
function dialGrid(items) {
  const dice = h('button.dial.dice', { type: 'button', 'aria-label': t('speed_dial_surprise_action') }, h('span.dice-in', {}, h('i'), h('i'), h('i'), h('i'), h('i')));
  dice.addEventListener('click', () => {
    dice.classList.remove('roll');
    dice.offsetWidth;
    dice.classList.add('roll');
    const pick = items[Math.floor(Math.random() * items.length)];
    setTimeout(() => openItem(pick), 650);
  });
  const cells = [dice, ...items.map((i) => {
    const el = h('div.dial', { class: i.type }, artwork(i, '', 300), h('div.shade'), h('div.dial-title.title-s', {}, h('span.ell', {}, i.title), i.type === 'artist' && icon('Filled.KeyboardArrowRight', 16)), lib.pinned.some((p) => p.id === i.id) && h('span.pin', {}, icon('Filled.PushPin', 12)));
    return keyable(press(el, () => openItem(i), () => itemMenu(i)), i.title);
  })];
  const columns = Math.max(3, Math.floor((Math.min(innerWidth, 1400) - 32) / 160)), rows = columns >= 6 ? 1 : columns >= 4 ? 2 : 3, size = columns * rows;
  const pages = [];
  for (let i = 0; i < cells.length; i += size) pages.push(h('div.dial-page', { style: { '--cols': columns, '--rows': rows } }, cells.slice(i, i + size)));
  const dots = h('div.dots', { 'aria-hidden': 'true' }, pages.length > 1 && pages.map((_, i) => h('i', { class: i ? '' : 'on' })));
  const pager = h('div.dial-pager', {}, pages);
  pager.addEventListener('scroll', () => {
    const n = Math.round(Math.abs(pager.scrollLeft) / pager.clientWidth);
    [...dots.children].forEach((d, i) => d.classList.toggle('on', i === n));
  }, { passive: true });
  return h('div', {}, pager, dots);
}
const recentSongs = () => {
  const songs = songById();
  return [...new Set(lib.history.map((x) => x.id))].map((id) => songs.get(id)).filter(Boolean);
};
function shelfView(s) {
  const items = visible(s.items);
  if (!items.length) return null;
  const songs = items.filter((i) => i.type === 'song');
  const all = songs.length === items.length;
  return h('section.shelf', {}, sectionTitle(s.title, { label: s.label, onclick: s.browse ? () => go({ name: 'browse', id: s.browse.browseId, params: s.browse.params, title: s.title }) : s.open, action: all && (() => playSongs(songs, 0, { title: s.title, shuffle: s.shuffle })), actionIcon: s.shuffle ? 'Rounded.Shuffle' : 'Rounded.PlayArrow', actionLabel: t(s.shuffle ? 'shuffle' : 'artist_play_all') }),
    s.grid || (all && s.list) ? songGrid(items) : carousel(items));
}
export function home() {
  const body = h('div.home');
  const fab = h('button.fab', { type: 'button', 'aria-label': t('shuffle'), hidden: true }, icon('Rounded.Shuffle', 24));
  const el = h('div.screen', {}, topBar(sourceMenu(), { back: false, actions: mainActions() }), body, fab);
  let sections = [], chip = null, run = 0, loadedFor = null;
  const local = h('div'), remote = h('div');
  const paintLocal = () => {
    if (chip) return local.replaceChildren();
    const fresh = sections.flatMap((s) => visible(s.items)).filter((i) => i.type !== 'artist');
    const dial = speedDial(fresh.slice(0, 20));
    const recent = recentSongs();
    const ranked = habits().map(([s]) => s);
    const old = Date.now() - 30 * 864e5;
    const lastPlay = new Map();
    lib.plays.forEach((p) => lastPlay.has(p.id) || lastPlay.set(p.id, p.at));
    const forgotten = lib.liked.filter((s) => (lastPlay.get(s.id) || s.addedAt || 0) < old).slice(0, 20);
    local.replaceChildren(...[
      dial.length > 2 && h('section.shelf', {}, sectionTitle(t('speed_dial')), dialGrid(dial)),
      recent.length && shelfView({ title: t('soundcloud_recently_played'), items: recent.slice(0, 20), open: () => go({ name: 'history' }) }),
      quick.length && shelfView({ title: t('quick_picks'), items: quick, grid: true, shuffle: true }),
      ranked.length > 3 && shelfView({ title: t('keep_listening'), items: ranked.slice(0, 20) }),
      forgotten.length > 3 && shelfView({ title: t('forgotten_favorites'), items: forgotten }),
    ].filter(Boolean));
  };
  let quick = [];
  async function loadQuick() {
    const seeds = habits().slice(0, 3).map(([s]) => s);
    if (!seeds.length) return;
    const lists = await Promise.all(seeds.map((s) => deadline(related(s), 8000).catch(() => [])));
    const known = new Set(lib.songs.slice(0, 40).map((s) => s.id));
    const mixed = [];
    for (let i = 0; i < 12; i++) lists.forEach((l) => l[i] && !known.has(l[i].id) && mixed.push(l[i]));
    quick = visible([...new Map(mixed.map((s) => [s.id, s])).values()]).slice(0, 20);
    paintLocal();
  }
  async function load() {
    const my = ++run, source = settings.mobileMusicSearchSource;
    loadedFor = source;
    sections = [];
    body.replaceChildren(local, remote);
    paintLocal();
    if (source === 'SPOTIFY') return remote.replaceChildren(empty('Brand.Spotify', t('import_provider_spotify'), t('x_spotify_links'), button(t('x_import_link'), importLink, 'tonal')));
    remote.replaceChildren(h('div.center', {}, spinner()));
    const useYt = source !== 'SOUNDCLOUD', useSc = source !== 'YOUTUBE_MUSIC' && !chip;
    const [scPage, ytPage] = await Promise.all([useSc ? soundCloud.home().catch((e) => e) : null, useYt ? youTube.home(null, chip).catch((e) => e) : null]);
    if (my !== run) return;
    const good = [scPage, ytPage].filter((p) => p && !(p instanceof Error));
    if (!good.length) return remote.replaceChildren(failed(load));
    remote.replaceChildren();
    if (settings.soundCloudSession && useSc) {
      const box = h('div');
      remote.append(box);
      scAccount.likes().then(({ items }) => items.length && box.append(shelfView({ title: `SoundCloud: ${t('liked_songs')}`, items, open: () => go({ name: 'auto', id: 'sclikes' }) }) || '')).catch(() => {});
    }
    const tabs = ytPage?.chips?.length ? ytPage.chips : null;
    if (tabs && useYt) remote.prepend(chips(tabs.map((c) => [c.params, c.title]), chip, (v) => ((chip = v && !tabs.find((c) => c.params === v)?.selected ? v : null), load())));
    const paint = (list) => (sections.push(...list), list.map(shelfView).filter(Boolean));
    let next = { sc: scPage?.next, yt: ytPage?.next };
    remote.append(...paint(good.flatMap((p) => p.sections)));
    paintLocal();
    fab.hidden = false;
    const end = sentinel(async () => {
      if (my !== run) return false;
      const key = next.yt ? 'yt' : next.sc ? 'sc' : null;
      if (!key) return false;
      const page = key === 'yt' ? await youTube.home(next.yt) : await soundCloud.home(next.sc);
      if (my !== run) return false;
      next[key] = page.next;
      end.before(...paint(page.sections));
      return !!(next.yt || next.sc);
    });
    remote.append(end);
  }
  fab.addEventListener('click', () => playSongs(sections.flatMap((s) => visible(s.items)).filter((i) => i.type === 'song'), 0, { shuffle: true, title: t('home') }));
  let lastY = 0;
  el.addEventListener('scroll', () => (fab.classList.toggle('away', el.scrollTop > lastY && el.scrollTop > 80), (lastY = el.scrollTop)), { passive: true });
  pullToRefresh(el, load);
  on('setting:mobileMusicSearchSource', (s) => s !== loadedFor && ((chip = null), load()));
  on('library', (k) => ['pinned', 'hidden', 'blocked', 'playlists', 'history'].includes(k) && paintLocal());
  addEventListener('online', () => !sections.length && load());
  load();
  loadQuick();
  return el;
}
function pullToRefresh(el, load) {
  const spin = h('div.pull', {}, spinner(40));
  el.prepend(spin);
  let y0 = null, dy = 0;
  el.addEventListener('touchstart', (e) => (y0 = el.scrollTop <= 0 ? e.touches[0].clientY : null), { passive: true });
  el.addEventListener('touchmove', (e) => y0 != null && ((dy = Math.min(90, (e.touches[0].clientY - y0) / 2)), (spin.style.translate = `0 ${Math.max(0, dy)}px`)), { passive: true });
  el.addEventListener('touchend', async () => {
    if (y0 != null && dy > 60) await load();
    spin.style.translate = '';
    y0 = null;
    dy = 0;
  });
}
export function browse({ id, params, title }) {
  const body = h('div.home', {}, h('div.center', {}, spinner()));
  const load = async () => {
    try {
      const { sections } = await youTube.browse(id, params);
      const only = sections.length === 1 && sections[0].items;
      body.replaceChildren(...(only ? [only.every((i) => i.type === 'song') ? h('div.list', {}, only.map((i, n) => row(i, { tap: () => playSongs(only, n, { title }) }))) : h('div.grid', {}, only.map((i) => card(i)))] : sections.map(shelfView).filter(Boolean)));
      if (!sections.length) body.replaceChildren(empty('Outlined.MusicNote', t('search_no_results')));
    } catch {
      body.replaceChildren(failed(load));
    }
  };
  load();
  return h('div.screen', {}, topBar(title || ''), body);
}

/* ================= Search ================= */
const FILTERS = [['SONG', 'songs'], ['VIDEO', 'filter_videos'], ['ARTIST', 'artists'], ['ALBUM', 'albums'], ['PLAYLIST', 'playlists'], ['ADDONS', 'bitchord_addons']];
export function search({ q } = {}) {
  const input = h('input', { type: 'search', placeholder: t('search'), 'aria-label': t('search'), enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
  const clear = iconBtn('Default.Close', t('clear'), () => ((input.value = ''), typed(), input.focus()));
  const body = h('div.search-body');
  const barEl = h('form.search-bar', { role: 'search' }, icon('Outlined.Search', 24), input, clear, sourceMenu(true));
  const el = h('div.screen', {}, h('header.top-bar.search-top', {}, barEl), body);
  let run = 0, timer, filter = null, submitted = '', from = null;
  const words = (list, ic, removable) => list.map((w) => h('div.row.word', {}, h('button.word-btn', { type: 'button', onclick: () => submit(w) }, icon(ic, 22), h('span.body-l.ell', {}, w)), iconBtn(removable ? 'Default.Close' : 'Outlined.Edit', removable ? t('remove') : t('edit'), () => {
    if (removable) return (settings.searchHistory = settings.searchHistory.filter((x) => x !== w)), start();
    input.value = w + ' ';
    input.focus();
    typed();
  }, '', 20)));
  function start() {
    clear.hidden = !input.value;
    const recent = recentSongs().slice(0, 10);
    body.replaceChildren(...[
      settings.searchHistory.length && !settings.hideRecentSearches && h('section', {}, h('div.section-title', {}, h('span.title-m', {}, t('recent_searches')), h('span.grow'), button(t('clear'), () => ((settings.searchHistory = []), start()), 'text')), words(settings.searchHistory, 'Outlined.History', true)),
      recent.length && !settings.hideRecentSearches && h('section', {}, h('div.section-title', {}, h('span.title-m', {}, t('soundcloud_recently_played'))), recent.map((s) => row(s))),
      !settings.searchHistory.length && !recent.length && empty('Outlined.Search', t('search'), t('x_import_hint')),
    ].filter(Boolean));
  }
  function typed() {
    clearTimeout(timer);
    const my = ++run, value = input.value.trim();
    clear.hidden = !input.value;
    submitted = '';
    if (!value) return start();
    if (/^https?:/.test(value)) return body.replaceChildren(...words([value], 'Outlined.Link'));
    if (value.length < 2) return body.replaceChildren(...words([value], 'Outlined.Search'));
    timer = setTimeout(async () => {
      const list = await (settings.mobileMusicSearchSource === 'SOUNDCLOUD' ? soundCloud : youTube).suggestions(value).catch(() => soundCloud.suggestions(value)).catch(() => []);
      if (my === run) body.replaceChildren(...words([...new Set([value, ...list])], 'Outlined.Search'));
    }, 300);
  }
  async function submit(value) {
    value = value.trim();
    if (!value) return;
    clearTimeout(timer);
    input.value = value;
    input.blur();
    clear.hidden = false;
    submitted = value;
    if (!settings.pauseSearchHistory && !/^https?:/.test(value)) settings.searchHistory = [value, ...settings.searchHistory.filter((x) => x !== value)].slice(0, 10);
    results();
  }
  const catalogues = () => ({ AUTO: ['sc', 'yt'], SOUNDCLOUD: ['sc'], YOUTUBE_MUSIC: ['yt'], SPOTIFY: [] })[settings.mobileMusicSearchSource];
  async function results() {
    const my = ++run, value = submitted;
    body.replaceChildren(h('div.center', {}, spinner()));
    const alive = () => my === run;
    try {
      if (/^https?:/.test(value)) {
        const link = await parseLink(value);
        if (!link) return alive() && body.replaceChildren(empty('Outlined.Error', t('import_error_unsupported_link'), t('x_import_hint')));
        if (link.type === 'artist') return go({ name: 'artist', id: link.id, src: link.src }), start();
        const item = await loadLink(link);
        if (!alive()) return;
        if (!item) throw new Error('link');
        return body.replaceChildren(h('div.list', {}, item.items ? [row(item, { tap: () => go({ name: 'collection', item: slim({ ...item, items: undefined }) }) }), ...item.items.slice(0, 1).filter(() => link.kind === 'track').map((s) => row(s))].slice(link.kind === 'track' ? 1 : 0) : row(item)));
      }
      let page = null;
      if (filter === 'ADDONS') page = await addons.search(value);
      else {
        const order = catalogues();
        if (!order.length) return body.replaceChildren(empty('Brand.Spotify', t('import_provider_spotify'), t('x_spotify_links')));
        let error;
        for (const src of filter === 'VIDEO' ? ['yt'] : order) {
          try {
            const hit = await deadline((src === 'sc' ? soundCloud : youTube).search(value, filter), order.length > 1 ? 7000 : 15000);
            page ||= { ...hit, src };
            if (hit.items.length) {
              page = { ...hit, src };
              break;
            }
          } catch (e) {
            error = e;
          }
        }
        if (!page) throw error;
      }
      if (!alive()) return;
      from = page.src;
      const list = h('div.list');
      const add = (items) => list.append(...visible(items).map((i) => row(i)));
      const promoted = new Map();
      if (!filter && from) {
        const collect = (items) => {
          for (const item of visible(items)) {
            if (promoted.size === 5) break;
            if (item.type === 'artist' && !promoted.has(item.id)) promoted.set(item.id, item);
          }
        };
        collect(page.items);
        if (promoted.size < 5) {
          const provider = from === 'sc' ? soundCloud : youTube;
          const extra = await deadline(provider.search(value, 'ARTIST'), 2000).catch(() => null);
          if (!alive()) return;
          if (extra) collect(extra.items);
        }
      }
      const remaining = (items) => items.filter((item) => item.type !== 'artist' || !promoted.has(item.id));
      add([...promoted.values(), ...remaining(page.items)]);
      const tabs = FILTERS.filter(([id]) => (id !== 'ADDONS' || settings.bitChordAddons.some((a) => a.enabled)) && (id !== 'VIDEO' || settings.mobileMusicSearchSource !== 'SOUNDCLOUD'));
      let next = page.next;
      body.replaceChildren(chips(tabs.map(([id, key]) => [id, t(key)]), filter, (v) => ((filter = v), results())), page.src && h('p.label-m.dim.from', {}, icon(page.src === 'sc' ? 'Brand.SoundCloud' : 'Brand.YouTubeMusic', 16), page.src === 'sc' ? 'SoundCloud' : 'YouTube Music') || '', promoted.size || page.items.length ? list : empty('Outlined.Search', t('search_no_results')));
      if (next) body.append(sentinel(async () => {
        const more = await (from === 'sc' ? soundCloud : youTube).search(value, filter, next);
        if (!alive()) return false;
        add(remaining(more.items));
        next = more.next;
        return !!next;
      }));
    } catch {
      if (alive()) body.replaceChildren(failed(results));
    }
  }
  barEl.addEventListener('submit', (e) => (e.preventDefault(), submit(input.value)));
  input.addEventListener('input', typed);
  on('setting:mobileMusicSearchSource', () => (submitted ? results() : typed()));
  on('track', () => !input.value && start());
  el.search = submit;
  q ? submit(q) : start();
  return el;
}

/* ================= Library ================= */
const autoLists = () => [
  settings.showLikedPlaylist && { id: 'liked', auto: 'liked', type: 'playlist', title: t('liked_songs'), rowNote: t('n_song', lib.liked.length) },
  settings.showDownloadedPlaylist && { id: 'downloaded', auto: 'downloaded', type: 'playlist', title: t('filter_downloaded'), rowNote: t('n_song', lib.downloads.length) },
  settings.showTopPlaylist && { id: 'top', auto: 'top', type: 'playlist', title: t('my_top_100'), rowNote: t('auto_playlist') },
].filter(Boolean);
export const importLink = () => prompt({ title: t('x_import_link'), label: t('playlist_url'), hint: t('x_import_hint'), ok: t('import_playlist'), type: 'url', async onok(value) {
  const link = await parseLink(value).catch(() => null);
  if (!link || !['playlist', 'album', 'spotify'].includes(link.type)) throw new Error(t('import_error_unsupported_link'));
  let page;
  try {
    page = await loadLink(link);
  } catch {
    throw new Error(t('import_error_load_failed'));
  }
  let songs = page.items, next = page.next;
  while (next != null && songs.length < 2000) {
    const more = await page.more(next);
    songs = songs.concat(more.items);
    next = more.items.length ? more.next : null;
  }
  if (!songs.length) throw new Error(t('import_error_empty_playlist'));
  lib.playlists = [{ id: 'local-' + Date.now().toString(36), type: 'playlist', src: 'local', title: page.title || t('import_playlist'), thumb: page.thumb, songs: songs.map(slim), addedAt: Date.now() }, ...lib.playlists];
  save('playlists');
  toast(t('added_songs_to_playlist', songs.length));
} });
export function library() {
  const list = h('div'), head = h('div.lib-head');
  const el = h('div.screen', {}, topBar(t('filter_library'), { back: false, actions: mainActions() }), head, list);
  let query = '', searching = false, remote = [];
  const SORTS = [['RECENTLY_ADDED', 'sort_by_create_date'], ['NAME', 'sort_by_name'], ['ARTIST', 'artist']];
  const collator = new Intl.Collator();
  function sorted(items) {
    const by = settings.librarySort;
    return [...items].sort((a, b) => by === 'NAME' ? collator.compare(a.title, b.title) : by === 'ARTIST' ? collator.compare(artistLine(a), artistLine(b)) : (b.addedAt || 0) - (a.addedAt || 0));
  }
  function paintHead() {
    const sort = h('button.btn.tonal.sort', { type: 'button' }, icon('Outlined.Tune', 18), h('span', {}, t(SORTS.find(([id]) => id === settings.librarySort)[1])));
    sort.addEventListener('click', () => dropdown(sort, SORTS.map(([id, key]) => ({ label: t(key), active: id === settings.librarySort, run: () => (settings.librarySort = id) }))));
    const field = h('input.field', { type: 'search', placeholder: t('search'), 'aria-label': t('search') });
    field.value = query;
    field.addEventListener('input', () => ((query = field.value.toLowerCase()), paint()));
    head.replaceChildren(chips([['TRACKS', t('songs')], ['PLAYLISTS', t('playlists')], ['ALBUMS', t('albums')], ['ARTISTS', t('artists')]], settings.libraryFilter, (v) => (settings.libraryFilter = v || 'ALL')),
      h('div.lib-tools', {}, sort, h('span.grow'), iconBtn('Default.Add', t('new_playlist'), (e) => dropdown(e.currentTarget, [{ icon: 'Default.Add', label: t('new_playlist'), run: () => newPlaylist() }, { icon: 'Outlined.Link', label: t('x_import_link'), run: importLink }]), 'soft'),
        iconBtn(searching ? 'Default.Close' : 'Default.Search', t('search'), () => ((searching = !searching), (query = ''), paintHead(), paint(), searching && head.querySelector('input').focus()), 'soft'),
        iconBtn(settings.libraryGrid ? 'Outlined.List' : 'Default.GridView', t(settings.libraryGrid ? 'list_view' : 'grid_view'), () => (settings.libraryGrid = !settings.libraryGrid), 'soft')), searching ? field : '');
  }
  function paint() {
    const f = settings.libraryFilter;
    const match = (i) => !query || (i.title + ' ' + artistLine(i)).toLowerCase().includes(query);
    if (f === 'TRACKS') {
      const songs = sorted([...new Map([...lib.liked, ...lib.downloads].map((s) => [s.id, s])).values()].filter(match));
      return list.replaceChildren(songs.length ? h('div.list', {}, songs.map((s, n) => row(s, { tap: () => playSongs(songs, n, { title: t('filter_library') }) }))) : empty('Outlined.FavoriteBorder', t('liked_songs_empty'), t('liked_songs_empty_hint')));
    }
    const wants = (type) => f === 'ALL' || f === type;
    const items = sorted([...(wants('PLAYLISTS') ? [...lib.playlists.map(playlistItem), ...lib.saved.filter((i) => i.type === 'playlist'), ...remote] : []), ...(wants('ALBUMS') ? lib.saved.filter((i) => i.type === 'album') : []), ...(wants('ARTISTS') ? lib.saved.filter((i) => i.type === 'artist') : [])].filter(match));
    const autos = wants('PLAYLISTS') ? autoLists().filter(match) : [];
    const open = (i) => () => (i.auto ? go({ name: 'auto', id: i.id }) : openItem(i));
    const cells = [...autos, ...new Map(items.map((i) => [i.id, i])).values()];
    if (!cells.length) return list.replaceChildren(empty('Outlined.LibraryMusic', t('library_empty')));
    list.replaceChildren(settings.libraryGrid ? h('div.grid', { style: { '--cols': settings.libraryGridColumns } }, cells.map((i) => autoCard(i, open(i)))) : h('div.list', {}, cells.map((i) => row(i, { tap: open(i), menu: i.auto ? () => {} : undefined }))));
  }
  const autoCard = (i, tap) => (i.auto ? keyable(press(h('div.card', {}, h('div.card-art', {}, artwork(i)), h('div.card-title.title-s', {}, i.title), h('div.card-sub', {}, i.rowNote)), tap)) : card(i, { tap }));
  const account = () => {
    remote = [];
    if (settings.soundCloudSession) scAccount.playlists().then((p) => ((remote = p), paint())).catch(() => {});
  };
  on('setting', (k) => /^library|^show.*Playlist$/.test(k) && (paintHead(), paint()));
  on('setting:soundCloudSession', () => (account(), paint()));
  on('library', (k) => ['liked', 'playlists', 'saved', 'downloads'].includes(k) && paint());
  paintHead();
  paint();
  account();
  return el;
}

/* ================= Collections ================= */
function headerView(item, songs, { save: canSave = true } = {}) {
  const play = (shuffle) => () => songs().length && playSongs(songs(), 0, { title: item.title, shuffle });
  const saved = button('', () => toggleSaved(item), 'tonal icon-only');
  const syncSave = () => saved.replaceChildren(icon(isSaved(item) ? 'Filled.LibraryAddCheck' : 'Outlined.LibraryAdd', 22));
  saved.setAttribute('aria-label', t('add_to_library'));
  syncSave();
  bind(saved, 'library', syncSave);
  return h('div.coll-head', {}, h('div.coll-art', {}, artwork(item, '', 544)), h('h1.headline-m', {}, item.title), item.artists?.length > 0 && h('div.coll-artists.title-m', {}, item.artists.map((a) => h('button', { type: 'button', disabled: !a.id, onclick: () => go({ name: 'artist', id: a.id, src: item.src }) }, a.name))),
    h('p.body-m.dim.coll-note'), h('div.coll-actions', {}, canSave && saved, button(t('play'), play(false), 'filled', 'Rounded.PlayArrow'), button(t('shuffle'), play(true), 'tonal', 'Rounded.Shuffle'), !item.auto && button('', () => itemMenu(item), 'tonal icon-only', 'Default.MoreVert')));
}
const noteOf = (songs, extra) => [extra, t('n_song', songs.length), time(songs.reduce((a, s) => a + (s.duration || 0), 0))].filter(Boolean).join(' • ');
export function collectionScreen({ item }) {
  if (item.src === 'local') return localPlaylist(item.id);
  const body = h('div', {}, h('div.center', {}, spinner()));
  const load = async () => {
    try {
      const page = await collection(item);
      Object.assign(item, { ...slim(page), items: undefined, more: undefined, title: page.title || item.title, thumb: page.thumb || item.thumb, artists: page.artists?.length ? page.artists : item.artists });
      let songs = visible(page.items), next = page.next;
      const album = item.type === 'album';
      const rowOf = (s, n) => row(s, { number: album ? n + 1 : null, tap: () => playSongs(songs, songs.indexOf(s), { title: item.title }) });
      const list = h('div.list', {}, songs.map(rowOf));
      const head = headerView(item, () => songs);
      const note = head.querySelector('.coll-note');
      const sync = () => (note.textContent = noteOf(songs, item.year));
      sync();
      body.replaceChildren(head, item.description ? h('details.about', {}, h('summary.body-m', {}, item.description.slice(0, 90) + (item.description.length > 90 ? '…' : '')), h('p.body-m', {}, item.description)) : '', songs.length ? list : empty('Outlined.MusicNote', t('album_no_songs')));
      if (next != null) body.append(sentinel(async () => {
        const more = await page.more(next);
        const fresh = visible(more.items);
        const at = songs.length;
        songs = songs.concat(fresh);
        list.append(...fresh.map((s, i) => rowOf(s, at + i)));
        next = more.items.length ? more.next : null;
        sync();
        return next != null;
      }));
    } catch {
      body.replaceChildren(failed(load));
    }
  };
  load();
  return h('div.screen', {}, topBar(''), body);
}
function localPlaylist(id) {
  const body = h('div');
  const el = h('div.screen', {}, topBar(''), body);
  let editing = false;
  const paint = () => {
    const p = lib.playlists.find((x) => x.id === id);
    if (!p) return el.isConnected && history.back();
    const item = playlistItem(p);
    const head = headerView(item, () => p.songs, { save: false });
    head.querySelector('.coll-note').textContent = noteOf(p.songs);
    const shift = (n, d) => () => (p.songs.splice(n + d, 0, ...p.songs.splice(n, 1)), save('playlists'));
    body.replaceChildren(head, p.songs.length > 1 ? h('div.lib-tools', {}, h('span.grow'), button(t(editing ? 'done' : 'edit'), () => ((editing = !editing), paint()), 'text')) : '', p.songs.length ? h('div.list', {}, p.songs.map((s, n) => row(s, { context: { playlist: id }, tap: () => playSongs(p.songs, n, { title: p.title }), trailing: editing && [n > 0 && iconBtn('Default.KeyboardArrowUp', t('move_up'), shift(n, -1)), n < p.songs.length - 1 && iconBtn('Default.KeyboardArrowDown', t('move_down'), shift(n, 1))] }))) : empty('Outlined.MusicNote', t('album_no_songs')));
  };
  bind(el, 'library', (k) => k === 'playlists' && paint());
  paint();
  return el;
}
export function autoScreen({ id }) {
  const body = h('div');
  const el = h('div.screen', {}, topBar(''), body);
  const meta = { liked: 'liked_songs', downloaded: 'filter_downloaded', top: 'my_top_100', sclikes: 'liked_songs' }[id];
  const songsOf = { liked: () => lib.liked, downloaded: () => lib.downloads, top: () => habitsTop(0).map(([s]) => s).slice(0, 100) }[id];
  const paint = (songs) => {
    const head = headerView({ id, auto: id === 'sclikes' ? 'liked' : id, type: 'playlist', title: t(meta), artists: [] }, () => songs, { save: false });
    head.querySelector('.coll-note').textContent = noteOf(songs);
    const hint = { liked: ['liked_songs_empty', 'liked_songs_empty_hint'], downloaded: ['downloaded_songs_empty', 'downloaded_songs_empty_hint'], top: ['top_playlist_empty', 'top_playlist_empty_hint'], sclikes: ['liked_songs_empty'] }[id];
    body.replaceChildren(head, songs.length ? h('div.list', {}, songs.map((s, n) => row(s, { tap: () => playSongs(songs, n, { title: t(meta) }) }))) : empty('Outlined.MusicNote', t(hint[0]), hint[1] && t(hint[1])));
  };
  if (songsOf) {
    bind(el, 'library', () => paint(songsOf()));
    paint(songsOf());
  } else {
    body.append(h('div.center', {}, spinner()));
    let songs = [], next = null;
    const load = async () => {
      const page = await scAccount.likes(next);
      songs = songs.concat(page.items);
      next = page.next;
      paint(songs);
      if (next) body.append(sentinel(async () => (await load(), false)));
    };
    load().catch(() => body.replaceChildren(failed(() => load())));
  }
  return el;
}
export function history_() {
  const body = h('div');
  const el = h('div.screen', {}, topBar(t('menu_history'), { actions: [iconBtn('Outlined.Delete', t('clear'), () => dialog({ title: t('clear'), body: t('action_cannot_be_undone'), ok: t('clear'), danger: true, onok: () => ((lib.history = []), save('history')) }))] }), body);
  let shown = 0;
  const day = (at) => {
    const d = new Date(at), diff = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5);
    return diff === 0 ? t('today') : diff === 1 ? t('yesterday') : d.toLocaleDateString(document.documentElement.lang, { weekday: 'long', day: 'numeric', month: 'long' });
  };
  const paint = () => {
    shown = 0;
    let last = null;
    const songs = songById(), list = h('div.list');
    const more = () => {
      for (const x of lib.history.slice(shown, shown + 60)) {
        const s = songs.get(x.id);
        if (!s) continue;
        if (day(x.at) !== last) list.append(h('h2.day.title-m', {}, (last = day(x.at))));
        list.append(row(s));
      }
      return (shown += 60) < lib.history.length;
    };
    const rest = more();
    body.replaceChildren(lib.history.length ? list : empty('Outlined.History', t('history_empty')));
    if (rest) body.append(sentinel(async () => more()));
  };
  paint();
  bind(el, 'library', (k) => k === 'history' && !lib.history.length && paint());
  return el;
}

/* ================= Artist ================= */
export function artist({ id, src }) {
  const body = h('div', {}, h('div.center', {}, spinner()));
  const load = async () => {
    try {
      const a = await (src === 'sc' ? soundCloud : youTube).artist(id);
      const me = slim(a);
      const follow = h('button.btn', { type: 'button' });
      const sync = () => ((follow.className = 'btn ' + (isSaved(me) ? 'tonal' : 'filled')), follow.replaceChildren(h('span', {}, t(isSaved(me) ? 'subscribed' : 'subscribe'))));
      follow.addEventListener('click', () => {
        toggleSaved(me);
        if (src === 'sc' && a.n && settings.soundCloudSession) scAccount.write('follow', a.n, isSaved(me)).catch(() => {});
      });
      sync();
      bind(follow, 'library', sync);
      const top = a.sections.find((s) => s.items[0]?.type === 'song');
      const count = a.followers ? compact(a.followers) : a.subscribers;
      const hero = h('div.artist-hero', { class: a.banner && src === 'yt' ? 'wide' : '' }, a.banner && h('div.banner', {}, artwork({ thumb: a.banner, type: 'banner' }, '', 1080)), src === 'sc' && artwork({ ...a, type: 'artist' }, 'avatar-xl', 544),
        h('h1.display-s', {}, a.title), count && h('p.body-m.dim', {}, count), h('div.coll-actions', {}, follow, top && button(t('shuffle'), () => playSongs(top.items, 0, { shuffle: true, title: a.title }), 'tonal', 'Rounded.Shuffle'), button('', () => share(me), 'tonal icon-only', 'Outlined.Share')));
      body.replaceChildren(hero, ...a.sections.map((s) => {
        const items = visible(s.items);
        const songs = items.every((i) => i.type === 'song');
        if (!songs || !s.list) return shelfView({ ...s, items });
        const list = h('div.list', {}, items.slice(0, 5).map((i, n) => row(i, { context: { artist: id }, tap: () => playSongs(items, n, { title: a.title }) })));
        const all = s.browse ? () => go({ name: 'browse', id: s.browse.browseId, params: s.browse.params, title: a.title }) : items.length > 5 ? () => go({ name: 'tracks', id, title: a.title, data: { items, next: s.next, more: s.more } }) : null;
        return h('section.shelf', {}, sectionTitle(s.title, { onclick: all, action: () => playSongs(items, 0, { title: a.title }), actionIcon: 'Rounded.PlayArrow', actionLabel: t('artist_play_all') }), list);
      }).filter(Boolean), a.description ? h('section.shelf', {}, sectionTitle(t('about')), h('p.body-m.about-text', {}, a.description)) : '');
    } catch {
      body.replaceChildren(failed(load));
    }
  };
  load();
  return h('div.screen.artist', {}, topBar('', { big: true }), body);
}
export function tracks({ id, title, data }) {
  const list = h('div.list');
  let songs = [], next = null;
  const add = (items) => {
    const at = songs.length;
    songs = songs.concat(visible(items));
    list.append(...songs.slice(at).map((s) => row(s, { context: { artist: id }, tap: () => playSongs(songs, songs.indexOf(s), { title }) })));
  };
  const el = h('div.screen', {}, topBar(title), list);
  const page = data ? Promise.resolve(data) : soundCloud.artist(id).then((a) => ({ items: a.sections[0].items, next: a.sections[0].next, more: soundCloud.artistMore }));
  page.then((p) => {
    add(p.items);
    next = p.next;
    if (next) el.append(sentinel(async () => {
      const m = await p.more(next);
      add(m.items);
      return !!(next = m.next);
    }));
  }).catch(() => list.append(failed(() => location.reload())));
  return el;
}

/* ================= Statistics ================= */
function habitsTop(since) {
  const songs = songById(), sum = new Map();
  for (const p of lib.plays) {
    if (p.at < since) continue;
    const s = sum.get(p.id) || [songs.get(p.id), 0, 0];
    s[1] += p.ms;
    s[2] += p.ms >= 30000 ? 1 : 0;
    sum.set(p.id, s);
  }
  return [...sum.values()].filter(([s]) => s).sort((a, b) => b[1] - a[1]);
}
const span = (ms) => (ms >= 36e5 ? t('statistics_duration_hours_minutes', Math.floor(ms / 36e5), Math.floor(ms / 6e4) % 60) : t('statistics_duration_minutes', Math.floor(ms / 6e4)));
export function statistics() {
  const body = h('div');
  let days = 7;
  const paint = () => {
    const since = days ? Date.now() - days * 864e5 : 0;
    const top = habitsTop(since), plays = lib.plays.filter((p) => p.at >= since);
    const total = plays.reduce((a, p) => a + p.ms, 0);
    const artists = new Map();
    for (const [s, ms, n] of top) {
      const a = s.artists?.[0];
      if (!a) continue;
      const x = artists.get(a.name) || { id: a.id || a.name, type: 'artist', src: s.src, title: a.name, thumb: a.thumb || s.thumb, ms: 0, n: 0, open: !!a.id };
      x.ms += ms;
      x.n += n;
      artists.set(a.name, x);
    }
    const hours = Array(24).fill(0);
    plays.forEach((p) => (hours[new Date(p.at).getHours()] += p.ms));
    const peak = Math.max(...hours, 1);
    const tile = (v, l) => h('div.stat', {}, h('div.headline-m', {}, v), h('div.label-m.dim', {}, l));
    body.replaceChildren(chips([['1', t('top_period_past_24_hours')], ['7', t('n_week', 1)], ['30', t('n_month', 1)], ['365', t('n_year', 1)], ['0', t('statistics_lifetime')]], String(days), (v) => v != null && ((days = +v), paint())),
      ...(top.length ? [h('div.stats', {}, tile(span(total), t('statistics_time')), tile(compact(plays.filter((p) => p.ms >= 30000).length), t('statistics_plays_label')), tile(top.length, t('songs')), tile(artists.size, t('artists'))),
        h('section.shelf', {}, sectionTitle(t('statistics_activity')), h('div.hours', { role: 'img', 'aria-label': t('statistics_activity') }, hours.map((v, i) => h('div', { title: `${i}:00 ${span(v)}` }, h('i', { style: { height: Math.max(3, (v / peak) * 100) + '%' } }), h('span.label-s', {}, i % 6 ? '' : i))))),
        h('section.shelf', {}, sectionTitle(t('statistics_top_tracks')), h('div.list', {}, top.slice(0, 20).map(([s, ms, n], i) => row({ ...s, rowNote: `${artistLine(s)} • ${span(ms)}` }, { number: i + 1, tap: () => playSongs(top.slice(0, 20).map((x) => x[0]), i, { title: t('statistics_top_tracks') }) })))),
        h('section.shelf', {}, sectionTitle(t('statistics_top_artists')), h('div.list', {}, [...artists.values()].sort((a, b) => b.ms - a.ms).slice(0, 10).map((a, i) => row({ ...a, rowNote: span(a.ms) }, { number: i + 1, tap: () => a.open && openItem(a), menu: a.open ? undefined : () => {} }))))]
        : [empty('Filled.SsidChart', t('statistics_no_data'))]));
  };
  paint();
  return h('div.screen', {}, topBar(t('statistics')), body);
}
