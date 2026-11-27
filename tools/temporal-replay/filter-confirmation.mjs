// Replays real operator-labelled recordings; emits aggregate counts only.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { TemporalMotionFilter } from '../../ui/components/temporal-motion-view.js';
const threshold = 0.07006820021471166;
const results = [];
for (const argument of process.argv.slice(2)) {
  const separator = argument.indexOf('=');
  const label = argument.slice(0, separator), path = argument.slice(separator + 1);
  if (separator < 1 || !['absent', 'still', 'walking'].includes(label)) throw Error('expected absent|still|walking=path');
  let history = [], last = null;
  const samples = [];
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (line.length > 2_000_000) throw Error('oversized frame');
    const data = JSON.parse(line);
    if (data.type === 'edge_vitals') continue;
    if (data.source !== 'esp32' || data._simulated === true) throw Error('real ESP32 recordings required');
    const feature = data.node_features?.find(n => n.node_id === 1);
    if (!feature || feature.stale) { history = []; continue; }
    const time = data.timestamp, amps = data.nodes?.find(n => n.node_id === 1)?.amplitude?.slice(0, 56);
    if (!Number.isFinite(time) || !amps?.length) continue;
    if (last !== null && time <= last) continue;
    if ((last !== null && time - last > .5) || (history.length && history[0].length !== amps.length)) history = [];
    last = time;
    if (amps.length < 2 || amps.some(v => !Number.isFinite(v) || v < 0)) { history = []; continue; }
    const rms = Math.sqrt(amps.reduce((s, v) => s + v*v, 0) / amps.length);
    if (rms <= 1e-9) { history = []; continue; }
    history.push(amps.map(v => v / rms));
    if (history.length > 32) history.shift();
    if (history.length < 32) continue;
    const step = Math.sqrt(history[31].reduce((s, v, k) => s + (v-history[30][k])**2, 0) / amps.length);
    let variance = 0;
    for (let k = 0; k < amps.length; k++) {
      const mean = history.reduce((s, row) => s + row[k], 0) / 32;
      variance += history.reduce((s, row) => s + (row[k]-mean)**2, 0) / 32;
    }
    samples.push([time, .5 * (step + Math.sqrt(variance / amps.length))]);
  }
  if (samples.length < 100) throw Error('insufficient real frames');
  const start = samples[0][0], end = samples.at(-1)[0];
  // Previous release for a like-for-like retrospective comparison.
  let oldMoving=false, high=null, low=null, previous=null;
  const baseline = new Map(samples.map(([time, score]) => {
    if (previous !== null && time-previous > .5) { oldMoving=false; high=low=null; }
    previous=time;
    if (score > threshold) { low=null; high ??= time; if (time-high >= .8) oldMoving=true; }
    else { high=null; low ??= time; if (time-low >= .6) oldMoving=false; }
    return [time, oldMoving];
  }));
  const continuous = new TemporalMotionFilter();
  const decisions = new Map(samples.map(([time, score]) => [time, continuous.update({source:'esp32', timestamp:time, node_features:[{node_id:1,stale:false,last_seen_ms:0,temporal_motion:{score,threshold}}]}).state === 'moving']));
  const blocks = [];
  for (const [split, lo, hi] of [['review', start, start + .6*(end-start)], ['later', start + .6*(end-start)+5, end]]) {
    const filter = new TemporalMotionFilter();
    let frames=0, raw=0, confirmed=0, cold=0, old=0;
    for (const [time, score] of samples.filter(s => s[0] >= lo && s[0] <= hi)) {
      const frame = {source:'esp32', timestamp:time, node_features:[{node_id:1, stale:false, last_seen_ms:0, temporal_motion:{score,threshold}}]};
      frames++; raw += Number(score > threshold); old += Number(baseline.get(time));
      confirmed += Number(decisions.get(time));
      cold += Number(filter.update(frame).state === 'moving');
    }
    blocks.push({split,frames,raw_moving_frames:raw,previous_moving_frames:old,confirmed_moving_frames:confirmed,cold_start_moving_frames:cold});
  }
  results.push({label,blocks});
}
if (!results.length) throw Error('provide labelled recording paths');
console.log(JSON.stringify({evidence:'MEASURED_REPLAY', limitation:'Retrospective same-session review; not independent validation. UI confirmation, not human occupancy.', enter_seconds:.8, exit_seconds:.4, onset_margin:1.2, threshold, results}, null, 2));
