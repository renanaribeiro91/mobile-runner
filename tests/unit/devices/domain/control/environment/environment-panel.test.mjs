import test from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_OPS, opKey, allOpKeys } from '../../../../../../src/contexts/devices/domain/control/environment/device-ops.mjs';
import { ENVIRONMENT_FIELDS, ENVIRONMENT_PANEL, ENVIRONMENT_PERMISSIONS } from '../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';
import { tools } from '../../../../../../src/mcp.mjs';

const uiOps = [...ENVIRONMENT_PANEL.flatMap(group => group.rows.flatMap(row => row.controls)), ...Object.values(ENVIRONMENT_FIELDS)].flatMap(control => control.ops.map(item => ({ ...item, control })));

test('paridade: toda ação do painel Ambiente é uma operação do catálogo, com parâmetros que o catálogo aceita', () => {
  for (const { kind, op, params = {}, control } of uiOps) {
    assert(allOpKeys().includes(opKey(kind, op)), `${control.id}: ${kind}.${op} não existe no catálogo`);
    const spec = DEVICE_OPS[kind][op];
    for (const name of Object.keys(params)) assert(name in spec.props, `${control.id}: parâmetro ${name} desconhecido em ${kind}.${op}`);
    for (const name of spec.required) assert(name in params || spec.props.app || control.param === name || control.params?.includes(name), `${control.id}: falta ${name} em ${kind}.${op}`);
  }
});

test('paridade: o agente alcança cada operação do painel pelas ferramentas device_environment e device_app', () => {
  const environment = tools.find(tool => tool.name === 'device_environment');
  const app = tools.find(tool => tool.name === 'device_app');
  const reachable = new Set([
    ...environment.inputSchema.oneOf.filter(item => item.properties).map(item => opKey(item.properties.kind.const, item.properties.op.const)),
    ...app.inputSchema.properties.op.enum.map(op => opKey('app', op)),
  ]);
  for (const { kind, op, control } of uiOps) assert(reachable.has(opKey(kind, op)), `${control.id}: ${kind}.${op} sem ferramenta no MCP`);
});

test('as permissões do seletor são as que a plataforma tem: o catálogo as cita, e as do Android levam o nome completo', () => {
  const described = DEVICE_OPS.permissions.grant.props.permission.description;
  for (const [id] of ENVIRONMENT_PERMISSIONS.web) assert(described.includes(id), `web: ${id}`);
  for (const [id] of ENVIRONMENT_PERMISSIONS.ios) assert(described.includes(id), `ios: ${id}`);
  for (const [id] of ENVIRONMENT_PERMISSIONS.android) assert(id.startsWith('android.permission.'), id);
  for (const list of Object.values(ENVIRONMENT_PERMISSIONS)) assert.equal(new Set(list.map(([id]) => id)).size, list.length);
});
