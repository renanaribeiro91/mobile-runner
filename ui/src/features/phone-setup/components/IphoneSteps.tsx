import { devicePaths } from '../../../../../src/shared/domain/devices/device-paths.mjs';

export function IphoneSteps() {
  return <>
    <h4>1. Só na primeira vez</h4>
    <p>Conecte o cabo, desbloqueie o iPhone e toque em <b>Confiar</b>.</p>
    <h4>2. Para rodar apps, ou ver a tela sem cabo</h4>
    <p>No iPhone, abra <b>{devicePaths.iphoneDeveloperMode}</b>, ligue e reinicie o aparelho.</p>
    <h4>3. Pronto para usar</h4>
    <dl>
      <dt>Com cabo</dt>
      <dd>A tela aparece direto.</dd>
      <dt>Sem cabo</dt>
      <dd>Basta o iPhone estar no mesmo Wi-Fi do Mac: a tela aparece sozinha. Nenhum app precisa ser aberto, nem no Mac nem no iPhone.</dd>
    </dl>
  </>;
}
