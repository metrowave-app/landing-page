/* MetroWave PWA - shared components. GPL-3.0 */
import { h, icon, t, on, bind, emit, settings, lib, save, thumb, artistLine, time, isLiked, isDownloaded, isSaved, toggleSaved, without, slim, compact, lastProblem } from './core.js';
import { P, current, playSong, playSongs, enqueue, startRadio, toggleLike, download, removeDownload, downloading, setSpeed, setSleep } from './player.js';
import { shareUrl, soundCloud, collection } from './api.js';

/* ---------- Material shapes as scalable polygons ---------- */
function wavyShape(lobes, depth, turn = 0) {
  const points = [];
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2;
    const r = 50 * (1 - depth + depth * Math.cos(lobes * a));
    points.push(`${(50 + r * Math.sin(a + turn)).toFixed(2)}% ${(50 - r * Math.cos(a + turn)).toFixed(2)}%`);
  }
  return `polygon(${points.join(',')})`;
}
const SHAPES = [wavyShape(8, 0.07), wavyShape(9, 0.045), wavyShape(4, 0.09, Math.PI / 4), wavyShape(6, 0.06), wavyShape(7, 0.055), wavyShape(12, 0.04), wavyShape(5, 0.08), 'circle(50%)'];
document.documentElement.style.setProperty('--cookie9', SHAPES[1]);
document.documentElement.style.setProperty('--cookie4', SHAPES[2]);
const hash = (s) => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 0);
export const artistShape = (id) => (settings.uiEnhancements ? SHAPES[hash(id) % SHAPES.length] : 'circle(50%)');

/* ---------- Basics ---------- */
export const iconBtn = (name, label, onclick, cls = '', size = 24) => h('button.icon-btn', { class: cls, 'aria-label': label, title: label, onclick, type: 'button' }, icon(name, size));
export const button = (label, onclick, cls = 'filled', ic) => h('button.btn', { class: cls, onclick, type: 'button' }, ic && icon(ic, 18), h('span', {}, label));
export const spinner = (size = 48) => h('div.loader', { role: 'status', 'aria-label': t('loading'), style: { '--s': size + 'px' } }, h('i'));
export const empty = (ic, title, hint, action) => h('div.empty', {}, icon(ic, 56), h('p.title-m', {}, title), hint && h('p.body-m.dim', {}, hint), action);
export const failed = (retry) => empty('Outlined.Error', t(navigator.onLine ? 'error_occurred' : 'x_offline_shell'), navigator.onLine ? lastProblem.text : null, button(t('try_again'), retry, 'tonal'));

const COVERS = { liked: 'liked', downloaded: 'downloaded', top: 'top100' };
export function artwork(item, cls = '', size = 226) {
  const box = h('div.art', { class: cls });
  const fallback = () => box.replaceChildren(icon({ artist: 'Outlined.AccountCircle', album: 'Outlined.Album', playlist: 'Outlined.LibraryMusic' }[item.type] || 'Outlined.MusicNote', 28));
  if (COVERS[item.auto]) box.append(h('img', { src: `covers/library_cover_${COVERS[item.auto]}.webp`, alt: '' }));
  else if (item.covers?.length >= 4) box.append(h('div.mosaic', {}, item.covers.slice(0, 4).map((u) => h('img', { src: thumb(u, 120), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }))));
  else if (item.thumb || item.covers?.[0]) {
    const img = h('img', { src: thumb(item.thumb || item.covers[0], size), alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', draggable: 'false' });
    img.addEventListener('error', () => {
      const plain = item.thumb || item.covers[0];
      if (img.src !== plain && !img.dataset.again) (img.dataset.again = 1), (img.src = plain);
      else fallback();
    });
    box.append(img);
  } else fallback();
  if (item.type === 'artist') box.style.clipPath = artistShape(item.id);
  return box;
}

/** Tap, long press and right click on one element. */
export function press(el, tap, long) {
  let timer, held, x, y;
  el.addEventListener('click', (e) => {
    if (held) return (held = false);
    if (!e.target.closest('button, a') || e.target.closest('button, a') === el) tap?.(e);
  });
  if (!long) return el;
  el.addEventListener('contextmenu', (e) => (e.preventDefault(), held || long()));
  el.addEventListener('touchstart', (e) => {
    held = false;
    ({ clientX: x, clientY: y } = e.touches[0]);
    timer = setTimeout(() => ((held = true), navigator.vibrate?.(12), long()), 480);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => (Math.abs(e.touches[0].clientX - x) > 8 || Math.abs(e.touches[0].clientY - y) > 8) && clearTimeout(timer), { passive: true });
  el.addEventListener('touchend', (e) => (clearTimeout(timer), held && (e.preventDefault(), (held = false))));
  el.addEventListener('touchcancel', () => clearTimeout(timer));
  return el;
}
export function keyable(el, label) {
  el.tabIndex = 0;
  el.setAttribute('role', 'button');
  if (label) el.setAttribute('aria-label', label);
  el.addEventListener('keydown', (e) => e.target === el && (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), el.click()));
  return el;
}

/* ---------- Overlays ---------- */
const stack = [];
export const overlayOpen = () => stack.length > 0;
export function closeTop() {
  stack.at(-1)?.close();
}
export const closeAll = () => [...stack].reverse().forEach((o) => o.close());
export function overlay(kind, content, { onclose, label } = {}) {
  const panel = h(`div.panel`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' }, content);
  const root = h('div.overlay', { class: kind }, h('div.scrim', { onclick: () => entry.close() }), panel);
  const back = document.activeElement;
  const entry = {
    root, panel,
    close() {
      const i = stack.indexOf(entry);
      if (i < 0) return;
      stack.splice(i, 1);
      root.classList.remove('open');
      setTimeout(() => root.remove(), 280);
      onclose?.();
      if (back?.isConnected) back.focus({ preventScroll: true });
    },
  };
  stack.push(entry);
  document.body.append(root);
  root.offsetWidth;
  root.classList.add('open');
  panel.focus({ preventScroll: true });
  if (kind === 'sheet') dragToClose(panel, entry);
  return entry;
}
function dragToClose(panel, entry) {
  let y0 = null, dy = 0;
  panel.addEventListener('touchstart', (e) => (y0 = panel.scrollTop <= 0 && !e.target.closest('input, .no-drag') ? e.touches[0].clientY : null), { passive: true });
  panel.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (panel.scrollTop > 0) dy = 0;
    panel.style.transition = 'none';
    panel.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  panel.addEventListener('touchend', () => {
    panel.style.transition = panel.style.transform = '';
    if (y0 != null && dy > 110) entry.close();
    y0 = null;
    dy = 0;
  });
}
export const sheet = (content, options) => overlay('sheet', [h('div.handle'), content], options);

export function dialog({ title, body, ok = t('ok'), cancel = t('cancel'), danger, onok }) {
  const d = overlay('dialog', [
    title && h('h2.headline-s', {}, title), h('div.dialog-body.body-m', {}, body),
    h('div.dialog-actions', {}, cancel && button(cancel, () => d.close(), 'text'), button(ok, async () => (await onok?.()) !== false && d.close(), danger ? 'text danger' : 'text')),
  ], { label: title });
  return d;
}
export function prompt({ title, label, value = '', hint, ok = t('save'), type = 'text', onok }) {
  const input = h('input.field', { type, placeholder: label, 'aria-label': label, autocomplete: 'off', autocapitalize: 'off' });
  input.value = value;
  const error = h('p.error.body-s', { role: 'alert' });
  const d = dialog({ title, ok, body: [hint && h('p.body-m.dim', {}, hint), input, error], async onok() {
    error.textContent = '';
    d.panel.classList.add('busy');
    try {
      return await onok(input.value.trim());
    } catch (e) {
      error.textContent = e.message;
      return false;
    } finally {
      d.panel.classList.remove('busy');
    }
  } });
  input.addEventListener('keydown', (e) => e.key === 'Enter' && d.panel.querySelector('.dialog-actions .btn:last-child').click());
  setTimeout(() => input.focus(), 60);
}
export function choose(title, choices, value, pick) {
  const d = overlay('dialog', [h('h2.headline-s', {}, title), h('div.choices', { role: 'radiogroup' }, choices.map(([id, label]) =>
    h('button.choice', { type: 'button', role: 'radio', 'aria-checked': String(id === value), onclick: () => (d.close(), pick(id)) }, h('span.radio'), h('span.body-l', {}, label))))], { label: title });
}
export function dropdown(anchor, items) {
  const menu = h('div.menu', { role: 'menu' }, items.map((i) => i === '-' ? h('hr') :
    h('button.menu-item', { type: 'button', role: 'menuitem', class: i.active ? 'active' : '', onclick: () => (o.close(), i.run()) }, i.icon && icon(i.icon, 20), h('span', {}, i.label), i.active && icon('Filled.Check', 18))));
  const o = overlay('drop', menu);
  const r = anchor.getBoundingClientRect(), m = o.panel.getBoundingClientRect();
  const z = parseFloat(document.documentElement.style.zoom) || 1;
  o.panel.style.left = Math.max(8, Math.min(r.left, innerWidth - m.width - 8)) / z + 'px';
  o.panel.style.top = (r.bottom + 4 + m.height > innerHeight ? Math.max(8, r.top - m.height - 4) : r.bottom + 4) / z + 'px';
}
export function toast(message, action) {
  document.querySelectorAll('.snackbar').forEach((s) => s.remove());
  const el = h('div.snackbar', { role: 'status' }, h('span', {}, message), action && h('button.btn.text', { type: 'button', onclick: () => (el.remove(), action.run()) }, action.label));
  document.body.append(el);
  setTimeout(() => el.remove(), action ? 6000 : 3500);
}
on('toast', (m) => toast(m));

/* ---------- Items ---------- */
export const go = (route) => emit('go', route);
export const openArtist = (a, src) => a.id && go({ name: 'artist', id: a.id, src });
export function openItem(item) {
  if (item.type === 'song') return playSong(item);
  if (item.type === 'artist') return openArtist(item, item.src);
  if (item.type === 'mix') return go({ name: 'list', key: item.id });
  go({ name: 'collection', item: slim(item) });
}
export function subtitle(item) {
  if (item.type === 'artist') return item.followers ? `${t('artist')} • ${compact(item.followers)}` : item.subtitle || t('artist');
  if (item.type === 'song') return [artistLine(item), item.duration && time(item.duration)].filter(Boolean).join(' • ');
  if (item.subtitle && item.src === 'yt') return item.subtitle;
  return [t(item.type), artistLine(item), item.count != null && t('n_song', item.count)].filter(Boolean).join(' • ');
}
const badges = (item) => {
  const out = [];
  const sync = () => box.replaceChildren(...[item.explicit && h('b.explicit', { title: t('explicit') }, 'E'), isLiked(item) && icon('Filled.Favorite', 14), isDownloaded(item) && icon('Filled.DownloadDone', 14), downloading.has(item.id) && icon('Outlined.Download', 14)].filter(Boolean));
  const box = h('span.badges');
  if (item.type === 'song') bind(box, 'library', sync);
  sync();
  return out.concat(box);
};
function markCurrent(el, item) {
  const sync = () => {
    const is = current()?.id === item.id;
    el.classList.toggle('current', is);
    el.classList.toggle('playing', is && P.playing);
  };
  sync();
  return bind(el, 'player', sync);
}
export function row(item, { tap, menu, number, trailing, context } = {}) {
  const more = iconBtn('Default.MoreVert', t('more_options'), () => (menu || (() => itemMenu(item, context)))(), 'more');
  const el = h('div.row', { class: item.unavailable ? 'off' : '' }, number != null && h('span.num.body-m', {}, number), artwork(item, 'row-art', 120),
    h('div.row-text', {}, h('div.row-title.body-l', {}, h('span', {}, item.title), badges(item)), h('div.body-s.dim.ell', {}, item.rowNote || subtitle(item))), trailing, more);
  press(el, () => !item.unavailable && (tap || (() => openItem(item)))(), () => (menu || (() => itemMenu(item, context)))());
  keyable(el);
  return item.type === 'song' ? markCurrent(el, item) : el;
}
export function card(item, { tap, cls = '' } = {}) {
  const el = h('div.card', { class: `${cls} ${item.type}` }, h('div.card-art', {}, artwork(item, '', 300), item.type === 'song' && h('span.bars', {}, h('i'), h('i'), h('i'))),
    h('div.card-title.title-s', {}, item.title), h('div.card-sub', {}, subtitle(item)));
  press(el, tap || (() => openItem(item)), () => itemMenu(item));
  keyable(el);
  return item.type === 'song' ? markCurrent(el, item) : el;
}
export function sectionTitle(title, { label, onclick, action, actionIcon, actionLabel } = {}) {
  return h('div.section-title', {}, h(onclick ? 'button.section-link' : 'div.section-link', { onclick, type: onclick ? 'button' : null },
    h('span', {}, label && h('small.label-l', {}, label), h('span.headline-s.ell', {}, title)), onclick && icon('Filled.KeyboardArrowRight', 24)),
    action && h('button.pill-action', { type: 'button', 'aria-label': actionLabel, title: actionLabel, onclick: action }, icon(actionIcon, 20)));
}
export const carousel = (items, o) => h('div.carousel', {}, items.map((i) => card(i, o?.(i))));
export const songGrid = (items, tap) => h('div.song-grid', {}, items.map((i, n) => row(i, { tap: tap && (() => tap(i, n)) })));
export function chips(list, selected, pick) {
  return h('div.chips', { role: 'tablist' }, list.map(([id, label]) => h('button.chip', { type: 'button', role: 'tab', 'aria-selected': String(id === selected), class: id === selected ? 'on' : '', onclick: () => pick(id === selected ? null : id) }, label)));
}
/** Calls load() whenever the end of the list scrolls into view. */
export function sentinel(load) {
  const el = h('div.sentinel');
  let busy = false;
  const io = new IntersectionObserver(async ([e]) => {
    if (!e.isIntersecting || busy) return;
    busy = true;
    el.replaceChildren(spinner(40));
    try {
      if (!(await load())) return io.disconnect(), el.remove();
      el.replaceChildren();
    } catch {
      el.replaceChildren(button(t('try_again'), () => (io.unobserve(el), io.observe(el)), 'text'));
    }
    busy = false;
    io.unobserve(el);
    io.observe(el);
  }, { rootMargin: '500px' });
  io.observe(el);
  return el;
}

/* ---------- Playlists ---------- */
export const newPlaylist = (songs = [], then) =>
  prompt({ title: t('new_playlist'), label: t('playlist_name'), ok: t('create_playlist'), onok(name) {
    if (!name) throw new Error(t('error_playlist_name_empty'));
    const list = { id: 'local-' + Date.now().toString(36), type: 'playlist', src: 'local', title: name, songs: songs.map(slim), addedAt: Date.now() };
    lib.playlists = [list, ...lib.playlists];
    save('playlists');
    then?.(list);
  } });
export function addToPlaylist(songs) {
  const o = sheet([h('h2.sheet-title.title-l', {}, t('add_to_playlist')), button(t('new_playlist'), () => (o.close(), newPlaylist(songs, () => toast(t('added_songs_to_playlist', songs.length)))), 'tonal wide', 'Default.Add'),
    h('div.group.plain', {}, lib.playlists.map((p) => row(playlistItem(p), { tap() {
      const fresh = songs.filter((s) => !p.songs.some((x) => x.id === s.id));
      p.songs.push(...fresh.map(slim));
      save('playlists');
      o.close();
      toast(fresh.length ? t('added_songs_to_playlist', fresh.length) : t('song_already_in_playlist'));
    }, menu: () => {} })))], { label: t('add_to_playlist') });
}
export const playlistItem = (p) => ({ id: p.id, type: 'playlist', src: 'local', title: p.title, thumb: p.thumb, covers: [...new Set(p.songs.map((s) => s.thumb).filter(Boolean))], count: p.songs.length, addedAt: p.addedAt, artists: [] });

/* ---------- Menus ---------- */
export async function share(item) {
  const url = shareUrl(item);
  if (!url) return;
  if (navigator.share) return navigator.share({ title: item.title, text: [item.title, artistLine(item)].filter(Boolean).join(' - '), url }).catch(() => {});
  await navigator.clipboard.writeText(url);
  toast(t('copied'));
}
const quick = (ic, label, run, off) => h('button.quick', { type: 'button', onclick: run, disabled: !!off }, icon(ic, 24), h('span.label-m', {}, label));
export const menuRow = (ic, label, run, note) => h('button.menu-row', { type: 'button', onclick: run }, icon(ic, 24), h('span', {}, h('span.body-l', {}, label), note && h('span.body-s.dim', {}, note)));
const pinned = (item) => lib.pinned.some((p) => p.id === item.id);

export function itemMenu(item, context = {}) {
  const close = (run) => () => (o.close(), run());
  const song = item.type === 'song';
  const songsOf = async () => {
    if (song) return [item];
    if (item.src === 'local') return lib.playlists.find((p) => p.id === item.id)?.songs || [];
    try {
      const page = await collection(item);
      let { items, next } = page;
      for (let i = 0; next != null && i < 10; i++) {
        const more = await page.more(next);
        items = items.concat(more.items);
        next = more.next;
      }
      return items;
    } catch {
      toast(t('error_occurred'));
      return [];
    }
  };
  const withSongs = (run) => close(async () => {
    const list = await songsOf();
    if (list.length) run(list);
  });
  const likeIcon = () => (isLiked(item) ? 'Filled.Favorite' : 'Outlined.FavoriteBorder');
  const quicks = item.type === 'artist' ? [] : [
    quick('Outlined.PlaylistPlay', t('play_next'), withSongs((s) => (enqueue(s, true), toast(t('play_next'))))),
    quick('Outlined.QueueMusic', t('add_to_queue'), withSongs((s) => (enqueue(s), toast(t('add_to_queue'))))),
    quick('Outlined.PlaylistAdd', t('add_to_playlist'), withSongs(addToPlaylist)),
    !song && quick('Rounded.Shuffle', t('shuffle'), withSongs((s) => playSongs(s, 0, { shuffle: true, title: item.title }))),
    song && quick(likeIcon(), t(isLiked(item) ? 'unlike' : 'action_like'), close(() => toggleLike(item))),
  ];
  const rows = [
    song && menuRow('Outlined.Sensors', t('start_radio'), close(() => startRadio(item))),
    song && (isDownloaded(item) ? menuRow('Outlined.Delete', t('remove_download'), close(() => removeDownload(item.id))) : menuRow('Outlined.Download', t('action_download'), close(() => download(item)))),
    !song && item.type !== 'artist' && menuRow('Outlined.Download', t('action_download'), withSongs(async (s) => { for (const x of s) await download(x); })),
    !song && item.src !== 'local' && menuRow(isSaved(item) ? 'Filled.LibraryAddCheck' : 'Outlined.LibraryAdd', t(item.type === 'artist' ? (isSaved(item) ? 'subscribed' : 'subscribe') : isSaved(item) ? 'remove_from_library' : 'add_to_library'), close(() => toggleSaved(item))),
    menuRow(pinned(item) ? 'Filled.PushPin' : 'Outlined.PushPin', t(pinned(item) ? 'unpin_from_speed_dial' : 'pin_to_speed_dial'), close(() => {
      lib.pinned = pinned(item) ? without(lib.pinned, item.id) : [...lib.pinned, slim(item)];
      save('pinned');
    })),
    ...(item.artists || []).filter((a) => a.id && a.id !== context.artist).map((a) => menuRow('Outlined.Person', t('view_artist'), close(() => (emit('close-player'), openArtist(a, item.src))), a.name)),
    song && item.album?.id && menuRow('Outlined.Album', t('view_album'), close(() => (emit('close-player'), go({ name: 'collection', item: { id: item.album.id, type: 'album', src: item.src, title: item.album.name, artists: item.artists, thumb: item.thumb } }))), item.album.name),
    context.playlist && menuRow('Filled.Remove', t('remove_from_playlist'), close(() => {
      const list = lib.playlists.find((p) => p.id === context.playlist);
      list.songs = without(list.songs, item.id);
      save('playlists');
    })),
    context.remove && menuRow('Outlined.Delete', t('remove_from_queue'), close(context.remove)),
    song && item.src === 'sc' && menuRow('Outlined.Forum', t('sc_comments'), close(() => comments(item))),
    shareUrl(item) && menuRow('Outlined.Share', t('share'), close(() => share(item))),
    context.home && menuRow('Outlined.VisibilityOff', t('hide_from_home'), close(() => ((lib.hidden = [slim(item), ...lib.hidden]), save('hidden')))),
    item.artists?.[0]?.id && song && menuRow('Outlined.Block', t('block_artist'), close(() => ((lib.blocked = [{ ...item.artists[0], title: item.artists[0].name, type: 'artist', src: item.src }, ...lib.blocked]), save('blocked'))), item.artists[0].name),
    song && menuRow('Outlined.Info', t('song_details'), close(() => details(item))),
    item.src === 'local' && menuRow('Outlined.Edit', t('rename'), close(() => renamePlaylist(item.id))),
    item.src === 'local' && menuRow('Outlined.Delete', t('delete_playlist'), close(() => deletePlaylist(item.id))),
  ];
  const o = sheet([h('div.menu-head', {}, artwork(item, 'row-art', 120), h('div.row-text', {}, h('div.title-m.ell', {}, item.title), h('div.body-s.dim.ell', {}, subtitle(item)))), quicks.length > 0 && h('div.quicks', {}, quicks), h('div.group', {}, rows)], { label: item.title });
}
export const renamePlaylist = (id) => {
  const list = lib.playlists.find((p) => p.id === id);
  prompt({ title: t('rename_playlist'), label: t('playlist_name'), value: list.title, onok(name) {
    if (!name) throw new Error(t('error_playlist_name_empty'));
    list.title = name;
    save('playlists');
  } });
};
export const deletePlaylist = (id, then) => dialog({ title: t('delete_playlist'), body: t('action_cannot_be_undone'), ok: t('delete'), danger: true, onok() {
  lib.playlists = without(lib.playlists, id);
  save('playlists');
  then?.();
} });

const fact = (label, value) => value != null && value !== '' && h('div.fact', {}, h('span.label-m.dim', {}, label), h('span.body-m', {}, value));
export async function details(song) {
  const facts = h('div.facts', {}, fact(t('song'), song.title), fact(t('artist'), artistLine(song)), fact(t('album'), song.album?.name), fact(t('duration'), song.duration && time(song.duration)),
    fact(t('x_from'), { sc: 'SoundCloud', yt: 'YouTube Music', sp: 'Spotify', ad: t('bitchord_addons') }[song.src]), current()?.id === song.id && fact(t('audio_quality'), [P.source?.label, P.source?.kbps && P.source.kbps + ' kbps'].filter(Boolean).join(', ')));
  sheet([h('h2.sheet-title.title-l', {}, t('song_details')), facts], { label: t('song_details') });
  if (song.src !== 'sc') return;
  const d = await soundCloud.details(song.id).catch(() => null);
  if (d) facts.append(...[fact(t('statistics_plays_label'), d.plays && compact(d.plays)), fact(t('action_like'), d.likes && compact(d.likes)), fact(t('description'), d.description)].filter(Boolean));
}
export async function comments(song) {
  const list = h('div.comments', {}, spinner());
  sheet([h('h2.sheet-title.title-l', {}, t('sc_comments')), list], { label: t('sc_comments') });
  let next = null;
  const load = async () => {
    const page = await soundCloud.comments(song, next);
    next = page.next;
    end.before(...page.items.map((c) => h('div.comment', {}, artwork({ thumb: c.avatar, type: 'user' }, 'avatar', 120), h('div', {}, h('div.label-m.dim', {}, [c.author, c.position != null && time(c.position / 1000), c.date && new Date(c.date).toLocaleDateString()].filter(Boolean).join(' • ')), h('div.body-m', {}, c.body)))));
    return !!next;
  };
  const end = h('div');
  list.append(end);
  try {
    const more = await load();
    list.querySelector('.loader')?.remove();
    if (more) list.append(sentinel(async () => load()));
    if (list.children.length === 1) list.append(empty('Outlined.Forum', t('search_no_results')));
  } catch {
    list.replaceChildren(empty('Outlined.Error', t('error_occurred')));
  }
}
export function sleepTimer() {
  const out = h('div.display-s', {});
  const range = h('input', { type: 'range', min: '5', max: '120', step: '5', 'aria-label': t('sleep_timer') });
  range.value = 30;
  const sync = () => (out.textContent = t('minutes', range.value));
  range.addEventListener('input', sync);
  sync();
  const pick = (m, end) => () => (setSleep(m, end), o.close());
  const o = sheet([h('h2.sheet-title.title-l', {}, t('sleep_timer')), h('div.timer.no-drag', {}, out, range, h('div.btn-row', {}, button(t('sleep_timer_end_current_song'), pick(0, true), 'tonal'), P.sleep && button(t('sleep_timer_cancel'), pick(0), 'text'), button(t('ok'), () => pick(range.value)(), 'filled')))], { label: t('sleep_timer') });
}
export function tempo() {
  const out = h('div.display-s', {});
  const range = h('input', { type: 'range', min: '0.5', max: '2', step: '0.05', 'aria-label': t('playback_speed') });
  range.value = settings.playbackSpeed;
  const sync = () => (setSpeed(+range.value), (out.textContent = (+range.value).toFixed(2) + '×'));
  range.addEventListener('input', sync);
  sync();
  sheet([h('h2.sheet-title.title-l', {}, t('playback_speed')), h('div.timer.no-drag', {}, out, range, button(t('reset'), () => ((range.value = 1), sync()), 'tonal'))], { label: t('playback_speed') });
}
