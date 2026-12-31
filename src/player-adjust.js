/**
 * Player adjustments: picture size/position for projectors, and volume by mouse wheel,
 * touchpad, touch drag and arrow keys. Runs after renderer.js and shares its globals.
 */
(function () {
  'use strict';

  const VIEW_KEY = 'playerView';
  const VOLUME_KEY = 'playerVolumeBoost';
  const MAX_VOLUME = 2;
  const MIN_SIZE = 30;
  const VOLUME_STEP = 0.05;
  const DRAG_THRESHOLD = 12;

  const stage = $('playerStage'), panel = $('sizePanel'), hud = $('adjustHud');
  const sliders = { size: $('sizeSlider'), x: $('posXSlider'), y: $('posYSlider') };
  const defaults = { size: 100, x: 0, y: 0 };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // Media elements stop at 100%: above that a gain node amplifies, and a limiter keeps the peaks
  // from distorting. The separate audio element streams over http, so it has to load with CORS.
  audioPlayer.crossOrigin = 'anonymous';
  const audioContext = new AudioContext();
  const boost = audioContext.createGain();
  const limiter = audioContext.createDynamicsCompressor();
  limiter.threshold.value = -1;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.25;
  for (const element of [videoPlayer, audioPlayer]) {
    audioContext.createMediaElementSource(element).connect(boost);
    element.addEventListener('play', () => audioContext.resume());
  }
  boost.connect(limiter).connect(audioContext.destination);

  let view = { ...defaults };
  let hudTimer = null;
  let lastVolume = 1;

  function showHud(text) {
    hud.textContent = text;
    hud.classList.remove('hidden');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(() => hud.classList.add('hidden'), 900);
  }

  /** Unmuting after dragging the volume to zero must bring sound back, not stay silent. */
  function toggleMute() {
    if (!state.muted) lastVolume = state.volume || lastVolume;
    const silent = state.muted && state.volume === 0;
    if (silent) return setVolume(lastVolume, true);
    state.muted = !state.muted;
    videoPlayer.muted = state.externalAudio || state.muted;
    audioPlayer.muted = state.muted;
    updateMuteButton();
    showHud(state.muted ? 'Silencio' : 'Volumen ' + Math.round(state.volume * 100) + '%');
  }

  /** Shrinks only the picture; x/y (-100..100) slide it inside the free black margin. */
  function setView(next, announce) {
    view = {
      size: clamp(Math.round(next.size), MIN_SIZE, 100),
      x: clamp(Math.round(next.x), -100, 100),
      y: clamp(Math.round(next.y), -100, 100)
    };
    const free = (100 - view.size) / 2;
    stage.style.transform = `translate(${view.x * free / 100}%, ${view.y * free / 100}%) scale(${view.size / 100})`;
    for (const key of Object.keys(sliders)) sliders[key].value = String(view[key]);
    $('sizeValue').textContent = view.size + '%';
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
    if (announce) showHud('Tamaño ' + view.size + '%');
  }

  function setVolume(value, announce) {
    state.volume = Math.round(clamp(value, 0, MAX_VOLUME) * 100) / 100;
    state.muted = state.volume === 0;
    if (state.volume) lastVolume = state.volume;
    videoPlayer.volume = audioPlayer.volume = Math.min(1, state.volume);
    boost.gain.value = Math.max(1, state.volume);
    videoPlayer.muted = state.externalAudio || state.muted;
    audioPlayer.muted = state.muted;
    volumeSlider.value = String(state.volume);
    volumeSlider.style.setProperty('--fill', state.volume / MAX_VOLUME * 100 + '%');
    updateMuteButton();
    localStorage.setItem(VOLUME_KEY, String(state.volume));
    if (announce) showHud('Volumen ' + Math.round(state.volume * 100) + '%');
  }

  const isOpen = () => !panel.classList.contains('hidden');
  function close() { panel.classList.add('hidden'); }
  function toggle() { panel.classList.toggle('hidden'); }

  const storedVolume = Number.parseFloat(localStorage.getItem(VOLUME_KEY));
  setVolume(Number.isFinite(storedVolume) ? storedVolume : MAX_VOLUME, false);
  try { setView({ ...defaults, ...JSON.parse(localStorage.getItem(VIEW_KEY)) }, false); }
  catch { setView(defaults, false); }

  $('sizeButton').addEventListener('click', toggle);
  $('sizeReset').addEventListener('click', () => setView(defaults, true));
  for (const [key, slider] of Object.entries(sliders)) {
    slider.addEventListener('input', () => setView({ ...view, [key]: Number(slider.value) }, key === 'size'));
  }
  volumeSlider.addEventListener('input', () => setVolume(Number(volumeSlider.value), true));

  // Wheel and two-finger touchpad scroll change the volume. A touchpad pinch arrives as
  // ctrl+wheel, so it resizes the picture instead.
  playerOverlay.addEventListener('wheel', (event) => {
    if (event.target.closest('.size-panel, .player-context-menu, dialog')) return;
    event.preventDefault();
    const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
    if (event.ctrlKey) setView({ ...view, size: view.size - clamp(pixels, -50, 50) / 5 }, true);
    else setVolume(state.volume - clamp(pixels, -100, 100) / 100 * VOLUME_STEP, true);
  }, { passive: false });

  // Touch screens: drag a finger up or down over the picture.
  let drag = null;
  let swallowClick = false;
  playerOverlay.addEventListener('pointerdown', (event) => {
    swallowClick = false;
    if (event.pointerType !== 'touch' || event.target.closest('.player-controls, .player-center, .player-top')) return;
    drag = { id: event.pointerId, y: event.clientY, volume: state.volume, moved: false };
  });
  playerOverlay.addEventListener('pointermove', (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const distance = drag.y - event.clientY;
    if (!drag.moved && Math.abs(distance) < DRAG_THRESHOLD) return;
    drag.moved = true;
    setVolume(drag.volume + distance / (window.innerHeight * 0.6), true);
  });
  const endDrag = () => { swallowClick = Boolean(drag?.moved); drag = null; };
  playerOverlay.addEventListener('pointerup', endDrag);
  playerOverlay.addEventListener('pointercancel', endDrag);
  // Capture phase: a finished volume drag must not also toggle play/pause.
  playerOverlay.addEventListener('click', (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.stopImmediatePropagation();
  }, true);

  document.addEventListener('keydown', (event) => {
    if (playerOverlay.classList.contains('hidden') || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('dialog[open]')) return;
    const onField = event.target.matches('input, select');
    if (!onField && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      setVolume(state.volume + (event.key === 'ArrowUp' ? VOLUME_STEP : -VOLUME_STEP), true);
    } else if (event.key === '+' || event.key === '-') {
      setView({ ...view, size: view.size + (event.key === '+' ? 2 : -2) }, true);
    } else if (event.key === '0') {
      setView(defaults, true);
    }
  });

  window.PlayerAdjust = { isOpen, close, toggle, toggleMute, showHud, output: limiter };
})();
