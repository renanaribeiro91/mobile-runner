export type Query = { repositoryId: string; stage: string; platform: string; variant: string; selection: { sourceMode: 'local' | 'ref'; ref?: string } };
