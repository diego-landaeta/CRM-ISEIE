import { useEffect, useState } from 'react';
import { Phone, PhoneIncoming, PhoneOutgoing, PhoneX } from '@phosphor-icons/react';
import { getHistorial, type LlamadaDelHistorial } from '../api/zadarma.api';
import type { PeticionDeLlamada } from '../lib/telefono';
import { tonoElegido } from '@/shared/components/ui/Segmentado';

/*
  El historial del teléfono (Diego, 23/12/2026): las llamadas ya terminadas, tal como las
  cuenta Zadarma al colgar. De quién se ven lo decide el servidor: una gestora, las suyas.
*/
const REFRESCO_MS = 10_000;
const duracion = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`);
const cuando = (iso: string) => {
  const zona = { timeZone: 'Europe/Madrid' } as const;
  const f = new Date(iso);
  const dia = (d: Date) => d.toLocaleDateString('es-ES', zona);
  const hora = f.toLocaleTimeString('es-ES', { ...zona, hour: '2-digit', minute: '2-digit' });
  if (dia(f) === dia(new Date())) return `Hoy, ${hora}`;
  return `${f.toLocaleDateString('es-ES', { ...zona, day: 'numeric', month: 'short' })}, ${hora}`;
};
const RESULTADO: Record<string, string> = { busy: 'Comunicaba', cancel: 'Sin respuesta', 'no answer': 'Sin respuesta', failed: 'No se pudo llamar' };
const enE164 = (n: string) => { const d = n.replace(/\D/g, '').replace(/^00/, ''); return d.length >= 9 ? `+${d}` : null; };

interface Props {
  cuenta: { projectId: number; issuerId: number | null };
  /** No se puede llamar ahora: sin conectar, o con la línea ocupada. */
  bloqueado: boolean;
  onLlamar: (p: PeticionDeLlamada) => void;
}

export default function HistorialDeLlamadas({ cuenta, bloqueado, onLlamar }: Props) {
  const { projectId, issuerId } = cuenta;
  const [todas, setTodas] = useState(false);
  const [veMas, setVeMas] = useState(false);
  const [filas, setFilas] = useState<LlamadaDelHistorial[] | null>(null);
  const [fallo, setFallo] = useState(false);

  useEffect(() => {
    let vivo = true;
    setFilas(null); setFallo(false);
    const cargar = () => getHistorial({ projectId, issuerId, mias: !todas }).then(
      (r) => { if (vivo) { setFilas(r.llamadas); setVeMas(r.ve_mas); setFallo(false); } },
      () => { if (vivo) setFallo(true); },
    );
    cargar();
    // La llamada recién colgada llega con el aviso de Zadarma, unos segundos después.
    const t = setInterval(cargar, REFRESCO_MS);
    return () => { vivo = false; clearInterval(t); };
  }, [projectId, issuerId, todas]);

  return (
    <div>
      {veMas && (
        <div className="px-4 pt-3"><div className="flex overflow-hidden rounded-md border border-border [&>*+*]:border-l [&>*+*]:border-border" role="group" aria-label="De quién">
          {[false, true].map((t) => (
            <button key={String(t)} type="button" aria-pressed={todas === t} onClick={() => setTodas(t)}
              className={`h-7 flex-1 text-xs transition-colors ${tonoElegido(todas === t)}`}>
              {t ? 'De todos' : 'Mías'}
            </button>
          ))}
        </div></div>
      )}
      {fallo && <p role="alert" className="px-4 py-6 text-center text-xs text-destructive">No se ha podido cargar el historial.</p>}
      {!fallo && !filas && <p className="px-4 py-10 text-center text-sm text-muted-foreground">Cargando…</p>}
      {filas?.length === 0 && <p className="px-4 py-10 text-center text-sm text-muted-foreground">Todavía no hay llamadas.</p>}
      {!!filas?.length && (
        <ul className="divide-y divide-border/60 py-1">
          {filas.map((l) => {
            const numero = enE164(l.numero);
            const nombre = l.lead_nombre || numero || l.numero;
            const Icono = !l.contestada ? PhoneX : l.direccion === 'entrante' ? PhoneIncoming : PhoneOutgoing;
            return (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40">
                <span className={`grid h-7 w-7 flex-none place-items-center rounded-full ${l.contestada ? 'bg-success-soft text-success-soft-foreground' : 'bg-destructive-soft text-destructive-soft-foreground'}`} aria-hidden="true">
                  <Icono size={14} weight="fill" />
                </span>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate text-sm font-medium" title={nombre}>{nombre}</p>
                  <p className="text-muted-foreground tabular-nums">
                    {cuando(l.inicio)} · {l.contestada ? duracion(l.duracion_seg) : l.direccion === 'entrante' ? 'Perdida' : RESULTADO[l.estado || ''] || 'No contestada'}
                  </p>
                  {todas && <p className="truncate text-muted-foreground">{l.persona || 'Sin asignar'}</p>}
                </div>
                {numero && (
                  <button type="button" disabled={bloqueado} aria-label={`Volver a llamar a ${nombre}`} title="Volver a llamar"
                    onClick={() => onLlamar(l.lead_id ? { projectId, leadId: l.lead_id, nombre: l.lead_nombre } : { projectId, numero })}
                    className="inline-flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-[7px] text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40">
                    <Phone size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
