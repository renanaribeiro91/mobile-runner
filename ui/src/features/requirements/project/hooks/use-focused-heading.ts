import { useEffect, useRef } from 'react';
import type { RequirementsFocus } from '../../tools/types/prerequisites.types';

/** What was asked to be seen is scrolled to and focused, once per request. */
export function useFocusedHeading(focus: RequirementsFocus | null, chosen: RequirementsFocus | null) {
  const heading = useRef<HTMLHeadingElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando o foco muda, para rolar até o título uma vez.
  useEffect(() => {
    if (!chosen || chosen.tab) return;
    heading.current?.scrollIntoView({ block: 'start' }); heading.current?.focus();
  }, [focus]);
  return heading;
}
