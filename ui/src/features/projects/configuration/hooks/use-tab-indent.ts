import { useRef, type KeyboardEvent } from 'react';

/** Tab writes two spaces in the editor; after Esc it moves to the next field as usual, until the focus leaves. */
export function useTabIndent(text: string, setText: (text: string) => void, editable: boolean) {
  const free = useRef(false);
  return {
    release: () => { free.current = false; },
    onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
      if (event.key === 'Escape') { free.current = true; return; }
      if (event.key !== 'Tab' || event.shiftKey || !editable || free.current) return;
      event.preventDefault();
      const editor = event.currentTarget, { selectionStart, selectionEnd } = editor;
      setText(`${text.slice(0, selectionStart)}  ${text.slice(selectionEnd)}`);
      requestAnimationFrame(() => editor.setSelectionRange(selectionStart + 2, selectionStart + 2));
    },
  };
}
