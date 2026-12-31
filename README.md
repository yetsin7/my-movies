<p align="center">
  <img src="src/assets/logo.svg" alt="Netplix" width="120" />
</p>

# Netplix

Aplicación de escritorio local construida con Electron para organizar y reproducir películas almacenadas en tu propia computadora. La experiencia visual está inspirada en los patrones premium de servicios de streaming, con identidad propia y funcionamiento completamente local.

## Funciones actuales

- Selección acumulativa de una o varias carpetas desde Windows. Solo se analizan las carpetas que tú elijas; nada se importa automáticamente.
- Gestión de carpetas desde el botón «Carpetas»: lista, añade y quita carpetas. Quitar una carpeta no borra archivos; se conservan las películas que otra carpeta de la lista siga cubriendo, además de favoritos y progreso.
- Escaneo recursivo de videos en segundo plano: las películas aparecen a medida que se analizan, con progreso visible.
- Una sola instancia de la aplicación a la vez.
- Escaneo incremental: los archivos que no cambiaron reutilizan metadatos, miniaturas y subtítulos procesados.
- Detección automática de videos y subtítulos nuevos, sin pulsar nada; los archivos a medio copiar se marcan como incompletos.
- Un disco desconectado no borra sus películas de la biblioteca.
- Guardado a prueba de cierres inesperados, con copia de respaldo.
- Biblioteca compatible con MP4, MKV, MOV, M4V, AVI, WEBM, WMV, FLV, MPEG/MPG, TS/M2TS/MTS y OGV.
- FFprobe para duración, bitrate, resolución, FPS, codecs, audio, subtítulos y características HDR.
- Detección de HDR10, HLG y contenido BT.2020 cuando los metadatos lo permiten.
- Generación automática de 5 fotogramas cinematográficos por película mediante FFmpeg.
- Previsualización animada de tarjetas.
- Hero premium con imágenes extraídas de la propia película.
- Búsqueda rápida con Ctrl+K, sin importar tildes ni mayúsculas.
- «Sorpréndeme», arrastrar carpetas o videos a la ventana y navegación completa con las flechas del teclado.
- Marcar como vista o no vista y ver desde el principio.
- Vista previa del fotograma al pasar por la barra de progreso y hora a la que termina la película.
- Idioma de audio y subtítulos recordado; tamaño, fondo y sincronía de subtítulos ajustables.
- Atajos de teclado: pulsa `?` para verlos.
- Mi lista / favoritos.
- Recientes, alta definición, HDR, películas largas y continuar viendo.
- Progreso persistente y reanudación automática.
- Ajuste de tamaño y posición de la imagen para proyector (solo cambia la película, los controles quedan fijos y el fondo en negro puro; botón de tamaño, teclas `+` `−` `0` o pellizco en el touchpad); se recuerda entre sesiones.
- Volumen con la rueda del mouse, dos dedos en el touchpad, arrastre en pantalla táctil o flechas `↑` `↓`, hasta 200% (el doble, con limitador para no distorsionar).
- Un clic o toque en la imagen solo muestra u oculta los controles; pausar y reanudar se hace con el botón central (o la barra espaciadora).
- Colecciones por carpeta (Marvel, Tolkien…) en orden numérico, completado con el TXT de orden; se puede reordenar a mano o restaurar el orden automático.
- Anterior/siguiente y reproducción automática de la siguiente película o episodio. También si abres el video desde el Explorador: usa el orden numérico de su carpeta.
- La siguiente película siempre a un clic en el reproductor, y propuesta durante los créditos.
- «Continuar viendo» y vista previa en la portada del momento de mayor intensidad de audio.
- Lista de los títulos del TXT que faltan en cada colección.
- Botón de portada en el reproductor para elegir la escena de la vista previa.
- «Saltar intro»: usa las marcas del botón de intro o los capítulos, y aprende de los adelantos repetidos en los primeros minutos. Nunca salta solo.
- Inicio con lo último visto, anterior/siguiente y sugerencias de tus colecciones.
- Reproductor integrado con play/pause, ±15 s, seek, mute y fullscreen.
- Conversión automática de subtítulos externos SRT/ASS/SSA a WebVTT.
- Extracción automática a WebVTT de subtítulos embebidos de texto compatibles.
- Selector de subtítulos directamente en el reproductor.
- Selector de pista de audio en cualquier archivo con varias pistas.
- Audio AC3, E-AC3 y DTS en streaming: se convierte al vuelo a AAC estéreo con volumen equilibrado, manteniendo el video original y sincronizado.
- Avisos claros cuando un codec no puede reproducirse con el motor integrado.
- Persistencia de biblioteca, favoritos, progreso y caché en el directorio de datos de Electron.
- «Abrir con Netplix»: clic derecho sobre cualquier video (MP4, MKV, AVI…) → *Abrir con* → Netplix, o doble clic tras elegirla como predeterminada. El video se reproduce al instante sin añadirlo a tu biblioteca.
- Empaquetado para Windows con electron-builder.

## Ejecutar en Windows con PNPM

Requisitos: Node.js 22 o superior y PNPM 11. El proyecto usa PNPM; no mezcles `npm install` con `pnpm install`.

Clonar e instalar:

```bat
cd /d C:\Dev\apps_electron
git clone https://github.com/yetsin7/my-movies.git netplix
cd netplix
pnpm install
pnpm start
```

Si ya está clonado:

```bat
cd /d C:\Dev\apps_electron\netplix
git pull --ff-only
pnpm install
pnpm start
```

Para crear el instalador Windows: `pnpm run dist`. El resultado estará en `dist\`.

## Ejecutar y empaquetar en macOS

Mismos requisitos (Node.js 22 o superior y PNPM 11). Desde el código fuente:

```sh
git clone https://github.com/yetsin7/my-movies.git netplix
cd netplix
pnpm install
pnpm start
```

Para crear el instalador `.dmg`: `pnpm run dist:mac`. Debe ejecutarse en una Mac y empaqueta para la arquitectura de esa Mac (Apple Silicon o Intel). FFmpeg no va dentro del `.dmg`: debe estar instalado en la Mac (ver más abajo). El resultado estará en `dist/`. El `.dmg` no está firmado ni notarizado: la primera vez, abre la app con clic derecho → *Abrir*.

En macOS la ventana usa los botones nativos arriba a la izquierda y «Abrir con Netplix» funciona desde Finder. El empaquetado para macOS aún no se ha probado en una Mac real.

### FFmpeg en macOS

En macOS instala FFmpeg con Homebrew (`brew install ffmpeg`). La app busca `ffmpeg` y `ffprobe` en `/opt/homebrew/bin`, `/usr/local/bin` y `/opt/local/bin`, además del `PATH`. Esto es necesario porque una app abierta desde Finder o el Dock no hereda el `PATH` de la terminal.

### FFmpeg

Netplix usa FFmpeg y FFprobe del sistema para analizar videos y generar miniaturas. Búscalos primero en `%LOCALAPPDATA%\Microsoft\WinGet\Links` y después en el `PATH`. Si no los tienes:

```bat
winget install Gyan.FFmpeg
```

### Identidad visual

El logotipo se define en un único SVG dentro de `scripts/generate-icons.js`. Para regenerar todos los recursos (`src/assets/logo.svg`, `src/assets/icon.png`, `build/icon.ico`, `build/icon.png` y la barra lateral del instalador) ejecuta:

```bat
pnpm run icons
```

### Problemas de conexión (ETIMEDOUT)

Si `pnpm install` muestra `ETIMEDOUT`, es un problema de conexión al registro, DNS, proxy o firewall, no del gestor de paquetes. Comprueba:

```bat
nslookup registry.npmjs.org
curl -I https://registry.npmjs.org/electron
pnpm config get registry
pnpm config get proxy
pnpm config get https-proxy
```

Con conexión operativa, vuelve a ejecutar `pnpm install`. Si `node_modules` procede de npm y la instalación sigue inconsistente, cierra Electron, elimina únicamente `node_modules` con `rmdir /s /q node_modules` y repite `pnpm install`. No borres el código fuente.

PNPM 11 requiere aprobar explícitamente los scripts de instalación de dependencias. `pnpm-workspace.yaml` autoriza los instaladores necesarios de Electron, FFmpeg y FFprobe; no habilites indiscriminadamente todos los scripts.

## Compatibilidad multimedia

Netplix usa FFmpeg/FFprobe para analizar prácticamente cualquier archivo habitual de biblioteca local. Chromium no decodifica AC3, E-AC3 ni DTS, que son los formatos habituales en películas. Para esas pistas, un servidor local en `127.0.0.1` (protegido con un token aleatorio por sesión) hace que FFmpeg las convierta al vuelo a AAC estéreo, empezando en la posición actual: el sonido llega en menos de un segundo, también tras saltar en la barra o cambiar de pista. El video continúa reproduciéndose desde el archivo original y la reproducción sigue en segundo plano si cambias de aplicación.

La reproducción de video sigue dependiendo de los codecs que Chromium/Electron pueda decodificar. Por eso un MKV con HEVC puede aparecer catalogado y tener audio compatible, aunque su video aún no sea reproducible por el motor integrado.

La arquitectura está preparada para una futura capa de reproducción nativa basada en MPV/FFmpeg para ampliar la compatibilidad de codecs sin degradar la interfaz Electron.

## Privacidad

La biblioteca permanece local. Netplix no sube archivos, títulos, rutas, historial ni miniaturas a servicios externos. El servidor de audio escucha únicamente en `127.0.0.1`, en un puerto aleatorio y con un token distinto en cada sesión.

## Arquitectura

- `electron/main.js`: ventana, IPC, selección de carpetas y exposición segura de medios.
- `electron/library.js`: escaneo incremental, FFprobe, miniaturas, HDR, preparación de subtítulos y persistencia.
- `electron/media-probe.js`: FFprobe, miniaturas, subtítulos y detección de formatos.
- `electron/audio-stream.js`: servidor local que convierte al vuelo el audio AC3/E-AC3/DTS a AAC estéreo.
- `electron/storage.js`: guardado atómico de la biblioteca con respaldo.
- `electron/folder-watcher.js`: detecta cambios en las carpetas.
- `electron/episodes.js`, `electron/intro.js`: episodios e intros.
- `electron/preload.js`: puente seguro entre Electron y el renderer.
- `src/index.html`: estructura de la experiencia.
- `src/styles.css`: sistema visual premium.
- `src/renderer.js`: biblioteca, navegación, player, subtítulos, audio y estados interactivos.
- `src/icons.js`: familia única de iconos.
- `src/browse.js`, `src/collections.js`: navegación, colecciones y detalles.
- `src/player-plus.js`, `src/player-adjust.js`, `src/skip-intro.js`: extras del reproductor.
- `test/`: pruebas automáticas (`pnpm test`); `pnpm run check` revisa la sintaxis.

## Licencia

MIT. Consulta el archivo [LICENSE](LICENSE). FFmpeg y FFprobe no se distribuyen con Netplix: se usan los que tengas instalados en tu equipo, bajo sus propias licencias.
