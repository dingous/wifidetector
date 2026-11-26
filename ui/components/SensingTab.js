/** Real ESP32 motion evidence with a schematic 3D radio display. */
import { SensingService } from '../services/sensing.service.js';
import { temporalMotionView } from './temporal-motion-view.js';
import { GaussianSplatRenderer } from './gaussian-splats.js';

export class SensingTab {
  constructor(container, { service } = {}) {
    this.container = container;
    this._service = service || new SensingService({ allowSimulation: false });
    this._signalMap = null;
    this._lastMapData = null;
    this._mapObserver = null;
    this._disposed = false;
    this._unsubData = null;
    this._unsubState = null;
    this._motionTimer = null;
    this._lastMotionAt = 0;
  }

  async init() {
    this.container.innerHTML = `
      <h2>Movimento — ESP32 real</h2>
      <div id="sensingSourceBanner" class="sensing-source-banner sensing-source-reconnecting">
        Conectando à ESP32…
      </div>
      <div class="sensing-card" id="temporalMotionCard">
        <div class="sensing-card-title">Movimento detectado pelo sinal Wi-Fi</div>
        <div class="sensing-big-value" id="temporalMotionLabel" role="status" aria-live="polite">
          Aguardando sinal válido
        </div>
        <p id="temporalMotionDetail">Aguardando medições da placa.</p>
        <p id="temporalSignalDetail">Sinal da ESP32 indisponível.</p>
        <p>Indicador experimental ajustado às gravações deste cômodo.
          Sem movimento não confirma ausência de pessoas.</p>
        <p><strong>Vermelho: movimento · Verde: sem movimento · Cinza: sem sinal</strong></p>
      </div>
      <div class="sensing-card">
        <h3>Mapa 3D do sinal Wi-Fi</h3>
        <p>Vermelho: movimento detectado. Verde: sem movimento detectado. Cinza: sem sinal.</p>
        <p>Grade e esferas são esquemáticas: não representam paredes, cômodos ou localização de pessoas.
          O tamanho dos pontos usa amplitudes reais da ESP32. Arraste para girar e use a roda para aproximar.</p>
        <div id="radioSignalMap" style="width:100%;height:450px;border-radius:8px;overflow:hidden">
          Carregando mapa 3D…
        </div>
      </div>
    `;
    this._paintMotion('unavailable');
    void this._loadMap();
    this._unsubData = this._service.onData(data => this._onSensingData(data));
    this._unsubState = this._service.onStateChange(state => this._onStateChange(state));
    this._service.start();
    this._motionTimer = setInterval(() => {
      if (Date.now() - this._lastMotionAt > 1500) this._showUnavailable();
    }, 500);
  }

  _showUnavailable() {
    this._lastMotionAt = 0;
    this._signalMap?.clear();
    this._lastMapData = null;
    this._paintMotion('unavailable');
    this._setText('temporalMotionLabel', 'Aguardando sinal válido');
    this._setText('temporalMotionDetail', 'Sem medição recente da ESP32.');
    this._setText('temporalSignalDetail', 'Sinal da ESP32 indisponível.');
  }

  _onSensingData(data) {
    const motion = temporalMotionView(data);
    this._lastMapData = data;
    this._signalMap?.update(data);
    this._paintMotion(motion.state);
    this._setText('temporalMotionLabel', motion.label);
    this._setText('temporalMotionDetail', motion.detail);
    if (!motion.valid) {
      this._lastMotionAt = 0;
      this._setText('temporalSignalDetail', 'Sinal da ESP32 indisponível.');
      return;
    }
    this._lastMotionAt = Date.now();
    const node = data.node_features.find(n => n.node_id === 1);
    const rssi = Number.isFinite(node.rssi_dbm) ? `${node.rssi_dbm.toFixed(0)} dBm` : 'indisponível';
    const fps = Number.isFinite(node.frame_rate_hz) ? `${node.frame_rate_hz.toFixed(1)} quadros/s` : 'taxa indisponível';
    this._setText('temporalSignalDetail', `ESP32 conectada · sinal ${rssi} · ${fps}`);
  }

  _onStateChange(state) {
    if (state !== 'connected') this._showUnavailable();
    const live = state === 'connected' && this._service.dataSource === 'live';
    const text = state === 'auth-required'
      ? 'Token necessário — configure o acesso à API.'
      : live ? 'Dados reais da ESP32 · simulação desativada'
        : 'Aguardando conexão com dados reais da ESP32';
    this._setText('sensingSourceBanner', text);
    const banner = this.container.querySelector('#sensingSourceBanner');
    if (banner) banner.className = 'sensing-source-banner ' +
      (live ? 'sensing-source-live' : 'sensing-source-reconnecting');
  }

  _setText(id, text) {
    const element = this.container.querySelector('#' + id);
    if (element) element.textContent = text;
  }

  _paintMotion(state) {
    const palette = {
      moving: { color: '#dc2626', background: 'rgba(220,38,38,0.08)' },
      quiet: { color: '#15803d', background: 'rgba(21,128,61,0.08)' },
      unavailable: { color: '#6b7280', background: 'rgba(107,114,128,0.08)' },
    };
    const selected = palette[state] || palette.unavailable;
    const label = this.container.querySelector('#temporalMotionLabel');
    const card = this.container.querySelector('#temporalMotionCard');
    if (label) {
      label.style.color = selected.color;
      label.style.fontSize = 'clamp(1.8rem, 5vw, 3rem)';
      label.style.fontWeight = '800';
      label.style.textTransform = 'uppercase';
      label.style.padding = '16px 0';
    }
    if (card) {
      card.style.borderLeft = `4px solid ${selected.color}`;
      card.style.backgroundColor = selected.background;
    }
  }

  async _loadMap() {
    const viewport = this.container.querySelector('#radioSignalMap');
    try {
      if (!window.THREE) await new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = './vendor/three-r128.min.js';
        script.onload = resolve;
        script.onerror = reject;
        document.head.appendChild(script);
      });
      if (this._disposed) return;
      viewport.textContent = '';
      this._signalMap = new GaussianSplatRenderer(viewport, {
        width: viewport.clientWidth || 800, height: 450, realMotionOnly: true,
      });
      this._signalMap.clear();
      if (this._lastMapData) this._signalMap.update(this._lastMapData);
      this._mapObserver = new ResizeObserver(() => {
        if (viewport.clientWidth > 0) this._signalMap.resize(viewport.clientWidth, 450);
      });
      this._mapObserver.observe(viewport);
    } catch {
      if (!this._disposed) viewport.textContent = 'Mapa 3D indisponível; o indicador real de movimento continua ativo.';
    }
  }

  dispose() {
    this._disposed = true;
    this._mapObserver?.disconnect();
    this._signalMap?.dispose();
    if (this._motionTimer) clearInterval(this._motionTimer);
    if (this._unsubData) this._unsubData();
    if (this._unsubState) this._unsubState();
    this._service.stop();
  }
}
