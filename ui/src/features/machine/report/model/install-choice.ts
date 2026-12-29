import { INSTALLABLE_TOOLS } from '../../../../../../src/shared/domain/devices/installable-tools.mjs';
import type { InstallTarget } from '../../../requirements/tools/types/install-tool.types';

/** Java is not a choice while something that runs on it goes in. */
export const neededBy = (target: InstallTarget, chosen: InstallTarget[]) => target.id === 'jdk' && chosen.some(other => INSTALLABLE_TOOLS[other.id]?.needsJava);

/** What goes in: everything that is owed unless the person unmarked it, and what is optional only when marked. */
export function chosenOf(targets: InstallTarget[], marks: Record<string, boolean>): InstallTarget[] {
  const marked = targets.filter(target => marks[target.id] ?? !target.optional);
  return targets.filter(target => marked.includes(target) || neededBy(target, marked));
}

/** The tool without the verb of its button. */
export const nameOf = ({ label }: InstallTarget) => { const name = label.replace(/^Instalar /, ''); return name[0].toUpperCase() + name.slice(1); };
