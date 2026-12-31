const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('myMovies', {
  chooseLibrary: () => ipcRenderer.invoke('library:choose'),
  getState: () => ipcRenderer.invoke('library:state'),
  removeFolder: (folder) => ipcRenderer.invoke('library:remove-folder', folder),
  rescan: () => ipcRenderer.invoke('library:rescan'),
  getMediaInfo: (movieId) => ipcRenderer.invoke('movie:info', movieId),
  audioStreamUrl: (movieId, trackIndex, startSeconds) =>
    ipcRenderer.invoke('movie:audio-stream-url', movieId, trackIndex, startSeconds),
  revealFile: (movieId) => ipcRenderer.invoke('movie:reveal', movieId),
  toggleFavorite: (movieId) => ipcRenderer.invoke('movie:favorite', movieId),
  setProgress: (movieId, seconds, duration) =>
    ipcRenderer.invoke('movie:progress', { movieId, seconds, duration }),
  setWatched: (movieId, watched) => ipcRenderer.invoke('movie:watched', movieId, watched),
  setPlaying: (active) => ipcRenderer.send('player:playing', active),
  toolsReady: () => ipcRenderer.invoke('app:tools'),
  openDropped: (files) => ipcRenderer.invoke('library:drop', files.map((file) => webUtils.getPathForFile(file))),
  setOrder: (name, ids) => ipcRenderer.invoke('library:set-order', name, ids),
  getHighlight: (movieId) => ipcRenderer.invoke('movie:highlight', movieId),
  setHighlight: (movieId, seconds) => ipcRenderer.invoke('movie:set-highlight', movieId, seconds),
  getIntro: (movieId) => ipcRenderer.invoke('movie:intro', movieId),
  setIntro: (movieId, range) => ipcRenderer.invoke('movie:set-intro', movieId, range),
  onLibraryUpdated: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('library:updated', handler);
    return () => ipcRenderer.removeListener('library:updated', handler);
  },
  onOpenExternal: (callback) => {
    const handler = (_event, movie, mates) => callback(movie, mates);
    ipcRenderer.on('player:open-external', handler);
    return () => ipcRenderer.removeListener('player:open-external', handler);
  },
  onSubtitles: (callback) => {
    const handler = (_event, movie) => callback(movie);
    ipcRenderer.on('player:subtitles', handler);
    return () => ipcRenderer.removeListener('player:subtitles', handler);
  },
  onScanProgress: (callback) => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('library:scan-progress', handler);
    return () => ipcRenderer.removeListener('library:scan-progress', handler);
  }
});
