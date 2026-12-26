import { Cookie, Database, HardDrive, Timer } from 'lucide-react';
import type { Kind } from '../../table/types/storage.types';

export const flat: [Kind, string, typeof HardDrive][] = [['local', 'localStorage', HardDrive], ['session', 'sessionStorage', Timer], ['cookies', 'Cookies', Cookie]];
export const groups: [Kind, string, typeof HardDrive][] = [['indexeddb', 'IndexedDB', Database], ['sqlite', 'SQLite', Database]];
