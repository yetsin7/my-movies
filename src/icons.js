/** One icon family for the whole interface: 24 px outlines that follow the text colour. */
(function () {
  'use strict';

  const solid = (body) => '<g fill="currentColor" stroke="none">' + body + '</g>';
  const back = '<path d="M4 4v5h5"/><path d="M4.6 9A8.5 8.5 0 1 1 3.5 13"/>';
  const ICONS = {
    play: solid('<path d="M7 4.6v14.8c0 .9 1 1.4 1.7.9l11-7.4a1.1 1.1 0 0 0 0-1.8l-11-7.4C8 3.2 7 3.7 7 4.6Z"/>'),
    pause: solid('<rect x="5.5" y="4" width="4.5" height="16" rx="1.4"/><rect x="14" y="4" width="4.5" height="16" rx="1.4"/>'),
    next: solid('<path d="M5 5.2v13.6c0 .8.9 1.3 1.5.8L15 13v5.5a1.2 1.2 0 0 0 2.5 0v-13a1.2 1.2 0 0 0-2.5 0V11L6.5 4.4C5.9 3.9 5 4.4 5 5.2Z"/>'),
    previous: solid('<path d="M19 5.2v13.6c0 .8-.9 1.3-1.5.8L9 13v5.5a1.2 1.2 0 0 1-2.5 0v-13a1.2 1.2 0 0 1 2.5 0V11l8.5-6.6c.6-.5 1.5 0 1.5.8Z"/>'),
    back,
    forward: '<g transform="matrix(-1 0 0 1 24 0)">' + back + '</g>',
    volume: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/>',
    muted: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5Z"/><path d="m16 9.5 5 5m0-5-5 5"/>',
    fullscreen: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
    exitFullscreen: '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>',
    subtitles: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 11h4M14 11h3M7 15h2M12 15h5"/>',
    size: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><rect x="7.5" y="8.5" width="9" height="7" rx="1.5"/>',
    intro: '<path d="M4 6v12M20 6v12"/><path d="M8 12h8m-3-3 3 3-3 3"/>',
    cover: '<rect x="3" y="4.5" width="18" height="15" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m4 17 5-4.5 3.5 3L16 12l5 4.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
    refresh: '<path d="M20 5v5h-5"/><path d="M19.4 10A8 8 0 1 0 20 13.5"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.8v.1"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2.2 2.5h7.3A2.5 2.5 0 0 1 21 10v6.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 16.5Z"/>',
    dice: '<rect x="4" y="4" width="16" height="16" rx="4"/>' + solid('<circle cx="9" cy="9" r="1.4"/><circle cx="15" cy="9" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="9" cy="15" r="1.4"/><circle cx="15" cy="15" r="1.4"/>'),
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.1"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    arrowLeft: '<path d="M20 12H4m6-6-6 6 6 6"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>',
    up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
    down: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
    heart: solid('<path d="M12 20.3 4.7 13A4.9 4.9 0 0 1 11.6 6l.4.4.4-.4a4.9 4.9 0 0 1 6.9 7Z"/>'),
    restart: '<path d="M4 4v5h5"/><path d="M4.6 9A8.5 8.5 0 1 1 3.5 13"/>',
    speed: '<path d="M4.5 18a9 9 0 1 1 15 0"/><path d="m12 13.5 4-4.5"/>',
    aspect: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M7 12V9h3M17 12v3h-3"/>',
    floating: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><rect x="12" y="12" width="6.5" height="5" rx="1"/>',
    film: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M8 4.5v15M16 4.5v15M3 9.5h5M3 14.5h5M16 9.5h5M16 14.5h5"/>'
  };

  const svg = (name) => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
    + 'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';

  /** Replaces the content of an element with an icon and, optionally, its text. */
  function set(element, name, text) {
    element.innerHTML = svg(name);
    if (!text) return;
    const label = document.createElement('span');
    label.textContent = text;
    element.append(label);
  }

  for (const element of document.querySelectorAll('[data-icon]')) element.insertAdjacentHTML('afterbegin', svg(element.dataset.icon));
  window.Icons = { svg, set, has: (name) => name in ICONS };
})();
