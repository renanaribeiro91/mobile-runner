// @ts-check
/** Services that only receive events, and the address of the ones an app keeps on its own server. */
export const ANALYTICS = /(?:^|\.)(?:google-analytics\.com|analytics\.google\.com|app-measurement\.com|googletagmanager\.com|doubleclick\.net|segment\.io|mixpanel\.com|amplitude\.com|appsflyer\.com|adjust\.com|clarity\.ms|hotjar\.com|dynatrace\.com|crashlytics\.com)$/i;
export const ANALYTICS_PATH = /\/(?:collect|track|analytics)\/?$/i;
/** Where each service writes the name of an event, and what comes inside it. */
export const EVENT_NAMES = ['event', 'event_type', 'eventName', 'name', 'screenName'];
export const EVENT_DATA = ['params', 'properties', 'event_properties', 'eventValue'];
export const EVENT_LISTS = ['batch', 'events'];
/** How Google shortens the fields of a product inside an address. */
export const PRODUCT_FIELDS = { id: 'item_id', nm: 'item_name', br: 'item_brand', ca: 'item_category', va: 'item_variant', pr: 'price', qt: 'quantity', cp: 'coupon', ds: 'discount' };
