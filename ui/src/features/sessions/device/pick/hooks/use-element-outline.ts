import { useRef } from 'react';
import type { Size } from '../../touch/types/device-input.types';
import type { Found } from '../types/element-outline.types';

/** The outline of the element under the pointer, moved straight on the page of the window: a render at every move would be late. */
export function useElementOutline() {
  const box = useRef<HTMLDivElement>(null);
  return {
    box,
    show({ box: place, name, width, height }: Found, size: Size | null) {
      const node = box.current; if (!node) return;
      node.hidden = !place || !size;
      if (!place || !size) return;
      const share = (value: number, whole: number) => `${value / whole * 100}%`;
      Object.assign(node.style, { left: share(place.x, size.width), top: share(place.y, size.height), width: share(place.w, size.width), height: share(place.h, size.height) });
      node.dataset.label = `${name} · ${width} × ${height}`;
      node.dataset.side = place.y + place.h > size.height * 0.9 ? 'inside' : 'below';
    },
    hide() { if (box.current) box.current.hidden = true; },
  };
}
