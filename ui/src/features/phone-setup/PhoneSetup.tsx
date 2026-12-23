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

/** Only what is missing: the Runner looks at how far the phone got and the steps already done are not repeated. */
function AndroidSteps() {
  const step = useAndroidStep();
  if (step === 'code') return <><p role="status"><strong>Achei o celular.</strong> Digite os seis números que ele está mostrando.</p><PairAndroid /></>;
  if (step === 'allow') return <><p role="status"><strong>Achei um Android com a Depuração por Wi-Fi ligada.</strong> Só falta liberar este computador, uma vez.</p>
    <p>No celular, em <b>{devicePaths.androidDeveloperOptions}</b>, {PAIR}</p><PairAndroid /></>;
  return <>
    <p role="status">Nenhum sinal do celular ainda. Estar no mesmo Wi-Fi não basta: na primeira vez, ele precisa liberar este computador.</p>
    <h4>1. Libere as opções do desenvolvedor</h4>
    <p>No celular, abra <b>{devicePaths.androidAbout}</b> e toque sete vezes em <b>Número da versão</b>. Em alguns celulares, como os Samsung, ele fica em <b>Informações do software</b>.</p>
    <h4>2. Ligue de um destes jeitos</h4>
    <p>Os dois ficam em <b>{devicePaths.androidDeveloperOptions}</b>.</p>
    <dl>
      <dt>Com cabo</dt>
      <dd>Ligue <b>Depuração USB</b>, conecte o cabo e toque em <b>Permitir</b> no celular.</dd>
      <dt>Sem cabo, só pelo Wi-Fi (Android 11 ou mais novo)</dt>
      <dd>No mesmo Wi-Fi do computador, ligue <b>Depuração por Wi-Fi</b>. Depois, {PAIR}<PairAndroid /></dd>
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
      <dd>Deixe o iPhone desbloqueado e no mesmo Wi-Fi do Mac. Se ele pedir o código de desbloqueio, digite no próprio iPhone.</dd>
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
