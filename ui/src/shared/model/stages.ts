/** Stage helpers shared by the screens: every environment is listed and labelled the same way, in the project's order. */
type StageSpec = { name?: string } | null | undefined;
export type StageMap = Record<string, unknown>;

const names: Record<string, string> = { development: 'Desenvolvimento', staging: 'Homologação', production: 'Produção', local: 'Local', test: 'Teste' };

export const orderedStages = (stages: StageMap | undefined) => Object.keys(stages ?? {});

/** The project's first environment. */
export const defaultStage = (stages: StageMap | undefined) => orderedStages(stages)[0] ?? '';

export function stageLabel(stages: StageMap | undefined, stage: string) {
  return (stages?.[stage] as StageSpec)?.name || names[stage.toLowerCase()] || stage;
}

export type Cells = Record<string, Record<string, Record<string, { available: boolean }>>>;
/** The first environment and platform the contract really configures, so a default pick never lands on one that cannot run. */
export function firstRunnable(cells: Cells | undefined, variant: string, platforms: string[]) {
  for (const [stage, byPlatform] of Object.entries(cells?.[variant] ?? {})) {
    const platform = platforms.find(name => byPlatform[name]?.available);
    if (platform) return { stage, platform };
  }
  return null;
}
