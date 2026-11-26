import { SensingTab } from './SensingTab.js';
import { SensingService } from '../services/sensing.service.js';
import { temporalMotionView } from './temporal-motion-view.js';
import { TabManager } from './TabManager.js';
import { apiService, API_TOKEN_STORAGE_KEY } from '../services/api.service.js';

const motion = '<p data-local-field="motion" role="status" aria-live="polite">Aguardando sinal válido</p>';
const metric = (title, field) => `<p>${title}: <strong data-local-field="${field}">indisponível</strong></p>`;
export const PROFILE_TABS = [
  ['dashboard', 'Dashboard', `<h2>Instalação real da ESP32</h2>${motion}
    <p>Movimento por rádio: experimental. Presença humana parada, quantidade de pessoas e poses: não validadas.</p>${metric('Fonte', 'source')}`],
  ['hardware', 'Hardware', `<h2>Placa conectada</h2>${metric('Nó', 'node')}${metric('Sinal', 'rssi')}${metric('Taxa recebida', 'fps')}
    <p>A coleta usa a ESP32 instalada. O roteador fornece o enlace Wi-Fi.</p>
    <details><summary>Acesso à API local</summary><label for="local-api-token">Token da API</label>
      <input id="local-api-token" type="password" autocomplete="off"><button id="local-save-token" type="button">Salvar e reconectar</button>
      <p id="local-token-status" role="status"></p></details>`],
  ['demo', 'Live Demo', ''],
  ['architecture', 'Arquitetura', `<h2>Processamento ativo</h2>
    <p>ESP32 → pacotes CSI → comparação temporal de 32 quadros → índice de movimento → limiar ajustado às gravações deste cômodo.</p>
    <p>O ganho uniforme do receptor é normalizado antes da comparação. A grade 3D é esquemática e não recupera coordenadas de pessoas.</p>`],
  ['performance', 'Desempenho', `<h2>Medições desta conexão</h2>${metric('Quadros recebidos', 'fps')}${metric('Idade da leitura', 'age')}
    ${metric('Índice de movimento', 'score')}${metric('Limiar instalado', 'threshold')}
    <p>Taxa de quadros não é precisão de detecção humana. Não há percentual validado de presença ou pose nesta instalação.</p>`],
  ['applications', 'Aplicações', `<h2>Uso disponível</h2><p>Observar variações do sinal e movimento experimental no cômodo de teste.</p>
    <p>O indicador não identifica quem se move, não conta pessoas e não determina em qual cômodo está uma pessoa.</p>`],
  ['sensing', 'Sensing', ''],
  ['training', 'Treinamento', `<h2>Modelos e validação</h2>${metric('Modelo adaptativo ativo', 'adaptive')}
    <p>O limiar de movimento usa as gravações já coletadas. Isso não constitui treino de pose nem validação independente de presença parada.</p>
    <p>Treino e ativação automáticos de modelos não são executados por este perfil. As gravações anteriores foram preservadas.</p>`],
  ['pose-fusion', 'Pose Fusion', `<h2>Pose humana não validada</h2>
    <p>Esta instalação não dispõe de uma estimativa validada de postura ou articulações. Não há fusão espacial validada com a única ESP32 atual.</p>
    <p>Nenhum esqueleto ilustrativo será apresentado como pessoa detectada.</p>`],
  ['observatory', 'Observatory', `<h2>Observação do enlace real</h2>${motion}${metric('Sinal', 'rssi')}${metric('Quadros recebidos', 'fps')}
    <p>Cenários de demonstração ficam fora deste perfil. Use Sensing para acompanhar o mapa real do rádio.</p>`],
];

/** Opt-in installation profile. Other installations keep their original UI. */
export async function mountSingleEsp32Profile() {
  try {
    const response = await fetch('./installation-profile.json', { cache: 'no-store', signal: AbortSignal.timeout(2000) });
    if (!response.ok) return null;
    const config = await response.json();
    if (config.version !== 1 || config.profile !== 'single-esp32-motion') return null;
  } catch { return null; }

  const root = document.querySelector('.container');
  const nav = root.querySelector('.nav-tabs');
  document.documentElement.lang = 'pt-BR';
  document.title = 'ESP32 — movimento e sinal real';
  root.querySelector('h1').textContent = 'ESP32 — movimento real';
  root.querySelector('.header-info')?.remove();
  root.querySelector('.subtitle').textContent = 'Dados reais do rádio · sem webcam ou simulação · presença humana não validada';
  nav.innerHTML = PROFILE_TABS.map(([id, title], index) =>
    `<button id="local-tab-${id}" class="nav-tab${index === 0 ? ' active' : ''}" data-tab="${id}" role="tab" aria-controls="${id}" aria-selected="${index === 0}">${title}</button>`).join('');
  root.querySelectorAll('.tab-content').forEach(section => section.remove());
  for (const [id, , content] of PROFILE_TABS) {
    const section = document.createElement('section');
    section.id = id;
    section.className = 'tab-content' + (id === 'dashboard' ? ' active' : '');
    section.setAttribute('role', 'tabpanel');
    section.setAttribute('aria-labelledby', `local-tab-${id}`);
    section.innerHTML = `<div class="sensing-card">${content}</div>`;
    root.appendChild(section);
  }
  // Share one real stream and one WebGL canvas across the two live views.
  // Moving the panel keeps IDs unique and avoids duplicate render loops.
  const radioPanel = document.createElement('div');
  const moveRadioPanel = id => {
    if (id !== 'demo' && id !== 'sensing') return;
    document.getElementById(id).replaceChildren(radioPanel);
    const heading = radioPanel.querySelector('h2');
    if (heading) heading.textContent = id === 'demo' ? 'Live Demo — ESP32 real' : 'Movimento — ESP32 real';
  };
  const initialTab = location.hash.slice(1) || 'dashboard';
  moveRadioPanel(initialTab === 'demo' ? 'demo' : 'sensing');
  const tabs = new TabManager(root);
  tabs.init();
  tabs.onTabChange(id => {
    history.replaceState(null, '', `#${id}`);
    moveRadioPanel(id);
  });
  tabs.switchToTab(initialTab);
  const service = new SensingService({ allowSimulation: false });
  const sensing = new SensingTab(radioPanel, { service });
  const set = (field, value) => root.querySelectorAll(`[data-local-field="${field}"]`).forEach(el => { el.textContent = value; });
  const reset = () => {
    for (const field of ['node', 'source', 'rssi', 'fps', 'age', 'score', 'threshold']) set(field, 'indisponível');
    root.querySelectorAll('[data-local-field="motion"]').forEach(el => {
      el.textContent = 'Aguardando sinal válido'; el.style.color = '#6b7280';
    });
  };
  let lastValid = 0;
  const unsub = service.onData(data => {
    const view = temporalMotionView(data);
    if (!view.valid) { lastValid = 0; reset(); return; }
    lastValid = Date.now();
    const node = data.node_features.find(n => n.node_id === 1);
    const format = (v, suffix) => Number.isFinite(v) ? `${v.toFixed(1)}${suffix}` : 'indisponível';
    set('node', 'ESP32 1'); set('source', 'ESP32 real');
    set('rssi', format(node.rssi_dbm, ' dBm')); set('fps', format(node.frame_rate_hz, ' quadros/s'));
    set('age', format(node.last_seen_ms, ' ms'));
    set('score', node.temporal_motion.score.toFixed(4)); set('threshold', node.temporal_motion.threshold.toFixed(4));
    root.querySelectorAll('[data-local-field="motion"]').forEach(el => {
      el.textContent = view.label; el.style.color = view.state === 'moving' ? '#dc2626' : '#15803d';
      el.style.fontSize = '2rem'; el.style.fontWeight = '800';
    });
  });
  const unsubState = service.onStateChange(state => { if (state !== 'connected') { lastValid = 0; reset(); } });
  const timer = setInterval(() => { if (Date.now() - lastValid > 1500) reset(); }, 500);
  const refreshModel = async () => {
    try {
      const response = await fetch('/api/v1/adaptive/status', { headers: apiService.getHeaders(), cache: 'no-store' });
      if (!response.ok) throw new Error('model status unavailable');
      const result = await response.json();
      set('adaptive', result.loaded === true ? 'Sim — ativação não comprova validade' : 'Não');
    } catch { set('adaptive', 'não foi possível verificar'); }
  };
  document.getElementById('local-save-token').addEventListener('click', () => {
    const input = document.getElementById('local-api-token');
    const token = input.value.trim();
    if (!token || token.length > 4096) return;
    apiService.setAuthToken(token);
    localStorage.setItem(API_TOKEN_STORAGE_KEY, token);
    input.value = '';
    document.getElementById('local-token-status').textContent = 'Token salvo neste navegador.';
    service.reconnect(); void refreshModel();
  });
  await sensing.init();
  moveRadioPanel(initialTab === 'demo' ? 'demo' : 'sensing');
  void refreshModel();
  if ('serviceWorker' in navigator) void navigator.serviceWorker.register('./sw.js').catch(() => {});
  const dispose = () => { clearInterval(timer); unsub(); unsubState(); sensing.dispose(); };
  window.addEventListener('pagehide', dispose, { once: true });
  return { dispose };
}
