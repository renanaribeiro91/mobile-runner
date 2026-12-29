// @ts-check
import { devicePaths } from '../../../../../../shared/domain/devices/device-paths.mjs';

/** The build waits while xcodebuild keeps writing; this much silence (never less than the old 20-minute total) means it is stuck, and 60 minutes in all is the ceiling. */
export const BUILD_IDLE_MS = 20 * 60 * 1000;
export const LAUNCH_TIMEOUT_MS = 120 * 1000;
export const WAIT_MS = 60 * 1000;
export const RETRY_AFTER_FAILURE_MS = 30 * 1000;
export const RELAUNCH_DELAY_MS = 2000;
/** How many times an agent that closed by itself is reopened at once in one session; past that it waits to be asked, so a broken device never loops. */
export const MAX_RESTARTS = 3;
/** Opening the installed agent: tried twice as it is, then installed again (at once when the first opening stayed silent); after that, Xcode opens it. */
export const DIRECT_TRIES = 3;
/** An installed agent speaks within 3 s of opening; now and then the first opening after a while stays silent, and opening it again as it is may stay silent too (55 s measured). Installing it again took 3.5 s and it answered at once. */
export const SILENT_OPEN_MS = 7 * 1000;
/** An installed agent answers in about 3 s: past this, the phone is most likely asking for its passcode. */
export const SCREEN_WAIT_MS = 12 * 1000;
/** iOS took the agent's permission away: it still answers that it is ready and never gives a picture again. */
export const PERMISSION_LOST = /Not authorized for performing UI testing actions/;
export const PASSCODE = `se o iPhone pedir o código, digite nele. Para ele não pedir mais, ligue ${devicePaths.iphoneUiAutomation}`;
export const RUNNER_BUNDLE_ID = 'com.facebook.WebDriverAgentRunner.xctrunner';
export const DEVICE_PORT = 8100;
// WDA's live screen (multipart JPEG); default 25% quality at 10 fps is too blurry and choppy for the session panel.
export const DEVICE_MJPEG_PORT = 9100;
export const GESTURE_SETTINGS = { animationCoolOffTimeout: 0.1, waitForIdleTimeout: 0 };
// Half size and quality 50: the panel shows the screen at a fraction of its pixels, and taps stay measured on the full size `screen()` reports.
export const SCREEN_SETTINGS = { mjpegServerScreenshotQuality: 50, mjpegServerFramerate: 30, mjpegScalingFactor: 50 };
export const REASONS = { building: 'o agente do iOS está sendo compilado pela primeira vez (leva alguns minutos); tente de novo logo', launching: 'o agente do iOS está abrindo no aparelho' };
/** A Simulator's WDA is bound to loopback: left alone it listens on every interface and takes commands from anyone. */
export const LOOPBACK = '127.0.0.1';
export const NOT_ALLOWED = 'a permissão Agente pode tocar e digitar está desligada, e o automatizador só abre com ela';
