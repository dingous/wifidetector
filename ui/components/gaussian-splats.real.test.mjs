import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GaussianSplatRenderer } from './gaussian-splats.js';

const frame = score => ({ source: 'esp32', signal_field: { values: [0, 0.25, 0.5, 1] }, nodes: [{ node_id: 1, amplitude: [2, 8] }],
  node_features: [{ node_id: 1, last_seen_ms: 0, stale: false,
    temporal_motion: { score, threshold: 0.07 } }] });

test('real 3D field uses temporal decision, discards simulated sources and ignores body classification', () => {
  const renderer = Object.create(GaussianSplatRenderer.prototype);
  renderer.realMotionOnly = true;
  const attributes = {
    splatColor: { array: new Float32Array(12) },
    splatOpacity: { array: new Float32Array(4) },
    splatSize: { array: new Float32Array(4) },
  };
  renderer.fieldPoints = { geometry: { attributes } };
  renderer.update({ ...frame(0.05), classification: { presence: true, motion_level: 'active' } });
  assert.equal(attributes.splatColor.array[2], 1);
  assert.equal(attributes.splatColor.array[9], 1);
  const originalField = [...attributes.splatColor.array];
  assert.equal(renderer.bodyBlob, undefined);
  renderer.update(frame(0.1));
  assert.deepEqual([...attributes.splatColor.array], originalField);
  renderer.update({ ...frame(0.1), signal_field: { values: [NaN, 0, 0, 0] } });
  assert.equal(attributes.splatColor.array[0], attributes.splatColor.array[1]);
  renderer.update({ ...frame(0.1), source: 'simulated' });
  assert.equal(attributes.splatColor.array[0], attributes.splatColor.array[1]);
});


test('map highlights only calibrated movement and clears on missing signal', () => {
  const renderer = Object.create(GaussianSplatRenderer.prototype);
  renderer.realMotionOnly = true;
  renderer.motionBadge = { style: {}, parentNode: { style: {} } };
  renderer.renderer = { domElement: { style: {} } };
  const attributes = Object.fromEntries(['splatColor', 'splatOpacity', 'splatSize'].map(
    key => [key, { array: new Float32Array(key === 'splatColor' ? 12 : 4) }]));
  renderer.fieldPoints = { geometry: { attributes } };
  renderer.update(frame(0.1));
  assert.match(renderer.motionBadge.textContent, /^● MOVIMENTO DETECTADO/);
  assert.match(renderer.motionBadge.parentNode.style.outline, /solid/);
  renderer.update(frame(0.05));
  assert.match(renderer.motionBadge.textContent, /SEM MOVIMENTO/);
  assert.equal(renderer.motionBadge.parentNode.style.outline, 'none');
  renderer.update({ ...frame(0.1), source: 'simulated' });
  assert.equal(renderer.motionBadge.textContent, 'SEM SINAL VÁLIDO');
});
