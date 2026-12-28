import type { ScreenGuide } from '../types/use-live-screen.types';

/** The steps alone, for a place that already shows the title. */
export function GuideSteps({ guide }: { guide: ScreenGuide }) {
  return <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>;
}
