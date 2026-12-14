// @ts-check
/** What the device says about the app of a session, and what each report says in the session log (severity, message code). Window and agent read the same table. */
export const APP_STATUS_NOTICES = /** @type {const} */ ({
  CLOSED: ['warn', 'APP_CLOSED_ON_DEVICE'],
  DEVICE_LOST: ['warn', 'DEVICE_DISCONNECTED'],
  PAGE_STOPPED: ['warn', 'APP_PAGE_STOPPED'],
  OPEN: ['info', 'APP_OPEN_AGAIN'],
});

/** The agent's way out of each stopped state, as the op it calls through `device_app`. */
export const APP_STATUS_OPS = /** @type {const} */ ({ CLOSED: 'launch', PAGE_STOPPED: 'relaunch' });
