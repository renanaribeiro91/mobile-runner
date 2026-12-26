import { useEffect, useRef, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { targetFor } from '../../../requirements/tools/model/install-target';
import type { Choices, CreatedDevice } from '../types/virtual-devices.types';
import type { Options } from '../types/use-create-device.types';

/** The models and systems the tools offer, what is picked, and the creation itself. */
export function useCreateDevice({ open, close, platform, installer, onCreated }: Options) {
  const [{ choices, failure }, setFound] = useState<{ choices: Choices | null; failure: string }>({ choices: null, failure: '' });
  const [wanted, setWanted] = useState({ model: '', system: '' });
  const [creating, setCreating] = useState(false);
  const busy = useRef(false);
  const reads = useRef(0);
  // A creation that ends after the window was closed still reaches the list, without taking the choice from whoever moved on.
  const visible = useRef(false);
  visible.current = open;
  const needTarget = choices?.need ? targetFor(choices.need) : null;
  const needStatus = needTarget && installer ? installer.state(needTarget)?.status : undefined;

  async function read() {
    // The answer about another platform, or to an older read, is let go.
    const mine = ++reads.current;
    setFound({ choices: null, failure: '' });
    const found = await ask<Choices>('devices.models', { platform }).then(choices => ({ choices, failure: '' }), error => ({ choices: null, failure: explain(error) }));
    if (mine === reads.current) setFound(found);
  }
// biome-ignore lint/correctness/useExhaustiveDependencies: lê de novo ao abrir, ao trocar de plataforma e quando a instalação do que faltava termina.
  useEffect(() => { if (open) void read(); }, [open, platform, needStatus]);

  const picked = choices?.models.find(item => item.id === wanted.model) ?? choices?.models[0];
  const systems = (choices?.systems ?? []).filter(item => !picked?.systems || picked.systems.includes(item.id));
  const chosenSystem = systems.find(item => item.id === wanted.system) ?? systems[0];
  const families = [...new Set(choices?.models.map(item => item.family))];

  const fail = (failure: string) => setFound(current => ({ ...current, failure }));
  async function create() {
    if (busy.current || !picked || !chosenSystem) return;
    busy.current = true; setCreating(true); fail('');
    try {
      const device = await ask<CreatedDevice>('devices.create', { platform, model: picked.id, system: chosenSystem.id });
      onCreated(device, { select: visible.current });
      close();
    } catch (error) { fail(explain(error)); }
    finally { busy.current = false; setCreating(false); }
  }

  return { choices, failure, creating, needTarget, picked, systems, chosenSystem, families,
    setModel: (model: string) => setWanted(current => ({ ...current, model })), setSystem: (system: string) => setWanted(current => ({ ...current, system })), read, create };
}
