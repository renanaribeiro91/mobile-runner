import { Check, Copy } from 'lucide-react';
import type { CopyResult } from '../types/help-article.types';

/** Said to whoever reads and to whoever listens: the example was copied, or how to copy it by hand. */
export function CopyStatus({ result }: { result: CopyResult | null }) {
  const Icon = result?.copied ? Check : Copy;
  return <p className="help-copy-status" role="status">{result && <Icon size={15} aria-hidden="true" />}{result?.text}</p>;
}
