import { findRepository, forSourceMode } from '../../../projects/application/registration/catalog.mjs';
import { contractProblemText } from '../../../projects/domain/contract/contract-problems.mjs';
import { withContractEnvironments, withContractPlatforms } from '../../../projects/application/contract/reading/contract-fields.mjs';
import { availability } from '../../../projects/domain/run/project-run.mjs';
import { contractOfSelection } from '../links/project-links.mjs';

/**
 * What the selected version lets people choose: environments, variants and platforms as the contract at that
 * version declares them (the same overlay Plan and Start apply), falling back to what registration saw. With a
 * contract, `contract` also says which environment, variant and platform combinations it configures.
 */
export async function sessionOptions(root, selection) {
  const registered = await findRepository(root, selection?.repositoryId, { optional: true });
  if (!registered) return null;
  const repository = forSourceMode(registered, selection.sourceMode ?? 'local');
  const options = (manifest, document) => ({ stages: manifest.stages, platforms: manifest.platforms ?? {}, variants: manifest.variants ?? [],
    ...(document ? { contract: {
      names: { environments: Object.fromEntries(Object.entries(document.environments).map(([id, item]) => [id, item.name ?? id])),
        variants: Object.fromEntries(Object.entries(document.variants ?? {}).map(([id, item]) => [id, item.name ?? id])) },
      availability: availability(document), provides: document.provides ?? null, requires: document.requires ?? [] } } : {}) });
  try {
    const document = await contractOfSelection(repository, selection);
    const result = options(withContractEnvironments(withContractPlatforms(registered.manifest, document), document), document);
    if (document) return result;
    return { stages: {}, platforms: {}, variants: [], noConfiguration: true };
  } catch (error) {
    const reason = error?.code === 'PROJECT_CONTRACT_INVALID' ? contractProblemText(error.details) : 'não foi possível ler o arquivo desta versão';
    return { ...options(registered.manifest), unreadable: reason };
  }
}
