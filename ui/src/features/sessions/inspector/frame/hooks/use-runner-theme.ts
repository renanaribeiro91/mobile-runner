import { useEffect, useState } from 'react';
import { runnerTheme } from '../model/runner-look';

/** The theme in use, kept current. */
export function useRunnerTheme() {
  const [theme, setTheme] = useState(runnerTheme);
  useEffect(() => {
    const watch = new MutationObserver(() => setTheme(runnerTheme()));
    watch.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => watch.disconnect();
  }, []);
  return theme;
}
