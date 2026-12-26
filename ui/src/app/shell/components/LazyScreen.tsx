import { Suspense, type ReactNode } from 'react';
import { ScreenBoundary } from '../../../shared/feedback/components/ScreenBoundary';
import { Skeleton } from '../../../shared/feedback/components/Skeleton';

/** A screen loaded the first time it opens: a failure or a wait there never takes the rest of the app along. */
export function LazyScreen({ when, children }: { when: boolean; children: ReactNode }) {
  return when && <ScreenBoundary><Suspense fallback={<Skeleton label="Carregando…" />}>{children}</Suspense></ScreenBoundary>;
}
