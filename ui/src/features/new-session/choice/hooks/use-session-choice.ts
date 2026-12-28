import { useEffect, useReducer, useRef, useState } from 'react';
import { lastChoice, remember } from '../../../../shared/memory/model/last-choice';
import { objectives } from '../../objective/model/objectives';
import { choose, firstChoice, projectChosen, sourceModeOf } from '../model/session-choice';
import type { Objective, Origin, Repository, Selection } from '../types/session-choice.types';

/** What the person chose, and which answers on their way still belong to it. */
export function useSessionChoice() {
  const [{ selection, preflight }, dispatch] = useReducer(choose, undefined, firstChoice);
  const [objective, setObjective] = useState<Objective>('dev');
  const [origin, setOrigin] = useState<Origin>('branch');
  /** Grows at every change: an answer asked for an older number is dropped. */
  const requestId = useRef(0);
  /** The person already pressed Iniciar for this choice. */
  const pressed = useRef(false);
  const refTouched = useRef(false), stagePicked = useRef(false);
  const { repositoryId } = selection;

  useEffect(() => {
    if (!repositoryId) return;
    remember(repositoryId);
    const saved = objectives.find(item => item.value === lastChoice(repositoryId).objective);
    if (saved) setObjective(saved.value);
  }, [repositoryId]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a troca de projeto devolve a escolha de versão e ambiente à pessoa.
  useEffect(() => { refTouched.current = false; stagePicked.current = false; }, [repositoryId]);

  function changeField(field: Exclude<keyof Selection, 'links'>, value: string) {
    ++requestId.current;
    pressed.current = false;
    if (field === 'ref') refTouched.current = true;
    if (field === 'stage') stagePicked.current = true;
    if ((field === 'platform' || field === 'stage') && repositoryId) remember(repositoryId, { [field]: value });
    if (field === 'device' && repositoryId) remember(repositoryId, { devices: { ...lastChoice(repositoryId).devices, [selection.platform]: value } });
    dispatch({ type: 'field', field, value });
  }
  function changeProject(repository?: Repository) {
    ++requestId.current;
    pressed.current = false;
    dispatch(projectChosen(repository));
  }
  function chooseObjective(value: Objective) {
    setObjective(value);
    if (repositoryId) remember(repositoryId, { objective: value });
  }

  // A project change that resets the mode is brought back to the one of the objective.
  const wantedMode = sourceModeOf(objective, origin);
  // biome-ignore lint/correctness/useExhaustiveDependencies: só quando o modo pedido ou o atual divergem.
  useEffect(() => { if (selection.sourceMode !== wantedMode) changeField('sourceMode', wantedMode); }, [wantedMode, selection.sourceMode]);
  // Installing needs a device: the web has none.
  useEffect(() => { if (selection.platform === 'web' && objective === 'install') setObjective('dev'); }, [selection.platform, objective]);

  return { selection, preflight, dispatch, objective, origin, setOrigin, requestId, pressed, refTouched, stagePicked, changeField, changeProject, chooseObjective };
}
export type SessionChoice = ReturnType<typeof useSessionChoice>;
