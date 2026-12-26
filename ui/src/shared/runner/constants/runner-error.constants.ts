// Shared IPC error decoding; the main process sends a JSON envelope that Electron prefixes with the channel name.
export const codePattern = /^[A-Z][A-Z0-9_]{2,79}$/;
