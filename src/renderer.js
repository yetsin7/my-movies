const state={folders:[],movies:[],collections:[],currentView:'home',query:'',hero:null,details:null,activeMovie:null,previewTimers:new Map(),muted:false,volume:1,externalAudio:false,selectedAudioTrack:0,rate:1,resumeFrom:0};const $=id=>document.getElementById(id);const emptyState=$('emptyState'),libraryView=$('libraryView'),rows=$('rows'),heroBackdrop=$('heroBackdrop'),heroTitle=$('heroTitle'),heroMeta=$('heroMeta'),detailsDialog=$('detailsDialog'),playerOverlay=$('playerOverlay'),videoPlayer=$('videoPlayer'),audioPlayer=new Audio(),subtitleSelect=$('subtitleSelect'),audioSelect=$('audioSelect'),volumeSlider=$('volumeSlider');

function formatTime(seconds){if(!Number.isFinite(seconds)||seconds<0)return'0:00';const total=Math.floor(seconds),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=String(total%60).padStart(2,'0');return h?h+':'+String(m).padStart(2,'0')+':'+s:m+':'+s}
/** "2 h 05 min": easier to judge at a glance than 2:05:33. */
function humanDuration(seconds){const minutes=Math.round((seconds||0)/60);if(minutes<1)return seconds?'1 min':'';const h=Math.floor(minutes/60);return h?h+' h '+String(minutes%60).padStart(2,'0')+' min':minutes+' min'}
function formatBytes(bytes){if(!bytes)return'';const u=['B','KB','MB','GB','TB'];let n=bytes,i=0;while(n>=1024&&i<u.length-1){n/=1024;i++}return n.toFixed(i>1?1:0)+' '+u[i]}
function resolution(movie){const v=movie.streams?.video?.[0];if(!v?.height)return'';if(v.height>=2100)return'4K';if(v.height>=1400)return'1440p';if(v.height>=1000)return'1080p';if(v.height>=700)return'720p';return v.height+'p'}
function fpsLabel(movie){const fps=movie.streams?.video?.[0]?.fps;if(!fps)return'';return Math.round(fps)+' FPS'}
function mediaBadges(movie){if(movie.unreadable)return['INCOMPLETA'];const result=[];const res=resolution(movie);if(res)result.push(res);if(movie.hdr)result.push(movie.hdr);const codec=movie.streams?.video?.[0]?.codec;if(codec)result.push(codec.toUpperCase());const fps=fpsLabel(movie);if(fps)result.push(fps);if((movie.streams?.audio?.length||0)>1)result.push(movie.streams.audio.length+' AUDIO');if((movie.playableSubtitles?.length||0)>0)result.push('CC');return result}
function meta(movie){return[movie.year,humanDuration(movie.duration),movie.extension?.replace('.','').toUpperCase(),formatBytes(movie.size)].filter(Boolean).join('  •  ')}
function img(movie,index=0){return movie.frames?.[index]||''}
function escapeHtml(value=''){return String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#039;'}[c]))}
function badgeMarkup(movie,limit=5){return mediaBadges(movie).slice(0,limit).map((b,i)=>'<span class="media-badge '+(i===0?'accent':'')+'">'+escapeHtml(b)+'</span>').join('')}
function humanLanguage(code){if(window.I18n&&typeof window.I18n.humanLanguage==='function')return window.I18n.humanLanguage(code);const names={es:'Español',spa:'Español',en:'Inglés',eng:'Inglés',fr:'Francés',de:'Alemán',it:'Italiano',pt:'Portugués',ja:'Japonés',und:'Sin idioma'};return names[String(code||'und').toLowerCase()]||String(code||'und').toUpperCase()}

/** Lower case and without accents, so "accion" finds "Acción". */
function plain(text){return String(text||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()}
function setData(next){state.folders=next.folders||[];state.offlineFolders=next.offlineFolders||[];state.movies=next.movies||[];state.collections=next.collections||[];
  if(state.details)state.details=state.movies.find(m=>m.id===state.details.id)||state.details;
  // Closing the player draws the library again: rebuilding it behind the movie only costs frames.
  if(state.activeMovie)window.Collections?.refreshNav();else render();if($('foldersDialog').open)renderFolders()}
function renderFolders(){const list=$('folderList');list.innerHTML='';if(!state.folders.length){list.innerHTML='<li class="folder-empty">Aún no hay carpetas en tu biblioteca.</li>';return}state.folders.forEach(folder=>{const item=document.createElement('li');item.className='folder-item';const info=document.createElement('div');info.className='folder-info';info.title=folder;const name=document.createElement('span');name.className='folder-name';name.textContent=folder.split(/[\\/]/).filter(Boolean).pop()||folder;const where=document.createElement('span');where.className='folder-path';where.textContent=(state.offlineFolders.includes(folder)?'Sin conexión · ':'')+folder;info.append(name,where);const remove=document.createElement('button');remove.className='folder-remove';remove.textContent='Quitar';remove.setAttribute('aria-label','Quitar '+folder);remove.addEventListener('click',async()=>{remove.disabled=true;setData(await window.myMovies.removeFolder(folder))});item.append(info,remove);list.appendChild(item)})}
function openFolders(){renderFolders();$('foldersDialog').showModal()}
function filteredMovies(){let items=[...state.movies];if(state.currentView==='favorites')items=items.filter(m=>m.favorite);if(state.currentView==='recent')items.sort((a,b)=>b.modifiedAt-a.modifiedAt);if(state.query){const terms=plain(state.query).split(/\s+/);items=items.filter(m=>{const text=plain(m.title+' '+m.filename+' '+m.folder+' '+(m.year||''));return terms.every(term=>text.includes(term))})}return items}

/** Redraws the library keeping each rail and the focused card where they were. */
function render(){
  const scroll=new Map([...rows.querySelectorAll('.row')].map(row=>[row.dataset.title,row.querySelector('.rail').scrollLeft]));
  const focused=document.activeElement?.closest?.('.movie-card'),focusRow=focused?.closest('.row')?.dataset.title,focusId=focused?.dataset.id;
  state.previewTimers.forEach(clearInterval);state.previewTimers.clear();
  drawLibrary();
  rows.querySelectorAll('.row').forEach(row=>{
    const left=scroll.get(row.dataset.title);if(left)row.querySelector('.rail').scrollLeft=left;
    if(focusId&&row.dataset.title===focusRow)row.querySelector('[data-id="'+focusId+'"]')?.focus({preventScroll:true});
  });
}
function drawLibrary(){
  const hasLibrary=state.folders.length>0;emptyState.classList.toggle('hidden',hasLibrary);libraryView.classList.toggle('hidden',!hasLibrary);if(!hasLibrary)return;
  const items=filteredMovies(),resume=window.Collections?.continueList()||[];const browsing=state.currentView!=='home'||Boolean(state.query);libraryView.classList.toggle('no-hero',browsing);state.hero=resume[0]||state.movies.find(m=>!m.unreadable)||null;renderHero(state.hero);
  $('heroPlay').querySelector('span').textContent=resume[0]?.progress?'Continuar viendo':'Reproducir';$('heroKicker').textContent=resume[0]?(resume[0].progress?'Sigue donde te quedaste':'A continuación'):'Selección destacada';
  window.Collections?.renderMenu();window.Collections?.showPreview(browsing?null:state.hero);
  const titles={home:'Tu selección',favorites:'Mi lista',recent:'Agregadas recientemente'};$('viewTitle').textContent=state.query?'Resultados para “'+state.query+'”':titles[state.currentView]||'Tu selección';
  const totalHours=state.movies.reduce((s,m)=>s+(m.duration||0),0)/3600;const hdrCount=state.movies.filter(m=>m.hdr).length;
  $('libraryStats').innerHTML='<span class="stat-pill">'+state.movies.length+(state.movies.length===1?' título':' títulos')+'</span><span class="stat-pill">'+(totalHours<1?humanDuration(totalHours*3600):Math.round(totalHours)+' h')+' de cine</span>'+(hdrCount?'<span class="stat-pill">'+hdrCount+' HDR</span>':'')+'<span class="stat-pill">'+state.folders.length+' carpeta'+(state.folders.length===1?'':'s')+'</span>';
  if(state.currentView.startsWith('collection:')&&window.Collections?.renderCollection(state.currentView.slice(11)))return;
  rows.innerHTML='';if(!items.length){const [icon,title,text]=state.query?['search','Nada coincide con «'+state.query+'»','Prueba con menos palabras o con el año.']:state.currentView==='favorites'?['heart','Tu lista está vacía','Pulsa + en cualquier película para guardarla aquí.']:['film','Aún no hay películas','Añade una carpeta o arrastra tus videos a esta ventana.'];rows.innerHTML='<div class="blank">'+Icons.svg(icon)+'<h3>'+escapeHtml(title)+'</h3><p>'+escapeHtml(text)+'</p></div>';return}
  const continueWatching=resume.filter(m=>items.includes(m)),favorites=items.filter(m=>m.favorite),long=items.filter(m=>m.duration>=5400),recent=[...items].sort((a,b)=>b.modifiedAt-a.modifiedAt).slice(0,24),highQuality=items.filter(m=>['4K','1440p','1080p'].includes(resolution(m))),hdr=items.filter(m=>m.hdr);
  const groups=[];if(state.query){rows.appendChild(makeRow('Resultados',items));return}if(continueWatching.length)groups.push(['Continuar viendo',continueWatching]);if(state.currentView==='home'&&recent.length)groups.push(['Recién añadidas',recent]);if(favorites.length&&state.currentView==='home')groups.push(['Mi lista',favorites]);if(hdr.length>2&&state.currentView==='home')groups.push(['HDR',hdr]);if(highQuality.length>3&&state.currentView==='home')groups.push(['Alta definición',highQuality]);groups.push([state.query?'Resultados':'Toda tu biblioteca',items]);if(long.length>3&&state.currentView==='home')groups.push(['Para una noche de cine',long]);
  const seen=new Set();groups.forEach(([title,movies])=>{const key=title+':'+movies.map(m=>m.id).join(',');if(seen.has(key))return;seen.add(key);rows.appendChild(makeRow(title,movies))});
  if(state.currentView==='home'&&!state.query)window.Collections?.addHomeRows()
}

function renderHero(movie){if(!movie){heroTitle.textContent='Tu biblioteca';heroMeta.textContent=state.scanning?'Analizando tu carpeta… las películas irán apareciendo aquí.':'Añade películas para comenzar.';heroBackdrop.style.backgroundImage='';$('heroBadges').innerHTML='';$('heroProgress').classList.add('hidden');return}const share=movie.progress?.duration?movie.progress.seconds/movie.progress.duration:0,started=share>0&&share<.95;$('heroProgress').classList.toggle('hidden',!started);if(started){$('heroProgress').querySelector('b').style.width=share*100+'%';$('heroProgress').querySelector('span').textContent='Quedan '+humanDuration(movie.progress.duration-movie.progress.seconds)}heroTitle.textContent=movie.title;heroMeta.textContent=meta(movie);$('heroBadges').innerHTML=badgeMarkup(movie);const frame=img(movie,1)||img(movie,0);heroBackdrop.style.backgroundImage=frame?'url("'+frame+'")':'linear-gradient(135deg,#451116,#0b0c0e)'}
function makeRow(title,movies){const section=document.createElement('section');section.className='row';section.dataset.title=title;section.innerHTML='<div class="row-header"><h2>'+escapeHtml(title)+'</h2><span class="row-count">'+movies.length+'</span></div>';const rail=document.createElement('div');rail.className='rail';movies.forEach(movie=>rail.appendChild(makeCard(movie)));section.appendChild(rail);window.Browse?.addArrows(section,rail);return section}

function makeCard(movie){
  const card=document.createElement('article');card.className='movie-card'+(movie.unreadable?' unreadable':'');card.dataset.id=movie.id;card.tabIndex=0;card.setAttribute('aria-label',movie.title);
  const image=document.createElement('img');if(img(movie,0))image.src=img(movie,0);image.alt='';image.loading='lazy';card.appendChild(image);
  const gradient=document.createElement('div');gradient.className='card-gradient';card.appendChild(gradient);
  const quality=movie.unreadable?'INCOMPLETA':[resolution(movie),movie.hdr].filter(Boolean).join(' · ')||movie.extension?.replace('.','').toUpperCase()||'VIDEO';
  const top=document.createElement('div');top.className='card-top';top.innerHTML=(movie.number?'<span class="order-badge">'+movie.number+'</span>':'')+'<span class="quality-badge">'+escapeHtml(quality)+'</span>'+(movie.favorite?'<span class="favorite-dot">'+Icons.svg('heart')+'</span>':'');card.appendChild(top);
  const info=document.createElement('div');info.className='card-info';const started=movie.progress?.duration&&movie.progress.seconds<movie.progress.duration*.95,seen=movie.progress?.duration&&!started,facts=[movie.year,started?'Quedan '+humanDuration(movie.progress.duration-movie.progress.seconds):humanDuration(movie.duration),seen?'Vista':''].filter(Boolean);info.innerHTML='<div class="card-title">'+escapeHtml(movie.title)+'</div><div class="card-meta">'+facts.map(fact=>'<span>'+escapeHtml(fact)+'</span>').join('<span class="dot">•</span>')+'</div><div class="card-hover-actions"><button class="mini-action primary-action" data-play title="Reproducir" aria-label="Reproducir">'+Icons.svg('play')+'</button><button class="mini-action" data-favorite title="Mi lista" aria-label="Mi lista">'+Icons.svg(movie.favorite?'check':'plus')+'</button><button class="mini-action" data-info title="Más información" aria-label="Más información">'+Icons.svg('info')+'</button></div>';card.appendChild(info);
  if(movie.pending)card.classList.add('pending');
  if(movie.progress?.duration){const p=Math.max(0,Math.min(100,movie.progress.seconds/movie.progress.duration*100)),progress=document.createElement('div');progress.className='progress';progress.innerHTML='<span style="width:'+p+'%"></span>';card.appendChild(progress)}
  card.addEventListener('click',()=>openDetails(movie));card.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target===card)openDetails(movie)});
  info.querySelector('[data-play]').addEventListener('click',e=>{e.stopPropagation();playMovie(movie)});info.querySelector('[data-info]').addEventListener('click',e=>{e.stopPropagation();openDetails(movie)});info.querySelector('[data-favorite]').addEventListener('click',async e=>{e.stopPropagation();const result=await window.myMovies.toggleFavorite(movie.id);movie.favorite=result.favorite;render()});
  let frameIndex=0;card.addEventListener('mouseenter',()=>{if(!movie.frames?.length)return;clearInterval(state.previewTimers.get(movie.id));const timer=setInterval(()=>{frameIndex=(frameIndex+1)%movie.frames.length;image.src=movie.frames[frameIndex]},950);state.previewTimers.set(movie.id,timer)});card.addEventListener('mouseleave',()=>{clearInterval(state.previewTimers.get(movie.id));state.previewTimers.delete(movie.id);image.src=img(movie,0)});return card
}

function openDetails(movie){
  state.details=movie;window.Browse?.showDetails(movie);window.SkipIntro?.showDetails(movie);$('autoSceneButton').textContent='Usar escena de portada automática';$('autoSceneButton').disabled=false;$('detailsTitle').textContent=movie.title;$('detailsMeta').textContent=meta(movie);$('detailsBadges').innerHTML=badgeMarkup(movie);$('detailsPath').textContent=movie.path;$('detailsBackdrop').style.backgroundImage=img(movie,2)?'url("'+img(movie,2)+'")':'';
  $('audioInfo').textContent=movie.streams?.audio?.length?movie.streams.audio.map((a,i)=>(i+1)+'. '+humanLanguage(a.language)+' · '+a.codec+(a.layout?' · '+a.layout:'')).join('\n'):'No se detectaron pistas';
  $('subtitleInfo').textContent=movie.playableSubtitles?.length?movie.playableSubtitles.map(s=>humanLanguage(s.language)+' · '+s.source+' · '+s.label).join('\n'):'Sin subtítulos reproducibles detectados';
  const v=movie.streams?.video?.[0];$('formatInfo').textContent=[movie.format,movie.extension?.toUpperCase(),formatBytes(movie.size),v?.fps?Math.round(v.fps)+' FPS':'',movie.hdr||''].filter(Boolean).join('\n');Icons.set($('favoriteButton'),movie.favorite?'check':'plus');detailsDialog.showModal()
}

function showPlaybackNotice(message,type='info'){const el=$('playbackNotice');el.textContent=message;el.className='playback-notice '+type;clearTimeout(showPlaybackNotice.timer);showPlaybackNotice.timer=setTimeout(()=>el.classList.add('hidden'),5200)}
/** Opens a movie and refreshes incomplete stream metadata before selecting its audio path. */
async function playMovie(movie,{fromStart=false}={}){
  if(movie.unreadable){showToast('«'+movie.title+'» todavía está incompleta: espera a que termine de copiarse o descargarse.');return}
  if(state.activeMovie)saveProgress();
  state.playbackRequest?.abort();
  const request=new AbortController();
  state.playbackRequest=request;
  state.activeMovie=movie;
  state.audioRequest++;
  state.audioGateResume=false;
  state.wantPlaying=false;
  state.externalAudio=false;
  videoPlayer.pause();
  videoPlayer.removeAttribute('src');
  videoPlayer.load();
  audioPlayer.pause();
  audioPlayer.removeAttribute('src');
  audioPlayer.load();
  videoPlayer.muted=state.muted;
  videoPlayer.volume=Math.min(1,state.volume);
  audioPlayer.volume=Math.min(1,state.volume);
  if(detailsDialog.open)detailsDialog.close();
  $('playerTitle').textContent=movie.title;
  window.Collections?.updatePlayerNav();
  window.SkipIntro?.load(movie);
  playerOverlay.classList.remove('hidden');
  showControls();
  document.body.style.overflow='hidden';
  if(!movie.streams?.video?.length){
    try{
      movie=await window.myMovies.getMediaInfo(movie.id)||movie;
    }catch(error){
      console.warn('Could not refresh playback metadata:',error);
    }
    if(request.signal.aborted)return;
    state.activeMovie=movie;
    if(movie.unreadable){closePlayer();showToast('«'+movie.title+'» todavía está incompleta: espera a que termine de copiarse o descargarse.');return}
  }
  const saved=fromStart?null:movie.progress;
  state.resumeFrom=saved?.seconds&&saved.seconds<(movie.duration||saved.duration||Infinity)*.95?saved.seconds:0;
  state.selectedAudioTrack=window.PlayerPlus?.preferredAudio(movie)??(movie.defaultAudioTrack||0);
  await prepareSubtitles(movie);
  if(request.signal.aborted)return;
  videoPlayer.addEventListener('loadedmetadata',()=>{
    resumeOnce();
    prepareAudioTracks(movie);
  },{once:true,signal:request.signal});
  videoPlayer.src=movie.mediaUrl;
  const audioCodec=movie.streams?.audio?.[state.selectedAudioTrack]?.codec;
  // Chromium always plays the first track by itself; any other one goes through the converter.
  const needsExternalAudio=Boolean(audioCodec)&&(state.selectedAudioTrack!==0||!['aac','mp3','opus','vorbis','flac'].includes(audioCodec.toLowerCase()));
  if(needsExternalAudio){
    await startExternalAudio(movie,state.selectedAudioTrack,state.resumeFrom,true);
    return;
  }
  try{
    await videoPlayer.play();
  }catch(error){
    if(!request.signal.aborted&&error.name!=='AbortError'){
      showPlaybackNotice(window.I18n.t('videoPlaybackFailed'),'error');
    }
  }
  updatePlayIcon();
}
state.audioRequest=0;state.audioOffset=0;state.audioRestartedAt=0;state.audioGateResume=false;state.wantPlaying=false;state.audioStalledSince=0;
function waitForAudioReady(){
  return new Promise((resolve,reject)=>{
    const finish=ok=>{clearTimeout(timer);audioPlayer.removeEventListener('canplay',onReady);audioPlayer.removeEventListener('error',onFail);ok?resolve():reject(new Error('No se pudo reproducir la pista de audio convertida.'))};
    const onReady=()=>finish(true),onFail=()=>finish(false);
    const timer=setTimeout(()=>finish(false),20000);
    audioPlayer.addEventListener('canplay',onReady);
    audioPlayer.addEventListener('error',onFail);
  });
}
function waitForAudioClock(){
  return new Promise(resolve=>{
    const started=performance.now();
    const tick=()=>{if(audioPlayer.currentTime>=0.03||performance.now()-started>800)resolve();else setTimeout(tick,10)};
    tick();
  });
}
// Streams the chosen track (transcoded to AAC by the main process) starting at startAt.
// The video waits, like normal buffering, until the audio can play, then both start together.
async function startExternalAudio(movie,trackIndex,startAt,autoplay){
  const request=++state.audioRequest;
  state.audioStarting=false;
  const stale=()=>request!==state.audioRequest||state.activeMovie?.id!==movie.id;
  // A chained restart (several quick seeks) must keep the intent to play even though an earlier gate paused the video.
  const resume=autoplay??(state.audioGateResume||(!videoPlayer.paused&&!videoPlayer.ended));
  state.audioGateResume=resume;
  state.externalAudio=true;
  state.selectedAudioTrack=trackIndex;
  videoPlayer.muted=true;
  // Our own pause (the wait for the audio) must not be undone by the keep-playing-when-hidden rule.
  if(!videoPlayer.paused){state.internalPause=true;videoPlayer.pause()}
  audioPlayer.pause();
  prepareAudioTracks(movie);
  showPlaybackNotice('Preparando el audio…');
  const at=Math.max(0,Number.isFinite(startAt)?startAt:videoPlayer.currentTime||0);
  try{
    const url=await window.myMovies.audioStreamUrl(movie.id,trackIndex,at);
    if(stale())return;
    const ready=waitForAudioReady();
    state.audioOffset=at;
    audioPlayer.src=url;
    audioPlayer.volume=Math.min(1,state.volume);
    audioPlayer.muted=state.muted;
    audioPlayer.playbackRate=state.rate;
    await ready;
    if(stale())return;
    state.audioRestartedAt=Date.now();
    $('playbackNotice').classList.add('hidden');
    if(resume){
      // Audio first, and wait until its clock is really advancing: play() resolves before the output
      // pipeline (~100-300 ms) delivers sound, so starting both together left the audio behind.
      state.audioStarting=true;
      try{
        await audioPlayer.play();
        if(stale())return;
        await waitForAudioClock();
        if(stale())return;
        await videoPlayer.play().catch(error=>{
          if(stale()||error.name==='AbortError')return;
          audioPlayer.pause();
          showPlaybackNotice(window.I18n.t('videoPlaybackFailed'),'error');
        });
      }finally{if(!stale())state.audioStarting=false}
    }
    // A newer request owns the shared flags now: touching them here would erase its intent to play.
    if(stale())return;
    state.audioGateResume=false;
    updatePlayIcon();
  }catch(error){
    if(stale())return;
    state.audioGateResume=false;
    state.externalAudio=false;
    videoPlayer.muted=state.muted;
    showPlaybackNotice(error.message||'No se pudo preparar el audio de esta película.','error');
    if(resume)videoPlayer.play().catch(()=>{});
  }
}
function restartExternalAudio(){if(state.externalAudio&&state.activeMovie)startExternalAudio(state.activeMovie,state.selectedAudioTrack,videoPlayer.currentTime)}
// The audio stream ended or failed while the movie is still playing (e.g. ffmpeg was killed):
// re-attach it at the video position instead of leaving the rest of the movie silent.
function recoverExternalAudio(){
  if(!state.externalAudio||!state.activeMovie||state.audioStarting||videoPlayer.paused||videoPlayer.ended)return;
  if(videoPlayer.duration-videoPlayer.currentTime<2)return;
  if(Date.now()-state.audioRestartedAt<2000)return;
  restartExternalAudio();
}
// Keeps the separate audio element locked to the video clock.
// - Small drift is trimmed continuously by nudging the audio playbackRate (max +-6%, pitch preserved).
// - A stalled audio stream (e.g. a slow disk) is handled like buffering: both are re-attached together.
// - The stream cannot seek, so a large drift restarts it at the video position.
function syncExternalAudio(){
  if(!state.externalAudio||state.audioStarting||!audioPlayer.getAttribute('src'))return;
  if(videoPlayer.error){audioPlayer.pause();return}
  if(videoPlayer.paused||videoPlayer.seeking||videoPlayer.readyState<HTMLMediaElement.HAVE_FUTURE_DATA){audioPlayer.pause();state.audioStalledSince=0;return}
  if(audioPlayer.readyState<HTMLMediaElement.HAVE_FUTURE_DATA){
    if(!state.audioStalledSince)state.audioStalledSince=Date.now();
    else if(Date.now()-state.audioStalledSince>500&&Date.now()-state.audioRestartedAt>2000){state.audioStalledSince=0;restartExternalAudio()}
    return;
  }
  state.audioStalledSince=0;
  if(audioPlayer.ended){recoverExternalAudio();return}
  if(audioPlayer.paused){audioPlayer.play().catch(()=>{});return}
  const drift=audioPlayer.currentTime+state.audioOffset-videoPlayer.currentTime;
  if(Math.abs(drift)>1&&Date.now()-state.audioRestartedAt>3000){restartExternalAudio();return}
  const rate=videoPlayer.playbackRate*(Math.abs(drift)<=0.02?1:1-Math.max(-0.06,Math.min(0.06,drift*0.6)));
  if(Math.abs(audioPlayer.playbackRate-rate)>0.002)audioPlayer.playbackRate=rate;
}
function resumeOnce(){if(state.resumeFrom&&state.resumeFrom<videoPlayer.duration*.95)videoPlayer.currentTime=state.resumeFrom}
async function prepareSubtitles(movie){[...videoPlayer.querySelectorAll('track')].forEach(t=>t.remove());subtitleSelect.innerHTML='<option value="">Subtítulos: desactivados</option>';(movie.playableSubtitles||[]).forEach((sub,index)=>{const track=document.createElement('track');track.kind='subtitles';track.label=sub.label;track.srclang=sub.language||'und';track.src=sub.url;videoPlayer.appendChild(track);const option=document.createElement('option');option.value=String(index);option.textContent=humanLanguage(sub.language)+' · '+sub.label;subtitleSelect.appendChild(option)});window.PlayerPlus?.subtitlesReady(movie)}
function prepareAudioTracks(movie){audioSelect.innerHTML='';const tracks=videoPlayer.audioTracks;if(state.externalAudio||!tracks||!tracks.length){if(!state.externalAudio&&movie.streams?.audio?.length<2){audioSelect.classList.add('hidden');return}movie.streams.audio.forEach((meta,index)=>{const option=document.createElement('option');option.value=String(index);option.textContent='Audio · '+humanLanguage(meta.language)+(meta.codec?' · '+meta.codec.toUpperCase():'');audioSelect.appendChild(option)});audioSelect.value=String(state.selectedAudioTrack);audioSelect.classList.toggle('hidden',movie.streams.audio.length<2);return}let selected=-1;for(let i=0;i<tracks.length;i++){const option=document.createElement('option');option.value=String(i);const meta=movie.streams?.audio?.[i];option.textContent='Audio · '+humanLanguage(meta?.language)+(meta?.codec?' · '+meta.codec.toUpperCase():'');audioSelect.appendChild(option);if(tracks[i].enabled)selected=i}if(selected<0){tracks[0].enabled=true;selected=0}audioSelect.value=String(selected);audioSelect.classList.toggle('hidden',tracks.length<2)}
/** Cancels pending playback setup and releases both media elements. */
function closePlayer(){if(!state.activeMovie)return;window.SkipIntro?.flush();window.Collections?.cancelNext();window.PlayerContextMenu?.close();window.PlayerAdjust?.close();state.playbackRequest?.abort();state.audioRequest++;state.audioGateResume=false;state.wantPlaying=false;saveProgress();videoPlayer.pause();audioPlayer.pause();audioPlayer.removeAttribute('src');audioPlayer.load();state.externalAudio=false;videoPlayer.muted=state.muted;videoPlayer.removeAttribute('src');videoPlayer.load();videoPlayer.style.objectFit='contain';setRate(1);playerOverlay.classList.add('hidden');$('playbackNotice').classList.add('hidden');document.body.style.overflow='';state.activeMovie=null;render()}
function setRate(rate){state.rate=rate;videoPlayer.defaultPlaybackRate=videoPlayer.playbackRate=rate;audioPlayer.playbackRate=rate}
/** Before the metadata arrives the position is 0 and saving it would erase the real one. */
function saveProgress(){if(!state.activeMovie||videoPlayer.readyState<HTMLMediaElement.HAVE_METADATA||!Number.isFinite(videoPlayer.currentTime))return;window.myMovies.setProgress(state.activeMovie.id,videoPlayer.currentTime,videoPlayer.duration||state.activeMovie.duration);state.activeMovie.progress={updatedAt:Date.now(),seconds:videoPlayer.currentTime,duration:videoPlayer.duration||state.activeMovie.duration};const stored=state.movies.find(m=>m.id===state.activeMovie.id);if(stored)stored.progress=state.activeMovie.progress}
function updatePlayIcon(){for(const id of ['playPause','centerPlay'])Icons.set($(id),videoPlayer.paused?'play':'pause')}
function updateMuteButton(){Icons.set($('muteButton'),state.muted?'muted':'volume')}
function updateTime(){if(!Number.isFinite(videoPlayer.duration)||!videoPlayer.duration)return;$('seekBar').value=String(videoPlayer.currentTime/videoPlayer.duration*SEEK_STEPS);$('seekBar').style.setProperty('--fill',videoPlayer.currentTime/videoPlayer.duration*100+'%');const left=(videoPlayer.duration-videoPlayer.currentTime)/(videoPlayer.playbackRate||1);$('timeLabel').textContent=formatTime(videoPlayer.currentTime)+' / '+formatTime(videoPlayer.duration);$('endsAt').textContent='Termina a las '+new Date(Date.now()+left*1000).toLocaleTimeString('es',{hour:'numeric',minute:'2-digit'})}
function toggleMute(){if(window.PlayerAdjust)window.PlayerAdjust.toggleMute()}

/** Short message over the library; the player has its own notice. */
function showToast(message){const el=$('toast');el.textContent=message;el.classList.remove('hidden');clearTimeout(showToast.timer);showToast.timer=setTimeout(()=>el.classList.add('hidden'),4200)}

let feedbackTimer=null;
function showCenterFeedback(icon){
  const el=$('playerFeedback'),iconEl=$('feedbackIcon');
  if(!el||!iconEl||controlsVisible())return;
  Icons.set(iconEl,icon);
  el.classList.remove('hidden','animate');
  void el.offsetWidth;
  el.classList.add('animate');
  clearTimeout(feedbackTimer);
  feedbackTimer=setTimeout(()=>{el.classList.remove('animate');el.classList.add('hidden')},460);
}

let lastFullscreenToggle=0;
function toggleFullscreen(){
  const now=Date.now();
  if(now-lastFullscreenToggle<300)return;
  lastFullscreenToggle=now;
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  else playerOverlay.requestFullscreen().catch(()=>{});
}

function togglePlayPause(){
  if(videoPlayer.paused)videoPlayer.play().catch(()=>{});
  else{state.wantPlaying=false;videoPlayer.pause()}
}

const SKIP_SECONDS=15;
const SEEK_STEPS=10000;
const PLAYER_UI='.player-controls, .player-center, .player-top, .playback-notice, .player-context-menu, .next-up, .skip-intro, dialog';
let controlsVisibleOnPress=true,hideControlsTimer;
function controlsVisible(){return!playerOverlay.classList.contains('controls-hidden')}
function hideControls(){clearTimeout(hideControlsTimer);playerOverlay.classList.add('controls-hidden')}
/** Shows the controls; while the movie is playing they fade out again after a few seconds. */
function showControls(){playerOverlay.classList.remove('controls-hidden');scheduleControlsHide()}
function scheduleControlsHide(){clearTimeout(hideControlsTimer);hideControlsTimer=setTimeout(()=>{if(!videoPlayer.paused&&!window.PlayerContextMenu?.isOpen()&&!window.PlayerAdjust?.isOpen()&&!window.PlayerPlus?.isOpen())hideControls()},3500)}
function seekBy(seconds){const from=videoPlayer.currentTime,to=Math.max(0,Math.min(videoPlayer.duration||Infinity,from+seconds));videoPlayer.currentTime=to;window.SkipIntro?.noteSeek(seconds,from,to)}

// A click or tap on the picture only shows or hides the controls: it never pauses or resumes.
function handlePlayerClick(e){
  if(e.button!==0||e.detail>1)return;
  if(e.target.closest(PLAYER_UI))return;
  if(window.PlayerAdjust?.isOpen()){window.PlayerAdjust.close();return}
  if(window.PlayerPlus?.isOpen()){window.PlayerPlus.close();return}
  if(window.PlayerContextMenu?.isOpen()){window.PlayerContextMenu.close();return}
  if(controlsVisibleOnPress)hideControls();else showControls();
}

function handlePlayerDblClick(e){
  if(e.button!==0||e.target.closest(PLAYER_UI))return;
  toggleFullscreen();
  showControls();
}

function openPlayerContextMenu(x,y){
  if(!window.PlayerContextMenu)return;
  window.PlayerContextMenu.show({
    x,y,movie:state.activeMovie,videoPlayer,audioPlayer,isExternalAudio:state.externalAudio,selectedAudioTrack:state.selectedAudioTrack,
    onSelectAudio:trackIndex=>{
      audioSelect.value=String(trackIndex);
      audioSelect.dispatchEvent(new Event('change'));
    },
    onSelectSubtitle:trackIndex=>{
      subtitleSelect.value=trackIndex>=0?String(trackIndex):'';
      subtitleSelect.dispatchEvent(new Event('change'));
    },
    onTogglePlay:()=>{togglePlayPause();showCenterFeedback(videoPlayer.paused?'pause':'play')},
    onToggleFullscreen:toggleFullscreen,
    onSeekBy:seekBy,
    onSetPlaybackRate:setRate,
    onSetAspectRatio:mode=>{videoPlayer.style.objectFit=mode},
    onToggleMute:toggleMute,
    onTogglePiP:async()=>{
      try{
        if(document.pictureInPictureElement)await document.exitPictureInPicture();
        else if(document.pictureInPictureEnabled&&videoPlayer.readyState>=1)await videoPlayer.requestPictureInPicture();
      }catch(err){console.warn('PiP error:',err)}
    },
    onClosePlayer:closePlayer
  });
}

$('libraryButton').addEventListener('click',openFolders);$('addFolderButton').addEventListener('click',async()=>setData(await window.myMovies.chooseLibrary()));document.querySelector('[data-close-folders]').addEventListener('click',()=>$('foldersDialog').close());$('emptyLibraryButton').addEventListener('click',async()=>setData(await window.myMovies.chooseLibrary()));$('rescanButton').addEventListener('click',async()=>setData(await window.myMovies.rescan()));$('searchInput').addEventListener('input',e=>{state.query=e.target.value.trim();render()});
document.querySelectorAll('.nav-link').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('.nav-link').forEach(b=>b.classList.remove('active'));button.classList.add('active');state.currentView=button.dataset.view;render()}));
$('heroPlay').addEventListener('click',()=>state.hero&&playMovie(state.hero));$('heroInfo').addEventListener('click',()=>state.hero&&openDetails(state.hero));$('detailsPlay').addEventListener('click',()=>state.details&&playMovie(state.details));
$('favoriteButton').addEventListener('click',async()=>{if(!state.details)return;const result=await window.myMovies.toggleFavorite(state.details.id);state.details.favorite=result.favorite;Icons.set($('favoriteButton'),result.favorite?'check':'plus');render()});$('revealButton').addEventListener('click',()=>state.details&&window.myMovies.revealFile(state.details.id));document.querySelector('[data-close-dialog]').addEventListener('click',()=>detailsDialog.close());
$('playerClose').addEventListener('click',event=>{event.preventDefault();closePlayer()});$('playerClose').addEventListener('pointerup',event=>{if(event.button===0)closePlayer()});
$('playPause').addEventListener('click',()=>{togglePlayPause();showCenterFeedback(videoPlayer.paused?'pause':'play')});
$('backSkip').addEventListener('click',()=>seekBy(-SKIP_SECONDS));
$('forwardSkip').addEventListener('click',()=>seekBy(SKIP_SECONDS));
$('centerPlay').addEventListener('click',()=>{togglePlayPause();showControls()});
document.querySelectorAll('[data-seek]').forEach(button=>button.addEventListener('click',()=>{seekBy(Number(button.dataset.seek));showControls()}));
$('muteButton').addEventListener('click',toggleMute);
$('fullscreenButton').addEventListener('click',toggleFullscreen);
$('seekBar').addEventListener('input',e=>{if(videoPlayer.duration)videoPlayer.currentTime=Number(e.target.value)/SEEK_STEPS*videoPlayer.duration});
subtitleSelect.addEventListener('change',()=>{const tracks=videoPlayer.textTracks;for(let i=0;i<tracks.length;i++)tracks[i].mode=String(i)===subtitleSelect.value?'showing':'disabled';window.PlayerPlus?.rememberSubtitle(state.activeMovie,subtitleSelect.value)});
document.addEventListener('fullscreenchange',()=>Icons.set($('fullscreenButton'),document.fullscreenElement?'exitFullscreen':'fullscreen'));
audioSelect.addEventListener('change',()=>{const trackIndex=Number(audioSelect.value);if(!state.activeMovie)return;window.PlayerPlus?.rememberAudio(state.activeMovie,trackIndex);startExternalAudio(state.activeMovie,trackIndex)});
playerOverlay.addEventListener('click',handlePlayerClick);
playerOverlay.addEventListener('dblclick',handlePlayerDblClick);
playerOverlay.addEventListener('contextmenu',e=>{if(playerOverlay.classList.contains('hidden'))return;e.preventDefault();openPlayerContextMenu(e.clientX,e.clientY)});
videoPlayer.addEventListener('play',()=>{state.wantPlaying=true;updatePlayIcon();syncExternalAudio()});videoPlayer.addEventListener('pause',()=>{if(state.internalPause){state.internalPause=false;updatePlayIcon();audioPlayer.pause();return}if(document.hidden&&state.activeMovie&&state.wantPlaying&&!videoPlayer.ended){videoPlayer.play().catch(()=>{});return}updatePlayIcon();audioPlayer.pause()});videoPlayer.addEventListener('seeking',syncExternalAudio);videoPlayer.addEventListener('timeupdate',()=>{updateTime();syncExternalAudio()});videoPlayer.addEventListener('ended',()=>{state.wantPlaying=false;audioPlayer.pause();saveProgress()});videoPlayer.addEventListener('error',()=>{if(!state.activeMovie)return;const codec=state.activeMovie.streams?.video?.[0]?.codec?.toUpperCase()||'desconocido';showPlaybackNotice('Este archivo no pudo reproducirse con el motor integrado. Comprueba que el archivo siga en su sitio y el disco esté conectado. Codec de video: '+codec+'.','error')});audioPlayer.addEventListener('error',()=>{if(state.externalAudio&&state.activeMovie&&!state.audioStarting)recoverExternalAudio()});audioPlayer.addEventListener('ended',recoverExternalAudio);setInterval(()=>{if(state.activeMovie&&!videoPlayer.paused)saveProgress()},10000);
setInterval(()=>{if(state.externalAudio)syncExternalAudio()},200);videoPlayer.addEventListener('waiting',()=>{if(state.externalAudio)audioPlayer.pause()});videoPlayer.addEventListener('playing',syncExternalAudio);videoPlayer.addEventListener('seeking',()=>{if(!state.externalAudio)return;clearTimeout(state.seekTimer);state.seekTimer=setTimeout(()=>{const drift=audioPlayer.currentTime+state.audioOffset-videoPlayer.currentTime;if(Math.abs(drift)>1)restartExternalAudio()},150)});
// Only a real mouse movement reveals the controls: a finger tap also emits mouse events and is handled as a click.
playerOverlay.addEventListener('pointermove',e=>{if(e.pointerType==='mouse'&&(e.movementX||e.movementY))showControls()});
playerOverlay.addEventListener('pointerdown',()=>{controlsVisibleOnPress=controlsVisible()},true);
playerOverlay.addEventListener('focusin',e=>{if(e.target.closest('.player-controls, .player-center, .player-top'))showControls()});
videoPlayer.addEventListener('play',scheduleControlsHide);videoPlayer.addEventListener('playing',scheduleControlsHide);
window.addEventListener('scroll',()=>{$('topbar').classList.toggle('scrolled',window.scrollY>24)},{passive:true});
document.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('searchInput').focus();$('searchInput').select();return}
  if(playerOverlay.classList.contains('hidden')||document.querySelector('dialog[open]'))return;
  if(e.key==='Escape'&&!document.fullscreenElement){if(window.PlayerPlus?.isOpen()){window.PlayerPlus.close();return}if(window.PlayerContextMenu?.isOpen()){window.PlayerContextMenu.close();return}if(window.PlayerAdjust?.isOpen()){window.PlayerAdjust.close();return}closePlayer()}
  if(e.target.matches('input, select')&&e.key.startsWith('Arrow'))return;
  if(e.key.toLowerCase()==='f'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();toggleFullscreen();return}
  if(e.code==='Space'){e.preventDefault();togglePlayPause();showCenterFeedback(videoPlayer.paused?'pause':'play')}
  if(e.key==='ArrowLeft')seekBy(-SKIP_SECONDS);
  if(e.key==='ArrowRight')seekBy(SKIP_SECONDS);
});
window.myMovies.onLibraryUpdated(setData);
state.folderMates=[];
window.myMovies.onOpenExternal((movie,mates)=>{state.folderMates=mates||[];playMovie(movie)});
// Embedded subtitles are extracted while the movie already plays: add them when they arrive.
window.myMovies.onSubtitles(movie=>{if(state.activeMovie?.id!==movie.id||state.activeMovie.playableSubtitles?.length)return;state.activeMovie.playableSubtitles=movie.playableSubtitles;if(movie.playableSubtitles?.length)prepareSubtitles(state.activeMovie)});
window.myMovies.onScanProgress(p=>{const status=$('scanStatus');state.scanning=!p.complete;status.classList.remove('hidden');status.style.setProperty('--fill',(p.complete?100:p.total?p.done/p.total*100:4)+'%');$('rescanButton').classList.toggle('spinning',!p.complete);status.textContent=p.complete?'Biblioteca actualizada':!p.total?'Buscando videos…':(p.cached?'Comprobando ':'Analizando ')+p.done+' / '+p.total+(p.title?' · '+p.title:'');if(p.complete){setTimeout(()=>status.classList.add('hidden'),1800)}});
window.myMovies.getState().then(setData);
