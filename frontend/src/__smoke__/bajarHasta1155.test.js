// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { bajarHasta } from '@/shared/lib/bajarHasta';

/**
 * CRM-ISEIE#1155 · Al pulsar un campus en la tabla de Integraciones se baja hasta su tarjeta. El panel
 * de arriba aún está cargando: si al terminar cambia de alto, la tarjeta tiene que seguir a la vista.
 */
let avisar; let mirados; let desconectar;
beforeEach(() => {
  vi.useFakeTimers();
  mirados = []; desconectar = vi.fn();
  vi.stubGlobal('ResizeObserver', class {
    constructor(f) { avisar = f; }
    observe(e) { mirados.push(e); }
    disconnect() { desconectar(); }
  });
  document.body.innerHTML = '<main><div id="pagina"><div id="panel"></div><div id="tarjeta"></div></div></main>';
  document.getElementById('tarjeta').scrollIntoView = vi.fn();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); document.body.innerHTML = ''; });
const veces = () => document.getElementById('tarjeta').scrollIntoView.mock.calls.length;

describe('bajarHasta', () => {
  it('baja una vez y vuelve a bajar si lo de encima cambia de alto', () => {
    bajarHasta('tarjeta');
    expect(veces()).toBe(0);
    vi.advanceTimersByTime(80); expect(veces()).toBe(1);
    expect(mirados).toContain(document.getElementById('pagina'));
    avisar(); avisar(); vi.advanceTimersByTime(120);
    expect(veces()).toBe(2);
  });

  it('en cuanto la persona se mueve por la página, deja de seguirla', () => {
    bajarHasta('tarjeta');
    vi.advanceTimersByTime(80);
    avisar(); window.dispatchEvent(new Event('wheel')); vi.advanceTimersByTime(500);
    expect(veces()).toBe(1);
    expect(desconectar).toHaveBeenCalled();
  });

  it('se para solo pasado un rato, y al salir de la pantalla no baja', () => {
    bajarHasta('tarjeta', { seguir: 1000 });
    vi.advanceTimersByTime(1100); expect(desconectar).toHaveBeenCalledTimes(1);
    const parar = bajarHasta('tarjeta'); parar();
    vi.advanceTimersByTime(500); expect(veces()).toBe(1);
  });
});
