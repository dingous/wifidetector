import { test } from 'node:test';
import assert from 'node:assert/strict';
import { temporalMotionView } from './temporal-motion-view.js';

const frame = (score = 0.05) => ({ source: 'esp32', node_features: [{
  node_id: 1, stale: false, last_seen_ms: 10,
  temporal_motion: { score, threshold: 0.07, moving: true },
}] });

test('uses temporal score, not legacy presence or an unverified moving flag', () => {
  assert.equal(temporalMotionView(frame()).label, 'Sem movimento detectado');
  assert.equal(temporalMotionView(frame()).state, 'quiet');
  assert.equal(temporalMotionView(frame(0.1)).label, 'Movimento detectado');
  assert.equal(temporalMotionView(frame(0.1)).state, 'moving');
  assert.equal(temporalMotionView(frame(0.07)).label, 'Sem movimento detectado');
});
test('rejects simulated, stale, missing and malformed measurements', () => {
  for (const data of [{ source: 'simulated' }, { ...frame(), _simulated: true },
    { source: 'esp32' }, frame(NaN), frame(Infinity)]) {
    assert.equal(temporalMotionView(data).valid, false);
    assert.equal(temporalMotionView(data).state, 'unavailable');
  }
  const old = frame(); old.node_features[0].last_seen_ms = 501;
  assert.equal(temporalMotionView(old).valid, false);
  assert.equal(temporalMotionView(old).state, 'unavailable');
});
