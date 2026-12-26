import type { CopyAction } from '../types/copy-actions.types';

export const textOf = (action: CopyAction) => typeof action.text === 'function' ? action.text() : action.text;
