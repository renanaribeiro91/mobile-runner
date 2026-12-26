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
      <dd>Com a chave de <b>Agentes</b> ligada, deixe o iPhone desbloqueado e no mesmo Wi-Fi do Mac; se ele pedir o código de desbloqueio, digite no próprio iPhone. Com ela desligada, abra no Mac o app <b>Espelhamento do iPhone</b> e deixe o iPhone por perto e com a tela bloqueada: esse app da Apple só funciona assim.</dd>
    </dl>
  </>;
}
