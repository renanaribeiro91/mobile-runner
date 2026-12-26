import { writeFile } from 'node:fs/promises';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';

const transferOf = () => import('../../../contexts/projects/application/configuration/transfer/config-transfer.mjs');

/** Taking the projects and environments from one machine to another. */
export const configurationCommands = {
  'config.export': async options => {
    const skipped = [];
    const document = await (await transferOf()).exportConfiguration({ skipped });
    const left = skipped.map(item => ({ ...item, message: errorMessages[item.code] }));
    if (options.path === undefined) {
      if (left.length) process.stderr.write(`${JSON.stringify({ skipped: left })}\n`);
      return document;
    }
    await writeFile(options.path, `${JSON.stringify(document, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    return { exported: true, path: options.path, projects: document.projects.length, ...(left.length ? { skipped: left } : {}) };
  },
  'config.import': async options => {
    requireCondition(typeof options.path === 'string', 'ARGUMENT_INVALID');
    const transfer = await transferOf();
    const document = await transfer.readConfigFile(options.path);
    // Without --yes only the plan is shown; applying keeps every local value (the UI offers per-field choice).
    if (options.yes !== true) return transfer.planImport({ document });
    const paths = Object.fromEntries((options.checkout ?? []).map(value => {
      const at = value.indexOf('='); requireCondition(at > 0 && at < value.length - 1, 'ARGUMENT_INVALID');
      return [value.slice(0, at), value.slice(at + 1)];
    }));
    return transfer.applyImport({ document, choices: { paths } });
  },
};
