import { execFile } from 'node:child_process';

/**
 * Segundos sin tocar teclado ni ratón. Windows y X11 lo dan con Electron; en
 * Wayland se pregunta al escritorio (GNOME o KDE) por D-Bus. No se lee nada de
 * lo que se teclea.
 */
const VIAS = [
  ['org.gnome.Mutter.IdleMonitor', '/org/gnome/Mutter/IdleMonitor/Core', 'org.gnome.Mutter.IdleMonitor.GetIdletime'],
  ['org.freedesktop.ScreenSaver', '/org/freedesktop/ScreenSaver', 'org.freedesktop.ScreenSaver.GetSessionIdleTime'],
];

const porDbus = ([destino, objeto, metodo]) => new Promise((resolve, reject) => {
  execFile('gdbus', ['call', '--session', '--dest', destino, '--object-path', objeto, '--method', metodo],
    { timeout: 800 }, (err, salida) => {
      // Contesta «(uint64 1234,)», en milisegundos.
      const m = /(\d+),?\)\s*$/.exec(String(salida || '').trim());
      if (err || !m) reject(err || new Error('sin respuesta'));
      else resolve(Math.floor(Number(m[1]) / 1000));
    });
});

export async function crearInactividad({ powerMonitor, env = process.env, plataforma = process.platform, preguntar = porDbus }) {
  const deElectron = async () => powerMonitor.getSystemIdleTime();
  if (plataforma !== 'linux' || env.XDG_SESSION_TYPE !== 'wayland') return { medir: deElectron, fiable: true };
  for (const via of VIAS) {
    try {
      await preguntar(via);
      return { medir: () => preguntar(via).catch(deElectron), fiable: true };
    } catch { /* ese escritorio no la tiene */ }
  }
  return { medir: deElectron, fiable: false };
}
