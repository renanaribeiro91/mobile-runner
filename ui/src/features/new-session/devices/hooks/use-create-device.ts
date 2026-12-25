import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/runner';
import { explain } from '../../../../shared/runner/runner-error';
import { targetFor, type Installer } from '../../../requirements/components/install-tool';
import type { Choices, CreatedDevice, Platform } from '../model/virtual-devices.types';

const call = <T,>(channel: string, payload: object) => invoke(channel, payload) as Promise<T>;

type Options = { open: boolean; close: () => void; platform: Platform; installer?: Installer; onCreated: (device: CreatedDevice, options: { select: boolean }) => void };

/** The models and systems the tools offer, what is picked, and the creation itself. */
export function useCreateDevice({ open, close, platform, installer, onCreated }: Options) {
  const [choices, setChoices] = useState<Choices | null>(null);
  const [failure, setFailure] = useState('');
  const [model, setModel] = useState('');
  const [system, setSystem] = useState('');
  const [creating, setCreating] = useState(false);
  const busy = useRef(false);
  // A creation that ends after the window was closed still reaches the list, without taking the choice from whoever moved on.
  const visible = useRef(false);
  visible.current = open;
  const needTarget = choices?.need ? targetFor(choices.need) : null;
  const needStatus = needTarget && installer ? installer.state(needTarget)?.status : undefined;

  async function read() {
    setChoices(null); setFailure('');
    try { setChoices(await call<Choices>('devices.models', { platform })); }
    catch (error) { setFailure(explain(error)); }
  }
// biome-ignore lint/correctness/useExhaustiveDependencies: lê de novo ao abrir, ao trocar de plataforma e quando a instalação do que faltava termina.
  useEffect(() => { if (open) void read(); }, [open, platform, needStatus]);

  const picked = choices?.models.find(item => item.id === model) ?? choices?.models[0];
  const systems = (choices?.systems ?? []).filter(item => !picked?.systems || picked.systems.includes(item.id));
  const chosenSystem = systems.find(item => item.id === system) ?? systems[0];
  const families = [...new Set(choices?.models.map(item => item.family))];

  async function create() {
    if (busy.current || !picked || !chosenSystem) return;
    busy.current = true; setCreating(true); setFailure('');
    try {
      const device = await call<CreatedDevice>('devices.create', { platform, model: picked.id, system: chosenSystem.id });
      onCreated(device, { select: visible.current });
      close();
    } catch (error) { setFailure(explain(error)); }
    finally { busy.current = false; setCreating(false); }
  }

  return { choices, failure, creating, needTarget, picked, systems, chosenSystem, families, setModel, setSystem, read, create };
}
