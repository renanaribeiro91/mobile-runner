/** One decodable H.264 access unit in Annex B form (start codes kept), as WebCodecs expects without a description. */
export type AccessUnit = { key: boolean; data: Uint8Array };
