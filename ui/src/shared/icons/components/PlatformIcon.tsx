import { iconSize, platformIcons } from '../constants/icons.constants';

export function PlatformIcon({ platform, size = iconSize.sm }: { platform?: string; size?: number }) {
  const Icon = platformIcons[platform ?? ''];
  return Icon ? <Icon size={size} aria-hidden="true" /> : null;
}
