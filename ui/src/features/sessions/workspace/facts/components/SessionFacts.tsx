import { PlatformIcon } from '../../../../../shared/icons/components/icons';
import { platformLabels } from '../../../../../shared/platforms/model/platform-labels';
import type { RowView, Fact } from '../types/session-facts.types';

export const platformName = (platform: string) => platformLabels[platform] ?? platform;
/** The text a screen reader gets for an item: the fields in one sentence. */
export const spoken = (row: RowView) => [row.label, row.version, row.code, row.stage, row.variant, platformName(row.platform)].filter(Boolean).join(', ');

/** The fields of an open item, each with its short label above the value, all in the same plain text (the type too: the tag is for the list); a field with nothing to say is not drawn, and neither is its label. */
/** `testIds` off for the summary of Nova sessão, so the open item's fields are the only ones a test or a script finds by id. */
export function SessionFacts({ row, testIds = true }: { row: RowView; testIds?: boolean }) {
  const facts: Fact[] = [
    { label: 'Projeto', value: row.label, testId: 'fact-project' },
    { label: 'Versão', value: row.version, testId: 'session-version' },
    { label: 'Código', value: row.code, testId: 'session-code' },
    { label: 'Ambiente', value: row.stage, testId: 'fact-stage' },
    { label: 'Variante', value: row.variant, testId: 'fact-variant' },
    { label: row.device ? 'Aparelho' : 'Plataforma', value: row.device || platformName(row.platform), platform: row.platform, testId: 'fact-device' },
    { label: 'Tipo', value: row.kind, testId: 'session-kind' },
  ];
  return <dl className="session-identity" aria-label="Identificação">{facts.filter(fact => fact.value).map(fact => <div key={fact.label} className="session-fact">
    <dt>{fact.label}</dt>
    <dd data-testid={testIds ? fact.testId : undefined} title={fact.value}>{fact.platform && <PlatformIcon platform={fact.platform} />}<span>{fact.value}</span></dd>
  </div>)}</dl>;
}
