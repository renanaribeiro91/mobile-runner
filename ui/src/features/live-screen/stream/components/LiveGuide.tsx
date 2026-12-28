import type { ScreenGuide } from '../types/use-live-screen.types';

/** How the person turns the live video on, step by step, beside the picture so it never covers it. It leaves by itself when the video comes in. */
export function LiveGuide({ guide }: { guide: ScreenGuide | null }) {
  return guide && <section className="live-guide" role="status" data-testid="live-guide">
    <strong>{guide.title}</strong>
    <ol>{guide.steps.map(step => <li key={step}>{step}</li>)}</ol>
  </section>;
}
