import assert from 'node:assert/strict';
import test from 'node:test';
import { inOrder } from '../../../../../../ui/src/features/live-screen/stream/model/picture-order.ts';

const REST = '0000000128ee00000001658812';
const picture = header => Uint8Array.from(Buffer.from(`00000001${header}${REST}`, 'hex'));
const shown = bytes => Buffer.from(bytes).toString('hex');

test('o vídeo que não diz a ordem dos quadros passa a dizer, e o resto da imagem não muda', () => {
  for (const [before, after] of [['27640028ac5680e00f1e5d', '27640028ac5680e00f1e5e01e1108d40'], ['27420032ab40220096f2e8', '27420032ab40220096f2f00f08846a']]) {
    const said = inOrder(picture(before));
    assert.equal(shown(said), `00000001${after}${REST}`);
    assert.equal(inOrder(said), said);
  }
});

test('o que já diz a ordem, o que não é cabeçalho e o que veio cortado passam intactos', () => {
  for (const header of ['6764002aacb201c01e3cbe0220000003002000000f11e30649', '65881234', '2764']) { const same = picture(header); assert.equal(inOrder(same), same); }
});
