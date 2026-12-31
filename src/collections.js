/**
 * Collections menu and ordering, automatic next movie, "continue watching" and the
 * action preview of the home hero. Runs after renderer.js and shares its globals.
 */
(function () {
  'use strict';

  const PREVIEW_SECONDS = 30;
  const NEXT_DELAY = 8;
  const byId = (id) => state.movies.find((movie) => movie.id === id);
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const actionButton = (className, text, onClick) => {
    const button = element('button', className, text);
    button.addEventListener('click', onClick);
    return button;
  };
  const iconButton = (className, icon, onClick, text) => {
    const button = actionButton(className, '', onClick);
    Icons.set(button, icon, text);
    return button;
  };
  const finished = (movie) => Boolean(movie.progress?.duration) && movie.progress.seconds >= movie.progress.duration * 0.95;
  const label = (collection) => (collection.ordered ? 'Mundo ' : '') + collection.name;

  function collectionOf(movie) {
    return state.collections.find((collection) => collection.ids.includes(movie?.id));
  }

  function neighbour(movie, step) {
    // A video opened from the Explorer follows the order of its own folder.
    const list = collectionOf(movie)?.ids.map(byId) || state.folderMates || [];
    const position = list.findIndex((item) => item?.id === movie?.id);
    if (position < 0) return null;
    // A file still being copied cannot be played: go on to the next one that can.
    for (let index = position + step; index >= 0 && index < list.length; index += step) {
      const candidate = list[index];
      if (candidate && !candidate.unreadable) return candidate;
    }
    return null;
  }

  /** Most recently watched first; a finished movie is replaced by the one that follows it. */
  function continueList() {
    const watched = state.movies.filter((movie) => movie.progress?.seconds > 5)
      .sort((a, b) => (b.progress.updatedAt || 0) - (a.progress.updatedAt || 0));
    const result = [];
    for (const movie of watched) {
      let candidate = movie;
      while (candidate && finished(candidate)) candidate = neighbour(candidate, 1);
      if (candidate && !result.includes(candidate)) result.push(candidate);
    }
    return result;
  }

  // ---- Menu and collection view -------------------------------------------

  function renderMenu() {
    const menu = $('collectionMenu');
    menu.innerHTML = '';
    for (const collection of byRecency()) {
      const view = 'collection:' + collection.name;
      const button = actionButton('collection-chip' + (state.currentView === view ? ' active' : ''), '', () => {
        state.currentView = state.currentView === view ? 'home' : view;
        document.querySelectorAll('.nav-link').forEach((link) =>
          link.classList.toggle('active', link.dataset.view === state.currentView));
        render();
      });
      const cover = collection.ids.map(byId).find((movie) => movie && img(movie, 1));
      if (cover) button.style.setProperty('--cover', 'url("' + img(cover, 1) + '")');
      button.append(element('strong', '', label(collection)),
        element('span', '', collection.ids.length + (collection.ids.length === 1 ? ' título' : ' títulos')));
      menu.appendChild(button);
    }
  }

  /** Collections watched most recently go first. */
  function byRecency() {
    const last = (collection) => Math.max(0, ...collection.ids.map((id) => byId(id)?.progress?.updatedAt || 0));
    return [...state.collections].sort((a, b) => last(b) - last(a));
  }

  /** Alternates unwatched titles of each ordered collection, so other universes show up too. */
  function suggestions(exclude) {
    const queues = byRecency().filter((collection) => collection.ordered).reverse()
      .map((collection) => collection.ids.map(byId)
        .filter((movie) => movie && !movie.unreadable && !movie.progress && !exclude.includes(movie)).slice(0, 6));
    const mix = [];
    for (let turn = 0; turn < 6; turn += 1) {
      for (const queue of queues) if (queue[turn]) mix.push(queue[turn]);
    }
    return mix.slice(0, 14);
  }

  function addHomeRows() {
    const resume = continueList();
    const current = resume[0];
    const extra = [];
    let around = [];
    if (current) {
      const sides = [[neighbour(current, -1), 'Anterior'], [neighbour(current, 1), 'Siguiente']].filter(([movie]) => movie);
      around = sides.map(([movie]) => movie);
      if (sides.length) {
        const row = makeRow('Antes y después de ' + current.title, around);
        row.querySelectorAll('.movie-card').forEach((card, index) =>
          card.appendChild(element('span', 'side-label', sides[index][1])));
        extra.push(row);
      }
    }
    const mix = suggestions([...resume, ...around]);
    if (mix.length) extra.push(makeRow('Sugerencias para ti', mix));
    const first = rows.firstElementChild;
    if (resume.length && first) first.after(...extra);
    else rows.prepend(...extra);
  }

  async function saveOrder(collection, ids) {
    setData(await window.myMovies.setOrder(collection.name, ids));
  }

  function move(collection, index, target) {
    if (target < 0 || target >= collection.ids.length || target === index) return;
    const ids = [...collection.ids];
    ids.splice(target, 0, ids.splice(index, 1)[0]);
    saveOrder(collection, ids);
  }

  function orderRow(collection, movie, index) {
    const item = element('li', 'order-item' + (finished(movie) ? ' watched' : ''));
    const position = element('input', 'order-position');
    position.type = 'number';
    position.min = '1';
    position.max = String(collection.ids.length);
    position.value = String(index + 1);
    position.setAttribute('aria-label', 'Posición de ' + movie.title);
    position.addEventListener('change', () =>
      move(collection, index, Math.min(collection.ids.length, Math.max(1, Number(position.value) || 1)) - 1));
    const image = element('img');
    if (img(movie, 0)) image.src = img(movie, 0);
    image.alt = '';
    image.loading = 'lazy';
    const text = element('div', 'order-text');
    const series = movie.series ? movie.filename.replace(/\.[^.]+$/, '') : '';
    text.append(element('strong', '', series ? movie.series.replace(/^\s*\d+\s*[.\-_)]\s*/, '') + ' · ' + series : movie.title),
      element('span', '', [movie.number && 'N.º ' + movie.number, movie.year, humanDuration(movie.duration),
        finished(movie) && 'Vista'].filter(Boolean).join('  •  ')));
    const up = iconButton('order-button', 'up', () => move(collection, index, index - 1));
    up.title = 'Subir';
    up.disabled = index === 0;
    const down = iconButton('order-button', 'down', () => move(collection, index, index + 1));
    down.title = 'Bajar';
    down.disabled = index === collection.ids.length - 1;
    const play = iconButton('order-button play', 'play', () => playMovie(movie));
    play.title = 'Reproducir';
    item.append(position, image, text, up, down, play);
    return item;
  }

  function missingSection(collection, query) {
    const section = element('details', 'missing');
    section.open = true;
    section.appendChild(element('summary', '', 'Te faltan ' + collection.missing.length + ' de ' + collection.total + ' títulos de tu lista'));
    const list = element('ul');
    for (const entry of collection.missing) {
      if (query && !plain(entry.title).includes(query)) continue;
      list.appendChild(element('li', '', entry.number + '. ' + entry.title + ' (' + entry.year + ')'));
    }
    section.appendChild(list);
    return section;
  }

  function renderCollection(name) {
    const collection = state.collections.find((entry) => entry.name === name);
    if (!collection) return false;
    const query = plain(state.query);
    const movies = collection.ids.map(byId).filter(Boolean);
    const next = continueList().find((movie) => collection.ids.includes(movie.id))
      || movies.find((movie) => !movie.unreadable && !finished(movie)) || movies.find((movie) => !movie.unreadable);
    $('viewTitle').textContent = label(collection);

    const toolbar = element('div', 'order-toolbar');
    if (next) toolbar.appendChild(iconButton('play-button', 'play', () => playMovie(next), (next.progress ? 'Continuar: ' : 'Empezar: ') + next.title));
    const reset = actionButton('secondary', 'Ordenar automáticamente', () => saveOrder(collection, []));
    reset.disabled = !collection.manual;
    toolbar.append(reset, element('span', 'muted', collection.manual
      ? 'Orden personalizado guardado.'
      : 'Orden automático por número. Usa las flechas o escribe la posición para cambiarlo.'));

    const list = element('ol', 'order-list');
    movies.forEach((movie, index) => {
      if (!query || plain(movie.title + ' ' + movie.filename).includes(query)) {
        list.appendChild(orderRow(collection, movie, index));
      }
    });
    rows.innerHTML = '';
    rows.append(toolbar, list);
    if (collection.missing.length) rows.appendChild(missingSection(collection, query));
    return true;
  }

  // ---- Previous / next ------------------------------------------------------

  let countdown = null;

  function cancelNext() {
    clearInterval(countdown);
    countdown = null;
    $('nextUp').classList.add('hidden');
  }

  function playNeighbour(step) {
    const target = neighbour(state.activeMovie, step);
    if (!target) return;
    saveProgress();
    cancelNext();
    playMovie(target);
  }

  /** Also called when the library changes: the next film may have just been found. */
  function refreshNav() {
    const following = neighbour(state.activeMovie, 1);
    $('nextLabel').classList.toggle('hidden', !following);
    if (following) $('nextLabel').querySelector('strong').textContent = following.title;
    for (const [id, step, text] of [['prevMovie', -1, 'Anterior'], ['nextMovie', 1, 'Siguiente']]) {
      const target = neighbour(state.activeMovie, step);
      $(id).disabled = !target;
      $(id).title = target ? text + ': ' + target.title : 'No hay ' + text.toLowerCase();
    }
  }

  function updatePlayerNav() {
    cancelNext();
    dismissedFor = null;
    refreshNav();
  }

  // ---- Suggestion during the end credits ---------------------------------------

  const CREDITS_SHARE = 0.05, CREDITS_MAX = 420, CREDITS_MIN = 20;
  let dismissedFor = null;

  /** Proposes the next film without a countdown: many have scenes after the credits. */
  function suggestNearEnd() {
    if (countdown || !videoPlayer.duration) return;
    const left = videoPlayer.duration - videoPlayer.currentTime;
    const credits = Math.max(CREDITS_MIN, Math.min(CREDITS_MAX, videoPlayer.duration * CREDITS_SHARE));
    const target = left < credits && dismissedFor !== state.activeMovie?.id ? neighbour(state.activeMovie, 1) : null;
    $('nextUp').classList.toggle('hidden', !target);
    if (!target) return;
    $('nextCount').textContent = 'A continuación';
    $('nextTitle').textContent = target.title;
  }

  function offerNext() {
    const target = neighbour(state.activeMovie, 1);
    if (!target || dismissedFor === state.activeMovie?.id) return;
    let seconds = NEXT_DELAY;
    const show = () => { $('nextCount').textContent = 'Siguiente en ' + seconds + ' s'; };
    $('nextTitle').textContent = target.title;
    $('nextUp').classList.remove('hidden');
    show();
    clearInterval(countdown);
    countdown = setInterval(() => {
      seconds -= 1;
      if (seconds <= 0) playNeighbour(1);
      else show();
    }, 1000);
  }

  $('prevMovie').addEventListener('click', () => playNeighbour(-1));
  $('nextMovie').addEventListener('click', () => playNeighbour(1));
  $('nextPlay').addEventListener('click', () => playNeighbour(1));
  $('nextLabel').addEventListener('click', () => playNeighbour(1));
  $('nextCancel').addEventListener('click', () => {
    dismissedFor = state.activeMovie?.id;
    cancelNext();
  });
  videoPlayer.addEventListener('timeupdate', suggestNearEnd);
  videoPlayer.addEventListener('ended', offerNext);
  videoPlayer.addEventListener('play', cancelNext);

  // ---- Hero preview scene ----------------------------------------------------

  function refreshPreview() {
    previewMovie = null;
    showPreview(state.hero);
  }

  $('setSceneButton').addEventListener('click', async () => {
    if (!state.activeMovie) return;
    const saved = await window.myMovies.setHighlight(state.activeMovie.id, videoPlayer.currentTime);
    showPlaybackNotice(saved === null
      ? 'Solo las películas de tu biblioteca pueden tener escena de portada.'
      : 'La portada de esta película empezará en ' + formatTime(saved) + '.');
    refreshPreview();
  });
  $('autoSceneButton').addEventListener('click', async () => {
    if (!state.details) return;
    await window.myMovies.setHighlight(state.details.id, null);
    $('autoSceneButton').textContent = 'Se usará la escena automática';
    $('autoSceneButton').disabled = true;
    refreshPreview();
  });

  // ---- Hero action preview ----------------------------------------------------

  const preview = $('heroPreview');
  let previewMovie = null;
  let previewStart = 0;
  let heroInView = true;

  function syncPreview() {
    const allowed = heroInView && !document.hidden && playerOverlay.classList.contains('hidden')
      && !document.querySelector('dialog[open]') && preview.getAttribute('src');
    if (allowed) preview.play().catch(() => {});
    else preview.pause();
  }

  function stopPreview() {
    preview.classList.remove('visible');
    preview.removeAttribute('src');
    preview.load();
  }

  /** Plays the most intense moment of the hero movie, muted; the still image stays if it cannot. */
  async function showPreview(movie) {
    if (previewMovie === movie?.id) return syncPreview();
    previewMovie = movie?.id || null;
    stopPreview();
    if (!movie) return;
    const start = await window.myMovies.getHighlight(movie.id).catch(() => null);
    if (previewMovie !== movie.id || start === null) return;
    previewStart = start;
    preview.src = movie.mediaUrl + '#t=' + start;
    syncPreview();
  }

  preview.muted = true;
  preview.addEventListener('playing', () => preview.classList.add('visible'));
  preview.addEventListener('error', () => preview.classList.remove('visible'));
  preview.addEventListener('timeupdate', () => {
    if (preview.currentTime > previewStart + PREVIEW_SECONDS) preview.currentTime = previewStart;
  });
  new IntersectionObserver(([entry]) => {
    heroInView = entry.intersectionRatio > 0.25;
    syncPreview();
  }, { threshold: [0, 0.25, 0.5] }).observe($('hero'));
  document.addEventListener('visibilitychange', syncPreview);
  new MutationObserver(syncPreview).observe(playerOverlay, { attributes: true, attributeFilter: ['class'] });
  for (const dialog of document.querySelectorAll('dialog')) {
    new MutationObserver(syncPreview).observe(dialog, { attributes: true, attributeFilter: ['open'] });
  }

  window.Collections = { addHomeRows, renderMenu, renderCollection, continueList, finished, playNeighbour, refreshNav, updatePlayerNav, cancelNext, showPreview };
  render();
})();
