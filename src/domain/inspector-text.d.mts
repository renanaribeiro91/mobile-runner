export const NO_DEBUGGER: string;
export const NO_PERFORMANCE: string;
export const INSPECTOR_TABS: {
  readonly elements: { readonly label: string; readonly unavailable: string; readonly failed: string };
  readonly sources: { readonly label: string; readonly unavailable: string; readonly failed: string };
  readonly storage: { readonly label: string; readonly unavailable: string; readonly failed: string };
  readonly performance: { readonly label: string; readonly unavailable: string; readonly failed: string };
  readonly store: { readonly label: string; readonly unavailable: string; readonly failed: string };
};
export function inspectorProblemKind(code: string): 'unavailable' | 'failed';
