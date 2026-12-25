import { useEffect, useState } from 'react';
import { sessionReport } from '../../../../../../src/contexts/observation/domain/report/session-report.mjs';
import { invoke } from '../../../../shared/runner/runner';
import { explain } from '../../../../shared/runner/runner-error';
import { saveFile, useSaved } from '../../../../shared/components/saved-file';
import { isTiming, passesFilter, type LogEvent } from '../model/log-model';
import { READ_LIMIT, readWholeSession } from '../model/log-reading';
import type { Detail } from '../components/RequestDetail';
import type { LogFilters } from './use-log-filters';

const DETAILS_AT_ONCE = 20;
const NOTICE_MS = 4000;
type Options = { sessionId: string; fileName: string; title: string; about: [string, string][]; rows: LogEvent[]; events: LogEvent[]; entries?: LogEvent[]; filter: LogFilters['filter'] };

/** Saves the lines the filters let through as a report, with each request whole. */
export function useLogExport({ sessionId, fileName, title, about, rows, events, entries, filter }: Options) {
  const [notice, setNotice] = useState('');
  const [saved, setSaved] = useSaved();
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (!notice || saving) return; const timer = setTimeout(() => setNotice(''), NOTICE_MS); return () => clearTimeout(timer); }, [notice, saving]);
  async function exportLogs() {
    if (saving) return;
    setSaving(true); setNotice('Salvando os logs…');
    try {
      // Requests go with their full detail (headers and bodies), loaded a few at a time so the window stays responsive.
      const source = entries || rows.length < READ_LIMIT ? events : (await readWholeSession(sessionId).catch(() => rows)).filter(log => !isTiming(log));
      // Saving keeps the device's native log too: only the screen leaves it out by default.
      const all = source.filter(log => passesFilter(log, { ...filter, native: true }));
      const requests: Record<string, Detail> = {};
      const wanted = all.filter(log => log.channel === 'http' && log.id);
      for (let at = 0; at < wanted.length; at += DETAILS_AT_ONCE) {
        await Promise.all(wanted.slice(at, at + DETAILS_AT_ONCE).map(async log => {
          const detail = await invoke('session.request', { sessionId, id: log.id }).catch(() => null) as Detail | null;
          if (detail) requests[log.id!] = detail;
        }));
      }
      const report = sessionReport({ title, facts: about, events: all, requests, generatedAt: new Date().toISOString() });
      setSaved(await saveFile(sessionId, 'md', fileName, new TextEncoder().encode(report + '\n')));
      setNotice('');
    } catch (error) { setNotice(explain(error)); }
    finally { setSaving(false); }
  }
  return { notice, setNotice, saved, saving, exportLogs };
}
