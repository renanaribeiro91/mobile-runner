import type { InputHTMLAttributes } from 'react';

export function Switch(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role'>) {
  // biome-ignore lint/a11y/useAriaPropsForRole: the native checkbox already exposes its checked state; aria-checked is not allowed on it.
  return <input type="checkbox" role="switch" {...props} />;
}
