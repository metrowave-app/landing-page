/* MetroWave PWA - playback, queue, downloads, listening history. GPL-3.0 */
import { settings, lib, save, emit, on, audioStore, artistLine, thumb, t, isIos, slim, isLiked, isDownloaded, without, themeFromArtwork } from './core.js';
import { API } from './config.js';
import { soundCloud, youTube, addons, findRecording, scAccount, listenBrainz, visible, deadline } from './api.js';

export const P = {
  queue: [], index: -1, title: null, playing: false, loading: false, error: null, position: 0, duration: 0, buffered: 0,
  shuffle: false, repeat: 0, engine: 'audio', source: null, sleep: null, suggestedFrom: Infinity,
};
export const current = () => P.queue[P.index] || null;
const change = () => emit('player');

/* ---------- Audio element ---------- */
const audio = new Audio();
audio.preload = 'auto';
audio.setAttribute('playsinline', '');
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
let armed = false;
/** iOS only lets a media element start later on its own if a tap has started it once. */
addEventListener('pointerup', () => {
  if (armed || audio.src) return;
  armed = true;
  audio.src = SILENCE;
  audio.play().catch(() => {});
}, { once: true });

let hls = null;
let objectUrl = null;
let ticket = 0;
let retried = false;
let ready = null;

const mediaProxy = (url) => (/(sndcdn\.com|soundcloud\.cloud)$/.test(new URL(url, location.href).host) ? API + '/api/media?u=' + encodeURIComponent(url) : url);
const nativeHls = () => audio.canPlayType('application/vnd.apple.mpegurl') !== '';
let hlsLib = null;
const loadHls = () =>
  (hlsLib ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/hls.js';
    s.onload = () => resolve(window.Hls);
    s.onerror = reject;
    document.head.append(s);
  }));
if (!nativeHls()) loadHls().catch(() => (hlsLib = null));

function release() {
  hls?.destroy();
  hls = null;
  if (objectUrl) URL.revokeObjectURL(objectUrl);
  objectUrl = null;
}
async function attach(stream, my) {
  release();
  if (stream.kind === 'hls' && (isIos || !(await loadHls().then((H) => H.isSupported()).catch(() => false)))) {
    audio.src = stream.url;
  } else if (stream.kind === 'hls') {
    if (my !== ticket) return;
    const H = window.Hls;
    const start = (viaRelay) => {
      hls = new H({ maxBufferLength: 60, ...(viaRelay ? { xhrSetup: (xhr, url) => xhr.open('GET', mediaProxy(url), true) } : {}) });
      hls.on(H.Events.ERROR, (_, e) => {
        if (!e.fatal || my !== ticket) return;
        hls.destroy();
        if (viaRelay) fail(new Error('hls'));
        else {
          start(true);
          audio.play().catch(() => {});
        }
      });
      hls.loadSource(stream.url);
      hls.attachMedia(audio);
    };
    start(false);
  } else {
    if (stream.blob) objectUrl = URL.createObjectURL(stream.blob);
    audio.src = objectUrl || stream.url;
  }
}
function applyRate() {
  audio.preservesPitch = audio.webkitPreservesPitch = !settings.varispeed;
  audio.defaultPlaybackRate = audio.playbackRate = settings.playbackSpeed;
  if (P.engine === 'yt') frame?.setPlaybackRate?.(settings.playbackSpeed);
}

/* ---------- YouTube: official embedded player ---------- */
let frame = null;
let frameReady = null;
function loadFrame() {
  return (frameReady ||= new Promise((resolve, reject) => {
    const fallback = setTimeout(() => ((frameReady = null), reject(new Error('youtube'))), 12000);
    window.onYouTubeIframeAPIReady = () => {
      frame = new window.YT.Player('yt-frame', {
        width: '100%', height: '100%', playerVars: { playsinline: 1, controls: 0, rel: 0, origin: location.origin },
        events: {
          onReady: () => (clearTimeout(fallback), resolve(frame)),
          onStateChange: ({ data }) => {
            if (P.engine !== 'yt') return;
            if (data === 0) ended();
            P.playing = data === 1 || data === 3;
            P.loading = data === 3 || data === -1;
            if (data === 1) started();
            change();
          },
          onError: () => P.engine === 'yt' && fail(new Error('youtube')),
        },
      });
    };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.onerror = () => ((frameReady = null), clearTimeout(fallback), reject(new Error('youtube')));
    document.head.append(s);
  }));
}
export const wantsVideo = () => P.engine === 'yt' && !!current();

/* ---------- Source selection, in the app's order ---------- */
async function resolve(song, opts = {}) {
  const saved = await audioStore.get(song.id).catch(() => null);
  if (saved) return { kind: 'audio', blob: saved, label: t('filter_downloaded'), at: Date.now() };
  if (song.src === 'ad') {
    const hit = await addons.stream(song);
    if (!hit) throw new Error('addon');
    return hit;
  }
  if (song.src === 'sc') {
    const extra = await addons.stream(song);
    if (extra && !opts.refresh) return extra;
    try {
      return await soundCloud.stream(song.id, opts);
    } catch (error) {
      // Region-locked or preview-only: play the same recording from the other catalogue.
      const match = error.restricted || error.message === 'stream' ? await findRecording(song, 'yt').catch(() => null) : null;
      if (match) return { kind: 'yt', id: match.id, label: 'YouTube Music', at: Date.now() };
      throw error;
    }
  }
  const viaSoundCloud = async () => {
    const match = await deadline(findRecording(song, 'sc'), 7000).catch(() => null);
    return match ? soundCloud.stream(match.id, opts).catch(() => null) : null;
  };
  if (song.src === 'yt') {
    const hit = settings.matchYouTubeOnSoundCloud && !song.forceVideo ? await viaSoundCloud() : null;
    return hit || { kind: 'yt', id: song.id, label: 'YouTube Music', at: Date.now() };
  }
  const hit = await viaSoundCloud();
  if (hit) return hit;
  const match = await findRecording(song, 'yt').catch(() => null);
  if (!match) throw new Error(t('x_no_match'));
  return { kind: 'yt', id: match.id, label: 'YouTube Music', at: Date.now() };
}

/* ---------- Transport ---------- */
async function load({ play = true, position = 0, refresh = false, excluded } = {}) {
  const song = current();
  if (!song) return;
  const my = ++ticket;
  if (!refresh) {
    commitListen();
    retried = false;
    P.source = null;
    listen = { song, at: Date.now(), ms: 0, logged: false, scrobbled: false };
    themeFromArtwork(song.thumb);
    mediaMetadata(song);
  }
  Object.assign(P, { loading: true, error: null, position, duration: song.duration || 0, buffered: 0, playing: play });
  change();
  emit('track');
  persist();
  let stream = ready?.id === song.id && Date.now() - ready.stream.at < 90000 && !refresh ? ready.stream : null;
  ready = null;
  try {
    if (!stream) {
      if (P.engine === 'audio' && !audio.paused) audio.pause();
      stream = await resolve(song, { refresh, excluded });
    }
    if (my !== ticket) return;
    P.source = stream;
    if (stream.kind === 'yt') {
      P.engine = 'yt';
      release();
      audio.pause();
      audio.removeAttribute('src');
      change();
      const f = await loadFrame();
      if (my !== ticket) return;
      f[P.playing ? 'loadVideoById' : 'cueVideoById']({ videoId: stream.id, startSeconds: position });
      if (!P.playing) P.loading = false;
      applyRate();
      change();
    } else {
      if (P.engine === 'yt') frame?.stopVideo?.();
      P.engine = 'audio';
      const attached = attach(stream, my);
      if (stream.kind === 'hls') await attached;
      if (my !== ticket) return;
      applyRate();
      if (position) audio.addEventListener('loadedmetadata', () => my === ticket && (audio.currentTime = position), { once: true });
      if (P.playing) await audio.play();
      else P.loading = false;
      change();
    }
  } catch (error) {
    if (my !== ticket || error.name === 'AbortError') return;
    if (error.name === 'NotAllowedError') {
      Object.assign(P, { playing: false, loading: false });
      return change();
    }
    fail(error);
  }
}
let failures = 0;
function fail(error) {
  const song = current();
  if (!song) return;
  if (!retried && P.source && P.source.kind !== 'yt' && navigator.onLine) {
    retried = true;
    const excluded = new Set(error.message === 'media' && P.source.profile ? [P.source.profile] : []);
    load({ position: P.position, refresh: true, excluded, play: P.playing });
    return;
  }
  Object.assign(P, { playing: false, loading: false, error: t(navigator.onLine ? 'playback_error_no_playable_stream' : 'x_offline_shell') });
  change();
  emit('toast', P.error);
  if (settings.autoSkipNextOnError && ++failures < 4 && P.index < P.queue.length - 1) next();
}
function started() {
  failures = 0;
  const song = current();
  if (listen && !listen.announced) {
    listen.announced = true;
    listenBrainz.submit(song);
    extend();
  }
}
audio.addEventListener('playing', () => P.engine === 'audio' && (Object.assign(P, { playing: true, loading: false, error: null }), started(), change()));
audio.addEventListener('waiting', () => P.engine === 'audio' && current() && ((P.loading = true), change()));
audio.addEventListener('pause', () => P.engine === 'audio' && !audio.ended && !P.loading && P.playing && ((P.playing = false), change(), persist()));
audio.addEventListener('ended', () => P.engine === 'audio' && current() && ended());
audio.addEventListener('error', () => P.engine === 'audio' && current() && P.source && audio.src && audio.src !== SILENCE && !hls && fail(new Error('media')));
audio.addEventListener('timeupdate', () => P.engine === 'audio' && tick());
setInterval(() => P.engine === 'yt' && P.playing && tick(), 250);

let lastTick = 0;
function tick() {
  const song = current();
  if (!song) return;
  if (P.engine === 'audio') {
    if (audio.readyState < 1) return;
    P.position = audio.currentTime;
    if (Number.isFinite(audio.duration) && audio.duration > 0) P.duration = audio.duration;
    P.buffered = audio.buffered.length ? audio.buffered.end(audio.buffered.length - 1) : 0;
  } else {
    P.position = frame?.getCurrentTime?.() || 0;
    P.duration = frame?.getDuration?.() || P.duration;
    P.buffered = (frame?.getVideoLoadedFraction?.() || 0) * P.duration;
  }
  const now = Date.now();
  if (P.playing && listen) listen.ms += Math.min(1500, now - lastTick);
  lastTick = now;
  countListen();
  if (P.duration && P.duration - P.position < 35) prepareNext();
  if (P.sleep?.until && now >= P.sleep.until) endSleep();
  emit('time');
  positionState();
}
let preparing = null;
async function prepareNext() {
  const song = P.repeat === 1 ? null : P.queue[P.index + 1] || (P.repeat === 2 ? P.queue[0] : null);
  if (!song || ready?.id === song.id || preparing === song.id) return;
  preparing = song.id;
  try {
    const stream = await resolve(song);
    ready = { id: song.id, stream };
  } catch {}
  preparing = null;
}
function ended() {
  if (P.sleep?.afterSong) return endSleep();
  if (P.repeat === 1) {
    seek(0);
    return P.engine === 'yt' ? frame.playVideo() : audio.play();
  }
  if (P.index < P.queue.length - 1) P.index++;
  else if (P.repeat === 2) P.index = 0;
  else {
    P.playing = false;
    return change();
  }
  load();
}

export function toggle() {
  if (!current()) return;
  P.playing || (P.loading && P.engine === 'audio' && !audio.paused) ? pause() : resume();
}
export function pause() {
  P.playing = P.loading = false;
  P.engine === 'yt' ? frame?.pauseVideo?.() : audio.pause();
  change();
  persist();
}
export function resume() {
  const stale = P.engine === 'audio' && P.source && !P.source.blob && audio.paused && Date.now() - (P.source.at || 0) > 900000;
  if (!P.source || P.error || stale) return load({ position: P.position, refresh: !!stale });
  P.playing = true;
  if (P.engine === 'yt') frame?.playVideo?.();
  else audio.play().catch(() => load({ position: P.position }));
  change();
}
export function next() {
  if (P.index < P.queue.length - 1) P.index++;
  else if (P.repeat === 2 && P.queue.length) P.index = 0;
  else return;
  load({ play: P.playing || !settings.keepPausedOnSongChange });
}
export function previous() {
  if (P.position > 3 || P.index === 0) return seek(0);
  if (P.index > 0) P.index--;
  load({ play: P.playing || !settings.keepPausedOnSongChange });
}
export function seek(seconds) {
  P.position = Math.max(0, Math.min(seconds, P.duration || seconds));
  if (P.engine === 'yt') frame?.seekTo?.(P.position, true);
  else if (audio.readyState) audio.currentTime = P.position;
  emit('time');
  positionState();
}
/** Reads the clock directly, so lyrics and the progress bar do not wait for the next event. */
export const clock = () => (P.engine === 'yt' ? frame?.getCurrentTime?.() || P.position : audio.readyState ? audio.currentTime : P.position);
export const setSpeed = (v) => ((settings.playbackSpeed = v), applyRate());
export const setVolume = (v) => ((settings.volume = v), (audio.volume = v), frame?.setVolume?.(v * 100));
if (!isIos) audio.volume = settings.volume;
on('setting:varispeed', applyRate);

/* ---------- Queue ---------- */
const shuffled = (list) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
let order = null;
export function playSongs(songs, start = 0, { title = null, shuffle = false } = {}) {
  let list = songs.filter((s) => !s.unavailable);
  if (!list.length) return emit('toast', t('playback_error_no_playable_stream'));
  let index = Math.max(0, list.findIndex((s) => s.id === songs[start]?.id));
  if (shuffle) {
    list = shuffled(list);
    index = 0;
    order = null;
    P.shuffle = false;
  } else if (P.shuffle) {
    order = list;
    list = [list[index], ...shuffled(list.filter((_, i) => i !== index))];
    index = 0;
  }
  Object.assign(P, { queue: list.map(slim), index, title, suggestedFrom: Infinity });
  load();
  emit('queue');
}
/** Plays one song and continues with its radio, like tapping a song in the app. */
export function playSong(song, { title = null } = {}) {
  if (song.id === current()?.id) return P.playing ? emit('open-player') : resume();
  playSongs([song], 0, { title });
}
export async function startRadio(song) {
  playSongs([song], 0, { title: t('start_radio') });
}
async function related(song) {
  if (song.src === 'sc') return soundCloud.related(song);
  if (song.src === 'yt') return (await youTube.watch(song.id)).items;
  const match = await findRecording(song, 'sc');
  return match ? soundCloud.related(match) : [];
}
export { related };
let extending = false;
async function extend() {
  if (!settings.autoLoadMore || extending || P.repeat === 2 || P.index < P.queue.length - 2) return;
  extending = true;
  const seed = P.queue.at(-1);
  try {
    const have = new Set(P.queue.map((s) => s.id));
    const more = visible(await related(seed)).filter((s) => !have.has(s.id) && !s.unavailable).slice(0, 25);
    if (P.queue.at(-1) === seed && more.length) {
      if (P.suggestedFrom === Infinity) P.suggestedFrom = P.queue.length;
      P.queue.push(...more);
      emit('queue');
      change();
      persist();
    }
  } catch {}
  extending = false;
}
export function enqueue(songs, playNext) {
  let list = songs.filter((s) => !s.unavailable).map(slim);
  if (settings.preventDuplicateTracksInQueue) {
    const have = new Set(P.queue.map((s) => s.id));
    list = list.filter((s) => !have.has(s.id));
  }
  if (!list.length) return;
  if (!current()) return playSongs(list);
  const at = playNext ? P.index + 1 : Math.min(P.suggestedFrom, P.queue.length);
  P.queue.splice(at, 0, ...list);
  if (P.suggestedFrom !== Infinity) P.suggestedFrom += list.length;
  ready = null;
  emit('queue');
  change();
  persist();
}
export function jump(index) {
  if (index === P.index) return toggle();
  P.index = index;
  load();
}
export function removeAt(index) {
  if (index === P.index) return;
  P.queue.splice(index, 1);
  if (index < P.index) P.index--;
  if (index < P.suggestedFrom && P.suggestedFrom !== Infinity) P.suggestedFrom--;
  ready = null;
  emit('queue');
  change();
  persist();
}
export function move(from, to) {
  const now = current();
  P.queue.splice(to, 0, ...P.queue.splice(from, 1));
  P.index = P.queue.indexOf(now);
  ready = null;
  emit('queue');
  change();
  persist();
}
export function toggleShuffle() {
  P.shuffle = !P.shuffle;
  settings.shuffleEnabled = P.shuffle;
  const now = current();
  if (now && P.shuffle) {
    order = [...P.queue];
    P.queue = [...P.queue.slice(0, P.index + 1), ...shuffled(P.queue.slice(P.index + 1))];
  } else if (now && order) {
    const known = new Set(order.map((s) => s.id));
    P.queue = [...order.filter((s) => P.queue.some((q) => q.id === s.id)), ...P.queue.filter((s) => !known.has(s.id))];
    P.index = Math.max(0, P.queue.findIndex((s) => s.id === now.id));
    order = null;
  }
  ready = null;
  emit('queue');
  change();
  persist();
}
export function toggleRepeat() {
  P.repeat = { 0: 2, 2: 1, 1: 0 }[P.repeat];
  settings.repeatMode = P.repeat;
  change();
}
export function stop() {
  ticket++;
  commitListen();
  listen = null;
  audio.pause();
  release();
  frame?.stopVideo?.();
  Object.assign(P, { queue: [], index: -1, playing: false, loading: false, source: null, engine: 'audio' });
  themeFromArtwork(null);
  emit('queue');
  emit('track');
  change();
  persist();
}
function persist() {
  lib.queue = settings.persistentQueue && P.queue.length
    ? { songs: P.queue.slice(Math.max(0, P.index - 50), P.index + 200), index: Math.min(P.index, 50), position: P.position, title: P.title } : null;
  save('queue', true);
}
setInterval(() => P.playing && persist(), 10000);
addEventListener('pagehide', () => (persist(), commitListen()));
export function restore() {
  if (settings.rememberShuffleAndRepeat) {
    P.repeat = settings.repeatMode;
    P.shuffle = settings.shuffleEnabled;
  }
  const saved = settings.persistentQueue && lib.queue;
  if (!saved?.songs?.length) return;
  Object.assign(P, { queue: saved.songs, index: saved.index, title: saved.title, position: saved.position || 0, duration: saved.songs[saved.index]?.duration || 0 });
  const song = current();
  if (!song) return (P.index = -1);
  listen = { song, at: Date.now(), ms: 0 };
  themeFromArtwork(song.thumb);
  mediaMetadata(song);
}

/* ---------- Sleep timer ---------- */
export function setSleep(minutes, afterSong) {
  P.sleep = afterSong ? { afterSong: true } : minutes ? { until: Date.now() + minutes * 60000 } : null;
  change();
}
function endSleep() {
  P.sleep = null;
  pause();
}
setInterval(() => P.sleep?.until && (Date.now() >= P.sleep.until ? endSleep() : emit('time')), 1000);

/* ---------- Listening history ---------- */
let listen = null;
function countListen() {
  if (!listen) return;
  if (!listen.logged && !settings.pauseListenHistory && listen.ms >= settings.historyDuration * 1000) {
    listen.logged = true;
    const song = slim(listen.song);
    lib.songs = [song, ...without(lib.songs, song.id)].slice(0, 2000);
    lib.history = [{ id: song.id, at: listen.at }, ...lib.history].slice(0, 5000);
    save('songs', true);
    save('history');
  }
  const need = Math.min(240, (listen.song.duration || 480) / 2) * 1000;
  if (!listen.scrobbled && listen.ms >= need) {
    listen.scrobbled = true;
    listenBrainz.submit(listen.song, listen.at);
  }
}
function commitListen() {
  if (!listen || listen.committed || listen.ms < 1000 || settings.pauseListenHistory) return;
  listen.committed = true;
  const { song, at, ms } = listen;
  if (!lib.songs.some((s) => s.id === song.id)) {
    lib.songs = [slim(song), ...lib.songs].slice(0, 2000);
    save('songs', true);
  }
  lib.plays = [{ id: song.id, at, ms }, ...lib.plays].slice(0, 10000);
  save('plays', true);
}

/* ---------- Likes and downloads ---------- */
export function toggleLike(song) {
  const liked = !isLiked(song);
  lib.liked = liked ? [{ ...slim(song), addedAt: Date.now() }, ...lib.liked] : without(lib.liked, song.id);
  save('liked');
  change();
  if (song.src === 'sc' && song.n && settings.soundCloudSession) scAccount.write('like', song.n, liked).catch(() => {});
}
export const downloading = new Map();
export async function download(song) {
  if (isDownloaded(song) || downloading.has(song.id)) return;
  downloading.set(song.id, 0);
  emit('library', 'downloads');
  const progress = (v) => (downloading.set(song.id, v), emit('download', song.id));
  try {
    let stream = song.src === 'ad' ? await addons.stream(song) : song.src === 'sc' ? await soundCloud.stream(song.id, { progressive: true }) : null;
    if (!stream && song.src !== 'ad') {
      const match = await findRecording(song, 'sc');
      if (match) stream = await soundCloud.stream(match.id, { progressive: true });
    }
    if (!stream || stream.download === false) throw new Error('source');
    const blob = await fetchAudio(stream, progress);
    await audioStore.put(song.id, blob);
    lib.downloads = [{ ...slim(song), addedAt: Date.now(), size: blob.size }, ...lib.downloads];
    save('downloads', true);
    navigator.storage?.persist?.();
  } catch (e) {
    emit('toast', t(e.message === 'source' ? 'x_download_no' : 'error_occurred'));
  }
  downloading.delete(song.id);
  emit('library', 'downloads');
}
async function fetchAudio(stream, progress) {
  const part = async (url) => {
    const r = await fetch(mediaProxy(url));
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r;
  };
  if (stream.kind !== 'hls') {
    const r = await part(stream.url);
    const total = Number(r.headers.get('content-length')) || 0;
    const chunks = [];
    let size = 0;
    for (const reader = r.body.getReader(); ; ) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
      if (total) progress(size / total);
    }
    return new Blob(chunks, { type: r.headers.get('content-type') || stream.mime || 'audio/mpeg' });
  }
  const list = await (await part(stream.url)).text();
  if (/#EXT-X-KEY:(?!METHOD=NONE)/.test(list) || list.includes('#EXT-X-STREAM-INF')) throw new Error('source');
  const init = list.match(/#EXT-X-MAP:URI="([^"]+)"/)?.[1];
  const urls = [...(init ? [init] : []), ...list.split(/\r?\n/).filter((l) => l && !l.startsWith('#'))].map((u) => new URL(u, stream.url).href);
  const parts = [];
  for (const [i, url] of urls.entries()) {
    parts.push(await (await part(url)).arrayBuffer());
    progress((i + 1) / urls.length);
  }
  return new Blob(parts, { type: stream.mime || 'audio/mp4' });
}
export async function removeDownload(id) {
  await audioStore.del(id);
  lib.downloads = without(lib.downloads, id);
  save('downloads');
}

/* ---------- Lock screen controls ---------- */
const session = navigator.mediaSession;
function mediaMetadata(song) {
  if (!session || !window.MediaMetadata) return;
  const art = song.thumb && thumb(song.thumb, 544);
  session.metadata = new MediaMetadata({ title: song.title, artist: artistLine(song), album: song.album?.name || '', artwork: art ? [{ src: art, sizes: '512x512' }] : [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
}
function positionState() {
  if (P.duration > 0 && P.position <= P.duration) {
    try {
      session?.setPositionState?.({ duration: P.duration, position: P.position, playbackRate: settings.playbackSpeed });
    } catch {}
  }
}
on('player', () => session && (session.playbackState = current() ? (P.playing ? 'playing' : 'paused') : 'none'));
for (const [action, run] of Object.entries({
  play: () => resume(), pause: () => pause(), nexttrack: () => next(), previoustrack: () => previous(), stop: () => pause(), seekto: (d) => seek(d.seekTime),
})) {
  try {
    session?.setActionHandler(action, run);
  } catch {}
}

/* ---------- Song / video switch ---------- */
on('video-mode', async (video) => {
  const song = current();
  const position = clock();
  song.forceVideo = video;
  if (!video) {
    const match = await findRecording(song, 'sc').catch(() => null);
    if (current() !== song) return;
    if (!match) return emit('toast', t('x_no_match'));
    settings.matchYouTubeOnSoundCloud = true;
  }
  ready = null;
  load({ position, play: P.playing, refresh: true });
});
