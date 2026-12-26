import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
let loaded;
/** TypeScript only parses a project's sources, when one is read: loading it at start would cost the core about 80 MB and 90 ms. */
export const typescript = () => loaded ??= require('typescript');
