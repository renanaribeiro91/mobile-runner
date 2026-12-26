import { useEffect, useState } from 'react';
import { invoke } from '../../../shared/runner/model/runner';
import { labelsOf } from '../model/project-labels';

/** The name of each registered project, to say whose session or folder holds the space. */
export function useProjectLabels(reading: boolean) {
  const [labels, setLabels] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!reading) return;
    let live = true;
    invoke('catalog.list', {}).then(items => { if (live) setLabels(labelsOf(items)); }, () => {});
    return () => { live = false; };
  }, [reading]);
  return labels;
}
