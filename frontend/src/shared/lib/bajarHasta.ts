/**
 * Baja hasta una tarjeta y la mantiene a la vista mientras termina de cargar lo que tiene
 * encima. Con un solo `scrollIntoView`, si el panel de arriba cambiaba de alto después, la
 * tarjeta se quedaba fuera de la pantalla (CRM-ISEIE#1155). En cuanto la persona se mueve por la
 * página, deja de seguirla.
 *
 * Devuelve cómo pararlo, para el `return` del efecto.
 */
export function bajarHasta(id: string, { espera = 80, seguir = 6000 }: { espera?: number; seguir?: number } = {}): () => void {
  const GESTOS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;
  let observador: ResizeObserver | null = null;
  let ajuste: ReturnType<typeof setTimeout> | undefined;
  let fin: ReturnType<typeof setTimeout> | undefined;

  const bajar = () => document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  const parar = () => {
    clearTimeout(inicio);
    clearTimeout(ajuste);
    clearTimeout(fin);
    observador?.disconnect();
    GESTOS.forEach((g) => window.removeEventListener(g, parar));
  };
  const inicio = setTimeout(() => {
    bajar();
    const tarjeta = document.getElementById(id);
    if (!tarjeta || typeof ResizeObserver === 'undefined') return;
    observador = new ResizeObserver(() => {
      clearTimeout(ajuste);
      ajuste = setTimeout(bajar, 120);
    });
    for (let caja = tarjeta.parentElement; caja; caja = caja.parentElement) observador.observe(caja);
    GESTOS.forEach((g) => window.addEventListener(g, parar, { passive: true }));
    fin = setTimeout(parar, seguir);
  }, espera);
  return parar;
}
