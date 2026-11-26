import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GaussianSplatRenderer } from './gaussian-splats.js';

const frame = score => ({ source: 'esp32', nodes: [{ node_id: 1, amplitude: [2, 8] }],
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
  assert.ok(attributes.splatColor.array[1] > attributes.splatColor.array[0]);
  assert.equal(renderer.bodyBlob, undefined);
  renderer.update(frame(0.1));
  assert.ok(attributes.splatColor.array[0] > attributes.splatColor.array[1]);
  renderer.update({ ...frame(0.1), source: 'simulated' });
  assert.equal(attributes.splatColor.array[0], attributes.splatColor.array[1]);
});
