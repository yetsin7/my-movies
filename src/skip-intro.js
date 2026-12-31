/**
 * "Saltar intro". The range comes from the INTRO button, the file's chapters, or is learned
 * from repeated forward skips in the first minutes. It is only offered, never skipped alone.
 * Runs after renderer.js and shares its globals.
 */
(function () {
  'use strict';

  const LEARN_WINDOW = 480, BURST_GAP = 5000, CORRECTION_GAP = 8000;
  const skip = $('skipIntro'), reject = $('rejectIntro'), mark = $('markIntro'), forget = $('forgetIntroButton');
  let intro = null;
  let pendingStart = null;
  let request = 0;
  let burst = null;
  let skippedAt = 0;

  const isEpisode = (movie) => Boolean(movie?.episode);

  function update() {
    const time = videoPlayer.currentTime;
    const outside = !intro || time < intro.start || time >= intro.end - 1;
    skip.classList.toggle('hidden', outside);
    reject.classList.toggle('hidden', outside || intro.source !== 'learned');
  }

  /** The button stays lit while it waits for the end of the intro. */
  function setPending(start) {
    pendingStart = start;
    mark.classList.toggle('lit', start !== null);
    mark.title = start === null ? 'Marcar dónde empieza y termina la intro' : 'Marcar aquí el final de la intro';
  }

  async function save(movie, range) {
    const saved = await window.myMovies.setIntro(movie.id, range);
    if (state.activeMovie?.id === movie.id) {
      intro = saved;
      update();
    }
    return saved;
  }

  /** A run of forward skips has ended: remember it if it looks like the opening. */
  function learn() {
    if (!burst) return;
    const { movie, start, end, forwards } = burst;
    clearTimeout(burst.timer);
    burst = null;
    const length = end - start;
    if (forwards < 2 || length < 20 || length > 300) return;
    if (intro && intro.source !== 'learned') return;
    save(movie, { start: Math.floor(start), end: Math.floor(end), source: 'learned' });
    if (state.activeMovie?.id === movie.id) showPlaybackNotice('Aprendido: la próxima vez te ofreceré saltar este tramo.');
  }

  /** Called for every 15 s jump the user makes. */
  function noteSeek(seconds, from, to) {
    const movie = state.activeMovie;
    if (!movie) return;
    // Going back right after "Saltar intro" means it cut too much: shorten what was learned.
    if (seconds < 0 && Date.now() - skippedAt < CORRECTION_GAP && intro?.source === 'learned') {
      skippedAt = Date.now();
      if (to > intro.start + 5) save(movie, { start: intro.start, end: Math.floor(to), source: 'learned' });
      return;
    }
    if (!burst) {
      if (seconds < 0 || from > LEARN_WINDOW) return;
      burst = { movie, start: from, forwards: 0 };
    }
    clearTimeout(burst.timer);
    if (seconds > 0) burst.forwards += 1;
    burst.end = to;
    burst.timer = setTimeout(learn, BURST_GAP);
  }

  function reset() {
    learn();
    skippedAt = 0;
    intro = null;
    setPending(null);
    update();
  }

  /** Loads the range of the episode that has just been opened. */
  async function load(movie) {
    const current = ++request;
    reset();
    const found = await window.myMovies.getIntro(movie.id).catch(() => null);
    if (current === request) {
      intro = found;
      update();
    }
  }

  mark.addEventListener('click', async () => {
    const movie = state.activeMovie;
    if (!movie) return;
    const now = Math.floor(videoPlayer.currentTime);
    if (pendingStart === null) {
      setPending(now);
      showPlaybackNotice('Inicio de la intro en ' + formatTime(now) + '. Ve al final y pulsa otra vez el botón.');
      return;
    }
    if (now <= pendingStart) {
      setPending(null);
      showPlaybackNotice('Marca cancelada: el final debe ir después del inicio.');
      return;
    }
    const range = { start: pendingStart, end: now, source: 'mark' };
    setPending(null);
    clearTimeout(burst?.timer);
    burst = null;
    await save(movie, range);
    showPlaybackNotice(isEpisode(movie) ? 'Intro guardada para los episodios de esta serie.' : 'Intro guardada.');
  });

  skip.addEventListener('click', () => {
    if (intro) videoPlayer.currentTime = Math.min(intro.end, videoPlayer.duration || intro.end);
    skippedAt = Date.now();
    update();
  });

  reject.addEventListener('click', async () => {
    if (!state.activeMovie) return;
    await save(state.activeMovie, null);
    showPlaybackNotice('Entendido: olvidé ese tramo.');
  });

  forget.addEventListener('click', async () => {
    if (!state.details) return;
    await window.myMovies.setIntro(state.details.id, null);
    forget.textContent = 'Marca de intro borrada';
    forget.disabled = true;
  });

  videoPlayer.addEventListener('timeupdate', update);
  videoPlayer.addEventListener('seeked', update);

  window.SkipIntro = {
    load,
    noteSeek,
    flush: learn,
    showDetails(movie) {
      forget.textContent = 'Borrar marca de intro';
      forget.disabled = false;
    }
  };
})();
