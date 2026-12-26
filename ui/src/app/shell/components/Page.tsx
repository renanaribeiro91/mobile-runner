import type { ReactNode } from 'react';
import type { PageId } from '../../navigation/constants/pages.constants';
import { PageTitle } from './PageTitle';

/** One page of the app. It stays mounted while another is in front, so what the person was doing survives navigation; `description` brings the title along (a screen that draws its own title goes without it). */
export function Page({ id, current, description, children }: { id: PageId; current: PageId; description?: string; children: ReactNode }) {
  return <div className="page" hidden={current !== id}>
    {description && <><PageTitle page={id} /><p className="page-description">{description}</p></>}
    {children}
  </div>;
}
