// The two property-list encodings Apple's inspector services speak: binary (Web Inspector, lockdown replies in some
// builds) and XML (usbmuxd, lockdown). Only the types those services use: dict, array, string, data, integer, real, boolean.
export const MAGIC = 'bplist00';
