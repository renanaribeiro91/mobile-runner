import { useEffect, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { noticesOf } from '../../../requirements/plan/model/version-notices';
import type { VersionNotice } from '../../../requirements/plan/types/version-notices.types';
import { SETTLED_MS } from '../constants/plan-report.constants';

/** The version notices of a choice, before Iniciar: the same read-only check the project page makes, once the choice rests. What is missing is still said only by Iniciar, and a check that fails says nothing. `request` is null while there is nothing to check. */
export function useVersionNotices(request: object | null): VersionNotice[] {
  const wanted = request ? JSON.stringify(request) : '';
  const [found, setFound] = useState<{ of: string; notices: VersionNotice[] }>({ of: '', notices: [] });
  useEffect(() => {
    if (!wanted) return;
    let current = true;
    const timer = setTimeout(() => {
      ask<{ items?: unknown[] }>('session.plan', JSON.parse(wanted)).then(plan => { if (current) setFound({ of: wanted, notices: noticesOf(plan?.items ?? []) }); }, () => {});
    }, SETTLED_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [wanted]);
  return found.of === wanted ? found.notices : [];
}
