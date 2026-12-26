import type { Note } from '../types/access-settings.types';

export const NoteMessage = ({ note }: { note: Note }) => note.failed ? <p role="alert">{note.text}</p> : <p aria-live="polite" className="hint">{note.text}</p>;
