import test from 'node:test';
import assert from 'node:assert/strict';
import { neighborsIn } from '../../../../../../src/contexts/devices/infrastructure/connection/network/neighbors.mjs';

const lan = { address: '192.168.0.20', netmask: '255.255.255.0' };

test('os vizinhos da rede saem da tabela do macOS, do Windows e do Linux, sem este computador, a rede toda nem quem não responde', () => {
  const mac = '? (192.168.0.11) at a0:b1:c2:d3:e4:f5 on en0 ifscope [ethernet]\n? (192.168.0.12) at (incomplete) on en0 ifscope [ethernet]\n? (192.168.0.255) at ff:ff:ff:ff:ff:ff on en0\n? (224.0.0.251) at 1:0:5e:0:0:fb on en0\n? (192.168.0.20) at a0:0:0:0:0:1 on en0 permanent';
  const windows = 'Interface: 192.168.0.20 --- 0x5\r\n  Internet Address      Physical Address      Type\r\n  192.168.0.11          a0-b1-c2-d3-e4-f5     dynamic\r\n  192.168.0.255         ff-ff-ff-ff-ff-ff     static\r\n  224.0.0.251           01-00-5e-00-00-fb     static';
  const linux = 'IP address       HW type     Flags       HW address            Mask     Device\n192.168.0.11     0x1         0x2         a0:b1:c2:d3:e4:f5     *        wlan0\n192.168.0.12     0x1         0x0         00:00:00:00:00:00     *        wlan0';
  for (const table of [mac, windows, linux]) assert.deepEqual(neighborsIn(table, lan), ['192.168.0.11']);
});
