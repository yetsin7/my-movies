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

  navigator.mediaDevices.addEventListener('devicechange', apply);
  apply();

  window.AudioOutput = { apply, choose, list, selected };
})();
