import { loadConfigurationContract, loadRepositoryManifest } from '../../../infrastructure/contracts/config-contracts.mjs';
import { withContractEnvironments, withContractPlatforms, withProjectFields } from '../../contract/reading/contract-fields.mjs';
import { readProjectContract } from '../../contract/reading/contract-file.mjs';
import { resolveConfiguration } from './configuration.mjs';

/** Which variables a session of this choice would ask for and which are filled in, read from the version's own contract: what was seen at registration may be older. Only the names. */
export async function variablesStatus({ repositoryId, stage, platform, variant = '', sourceMode, ref }, { secretBridge, root }) {
  const [manifest, registered, { contract }] = await Promise.all([loadRepositoryManifest(repositoryId, root), loadConfigurationContract(repositoryId, root), readProjectContract({ repositoryId, sourceMode, ref }, { root })]);
  const { status } = await resolveConfiguration({
    manifest: withContractEnvironments(withContractPlatforms(manifest, contract), contract), contract: withProjectFields(registered, contract, { owns: true }),
    selection: { stage, platform, variant }, secretBridge, env: {}, root,
  });
  return status;
}
