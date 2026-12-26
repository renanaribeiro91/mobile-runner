import test from 'node:test';import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile,symlink} from 'node:fs/promises';import path from 'node:path';import {pathToFileURL} from 'node:url';
import {fixture} from '../../../../support/core/helpers.mjs';import { resolveEngineEntry } from '../../../../../src/shared/process/engine/engine-entry.mjs';
test('ordinary engine entry stays in place; packaged tree is materialized and cached bytes are verified',async t=>{
 const root=await fixture(t),source=path.join(root,'package.asar');
 for(const folder of ['src','node_modules'])await mkdir(path.join(source,folder),{recursive:true});
 await writeFile(path.join(source,'package.json'),JSON.stringify({type:'module'}));
 await writeFile(path.join(source,'src/engine.mjs'),'export const value=1;\n');
 const ordinary=path.join(root,'ordinary.mjs');await writeFile(ordinary,'export {};');
 assert.equal(await resolveEngineEntry(pathToFileURL(ordinary)),ordinary);
 const entry=await resolveEngineEntry(pathToFileURL(path.join(source,'src/engine.mjs')),{root});
 assert.notEqual(entry,path.join(source,'src/engine.mjs'));assert.equal(await readFile(entry,'utf8'),'export const value=1;\n');
 assert.equal(await resolveEngineEntry(pathToFileURL(path.join(source,'src/engine.mjs')),{root}),entry);
 await writeFile(entry,'export const value=2;\n');
 await assert.rejects(resolveEngineEntry(pathToFileURL(path.join(source,'src/engine.mjs')),{root}),{code:'ENGINE_CACHE_TAMPERED'});
 assert.equal(await readFile(path.join(source,'src/engine.mjs'),'utf8'),'export const value=1;\n');
});
test('packaged engine cannot materialize a link outside its package',async t=>{
 const root=await fixture(t),source=path.join(root,'unsafe.asar');
 for(const folder of ['src','node_modules'])await mkdir(path.join(source,folder),{recursive:true});
 await writeFile(path.join(source,'package.json'),'{}');await writeFile(path.join(source,'src/engine.mjs'),'export {};');
 await writeFile(path.join(root,'outside'),'outside');await symlink('../../outside',path.join(source,'node_modules/escape'));
 await assert.rejects(resolveEngineEntry(pathToFileURL(path.join(source,'src/engine.mjs')),{root}),{code:'ENGINE_PACKAGE_LINK_ESCAPE'});
});
