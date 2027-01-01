import { phoneOutOfReach } from '../../../../../../src/shared/domain/devices/phone-out-of-reach.mjs';
import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import type { ComputerProblem } from '../types/use-phones.types';

/** What is missing in this computer, said once and not in each phone. */
export function ComputerNotice({ problem }: { problem: ComputerProblem }) {
  return <p className="mirror-computer" role="status">{problem === 'offline'
    ? 'Este computador está sem rede local. Ligue-o ao mesmo Wi-Fi do celular ou use o cabo.'
    : <>Este computador não consegue falar com um celular que está na rede. {phoneOutOfReach(hostIsMac)}</>}</p>;
}
