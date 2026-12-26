import { useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { useRunner } from '../../../../shared/runner/hooks/use-runner';

// Platforms some registered project runs on, as the contract of the version in its folder declares them: the others do not count as pending in the menu.
// Read again when a project changes and when the projects screen is left (where projects are added, removed and edited), never on plain navigation.
export function useUsedPlatforms(editingProjects: boolean) {
  const [usedPlatforms, setUsedPlatforms] = useState<string[]>([]);
  const [projectsVersion, setProjectsVersion] = useState(0);
  useRunner(['project.changed', 'catalog.changed'], () => setProjectsVersion(version => version + 1));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `projectsVersion` is the project.changed trigger.
  useEffect(() => {
    if (editingProjects) return;
    let live = true;
    invoke('catalog.list', {}).then(async list => {
      const projects = list as { id?: string; manifest?: { platforms?: Record<string, unknown> } }[];
      const detected = projects.flatMap(item => Object.entries(item.manifest?.platforms ?? {}).filter(([, value]) => value).map(([name]) => name));
      const declared = await Promise.all(projects.flatMap(item => typeof item.id === 'string' ? [item.id] : []).map(repositoryId => invoke('contract.read', { repositoryId, sourceMode: 'local', platformsOnly: true })
        .then(view => (view as { platforms?: string[] }).platforms ?? [], () => [] as string[])));
      if (live) setUsedPlatforms([...new Set([...detected, ...declared.flat()])]);
    }, () => {});
    return () => { live = false; };
  }, [editingProjects, projectsVersion]);
  return usedPlatforms;
}
