import { sensingService } from '../services/sensing.service.js';
import { temporalMotionView } from './temporal-motion-view.js';
import { apiService } from '../services/api.service.js';

const field = (label, name) => `<p>${label}: <strong data-real-field="${name}">indisponível</strong></p>`;
export class OriginalRealPanels {
  constructor(root) { this.root = root; this.lastAt = 0; }

  prepare() {
    const subtitle = this.root.querySelector('.subtitle');
    subtitle.removeAttribute('data-i18n');
    subtitle.textContent = 'CSI real da ESP32 — movimento calibrado; pose humana ainda não compatível';
    const setSection = (id, title, body) => {
      document.getElementById(id).innerHTML = `<h2>${title}</h2><div class="sensing-card">${body}</div>`;
    };
    setSection('dashboard', 'Estado real da instalação', field('Movimento', 'motion') + field('Fonte', 'source') +
      field('Sinal', 'rssi') + field('Taxa', 'fps') + '<p>Movimento experimental. Pessoa parada, contagem e pose ainda não validadas nesta instalação.</p>');
    setSection('hardware', 'Hardware — ESP32 conectada', field('Nó', 'node') + field('Sinal', 'rssi') +
      field('Taxa recebida', 'fps') + field('Subportadoras recebidas', 'bins') +
      '<p>Os valores vêm do rádio. Não há matriz 3×3 instalada. Fase não está disponível neste stream.</p>');
    setSection('performance', 'Desempenho medido do enlace', field('Quadros recebidos', 'fps') + field('Idade do quadro', 'age') +
      field('Índice de movimento', 'score') + field('Limiar calibrado', 'threshold') + '<p>Taxa de quadros não é precisão de detecção humana.</p>');
    setSection('applications', 'Aplicações disponíveis', '<p>Monitoramento experimental de movimento e intensidade do sinal Wi-Fi no cômodo de teste.</p><p>Identidade, contagem, pose e monitoramento de saúde não estão validados com este hardware e os modelos disponíveis.</p>');
    setSection('training', 'Modelos oficiais e gravações', '<p>Os modelos foram baixados para o servidor e conferidos, sem substituir o detector calibrado.</p><div id="officialModelCatalog">Carregando catálogo…</div>' +
      field('Modelo ativo no runtime', 'active-model') + field('Gravações preservadas', 'recordings') +
      '<button type="button" id="refreshModelSetup">Atualizar estado</button><p>Sem modelo de pose compatível e sem rótulos de articulações, treinamento de pose não pode ser concluído com estas gravações.</p>');
    document.getElementById('architecture').insertAdjacentHTML('afterbegin', '<div class="sensing-card"><strong>Instalação atual:</strong> ESP32 → CSI real → cálculo temporal → movimento calibrado. A arquitetura abaixo descreve recursos do projeto; não comprova que os modelos de pose estejam instalados ou validados.</div>');
    for (const [filename, id, title, body] of [
      ['pose-fusion.html', 'pose-fusion', 'Pose Fusion', '<p>Modelo de pose incompatível com a única ESP32 atual. Nenhuma câmera será iniciada e nenhum esqueleto será apresentado como detecção real.</p>'],
      ['observatory.html', 'observatory', 'Observatory — rádio real', field('Movimento', 'motion') + field('Sinal', 'rssi') + field('Taxa recebida', 'fps') + '<p>Observação do enlace real. Os cenários artificiais do demonstrador não são executados.</p>'],
    ]) {
      const link = this.root.querySelector(`a[href="${filename}"]`);
      const button = document.createElement('button'); button.className = 'nav-tab';
      button.dataset.tab = id; button.textContent = title; button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', id); button.setAttribute('aria-selected', 'false'); link.replaceWith(button);
      const section = document.createElement('section'); section.id = id; section.className = 'tab-content';
      section.setAttribute('role', 'tabpanel'); this.root.appendChild(section); setSection(id, title, body);
    }
    this.radioPanel = document.createElement('div');
    document.getElementById('sensing').replaceChildren(this.radioPanel);
    document.getElementById('demo').replaceChildren();
    this.root.querySelector('.subtitle').textContent = 'CSI real da ESP32 — movimento calibrado; pose humana ainda não compatível';
    document.getElementById('refreshModelSetup').addEventListener('click', () => void this.refreshModels());
  }

  start() {
    const set = (name, text) => this.root.querySelectorAll(`[data-real-field="${name}"]`).forEach(el => { el.textContent = text; });
    this.set = set;
    const clear = () => {
      for (const name of ['source', 'rssi', 'fps', 'bins', 'node', 'age', 'score', 'threshold']) set(name, 'indisponível');
      set('motion', 'Sem sinal válido');
    };
    this.unsubscribe = sensingService.onData(data => {
      const view = temporalMotionView(data);
      if (!view.valid) { this.lastAt = 0; clear(); return; }
      this.lastAt = Date.now();
      const node = data.node_features.find(n => n.node_id === 1);
      const radio = data.nodes?.find(n => n.node_id === 1);
      const format = (value, unit) => Number.isFinite(value) ? `${value.toFixed(1)}${unit}` : 'indisponível';
      set('motion', view.label); set('source', 'ESP32 real'); set('node', 'ESP32 1');
      set('rssi', format(node.rssi_dbm, ' dBm')); set('fps', format(node.frame_rate_hz, ' quadros/s'));
      set('age', format(node.last_seen_ms, ' ms')); set('bins', radio?.subcarrier_count ?? 'indisponível');
      set('score', node.temporal_motion.score.toFixed(4)); set('threshold', node.temporal_motion.threshold.toFixed(4));
    });
    this.timer = setInterval(() => { if (Date.now() - this.lastAt > 1500) clear(); }, 500);
    void this.refreshModels();
  }

  async refreshModels() {
    const target = document.getElementById('officialModelCatalog');
    try {
      const response = await fetch('./model-catalog.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('catalog unavailable');
      const data = await response.json();
      if (data.schema !== 1 || !Array.isArray(data.models) || data.models.length > 20) throw new Error('invalid catalog');
      target.replaceChildren();
      for (const item of data.models) {
        const row = document.createElement('p');
        row.textContent = `${String(item.name).slice(0,150)}: ${String(item.status).slice(0,700)}`;
        target.appendChild(row);
      }
    } catch { target.textContent = 'Não foi possível consultar os modelos baixados.'; }
    const get = async path => { const r = await fetch(path, { headers: apiService.getHeaders(), cache: 'no-store' }); if (!r.ok) throw new Error('API unavailable'); return r.json(); };
    try { const active = await get('/api/v1/models/active'); this.set('active-model', active?.model_id || active?.active?.model_id || active?.active_model?.model_id || 'nenhum'); }
    catch { this.set('active-model', 'não foi possível verificar'); }
    try { const list = await get('/api/v1/recording/list'); this.set('recordings', String(list.recordings?.length ?? (Array.isArray(list) ? list.length : 'não informado'))); }
    catch { this.set('recordings', 'não foi possível verificar'); }
  }

  onTab(id) {
    if (id === 'demo' || id === 'sensing') document.getElementById(id).replaceChildren(this.radioPanel);
    if (id === 'training') void this.refreshModels();
  }
  dispose() { clearInterval(this.timer); this.unsubscribe?.(); }
}
