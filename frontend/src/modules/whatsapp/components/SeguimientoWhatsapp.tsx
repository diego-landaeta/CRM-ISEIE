/*
  El seguimiento de WhatsApp de hoy (CRM-ISEIE#1186, gemela de CRM#1572), en la Cola del día.

  Encargo de Dirección (15/12/2026): cada mañana, cada comercial con su lista de
  a quién contestar y a quién volver a escribir, y por qué. La lista la hace el
  servidor una vez al día (la vuelta de las 7, o la primera vez que se abre) y no
  cambia durante el día: es «lo que tenías que hacer esta mañana». Lo que ya se ha
  hecho se tacha solo, en cuanto sale un mensaje a ese chat.

  Nada de botón de «hecho»: igual que la cola, se cierra solo con el mensaje.

  Cada fila dice su campus aunque haya uno elegido arriba: el WhatsApp de una
  persona es una sola bandeja, con chats de todos sus campus (como el chat).

  Sin WhatsApp enlazado (403) o sin nada en la semana, no se pinta: la cola de
  siempre sigue igual para quien no lo usa.

  Segunda fase (IA): si la tarea programada de Claude ya leyó el chat, debajo de
  cada fila sale en qué punto se quedó, la objeción pendiente y un mensaje que
  puede mandar hoy, con «Copiar». El CRM no lo envía: lo decide la comercial.
*/
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretDown } from '@phosphor-icons/react';
import { chatApi, type SeguimientoWhatsapp as DatosSeguimiento, type FilaSeguimiento } from '../api/whatsapp.api';
import { cn } from '@/shared/lib/utils';
import { useAuth } from '@/contexts/AuthContext';
import { copyToClipboard } from '@/shared/lib/clipboard';
import { toast } from '@/shared/hooks/useToast';

/** «45 min», «3 h», «2 días». */
export function duracionMin(min: number | null | undefined): string {
  if (min == null) return '—';
  if (min < 60) return `${Math.max(1, Math.round(min))} min`;
  const h = min / 60;
  if (h < 48) return `${Math.round(h)} h`;
  return `${Math.round(h / 24)} días`;
}

/** «10:42», en la hora de quien mira. */
function horaCorta(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

/**
 * El porqué, con el tiempo de AHORA. El del servidor (`motivo`) es el de la foto
 * de la mañana: a las tres de la tarde, «te escribió hace 2 h» ya no es verdad.
 */
export function motivoAhora(f: FilaSeguimiento, fotoAt: string | null, ahora = Date.now()): string {
  const min = (desde: number) => Math.max(1, (ahora - desde) / 60_000);
  const foto = fotoAt ? new Date(fotoAt).getTime() : NaN;
  if (f.que_toca === 'contestar' && f.espera_horas != null && !Number.isNaN(foto)) {
    const desde = foto - f.espera_horas * 3_600_000;
    const quien = f.lead_estado === 'convertido' ? 'Ya es alumno/a y te' : 'Te';
    return `${quien} escribió hace ${duracionMin(min(desde))} y no tiene respuesta.`;
  }
  if (f.que_toca === 'volver_a_escribir' && f.ultimo_at) {
    const intentos = f.intentos > 1 ? ` (${f.intentos} intentos)` : '';
    return `Lleva ${duracionMin(min(new Date(f.ultimo_at).getTime()))} sin contestar${intentos}: toca volver a escribirle.`;
  }
  return f.motivo || '';
}

const QUE_TOCA: Record<FilaSeguimiento['que_toca'], { texto: string; clase: string }> = {
  contestar: { texto: 'Contestar', clase: 'bg-destructive-soft text-destructive-soft-foreground' },
  volver_a_escribir: { texto: 'Volver a escribir', clase: 'bg-warning-soft text-warning-soft-foreground' },
};

/** Lo que leyó Claude en el chat (CRM#1572, fase 2). Nada si aún no lo ha leído. */
export function SugerenciaIA({ fila }: { fila: FilaSeguimiento }) {
  if (!fila.ia_punto && !fila.ia_mensaje) return null;
  const copiar = async () => {
    if (fila.ia_mensaje && (await copyToClipboard(fila.ia_mensaje))) {
      toast({ title: 'Mensaje copiado', description: 'Pégalo en el chat y cámbialo si hace falta.' });
    }
  };
  return (
    <div className="mt-2 space-y-1.5 border-l-2 border-border pl-3 text-secundario" data-recorrido="cola-whatsapp-ia">
      <p>
        {fila.ia_punto}
        {fila.ia_objecion && <span className="block text-muted-foreground">Pendiente: {fila.ia_objecion}</span>}
      </p>
      {fila.ia_mensaje && (
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start">
          <p className="flex-1 whitespace-pre-line rounded-md bg-muted px-3 py-2">{fila.ia_mensaje}</p>
          <button
            type="button"
            onClick={copiar}
            className="inline-flex h-7 shrink-0 items-center self-start rounded-md border border-border bg-card px-2.5 text-sm font-medium hover:bg-muted"
          >
            Copiar
          </button>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Propuesta de la IA a partir del chat. No se envía sola.</p>
    </div>
  );
}

export default function SeguimientoWhatsapp({
  usuarioId = null,
  abiertoAlEmpezar = false,
  plegado = false,
}: {
  /** De quién (con «Supervisar»). Null: el suyo. */
  usuarioId?: number | null;
  /** Viene del aviso de la campana: abierto aunque no haya nada urgente. */
  abiertoAlEmpezar?: boolean;
  /** Empieza plegado aunque haya quien espere: el orden del día ya lo dice la IA. */
  plegado?: boolean;
}) {
  const { user } = useAuth() as { user: { id?: number } | null };
  const [datos, setDatos] = useState<DatosSeguimiento | null>(null);
  const [abierto, setAbierto] = useState<boolean | null>(abiertoAlEmpezar ? true : null);

  useEffect(() => {
    let vivo = true;
    setDatos(null);
    chatApi.seguimiento(usuarioId)
      .then((r) => { if (vivo) setDatos(r.data ?? null); })
      // Sin WhatsApp, fuera de su equipo o caído: la cola sigue sin el bloque.
      .catch(() => { if (vivo) setDatos(null); });
    return () => { vivo = false; };
  }, [usuarioId]);

  if (!datos) return null;
  const { resumen, filas } = datos;
  if (!resumen.chats_semana) return null;
  const pendientes = filas.filter((f) => !f.hecho_at).length;
  // Lo que queda, no lo que había esta mañana: lo hecho baja al final y deja de contar.
  const porContestar = filas.filter((f) => !f.hecho_at && f.que_toca === 'contestar').length;
  const porInsistir = filas.filter((f) => !f.hecho_at && f.que_toca === 'volver_a_escribir').length;
  const enOrden = [...filas.filter((f) => !f.hecho_at), ...filas.filter((f) => f.hecho_at)];
  // Abierto si hay alguien esperando respuesta; si no, plegado con el recuento.
  const verLista = abierto ?? (!plegado && porContestar > 0);
  // El chat solo se abre en el suyo (el de otra persona se mira desde WhatsApp, eligiéndola).
  const propio = usuarioId == null || usuarioId === user?.id;

  return (
    <section
      aria-label="Seguimiento de WhatsApp de hoy"
      data-recorrido="cola-whatsapp"
      className="border-b border-border"
    >
      <button
        type="button"
        onClick={() => setAbierto(!verLista)}
        aria-expanded={verLista}
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-4 lg:grid-cols-[minmax(0,1fr)_auto_auto] py-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6"
      >
        <span className="min-w-0 text-sm font-semibold">
          {filas.some((f) => f.ia_punto || f.ia_mensaje) ? 'Qué hacer hoy: pendientes de la IA desde tus conversaciones' : 'Seguimiento de WhatsApp de hoy'}
        </span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-secundario text-muted-foreground tabular-nums max-lg:order-last max-lg:col-span-2">
          {filas.length === 0
            ? <span>Nada pendiente: todos te han contestado o es pronto para insistir</span>
            : (
              <>
                {porContestar > 0 && <span><strong className="text-destructive-soft-foreground">{porContestar}</strong> por contestar</span>}
                {porInsistir > 0 && <span><strong className="text-foreground">{porInsistir}</strong> por volver a escribir</span>}
                <span><strong className="text-foreground">{filas.length - pendientes}</strong> de {filas.length} hechos</span>
              </>
            )}
        </span>
        <CaretDown size={16} className={cn('text-muted-foreground transition-transform', verLista && 'rotate-180')} aria-hidden="true" />
      </button>

      {verLista && (
        <div className="border-t border-border">
          {filas.length > 0 && (
            <ul className="divide-y divide-border">
              {enOrden.map((f) => {
                const t = QUE_TOCA[f.que_toca];
                const hecho = Boolean(f.hecho_at);
                return (
                  // En el móvil, en columna: insignia, persona y porqué, y debajo lo demás.
                  <li key={f.id} className={cn('flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:items-start sm:gap-3 lg:px-6', hecho && 'text-muted-foreground')}>
                    <span className="shrink-0 sm:w-32">
                      <span className={cn('inline-flex whitespace-nowrap rounded-full px-2 py-px text-xs font-medium', hecho ? 'bg-muted text-muted-foreground' : t.clase)}>
                        {hecho ? 'Hecho' : t.texto}
                      </span>
                    </span>
                    <span className="min-w-0 sm:flex-1">
                      {f.lead_id
                        ? <Link to={`/leads/${f.lead_id}`} className={cn('text-sm font-medium hover:underline', hecho && 'line-through')}>{f.lead_nombre || 'Sin nombre'}</Link>
                        : <span className="text-sm font-medium">{f.lead_nombre || 'Sin nombre'}</span>}
                      {f.campus && <span className="ml-2 text-xs text-muted-foreground">{f.campus}</span>}
                      <span className="block text-secundario text-muted-foreground">
                        {hecho ? `Le escribiste a las ${horaCorta(f.hecho_at)}.` : motivoAhora(f, datos.foto_at)}
                      </span>
                      {!hecho && <SugerenciaIA fila={f} />}
                    </span>
                    {(f.mediana_respuesta_min != null || propio) && (
                      <span className="flex shrink-0 items-center gap-3">
                        {f.mediana_respuesta_min != null && (
                          <span className="text-xs text-muted-foreground tabular-nums" title="Lo que sueles tardar en contestar en este chat (mediana de la semana)">
                            Respondes en {duracionMin(f.mediana_respuesta_min)}
                          </span>
                        )}
                        {propio && (
                          <Link
                            to={`/whatsapp/chat?conv=${f.conversacion_id}`}
                            className="ml-auto inline-flex h-7 shrink-0 items-center rounded-md border border-border bg-card px-2.5 text-sm font-medium hover:bg-muted sm:ml-0"
                          >
                            Abrir chat
                          </Link>
                        )}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground lg:px-6">
            {resumen.chats_semana} chats con prospectos esta semana
            {resumen.esperando_respuesta > 0 && ` · ${resumen.esperando_respuesta} esperando su respuesta`}
            {resumen.dejar_descansar > 0 && ` · ${resumen.dejar_descansar} sin respuesta tras 3 intentos (mejor probar por otra vía)`}
            {resumen.mediana_respuesta_min != null && ` · sueles contestar en ${duracionMin(resumen.mediana_respuesta_min)}`}
            {pendientes === 0 && filas.length > 0 && ' · ¡todo hecho por hoy!'}
          </p>
        </div>
      )}
    </section>
  );
}
