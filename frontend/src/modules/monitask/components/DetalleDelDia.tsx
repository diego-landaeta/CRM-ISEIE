import { useEffect, useRef, useState } from 'react';
import { CaretLeft, CaretRight, X } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import { monitaskApi, errorDe, type DetalleDia } from '../api/monitask.api';

/*
  EL DÍA DE UNA PERSONA EN MONITASK (Diego, 23/12/2026): a qué hora empezó y acabó cada
  tramo, cuánto duró y las capturas de pantalla. Se pide al abrirlo; el CRM no guarda
  las capturas. Cada imagen la da el servidor, y solo a quien tiene ese permiso.
*/

const POR_TANDA = 24;
const ZONA = { timeZone: 'Europe/Madrid' } as const;
const hora = (v: string | number) => new Date(v).toLocaleTimeString('es-ES', { ...ZONA, hour: '2-digit', minute: '2-digit' });

export function duracion(seg: number): string {
  if (seg < 60) return `${seg} s`;
  const min = Math.round(seg / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

/** Una captura: no se baja hasta que asoma en pantalla (un día puede tener 500). */
function Captura({ persona, dia, ms, className }: { persona: number; dia: string; ms: number; className: string }) {
  const caja = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    let vivo = true; let url: string | null = null;
    setSrc(null); setFallo(false);
    const bajar = () => monitaskApi.captura(persona, dia, ms)
      .then((b) => { if (vivo) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => { if (vivo) setFallo(true); });
    const vigia = new IntersectionObserver((v) => { if (v.some((x) => x.isIntersecting)) { vigia.disconnect(); bajar(); } }, { rootMargin: '150px' });
    if (caja.current) vigia.observe(caja.current);
    return () => { vivo = false; vigia.disconnect(); if (url) URL.revokeObjectURL(url); };
  }, [persona, dia, ms]);
  return (
    <span ref={caja} className={`flex items-center justify-center bg-muted text-xs text-muted-foreground ${className}`}>
      {src ? <img src={src} alt={`Captura de las ${hora(ms)}`} className="h-full w-full object-contain" /> : fallo ? 'No disponible' : 'Cargando…'}
    </span>
  );
}

export default function DetalleDelDia({ persona, nombre, dia }: { persona: number; nombre: string; dia: string }) {
  const [datos, setDatos] = useState<DetalleDia | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cuantas, setCuantas] = useState(POR_TANDA);
  const [grande, setGrande] = useState<number | null>(null);

  useEffect(() => {
    let vivo = true;
    monitaskApi.detalleDelDia(persona, dia)
      .then((r) => { if (vivo) setDatos(r.data || null); })
      .catch((e) => { if (vivo) setError(errorDe(e)); });
    return () => { vivo = false; };
  }, [persona, dia]);

  const capturas = datos?.capturas || [];
  useEffect(() => {
    if (grande === null) return undefined;
    const alPulsar = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setGrande(null);
      if (e.key === 'ArrowLeft') setGrande((g) => Math.max(0, (g ?? 0) - 1));
      if (e.key === 'ArrowRight') setGrande((g) => Math.min(capturas.length - 1, (g ?? 0) + 1));
    };
    document.addEventListener('keydown', alPulsar);
    return () => document.removeEventListener('keydown', alPulsar);
  }, [grande, capturas.length]);

  if (error) return <p role="alert" className="py-2 text-xs text-destructive">{error}</p>;
  if (!datos) return <p className="py-2 text-xs text-muted-foreground">Pidiendo el día a Monitask…</p>;

  return (
    <div className="space-y-4 py-3">
      <div>
        <h4 className="mb-1.5 text-sm font-semibold">Tramos de trabajo ({datos.tramos.length})</h4>
        {datos.tramos.length === 0 ? <p className="text-xs text-muted-foreground">Sin tramos este día.</p> : (
          <table className="w-full text-sm">
            <thead className="text-xs text-tenue"><tr>
              <th className="pr-3 text-left font-medium">Inicio</th><th className="pr-3 text-left font-medium">Fin</th>
              <th className="pr-3 text-right font-medium">Duración</th><th className="text-left font-medium">Proyecto y tarea</th>
            </tr></thead>
            <tbody>
              {datos.tramos.map((t) => (
                <tr key={t.inicio + t.fin} className="border-t border-border/60">
                  <td className="py-1.5 pr-3 tabular-nums">{hora(t.inicio)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{hora(t.fin)}</td>
                  <td className="whitespace-nowrap py-1.5 pr-3 text-right font-medium tabular-nums">{duracion(t.segundos)}</td>
                  <td className="py-1.5 text-muted-foreground">{[t.proyecto, t.tarea].filter(Boolean).join(' · ') || '—'}{t.manual ? ' · añadido a mano' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {datos.capturas && (
        <div>
          <h4 className="mb-1.5 text-sm font-semibold">Capturas ({capturas.length})</h4>
          {capturas.length === 0 ? <p className="text-xs text-muted-foreground">Monitask no tiene capturas de este día.</p> : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {capturas.slice(0, cuantas).map((ms, i) => (
                <button key={ms} type="button" onClick={() => setGrande(i)} aria-label={`Ampliar la captura de las ${hora(ms)}`}
                  className="overflow-hidden rounded-[7px] border border-border text-left transition-colors hover:border-foreground/30 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Captura persona={persona} dia={dia} ms={ms} className="aspect-video w-full" />
                  <span className="block px-2 py-1 text-xs tabular-nums text-muted-foreground">{hora(ms)}</span>
                </button>
              ))}
            </div>
          )}
          {cuantas < capturas.length && (
            <button type="button" onClick={() => setCuantas(cuantas + POR_TANDA)}
              className="mt-3 inline-flex h-8 items-center rounded-[7px] border border-border bg-card px-3 text-sm font-medium hover:bg-muted">
              Ver más ({capturas.length - cuantas} por ver)
            </button>
          )}
        </div>
      )}
      {grande !== null && capturas[grande] && (
        <Portal>
          <div role="dialog" aria-modal="true" aria-label="Captura" className="fixed inset-0 z-[70] flex flex-col bg-black/85 p-4 text-white" onClick={() => setGrande(null)}>
            <div className="mb-2 flex items-center justify-between gap-3 text-sm" onClick={(e) => e.stopPropagation()}>
              <span className="tabular-nums">{nombre} · {hora(capturas[grande])} · {grande + 1} de {capturas.length}</span>
              <span className="flex gap-1">
                <button type="button" aria-label="Anterior" disabled={grande === 0} onClick={() => setGrande(grande - 1)} className="grid h-9 w-9 place-items-center rounded-[7px] hover:bg-white/15 disabled:opacity-40"><CaretLeft size={18} /></button>
                <button type="button" aria-label="Siguiente" disabled={grande === capturas.length - 1} onClick={() => setGrande(grande + 1)} className="grid h-9 w-9 place-items-center rounded-[7px] hover:bg-white/15 disabled:opacity-40"><CaretRight size={18} /></button>
                <button type="button" aria-label="Cerrar" onClick={() => setGrande(null)} className="grid h-9 w-9 place-items-center rounded-[7px] hover:bg-white/15"><X size={18} /></button>
              </span>
            </div>
            <div className="min-h-0 flex-1" onClick={(e) => e.stopPropagation()}>
              <Captura persona={persona} dia={dia} ms={capturas[grande]} className="h-full w-full !bg-transparent" />
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
