// @ts-check
import { LEFT_OUT, LEFT_OUT_FILES, TEST_FILES } from '../../../domain/search/code-search.constants.mjs';

export const MAX_OUTPUT = 8 * 1024 * 1024;
export const MAX_LINE = 4000;
export const TIMEOUT_MS = 15000;
export const EXCLUDED = [...LEFT_OUT.map(name => `:(exclude,glob)**/${name}/**`), ...[...LEFT_OUT_FILES, ...TEST_FILES].flatMap(name => [`:(exclude,glob)**/${name}`, `:(exclude,glob)**/${name}/**`])];
