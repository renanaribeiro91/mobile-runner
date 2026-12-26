import { reduxHookScript } from '../../../inspector/state/redux-hook.mjs';
import { consoleScript } from '../console/page-console.mjs';
import { bellScript, deliveryScript } from '../delivery/page-delivery.mjs';
import { locationScript } from '../console/page-location.mjs';
import { nativeHttpScript, paramsScript } from '../network/page-native-http.mjs';
import { watchBridgeScript } from '../network/page-native-http.constants.mjs';
import { networkScript } from '../network/page-network.mjs';
import { bridgeStepsScript, stepsScript } from '../steps/page-steps.mjs';

/**
 * What the Runner's route adds to the HTML it serves to a device, so the app's console, errors and requests to other hosts reach the session logs
 * without any setting on the device. It reports in the same event shape as the DevTools collector. Requests to the page's own origin are not reported
 * here: they pass through the route, which records them itself.
 */
const scriptFor = beaconUrl => `(function () {
  if (window.__runnerObserve) return;
  window.__runnerObserve = 1;
${beaconUrl ? '' : bellScript}${deliveryScript(beaconUrl)}${consoleScript}${networkScript(beaconUrl)}${paramsScript}${bridgeStepsScript}  ${stepsScript('push(step);')}
${nativeHttpScript}${locationScript}${watchBridgeScript}})();
`;

export const observeScript = scriptFor();

/** What the route serves as the first script of the page: the store hook must exist before the app creates its store, and no later command can put it there. */
export const routeObserveScript = `${reduxHookScript};\n${observeScript}`;

/** The same observer baked into a packaged app: it reports to the Runner at `beaconUrl` and does nothing, silently, when that address does not answer. */
export const beaconScript = beaconUrl => scriptFor(beaconUrl);
