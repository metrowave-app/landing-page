/* MetroWave PWA - account menu, settings and integrations. GPL-3.0 */
import { h, icon, t, on, bind, emit, settings, DEFAULTS, LOCALES, lib, save, without, applyTheme, exportLibrary, importLibrary, audioStore, isIos } from './core.js';
import { P, setSpeed } from './player.js';
import { addons, scAccount, listenBrainz } from './api.js';
import { overlay, dialog, prompt, choose, iconBtn, button, artwork, go, toast, empty, dropdown, sheet } from './ui.js';
import { topBar, importLink } from './screens.js';

export const VERSION = '1.0.4';
const PORT_SOURCE = 'https://github.com/metrowave-app/PWA';
const ORIGINAL = 'https://github.com/metrowave-app/metrowave';

/* ---------- Rows ---------- */
const textBlock = (title, note) => h('span.set-text', {}, h('span.body-l', {}, title), note && h('span.body-s.dim', {}, note));
const nav = (ic, title, note, run) => h('button.set-row', { type: 'button', onclick: run }, ic && h('span.set-ic', {}, icon(ic, 24)), textBlock(title, note), icon('Filled.KeyboardArrowRight', 20));
const link = (ic, title, href, note) => h('a.set-row', { href, target: href.startsWith('http') ? '_blank' : null, rel: 'noopener' }, h('span.set-ic', {}, icon(ic, 24)), textBlock(title, note), icon('Outlined.OpenInNew', 18));
const act = (title, note, run, cls = '') => h('button.set-row', { type: 'button', onclick: run, class: cls }, textBlock(title, note));
function toggle(key, title, note, after) {
  const el = h('button.set-row', { type: 'button', role: 'switch', onclick: () => ((settings[key] = !settings[key]), after?.()) }, textBlock(title, note), h('span.switch', {}, h('i', {}, icon('Filled.Check', 14))));
  const sync = () => el.setAttribute('aria-checked', String(!!settings[key]));
  sync();
  return bind(el, 'setting:' + key, sync);
}
function choice(key, title, options, note) {
  const value = h('span.body-m.value');
  const el = h('button.set-row', { type: 'button', onclick: () => choose(title, options, settings[key], (v) => (settings[key] = v)) }, textBlock(title, note), value);
  const sync = () => (value.textContent = options.find(([id]) => id === settings[key])?.[1] || '');
  sync();
  return bind(el, 'setting:' + key, sync);
}
function slide(key, title, min, max, step, format, note, set = (v) => (settings[key] = v)) {
  const value = h('span.body-m.value'), input = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': title });
  input.value = settings[key];
  const sync = () => (value.textContent = format(+input.value));
  input.addEventListener('input', () => (sync(), set(+input.value)));
  sync();
  return h('div.set-row.slide', {}, h('div', {}, textBlock(title, note), value), input);
}
const group = (title, ...rows) => h('section.set-group', {}, title && h('h2.title-s', {}, title), h('div.group', {}, rows));
const sec = (v) => t('settings_seconds_value', v);

/* ---------- Account menu ---------- */
export function accountMenu() {
  const close = (run) => () => (o.close(), run());
  const profile = settings.soundCloudProfile;
  const line = (ic, title, run) => h('button.set-row', { type: 'button', onclick: close(run) }, h('span.set-ic', {}, icon(ic, 28)), h('span.body-l', {}, title));
  const o = overlay('popup', [
    h('div.group', {}, profile ? h('button.set-row.hero', { type: 'button', onclick: close(() => go({ name: 'settings', page: 'soundcloud' })) }, artwork({ thumb: profile.avatar, type: 'artist', id: 'me' }, 'avatar', 200), textBlock(profile.name, 'SoundCloud')) : line('Brand.SoundCloud', t('soundcloud_sign_in'), () => go({ name: 'settings', page: 'soundcloud' }))),
    h('div.group', {}, line('Filled.MusicHistory', t('menu_history'), () => go({ name: 'history' })), line('Filled.SsidChart', t('statistics'), () => go({ name: 'statistics' }))),
    h('div.group', {}, line('Outlined.Api', t('integrations'), () => go({ name: 'settings', page: 'integrations' })), line('Outlined.Settings', t('settings'), () => go({ name: 'settings' }))),
    h('div.about-line', {}, h('div.label-l', {}, `MetroWave PWA (${VERSION})`), h('div.body-s.dim', {}, 'GPL-3.0 MetrolistGroup')),
  ], { label: t('settings') });
}

/* ---------- Pages ---------- */
const COLORS = ['#6750a4', '#b3261e', '#b5264c', '#9c27b0', '#4f378b', '#3f51b5', '#1a73e8', '#0288d1', '#00838f', '#00796b', '#2e7d32', '#558b2f', '#f9a825', '#ef6c00', '#6d4c41', '#546e7a'];
const PAGES = {
  root: { title: () => t('settings'), body: () => [
    group(null, nav('Outlined.Palette', t('appearance_title'), t('settings_appearance_overview'), open('appearance')), nav('Outlined.PlayArrow', t('player_settings_title'), t('settings_player_audio_description'), open('playback')), nav('Default.Lyrics', t('lyrics'), null, open('lyrics')), nav('Outlined.Language', t('settings_content_title'), t('settings_content_description'), open('content'))),
    group(null, nav('Outlined.Api', t('integrations'), null, open('integrations')), nav('Outlined.Security', t('privacy_settings_title'), t('settings_privacy_description'), open('privacy')), nav('Outlined.Storage', t('x_storage'), null, open('storage')), nav('Outlined.Info', t('about'), null, open('about'))),
    !matchMedia('(display-mode: standalone)').matches && !navigator.standalone && group(null, act(t('x_install'), t(isIos ? 'x_install_ios' : 'x_install_other'), () => emit('install'))),
  ] },
  appearance: { title: () => t('appearance_title'), body: () => {
    const swatches = h('div.swatches', { role: 'radiogroup', 'aria-label': t('settings_theme_color') }, COLORS.map((c) => h('button', { type: 'button', role: 'radio', 'aria-label': c, 'aria-checked': String(settings.selectedThemeColor === c), style: { background: c }, onclick(e) {
      settings.materialYouEnabled = false;
      settings.selectedThemeColor = c;
      [...swatches.children].forEach((x) => x.setAttribute('aria-checked', String(x === e.currentTarget)));
    } })));
    return [
      group(t('appearance_theme'), choice('themeMode', t('theme_mode'), [['AUTO', t('audio_quality_auto')], ['LIGHT', t('theme_mode_light')], ['DARK', t('theme_mode_dark')], ['PURE_BLACK', t('pure_black')]]), toggle('materialYouEnabled', t('material_you'), t('material_you_description')), toggle('dynamicTheme', t('song_artwork_colors'), t('song_artwork_colors_description')), h('div.set-row.col', {}, textBlock(t('settings_theme_color'), t('settings_theme_color_description')), swatches),
        choice('themePaletteStyle', t('theme_palette_style'), [['TONAL_SPOT', t('theme_palette_tonal_spot')], ['VIBRANT', t('theme_palette_vibrant')], ['EXPRESSIVE', t('expressive_style')], ['RAINBOW', t('theme_palette_rainbow')], ['FRUIT_SALAD', t('theme_palette_fruit_salad')], ['MONOCHROME', t('theme_palette_monochrome')], ['NEUTRAL', t('theme_palette_neutral')], ['CONTENT', t('theme_palette_content')]]), toggle('uiEnhancements', t('ui_enhancements'), t('ui_enhancements_description'))),
      group(t('library'), choice('libraryGridColumns', t('settings_library_grid_columns'), [2, 3, 4].map((n) => [n, String(n)])), choice('densityScaleFactor', t('display_density'), [[1.15, t('density_large')], [1, t('density_native')], [0.92, t('density_slightly_compact')], [0.85, t('density_compact')]])),
      group(t('appearance_navigation_tabs'), choice('defaultOpenTab', t('appearance_default_open_tab'), [['HOME', t('home')], ['SEARCH', t('search')], ['LIBRARY', t('library')]]), toggle('slimNavBar', t('appearance_slim_bottom_nav'), t('appearance_slim_bottom_nav_description')), toggle('floatingNavBar', t('appearance_floating_bottom_nav'), t('appearance_floating_bottom_nav_description'))),
      group(t('appearance_mini_player'), choice('miniPlayerType', t('appearance_mini_player'), [['EXPRESSIVE', t('expressive_style')], ['MODERN', t('player_type_modern')]]), ...[['showExpressiveMiniPlayerPreviousButton', 'previous'], ['showExpressiveMiniPlayerPlayPauseButton', 'play'], ['showExpressiveMiniPlayerNextButton', 'next'], ['showExpressiveMiniPlayerPlaylistButton', 'add_to_playlist'], ['showExpressiveMiniPlayerLikeButton', 'action_like'], ['showExpressiveMiniPlayerProgress', 'progress_bar']].map(([k, l]) => toggle(k, t(l)))),
      group(t('appearance_player'), choice('playerBackgroundStyle', t('player_background_style'), [['SOLID', t('settings_solid')], ['BLURRED_ARTWORK', t('blurred_artwork')], ['GRADIENT', t('gradient')]]), choice('sliderStyle', t('slider_style'), [['WAVY', t('wavy')], ['STANDARD', t('slider_standard')]]), slide('sliderTrackThicknessDp', t('slider_track_thickness'), 2, 10, 1, String), toggle('useRoundedRectPlayButton', t('use_rounded_rect_play_button')), toggle('showPlayerVideoButton', t('show_player_video_button'))),
      group(t('song_gestures'), toggle('swipeThumbnail', t('appearance_enable_swipe_to_change_track')), slide('swipeSensitivity', t('appearance_mini_player_swipe_sensitivity'), 0, 100, 1, (v) => v + '%')),
    ];
  } },
  playback: { title: () => t('player_settings_title'), body: () => [
    group(t('general'), choice('audioQuality', t('audio_quality'), [['LOW', t('audio_quality_low')], ['AUTO', t('audio_quality_auto')], ['HIGH', t('audio_quality_high')]], t('settings_audio_quality_summary')), toggle('matchYouTubeOnSoundCloud', t('x_match_title'), t('x_match_desc')), slide('playbackSpeed', t('playback_speed'), 0.5, 2, 0.05, (v) => v.toFixed(2) + '×', null, setSpeed), toggle('varispeed', t('varispeed'), t('varispeed_description')), slide('seekDurationSeconds', t('seek_duration'), 5, 60, 5, sec), toggle('keepPausedOnSongChange', t('keep_paused_on_song_change'), t('keep_paused_on_song_change_description')), toggle('autoSkipNextOnError', t('auto_skip_next_on_error'), t('auto_skip_next_on_error_desc'))),
    group(t('queue'), toggle('persistentQueue', t('persistent_queue'), t('persistent_queue_desc')), toggle('autoLoadMore', t('auto_load_more'), t('auto_load_more_desc')), toggle('preventDuplicateTracksInQueue', t('prevent_duplicate_tracks_in_queue'), t('prevent_duplicate_tracks_in_queue_desc')), toggle('rememberShuffleAndRepeat', t('remember_shuffle_and_repeat'), t('remember_shuffle_and_repeat_desc'))),
  ] },
  lyrics: { title: () => t('lyrics'), body: () => [
    group(t('general'), choice('lyricsProvider', t('x_from'), [['AUTO', t('automatic')], ['BETTERLYRICS', 'BetterLyrics'], ['LRCLIB', 'LrcLib']]), toggle('preferWordSyncedLyrics', t('prefer_word_synced_lyrics')), toggle('showLyricsOnPlayer', t('lyrics_show_on_player')), toggle('lyricsClickToSeek', t('lyrics_change_on_tap')), toggle('lyricsAutoScroll', t('lyrics_auto_scroll'))),
    group(t('appearance_title'), choice('lyricsTextPosition', t('lyrics_alignment'), [['LEFT', t('lyrics_text_position_left')], ['CENTER', t('lyrics_text_position_center')], ['RIGHT', t('lyrics_text_position_right')]]), slide('lyricsTextSize', t('lyrics_text_size'), 18, 48, 1, String), slide('lyricsLineSpacing', t('lyrics_line_spacing'), 1, 2, 0.05, (v) => v.toFixed(2))),
  ] },
  content: { title: () => t('settings_content_title'), body: () => {
    const names = Object.entries(LOCALES).sort((a, b) => a[1].localeCompare(b[1]));
    const region = new Intl.DisplayNames([document.documentElement.lang], { type: 'region' });
    const countries = 'PL DE GB US FR ES IT NL SE NO FI DK CZ SK UA LT LV EE AT CH BE PT IE RO HU BG GR HR SI TR CA AU NZ BR MX AR CL CO JP KR IN ID PH TH VN ZA'.split(' ').map((c) => [c, region.of(c)]).sort((a, b) => a[1].localeCompare(b[1]));
    return [
      group(t('settings_localization'), choice('appLanguage', t('app_language'), [['SYSTEM', t('device_language')], ...names]), choice('contentLanguage', t('settings_content_language'), [['SYSTEM', t('device_language')], ...names.filter(([c]) => /^[a-z]{2}(-[A-Z]{2})?$/.test(c))]), choice('contentCountry', t('settings_content_country'), [['SYSTEM', t('automatic')], ...countries])),
      group(t('content_filters_filtering'), toggle('hideExplicit', t('hide_explicit'), t('hide_explicit_desc'), () => settings.hideExplicit && (settings.explicitOnly = false)), toggle('explicitOnly', t('explicit_only'), t('explicit_only_desc'), () => settings.explicitOnly && (settings.hideExplicit = false)), toggle('hideVideoSongs', t('hide_video_songs'), t('hide_video_songs_desc')), toggle('hideShortSongs', t('hide_short_songs'), t('hide_short_songs_desc')), slide('minimumSongDurationSeconds', t('minimum_song_duration'), 10, 120, 5, sec)),
      group(t('appearance_auto_playlists'), toggle('showLikedPlaylist', t('appearance_show_liked_playlist')), toggle('showDownloadedPlaylist', t('appearance_show_downloaded_playlist')), toggle('showTopPlaylist', t('appearance_show_top_playlist'))),
    ];
  } },
  privacy: { title: () => t('privacy_settings_title'), body: () => [
    group(t('history'), toggle('pauseListenHistory', t('pause_listen_history')), slide('historyDuration', t('history_duration'), 5, 120, 5, sec, t('history_duration_desc')), toggle('pauseSearchHistory', t('pause_search_history')), toggle('hideRecentSearches', t('hide_recent_searches')), act(t('clear_search_history'), t('settings_clear_search_history_description'), () => dialog({ title: t('clear_search_history'), body: t('settings_clear_search_history_confirm_message'), ok: t('clear'), danger: true, onok: () => (settings.searchHistory = []) }))),
    group(t('privacy_blocklists'), nav(null, t('blocked_artists'), t('blocked_artists_desc'), open('blocked')), nav(null, t('hidden_home_items'), t('hidden_home_items_desc'), open('hidden'))),
    group(null, link('Outlined.Security', t('x_privacy'), 'privacy.html'), link('Outlined.Description', t('x_terms'), 'terms.html'), act(t('x_delete_all'), null, () => dialog({ title: t('x_delete_all'), body: t('x_delete_all_q'), ok: t('delete'), danger: true, async onok() {
      localStorage.removeItem('metrowave.settings');
      indexedDB.deleteDatabase('metrowave');
      for (const k of await caches.keys()) if (k.startsWith('metrowave-')) await caches.delete(k);
      location.replace('./');
    } }), 'danger')),
  ] },
  blocked: { title: () => t('blocked_artists'), body: () => [listOf('blocked', 'unblock', 'blocked_artists_empty')] },
  hidden: { title: () => t('hidden_home_items'), body: () => [listOf('hidden', 'show_again', 'hidden_home_items_empty')] },
  storage: { title: () => t('x_storage'), body: () => {
    const used = act(t('x_used'), '…', () => {});
    navigator.storage?.estimate?.().then((e) => (used.querySelector('.dim').textContent = `${(e.usage / 1048576).toFixed(1)} MB`));
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    file.addEventListener('change', async () => {
      try {
        await importLibrary(JSON.parse(await file.files[0].text()));
        toast(t('x_restore_done'));
        setTimeout(() => location.reload(), 900);
      } catch {
        toast(t('x_restore_bad'));
      }
    });
    return [
      group(null, used, act(t('clear_all_downloads'), t('n_song', lib.downloads.length), () => dialog({ title: t('clear_all_downloads'), body: t('clear_all_downloads_dialog'), ok: t('delete'), danger: true, async onok() {
        await audioStore.clear();
        lib.downloads = [];
        save('downloads');
      } }))),
      group(null, act(t('x_backup'), null, () => {
        const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(exportLibrary())], { type: 'application/json' })), download: `metrowave-${new Date().toISOString().slice(0, 10)}.json` });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }), act(t('x_restore'), null, () => file.click()), act(t('x_import_link'), t('x_import_hint'), importLink), file),
    ];
  } },
  about: { title: () => t('about'), body: () => [
    h('div.about-head', {}, h('img', { src: 'icons/icon-192.png', alt: '', width: '96', height: '96' }), h('h2.headline-m', {}, 'MetroWave'), h('p.body-m.dim', {}, `${t('x_web_version')} ${VERSION}`)),
    group(t('x_creators'),
      link('Outlined.AccountCircle', 'szpont0', 'https://github.com/szpont0', t('x_creator')),
      link('Outlined.AccountCircle', 'Enlvis_', 'https://github.com/Enlvis', t('x_dev')),
    ),
    group(t('x_contributors'),
      link('Outlined.Person', 'MetroWave PWA', PORT_SOURCE + '/graphs/contributors'),
      link('Outlined.Person', 'MetroWave', ORIGINAL + '/graphs/contributors'),
    ),
    group(null, link('Outlined.OpenInNew', 'MetroWave PWA', PORT_SOURCE), link('Outlined.OpenInNew', t('x_original'), ORIGINAL), link('Outlined.OpenInNew', 'Metrolist', 'https://github.com/MetrolistGroup/Metrolist')),
    group(null, link('Outlined.Description', 'MIT / GPL-3.0', 'NOTICE.md'), link('Outlined.Security', t('x_privacy'), 'privacy.html'), link('Outlined.Description', t('x_terms'), 'terms.html')),
  ] },
  integrations: { title: () => t('integrations'), body: () => [
    group(t('general'), nav('Outlined.Extension', t('bitchord_addons'), t('bitchord_addons_summary'), open('addons')), nav('Brand.SoundCloud', 'SoundCloud', settings.soundCloudProfile?.name || t('soundcloud_token_login'), open('soundcloud')), nav('Brand.Spotify', t('import_provider_spotify'), t('x_import_link'), open('spotify')), nav('Outlined.MusicNote', t('brand_listenbrainz'), settings.listenBrainzUsername || t('settings_listenbrainz_overview'), open('listenbrainz'))),
  ] },
  addons: { title: () => t('bitchord_addons'), body: () => [addonList()] },
  spotify: { title: () => t('import_provider_spotify'), body: () => [group(null, act(t('x_import_link'), t('x_spotify_links'), importLink))] },
  soundcloud: { title: () => 'SoundCloud', live: 'setting:soundCloudProfile', body: () => settings.soundCloudProfile ? [
    group(t('account'), h('div.set-row.hero', {}, artwork({ thumb: settings.soundCloudProfile.avatar, type: 'artist', id: 'me' }, 'avatar', 200), textBlock(settings.soundCloudProfile.name, t('x_signed_in'))), nav('Outlined.FavoriteBorder', t('liked_songs'), null, () => go({ name: 'auto', id: 'sclikes' })), act(t('action_logout'), null, () => dialog({ title: t('action_logout'), body: t('account_logout_confirm'), ok: t('action_logout'), danger: true, onok: scAccount.disconnect }), 'danger')),
  ] : [group(t('account'), act(t('soundcloud_token_login'), t('x_token_help'), () => prompt({ title: t('soundcloud_token_login'), label: t('x_token_label'), hint: t('x_token_help'), type: 'password', ok: t('action_login'), async onok(v) {
    const token = v.replace(/^OAuth\s+/i, '').replace(/^"|"$/g, '');
    try {
      if (!/^[A-Za-z0-9._~+/=-]{16,4096}$/.test(token)) throw 0;
      await scAccount.connect(token);
    } catch {
      throw new Error(t('x_token_bad'));
    }
  } })), link('Outlined.OpenInNew', 'soundcloud.com/signin', 'https://soundcloud.com/signin'))] },
  listenbrainz: { title: () => t('brand_listenbrainz'), live: 'setting:listenBrainzUsername', body: () => [
    group(t('account'), settings.listenBrainzToken ? act(t('listenbrainz_connected_as', settings.listenBrainzUsername), t('scrobble_tap_to_disconnect'), () => {
      settings.listenBrainzToken = '';
      settings.listenBrainzEnabled = false;
      settings.listenBrainzUsername = '';
    }) : act(t('listenbrainz_connect_token'), t('x_lb_help'), () => prompt({ title: t('listenbrainz_connect_token'), label: 'Token', hint: t('x_lb_help'), type: 'password', async onok(v) {
      try {
        await listenBrainz.connect(v);
      } catch {
        throw new Error(t('error_occurred'));
      }
    } }))),
    settings.listenBrainzToken && group(t('settings'), toggle('listenBrainzEnabled', t('scrobble_enable'), t('listenbrainz_enable_description')), toggle('listenBrainzUseNowPlaying', t('scrobble_now_playing'), t('listenbrainz_now_playing_description'))),
  ] },
};
const open = (page) => () => go({ name: 'settings', page });

function listOf(key, action, none) {
  const el = h('div.set-group');
  const paint = () => el.replaceChildren(lib[key].length ? h('div.group', {}, lib[key].map((i) => h('div.set-row', {}, artwork(i, 'row-art', 120), textBlock(i.title), button(t(action), () => ((lib[key] = without(lib[key], i.id)), save(key)), 'text')))) : empty('Outlined.Block', t(none)));
  paint();
  return bind(el, 'library', (k) => k === key && paint());
}
function addonList() {
  const el = h('div.set-group');
  const edit = (fn) => (settings.bitChordAddons = fn(structuredClone(settings.bitChordAddons)));
  const paint = () => {
    const list = settings.bitChordAddons;
    el.replaceChildren(h('p.body-m.dim.pad', {}, t('bitchord_addon_priority')), h('div.group', {}, list.map((a, i) => {
      const field = a.settings.find((s) => s.key === 'quality');
      const sw = h('button.switch-btn', { type: 'button', role: 'switch', 'aria-checked': String(a.enabled), 'aria-label': t('bitchord_addon_enable', a.name), onclick: () => edit((l) => ((l[i].enabled = !a.enabled), l)) }, h('span.switch', {}, h('i', {}, icon('Filled.Check', 14))));
      const more = iconBtn('Default.MoreVert', t('more_options'), () => dropdown(more, [
        i > 0 && { icon: 'Default.KeyboardArrowUp', label: t('move_up'), run: () => edit((l) => (l.splice(i - 1, 0, ...l.splice(i, 1)), l)) }, i < list.length - 1 && { icon: 'Default.KeyboardArrowDown', label: t('move_down'), run: () => edit((l) => (l.splice(i + 1, 0, ...l.splice(i, 1)), l)) },
        field && { icon: 'Outlined.Tune', label: t('audio_quality'), run: () => choose(t('audio_quality'), [[null, t('automatic')], ...Object.entries(field.options)], a.quality, (v) => edit((l) => ((l[i].quality = v), l))) },
        { icon: 'Outlined.Delete', label: t('remove'), run: () => dialog({ title: t('bitchord_addon_remove', a.name), ok: t('remove'), danger: true, onok: () => void edit((l) => l.filter((_, n) => n !== i)) }) },
      ].filter(Boolean)));
      return h('div.set-row', {}, h('span.set-ic', {}, icon('Outlined.Extension', 24)), textBlock(a.name, [a.version, new URL(a.base).host, a.requiresLossless && t('bitchord_addon_lossless_route')].filter(Boolean).join(' • ')), sw, more);
    })), button(t('bitchord_addon_add'), add, 'tonal wide', 'Default.Add'));
  };
  const add = () => prompt({ title: t('bitchord_addon_add'), label: t('bitchord_addon_url'), hint: t('x_untrusted'), type: 'url', ok: t('add'), async onok(v) {
    let addon;
    try {
      addon = await addons.inspect(v);
    } catch (e) {
      throw new Error(t({ address: 'bitchord_addon_invalid_url', manifest: 'bitchord_addon_invalid_manifest' }[e.message] || (e.status === 401 || e.status === 403 ? 'bitchord_addon_auth' : 'bitchord_addon_network')));
    }
    if (settings.bitChordAddons.some((a) => a.base === addon.base)) throw new Error(t('bitchord_addon_duplicate'));
    edit((l) => [...l, addon]);
  } });
  paint();
  return bind(el, 'setting:bitChordAddons', paint);
}

export function settingsScreen({ page = 'root' }) {
  const p = PAGES[page] || PAGES.root;
  const body = h('div.settings', {}, p.body());
  const el = h('div.screen', {}, topBar(p.title()), body);
  if (p.live) bind(el, p.live, () => setTimeout(() => body.replaceChildren(...p.body().filter(Boolean))));
  return el;
}
