import { GuideSteps } from './GuideSteps';
import type { ScreenGuide } from '../types/use-live-screen.types';

/** What the person does on the device for its screen to come, step by step. */
export function LiveGuide({ guide }: { guide: ScreenGuide }) {
  return <section className="live-guide" data-testid="live-guide">
    <h3>{guide.title}</h3>
    <GuideSteps guide={guide} />
  </section>;
}
