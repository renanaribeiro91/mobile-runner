// @ts-check
/** What goes to the gallery of a device; everything else is a document. */
export const GALLERY = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime' };
export const DOCUMENTS = { '.pdf': 'application/pdf', '.txt': 'text/plain', '.csv': 'text/csv', '.json': 'application/json', '.xml': 'application/xml', '.zip': 'application/zip', '.doc': 'application/msword', '.xls': 'application/vnd.ms-excel',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
/** Every copy the Runner leaves on a device starts with this, so taking them away never touches a file of the person. */
export const COPY_PREFIX = 'mobile-runner-';
/** How much of a file goes to the page in one message (a multiple of 3, so the base64 pieces join without padding between them). */
export const PIECE = 3 * 128 * 1024;
/**
 * The attachment fields of the page in use that take a file of this name and type: inside components too, and never the ones of a page Ionic keeps hidden behind it.
 * Runs inside the app's page.
 */
export const FILE_FIELDS = `((name, type) => {
  const found = [];
  const takes = el => { const accept = (el.accept || '').toLowerCase().split(',').map(item => item.trim()).filter(Boolean);
    return !accept.length || accept.some(item => item[0] === '.' ? name.toLowerCase().endsWith(item) : item.endsWith('/*') ? type.startsWith(item.slice(0, -1)) : item === type); };
  const walk = root => { for (const el of root.querySelectorAll('*')) {
    if (el.matches('.ion-page-hidden, .ion-page-hidden *, [inert], [inert] *')) continue;
    if (el.matches('input[type=file]:not(:disabled)') && takes(el)) found.push(el);
    if (el.shadowRoot) walk(el.shadowRoot);
  } };
  walk(document);
  return found;
})`;
