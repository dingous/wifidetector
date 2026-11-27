// RF motion evidence only. A quiet channel does not establish an empty room.
const confirmedViews = new WeakMap();

export function temporalMotionView(data) {
  return confirmedViews.get(data) || rawTemporalMotionView(data);
}

function rawTemporalMotionView(data) {
  if (data?.source !== 'esp32' || data._simulated === true) {
    return { valid: false, state: 'unavailable', label: 'Aguardando ESP32 real', detail: 'Sem medição válida de movimento.' };
  }
  const node = data.node_features?.find(n => n.node_id === 1);
  const m = node?.temporal_motion;
  if (!node || node.stale || node.last_seen_ms > 500 || !m ||
      !Number.isFinite(m.score) || m.score < 0 || m.score > 1 ||
      !Number.isFinite(m.threshold) || m.threshold <= 0 || m.threshold >= 1) {
    return { valid: false, state: 'unavailable', label: 'Aguardando sinal válido', detail: 'Sem leitura recente ou janela ainda incompleta.' };
  }
  return {
    valid: true,
    state: m.score > m.threshold ? 'moving' : 'quiet',
    label: m.score > m.threshold ? 'Movimento detectado' : 'Sem movimento detectado',
    detail: `ESP32 1 · índice ${m.score.toFixed(4)} · limiar ${m.threshold.toFixed(4)}`,
  };
}


// UI confirmation only: measured score/threshold and the CSI field stay intact.
// Cache by frame identity so every subscriber uses the same decision, and JSON
// from a server cannot inject a trusted client confirmation.
export class TemporalMotionFilter {
  constructor() { this.reset(); }
  reset() {
    this.moving = false;
    this.resume = null;
    this.highSince = this.lowSince = this.lastTime = this.threshold = null;
  }
  update(data) {
    const raw = rawTemporalMotionView(data);
    const time = data?.timestamp;
    if (!raw.valid || !Number.isFinite(time)) {
      // A short window rebuild can interrupt a still-online radio during a
      // grid transition. Keep only decision memory, never a displayed reading.
      // Invalid frames remain unavailable; the deadline never slides forward.
      const node = data?.node_features?.find(n => n.node_id === 1);
      const candidate = this.resume || (this.moving && this.lastTime !== null ?
        { until: this.lastTime + 2.0, after: this.lastTime, threshold: this.threshold } : null);
      const rebuilding = data?.source === 'esp32' && data._simulated !== true &&
        node && !node.stale && Number.isFinite(node.last_seen_ms) &&
        node.last_seen_ms <= 500 && node.last_seen_ms >= 0 &&
        node.temporal_motion == null && Number.isFinite(time);
      this.reset();
      if (rebuilding && candidate && time > candidate.after && time <= candidate.until) this.resume = candidate;
      const unavailable = { ...raw, valid: false, state: 'unavailable', label: 'Aguardando sinal válido' };
      if (data && typeof data === 'object') confirmedViews.set(data, unavailable);
      return unavailable;
    }
    const measurement = data.node_features.find(n => n.node_id === 1).temporal_motion;
    const threshold = measurement.threshold;
    const enterThreshold = Math.min(0.999, threshold * 1.2);
    if (this.lastTime !== null && (time < this.lastTime || time - this.lastTime > 0.5 || threshold !== this.threshold)) this.reset();
    // Resume only a previously confirmed event, with fresh valid evidence
    // above the original maintenance threshold. Never convert missing data to
    // movement or allow a new event to skip its onset confirmation.
    if (this.resume) {
      const resume = this.resume;
      this.resume = null;
      if (time > resume.after && time <= resume.until && threshold === resume.threshold && raw.state === 'moving') this.moving = true;
    }
    // Replayed/duplicate timestamps never accumulate confirmation time.
    if (time !== this.lastTime) {
      if (!this.moving) {
        this.lowSince = null;
        // A higher onset gate rejects sustained fluctuations near the baseline.
        // Once confirmed, walking only needs the original calibrated threshold.
        if (measurement.score > enterThreshold) {
          this.highSince ??= time;
          if (time - this.highSince >= 0.8) this.moving = true;
        } else this.highSince = null;
      } else {
        this.highSince = null;
        if (measurement.score <= threshold) {
          this.lowSince ??= time;
          if (time - this.lowSince >= 0.4) this.moving = false;
        } else this.lowSince = null;
      }
      this.lastTime = time;
      this.threshold = threshold;
    }
    const view = { ...raw, state: this.moving ? 'moving' : 'quiet',
      label: this.moving ? 'Movimento detectado' : 'Sem movimento detectado',
      enterThreshold, exitThreshold: threshold,
      detail: raw.detail + ` · entrada ${enterThreshold.toFixed(4)} por 0,8 s / saída ${threshold.toFixed(4)} por 0,4 s` };
    confirmedViews.set(data, view);
    return view;
  }
}
