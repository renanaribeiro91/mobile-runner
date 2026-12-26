import { LevelMark } from '../../../../../../shared/icons/components/LevelMark';
import { levelLabels } from '../../../reading/constants/log-labels.constants';
import { levels } from '../../../reading/model/log-model';

export function LevelIcon({ severity }: { severity: string }) {
  const level = levels.find(([, , members]) => members.includes(severity))?.[0] ?? 'info';
  return <span className="log-level" data-level={level} role="img" aria-label={levelLabels[severity]} title={levelLabels[severity]}><LevelMark level={level} /></span>;
}
