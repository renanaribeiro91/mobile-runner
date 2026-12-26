import type { LogEvent } from '../../reading/types/log-model.types';

export type Props = {
  sessionId: string; label?: string; active: boolean; state?: string; fileName?: string; errorsRequest?: boolean; onErrorsShown?: () => void;
  /** False while another tab is in front: nothing is read and no row is rendered, and coming back reads only what is new. */
  visible?: boolean;
  /** Opens the saved file: what support needs to place the logs (project, version, session), so the file stands on its own. */
  about?: [string, string][];
  /** The lines of something that keeps its own log (an install): shown as they come, with nothing to read from the core. */
  entries?: LogEvent[];
};
