/**
 * Sound output of the player: which speakers, TV or projector it plays on. The sound goes through
 * the AudioContext of player-adjust.js, so the device is chosen there and not on the video element.
 */
(function () {
  'use strict';

  const KEY = 'audioOutput';
  const context = window.PlayerAdjust.output.context;
  // "default" and "communications" are aliases Chromium adds; '' already means "follow Windows".
  const ALIASES = new Set(['default', 'communications']);

  let chosen = localStorage.getItem(KEY) || '';
  let devices = [];
  let queue = Promise.resolve();

  /**
   * Opens the chosen device again from scratch: after a TV or projector is plugged in, the context
   * can stay attached to the previous one. A device that is gone falls back to the Windows default.
   */
  function apply() {
    queue = queue.then(async () => {
      devices = (await navigator.mediaDevices.enumerateDevices())
        .filter((device) => device.kind === 'audiooutput' && !ALIASES.has(device.deviceId));
      const id = devices.some((device) => device.deviceId === chosen) ? chosen : '';
      await context.setSinkId({ type: 'none' });
      await context.setSinkId(id);
    }).catch((error) => console.error('No se pudo cambiar la salida de sonido', error));
    return queue;
  }

  function choose(id) {
    chosen = id;
    localStorage.setItem(KEY, id);
    return apply();
  }

  /** [deviceId, name] pairs for the list in the player; the first one follows Windows. */
  function list() {
    return [['', 'Predeterminado de Windows'],
      ...devices.map((device, index) => [device.deviceId, device.label || 'Salida ' + (index + 1)])];
  }

  const selected = () => (devices.some((device) => device.deviceId === chosen) ? chosen : '');

  /**
   * Three rising notes on the chosen output. They go straight to the device, past the player
   * volume and mute, so silence here means the problem is in the TV or projector itself.
   */
  async function test() {
    await queue;
    await context.resume();
    const start = context.currentTime + 0.05;
    [523, 659, 784].forEach((frequency, index) => {
      const note = context.createOscillator(), gain = context.createGain();
      const at = start + index * 0.35;
      note.frequency.value = frequency;
      // Fading in and out avoids a click at both ends of the note.
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.3, at + 0.02);
      gain.gain.linearRampToValueAtTime(0, at + 0.32);
      note.connect(gain).connect(context.destination);
      note.start(at);
      note.stop(at + 0.33);
    });
  }

  navigator.mediaDevices.addEventListener('devicechange', apply);
  document.getElementById('testOutput').addEventListener('click', test);
  apply();

  window.AudioOutput = { apply, choose, list, selected, test };
})();
