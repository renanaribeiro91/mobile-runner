import type { Saved } from '../../../../../shared/saved-file/types/saved-file.types';

export const savedAt = (file: string): Saved => { const cut = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')); return { name: file.slice(cut + 1), folder: file.slice(0, cut), file }; };
