import { createContext } from 'react';
import type { Facet } from '../../../reading/types/log-model.types';

export const FacetContext = createContext<((facet: Facet) => void) | null>(null);
