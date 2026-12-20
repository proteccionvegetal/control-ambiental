// Load as a same-origin classic script from the existing Lemar Control service worker.
(() => {
  const area = {
    invernadero: 'Invernadero', camara: 'Cámara controlada', oficina: 'Oficina',
  };
  const body = {
    corte: 'Corte de energía simulado.',
    door_open: 'Puerta abierta simulada.',
    test_alert: 'Alerta de prueba enviada desde el control de la simulación.',
    temperatura_alta: 'Temperatura alta simulada.',
    temperatura_baja: 'Temperatura baja simulada.',
    humedad_alta: 'Humedad alta simulada.',
    humedad_baja: 'Humedad baja simulada.',
    co2_alto: 'CO₂ elevado simulado.',
  };
  self.addEventListener('push', e => {
    // Web Push browsers expect a user-visible result. Display a generic notification
    // rather than rendering arbitrary strings if a payload isn't understood.
    try {
      const url=new URL(self.LEMAR_SYNC_ORIGIN || "");
      if(url.protocol!=="https:" || url.origin!==self.LEMAR_SYNC_ORIGIN) return;
    } catch { return; }
    let item = null;
    try {
      const raw = e.data?.text() ?? '';
      if (raw.length <= 256) {
        const parsed = JSON.parse(raw);
        if (parsed?.v === 1 && typeof parsed.id === 'string' &&
            /^[A-Za-z0-9_-]{16,64}$/.test(parsed.id) &&
            typeof parsed.area === 'string' && Object.hasOwn(area, parsed.area) &&
            typeof parsed.code === 'string' && Object.hasOwn(body, parsed.code)) item = parsed;
      }
    } catch {}
    const destination = new URL('./', self.registration.scope).href;
    e.waitUntil(self.registration.showNotification(
      item ? 'Lemar Control · ' + area[item.area] : 'Lemar Control', {
        body: item ? body[item.code] : 'Hay una novedad en el simulador.',
        icon: new URL('assets/lc-graphite-192.png', destination).href,
        badge: new URL('assets/lc-graphite-192.png', destination).href,
        tag: item ? 'control-ambiental-' + item.id : 'control-ambiental-push',
        vibrate: [120, 60, 120],
        renotify: false,
        data: { source: 'remote-push' },
      }));
  });
  // Navigation is intentionally left to the existing single notificationclick handler.
})();
