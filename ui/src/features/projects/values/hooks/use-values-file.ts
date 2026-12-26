import { useState } from 'react';
import { useBusy } from '../../../../shared/feedback/hooks/use-busy';
import { ask, invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { exportedTo, importedFrom, noOutcome } from '../model/file-outcome';
import type { Exported, Imported, ValuesPlace } from '../types/project-values.types';

/** The values of one environment read from a NAME=value file, or written to one. */
export function useValuesFile({ repositoryId, stage, selection }: ValuesPlace, onImported: () => Promise<void>) {
  const [outcome, setOutcome] = useState(noOutcome);
  const importing = useBusy(), exporting = useBusy();
  const fail = (error: unknown) => setOutcome(current => ({ ...current, failure: explain(error) }));
  async function importFile() {
    try {
      const [path] = (await ask<{ paths: string[] }>('files.pick', { kind: 'file' })).paths;
      if (!path) return;
      setOutcome(importedFrom(path, await ask<Imported>('secrets.importEnv', { repositoryId, stage, ...selection, path })));
      await onImported();
    } catch (error) { fail(error); }
  }
  async function exportFile() {
    try {
      const done = await ask<Exported>('secrets.exportEnv', { repositoryId, stage, ...selection });
      setOutcome(exportedTo(done));
      if (done.count) await invoke('files.reveal', { path: done.file }).catch(() => {});
    } catch (error) { fail(error); }
  }
  return { outcome, forgetFailure: () => setOutcome(current => ({ ...current, failure: '' })),
    importing: importing.busy, exporting: exporting.busy, importFile: () => { void importing.run(importFile); }, exportFile: () => { void exporting.run(exportFile); } };
}
