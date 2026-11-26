// RF motion evidence only. A quiet channel does not establish an empty room.
export function temporalMotionView(data) {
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
