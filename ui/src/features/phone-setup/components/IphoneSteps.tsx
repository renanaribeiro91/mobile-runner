import { devicePaths } from '../../../../../src/shared/domain/devices/device-paths.mjs';

export function IphoneSteps() {
  return <>
    <h4>1. Só na primeira vez</h4>
    <p>Conecte o cabo, desbloqueie o iPhone e toque em <b>Confiar</b>.</p>
    <h4>2. Para rodar apps, ou ver a tela sem cabo</h4>
    <p>No iPhone, abra <b>{devicePaths.iphoneDeveloperMode}</b>, ligue e reinicie o aparelho.</p>
    <h4>3. Pronto para usar</h4>
    <dl>
      <dt>iOS 27 ou mais novo</dt>
      <dd>A tela aparece direto, com cabo ou no mesmo Wi-Fi do Mac.</dd>
      <dt>iOS 26 ou mais antigo, com cabo</dt>
      <dd>A tela aparece direto.</dd>
      <dt>iOS 26 ou mais antigo, sem cabo</dt>
      <dd>No mesmo Wi-Fi do Mac e com esta página aberta, faça como numa TV: no iPhone, abra a <b>Central de Controle</b>, toque em <b>Espelhar Tela</b> e escolha <b>Mobile Runner</b>. A tela entra aqui sozinha, sem instalar nada.</dd>
    </dl>
  </>;
}
