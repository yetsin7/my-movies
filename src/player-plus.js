/**
 * Player extras: frame preview on the seek bar, remembered audio and subtitle language,
 * subtitle size and timing, and extra shortcuts. Runs after renderer.js and shares its globals.
 */
(function () {
  'use strict';

  const LANGUAGE_KEY = 'trackLanguages';
  const STYLE_KEY = 'subtitleStyle';
  const DELAY_KEY = 'subtitleDelays';
  const MAX_DELAYS = 200;
  const ALIASES = { spa: 'es', eng: 'en', fra: 'fr', fre: 'fr', deu: 'de', ger: 'de', ita: 'it', por: 'pt', jpn: 'ja' };
  const language = (code) => ALIASES[code] || String(code || 'und').split('-')[0];

  function read(key, fallback) {
    try { return { ...fallback, ...JSON.parse(localStorage.getItem(key)) }; } catch { return { ...fallback }; }
  }
  const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

  // ---- Remembered languages ----------------------------------------------------------

  const languages = read(LANGUAGE_KEY, { audio: null, subtitle: null });

  /** Track in the language chosen last time, or null to use the default of the file. */
  function preferredAudio(movie) {
    const tracks = movie.streams?.audio || [];
    if (!languages.audio || language(tracks[movie.defaultAudioTrack || 0]?.language) === languages.audio) return null;
    const index = tracks.findIndex((track) => language(track.language) === languages.audio);
    return index >= 0 ? index : null;
  }

  function rememberAudio(movie, index) {
    const code = language(movie.streams?.audio?.[index]?.language);
    if (code === 'und') return;
    languages.audio = code;
    write(LANGUAGE_KEY, languages);
  }

  function rememberSubtitle(movie, value) {
    if (value === '') languages.subtitle = null;
    else languages.subtitle = language(movie?.playableSubtitles?.[Number(value)]?.language);
    write(LANGUAGE_KEY, languages);
    applyDelay();
  }

  function selectSubtitle(value) {
    subtitleSelect.value = value;
    subtitleSelect.dispatchEvent(new Event('change'));
  }

  function toggleSubtitles() {
    const available = state.activeMovie?.playableSubtitles || [];
    if (!available.length) return window.PlayerAdjust.showHud('Sin subtítulos');
    const turnOn = subtitleSelect.value === '';
    const spanish = available.findIndex((item) => language(item.language) === 'es');
    selectSubtitle(turnOn ? String(Math.max(0, spanish)) : '');
    window.PlayerAdjust.showHud(turnOn ? 'Subtítulos activados' : 'Subtítulos desactivados');
  }

  // ---- Subtitle look and timing ----------------------------------------------------------

  const panel = $('tracksPanel');
  const size = $('subtitleSize'), delay = $('subtitleDelay'), box = $('subtitleBox');
  const defaults = { size: 100, box: false };
  let style = read(STYLE_KEY, defaults);
  let delays = read(DELAY_KEY, {});
  const shifted = new WeakMap();
  const sheet = document.head.appendChild(document.createElement('style'));

  function applyStyle() {
    sheet.textContent = '#videoPlayer::cue{font-size:' + style.size + '%;line-height:1.3;color:#fff;'
      + (style.box ? 'background:rgba(0,0,0,.72)' : 'background:transparent;text-shadow:0 0 4px #000,0 2px 6px #000,0 0 2px #000') + '}';
    size.value = String(style.size);
    box.checked = style.box;
    $('subtitleSizeValue').textContent = style.size + '%';
    write(STYLE_KEY, style);
  }

  /** Moves every cue of the visible track by the delay; positive shows the text later. */
  function applyDelay() {
    const seconds = delays[state.activeMovie?.id] || 0;
    delay.value = String(seconds);
    $('subtitleDelayValue').textContent = (seconds > 0 ? '+' : '') + seconds.toFixed(1) + ' s';
    for (const track of videoPlayer.textTracks) {
      if (track.mode !== 'showing' || !track.cues?.length) continue;
      const change = seconds - (shifted.get(track) || 0);
      if (!change) continue;
      // Moving a cue can reorder the live list, so walk over a copy.
      for (const cue of [...track.cues]) {
        cue.startTime += change;
        cue.endTime += change;
      }
      shifted.set(track, seconds);
    }
  }

  function setDelay(seconds) {
    const id = state.activeMovie?.id;
    if (!id) return;
    delete delays[id];
    if (seconds) delays[id] = seconds;
    delays = Object.fromEntries(Object.entries(delays).slice(-MAX_DELAYS));
    write(DELAY_KEY, delays);
    applyDelay();
  }

  /** Called when the tracks of a new movie have been attached. */
  function subtitlesReady(movie) {
    for (const track of videoPlayer.querySelectorAll('track')) track.addEventListener('load', applyDelay);
    const index = languages.subtitle
      ? (movie.playableSubtitles || []).findIndex((item) => language(item.language) === languages.subtitle) : -1;
    if (index >= 0) selectSubtitle(String(index));
    applyDelay();
    if (isOpen()) fillLists();
  }

  const isOpen = () => !panel.classList.contains('hidden');
  const close = () => panel.classList.add('hidden');
  /** Netflix-style list: every track in view, the active one ticked. */
  function fillList(list, items, selected, onPick) {
    list.replaceChildren(...items.map(([value, title, detail]) => {
      const button = document.createElement('button');
      button.className = 'track-option' + (value === selected ? ' active' : '');
      button.innerHTML = Icons.svg('check') + '<span></span><small></small>';
      button.querySelector('span').textContent = title;
      button.querySelector('small').textContent = detail || '';
      button.addEventListener('click', () => { onPick(value); fillLists(); });
      return button;
    }));
  }

  function fillLists() {
    const movie = state.activeMovie;
    const audio = (movie?.streams?.audio || []).map((track, index) => [String(index), humanLanguage(track.language),
      [track.title, track.codec?.toUpperCase(), track.layout].filter(Boolean).join(' · ')]);
    const subtitles = (movie?.playableSubtitles || []).map((item, index) => [String(index), humanLanguage(item.language), item.label]);
    fillList($('audioList'), audio.length ? audio : [['', 'Sin audio']], audio.length ? String(state.selectedAudioTrack) : '', (value) => {
      if (value === '' || value === String(state.selectedAudioTrack)) return;
      audioSelect.value = value;
      audioSelect.dispatchEvent(new Event('change'));
    });
    fillList($('subtitleList'), [['', subtitles.length ? 'Desactivados' : 'No disponibles'], ...subtitles], subtitleSelect.value, selectSubtitle);
    $('subtitlePanel').classList.toggle('hidden', !subtitles.length);
    fillList($('outputList'), window.AudioOutput.list(), window.AudioOutput.selected(),
      (id) => window.AudioOutput.choose(id).then(fillLists));
  }

  $('subtitleButton').addEventListener('click', () => {
    window.PlayerAdjust.close();
    fillLists();
    panel.classList.toggle('hidden');
    // The device list is read again each time, so a TV plugged in a moment ago shows up.
    if (isOpen()) window.AudioOutput.apply().then(fillLists);
  });
  $('sizeButton').addEventListener('click', close);
  size.addEventListener('input', () => { style.size = Number(size.value); applyStyle(); });
  box.addEventListener('change', () => { style.box = box.checked; applyStyle(); });
  delay.addEventListener('input', () => setDelay(Number(delay.value)));
  $('subtitleReset').addEventListener('click', () => {
    style = { ...defaults };
    applyStyle();
    setDelay(0);
  });
  applyStyle();

  // Sliders paint their filled part from --fill.
  const paint = (slider) => slider.style.setProperty('--fill', (slider.value - slider.min) / (slider.max - slider.min) * 100 + '%');
  const paintAll = () => document.querySelectorAll('.size-panel input[type=range]').forEach(paint);
  playerOverlay.addEventListener('input', paintAll);
  playerOverlay.addEventListener('click', () => requestAnimationFrame(paintAll));
  paintAll();

  // ---- Frame preview on the seek bar ----------------------------------------------------------

  const bar = $('seekBar'), bubble = $('seekPreview'), frame = $('seekFrame');
  let wanted = null;

  function showFrame() {
    if (wanted === null || frame.seeking || frame.readyState < HTMLMediaElement.HAVE_METADATA) return;
    if (Math.abs(frame.currentTime - wanted) > 0.5) frame.currentTime = wanted;
  }

  function releaseFrame() {
    wanted = null;
    bubble.classList.add('hidden');
    if (!frame.getAttribute('src')) return;
    frame.removeAttribute('src');
    frame.load();
  }

  bar.addEventListener('pointermove', (event) => {
    if (!videoPlayer.duration || !state.activeMovie) return;
    const area = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - area.left) / area.width));
    wanted = ratio * videoPlayer.duration;
    if (frame.getAttribute('src') !== state.activeMovie.mediaUrl) frame.src = state.activeMovie.mediaUrl;
    $('seekTime').textContent = formatTime(wanted);
    bubble.classList.remove('hidden');
    const half = bubble.offsetWidth / 2;
    bubble.style.left = Math.max(half, Math.min(area.width - half, ratio * area.width)) + 'px';
    showFrame();
  });
  bar.addEventListener('pointerleave', () => { wanted = null; bubble.classList.add('hidden'); });
  frame.addEventListener('loadedmetadata', showFrame);
  frame.addEventListener('seeked', showFrame);
  // A codec this engine cannot draw still gets the time label.
  frame.addEventListener('error', () => frame.classList.add('hidden'));
  frame.addEventListener('loadeddata', () => frame.classList.remove('hidden'));

  // ---- Screen, closing and shortcuts --------------------------------------------------------------

  videoPlayer.addEventListener('play', () => window.myMovies.setPlaying(true));
  for (const name of ['pause', 'ended', 'emptied']) {
    videoPlayer.addEventListener(name, () => window.myMovies.setPlaying(!videoPlayer.paused && !videoPlayer.ended));
  }
  window.addEventListener('pagehide', () => saveProgress());
  new MutationObserver(() => {
    if (!playerOverlay.classList.contains('hidden')) return;
    releaseFrame();
    close();
  }).observe(playerOverlay, { attributes: true, attributeFilter: ['class'] });

  const shortcuts = {
    m: () => toggleMute(),
    c: toggleSubtitles,
    n: () => window.Collections.playNeighbour(1),
    p: () => window.Collections.playNeighbour(-1),
    s: () => { if (!$('skipIntro').classList.contains('hidden')) $('skipIntro').click(); }
  };
  document.addEventListener('keydown', (event) => {
    if (playerOverlay.classList.contains('hidden') || event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    if (document.querySelector('dialog[open]') || event.target.matches('select')) return;
    shortcuts[event.key.toLowerCase()]?.();
  });

  window.PlayerPlus = { preferredAudio, rememberAudio, rememberSubtitle, subtitlesReady, isOpen, close };
})();
