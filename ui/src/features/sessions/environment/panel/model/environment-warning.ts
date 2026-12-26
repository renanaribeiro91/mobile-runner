import { type Control } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';

export const warningOf = (control: Control | null) => control?.ops[0].kind === 'permissions' ? 'Todas as permissões do app voltam ao estado de fábrica.'
  : control?.ops[0].op === 'uninstall' ? 'Isto remove o app deste aparelho, com os dados dele, e não dá para desfazer.'
    : 'Isto apaga dados do app neste aparelho e não dá para desfazer.';
