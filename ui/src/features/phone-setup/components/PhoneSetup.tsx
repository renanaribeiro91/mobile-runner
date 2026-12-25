import { useState } from 'react';
import { Disclosure } from '../../../shared/components/disclosure';
import { devicePaths } from '../../../../../src/shared/domain/devices/device-paths.mjs';
import { hostIsMac } from '../../../shared/model/platform-labels';
import { useAndroidStep } from '../hooks/use-android-step';
import '../styles/phone-setup.css';

type Platform = 'android' | 'ios';
type Listed = { id: string; name: string; state: string; view?: { available: boolean; reason?: string } };
/** The phone is here and only the person can let it in. */
const WAITING = ['UNAUTHORIZED', 'NO_PERMISSIONS'];

/** Without the box the phone lets this computer in only while the cable is there; with it, Wi-Fi debugging takes it as paired. */
const ALLOW = <>
  <li>Ligue <b>Depuração USB</b>.</li>
  <li>Desbloqueie o celular e conecte-o direto no computador, sem adaptador, com um cabo que passe dados, não só carga.</li>
  <li>Quando ele perguntar, marque a caixinha <b>Sempre permitir</b> e só depois toque em <b>Permitir</b>.</li>
</>;

/** Only what is missing: the Runner looks at how far the phone got and the steps already done are not repeated. */
function AndroidSteps() {
  const step = useAndroidStep();
  if (step !== 'none') return <><p role="status"><strong>Achei um Android com a Depuração por Wi-Fi ligada.</strong> Só falta liberar este computador, uma vez, pelo cabo.</p>
    <ol>{ALLOW}<li>Tire o cabo. Ele aparece aqui pelo Wi-Fi sozinho, em alguns segundos.</li></ol></>;
  return <>
    <p role="status">Nenhum sinal do celular ainda. Se ele já foi liberado, desbloqueie a tela: bloqueado, ele pode não responder no Wi-Fi. Na primeira vez, siga os passos.</p>
    <h4>1. Faça aparecer o menu do desenvolvedor</h4>
    <p>No celular, abra <b>{devicePaths.androidAbout}</b> e toque sete vezes em <b>Número da versão</b>. No Samsung, ele fica em <b>Informações do software</b>. Isso só mostra o menu: ainda falta ligar a opção dentro dele.</p>
    <h4>2. Libere este computador, uma vez</h4>
    <p>Volte para <b>Configurações</b> e abra <b>Opções do desenvolvedor</b>: fica no fim da lista ou dentro de <b>Sistema</b>. No Samsung, se a opção estiver cinza, desligue antes <b>Bloqueador automático</b>, em <b>Configurações › Segurança e privacidade</b>.</p>
    <ol>{ALLOW}</ol>
    <h4>3. Para usar sem cabo</h4>
    <p>No Android 11 ou mais novo, com o celular no mesmo Wi-Fi do computador, ligue <b>Depuração por Wi-Fi</b>, que em alguns celulares se chama <b>Depuração sem fio</b>, e tire o cabo. Com a tela desbloqueada, ele aparece aqui sozinho, em alguns segundos.</p>
  </>;
}

function IphoneSteps() {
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

/** What each phone needs once to be used here, in the same words wherever a phone is chosen. */
export function PhoneSetup({ platform, title }: { platform: Platform; title: string }) {
  const [open, setOpen] = useState(false);
  if (platform === 'ios' && !hostIsMac) return null;
  return <div className="phone-setup"><Disclosure summary={title} onOpen={() => setOpen(true)} onClose={() => setOpen(false)}>{open && (platform === 'android' ? <AndroidSteps /> : <IphoneSteps />)}</Disclosure></div>;
}

/** Under a list of devices: the phone that waits for the person, said without opening the list, and how to bring one that is missing. */
export function MissingPhone({ platform, devices }: { platform: Platform; devices: Listed[] | null }) {
  const waiting = devices?.filter(device => WAITING.includes(device.state)) ?? [];
  return <>
    {waiting.map(device => <p key={device.id} className="notice" data-tone="warn" role="status"><strong>{device.name}</strong>: {device.view?.reason ?? 'libere este computador na tela dele.'}</p>)}
    <PhoneSetup platform={platform} title={platform === 'android' ? 'Meu celular Android não aparece' : 'Meu iPhone não aparece'} />
  </>;
}
