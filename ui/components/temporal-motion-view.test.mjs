import { test } from 'node:test';
import assert from 'node:assert/strict';
import { temporalMotionView, TemporalMotionFilter } from './temporal-motion-view.js';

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


const timed = (time, score) => ({ ...frame(score), timestamp: time });
test('confirmation rejects brief spikes but retains sustained walking and bridges short dips', () => {
  const filter = new TemporalMotionFilter();
  const samples = [[0, .05], [.1, .1], [.3, .1], [.4, .05], [.5, .05]];
  for (const [t, score] of samples) assert.equal(filter.update(timed(t, score)).state, 'quiet');
  for (const t of [1, 1.2, 1.4, 1.6]) assert.equal(filter.update(timed(t, .1)).state, 'quiet');
  const moving = timed(1.81, .1);
  assert.equal(filter.update(moving).state, 'moving');
  assert.equal(temporalMotionView(moving).state, 'moving');
  assert.equal(moving.node_features[0].temporal_motion.score, .1);
  assert.equal(filter.update(timed(2, .05)).state, 'moving');
  assert.equal(filter.update(timed(2.2, .1)).state, 'moving');
  for (const t of [2.4, 2.6]) assert.equal(filter.update(timed(t, .05)).state, 'moving');
  assert.equal(filter.update(timed(2.81, .05)).state, 'quiet');
});
test('invalid data, gaps, clock resets and threshold changes discard confirmation', () => {
  for (const interruption of ['stale', 'gap', 'backwards', 'threshold', 'simulated']) {
    const filter = new TemporalMotionFilter();
    for (const t of [1, 1.2, 1.4, 1.6, 1.81]) filter.update(timed(t, .1));
    const next = timed(2, .1);
    if (interruption === 'stale') next.node_features[0].stale = true;
    if (interruption === 'gap') next.timestamp = 3;
    if (interruption === 'backwards') next.timestamp = .1;
    if (interruption === 'threshold') next.node_features[0].temporal_motion.threshold = .08;
    if (interruption === 'simulated') next.source = 'simulated';
    assert.notEqual(filter.update(next).state, 'moving');
  }
});
test('duplicate frames cannot confirm motion and JSON flags cannot bypass confirmation', () => {
  const filter = new TemporalMotionFilter();
  for (let i = 0; i < 50; i++) assert.equal(filter.update(timed(1, .1)).state, 'quiet');
  const spoof = { ...timed(1.2, .05), client_motion: { state: 'moving' } };
  assert.equal(temporalMotionView(spoof).state, 'quiet');
});


test('onset margin suppresses near-threshold interference without dropping confirmed walking', () => {
  const filter = new TemporalMotionFilter();
  for (const time of [1, 1.2, 1.4, 1.6, 1.8, 2, 2.2]) {
    assert.equal(filter.update(timed(time, .08)).state, 'quiet');
  }
  for (const time of [2.4, 2.6, 2.8, 3, 3.21]) filter.update(timed(time, .1));
  for (const time of [3.4, 3.6, 3.8, 4, 4.2]) {
    const view = filter.update(timed(time, .08));
    assert.equal(view.state, 'moving');
    assert.ok(Math.abs(view.enterThreshold - .084) < 1e-10);
    assert.equal(view.exitThreshold, .07);
  }
  filter.update(timed(4.4, .05));
  assert.equal(filter.update(timed(4.81, .05)).state, 'quiet');
});


test('short radio window rebuild remains gray then resumes an already confirmed event', () => {
  const filter = new TemporalMotionFilter();
  for (const t of [1, 1.2, 1.4, 1.6, 1.81]) filter.update(timed(t, .1));
  const rebuilding = t => ({source:'esp32', timestamp:t, node_features:[{node_id:1,stale:false,last_seen_ms:0,temporal_motion:null}]});
  for (const t of [2, 2.3, 2.6]) assert.equal(filter.update(rebuilding(t)).state, 'unavailable');
  assert.equal(filter.update(timed(2.9, .08)).state, 'moving');
  assert.equal(filter.update(timed(3.1, .05)).state, 'moving');
  assert.equal(filter.update(timed(3.51, .05)).state, 'quiet');
});
test('window recovery cannot invent events, extend deadlines or survive an outage', () => {
  const rebuilding = t => ({source:'esp32',timestamp:t,node_features:[{node_id:1,stale:false,last_seen_ms:0,temporal_motion:null}]});
  const fresh = () => {
    const filter = new TemporalMotionFilter();
    for (const t of [1, 1.2, 1.4, 1.6, 1.81]) filter.update(timed(t, .1));
    return filter;
  };
  const quiet = new TemporalMotionFilter();quiet.update(timed(1, .05));quiet.update(rebuilding(1.2));
  assert.equal(quiet.update(timed(1.4, .1)).state, 'quiet');
  for (const kind of ['expired','stale','threshold','quiet','clock']) {
    const filter = fresh(); filter.update(rebuilding(2));
    const next = timed(2.4,.08);
    if(kind === 'expired') {filter.update(rebuilding(4));next.timestamp=4.1;}
    if(kind === 'stale') {const stale=rebuilding(2.2);stale.node_features[0].stale=true;filter.update(stale);}
    if(kind === 'threshold') next.node_features[0].temporal_motion.threshold=.075;
    if(kind === 'quiet') next.node_features[0].temporal_motion.score=.05;
    if(kind === 'clock') next.timestamp=1;
    assert.notEqual(filter.update(next).state,'moving',kind);
  }
});
