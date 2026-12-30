import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretRight, ChatCircle, LinkSimple, Note, Phone } from '@phosphor-icons/react';
import { conMayuscula } from '@/shared/lib/fechas';
import usePermission from '@/shared/hooks/usePermission';
import { useLinksPagoEncendidos } from '@/shared/lib/linksPago';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/components/ui/button';
import { useLeadDetail } from '@/modules/leads/hooks/useLeads';
import { useResumenDeLaFicha, cuotaVencida } from '@/modules/leads/hooks/useResumenDeLaFicha';
import { useContactarDesdeLaFicha } from '@/modules/leads/hooks/useContactarDesdeLaFicha';
import { sucesosDeLaFicha } from '@/modules/leads/components/lead-detail/FichaActividad';
import { InteractionDialog } from '@/modules/leads/components/lead-detail/LeadInteractionsCard';
import { diaYMes, euros, haceCuanto } from '@/modules/leads/components/lead-detail/fechasDeLaFicha';
import CrearLinkAsistente from '@/modules/links-pago/components/CrearLinkAsistente';
import type { Installment } from '@/modules/conversions/api/conversions.api';
import type { TareaDeHoy } from './ColaDeHoy';

/**
 * LA PERSONA ELEGIDA EN HOY (gemela de CRM#1441). A la derecha de la cola, en el PC: quién es,
 * los botones para hablarle o cobrarle sin salir de Hoy, sus cuotas, lo último que
 * pasó con ella y sus datos. Todo sale de lo mismo que la ficha (el detalle del
 * prospecto y su resumen), con los mismos permisos; la ficha entera, en la flecha.
 */

const BLOQUE = 'border-b border-border/60 px-[22px] py-4';
const TITULO = 'mb-2.5 text-xs font-semibold text-tenue';
const PILDORA = 'inline-flex items-center whitespace-nowrap rounded-[10px] px-2 py-px text-xs font-medium';

function iniciales(nombre: string | null) {
  return (nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
}

/** Las cuotas que ya tocaron (y la siguiente si aún no tocó ninguna), de la última a la primera. */
function cuotasParaVer(cuotas: Installment[]) {
  const hoy = new Date().toISOString().slice(0, 10);
  const tocadas = cuotas.filter((c) => c.fecha_cobro || String(c.fecha_vencimiento).slice(0, 10) <= hoy);
  const lista = tocadas.length ? tocadas : cuotas.slice(0, 1);
  return lista.slice().sort((a, b) => Number(b.numero) - Number(a.numero)).slice(0, 3);
}

/**
 * `onContactado`: tras apuntar una llamada, un WhatsApp o una nota desde aquí, para
 * que Hoy vuelva a pedir la cola (CLICK-PATH-007): el paso puede haberse cerrado.
 */
export default function PersonaDeHoy({ tarea, onContactado }: { tarea: TareaDeHoy | null; onContactado?: () => void }) {
  const leadId = tarea?.leadId ?? null;
  const { can } = usePermission();
  const linksEncendidos = useLinksPagoEncendidos();
  const { lead, timeline, interacciones, addInteraction: apuntar } = useLeadDetail(leadId);
  // Lo que se apunta aquí, y Hoy se entera.
  const addInteraction = async (...datos: Parameters<typeof apuntar>) => {
    const res = await apuntar(...datos);
    onContactado?.();
    return res;
  };
  const resumen = useResumenDeLaFicha(leadId);
  const actual = lead && Number(lead.id) === leadId ? lead : null;
  const contacto = useContactarDesdeLaFicha(
    { id: leadId as number, telefono: actual?.telefono || '' },
    {
      onLlamada: (nota) => addInteraction('llamada', nota),
      onWhatsapp: (nota) => addInteraction('whatsapp', nota),
    },
  );
  const [notaAbierta, setNotaAbierta] = useState(false);
  const [cobrar, setCobrar] = useState(false);

  if (!tarea || !leadId) return null;

  const programa = actual?.producto_interes || actual?.producto_nombre || resumen.ventas[0]?.producto_contratado || null;
  const cuotas = cuotasParaVer(resumen.cuotas);
  const movimientos = actual ? sucesosDeLaFicha(interacciones || [], timeline || [], resumen).slice(0, 2) : [];
  const ventaId = resumen.ventas[0]?.id ?? tarea.conversionId ?? null;
  const puedeCobrar = linksEncendidos && can('links_pago.crear');

  // El campus: el primero donde está dado de alta, con su último acceso y lo que lleva hecho.
  const enCampus = resumen.campus?.disponible ? resumen.campus.campus.find((c) => c.alumno) : null;
  const curso = enCampus?.cursos?.[0];
  const campus = enCampus
    ? [
      enCampus.alumno?.ultimoAcceso ? `Entró ${haceCuanto(enCampus.alumno.ultimoAcceso)}` : 'No ha entrado',
      curso?.progreso != null ? `${Math.round(curso.progreso)} %` : null,
    ].filter(Boolean).join(' · ')
    : null;

  return (
    <section aria-label="La persona elegida" className="border-b border-border text-sm">
      <div className={cn(BLOQUE, 'flex items-center gap-3')}>
        <span className="grid h-10 w-10 flex-none place-items-center rounded-full bg-muted text-sm font-semibold text-muted-foreground">
          {iniciales(tarea.nombre)}
        </span>
        <div className="min-w-0">
          <div className="truncate text-base font-semibold">{actual?.nombre || tarea.nombre}</div>
          {programa && <div className="truncate text-sm text-muted-foreground">{programa}</div>}
        </div>
        <Button asChild variant="ghost" size="icon" className="ml-auto h-8 w-8 text-muted-foreground">
          <Link to={`/leads/${leadId}`} aria-label="Abrir la ficha completa" title="Abrir la ficha completa">
            <CaretRight size={16} aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className={cn(BLOQUE, 'flex flex-wrap gap-1.5 xl:flex-nowrap')}>
        {contacto.puedeWhatsapp && (
          <Button type="button" size="sm" variant="outline" onClick={contacto.abrirWhatsapp} disabled={contacto.abriendoWa}>
            <ChatCircle size={16} aria-hidden="true" /> {contacto.abriendoWa ? 'Abriendo…' : 'WhatsApp'}
          </Button>
        )}
        {contacto.puedeLlamar && (
          <Button type="button" size="sm" variant="outline" onClick={contacto.llamar} disabled={contacto.llamando}>
            <Phone size={16} aria-hidden="true" /> {contacto.llamando ? 'Apuntando…' : 'Llamar'}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" onClick={() => setNotaAbierta(true)}>
          <Note size={16} aria-hidden="true" /> Nota
        </Button>
        {puedeCobrar && (
          // Con borde (pasada 1): el azul de esta persona es el de su fila en la
          // cola, que hace lo mismo y está al lado. Un solo azul por zona.
          <Button type="button" size="sm" variant="outline" onClick={() => setCobrar(true)} aria-label="Cobrar: crear un link de pago">
            <LinkSimple size={16} aria-hidden="true" /> Cobrar
          </Button>
        )}
      </div>

      {cuotas.length > 0 && (
        <div className={BLOQUE}>
          <h3 className={TITULO}>Cuotas</h3>
          {cuotas.map((c) => {
            const pagada = Boolean(c.fecha_cobro);
            const vencida = cuotaVencida(c);
            return (
              <div key={c.id} className="flex items-center justify-between gap-3 py-1 text-sm">
                <span className="truncate">Cuota {c.numero} de {resumen.cuotas.length} · {diaYMes(c.fecha_vencimiento)}</span>
                {pagada ? (
                  <span className={cn(PILDORA, 'bg-success-soft text-success-soft-foreground')}>Pagada</span>
                ) : vencida ? (
                  <span className={cn(PILDORA, 'bg-destructive-soft text-destructive')}>Vencida · {euros(c.importe_previsto)}</span>
                ) : (
                  <span className={cn(PILDORA, 'bg-muted text-muted-foreground')}>Pendiente · {euros(c.importe_previsto)}</span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {movimientos.length > 0 && (
        <div className={BLOQUE}>
          <h3 className={TITULO}>Últimos movimientos</h3>
          <div className="grid gap-2 text-sm">
            {movimientos.map((m) => (
              <div key={m.id} className="min-w-0">
                <div className="truncate font-medium">{m.titulo}</div>
                <div className="truncate text-tenue">{conMayuscula(m.cuando)}{m.detalle ? <> · {m.detalle}</> : null}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={BLOQUE}>
        <h3 className={TITULO}>Datos</h3>
        <dl className="grid grid-cols-[104px_1fr] gap-y-2 text-sm">
          <dt className="text-tenue">Teléfono</dt>
          <dd className="truncate tabular-nums">{actual?.telefono || '—'}</dd>
          <dt className="text-tenue">Correo</dt>
          <dd className="truncate">{actual?.email || '—'}</dd>
          {campus && (
            <>
              <dt className="text-tenue">Campus</dt>
              <dd className="truncate">{campus}</dd>
            </>
          )}
        </dl>
      </div>

      {/* En ISEIE el diálogo espera que no devuelva nada: se apunta y ya. */}
      <InteractionDialog open={notaAbierta} onClose={() => setNotaAbierta(false)} onSubmit={async (tipo, nota, fecha) => { await addInteraction(tipo, nota, fecha); }} />
      {cobrar && (
        <CrearLinkAsistente
          leadId={leadId}
          conversionId={ventaId}
          onClose={() => setCobrar(false)}
          onCreado={(l) => window.dispatchEvent(new CustomEvent('links-pago:creado', { detail: l }))}
        />
      )}
    </section>
  );
}
