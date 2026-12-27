/* MetroWave PWA - music sources: SoundCloud, YouTube Music, Spotify links, add-ons, lyrics. GPL-3.0 */
import { API } from './config.js';
import { settings, lib, locale, t, artistLine, lastProblem } from './core.js';

class HttpError extends Error {
  constructor(status) {
    super('HTTP ' + status);
    this.status = status;
  }
}
/** Shown under "An error occurred", so a problem can be told apart from a screenshot. */
async function getJson(url, init) {
  const host = new URL(url, location.href).host;
  let response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    // Offline, or an ad blocker, DNS filter or browser shield stopped the request.
    lastProblem.text = `${host}: ${t('x_blocked')}`;
    throw error;
  }
  if (!response.ok) {
    lastProblem.text = `${host}: HTTP ${response.status}`;
    throw new HttpError(response.status);
  }
  return response.json();
}
export const deadline = (promise, ms) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))]);
const uniq = (list) => [...new Map(list.filter(Boolean).map((i) => [i.id, i])).values()];

/** Content filters from Settings → Content. */
export function visible(items) {
  const hidden = new Set(lib.hidden.map((i) => i.id));
  const blocked = new Set(lib.blocked.map((i) => i.id));
  return items.filter((i) => {
    if (hidden.has(i.id) || blocked.has(i.id) || i.artists?.some((a) => a.id && blocked.has(a.id))) return false;
    if (i.type !== 'song') return true;
    if (settings.hideExplicit && i.explicit) return false;
    if (settings.explicitOnly && !i.explicit) return false;
    if (settings.hideVideoSongs && i.video) return false;
    return !(settings.hideShortSongs && i.duration && i.duration < settings.minimumSongDurationSeconds);
  });
}

/* ================= SoundCloud ================= */
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
const SC_KIND = { song: 'sc-track-', artist: 'sc-artist-', playlist: 'sc-playlist-', album: 'sc-album-' };
function scPermalink(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !/^(www\.|m\.|on\.)?soundcloud\.com$/.test(url.host)) return null;
    const path = url.pathname.replace(/\/+$/, '');
    return path ? `https://${url.host}${path}` : null;
  } catch {
    return null;
  }
}
const scId = (kind, url) => (scPermalink(url) ? SC_KIND[kind] + b64(scPermalink(url)) : null);
export const scUrl = (id) => {
  const prefix = Object.values(SC_KIND).find((p) => id?.startsWith(p));
  try {
    return prefix ? scPermalink(unb64(id.slice(prefix.length))) : null;
  } catch {
    return null;
  }
};
function sc(path, params = {}, token) {
  const query = new URLSearchParams(params).toString();
  return getJson(`${API}/api/sc/${path}${query ? '?' + query : ''}`, token ? { headers: { 'x-sc-token': token } } : undefined);
}
function scNext(href, token) {
  const url = new URL(href);
  url.searchParams.delete('client_id');
  return getJson(`${API}/api/sc${url.pathname}${url.search}`, token ? { headers: { 'x-sc-token': token } } : undefined);
}
const scPage = (path, next, params, token) => (next ? scNext(next, token) : sc(path, { limit: 50, linked_partitioning: 1, ...params }, token));
const rows = (data) => (Array.isArray(data) ? data : data?.collection || []).filter((x) => x && typeof x === 'object');

const scRestricted = (r) => r.policy === 'SNIP' || r.policy === 'BLOCK';
const scPlayable = (r) => r.streamable === true && (r.policy === 'ALLOW' || r.policy === 'MONETIZE');
function scItem(r, album) {
  if (!r) return null;
  const user = r.user && r.user.username ? [{ id: scId('artist', r.user.permalink_url), name: r.user.username, thumb: r.user.avatar_url }] : [];
  if (r.kind === 'track') {
    const id = r.permalink_url && scId('song', r.permalink_url);
    if (!id || !r.title) return null;
    return {
      id, type: 'song', src: 'sc', title: r.title, artists: user, thumb: r.artwork_url || r.user?.avatar_url || null,
      duration: Math.round((r.full_duration || r.duration || 0) / 1000), n: r.id, unavailable: !scPlayable(r) && !scRestricted(r),
      explicit: r.publisher_metadata?.explicit === true, album: r.publisher_metadata?.album_title ? { name: r.publisher_metadata.album_title } : null,
    };
  }
  if (r.kind === 'user') {
    const id = r.permalink_url && scId('artist', r.permalink_url);
    if (!id || !r.username) return null;
    return { id, type: 'artist', src: 'sc', title: r.username, thumb: r.avatar_url, followers: r.followers_count, description: r.description, banner: r.visuals?.visuals?.[0]?.visual_url, n: r.id };
  }
  if (r.kind === 'playlist' || r.kind === 'system-playlist') {
    const type = album || r.is_album ? 'album' : 'playlist';
    const id = r.permalink_url && scId(type, r.permalink_url);
    if (!id || !r.title) return null;
    return {
      id, type, src: 'sc', title: r.title, thumb: r.artwork_url || r.calculated_artwork_url || r.tracks?.find((x) => x.artwork_url)?.artwork_url || null,
      artists: user, count: r.track_count, description: r.description, year: r.release_date?.slice(0, 4),
    };
  }
  return null;
}

const resolved = new Map();
function scResolve(id, refresh) {
  const url = scUrl(id);
  if (!url) return Promise.reject(new Error('id'));
  const hit = resolved.get(url);
  if (!refresh && hit && Date.now() - hit.at < 120000) return hit.data;
  const data = sc('resolve', { url });
  if (resolved.size > 63) resolved.delete(resolved.keys().next().value);
  resolved.set(url, { at: Date.now(), data });
  data.catch(() => resolved.delete(url));
  return data;
}

const SC_SEARCH = { SONG: 'search/tracks', ARTIST: 'search/users', ALBUM: 'search/albums', PLAYLIST: 'search/playlists' };
export const soundCloud = {
  async home(next) {
    const data = await scPage('mixed-selections', next);
    return {
      sections: rows(data).map((s) => ({ title: s.title || 'SoundCloud', items: uniq(rows(s.items).map((x) => scItem(x))) })).filter((s) => s.items.length),
      next: data.next_href || null,
    };
  },
  async search(query, filter, next) {
    const data = await scPage(filter ? SC_SEARCH[filter] : 'search', next, { q: query });
    return { items: uniq(rows(data).map((r) => scItem(r, filter === 'ALBUM'))), next: data.next_href || null };
  },
  async suggestions(q) {
    return [...new Set(rows(await sc('search/queries', { q, limit: 10 })).map((r) => r.query).filter(Boolean))];
  },
  async artist(id) {
    const user = await scResolve(id);
    const none = () => ({ collection: [] });
    const [tracks, albums, sets] = await Promise.all([
      scPage(`users/${user.id}/tracks`), scPage(`users/${user.id}/albums`).catch(none), scPage(`users/${user.id}/playlists`).catch(none),
    ]);
    const section = (title, items) => ({ title, items: uniq(items) });
    return {
      ...scItem(user),
      sections: [
        { ...section(t('top_tracks'), rows(tracks).map((r) => scItem(r))), list: true, next: tracks.next_href, more: (n) => soundCloud.artistMore(n) },
        section(t('albums'), rows(albums).map((r) => scItem(r, true))),
        section(t('playlists'), rows(sets).map((r) => scItem(r))),
      ].filter((s) => s.items.length),
    };
  },
  async artistMore(next) {
    const data = await scNext(next);
    return { items: uniq(rows(data).map((r) => scItem(r))), next: data.next_href };
  },
  async collection(id) {
    const set = await scResolve(id);
    const tracks = rows(set.tracks);
    const load = async (offset) => {
      const batch = tracks.slice(offset, offset + 50);
      const missing = batch.filter((x) => !x.permalink_url).map((x) => x.id);
      const full = missing.length ? new Map(rows(await sc('tracks', { ids: missing.join(',') })).map((x) => [x.id, x])) : new Map();
      const end = offset + batch.length;
      return { items: uniq(batch.map((x) => scItem({ kind: 'track', ...(full.get(x.id) || x) }))), next: end < tracks.length ? end : null };
    };
    return { ...scItem(set, id.startsWith('sc-album-')), id, ...(await load(0)), more: load };
  },
  async track(id) {
    return scItem(await scResolve(id));
  },
  async details(id) {
    const r = await scResolve(id);
    return { plays: r.playback_count, likes: r.likes_count, description: r.description, date: r.created_at };
  },
  async related(song) {
    const n = song.n || (await scResolve(song.id)).id;
    return uniq(rows(await scPage(`tracks/${n}/related`)).map((r) => scItem(r)));
  },
  async comments(song, next) {
    const n = song.n || (await scResolve(song.id)).id;
    const data = await scPage(`tracks/${n}/comments`, next, { threaded: 0 });
    return {
      items: rows(data).filter((r) => r.body).map((r) => ({ author: r.user?.username || '', avatar: r.user?.avatar_url, body: r.body, position: r.timestamp, date: r.created_at })),
      next: data.next_href,
    };
  },
  async stream(id, { refresh, excluded = new Set(), progressive } = {}) {
    const r = await scResolve(id, refresh);
    if (!scPlayable(r)) throw Object.assign(new Error('unavailable'), { restricted: scRestricted(r) });
    const low = settings.audioQuality === 'LOW';
    const formats = (r.media?.transcodings || [])
      .map((x) => {
        const mime = x.format?.mime_type?.split(';')[0];
        const protocol = x.format?.protocol;
        const kbps = Number(x.preset?.match(/(?:^|_)(\d{2,3})k(?:_|$)/)?.[1]) || (mime === 'audio/mpeg' ? 128 : 0);
        return { url: x.url, mime, protocol, kbps, snipped: x.snipped, profile: `${x.preset}/${protocol}` };
      })
      .filter((x) => !x.snipped && /^(progressive|hls)$/.test(x.protocol) && /^audio\/(mpeg|mp4|aac)$/.test(x.mime) && !excluded.has(x.profile))
      .sort((a, b) => (a.kbps === 0) - (b.kbps === 0) || (progressive ? (a.protocol === 'hls') - (b.protocol === 'hls') : 0) || (low ? a.kbps - b.kbps : b.kbps - a.kbps) || (a.protocol === 'hls') - (b.protocol === 'hls'));
    for (const f of formats) {
      try {
        const params = r.track_authorization ? { track_authorization: r.track_authorization } : {};
        const { url } = await sc(new URL(f.url).pathname.slice(1), params);
        if (url?.startsWith('https://')) return { kind: f.protocol === 'hls' ? 'hls' : 'audio', url, label: 'SoundCloud', profile: f.profile, kbps: f.kbps, mime: f.mime, at: Date.now() };
      } catch {}
    }
    throw new Error('stream');
  },
};

/* SoundCloud account (token login, like the app's token option) */
export const scAccount = {
  async connect(token) {
    const me = await sc('me', {}, token);
    settings.soundCloudProfile = { id: me.id, name: me.username, avatar: me.avatar_url };
    settings.soundCloudSession = token;
  },
  disconnect() {
    settings.soundCloudSession = '';
    settings.soundCloudProfile = null;
  },
  async likes(next) {
    const token = settings.soundCloudSession;
    const data = await scPage(`users/${settings.soundCloudProfile.id}/track_likes`, next, {}, token);
    return { items: uniq(rows(data).map((r) => scItem(r.track || r))), next: data.next_href };
  },
  async playlists() {
    const data = await sc(`users/${settings.soundCloudProfile.id}/playlists/liked_and_owned`, { limit: 100 }, settings.soundCloudSession);
    return uniq(rows(data).map((r) => scItem(r.playlist || r)));
  },
  write: (kind, n, on) => getJson(`${API}/api/sc-${kind}/${n}`, { method: on ? 'POST' : 'DELETE', headers: { 'x-sc-token': settings.soundCloudSession } }),
};

/* ================= YouTube Music ================= */
async function yt(endpoint, body, params) {
  const [hl, region] = (settings.contentLanguage === 'SYSTEM' ? navigator.language || locale : settings.contentLanguage).split('-');
  const gl = settings.contentCountry === 'SYSTEM' ? region?.toUpperCase() : settings.contentCountry;
  return getJson(`${API}/api/yt/${endpoint}${params ? '?' + new URLSearchParams(params) : ''}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, hl, ...(gl ? { gl } : {}) }),
  });
}
/** Every object stored under `key`, in document order. */
function find(node, key, out = []) {
  if (Array.isArray(node)) node.forEach((n) => find(n, key, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) k === key ? out.push(v) : find(v, key, out);
  return out;
}
const runsOf = (x) => x?.runs || [];
const text = (x) => x?.simpleText ?? runsOf(x).map((r) => r.text).join('');
const ytThumb = (x) => find(x, 'thumbnails')[0]?.at(-1)?.url || null;
const seconds = (s) => (/^\d+(:\d\d)+$/.test(s || '') ? s.split(':').reduce((a, b) => a * 60 + +b, 0) : null);
const browseId = (run) => run?.navigationEndpoint?.browseEndpoint?.browseId;
const ytToken = (x) => x?.continuations?.[0]?.nextContinuationData?.continuation || find(x, 'continuationCommand')[0]?.token || null;

function ytMeta(runs) {
  const linked = runs.filter((r) => /^UC|^FEmusic_library_privately_owned_artist/.test(browseId(r) || ''));
  let artists = linked.map((r) => ({ id: browseId(r), name: r.text }));
  const album = runs.find((r) => browseId(r)?.startsWith('MPREb_'));
  const duration = runs.map((r) => seconds(r.text)).find(Boolean) || null;
  if (!artists.length) {
    // Unlinked artist names come before the first separator that is followed by plays, album or time.
    const plain = runs.map((r) => r.text.trim()).filter((x) => x && x !== '•' && !seconds(x) && !/^\d/.test(x));
    artists = plain.slice(0, 1).map((name) => ({ id: null, name }));
  }
  return { artists, album: album ? { id: browseId(album), name: album.text } : null, duration };
}
const explicit = (r) => find(r.badges || r.subtitleBadges, 'iconType').includes('MUSIC_EXPLICIT_BADGE');
function ytBrowseItem(id, title, runs, r) {
  const subtitle = runs.map((x) => x.text).join('');
  const base = { id, src: 'yt', title, thumb: ytThumb(r.thumbnail || r.thumbnailRenderer), subtitle };
  if (/^UC/.test(id)) return { ...base, type: 'artist' };
  if (/^MPREb_/.test(id)) return { ...base, type: 'album', ...ytMeta(runs.filter((x) => browseId(x))), year: subtitle.match(/\b(19|20)\d\d\b/)?.[0], explicit: explicit(r) };
  if (/^(VL|PL|RD|OLAK)/.test(id)) return { ...base, type: 'playlist', id: id.replace(/^VL/, '') };
  return null;
}
function ytListItem(r, fallback = {}) {
  const cols = (r.flexColumns || []).map((c) => c.musicResponsiveListItemFlexColumnRenderer?.text);
  const title = text(cols[0]);
  if (!title) return null;
  const runs = cols.slice(1).flatMap((c, i) => (i ? [{ text: ' • ' }] : []).concat(runsOf(c)));
  const target = r.navigationEndpoint?.browseEndpoint?.browseId;
  if (target) return ytBrowseItem(target, title, runs, r);
  const watch = r.playlistItemData?.videoId || find([r.overlay, cols[0]], 'watchEndpoint')[0]?.videoId;
  if (!watch) return null;
  const meta = ytMeta(runs.filter((x) => !/^(Song|Video|Utwór|Teledysk|Wideo|Film)$/i.test(x.text.trim())));
  const fixed = text(r.fixedColumns?.[0]?.musicResponsiveListItemFixedColumnRenderer?.text);
  const kind = find(r, 'musicVideoType')[0];
  return {
    id: watch, type: 'song', src: 'yt', title, artists: meta.artists.length ? meta.artists : fallback.artists || [], album: meta.album || fallback.album || null,
    duration: seconds(fixed) || meta.duration, thumb: ytThumb(r.thumbnail) || fallback.thumb || null, explicit: explicit(r),
    video: !!kind && kind !== 'MUSIC_VIDEO_TYPE_ATV', unavailable: r.musicItemRendererDisplayPolicy === 'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT',
  };
}
function ytTwoRow(r) {
  const title = text(r.title);
  const runs = runsOf(r.subtitle);
  const target = r.navigationEndpoint?.browseEndpoint?.browseId;
  if (target) return ytBrowseItem(target, title, runs, r);
  const watch = r.navigationEndpoint?.watchEndpoint;
  if (!watch?.videoId) return null;
  return { id: watch.videoId, type: 'song', src: 'yt', title, ...ytMeta(runs), thumb: ytThumb(r.thumbnailRenderer), explicit: explicit(r), video: true };
}
const ytItem = (c, fb) =>
  c.musicResponsiveListItemRenderer ? ytListItem(c.musicResponsiveListItemRenderer, fb) : c.musicTwoRowItemRenderer ? ytTwoRow(c.musicTwoRowItemRenderer) : null;
const ytItems = (contents, fb) => uniq((contents || []).map((c) => ytItem(c, fb)));
function ytSections(data) {
  const list = data.contents?.singleColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer || data.continuationContents?.sectionListContinuation;
  const sections = (list?.contents || []).map((s) => {
    const shelf = s.musicCarouselShelfRenderer;
    if (shelf) {
      const header = shelf.header?.musicCarouselShelfBasicHeaderRenderer;
      return { title: text(header?.title), label: text(header?.strapline) || null, items: ytItems(shelf.contents), browse: header?.moreContentButton?.buttonRenderer?.navigationEndpoint?.browseEndpoint };
    }
    if (s.musicShelfRenderer) return { title: text(s.musicShelfRenderer.title), items: ytItems(s.musicShelfRenderer.contents), list: true, browse: s.musicShelfRenderer.bottomEndpoint?.browseEndpoint };
    if (s.gridRenderer) return { title: text(s.gridRenderer.header?.gridHeaderRenderer?.title), items: ytItems(s.gridRenderer.items) };
    return null;
  });
  return { sections: sections.filter((s) => s?.items.length), next: ytToken(list), chips: (list?.header?.chipCloudRenderer?.chips || []).map(({ chipCloudChipRenderer: c }) => ({ title: text(c.text), params: c.navigationEndpoint?.browseEndpoint?.params, selected: c.isSelected })).filter((c) => c.title && c.params) };
}
const YT_FILTER = {
  SONG: 'EgWKAQIIAWoKEAkQBRAKEAMQBA==', VIDEO: 'EgWKAQIQAWoKEAkQChAFEAMQBA==', ALBUM: 'EgWKAQIYAWoKEAkQChAFEAMQBA==',
  ARTIST: 'EgWKAQIgAWoKEAkQChAFEAMQBA==', PLAYLIST: 'EgeKAQQoAEABagoQAxAEEAoQCRAF',
};
export const youTube = {
  async home(next, params) {
    const data = next ? await yt('browse', {}, { ctoken: next, continuation: next, type: 'next' }) : await yt('browse', { browseId: 'FEmusic_home', ...(params ? { params } : {}) });
    return ytSections(data);
  },
  async browse(id, params) {
    const data = await yt('browse', { browseId: id, ...(params ? { params } : {}) });
    const page = ytSections(data);
    const shelf = find(data, 'musicPlaylistShelfRenderer')[0];
    if (!page.sections.length && shelf) page.sections = [{ title: '', items: ytItems(shelf.contents), list: true }];
    return page;
  },
  async search(query, filter, next) {
    const data = next ? await yt('search', {}, { ctoken: next, continuation: next, type: 'next' }) : await yt('search', { query, ...(filter ? { params: YT_FILTER[filter] } : {}) });
    if (next) {
      const page = data.continuationContents?.musicShelfContinuation;
      return { items: ytItems(page?.contents), next: ytToken(page) };
    }
    const list = data.contents?.tabbedSearchResultsRenderer?.tabs?.[0]?.tabRenderer?.content?.sectionListRenderer?.contents || [];
    const items = [];
    for (const s of list) {
      const card = s.musicCardShelfRenderer;
      if (card) {
        const run = runsOf(card.title)[0];
        const runs = runsOf(card.subtitle);
        const watch = run?.navigationEndpoint?.watchEndpoint?.videoId;
        items.push(watch
          ? { id: watch, type: 'song', src: 'yt', title: run.text, ...ytMeta(runs.filter((r) => browseId(r) || seconds(r.text))), thumb: ytThumb(card.thumbnail), video: find(card, 'musicVideoType')[0] !== 'MUSIC_VIDEO_TYPE_ATV' }
          : browseId(run) && ytBrowseItem(browseId(run), run.text, runs, card));
        items.push(...ytItems(card.contents));
      }
      if (s.musicShelfRenderer) items.push(...ytItems(s.musicShelfRenderer.contents));
    }
    return { items: uniq(items), next: filter ? ytToken(list.find((s) => s.musicShelfRenderer)?.musicShelfRenderer) : null };
  },
  async suggestions(input) {
    return find(await yt('music/get_search_suggestions', { input }), 'searchSuggestionRenderer').map((s) => text(s.suggestion)).slice(0, 10);
  },
  async artist(id) {
    const data = await yt('browse', { browseId: id });
    const head = data.header?.musicImmersiveHeaderRenderer || data.header?.musicVisualHeaderRenderer || {};
    const page = ytSections(data);
    const me = { id, name: text(head.title) };
    page.sections.forEach((s) => s.items.forEach((i) => i.type === 'song' && !i.artists.length && (i.artists = [me])));
    return { id, type: 'artist', src: 'yt', title: me.name, banner: ytThumb(head.thumbnail), thumb: ytThumb(head.thumbnail), description: text(head.description), subscribers: text(find(head, 'subscriberCountText')[0]), sections: page.sections };
  },
  async collection(id, type) {
    const data = await yt('browse', { browseId: type === 'album' ? id : 'VL' + id });
    const head = find(data, 'musicResponsiveHeaderRenderer')[0] || find(data, 'musicDetailHeaderRenderer')[0] || {};
    const artists = runsOf(head.straplineTextOne).filter((r) => browseId(r)).map((r) => ({ id: browseId(r), name: r.text }));
    const info = { id, type, src: 'yt', title: text(head.title), thumb: ytThumb(head.thumbnail), artists, subtitle: text(head.subtitle), year: text(head.subtitle).match(/\b(19|20)\d\d\b/)?.[0], description: text(find(head.description, 'description')[0] || {}) };
    const shelf = find(data, 'musicPlaylistShelfRenderer')[0] || find(data, 'musicShelfRenderer')[0];
    const fallback = type === 'album' ? { artists, thumb: info.thumb, album: { id, name: info.title } } : {};
    const tokenOf = (s) => ytToken(s) || find(s?.contents?.at(-1), 'continuationCommand')[0]?.token || null;
    const more = async (next) => {
      const d = await yt('browse', { continuation: next });
      const page = d.continuationContents?.musicPlaylistShelfContinuation || { contents: find(d, 'continuationItems')[0] };
      return { items: ytItems(page.contents, fallback), next: tokenOf(page) };
    };
    return { ...info, items: ytItems(shelf?.contents, fallback), next: tokenOf(shelf), more };
  },
  async watch(videoId, playlistId = 'RDAMVM' + videoId) {
    const data = await yt('next', { videoId, playlistId, isAudioOnly: true, enablePersistentPlaylistPanel: true });
    const items = find(data, 'playlistPanelVideoRenderer').map((r) => ({
      id: r.videoId, type: 'song', src: 'yt', title: text(r.title), ...ytMeta(runsOf(r.longBylineText)), duration: seconds(text(r.lengthText)), thumb: ytThumb(r.thumbnail),
      explicit: explicit(r), video: find(r, 'musicVideoType')[0] !== 'MUSIC_VIDEO_TYPE_ATV',
    }));
    return { items: uniq(items), lyricsId: find(data, 'browseId').find((x) => String(x).startsWith('MPLYt')) };
  },
  async lyrics(videoId) {
    const { lyricsId } = await youTube.watch(videoId);
    return lyricsId ? text(find(await yt('browse', { browseId: lyricsId }), 'musicDescriptionShelfRenderer')[0]?.description) : null;
  },
};

/* ================= Spotify links ================= */
export async function spotifyLink({ type, id }) {
  const data = await getJson(`${API}/api/spotify?type=${type}&id=${id}`);
  const items = data.tracks.filter((x) => x.title).map((x) => ({
    id: 'sp-' + (x.id || b64(x.title + x.artist)), type: 'song', src: 'sp', title: x.title, thumb: data.image, duration: Math.round((x.duration || 0) / 1000),
    artists: String(x.artist || '').split(/,\s*/).filter(Boolean).map((name) => ({ id: null, name })), album: type === 'album' ? { name: data.title } : null,
  }));
  return { id: `sp-${type}-${id}`, type: 'playlist', src: 'sp', title: data.title, thumb: data.image, items, next: null, count: items.length };
}

/* ================= Links ================= */
const SC_ROOTS = new Set(['discover', 'search', 'charts', 'stream', 'stations', 'you', 'upload', 'settings', 'login', 'pages', 'terms-of-use']);
const SC_TABS = new Set(['tracks', 'albums', 'sets', 'reposts', 'likes', 'popular-tracks', 'followers', 'following', 'comments', 'spotlight']);
/** Turns a pasted link into { type, id, src } or null. */
export async function parseLink(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.host === SHARE.host && url.pathname.startsWith(SHARE.pathname)) return sharedLink(url.searchParams);
  if (url.host === 'on.soundcloud.com') url = new URL((await getJson(API + '/api/sc-expand?url=' + encodeURIComponent(url.href))).url);
  if (/(^|\.)soundcloud\.com$/.test(url.host)) {
    const parts = url.pathname.split('/').filter(Boolean).map((p) => p.toLowerCase());
    if (!parts.length || SC_ROOTS.has(parts[0]) || parts.some((p) => !/^[\w-]+$/.test(p))) return null;
    const type = parts.length === 1 ? 'artist' : parts.length === 2 && !SC_TABS.has(parts[1]) ? 'song' : parts.length === 3 && parts[1] === 'sets' ? 'playlist' : null;
    return type && { type, src: 'sc', id: scId(type, 'https://soundcloud.com/' + parts.join('/')) };
  }
  if (url.host === 'open.spotify.com') {
    const m = url.pathname.match(/(track|album|playlist)\/([A-Za-z0-9]{22})/);
    return m && { type: 'spotify', src: 'sp', kind: m[1], id: m[2] };
  }
  if (/(^|\.)youtube\.com$|^youtu\.be$/.test(url.host)) {
    const v = url.host === 'youtu.be' ? url.pathname.slice(1) : url.searchParams.get('v');
    if (/^[\w-]{11}$/.test(v || '')) return { type: 'song', src: 'yt', id: v };
    const list = url.searchParams.get('list');
    if (list) return { type: 'playlist', src: 'yt', id: list };
    const m = url.pathname.match(/\/(?:channel|browse)\/([\w-]+)/)?.[1];
    if (m) return m.startsWith('MPREb_') ? { type: 'album', src: 'yt', id: m } : { type: m.startsWith('UC') ? 'artist' : 'playlist', src: 'yt', id: m.replace(/^VL/, '') };
  }
  return null;
}
export async function loadLink(link) {
  if (link.type === 'spotify') return spotifyLink({ type: link.kind, id: link.id });
  if (link.type !== 'song') return collection(link);
  if (link.src === 'sp') return (await spotifyLink({ type: 'track', id: link.id.slice(3) })).items[0] || null;
  if (link.src === 'sc') return soundCloud.track(link.id);
  return (await youTube.watch(link.id)).items.find((i) => i.id === link.id) || null;
}
export const collection = (i) => (i.src === 'sc' ? soundCloud.collection(i.id) : i.src === 'sp' ? spotifyLink({ type: i.id.split('-')[1], id: i.id.split('-').slice(2).join('-') }) : youTube.collection(i.id, i.type));
/* Shared links always lead back to MetroWave: <SHARE>?artist=ID, ?album=ID, ?playlist=ID or ?song=ID. */
const SHARE = new URL('https://metrowave.enlvis.xyz/share/');
const SHARE_TYPES = ['artist', 'album', 'playlist', 'song'];
/** { type, id, src } from the parameters of a shared link, or null. */
export function sharedLink(params) {
  for (const type of SHARE_TYPES) {
    const id = params.get(type);
    if (id && /^[\w-]+$/.test(id)) return { type, src: id.startsWith('sc-') ? 'sc' : id.startsWith('sp-') ? 'sp' : 'yt', id };
  }
  return null;
}
export const shareUrl = (i) => {
  if (!['sc', 'yt', 'sp'].includes(i.src) || !SHARE_TYPES.includes(i.type) || !i.id) return null;
  const url = new URL(SHARE);
  url.searchParams.set(i.type, i.id);
  return url.href;
};

/* ================= Add-ons (BitChord protocol) ================= */
const addonGet = async (base, path, params) => {
  const url = new URL(base + '/' + path.map(encodeURIComponent).join('/'));
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  return getJson(API + '/api/addon?u=' + encodeURIComponent(url.href));
};
const flag = (v, d = false) => (v == null || v === '' ? d : /^(true|1)$/i.test(String(v)));
const encrypted = (r) => !/^(|none|false|0)$/i.test(String(r?.encrypted ?? ''));
const https = (v) => (typeof v === 'string' && /^https:\/\//i.test(v) ? v : null);
export const addons = {
  async inspect(raw) {
    const url = https(raw.trim());
    if (!url || /[?#]/.test(url)) throw new Error('address');
    const base = url.replace(/\/+$/, '').replace(/\/[^/]+\.json$/i, '');
    let manifest;
    try {
      manifest = await deadline(addonGet(base, ['manifest.json']), 8000);
    } catch (e) {
      if (e.status !== 404) throw e;
      if (!Array.isArray((await addonGet(base, ['search'], { q: 'music' })).tracks)) throw new Error('manifest');
      manifest = { id: new URL(base).host };
    }
    const resources = (manifest.resources || []).map((r) => String(r).toLowerCase());
    if (!manifest.id || flag(manifest.bitchordAuth) || (resources.length && !resources.includes('search'))) throw new Error('manifest');
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base));
    const fields = (manifest.settings || []).filter((s) => s.key && !['q', 'title', 'artist'].includes(s.key));
    return {
      key: [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join(''), base, name: manifest.name || manifest.id, version: manifest.version || '',
      settings: fields.map((s) => ({ key: s.key, default: s.default ?? null, options: Object.fromEntries((s.options || []).filter((o) => o.value).map((o) => [o.value, o.label || o.value])) })),
      allowsDownloads: flag(manifest.allowDownloads, true), hasStream: !resources.length || resources.includes('stream'), requiresLossless: flag(manifest.checkValidLossless), enabled: true, quality: null,
    };
  },
  params(a) {
    const out = {};
    for (const s of a.settings) if (s.default != null) out[s.key] = s.default;
    const field = a.settings.find((s) => s.key === 'quality');
    const tier = settings.audioQuality === 'LOW' ? 'LOW' : 'HIGH';
    out.quality = a.quality || field?.default || Object.keys(field?.options || {}).find((k) => k.toUpperCase() === tier) || tier;
    return out;
  },
  async rows(a, q, song) {
    const extra = song ? { title: song.title, ...(song.artists[0] ? { artist: song.artists[0].name } : {}) } : {};
    const data = await addonGet(a.base, ['search'], { ...addons.params(a), q, ...extra });
    return (data.tracks || []).filter((r) => r.id != null && r.title).slice(0, 100);
  },
  enabled: () => settings.bitChordAddons.filter((a) => a.enabled && !a.requiresLossless),
  async search(q) {
    const lists = await Promise.all(addons.enabled().map((a) => deadline(addons.rows(a, q), 6000).then((list) => list.map((r) => ({
      id: `bc-addon-${a.key}.${b64(String(r.id))}`, type: 'song', src: 'ad', title: String(r.title), artists: r.artist ? [{ id: null, name: String(r.artist) }] : [],
      album: r.album ? { name: String(r.album) } : null, thumb: https(r.artworkURL || r.albumArtworkURL), duration: Number(r.duration) > 0 ? Math.floor(r.duration) : null,
    }))).catch(() => null)));
    if (lists.length && lists.every((l) => !l)) throw new Error('addons');
    return { items: uniq(lists.flat()), next: null };
  },
  async stream(song) {
    const own = song.src === 'ad';
    for (const a of addons.enabled()) {
      const prefix = `bc-addon-${a.key}.`;
      if (own && !song.id.startsWith(prefix)) continue;
      try {
        const hit = await deadline(addons.streamFrom(a, song, own ? unb64(song.id.slice(prefix.length)) : null), own ? 8000 : 2500);
        if (hit) return hit;
      } catch {}
    }
    return null;
  },
  async streamFrom(a, song, ownId) {
    const q = [song.title, song.artists[0]?.name].filter(Boolean).join(' ');
    const norm = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const same = (r) => norm(r.title) === norm(song.title) && song.artists.some((x) => norm(x.name) === norm(r.artist)) && (!song.duration || !r.duration || Math.abs(song.duration - r.duration) <= 5);
    const match = ownId ? null : (await addons.rows(a, q, song)).find(same);
    const id = ownId || match?.id;
    if (id == null) return null;
    let data = null;
    if (a.hasStream) data = await addonGet(a.base, ['stream', String(id)], addons.params(a)).catch((e) => (e.status === 404 || e.status === 405 ? null : Promise.reject(e)));
    if (data && (encrypted(data) || data.error)) return null;
    if (!data?.url) data = match || (await addons.rows(a, q, song)).find((r) => String(r.id) === String(id));
    const url = https(data?.url || data?.streamURL);
    if (!url || encrypted(data)) return null;
    const hint = [data.mimeType, data.mediaType, data.manifest, data.container, data.format, new URL(url).pathname.split('.').pop()].join(' ').toLowerCase();
    if (/dash|mpd/.test(hint)) return null;
    return { kind: /mpegurl|m3u8|hls/.test(hint) ? 'hls' : 'audio', url, label: a.name, at: Date.now(), download: a.allowsDownloads };
  },
};

/* ================= Matching a recording in another catalogue ================= */
const normalize = (s) => s.toLowerCase()
  .replace(/\s*[(\[](?:feat\.?|ft\.?|featuring)\s[^)\]]*[)\]]|\s+(?:feat\.?|ft\.?|featuring)\s.*$/i, '')
  .replace(/\((?:\d{4} )?remaster(?:ed)?(?: \d{4})?\)/i, '').replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const VARIANT = /\b(?:live|remix|acoustic|instrumental|karaoke|demo|sped up|slowed)\b/;
function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const grams = (s) => new Set(Array.from({ length: Math.max(0, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
  const x = grams(a), y = grams(b);
  return x.size + y.size ? (2 * [...x].filter((g) => y.has(g)).length) / (x.size + y.size) : 0;
}
export function matchScore(title, artist, duration, song, candidateTitle = song.title, candidateArtist = song.artists[0]?.name || '') {
  const a = normalize(title), b = normalize(candidateTitle);
  const ts = similarity(a, b), as = similarity(normalize(artist), normalize(candidateArtist));
  if (ts < 0.85 || as < 0.85 || (a !== b && (VARIANT.test(a) || VARIANT.test(b)))) return 0;
  const diff = duration && song.duration ? Math.abs(duration - song.duration) : null;
  if (diff > 10) return 0;
  return ts * 0.45 + as * 0.35 + (diff == null ? 0.5 : diff <= 2 ? 1 : diff <= 5 ? 0.8 : 0.5) * 0.2;
}
/** SoundCloud often names the label as uploader and puts the artist in the title, so both readings are tried. */
const readings = (song) => {
  const parts = song.title.split(/ - (.*)/s).map((s) => s?.trim());
  const out = song.artists.map((a) => [song.title, a.name]);
  return parts[1] ? [[parts[1], parts[0]], ...out] : out;
};
const matches = new Map();
export async function findRecording(song, catalogue) {
  const key = catalogue + song.id;
  if (matches.has(key)) return matches.get(key);
  let best = null, top = 0;
  for (const [title, artist] of readings(song)) {
    const { items } = await (catalogue === 'sc' ? soundCloud : youTube).search(`${artist} ${title}`, 'SONG');
    for (const c of items) {
      if (c.unavailable || c.type !== 'song') continue;
      for (const [ct, ca] of readings(c)) {
        const score = matchScore(title, artist, song.duration, c, ct, ca);
        if (score > top) [best, top] = [c, score];
      }
    }
    if (best) break;
  }
  if (matches.size > 200) matches.clear();
  matches.set(key, best);
  return best;
}

/* ================= Lyrics ================= */
export function parseLrc(source) {
  const lines = [];
  const offset = Number(source.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0) / 1000;
  const stamp = (m, s) => m * 60 + parseFloat(s) - offset;
  for (const raw of source.split(/\r?\n/)) {
    const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tags.length) continue;
    const body = raw.replace(/\[\d+:\d+(?:[.:]\d+)?\]/g, '').trim();
    const words = [...body.matchAll(/<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g)].map((w) => ({ at: stamp(+w[1], w[2]), text: w[3] })).filter((w) => w.text);
    for (const tag of tags) lines.push({ at: stamp(+tag[1], tag[2].replace(':', '.')), text: body.replace(/<[^>]*>/g, '').trim(), words: words.length ? words : null });
  }
  return lines.sort((a, b) => a.at - b.at);
}
function parseTtml(source) {
  const doc = new DOMParser().parseFromString(source, 'text/xml');
  const at = (v) => {
    if (!v) return null;
    if (/s$/.test(v)) return parseFloat(v);
    return v.split(':').reduce((a, b) => a * 60 + parseFloat(b), 0);
  };
  return [...doc.getElementsByTagName('p')].map((p) => {
    const words = [];
    const walk = (node) => node.childNodes.forEach((n) => {
      if (n.nodeType === 3) {
        if (words.length && /^\s+$/.test(n.data)) words.at(-1).text += ' ';
      } else if (n.getAttribute?.('begin') && !n.getElementsByTagName('span').length) words.push({ at: at(n.getAttribute('begin')), end: at(n.getAttribute('end')), text: n.textContent });
      else if (!/x-(translation|roman|bg)/.test(n.getAttribute?.('ttm:role') || '')) walk(n);
    });
    walk(p);
    return { at: at(p.getAttribute('begin')) ?? words[0]?.at, end: at(p.getAttribute('end')), text: (words.length ? words.map((w) => w.text).join('') : p.textContent).trim(), words: words.length ? words : null };
  }).filter((l) => l.at != null && l.text);
}
const strip = (s) => s.replace(/[(\[](?:feat\.?|ft\.?|featuring|with|official|prod)\b[^)\]]*[)\]]/gi, ' ').replace(/\s+(?:feat\.?|ft\.?|featuring)\b.*$/i, ' ').trim() || s;
const PROVIDERS = {
  async BETTERLYRICS(title, artist, duration, album) {
    const data = await getJson(API + '/api/lyrics?' + new URLSearchParams({ s: title, a: artist, ...(duration ? { d: duration } : {}), ...(album ? { al: album } : {}) }));
    const lines = data.ttml ? parseTtml(data.ttml) : [];
    return lines.length ? { provider: 'BetterLyrics', lines, synced: true } : null;
  },
  async LRCLIB(title, artist, duration) {
    const list = await getJson('https://lrclib.net/api/search?' + new URLSearchParams({ track_name: title, ...(artist ? { artist_name: artist } : {}) }));
    const best = list
      .filter((c) => !c.instrumental && (c.syncedLyrics || c.plainLyrics) && (!duration || Math.abs(c.duration - duration) <= 10) && similarity(normalize(strip(c.name || c.trackName || '')), normalize(title)) > 0.8)
      .sort((a, b) => !!b.syncedLyrics - !!a.syncedLyrics || (duration ? Math.abs(a.duration - duration) - Math.abs(b.duration - duration) : 0))[0];
    if (!best) return null;
    if (best.syncedLyrics) return { provider: 'LrcLib', lines: parseLrc(best.syncedLyrics), synced: true };
    return { provider: 'LrcLib', lines: best.plainLyrics.split('\n').map((x) => ({ text: x.trim() })), synced: false };
  },
};
const lyricsCache = new Map();
export function lyrics(song) {
  const key = song.id + settings.lyricsProvider + settings.preferWordSyncedLyrics;
  if (!lyricsCache.has(key)) {
    if (lyricsCache.size > 30) lyricsCache.delete(lyricsCache.keys().next().value);
    const task = loadLyrics(song);
    task.catch(() => lyricsCache.delete(key));
    lyricsCache.set(key, task);
  }
  return lyricsCache.get(key);
}
async function loadLyrics(song) {
  const order = settings.lyricsProvider === 'AUTO' ? ['BETTERLYRICS', 'LRCLIB'] : [settings.lyricsProvider];
  let plain = null, failed = 0, tried = 0;
  for (const [title, artist] of readings(song)) {
    for (const name of order) {
      tried++;
      try {
        const hit = await deadline(PROVIDERS[name](strip(title), artist, song.duration, song.album?.name), 9000);
        if (hit?.synced && (!settings.preferWordSyncedLyrics || hit.lines.some((l) => l.words))) return hit;
        plain ||= hit;
      } catch (e) {
        if (e.status !== 404) failed++;
      }
    }
  }
  if (plain) return plain;
  if (song.src === 'yt') {
    const body = await youTube.lyrics(song.id).catch(() => null);
    if (body) return { provider: 'YouTube Music', lines: body.split('\n').map((x) => ({ text: x.trim() })), synced: false };
  }
  if (tried && failed === tried) throw new Error('lyrics');
  return null;
}

/* ================= ListenBrainz ================= */
export const listenBrainz = {
  async connect(token) {
    const data = await getJson('https://api.listenbrainz.org/1/validate-token', { headers: { authorization: 'Token ' + token } });
    if (!data.valid) throw new Error('token');
    settings.listenBrainzToken = token;
    settings.listenBrainzUsername = data.user_name;
    settings.listenBrainzEnabled = true;
  },
  submit(song, startedAt) {
    if (!settings.listenBrainzEnabled || !settings.listenBrainzToken || !song.artists?.length) return;
    if (!startedAt && !settings.listenBrainzUseNowPlaying) return;
    const track_metadata = { artist_name: artistLine(song), track_name: song.title, additional_info: { media_player: 'MetroWave PWA', duration: song.duration || undefined }, ...(song.album?.name ? { release_name: song.album.name } : {}) };
    fetch('https://api.listenbrainz.org/1/submit-listens', {
      method: 'POST', headers: { authorization: 'Token ' + settings.listenBrainzToken, 'content-type': 'application/json' },
      body: JSON.stringify({ listen_type: startedAt ? 'single' : 'playing_now', payload: [startedAt ? { listened_at: Math.floor(startedAt / 1000), track_metadata } : { track_metadata }] }),
    }).catch(() => {});
  },
};
