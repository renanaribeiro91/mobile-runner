import { useMemo, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { CopyActions } from '../../../values/copy/components/CopyActions';
import { JsonTree } from '../../../values/tree/components/JsonTree';
import { parseJsonNode } from '../../../values/tree/model/value-node';
import { base64Info, formattedText, shapeOf, pairs } from '../model/format';
import { FORMAT_LIMIT, FORMAT_MAX } from '../constants/format.constants.ts';
import type { Shape } from '../types/format.types';
import { bytesText } from '../../../../../../../../src/shared/domain/values/size/bytes.mjs';
import type { Body } from '../../detail/types/request-detail.types';
import { BodyText } from './BodyText';
import { shapeNames } from '../constants/shape-names.constants';
import { PairsTable } from './PairsTable';

/** One body in its best form (like the {} of DevTools): Formatado by type, Original as it came; Copiar follows the view on. Heavy ones open as they came and format on the click. */
export function BodyView({ body, label, save, onFail }: { body: Body; label: string; save(): void; onFail: () => void }) {
  const text = body.text ?? '';
  const shape = useMemo<Shape>(() => body.kind === 'json' ? 'json' : shapeOf(text, body.contentType), [body.kind, text, body.contentType]);
  const canFormat = shape !== 'text' && body.size <= FORMAT_MAX;
  const [raw, setRaw] = useState(body.size > FORMAT_LIMIT || !canFormat);
  const tree = useMemo(() => shape === 'json' && !raw && canFormat && text ? parseJsonNode(text) : null, [shape, raw, canFormat, text]);
  const shown = useMemo(() => !raw && canFormat && shape !== 'json' && shape !== 'form' ? formattedText(text, shape) : null, [raw, canFormat, shape, text]);
  const table = useMemo(() => !raw && canFormat && shape === 'form' ? pairs(text) : null, [raw, canFormat, shape, text]);
  const decoded = useMemo(() => !raw && canFormat && shape === 'base64' ? base64Info(text) : null, [raw, canFormat, shape, text]);
  if (body.kind === 'empty') return <p className="hint">Sem conteúdo.</p>;
  if (body.kind === 'unavailable') return <p className="hint">Conteúdo não disponível: o aparelho informou {bytesText(body.announced ?? 0)}, mas não entregou o conteúdo ao Runner (comum em arquivos que o próprio app serve).</p>;
  if (body.kind === 'binary') return <p className="hint">{body.contentType ?? 'Conteúdo binário'} · {bytesText(body.size)} <button type="button" className="link" onClick={save}><Download size={14} aria-hidden="true" />Salvar arquivo</button></p>;
  const copyText = () => raw || !canFormat ? text : (shape === 'json' && !tree ? text : formattedText(text, shape) ?? text);
  return <>
    <div className="request-meta">
      <span>{body.contentType ?? 'texto'} · {bytesText(body.size)}{canFormat && ` · ${shapeNames[shape]}`}</span>
      {canFormat && <fieldset className="segmented"><legend className="sr-only">Formato do conteúdo</legend>
        <button type="button" className="segment" aria-pressed={!raw} onClick={() => setRaw(false)}>Formatado</button>
        <button type="button" className="segment" aria-pressed={raw} onClick={() => setRaw(true)}>Original</button>
      </fieldset>}
      <CopyActions label="Ações do conteúdo" onFail={onFail} actions={[{ id: 'body', label: 'Copiar conteúdo', Icon: Copy, text: copyText }]} />
    </div>
    {body.size > FORMAT_MAX && <p className="hint">Grande demais para formatar: aparece como chegou.</p>}
    {tree ? <JsonTree node={tree} />
      : table ? <PairsTable rows={table} onFail={onFail} />
      : decoded ? <>
        <p className="hint">Base64 · {bytesText(decoded.bytes)} decodificado{decoded.decoded === null && ': não é texto. Use Original para ver o valor.'}</p>
        {decoded.decoded !== null && <BodyText text={decoded.decoded} label={label} />}
      </>
      : <BodyText text={shown ?? text} label={label} />}
  </>;
}
