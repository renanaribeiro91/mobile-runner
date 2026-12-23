import { useState } from 'react';
import { Disclosure } from '../disclosure';
import { devicePaths } from '../../../../src/shared/domain/device-paths.mjs';
import { hostIsMac } from '../platform-labels';
import { PairAndroid } from './PairAndroid';
import { useAndroidStep } from './use-android-step';
import './phone-setup.css';

type Platform = 'android' | 'ios';
type Listed = { id: string; name: string; state: string; view?: { available: boolean; reason?: string } };
/** The phone is here and only the person can let it in. */
const WAITING = ['UNAUTHORIZED', 'NO_PERMISSIONS'];

const PAIR = <>toque em <b>Depuração por Wi-Fi</b> e depois em <b>Parear dispositivo com código</b>. Ele mostra seis números: digite aqui.</>;

/** Without the box the phone lets this computer in only while the cable is there; with it, Wi-Fi debugging takes it as paired. */
const ALWAYS = <>Ligue <b>Depuração USB</b> e conecte o celular desbloqueado. Quando ele perguntar, marque a caixinha <b>Sempre permitir</b> e só depois toque em <b>Permitir</b>.</>;

/** Only what is missing: the Runner looks at how far the phone got and the steps already done are not repeated. */
function AndroidSteps() {
  const step = useAndroidStep();
  if (step === 'code') return <><p role="status"><strong>Achei o celular.</strong> Digite os seis números que ele está mostrando.</p><PairAndroid /></>;
  if (step === 'allow') return <><p role="status"><strong>Achei um Android com a Depuração por Wi-Fi ligada.</strong> Só falta liberar este computador, uma vez.</p>
    <dl>
      <dt>Com cabo, sem código</dt>
      <dd>{ALWAYS} Depois pode tirar o cabo: ele aparece aqui pelo Wi-Fi sozinho.</dd>
      <dt>Sem cabo</dt>
      <dd>No celular, em <b>{devicePaths.androidDeveloperOptions}</b>, {PAIR}<PairAndroid /></dd>
    </dl></>;
  return <>
    <p role="status">Nenhum sinal do celular ainda. Estar no mesmo Wi-Fi não basta: na primeira vez, ele precisa liberar este computador.</p>
    <h4>1. Faça aparecer o menu do desenvolvedor</h4>
    <p>No celular, abra <b>{devicePaths.androidAbout}</b> e toque sete vezes em <b>Número da versão</b>. No Samsung, ele fica em <b>Informações do software</b>. Isso só mostra o menu: ainda falta ligar a opção dentro dele.</p>
    <h4>2. Abra o menu e ligue uma opção</h4>
    <p>Volte para <b>Configurações</b> e abra <b>Opções do desenvolvedor</b>: fica no fim da lista ou dentro de <b>Sistema</b>. Desça até <b>Depuração</b>. No Samsung, se a opção estiver cinza, desligue antes <b>Bloqueador automático</b>, em <b>Configurações › Segurança e privacidade</b>.</p>
    <dl>
      <dt>Com cabo</dt>
      <dd><ol>
        <li>Ligue <b>Depuração USB</b>.</li>
        <li>Desbloqueie o celular e conecte-o direto no computador, sem adaptador, com um cabo que passe dados, não só carga.</li>
        <li>Quando o celular perguntar, marque a caixinha <b>Sempre permitir</b> e só depois toque em <b>Permitir</b>.</li>
        <li>Para usar também sem cabo, no Android 11 ou mais novo, ligue <b>Depuração por Wi-Fi</b>. Depois pode tirar o cabo: ele aparece aqui pelo Wi-Fi, sem código.</li>
      </ol></dd>
      <dt>Sem cabo (Android 11 ou mais novo)</dt>
      <dd><ol>
        <li>Deixe o celular no mesmo Wi-Fi do computador.</li>
        <li>Ligue <b>Depuração por Wi-Fi</b>, que em alguns celulares se chama <b>Depuração sem fio</b>. É outra opção, diferente da Depuração USB.</li>
        <li>Toque no nome dela, não na chave, para abrir a tela dela.</li>
        <li>Toque em <b>Parear dispositivo com código</b> e deixe os seis números na tela.</li>
        <li>Digite os seis números aqui:<PairAndroid /></li>
      </ol></dd>
    </dl>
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
      <dd>Com a chave de <b>Agentes</b> ligada, deixe o iPhone desbloqueado e no mesmo Wi-Fi do Mac; se ele pedir o código de desbloqueio, digite no próprio iPhone. Com ela desligada, abra no Mac o app <b>Espelhamento do iPhone</b> e deixe o iPhone bloqueado e por perto.</dd>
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
