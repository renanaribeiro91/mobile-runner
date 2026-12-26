import { useState, type DragEvent } from 'react';
import { pathOf } from '../../../../shared/runner/model/runner';

/** A file dragged onto the area: `over` while it is held there, `onFile` when it is let go. */
export function useFileDrop(onFile: (path: string) => void) {
  const [over, setOver] = useState(false);
  return { over, handlers: {
    onDragOver: (event: DragEvent) => { event.preventDefault(); setOver(true); },
    onDragLeave: () => setOver(false),
    onDrop: (event: DragEvent) => {
      event.preventDefault(); setOver(false);
      const dropped = event.dataTransfer.files[0], path = dropped && pathOf(dropped);
      if (path) onFile(path);
    },
  } };
}
