import { useState } from 'react';
import { Play } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';

/** A SELECT written by hand over one of the device's databases; it stays as typed while other tables are looked at. */
export function StorageQuery({ database, onRun }: { database: string; onRun: (sql: string) => void }) {
  const [sql, setSql] = useState('');
  return <form className="storage-query" onSubmit={event => { event.preventDefault(); if (sql.trim()) onRun(sql); }}>
    <input type="text" aria-label="Consulta SELECT" placeholder={`SELECT * FROM tabela  ·  ${database}`} value={sql} onChange={event => setSql(event.target.value)} />
    <button type="submit"><Play size={iconSize.md} aria-hidden="true" />Executar</button>
  </form>;
}
