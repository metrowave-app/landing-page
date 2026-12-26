/* MetroWave PWA - mini player, full player, queue and lyrics. GPL-3.0 */
import { h, icon, t, on, emit, settings, time, thumb, artistLine, isLiked } from './core.js';
import { P, current, toggle, next, previous, seek, clock, toggleShuffle, toggleRepeat, toggleLike, jump, removeAt, move } from './player.js';
import { lyrics } from './api.js';
import { iconBtn, button, artwork, itemMenu, menuRow, sheet, share, sleepTimer, tempo, comments, openArtist, addToPlaylist, spinner, empty, press, prompt, overlayOpen } from './ui.js';

let open = false;
let showLyrics = false;
let showQueue = false;
export const playerOpen = () => open;

/* ---------- Mini player ---------- */
const mini = {};
mini.art = h('div.mini-art');
mini.title = h('div.mini-title.ell');
mini.sub = h('div.mini-sub.ell');
mini.buttons = h('div.mini-buttons');
mini.progress = h('div.mini-progress', {}, h('i'));
mini.el = h('div.mini', { role: 'region', 'aria-label': t('now_playing') }, mini.art, h('div.mini-text', {}, mini.title, mini.sub), mini.buttons, mini.progress);
press(mini.el, () => openPlayer());
swipe(mini.el, () => true);

function swipe(el, enabled, target = el) {
  let x0 = null, y0 = 0, dx = 0;
  el.addEventListener('touchstart', (e) => ((x0 = enabled() ? e.touches[0].clientX : null), (y0 = e.touches[0].clientY), (dx = 0)), { passive: true });
  el.addEventListener('touchmove', (e) => {
    if (x0 == null) return;
    const x = e.touches[0].clientX - x0;
    if (!dx && Math.abs(e.touches[0].clientY - y0) > Math.abs(x)) return (x0 = null);
    dx = x;
    target.style.transition = 'none';
    target.style.translate = dx + 'px 0';
  }, { passive: true });
  el.addEventListener('touchend', () => {
    target.style.transition = '';
    target.style.translate = '';
    const limit = (80 * (173 - settings.swipeSensitivity)) / 100;
    if (x0 != null && dx < -limit) next();
    if (x0 != null && dx > limit) previous();
    x0 = null;
  });
}

/* ---------- Progress slider ---------- */
function slider() {
  const canvas = h('canvas');
  const input = h('input', { type: 'range', min: '0', max: '1000', step: '1', 'aria-label': t('cd_playback_position') });
  const left = h('span'), right = h('span');
  const el = h('div.progress.no-drag', {}, h('div.track', {}, canvas, input), h('div.times.label-m', {}, left, right));
  let drag = null, phase = 0, last = 0, amp = 0;
  input.addEventListener('input', () => (drag = input.value / 1000));
  input.addEventListener('change', () => (seek((input.value / 1000) * P.duration), (drag = null)));
  function draw(now) {
    if (!open) return;
    requestAnimationFrame(draw);
    if (now - last < 32) return;
    const dt = Math.min(100, now - last);
    last = now;
    const ratio = devicePixelRatio || 1, w = canvas.clientWidth, hh = canvas.clientHeight;
    if (!w) return;
    if (canvas.width !== Math.round(w * ratio)) (canvas.width = Math.round(w * ratio)), (canvas.height = Math.round(hh * ratio));
    const c = canvas.getContext('2d');
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, w, hh);
    const pos = drag != null ? drag * P.duration : clock();
    const f = P.duration ? Math.min(1, pos / P.duration) : 0;
    if (drag == null) input.value = f * 1000;
    input.setAttribute('aria-valuetext', `${time(pos)} / ${time(P.duration)}`);
    left.textContent = time(pos);
    right.textContent = time(P.duration);
    const css = getComputedStyle(el), color = css.getPropertyValue('--pc') || css.color;
    const s = settings.sliderTrackThicknessDp, y = hh / 2, wavy = settings.sliderStyle === 'WAVY';
    const moving = P.playing && !P.loading && drag == null && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    amp += ((wavy && P.playing && drag == null ? s / 2 : 0) - amp) * 0.18;
    if (moving) phase = (phase + dt / 1000) % 1;
    const wave = 10 * s, r = Math.max(8, s), head = r + f * (w - 2 * r);
    c.lineWidth = s;
    c.lineCap = c.lineJoin = 'round';
    c.strokeStyle = color;
    const from = head + r + 4 + s / 2;
    if (from < w - s / 2) {
      c.globalAlpha = 0.24;
      line(c, from, w - s / 2, y);
      const buffered = r + (P.buffered / (P.duration || 1)) * (w - 2 * r);
      if (buffered > from) (c.globalAlpha = 0.2), line(c, from, Math.min(buffered, w - s / 2), y);
      c.globalAlpha = 1;
      c.fillStyle = color;
      c.beginPath();
      c.arc(w - s / 2, y, Math.min(s, 4) / 2, 0, 7);
      c.fill();
    }
    c.globalAlpha = 1;
    if (head > s / 2) {
      c.beginPath();
      for (let x = s / 2; x <= head; x += 2) c.lineTo(x, y + Math.sin((x / wave + phase) * 2 * Math.PI) * amp);
      c.stroke();
    }
    c.fillStyle = color;
    c.beginPath();
    c.arc(head, y, r, 0, 7);
    c.fill();
  }
  const line = (c, a, b, y) => (c.beginPath(), c.moveTo(a, y), c.lineTo(b, y), c.stroke());
  return { el, start: () => requestAnimationFrame(draw) };
}

/* ---------- Full player ---------- */
const bar = slider();
const ui = {
  bg: h('div.player-bg'), art: h('div.player-art'), title: h('button.player-title.headline-s', { type: 'button' }), artist: h('div.player-artist'),
  like: h('button', { type: 'button' }), share: h('button', { type: 'button', 'aria-label': t('share'), onclick: () => share(current()) }, icon('Outlined.Share', 20)),
  prev: h('button.side', { type: 'button', 'aria-label': t('previous'), onclick: () => previous() }, icon('Rounded.SkipPrevious', 24)),
  play: h('button.main', { type: 'button', onclick: () => toggle() }), next: h('button.side', { type: 'button', 'aria-label': t('next'), onclick: () => next() }, icon('Rounded.SkipNext', 24)),
  lyrics: h('div.lyrics', { tabindex: '-1' }), line: h('div.active-line.title-m'), stage: h('div.stage'), mode: h('div.mode'), error: h('div.player-error.body-m', { role: 'alert' }),
};
const group = {
  queue: h('button', { type: 'button', 'aria-label': t('queue'), onclick: () => setView(false, true) }, icon('Outlined.QueueMusic', 20)),
  sleep: h('button', { type: 'button', 'aria-label': t('sleep_timer'), onclick: sleepTimer }),
  shuffle: h('button', { type: 'button', 'aria-label': t('shuffle'), onclick: toggleShuffle }, icon('Rounded.Shuffle', 20)),
  lyrics: h('button', { type: 'button', 'aria-label': t('lyrics'), onclick: () => setView(!showLyrics) }, icon('Default.Lyrics', 20)),
  repeat: h('button', { type: 'button', onclick: toggleRepeat }),
};
const small = h('div.small-art');
const full = h('section.player', { 'aria-label': t('now_playing'), 'aria-hidden': 'true', inert: true }, ui.bg, h('div.player-in', {},
  h('div.player-top', {}, iconBtn('Outlined.KeyboardArrowDown', t('collapse'), () => closePlayer(), 'round'), ui.mode, h('span.source.label-m')),
  h('div.player-main', {}, ui.stage), h('div.player-controls', {}, ui.line,
    h('div.player-head', {}, small, h('div.player-names', {}, ui.title, ui.artist), h('div.like-share', {}, ui.like, ui.share)), ui.error,
    bar.el, h('div.primary', {}, ui.prev, ui.play, ui.next),
    h('div.bottom-controls', {}, h('div.connected', {}, Object.values(group)), iconBtn('Default.MoreVert', t('more_options'), playerMenu, 'round soft')))));
ui.stage.append(ui.art, ui.lyrics);
swipe(ui.art, () => settings.swipeThumbnail);
ui.like.addEventListener('click', () => toggleLike(current()));
ui.title.addEventListener('click', () => current()?.album?.id && (closePlayer(), emit('go', { name: 'collection', item: { ...current().album, title: current().album.name, type: 'album', src: current().src, artists: current().artists, thumb: current().thumb } })));
let tapAt = 0;
ui.art.addEventListener('click', (e) => {
  const now = Date.now();
  if (now - tapAt < 320) {
    const r = ui.art.getBoundingClientRect(), side = (e.clientX - r.left) / r.width;
    if (side < 0.4) seek(clock() - settings.seekDurationSeconds);
    if (side > 0.6) seek(clock() + settings.seekDurationSeconds);
    tapAt = 0;
  } else tapAt = now;
});
{
  // Pull the player down to collapse it.
  let y0 = null, dy = 0;
  full.addEventListener('touchstart', (e) => ((y0 = e.target.closest('.no-drag, .lyrics, .queue, .art-swipe') ? null : e.touches[0].clientY), (dy = 0)), { passive: true });
  full.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    if (dy > 6) (full.style.transition = 'none'), (full.style.transform = `translateY(${dy}px)`), placeVideo();
  }, { passive: true });
  full.addEventListener('touchend', () => {
    full.style.transition = full.style.transform = '';
    if (y0 != null && dy > 120) closePlayer();
    y0 = null;
  });
}

export function openPlayer() {
  if (!current() || open) return;
  open = true;
  full.classList.add('open');
  full.inert = false;
  full.setAttribute('aria-hidden', 'false');
  document.body.classList.add('player-open');
  bar.start();
  loop();
  sync();
}
export function closePlayer() {
  if (!open) return false;
  if (showQueue) return setView(false, false), true;
  open = false;
  full.classList.remove('open');
  full.inert = true;
  full.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('player-open');
  placeVideo();
  return true;
}
on('open-player', openPlayer);
on('close-player', () => ((showQueue = false), queueEl.classList.remove('open'), closePlayer()));

function setView(lyricsOn, queueOn = false) {
  showLyrics = lyricsOn;
  showQueue = queueOn;
  queueEl.classList.toggle('open', queueOn);
  queueEl.inert = !queueOn;
  if (queueOn) renderQueue();
  sync();
  if (lyricsOn) loadLyrics();
}

/* ---------- Video surface of YouTube's player ---------- */
const host = document.getElementById('yt-host');
function placeVideo() {
  const active = P.engine === 'yt' && !!current();
  host.classList.toggle('on', active);
  full.classList.toggle('video-on', active);
  host.classList.toggle('docked', active && !(open && !showLyrics && !showQueue));
  if (!active || host.classList.contains('docked')) return (host.style.cssText = '');
  const r = ui.art.getBoundingClientRect(), z = parseFloat(document.documentElement.style.zoom) || 1;
  const width = r.width, height = Math.min(r.height, Math.max(200, (width * 9) / 16));
  host.style.cssText = `left:${r.left / z}px;top:${(r.top + (r.height - height) / 2) / z}px;width:${width / z}px;height:${height / z}px`;
}
addEventListener('resize', placeVideo);
host.addEventListener('click', () => host.classList.contains('docked') && openPlayer());

/* ---------- Rendering ---------- */
let shownId = null;
export function sync() {
  const song = current();
  document.body.classList.toggle('has-song', !!song);
  if (!song) {
    shownId = null;
    showQueue = showLyrics = false;
    queueEl.classList.remove('open');
    closePlayer();
    return placeVideo();
  }
  if (shownId !== song.id) {
    shownId = song.id;
    mini.art.replaceChildren(artwork(song, '', 120));
    mini.title.textContent = ui.title.textContent = song.title;
    mini.sub.textContent = artistLine(song);
    ui.art.replaceChildren(artwork({ ...song, type: 'song' }, 'big', 544));
    small.replaceChildren(artwork(song, 'row-art', 120));
    ui.artist.replaceChildren(...song.artists.flatMap((a, i) => [i ? ', ' : '', h('button', { type: 'button', disabled: !a.id, onclick: () => (closePlayer(), openArtist(a, song.src)) }, a.name)]));
    ui.bg.replaceChildren(song.thumb ? h('img', { src: thumb(song.thumb, 300), alt: '', referrerpolicy: 'no-referrer' }) : '');
    lineData = null;
    ui.line.textContent = '';
    if (showLyrics || settings.showLyricsOnPlayer) loadLyrics();
  }
  const liked = isLiked(song);
  const play = icon(P.playing ? 'Rounded.Pause' : 'Rounded.PlayArrow', 28);
  const label = t(P.playing ? 'pause' : 'play');
  mini.el.classList.toggle('playing', P.playing);
  mini.el.classList.toggle('cookie', settings.expressiveMiniPlayerCookieArtwork);
  mini.el.classList.toggle('spin', settings.expressiveMiniPlayerShapeMotion && P.playing);
  mini.el.classList.toggle('modern', settings.miniPlayerType === 'MODERN');
  mini.progress.hidden = !(settings.miniPlayerType === 'MODERN' || settings.showExpressiveMiniPlayerProgress);
  mini.art.classList.toggle('loading', P.loading);
  const s = settings, wide = s.miniPlayerType === 'EXPRESSIVE';
  mini.buttons.replaceChildren(...[
    wide && s.showExpressiveMiniPlayerPreviousButton && iconBtn('Rounded.SkipPrevious', t('previous'), previous, 'mini-btn'),
    (!wide || s.showExpressiveMiniPlayerPlayPauseButton) && iconBtn(P.playing ? 'Rounded.Pause' : 'Rounded.PlayArrow', label, toggle, 'mini-btn main'),
    (!wide || s.showExpressiveMiniPlayerNextButton) && iconBtn('Rounded.SkipNext', t('next'), next, 'mini-btn'),
    wide && s.showExpressiveMiniPlayerPlaylistButton && iconBtn('Outlined.PlaylistAdd', t('add_to_playlist'), () => addToPlaylist([song]), 'mini-btn'),
    (!wide || s.showExpressiveMiniPlayerLikeButton) && iconBtn(liked ? 'Filled.Favorite' : 'Outlined.FavoriteBorder', t(liked ? 'unlike' : 'action_like'), () => toggleLike(song), 'mini-btn'),
  ].filter(Boolean));

  full.dataset.bg = settings.playerBackgroundStyle;
  full.classList.toggle('lyrics-on', showLyrics);
  ui.play.replaceChildren(P.loading ? spinner(28) : play, h('span.title-l', {}, label));
  ui.play.setAttribute('aria-label', label);
  ui.play.classList.toggle('paused', !P.playing && !settings.useRoundedRectPlayButton);
  ui.like.replaceChildren(icon(liked ? 'Filled.Favorite' : 'Outlined.FavoriteBorder', 20));
  ui.like.setAttribute('aria-label', t(liked ? 'unlike' : 'action_like'));
  ui.like.classList.toggle('on', liked);
  ui.error.textContent = P.error || '';
  full.querySelector('.source').textContent = P.source?.label || '';
  const toggles = { shuffle: P.shuffle, lyrics: showLyrics, repeat: P.repeat > 0, sleep: !!P.sleep };
  for (const [k, v] of Object.entries(toggles)) group[k].classList.toggle('on', v), group[k].setAttribute('aria-pressed', String(v));
  group.repeat.replaceChildren(icon(P.repeat === 1 ? 'Rounded.RepeatOne' : 'Rounded.Repeat', 20));
  group.repeat.setAttribute('aria-label', t(['repeat_mode_off', 'repeat_mode_one', 'repeat_mode_all'][P.repeat]));
  syncSleep();
  syncMode(song);
  placeVideo();
}
function syncSleep() {
  const rest = P.sleep?.until ? Math.max(0, (P.sleep.until - Date.now()) / 1000) : null;
  group.sleep.replaceChildren(rest != null ? h('span.label-m', {}, time(rest)) : icon('Default.Bedtime', 20));
}
let videoShown = null;
function syncMode(song) {
  const can = settings.showPlayerVideoButton && song.src === 'yt' && !settings.hideVideoSongs;
  if (!can) return (videoShown = null), ui.mode.replaceChildren();
  const video = P.engine === 'yt';
  if (videoShown === song.id + video) return;
  videoShown = song.id + video;
  const set = (on) => emit('video-mode', on);
  ui.mode.replaceChildren(h('div.connected', {}, h('button', { type: 'button', class: video ? '' : 'solid', 'aria-label': t('song'), 'aria-pressed': String(!video), onclick: () => video && set(false) }, icon(video ? 'Outlined.Headphones' : 'Filled.Headphones', 20)),
    h('button', { type: 'button', class: video ? 'solid' : '', 'aria-label': t('video'), 'aria-pressed': String(video), onclick: () => !video && set(true) }, icon(video ? 'Filled.SmartDisplay' : 'Outlined.SmartDisplay', 20))));
}
on('player', sync);
on('track', sync);
on('library', () => current() && sync());
on('setting', () => current() && sync());
on('time', () => {
  if (P.sleep) syncSleep();
  if (!mini.progress.hidden) mini.progress.firstChild.style.width = (P.duration ? (P.position / P.duration) * 100 : 0) + '%';
});

function playerMenu() {
  const song = current();
  const o = sheet([h('div.menu-head', {}, artwork(song, 'row-art', 120), h('div.row-text', {}, h('div.title-m.ell', {}, song.title), h('div.body-s.dim.ell', {}, artistLine(song)))),
    h('div.group', {}, menuRow('Outlined.Tune', t('playback_speed'), () => (o.close(), tempo()), settings.playbackSpeed + '×'),
      menuRow('Default.Bedtime', t('sleep_timer'), () => (o.close(), sleepTimer())),
      song.src === 'sc' && menuRow('Outlined.Forum', t('sc_comments'), () => (o.close(), comments(song))),
      menuRow('Default.MoreHoriz', t('more_options'), () => (o.close(), itemMenu(song))))], { label: t('more_options') });
}

/* ---------- Lyrics ---------- */
let lineData = null;
let lineEls = [];
let activeLine = -1;
let userScroll = 0;
async function loadLyrics() {
  const song = current();
  if (lineData?.id === song.id) return;
  ui.lyrics.replaceChildren(spinner());
  lineEls = [];
  let data;
  try {
    data = await lyrics(song);
  } catch {
    if (current()?.id !== song.id) return;
    return ui.lyrics.replaceChildren(empty('Outlined.Error', t('error_occurred'), null, button(t('try_again'), loadLyrics, 'tonal')));
  }
  if (current()?.id !== song.id) return;
  if (!data) return ui.lyrics.replaceChildren(empty('Default.Lyrics', t('lyrics_not_found')));
  lineData = { id: song.id, ...data };
  activeLine = -1;
  lineEls = data.lines.map((l) => {
    const el = h('p.line', { class: data.synced ? 'synced' : '', dir: 'auto' }, l.words ? l.words.map((w) => h('span.lw', { 'data-t': w.text }, w.text)) : l.text || '♪');
    if (data.synced && settings.lyricsClickToSeek) el.addEventListener('click', () => ((userScroll = 0), seek(l.at - offset() / 1000)));
    return el;
  });
  ui.lyrics.style.setProperty('--size', settings.lyricsTextSize + 'px');
  ui.lyrics.style.setProperty('--lh', settings.lyricsLineSpacing);
  ui.lyrics.style.textAlign = { LEFT: 'start', CENTER: 'center', RIGHT: 'end' }[settings.lyricsTextPosition];
  ui.lyrics.replaceChildren(!data.synced && h('p.label-m.lyrics-note', {}, t('x_lyrics_plain')) || '', ...lineEls, h('div.lyrics-foot', {}, h('span.label-m', {}, t('lyrics_provided_by', data.provider)), data.synced && h('button.btn.text', { type: 'button', onclick: editOffset }, `${offset() > 0 ? '+' : ''}${offset()} ms`)));
  ui.lyrics.scrollTop = 0;
}
const offset = () => settings.lyricsOffsets[current()?.id] || 0;
const editOffset = () => prompt({ title: t('lyrics_offset'), label: 'ms', value: String(offset()), type: 'number', onok(v) {
  settings.lyricsOffsets = { ...settings.lyricsOffsets, [current().id]: Math.max(-10000, Math.min(10000, Math.round(+v) || 0)) };
  lineData = null;
  loadLyrics();
} });
['wheel', 'touchmove'].forEach((e) => ui.lyrics.addEventListener(e, () => (userScroll = Date.now()), { passive: true }));
on('setting', (k) => /^lyrics|^preferWord/.test(k) && k !== 'lyricsOffsets' && ((lineData = null), showLyrics && open && loadLyrics()));

function loop() {
  if (!open) return;
  requestAnimationFrame(loop);
  if (P.engine === 'yt') placeVideo();
  if (!lineData?.synced || lineData.id !== current()?.id || (!showLyrics && !settings.showLyricsOnPlayer)) return;
  const now = clock() + offset() / 1000 + 0.05;
  const lines = lineData.lines;
  let i = -1;
  while (i + 1 < lines.length && lines[i + 1].at <= now) i++;
  if (i !== activeLine) {
    lineEls[activeLine]?.classList.remove('active');
    activeLine = i;
    ui.line.textContent = settings.showLyricsOnPlayer && !showLyrics ? lines[i]?.text || '' : '';
    const el = lineEls[i];
    lineEls.forEach((x, n) => x.classList.toggle('past', n < i));
    if (el) {
      el.classList.add('active');
      if (settings.lyricsAutoScroll && Date.now() - userScroll > 3500) ui.lyrics.scrollTo({ top: el.offsetTop - ui.lyrics.clientHeight * 0.34, behavior: 'smooth' });
    }
  }
  const words = lines[i]?.words;
  if (words && showLyrics) {
    [...lineEls[i].children].forEach((el, n) => {
      const end = words[n].end ?? words[n + 1]?.at ?? lines[i + 1]?.at ?? words[n].at + 0.6;
      el.style.setProperty('--p', Math.max(0, Math.min(1, (now - words[n].at) / Math.max(0.05, end - words[n].at))) * 100 + '%');
    });
  }
}

/* ---------- Queue ---------- */
const queueList = h('div.queue-list');
const queueEl = h('section.queue', { 'aria-label': t('queue'), inert: true }, h('div.queue-top', {}, iconBtn('Outlined.KeyboardArrowDown', t('collapse'), () => setView(showLyrics, false)), h('div.queue-head', {}, h('h2.headline-s', {}, t('up_next')), h('div.label-m.dim'))), queueList);
full.append(queueEl);
function renderQueue() {
  if (!showQueue) return;
  queueEl.querySelector('h2').textContent = P.title || t('up_next');
  const total = P.queue.reduce((a, s) => a + (s.duration || 0), 0);
  queueEl.querySelector('.label-m').textContent = `${t('n_song', P.queue.length)} • ${time(total)}`;
  queueList.replaceChildren(...P.queue.flatMap((song, i) => {
    const el = h('div.row.q', { 'data-i': i, class: i === P.index ? 'current' : i < P.index ? 'played' : '' }, artwork(song, 'row-art', 120), h('div.row-text', {}, h('div.title-m.ell', {}, song.title), h('div.body-m.dim.ell', {}, [artistLine(song), song.duration && time(song.duration)].filter(Boolean).join(' • '))),
      iconBtn('Rounded.MoreVert', t('more_options'), () => itemMenu(song, i === P.index ? {} : { remove: () => removeAt(i) }), 'more'), h('button.icon-btn.drag.no-drag', { type: 'button', 'aria-label': t('playlist_reorder') }, icon('Default.DragHandle', 22)));
    press(el, () => jump(i), () => itemMenu(song, i === P.index ? {} : { remove: () => removeAt(i) }));
    return i === P.suggestedFrom ? [h('h3.queue-section.title-s', {}, t('suggested_tracks')), el] : [el];
  }));
  queueList.querySelector('.current')?.scrollIntoView({ block: 'center' });
}
queueList.addEventListener('pointerdown', (e) => {
  const grip = e.target.closest('.drag');
  if (!grip) return;
  e.preventDefault();
  const el = grip.closest('.row'), from = +el.dataset.i, y0 = e.clientY;
  let to = from;
  el.classList.add('dragging');
  grip.setPointerCapture(e.pointerId);
  const moveBy = (m) => {
    el.style.transform = `translateY(${m.clientY - y0}px)`;
    const over = [...queueList.querySelectorAll('.row')].find((r) => r !== el && m.clientY > r.getBoundingClientRect().top && m.clientY < r.getBoundingClientRect().bottom);
    if (over) to = +over.dataset.i;
  };
  const up = () => {
    grip.removeEventListener('pointermove', moveBy);
    if (to !== from) move(from, to);
    else renderQueue();
  };
  grip.addEventListener('pointermove', moveBy);
  grip.addEventListener('pointerup', up, { once: true });
  grip.addEventListener('pointercancel', renderQueue, { once: true });
});
queueList.addEventListener('keydown', (e) => {
  const grip = e.target.closest('.drag');
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
  if (!grip || !step) return;
  e.preventDefault();
  const from = +grip.closest('.row').dataset.i, to = from + step;
  if (to < 0 || to >= P.queue.length) return;
  move(from, to);
  queueList.querySelector(`[data-i="${to}"] .drag`)?.focus();
});
on('queue', renderQueue);
on('track', renderQueue);

export function mountPlayer() {
  document.getElementById('mini-slot').append(mini.el);
  document.body.append(full);
  addEventListener('keydown', (e) => {
    if (e.target.closest('input, textarea, button, [role=button]') && e.key !== 'Escape') return;
    if (e.key === ' ' && current()) (e.preventDefault(), toggle());
    if (e.key === 'ArrowRight' && e.altKey) next();
    if (e.key === 'Escape' && !overlayOpen()) closePlayer();
  });
  sync();
}
