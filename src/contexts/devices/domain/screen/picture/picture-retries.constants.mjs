// @ts-check
export const RETRY_MS = [500, 1000, 2000, 4000, 5000];
/** A device that is there and still gives no picture this many times in a row has a cause the person must see; it is tried again all the same. */
export const TRIES = 3;
/** What only the person can solve: said at the first time. */
export const CAUSES = new Set(['IPHONE_CABLE_PERMISSION', 'IPHONE_CABLE_SAME_NAME', 'IPHONE_WIFI_OLD_IOS', 'IOS_DEVELOPER_MODE_OFF']);
