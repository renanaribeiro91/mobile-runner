import { BusyText } from '../../../../shared/feedback/components/BusyText';

export function ValuesFileButtons({ importing, exporting, canExport, onImport, onExport }: { importing: boolean; exporting: boolean; canExport: boolean; onImport: () => void; onExport: () => void }) {
  return <div className="inline">
    <button type="button" title="Lê um arquivo NOME=valor (formato .env) e substitui os valores das variáveis que estão nele." disabled={importing} aria-busy={importing} onClick={onImport}><BusyText busy={importing} idle="Importar de arquivo" working="Importando…" /></button>
    <button type="button" title="Grava os valores preenchidos num arquivo NOME=valor (formato .env)." disabled={exporting || !canExport} aria-busy={exporting} onClick={onExport}><BusyText busy={exporting} idle="Exportar para arquivo" working="Exportando…" /></button>
  </div>;
}
