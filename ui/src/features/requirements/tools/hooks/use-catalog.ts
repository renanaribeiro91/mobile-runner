import { useEffect, useState } from 'react';
import type { PrerequisiteLink } from '../types/prerequisites.types';
import { load } from '../model/prerequisite-catalog';

export function useCatalog() {
  const [map, setMap] = useState<Map<string, PrerequisiteLink>>(new Map());
  useEffect(() => { let active = true; void load().then(value => { if (active) setMap(value); }).catch(() => {}); return () => { active = false; }; }, []);
  return map;
}
