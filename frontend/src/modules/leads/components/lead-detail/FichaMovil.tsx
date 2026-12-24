import { useEffect, useState, type ReactNode } from 'react';
import { ChatCircle, LinkSimple, NoteBlank, Phone, X } from '@phosphor-icons/react';
import Pestanas, { PanelPestana } from '@/shared/components/ui/Pestanas';
import Portal from '@/shared/components/ui/portal';
import usePermission from '@/shared/hooks/usePermission';
import { useLinksPagoEncendidos } from '@/shared/lib/linksPago';
import { diasHasta, formatDia } from '@/shared/lib/fechas';
import { cn } from '@/shared/lib/utils';
import type { Interaction, Lead, Reminder } from '@/shared/types';
import { leerDiplomaDeLaFicha } from '@/modules/diploma-confirmacion/components/EstadoDelDiploma';
import CrearLinkAsistente from '@/modules/links-pago/components/CrearLinkAsistente';
import LlamarConZadarma from '@/modules/zadarma/components/LlamarConZadarma';
import { useZadarma } from '@/modules/zadarma/hooks/useZadarma';
import QuickStatusChange from '../QuickStatusChange';
import type { TimelineItem } from '../../hooks/useLeads';
import { DIPLOMA_EN_LA_FICHA, cuotaCobrada, cuotaVencida, type ResumenDeLaFicha } from '../../hooks/useResumenDeLaFicha';
import { useContactarDesdeLaFicha } from '../../hooks/useContactarDesdeLaFicha';
import { ActividadEnMovil, loQuePende, quePosponer, type QuePosponer } from './FichaActividad';
import { DiplomasDeLaFicha, SeccionDuplicados } from './FichaColumnaDatos';
import { getInitials } from './InfoField';
import { euros, haceCuanto } from './fechasDeLaFicha';

/** La primera letra en mayúscula: «Entró el 6 sept», no «entró el 6 sept». */
const conMayuscula = (s: string) => (s ? s.charAt(0).toLocaleUpperCase('es') + s.slice(1) : s);

/**
 * LA FICHA EN EL MÓVIL (gemela de CRM#1441). Arriba, en la barra, solo volver y el «⋮»
 * (FichaCabecera). Aquí: quién es (y lo que hay que resolver, en la píldora, que
 * sigue cambiando el estado), cuatro botones redondos —Llamar, WhatsApp, Nota y
 * Cobrar— y cuatro pestañas:
 *
 *   · Resumen: lo que toca hacer ya y el recorrido (venta, cuotas, campus, diploma);
 *     debajo, el proceso comercial e interés y becas si los tiene.
 *   · Actividad: todo lo que ha pasado, con sus filtros; recordatorios y correos.
 *   · Cuotas: lo de «Pagos» del PC (ventas, links, impagos, otros pagadores, becas).
 *   · Campus: su avance en el campus y sus diplomas.
 *
 * Sus datos de contacto (con «Editar» y el origen) y «Duplicados y fusión» van en
 * «Datos de contacto», la primera opción del «⋮», en una hoja que sube desde abajo.
 */
export type PestanaMovil = 'resumen' | 'actividad' | 'cuotas' | 'campus';

// Las medidas de la propuesta: bloques de 16 × 22 con su línea fina debajo y un
// título de 12 en gris.
const BLOQUE = 'border-b border-border/60 px-[22px] py-4';
const TITULO = 'mb-2.5 text-xs font-semibold text-tenue';
const BOTON = 'inline-flex h-8 items-center justify-center gap-[7px] whitespace-nowrap rounded-[7px] border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';
const BOTON_NORMAL = cn(BOTON, 'border-border bg-card text-foreground hover:bg-muted');

interface Fila { nombre: string; valor: string; pendiente?: boolean }

/** El recorrido de la persona en cuatro líneas: venta, cuotas, campus y diploma. */
export function recorridoEnCorto(lead: Lead, r: Pick<ResumenDeLaFicha, 'ventas' | 'cuotas' | 'campus' | 'diplomas'>): Fila[] {
  const venta = r.ventas[0];
  const filas: Fila[] = [];

  filas.push(venta
    ? { nombre: 'Venta', valor: `${euros(venta.importe_total)}${r.cuotas.length > 1 ? ` · ${r.cuotas.length} cuotas` : ''}` }
    : { nombre: 'Venta', valor: lead.producto_nombre ? `interesado en ${lead.producto_nombre}` : 'sin venta', pendiente: true });

  if (r.cuotas.length) {
    const pagadas = r.cuotas.filter(cuotaCobrada).length;
    const vencidas = r.cuotas.filter((c) => cuotaVencida(c)).length;
    const partes = [pagadas === r.cuotas.length ? 'todas pagadas' : `${pagadas} ${pagadas === 1 ? 'pagada' : 'pagadas'}`];
    if (vencidas) partes.push(`${vencidas} ${vencidas === 1 ? 'vencida' : 'vencidas'}`);
    filas.push({ nombre: 'Cuotas', valor: partes.join(' · ') });
  } else if (venta) {
    const pagada = Number(venta.importe_pagado || 0) >= Number(venta.importe_total || 0);
    filas.push({ nombre: 'Cuotas', valor: pagada ? 'pagada entera' : `${euros(venta.importe_pagado)} de ${euros(venta.importe_total)}` });
  } else {
    filas.push({ nombre: 'Cuotas', valor: 'cuando compre', pendiente: true });
  }

  const cursos = (r.campus?.campus || []).flatMap((c) => c.cursos || []);
  const curso = cursos.find((c) => c.estado === 'activo') || cursos[0];
  if (curso) {
    const partes = [];
    if (curso.progreso != null) partes.push(`${Math.round(curso.progreso)} %`);
    partes.push(curso.ultimoAcceso ? haceCuanto(curso.ultimoAcceso) : 'aún no ha entrado');
    filas.push({ nombre: 'Campus', valor: curso.terminado ? 'terminado' : partes.join(' · ') });
  } else {
    filas.push({ nombre: 'Campus', valor: venta ? 'sin acceso todavía' : 'cuando compre', pendiente: true });
  }

  // En ISEIE la ficha no trae el diploma (ver useResumenDeLaFicha): sin esa línea.
  if (!DIPLOMA_EN_LA_FICHA) return filas.map((f) => ({ ...f, valor: conMayuscula(f.valor) }));
  const diploma = r.diplomas[0];
  filas.push(diploma
    ? { nombre: 'Diploma', valor: leerDiplomaDeLaFicha(diploma).rotulo.toLowerCase() }
    : { nombre: 'Diploma', valor: 'cuando termine', pendiente: true });
  return filas.map((f) => ({ ...f, valor: conMayuscula(f.valor) }));
}

/** Un botón redondo de 44 px con su rótulo debajo. */
function Redondo({ icono, texto, onClick, disabled, primario, etiqueta, title }: {
  icono: ReactNode; texto: string; onClick: () => void; disabled?: boolean; primario?: boolean; etiqueta?: string; title?: string;
}) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={etiqueta || texto} title={title}
      className="group grid justify-items-center gap-1 text-xs text-muted-foreground focus-visible:outline-none disabled:opacity-50">
      <span className={cn(
        'grid h-11 w-11 place-items-center rounded-full border transition-colors group-focus-visible:ring-2 group-focus-visible:ring-ring',
        primario ? 'border-primary bg-primary text-primary-foreground group-hover:bg-primary/90' : 'border-border text-foreground group-hover:bg-muted',
      )}>
        {icono}
      </span>
      {texto}
    </button>
  );
}

/** Lo que toca hacer ya: la cuota vencida o el recordatorio que pasó. Si no hay nada, no sale. */
function PendienteMovil({ resumen, reminders, onIrACobrar, onPosponer: posponer, onHecho }: {
  resumen: ResumenDeLaFicha; reminders: Reminder[];
  onIrACobrar: () => void; onPosponer: (que: QuePosponer) => void; onHecho: (id: number) => void;
}) {
  const pende = loQuePende(resumen, reminders);
  const { vencida, recordatorio } = pende;
  if (!vencida && !recordatorio) return null;
  // Lo mismo que en el PC: aparta lo que se ve (CLICK-PATH-002).
  const onPosponer = () => posponer(quePosponer(pende));
  let titulo: string;
  let detalle: string;
  let principal: ReactNode;
  if (vencida) {
    const dias = -(diasHasta(vencida.fecha_vencimiento) ?? 0);
    titulo = `Cobrar la cuota ${vencida.numero} · ${euros(vencida.importe_previsto)}`;
    detalle = `Vencida ${dias === 1 ? 'ayer' : `hace ${dias} días`}`;
    // Con borde (pasada 1): el único azul de la ficha es el «Cobrar» redondo de
    // arriba, como «Link de pago» en el PC. Dos azules a 150 px parecían dos pasos.
    principal = <button type="button" onClick={onIrACobrar} className={cn(BOTON_NORMAL, 'flex-1')}>Ir a cobrar</button>;
  } else {
    titulo = `Recordatorio · ${formatDia(recordatorio!.fecha_recordatorio)}`;
    detalle = recordatorio!.nota || 'Sin nota';
    principal = <button type="button" onClick={() => onHecho(recordatorio!.id)} className={cn(BOTON_NORMAL, 'flex-1')}>Hecho</button>;
  }
  return (
    <section aria-label="Pendiente" className={BLOQUE} role="status">
      <h3 className={TITULO}>Pendiente</h3>
      <div className="font-semibold">{titulo}</div>
      <div className="truncate text-sm text-muted-foreground">{detalle}</div>
      <div className="mt-2.5 flex gap-2">
        {principal}
        <button type="button" onClick={onPosponer} className={BOTON_NORMAL} title="Programar un recordatorio para otro día">Posponer</button>
      </div>
    </section>
  );
}

/** Una hoja que sube desde abajo, para lo que no cabe en la ficha (sus datos de contacto). */
function Hoja({ titulo, onCerrar, children }: { titulo: string; onCerrar: () => void; children: ReactNode }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') onCerrar(); };
    document.addEventListener('keydown', tecla);
    return () => document.removeEventListener('keydown', tecla);
  }, [onCerrar]);
  return (
    <Portal>
      <div className="fixed inset-0 z-[60] flex items-end">
        <div className="fixed inset-0 bg-black/40" onClick={onCerrar} aria-hidden="true" />
        <div role="dialog" aria-modal="true" aria-label={titulo}
          className="relative max-h-[85vh] w-full overflow-y-auto rounded-t-xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
          <div className="sticky top-0 z-10 flex h-14 items-center gap-2.5 border-b border-border bg-card px-4">
            <h2 className="flex-1 text-base font-semibold">{titulo}</h2>
            <button type="button" onClick={onCerrar} aria-label="Cerrar" title="Cerrar"
              className="-mr-2 grid h-8 w-8 place-items-center rounded-[7px] text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      </div>
    </Portal>
  );
}

export default function FichaMovil({
  lead, resumen, reminders, interacciones, timeline, pestana, onPestana,
  onEstadoCambiado, onConvertir, onNota, onPosponer, onRecordatorioHecho, onFusionar, onLlamada, onWhatsapp,
  feedback, proceso, interes, pagos, campus, recordatorios, correos, contacto, datosAbiertos, onCerrarDatos,
}: {
  lead: Lead;
  resumen: ResumenDeLaFicha;
  reminders: Reminder[];
  interacciones: Interaction[];
  timeline: TimelineItem[];
  pestana: PestanaMovil;
  onPestana: (p: PestanaMovil) => void;
  onEstadoCambiado: () => void;
  onConvertir: () => void;
  onNota: () => void;
  onPosponer: (que: QuePosponer) => void;
  onRecordatorioHecho: (id: number) => void;
  onFusionar: () => void;
  onLlamada: (nota: string) => Promise<unknown> | unknown;
  onWhatsapp: (nota: string) => Promise<unknown> | unknown;
  /** «Te han contestado al feedback» (#593): arriba de «Resumen», que es lo que se ve al entrar. */
  feedback: ReactNode;
  /** El proceso comercial; sale solo si tiene pasos. */
  proceso: ReactNode;
  /** «Interés y becas»; sale si tiene algo o si se pide desde el «⋮». */
  interes: ReactNode;
  pagos: ReactNode;
  campus: ReactNode;
  recordatorios: ReactNode;
  correos: ReactNode;
  /** La sección «Contacto», con «Editar» y el origen. */
  contacto: ReactNode;
  datosAbiertos: boolean;
  onCerrarDatos: () => void;
}) {
  const { can } = usePermission();
  const linksEncendidos = useLinksPagoEncendidos();
  const contactar = useContactarDesdeLaFicha(lead, { onLlamada, onWhatsapp });
  const zadarma = useZadarma(lead.project_id);
  const [cobrar, setCobrar] = useState(false);

  const venta = resumen.ventas[0];
  const programa = venta?.producto_contratado || lead.producto_nombre || lead.producto_interes || null;
  const vencidas = resumen.cuotas.filter((c) => cuotaVencida(c));
  const deuda = vencidas.reduce((s, c) => s + Number(c.importe_previsto || 0), 0);
  // Lo que hay que resolver ya sale en la píldora, en vez del estado (y la sigue cambiando).
  const aviso = vencidas.length
    ? { texto: `${vencidas.length === 1 ? 'Cuota vencida' : `${vencidas.length} cuotas vencidas`} · ${euros(deuda)}`, clase: 'bg-destructive-soft text-destructive-soft-foreground' }
    : null;
  const puedeCobrar = linksEncendidos && can('links_pago.crear');

  const botones = [
    contactar.puedeLlamar && (
      <Redondo key="llamar" icono={<Phone size={16} aria-hidden="true" />} texto="Llamar" onClick={contactar.llamar} disabled={contactar.llamando}
        title="Llamar desde el móvil y apuntarlo" />
    ),
    // Por la centralita (gemela de CRM#137): solo si el campus tiene Zadarma,
    // para no dejar una columna vacía entre los botones.
    contactar.puedeLlamar && zadarma && (
      <LlamarConZadarma key="zadarma" leadId={lead.id} projectId={lead.project_id} nombre={lead.nombre} variante="redondo" />
    ),
    contactar.puedeWhatsapp && (
      <Redondo key="whatsapp" icono={<ChatCircle size={16} aria-hidden="true" />} texto="WhatsApp" onClick={contactar.abrirWhatsapp} disabled={contactar.abriendoWa}
        title="Abrir la conversación en el CRM" />
    ),
    <Redondo key="nota" icono={<NoteBlank size={16} aria-hidden="true" />} texto="Nota" onClick={onNota} title="Apuntar una nota, una llamada o un contacto" />,
    puedeCobrar && (
      <Redondo key="cobrar" primario icono={<LinkSimple size={16} aria-hidden="true" />} texto="Cobrar" etiqueta="Cobrar: crear un link de pago"
        onClick={() => setCobrar(true)} />
    ),
  ].filter(Boolean);

  const PESTANAS: { clave: PestanaMovil; texto: string }[] = [
    { clave: 'resumen', texto: 'Resumen' },
    { clave: 'actividad', texto: 'Actividad' },
    { clave: 'cuotas', texto: 'Cuotas' },
    { clave: 'campus', texto: 'Campus' },
  ];

  return (
    <div className="bg-card text-sm leading-[1.45]">
      {/* La persona: el paso «La cabecera» del recorrido (#619). */}
      <div data-recorrido="ficha-cabecera">
        <div className="flex items-center gap-3 p-4">
          <span aria-hidden="true" className="grid h-12 w-12 flex-none place-items-center rounded-full bg-muted text-base font-semibold text-muted-foreground">
            {getInitials(lead.nombre)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold">{lead.nombre}</h1>
            {programa && <div className="truncate text-sm text-muted-foreground">{programa}</div>}
            {/* El estado se cambia aquí mismo: el paso «Cambiar estado» del recorrido (#619). */}
            <div data-recorrido="ficha-estado" className="mt-1 [&_button]:leading-[1.45]">
              <QuickStatusChange leadId={lead.id} currentStatus={lead.estado} responsableId={lead.responsable_id} onChanged={onEstadoCambiado} alConvertir={onConvertir} aviso={aviso} />
            </div>
          </div>
        </div>

        <div className="grid gap-2 border-b border-border px-4 py-3" style={{ gridTemplateColumns: `repeat(${Math.max(botones.length, 1)}, minmax(0, 1fr))` }}>
          {botones}
        </div>
      </div>

      {/* Las pestañas de la ficha son pestañas (subrayadas), no chips de filtro. */}
      <Pestanas
        etiqueta="Partes de la ficha"
        className="px-4"
        activa={pestana}
        onCambiar={onPestana}
        // Los pasos «Interacciones» e «Historial de compras» del recorrido señalan su pestaña.
        pestanas={PESTANAS.map((p) => ({
          clave: p.clave,
          texto: p.texto,
          recorrido: p.clave === 'actividad' ? 'ficha-interacciones' : p.clave === 'cuotas' ? 'ficha-ventas' : undefined,
        }))}
      />

      {pestana === 'resumen' && (
        <PanelPestana>
          <div className="px-4 empty:hidden [&>*]:mt-4">{feedback}</div>
          {lead.lead_duplicado_de ? <SeccionDuplicados lead={lead} onFusionar={onFusionar} /> : null}
          <PendienteMovil resumen={resumen} reminders={reminders} onIrACobrar={() => onPestana('cuotas')} onPosponer={onPosponer} onHecho={onRecordatorioHecho} />
          <section aria-label="Recorrido" className={BLOQUE}>
            <h3 className={TITULO}>Recorrido</h3>
            <dl className="grid grid-cols-[104px_1fr] gap-y-2 text-sm">
              {recorridoEnCorto(lead, resumen).map((f) => (
                <div key={f.nombre} className="contents">
                  <dt className="text-tenue">{f.nombre}</dt>
                  <dd className={cn('min-w-0 truncate tabular-nums', f.pendiente && 'text-tenue')}>{f.valor}</dd>
                </div>
              ))}
            </dl>
          </section>
          {proceso}
          {interes}
        </PanelPestana>
      )}

      {pestana === 'actividad' && (
        <PanelPestana>
          <ActividadEnMovil interacciones={interacciones} timeline={timeline} resumen={resumen} onNuevaInteraccion={onNota} />
          {recordatorios}
          {correos}
        </PanelPestana>
      )}

      {pestana === 'cuotas' && <PanelPestana className="space-y-4 px-4 py-4">{pagos}</PanelPestana>}

      {pestana === 'campus' && (
        <PanelPestana>
          <div className="px-4 py-4">{campus}</div>
          {DIPLOMA_EN_LA_FICHA && (
          <section aria-label="Diploma" className={cn(BLOQUE, 'border-t')}>
            <h3 className={TITULO}>Diploma</h3>
            <DiplomasDeLaFicha resumen={resumen} />
          </section>
          )}
        </PanelPestana>
      )}

      {datosAbiertos && (
        <Hoja titulo="Datos de contacto" onCerrar={onCerrarDatos}>
          {contacto}
          <SeccionDuplicados lead={lead} onFusionar={() => { onCerrarDatos(); onFusionar(); }} />
        </Hoja>
      )}

      {cobrar && (
        <CrearLinkAsistente
          leadId={lead.id}
          conversionId={venta?.id ?? null}
          onClose={() => setCobrar(false)}
          onCreado={(l) => window.dispatchEvent(new CustomEvent('links-pago:creado', { detail: l }))}
        />
      )}
    </div>
  );
}
