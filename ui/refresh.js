// Explicit UI refresh: keep API credentials, recordings and all sensor settings.
const status = document.getElementById('refreshStatus');
try {
  if ('serviceWorker' in navigator) {
    const scope = new URL('./', location.href).href;
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.all(registrations.filter(r => r.scope === scope).map(r => r.unregister()));
  }
  if ('caches' in window) {
    const names = await caches.keys();
    await Promise.all(names.filter(name => /^ruview-v\d/.test(name)).map(name => caches.delete(name)));
  }
  const tab = new URLSearchParams(location.search).get('tab');
  const allowed = ['dashboard', 'hardware', 'demo', 'architecture', 'performance', 'applications', 'sensing', 'training', 'pose-fusion', 'observatory'];
  location.replace(`./index.html?simulate=0#${allowed.includes(tab) ? tab : 'sensing'}`);
} catch {
  status.textContent = 'Não foi possível atualizar automaticamente. Recarregue com Ctrl+F5.';
}
