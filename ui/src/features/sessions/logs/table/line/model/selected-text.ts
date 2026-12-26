/** A drag that selected text in a line is for copying it: it does not open or close the line. */
export const selectedText = () => (getSelection()?.toString() ?? '') !== '';

/** Text selected inside the list: it is being read or copied, so the list stays as it is. */
export const selectionInside = (view: HTMLElement | null) => { const selection = getSelection(); return Boolean(view && selection && !selection.isCollapsed && selection.anchorNode && view.contains(selection.anchorNode)); };
