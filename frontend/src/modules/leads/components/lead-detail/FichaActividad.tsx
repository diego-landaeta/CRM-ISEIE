import { useMemo, useState, type ReactNode } from 'react';
import {
  Phone, WhatsappLogo, EnvelopeSimple, NotePencil, CreditCard, Check, ArrowsClockwise, PencilSimple,
  ChartLineUp, Clock, Bell,
} from '@phosphor-icons/react';
import type { Interaction, Reminder } from '@/shared/types';
import Pestanas, { PanelPestana } from '@/shared/components/ui/Pestanas';
import { diasHasta, formatDia } from '@/shared/lib/fechas';
import type { TimelineItem } from '../../hooks/useLeads';
import { cuotaVencida, type ResumenDeLaFicha } from '../../hooks/useResumenDeLaFicha';
import { diaYMes, euros, haceCuanto } from './fechasDeLaFicha';

export type PestanaFicha = 'todo' | 'notas' | 'llamadas' | 'whatsapp' | 'pagos' | 'campus';

const TIPO: Record<Interaction['tipo'], { texto: string; icono: typeof Phone }> = {
  llamada: { texto: 'Llamada', icono: Phone },
  whatsapp: { texto: 'WhatsApp', icono: WhatsappLogo },
  email: { texto: 'Correo', icono: EnvelopeSimple },
  nota: { texto: 'Nota', icono: NotePencil },
};
const ORIGEN: Record<string, typeof Phone> = { Sistema: ArrowsClockwise, 'Edición': PencilSimple, Proceso: Check };

export interface Suceso { id: string; icono: typeof Phone; titulo: ReactNode; detalle?: ReactNode; cuando: string; ts: number }

const ts = (iso?: string | null) => (iso ? new Date(iso).getTime() || 0 : 0);

/** Todo lo que ha pasado con la persona, en una lista y de lo más nuevo a lo más viejo. También lo usa la persona elegida en Hoy. */
export function sucesosDeLaFicha(interacciones: Interaction[], timeline: TimelineItem[], resumen: ResumenDeLaFicha): Suceso[] {
  const lista: Suceso[] = [];
  for (const it of interacciones) {
    const t = TIPO[it.tipo] || TIPO.nota;
    const autor = it.created_by_nombre ? ` · ${it.created_by_nombre}` : '';
    const nota = (it.nota || '').trim();
    // Una llamada o un WhatsApp se leen en el título («Llamada · no contesta»); la
    // nota, entre comillas debajo. Si el texto es largo, va debajo también.
    const corta = it.tipo !== 'nota' && nota && nota.length <= 48;
    lista.push({
      id: `i-${it.id}`, icono: t.icono,
      titulo: corta ? `${t.texto} · ${nota.charAt(0).toLowerCase()}${nota.slice(1)}` : t.texto,
      detalle: it.tipo === 'nota'
        ? <>«{nota || 'Sin texto'}»{autor}</>
        : corta ? (it.created_by_nombre || undefined) : <>{nota || 'Sin nota'}{autor}</>,
      cuando: haceCuanto(it.fecha), ts: ts(it.fecha),
    });
  }
  // Del historial, lo que no es una interacción (esas ya están arriba, con su texto).
  for (const e of timeline) {
    if (String(e.id).startsWith('i-') || !e._ts) continue;
    const fecha = new Date(e._ts).toISOString();
    lista.push({ id: `t-${e.id}`, icono: ORIGEN[e.source] || ArrowsClockwise, titulo: e.action, detalle: e.source, cuando: haceCuanto(fecha), ts: e._ts });
  }
  for (const v of resumen.ventas) {
    lista.push({
      id: `v-${v.id}`, icono: ChartLineUp, titulo: 'Venta cerrada',
      detalle: `${v.producto_contratado || 'Sin producto'} · ${euros(v.importe_total)}`,
      cuando: haceCuanto(v.fecha_conversion), ts: ts(v.fecha_conversion),
    });
    for (const p of v.payments || []) {
      // Si el cobro es de una cuota, se dice cuál.
      const cuota = resumen.cuotas.find((c) => c.payment_id === p.id);
      lista.push({
        id: `p-${p.id}`, icono: Check, titulo: cuota ? `Cuota ${cuota.numero} pagada` : 'Pago recibido',
        detalle: `${euros(p.importe)}${p.notas ? ` · ${p.notas}` : ''}`,
        cuando: haceCuanto(p.fecha), ts: ts(p.fecha) + 1,
      });
    }
  }
  return lista.sort((a, b) => b.ts - a.ts);
}

function FilaSuceso({ s }: { s: Suceso }) {
  const Icono = s.icono;
  return (
    <li className="grid grid-cols-[28px_1fr_auto] gap-3 border-b border-border/60 py-3.5 text-[13.5px]">
      <span className="grid h-7 w-7 place-items-center rounded-full bg-muted text-muted-foreground" aria-hidden="true"><Icono size={16} /></span>
      <div className="min-w-0">
        <div className="font-medium">{s.titulo}</div>
        {s.detalle && <div className="break-words text-muted-foreground">{s.detalle}</div>}
      </div>
      <span className="whitespace-nowrap text-[12.5px] tabular-nums text-tenue">{s.cuando}</span>
    </li>
  );
}

/** La nota con la que se pospone una cuota: así se sabe que ese recordatorio es de ella. */
export const notaDeCuota = (numero: number | string) => `Cobrar la cuota ${numero}`;

/**
 * Lo que «Posponer» aparta (CLICK-PATH-002, QA de CRM#1523). Antes solo abría el
 * diálogo y creaba un recordatorio NUEVO: el viejo seguía sin hacer y el bloque
 * decía lo mismo. Ahora el recordatorio que se pospone se da por hecho al guardar el
 * nuevo (no hay forma de cambiarle la fecha en el servidor), y la nota viene escrita.
 */
export interface QuePosponer {
  /** El recordatorio que se cierra al programar el nuevo, si lo hay. */
  recordatorioId: number | null;
  /** La nota con la que se abre el diálogo. */
  nota: string;
  /** Si es una cuota, su nota: el recordatorio nuevo la lleva delante sí o sí. */
  cuota?: string;
}

/**
 * Lo que toca hacer ya con esta persona: la primera cuota vencida o, si no hay, el
 * recordatorio de hoy o de antes más antiguo. Lo usan el «Pendiente» del PC y el del
 * móvil.
 *
 * Una cuota vencida con un recordatorio suyo para otro día («Cobrar la cuota 2…»,
 * lo que deja «Posponer») sale del bloque hasta ese día: ya se ha decidido cuándo
 * volver a ella. Un recordatorio de otra cosa no la esconde. Lo que aún no ha llegado
 * no está pendiente: antes se miraba `haceCuanto(...) === 'hoy'`, que también dice
 * «hoy» de los días que vienen, y el recordatorio recién pospuesto volvía a salir.
 */
export function loQuePende(resumen: Pick<ResumenDeLaFicha, 'cuotas'>, reminders: Reminder[]) {
  const porHacer = reminders.filter((r) => !r.completado);
  const yaToca = (r: Reminder) => (diasHasta(r.fecha_recordatorio) ?? 0) <= 0;
  const pospuesta = (n: number | string) => porHacer.some((r) => !yaToca(r) && (r.nota || '').startsWith(notaDeCuota(n)));
  const vencida = resumen.cuotas.find((c) => cuotaVencida(c) && !pospuesta(c.numero));
  const recordatorio = porHacer.filter(yaToca)
    .sort((a, b) => ts(a.fecha_recordatorio) - ts(b.fecha_recordatorio))[0];
  return { vencida, recordatorio };
}

/** Qué pospone el botón del bloque: el recordatorio que sale, o la cuota (y su recordatorio de hoy, si lo hay). */
export function quePosponer({ vencida, recordatorio }: ReturnType<typeof loQuePende>): QuePosponer {
  if (vencida) {
    const cuota = notaDeCuota(vencida.numero);
    const suyo = recordatorio && (recordatorio.nota || '').startsWith(cuota) ? recordatorio.id : null;
    return { recordatorioId: suyo, nota: cuota, cuota };
  }
  return { recordatorioId: recordatorio?.id ?? null, nota: recordatorio?.nota || '' };
}

/**
 * Lo que toca hacer ya con esta persona, encima de todo: una cuota vencida o un
 * recordatorio que ya pasó. Solo uno, el más urgente; si no hay nada, no sale.
 */
function Pendiente({ resumen, reminders, onIrAPagos, onPosponer: posponer, onHecho }: {
  resumen: ResumenDeLaFicha; reminders: Reminder[];
  onIrAPagos: () => void; onPosponer: (que: QuePosponer) => void; onHecho: (id: number) => void;
}) {
  const pende = loQuePende(resumen, reminders);
  const { vencida, recordatorio } = pende;
  if (!vencida && !recordatorio) return null;
  const onPosponer = () => posponer(quePosponer(pende));
  const caja = 'mx-7 mb-1 mt-4 flex items-center gap-3 rounded-[10px] border border-border px-4 py-3.5';
  const ghost = 'inline-flex h-7 items-center gap-[7px] rounded-[7px] px-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground';
  // Con borde, no azul: el único botón azul de la ficha es «Link de pago», arriba.
  const primario = 'inline-flex h-7 items-center rounded-[7px] border border-border bg-card px-2.5 text-[13px] font-medium text-foreground transition-colors hover:bg-muted';
  if (vencida) {
    const dias = -(diasHasta(vencida.fecha_vencimiento) ?? 0);
    return (
      <div className={caja} role="status">
        <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-destructive-soft text-destructive" aria-hidden="true"><CreditCard size={16} /></span>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Cobrar la cuota {vencida.numero} · {euros(vencida.importe_previsto)}</div>
          <div className="text-[13px] text-muted-foreground">Vencida {dias === 1 ? 'ayer' : `hace ${dias} días`}, el {diaYMes(vencida.fecha_vencimiento)}.</div>
        </div>
        <button type="button" onClick={onPosponer} className={ghost} title="Programar un recordatorio para otro día"><Clock size={16} aria-hidden="true" />Posponer</button>
        <button type="button" onClick={onIrAPagos} className={primario}>Ir a cobrar</button>
      </div>
    );
  }
  return (
    <div className={caja} role="status">
      <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-warning-soft text-warning-soft-foreground" aria-hidden="true"><Bell size={16} /></span>
      <div className="min-w-0 flex-1">
        <div className="font-semibold">Recordatorio · {formatDia(recordatorio!.fecha_recordatorio)}</div>
        <div className="truncate text-[13px] text-muted-foreground">{recordatorio!.nota || 'Sin nota'}</div>
      </div>
      <button type="button" onClick={onPosponer} className={ghost}><Clock size={16} aria-hidden="true" />Posponer</button>
      <button type="button" onClick={() => onHecho(recordatorio!.id)} className={primario}>Hecho</button>
    </div>
  );
}

export default function FichaActividad({
  pestana, onPestana, interacciones, timeline, reminders, resumen, pagos, campus,
  onNuevaInteraccion, onPosponer, onRecordatorioHecho,
}: {
  pestana: PestanaFicha;
  onPestana: (p: PestanaFicha) => void;
  interacciones: Interaction[];
  timeline: TimelineItem[];
  reminders: Reminder[];
  resumen: ResumenDeLaFicha;
  /** Lo de la pestaña «Pagos»: ventas, links, otros pagadores e impagos. */
  pagos: ReactNode;
  /** Lo de la pestaña «Campus». */
  campus: ReactNode;
  onNuevaInteraccion: () => void;
  onPosponer: (que: QuePosponer) => void;
  onRecordatorioHecho: (id: number) => void;
}) {
  const sucesos = useMemo(() => sucesosDeLaFicha(interacciones, timeline, resumen), [interacciones, timeline, resumen]);
  const de = (tipo: Interaction['tipo']) => sucesos.filter((s) => s.id.startsWith('i-') && interacciones.find((i) => `i-${i.id}` === s.id)?.tipo === tipo);
  const lista = pestana === 'notas' ? de('nota') : pestana === 'llamadas' ? de('llamada') : pestana === 'whatsapp' ? de('whatsapp') : sucesos;
  const vacio: Record<string, string> = {
    todo: 'Aún no ha pasado nada con esta persona.', notas: 'Sin notas.', llamadas: 'Sin llamadas apuntadas.', whatsapp: 'Sin WhatsApp apuntados.',
  };

  return (
    <div className="min-w-0">
      <Pestanas<PestanaFicha>
        etiqueta="Actividad de la ficha"
        className="justify-center px-7"
        activa={pestana}
        onCambiar={onPestana}
        pestanas={[
          { clave: 'todo', texto: 'Todo' },
          { clave: 'notas', texto: 'Notas' },
          { clave: 'llamadas', texto: 'Llamadas' },
          { clave: 'whatsapp', texto: 'WhatsApp' },
          // El paso «Historial de compras» del recorrido señala aquí: las ventas viven en esta pestaña.
          { clave: 'pagos', texto: 'Pagos', recorrido: 'ficha-ventas' },
          { clave: 'campus', texto: 'Campus' },
        ]}
      />
      {pestana === 'pagos' ? (
        <PanelPestana className="space-y-4 px-7 py-4">{pagos}</PanelPestana>
      ) : pestana === 'campus' ? (
        <PanelPestana className="px-7 py-4">{campus}</PanelPestana>
      ) : (
        <PanelPestana>
          {pestana === 'todo' && (
            <Pendiente resumen={resumen} reminders={reminders} onIrAPagos={() => onPestana('pagos')} onPosponer={onPosponer} onHecho={onRecordatorioHecho} />
          )}
          {/* El paso «Interacciones» del recorrido (#941). */}
          <div data-recorrido="ficha-interacciones" className="px-7">
            {pestana !== 'todo' && (
              <div className="flex justify-end pt-3">
                <button type="button" onClick={onNuevaInteraccion} className="text-[13px] font-medium text-primary hover:underline">+ Nueva interacción</button>
              </div>
            )}
            {lista.length ? (
              <ul>{lista.map((s) => <FilaSuceso key={s.id} s={s} />)}</ul>
            ) : (
              <p className="py-10 text-center text-[13px] text-muted-foreground">{vacio[pestana]}</p>
            )}
          </div>
        </PanelPestana>
      )}
    </div>
  );
}

type FiltroActividad = 'todo' | 'notas' | 'llamadas' | 'whatsapp';

/**
 * «Actividad» de la ficha en el móvil: la misma lista que «Todo» en el PC, con sus
 * filtros (Notas, Llamadas, WhatsApp). Lo que hay que hacer ya va en «Resumen», y
 * pagos y campus tienen su pestaña.
 */
export function ActividadEnMovil({ interacciones, timeline, resumen, onNuevaInteraccion }: {
  interacciones: Interaction[];
  timeline: TimelineItem[];
  resumen: ResumenDeLaFicha;
  onNuevaInteraccion: () => void;
}) {
  const [filtro, setFiltro] = useState<FiltroActividad>('todo');
  const sucesos = useMemo(() => sucesosDeLaFicha(interacciones, timeline, resumen), [interacciones, timeline, resumen]);
  const tipo: Record<Exclude<FiltroActividad, 'todo'>, Interaction['tipo']> = { notas: 'nota', llamadas: 'llamada', whatsapp: 'whatsapp' };
  const lista = filtro === 'todo'
    ? sucesos
    : sucesos.filter((s) => s.id.startsWith('i-') && interacciones.find((i) => `i-${i.id}` === s.id)?.tipo === tipo[filtro]);
  const vacio: Record<FiltroActividad, string> = {
    todo: 'Aún no ha pasado nada con esta persona.', notas: 'Sin notas.', llamadas: 'Sin llamadas apuntadas.', whatsapp: 'Sin WhatsApp apuntados.',
  };
  return (
    <div className="min-w-0">
      <Pestanas<FiltroActividad>
        etiqueta="Qué actividad se ve"
        className="px-4"
        activa={filtro}
        onCambiar={setFiltro}
        pestanas={[
          { clave: 'todo', texto: 'Todo' },
          { clave: 'notas', texto: 'Notas' },
          { clave: 'llamadas', texto: 'Llamadas' },
          { clave: 'whatsapp', texto: 'WhatsApp' },
        ]}
      />
      <PanelPestana className="px-4">
        <div className="flex justify-end pt-3">
          <button type="button" onClick={onNuevaInteraccion} className="text-[13px] font-medium text-primary hover:underline">+ Nueva interacción</button>
        </div>
        {lista.length ? (
          <ul>{lista.map((s) => <FilaSuceso key={s.id} s={s} />)}</ul>
        ) : (
          <p className="py-10 text-center text-[13px] text-muted-foreground">{vacio[filtro]}</p>
        )}
      </PanelPestana>
    </div>
  );
}
