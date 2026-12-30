// @ts-check
export const DOWNLOADS = '/sdcard/Download';
/** Android ends the task of a cleared app 1 s later, and takes with it an app reopened at that moment. */
export const CLEARED_TASK_ENDS_MS = 1200;
export const PHYSICAL = 'Só existe no emulador: um aparelho de verdade não aceita esse comando.';
export const NO_COMMAND = /Unknown command|unknown command|Can't find service|No shell command implementation|inaccessible or not found/;
export const PROBLEM = /(^|\n)\s*(Error\b|Exception\b|Failure\b|Failed\b|KO\b|Usage:|java\.lang\.\w+|Security exception|No activities found)/i;
export const ANDROID_DEPENDS = 'depende da versão do Android';
