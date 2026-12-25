import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { runnerSourceHash } from '../../src/contexts/source/infrastructure/evidence/runner-source.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
await writeFile(new URL('../../dist/provenance.json',import.meta.url),JSON.stringify({schemaVersion:1,distributionType:'mobile-runner',runnerSourceHash:await runnerSourceHash(root)},null,2)+'\n');
