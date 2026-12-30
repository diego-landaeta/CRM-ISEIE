/**
 * Esqueletos de carga del armazón (gemela de CRM#1441): en vez de una rueda en medio de una
 * pantalla vacía, la forma de lo que va a llegar. Sin animación con «reducir
 * movimiento» (motion-safe). Para lectores de pantalla, un «Cargando…» oculto.
 */
const barra = 'rounded-md bg-muted';

/** El contenido de una pantalla: cabecera con título y acción, filtros y filas. */
export function EsqueletoDePantalla() {
  return (
    <div role="status" aria-busy="true" className="mx-auto w-full max-w-[1280px] px-4 py-5 sm:px-6 motion-safe:animate-pulse">
      <span className="sr-only">Cargando…</span>
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-2">
          <div className={`${barra} h-5 w-48`} />
          <div className={`${barra} h-3 w-72 max-w-[60vw]`} />
        </div>
        <div className={`${barra} hidden h-8 w-28 sm:block`} />
      </div>
      <div className="mt-5 flex gap-2">
        {[24, 20, 28, 16].map((w, i) => <div key={i} className={`${barra} h-8`} style={{ width: `${w * 4}px` }} />)}
      </div>
      <div className="mt-4 overflow-hidden rounded-[10px] border border-border bg-card">
        {Array.from({ length: 7 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 border-b border-border px-4 py-3 last:border-b-0">
            <div className="h-7 w-7 shrink-0 rounded-full bg-muted" />
            <div className={`${barra} h-3.5 flex-[2]`} />
            <div className={`${barra} hidden h-3.5 flex-1 sm:block`} />
            <div className={`${barra} hidden h-3.5 flex-1 md:block`} />
            <div className={`${barra} h-5 w-16`} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** La app entera mientras se comprueba la sesión: el menú a la izquierda y la pantalla. */
export function EsqueletoDeLaApp() {
  return (
    <div className="flex h-screen bg-background">
      <div aria-hidden="true" className="hidden w-[248px] shrink-0 border-r border-border bg-card p-3 lg:block motion-safe:animate-pulse">
        <div className={`${barra} h-7 w-32`} />
        <div className="mt-6 space-y-2.5">
          {Array.from({ length: 9 }).map((_, i) => <div key={i} className={`${barra} h-6`} style={{ width: `${70 + ((i * 17) % 30)}%` }} />)}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div aria-hidden="true" className="h-12 shrink-0 border-b border-border bg-card" />
        <EsqueletoDePantalla />
      </div>
    </div>
  );
}

export default EsqueletoDePantalla;
