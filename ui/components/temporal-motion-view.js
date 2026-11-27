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
    this.highSince = this.lowSince = this.lastTime = this.threshold = null;
  }
  update(data) {
    const raw = rawTemporalMotionView(data);
    const time = data?.timestamp;
    if (!raw.valid || !Number.isFinite(time)) {
      this.reset();
      const unavailable = { ...raw, valid: false, state: 'unavailable', label: 'Aguardando sinal válido' };
      if (data && typeof data === 'object') confirmedViews.set(data, unavailable);
      return unavailable;
    }
    const threshold = data.node_features.find(n => n.node_id === 1).temporal_motion.threshold;
    if (this.lastTime !== null && (time < this.lastTime || time - this.lastTime > 0.5 || threshold !== this.threshold)) this.reset();
    // Replayed/duplicate timestamps never accumulate confirmation time.
    if (time !== this.lastTime) {
      if (raw.state === 'moving') {
        this.lowSince = null;
        this.highSince ??= time;
        if (time - this.highSince >= 0.8) this.moving = true;
      } else {
        this.highSince = null;
        this.lowSince ??= time;
        if (time - this.lowSince >= 0.6) this.moving = false;
      }
      this.lastTime = time;
      this.threshold = threshold;
    }
    const view = { ...raw, state: this.moving ? 'moving' : 'quiet',
      label: this.moving ? 'Movimento detectado' : 'Sem movimento detectado',
      detail: raw.detail + ' · confirmação temporal 0,8 s / saída 0,6 s' };
    confirmedViews.set(data, view);
    return view;
  }
}
