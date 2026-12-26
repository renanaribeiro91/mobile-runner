import { catalog } from '../../saved/model/viewport-memory';

export const groups = [...new Set(catalog.map(item => item.group))];
