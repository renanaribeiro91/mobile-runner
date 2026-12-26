import { kindLabels } from '../../../../../../src/contexts/projects/domain/version/version-label.mjs';
import { SessionFacts } from '../../../sessions/workspace/facts/components/SessionFacts';
import type { useTargetDevices } from '../../devices/hooks/use-target-devices';
import type { useInstallFile } from '../../install/hooks/use-install-file';
import type { useLinkedProjects } from '../../linked/hooks/use-linked-projects';
import type { useProjectOptions } from '../../project/hooks/use-project-options';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import type { StartAction } from '../hooks/use-start-action';
import { startSentence } from '../model/start-sentence';
import { StartButton } from './StartButton';

/** "Resumo": what will run, in one sentence, and the button that does it. */
export function SessionSummary({ choice: { selection, preflight, objective, origin }, version, target, installFile, linked, action }: {
  choice: SessionChoice; version: ReturnType<typeof useProjectOptions>; target: ReturnType<typeof useTargetDevices>;
  installFile: ReturnType<typeof useInstallFile>; linked: ReturnType<typeof useLinkedProjects>; action: StartAction;
}) {
  const { selected, options } = version;
  const { native } = target;
  const fromFile = objective === 'install' && origin === 'file';
  const used = fromFile ? installFile.devices?.find(device => device.id === installFile.device) : target.used;
  const deviceLine = !native ? '' : fromFile || selection.device ? used?.name ?? '' : used ? `${used.name} (automático)` : 'Automático';
  const code = fromFile ? '' : objective === 'dev' ? version.refs?.current?.name ?? '' : selection.ref.trim();
  return <aside className="ns-summary" aria-label="Resumo">
    <h3 className="ns-title">Resumo</h3>
    {selected && <SessionFacts row={{ id: '', state: '', kind: kindLabels[objective], label: selected.manifest.displayName, version: fromFile || !preflight.appVersion ? '' : `v${preflight.appVersion}`,
      code, stage: selection.stage ? version.stageName(selection.stage) : '', variant: options.variants.length > 0 ? version.variantName(selection.variant) : '',
      platform: selection.platform, device: deviceLine, status: ['', undefined], ended: false, relation: '' }} testIds={false} />}
    <p className="ns-sentence" aria-live="polite" aria-atomic="true" data-testid="summary-text">
      {startSentence({ chosen: Boolean(selected), objective, native, fromFile, noDevices: target.none, device: used?.name, ref: selection.ref.trim(), linked: linked.active.length })}</p>
    <div className="start-bar">
      <StartButton state={action.state} busy={action.busy} disabled={!selected || action.refused} onPress={action.press} />
      {objective === 'branch' && native && !target.none && <small className="hint" data-testid="start-effect">Substitui o app que já estiver no aparelho.</small>}
    </div>
  </aside>;
}
