/**
 * Moving around the library: rail arrows, keyboard, watched state, "surprise me",
 * dropped files and the help dialog. Runs after renderer.js and shares its globals.
 */
(function () {
  'use strict';

  const help = $('helpDialog');
  const watchedButton = $('watchedButton'), restartButton = $('detailsRestart');
  const isWatched = (movie) => Boolean(window.Collections?.finished(movie));

  // ---- Rails -------------------------------------------------------------------

  function addArrows(section, rail) {
    const arrows = [-1, 1].map((side) => {
      const button = document.createElement('button');
      button.className = 'rail-arrow ' + (side < 0 ? 'left' : 'right');
      Icons.set(button, side < 0 ? 'left' : 'right');
      button.tabIndex = -1;
      button.setAttribute('aria-label', side < 0 ? 'Ver anteriores' : 'Ver más');
      button.addEventListener('click', () => rail.scrollBy({ left: side * rail.clientWidth * 0.8, behavior: 'smooth' }));
      section.appendChild(button);
      return button;
    });
    const update = () => {
      arrows[0].hidden = rail.scrollLeft < 8;
      arrows[1].hidden = rail.scrollLeft + rail.clientWidth > rail.scrollWidth - 8;
    };
    rail.addEventListener('scroll', update, { passive: true });
    section.addEventListener('mouseenter', update);
    arrows.forEach((arrow) => { arrow.hidden = true; });
  }

  /** The card of another row closest to the current one on screen. */
  function cardInRow(row, x) {
    const distance = (card) => {
      const box = card.getBoundingClientRect();
      return Math.abs(box.left + box.width / 2 - x);
    };
    return [...row.querySelectorAll('.movie-card')].reduce((best, card) => (!best || distance(card) < distance(best) ? card : best), null);
  }

  function moveFocus(key) {
    const current = document.activeElement?.closest?.('.movie-card');
    const lines = [...rows.querySelectorAll('.row')];
    let target = null;
    if (!current) target = key === 'ArrowDown' ? lines[0]?.querySelector('.movie-card') : null;
    else if (key === 'ArrowLeft') target = current.previousElementSibling;
    else if (key === 'ArrowRight') target = current.nextElementSibling;
    else {
      const line = lines[lines.indexOf(current.closest('.row')) + (key === 'ArrowDown' ? 1 : -1)];
      const box = current.getBoundingClientRect();
      if (line) target = cardInRow(line, box.left + box.width / 2);
    }
    if (!target) return false;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    return true;
  }

  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.matches('input, select')) return;
    if (document.querySelector('dialog[open]')) return;
    if (event.key === '?') {
      event.preventDefault();
      help.showModal();
      return;
    }
    if (!playerOverlay.classList.contains('hidden')) return;
    if (event.key.startsWith('Arrow') && moveFocus(event.key)) event.preventDefault();
  });

  $('searchInput').addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      event.target.blur();
      moveFocus('ArrowDown');
    } else if (event.key === 'Escape') {
      event.target.value = state.query = '';
      event.target.blur();
      render();
    }
  });

  // ---- Details -------------------------------------------------------------------

  function showDetails(movie) {
    const started = movie.progress?.seconds > 5 && !isWatched(movie);
    Icons.set($('detailsPlay'), 'play', started ? 'Continuar desde ' + formatTime(movie.progress.seconds) : 'Reproducir');
    $('detailsPlay').disabled = Boolean(movie.unreadable);
    restartButton.classList.toggle('hidden', !started);
    watchedButton.classList.toggle('hidden', Boolean(movie.unreadable));
    Icons.set(watchedButton, isWatched(movie) ? 'restart' : 'check', isWatched(movie) ? 'Marcar como no vista' : 'Marcar como vista');
  }

  restartButton.addEventListener('click', () => state.details && playMovie(state.details, { fromStart: true }));
  watchedButton.addEventListener('click', async () => {
    const movie = state.details;
    if (!movie) return;
    const progress = await window.myMovies.setWatched(movie.id, !isWatched(movie));
    movie.progress = progress;
    const stored = state.movies.find((item) => item.id === movie.id);
    if (stored) stored.progress = progress;
    showDetails(movie);
    render();
  });

  // A click on the dark area around a dialog closes it; the pause avoids closing on a double click.
  let openedAt = 0;
  for (const dialog of document.querySelectorAll('dialog')) {
    new MutationObserver(() => { if (dialog.open) openedAt = Date.now(); })
      .observe(dialog, { attributes: true, attributeFilter: ['open'] });
    dialog.addEventListener('click', (event) => {
      if (event.target !== dialog || Date.now() - openedAt < 400) return;
      const box = dialog.getBoundingClientRect();
      const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
      if (!inside) dialog.close();
    });
  }
  $('helpButton').addEventListener('click', () => help.showModal());
  document.querySelector('[data-close-help]').addEventListener('click', () => help.close());

  // ---- Surprise me -----------------------------------------------------------------

  $('surpriseButton').addEventListener('click', () => {
    // An episode picked at random would spoil its series.
    const playable = state.movies.filter((movie) => !movie.unreadable && !movie.episode);
    const fresh = playable.filter((movie) => !movie.progress);
    const pool = fresh.length ? fresh : playable;
    if (!pool.length) return showToast('Añade películas a tu biblioteca para que pueda elegir una.');
    playMovie(pool[Math.floor(Math.random() * pool.length)]);
  });

  // ---- Drag and drop ------------------------------------------------------------------

  const hint = $('dropHint');
  let depth = 0;
  const hasFiles = (event) => [...(event.dataTransfer?.types || [])].includes('Files');
  document.addEventListener('dragenter', (event) => {
    if (!hasFiles(event)) return;
    depth += 1;
    hint.classList.remove('hidden');
  });
  document.addEventListener('dragleave', (event) => {
    if (!hasFiles(event)) return;
    depth = Math.max(0, depth - 1);
    if (!depth) hint.classList.add('hidden');
  });
  document.addEventListener('dragover', (event) => event.preventDefault());
  document.addEventListener('drop', async (event) => {
    event.preventDefault();
    depth = 0;
    hint.classList.add('hidden');
    const files = [...(event.dataTransfer?.files || [])];
    if (!files.length) return;
    const result = await window.myMovies.openDropped(files);
    if (result.folders) setData(await window.myMovies.getState());
    if (!result.folders && !result.video) showToast('Eso no es una carpeta ni un video compatible.');
  });

  window.myMovies.toolsReady().then((ready) => {
    if (!ready) $('toolsWarning').classList.remove('hidden');
  });

  window.Browse = { addArrows, showDetails, moveFocus };
})();
