// @ts-check
export const FLUSH_MS = 300;
/** The store takes batches of this many events at most, so a burst goes in several calls and loses nothing. */
export const BATCH = 500;
export const ANDROID_LEVELS = { V: 'trace', D: 'debug', I: 'info', W: 'warn', E: 'error', F: 'fatal', A: 'fatal' };
export const APPLE_LEVELS = { Debug: 'debug', Info: 'info', Default: 'info', Error: 'error', Fault: 'fatal' };
/** The operating system's own words in the app's process: a library of the system image (WebKit, Security, CoreFoundation, containers), at info or debug. Kept, as `trace`, below what the logs show by default. */
export const APPLE_SYSTEM_SENDER = /(?:^|\/RuntimeRoot)\/(?:System|usr)\//;
export const ANDROID_SYSTEM_TAG = /^(?:ActivityThread|Choreographer|OpenGLRenderer|HWUI|libEGL|EGL_emulation|Adreno\w*|ViewRootImpl\S*|InputMethodManager|InsetsController|SurfaceView\S*|WindowManager|AssistStructure|ImeTracker|BLASTBufferQueue|Gralloc\S*|Mali\w*|cr_\w+|chromium|WebViewFactory|WebViewChromium\S*|ziparchive|libc|System|zygote\w*|Process|AudioTrack|MediaCodec|SurfaceControl|ProfileInstaller|nativeloader)$/;
export const PHYSICAL_IPHONE_NOTE = 'O Runner não lê o log do sistema de um iPhone conectado ao Mac. Console e rede do app continuam aparecendo; o log do sistema só existe no Simulador e no Android.';
