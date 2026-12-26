import { Database, Layers, SquareMousePointer } from 'lucide-react';
import { INSPECTOR_TABS } from '../../../../../../../src/contexts/observation/domain/inspector/inspector-text.constants.mjs';
import type { Tab } from '../types/inspector.types';

/** Console and network live in the Logs and the page's measures in Desempenho; the inspector only holds what they do not show. */
export const tabs: [Tab, string, typeof Database][] = [['elements', INSPECTOR_TABS.elements.label, SquareMousePointer], ['storage', INSPECTOR_TABS.storage.label, Database], ['store', INSPECTOR_TABS.store.label, Layers]];
