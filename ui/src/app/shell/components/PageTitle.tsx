import { iconSize } from '../../../shared/icons/constants/icons.constants';
import { pages, type PageId } from '../../navigation/constants/pages.constants';

export function PageTitle({ page }: { page: PageId }) {
  const { icon: Icon, label } = pages.find(item => item.id === page)!;
  return <h1><Icon size={iconSize.lg} aria-hidden="true" />{label}</h1>;
}
