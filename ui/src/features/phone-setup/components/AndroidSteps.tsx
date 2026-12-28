import { devicePaths } from '../../../../../src/shared/domain/devices/device-paths.mjs';
import { phoneOutOfReach } from '../../../../../src/shared/domain/devices/phone-out-of-reach.mjs';
import { hostIsMac } from '../../../shared/platforms/model/platform-labels';
import { useAndroidStep } from '../hooks/use-android-step';
import { AllowSteps } from './AllowSteps';

/** Only what is missing: the Runner looks at how far the phone got and the steps already done are not repeated. */
export function AndroidSteps() {
  const step = useAndroidStep();
  if (step === 'blocked') return <p role="status"><strong>Achei um Android na rede, mas este computador não consegue falar com ele.</strong> {phoneOutOfReach(hostIsMac)}</p>;
  if (step !== 'none') return <><p role="status"><strong>Achei um Android com a Depuração por Wi-Fi ligada.</strong> Só falta liberar este computador, uma vez, pelo cabo.</p>
    <ol><AllowSteps /><li>Tire o cabo. Ele aparece aqui pelo Wi-Fi sozinho, em alguns segundos.</li></ol></>;
  return <>
    <p role="status">Nenhum sinal do celular ainda. Se ele já foi liberado, desbloqueie a tela: bloqueado, ele pode não responder no Wi-Fi. Na primeira vez, siga os passos.</p>
    <h4>1. Faça aparecer o menu do desenvolvedor</h4>
    <p>No celular, abra <b>{devicePaths.androidAbout}</b> e toque sete vezes em <b>Número da versão</b>. No Samsung, ele fica em <b>Informações do software</b>. Isso só mostra o menu: ainda falta ligar a opção dentro dele.</p>
    <h4>2. Libere este computador, uma vez</h4>
    <p>Volte para <b>Configurações</b> e abra <b>Opções do desenvolvedor</b>: fica no fim da lista ou dentro de <b>Sistema</b>. No Samsung, se a opção estiver cinza, desligue antes <b>Bloqueador automático</b>, em <b>Configurações › Segurança e privacidade</b>.</p>
    <ol><AllowSteps /></ol>
    <h4>3. Para usar sem cabo</h4>
    <p>No Android 11 ou mais novo, com o celular no mesmo Wi-Fi do computador, ligue <b>Depuração por Wi-Fi</b>, que em alguns celulares se chama <b>Depuração sem fio</b>, e tire o cabo. Com a tela desbloqueada, ele aparece aqui sozinho, em alguns segundos.</p>
  </>;
}
