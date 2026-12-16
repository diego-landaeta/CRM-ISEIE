import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ChatCircle, CreditCard, Phone, EnvelopeSimple, Clock, Check } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import { useLinksPagoEncendidos } from '@/shared/lib/linksPago';
import { cn } from '@/shared/lib/utils';
import { publicarCuenta } from '@/shared/lib/cuentasDelMenu';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';
import { Button } from '@/shared/components/ui/button';
import { Badge } from '@/shared/components/ui/badge';
import Pestanas from '@/shared/components/ui/Pestanas';
import { getActividad } from '@/modules/reports/api/actividadComercial.api';
import { traerCola, ajustarPaso, type PasoEnCola } from '@/modules/proceso/api/agenda.api';
import { accountingApi } from '@/modules/accounting/api/accounting.api';
import { chatApi, type ChatWhatsapp } from '@/modules/whatsapp/api/whatsapp.api';
import CrearLinkAsistente from '@/modules/links-pago/components/CrearLinkAsistente';
import { diaYMes, euros } from '@/modules/leads/components/lead-detail/fechasDeLaFicha';

/**
 * LA COLA DE HOY (rediseño, gemela de CRM#1441). Lo primero que ve una gestora: con quién le toca
 * hablar hoy, una persona por fila y con el botón de lo que hay que hacer. Junta
 * tres cosas que antes estaban en tres pantallas:
 *
 *  - Las llamadas y mensajes de la cola del día (`/proceso/cola`, atrasado y hoy).
 *  - Los cobros: las cuotas (o pagos únicos) suyos que ya vencieron, uno por persona.
 *  - Los WhatsApp sin leer de sus prospectos.
 *
 * No cuenta nada por su cuenta: cada fila sale de la misma consulta que su pantalla,
 * con el mismo permiso. «Hechas» es `personas` de la actividad de hoy, la misma cifra
 * que «El equipo hoy».
 *
 * En ISEIE los pasos de la cola del proceso solo entran con `PROCESO_EN_PRUEBAS`
 * (como «Para hoy y mañana»): en producción la lista lleva los cobros y los
 * WhatsApp, y la cola se suma el día que Diego la apruebe.
 *
 * En el PC, la fila elegida se ve a la derecha (`onElegir`, «La persona»). Desde
 * ahí, una llamada, un WhatsApp o una nota avisan con `onContactado` y la cola se
 * vuelve a pedir: el servidor cierra el paso que tocaba (`PASO_CERRADO`). «Hecho» y
 * «Posponer» apartan la fila al momento y guardan después.
 */

export type TipoDeTarea = 'llamada' | 'cobro' | 'mensaje';

export interface TareaDeHoy {
  clave: string;
  leadId: number;
  nombre: string;
  tipo: TipoDeTarea;
  /** El canal del paso de la cola (llamada, whatsapp, email…), si viene de ahí. */
  canal: string | null;
  detalle: string;
  cuando: string;
  conversionId?: number | null;
  conversacionId?: number | null;
  /** El paso de la cola (`lead_steps.id`): «Posponer» lo pasa a mañana y «Hecho» lo cierra. */
  pasoId?: number | null;
}

type Filtro = 'todo' | 'llamadas' | 'cobros' | 'mensajes';

/** Lo que se ve; el resto, en la cola entera. */
const MAX_FILAS = 7;

const NOMBRE_TIPO: Record<TipoDeTarea, string> = { llamada: 'Llamada', cobro: 'Cobro', mensaje: 'Mensaje' };
const ICONO_TIPO = { llamada: Phone, cobro: CreditCard, mensaje: ChatCircle } as const;

function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function mananaISO() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Lo que se quitó hoy de la lista en este navegador. Un cobro o un WhatsApp no son
 * pasos del proceso: «Posponer» y «Hecho» solo los apartan hasta mañana. Los pasos
 * de la cola sí se guardan en el servidor (mañana / hecho).
 */
const APARTADAS = 'crm_hoy_apartadas';
type Apartadas = { dia: string; pospuestas: string[]; hechas: string[] };
function leerApartadas(): Apartadas {
  const vacio = { dia: hoyISO(), pospuestas: [], hechas: [] };
  try {
    const a = JSON.parse(localStorage.getItem(APARTADAS) || 'null');
    return a && a.dia === hoyISO() ? { ...vacio, ...a } : vacio;
  } catch { return vacio; }
}
function guardarApartadas(a: Apartadas) {
  try { localStorage.setItem(APARTADAS, JSON.stringify(a)); } catch { /* sin almacenamiento: solo esta vez */ }
}

function iniciales(nombre: string | null) {
  return (nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
}

/** Días desde una fecha (AAAA-MM-DD o ISO) hasta hoy; 0 si es hoy. */
function diasDesde(iso: string | null | undefined) {
  if (!iso) return 0;
  const d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
  const hoy = new Date(hoyISO() + 'T00:00:00');
  return Math.round((hoy.getTime() - d.getTime()) / 86400000);
}

function haceDias(iso: string | null | undefined) {
  const d = diasDesde(iso);
  if (d <= 0) return 'hoy';
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

function cuandoDias(d: number) {
  if (d <= 0) return 'Hoy';
  return d === 1 ? 'Ayer' : `Hace ${d} d`;
}

/** La hora si fue hoy; si no, cuántos días hace. */
function cuandoHora(iso: string | null | undefined) {
  if (!iso) return '';
  const d = diasDesde(iso);
  if (d > 0) return cuandoDias(d);
  return new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
}

function deLaCola(f: PasoEnCola): TareaDeHoy {
  const canal = f.canales?.[0] || null;
  return {
    clave: `cola-${f.lead_id}-${f.paso_id ?? f.clave}`,
    leadId: f.lead_id,
    nombre: f.lead_nombre || 'Sin nombre',
    tipo: canal === 'llamada' ? 'llamada' : 'mensaje',
    canal,
    detalle: [f.paso_nombre, f.producto].filter(Boolean).join(' · ') || 'Le toca hoy',
    cuando: cuandoDias(Number(f.dias_de_retraso || 0)),
    pasoId: f.paso_id ?? null,
  };
}

interface FilaPorCobrar {
  tipo: 'cuota' | 'venta';
  ref_id: number;
  conversion_id: number;
  lead_id: number | null;
  cliente: string | null;
  cuota_numero: number | null;
  cuotas_total?: number | null;
  importe: number;
  vence: string | null;
  vencido: boolean;
}

function deCobro(r: FilaPorCobrar): TareaDeHoy {
  const que = r.tipo === 'cuota' && r.cuota_numero
    ? `Cuota ${r.cuota_numero}${r.cuotas_total ? ` de ${r.cuotas_total}` : ''} vencida`
    : 'Pago pendiente, vencido';
  return {
    clave: `cobro-${r.tipo}-${r.ref_id}`,
    leadId: Number(r.lead_id),
    nombre: r.cliente || 'Sin nombre',
    tipo: 'cobro',
    canal: null,
    detalle: `${que} ${haceDias(r.vence)} · ${euros(r.importe)}`,
    cuando: diaYMes(r.vence),
    conversionId: r.conversion_id,
  };
}

function deWhatsapp(c: ChatWhatsapp): TareaDeHoy {
  const texto = (c.ultimo_texto || '').trim();
  return {
    // Con la hora del último mensaje (CLICK-PATH-008): «Hecho» o «Posponer» apartan
    // ESE mensaje; si vuelve a escribir, es otra fila y sale.
    clave: `wa-${c.id}-${c.ultimo_at || ''}`,
    leadId: Number(c.lead_id),
    nombre: c.lead_nombre || c.nombre_push || c.telefono,
    tipo: 'mensaje',
    canal: 'whatsapp',
    detalle: texto ? `Escribió por WhatsApp: «${texto}»` : 'Te ha escrito por WhatsApp',
    cuando: cuandoHora(c.ultimo_at),
    conversacionId: c.id,
  };
}

export interface ResumenDeLaCola { pendientes: number; hechas: number | null }

export default function ColaDeHoy({ projectId = null, projectIds = null, onAbrir, onResumen, onElegir, recargar = 0, lado, children }: {
  projectId?: number | null;
  projectIds?: string | null;
  /** Abre la ficha de esa persona. */
  onAbrir: (leadId: number) => void;
  /** Para la cabecera: «9 de 20» en el móvil. */
  onResumen?: (r: ResumenDeLaCola) => void;
  /** La fila elegida, para enseñarla al lado en el PC. */
  onElegir?: (t: TareaDeHoy | null) => void;
  /**
   * Una señal: cuando cambia, la cola y lo hecho hoy se vuelven a pedir. La sube Hoy
   * al contactar desde «La persona» (CLICK-PATH-007): una llamada o un WhatsApp
   * apuntados cierran el paso que toca en el servidor (PASO_CERRADO) y suman a
   * «Hechas».
   */
  recargar?: number;
  /** La columna de la derecha (420 px en el PC): las pestañas van por encima de las dos. */
  lado?: ReactNode;
  /** Lo que va debajo de la cola, en su misma columna. */
  children?: ReactNode;
}) {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  const { can } = usePermission();
  const puede = can('proceso.view');
  // Los pasos del proceso, solo donde el proceso está aprobado (ver arriba).
  const conPasos = PROCESO_EN_PRUEBAS && puede;
  const conActividad = can('reports.mis_informes');
  const llevaEquipo = can('ventas.view_equipo');
  const veCobros = can('accounting.por_cobrar');
  const veWhatsapp = can('whatsapp.usar') || can('whatsapp.supervisar');
  const linksEncendidos = useLinksPagoEncendidos();
  const creaLinks = linksEncendidos && can('links_pago.crear');

  const [cola, setCola] = useState<TareaDeHoy[] | null>(null);
  const [totalCola, setTotalCola] = useState(0);
  const [cobros, setCobros] = useState<TareaDeHoy[]>([]);
  const [mensajes, setMensajes] = useState<TareaDeHoy[]>([]);
  const [hechas, setHechas] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const [elegida, setElegida] = useState<string | null>(null);
  const [linkPara, setLinkPara] = useState<TareaDeHoy | null>(null);
  const [apartadas, setApartadas] = useState<Apartadas>(leerApartadas);
  const trabaja = can('proceso.trabajar');

  useEffect(() => {
    if (!puede) return undefined;
    if (!conPasos) { setCola([]); setTotalCola(0); return undefined; }
    let vivo = true;
    traerCola({ projectId, projectIds, limite: 100 })
      .then((c) => { if (vivo) { setCola(c.filas.map(deLaCola)); setTotalCola(c.total); } })
      .catch(() => { if (vivo) { setCola([]); setTotalCola(0); } });
    return () => { vivo = false; };
  }, [puede, conPasos, projectId, projectIds, recargar]);

  // Los cobros vencidos: el servidor ya recorta a los suyos (a quien lleva equipo,
  // los de su equipo). Uno por persona, el más antiguo.
  useEffect(() => {
    if (!puede || !veCobros) return undefined;
    let vivo = true;
    accountingApi.receivable({ projectId: projectId ?? undefined, projectIds: projectIds ?? undefined })
      .then((r) => {
        if (!vivo) return;
        const vistos = new Set<number>();
        const lista: TareaDeHoy[] = [];
        for (const f of ((r?.data?.items || []) as FilaPorCobrar[])) {
          if (!f.vencido || !f.lead_id || vistos.has(f.lead_id)) continue;
          vistos.add(f.lead_id);
          lista.push(deCobro(f));
        }
        setCobros(lista);
      })
      .catch(() => { if (vivo) setCobros([]); });
    return () => { vivo = false; };
  }, [puede, veCobros, projectId, projectIds]);

  // Los WhatsApp sin leer de una persona que ya es prospecto.
  useEffect(() => {
    if (!puede || !veWhatsapp) return undefined;
    let vivo = true;
    chatApi.lista(projectId)
      .then((r) => {
        if (!vivo) return;
        const chats = (Array.isArray(r?.data) ? r.data : [])
          .filter((c) => c.lead_id && Number(c.no_leidos) > 0 && c.ultimo_direccion !== 'saliente');
        setMensajes(chats.map(deWhatsapp));
      })
      .catch(() => { if (vivo) setMensajes([]); });
    return () => { vivo = false; };
  }, [puede, veWhatsapp, projectId]);

  useEffect(() => {
    if (!conActividad) return undefined;
    let vivo = true;
    const hoy = hoyISO();
    getActividad(ambitoComoObjeto({ activeProject }) as any, hoy, hoy)
      .then((act) => {
        if (!vivo) return;
        // A una gestora el servidor le da solo su fila; con más de una (quien
        // lleva equipo) «Hechas» no es suyo y no se enseña aquí.
        const gente = (act?.filas || []).filter((f) => f.user_id != null);
        // Sin fila, una gestora no ha atendido a nadie todavía: 0, no «nada».
        setHechas(gente.length === 1 ? Number(gente[0].personas || 0) : (gente.length === 0 && !llevaEquipo ? 0 : null));
      })
      .catch(() => { if (vivo) setHechas(null); });
    return () => { vivo = false; };
  }, [conActividad, llevaEquipo, activeProject?.id, recargar]);

  // Primero lo que espera dinero, luego quien ha escrito, luego la cola (en su orden).
  const fuera = useMemo(() => new Set([...apartadas.pospuestas, ...apartadas.hechas]), [apartadas]);
  const todas = useMemo(
    () => [...cobros, ...mensajes, ...(cola || [])].filter((t) => !fuera.has(t.clave)),
    [cobros, mensajes, cola, fuera],
  );
  const apartadasAqui = [...cobros, ...mensajes, ...(cola || [])].filter((t) => fuera.has(t.clave)).length;
  const total = totalCola + cobros.length + mensajes.length - apartadasAqui;

  useEffect(() => {
    if (!cola) return;
    onResumen?.({ pendientes: total, hechas });
    // El mismo número de «Todo», para la cuenta de Hoy en el menú y en la barra de
    // abajo del móvil: sin volver a pedírselo al servidor.
    publicarCuenta('hoy', total);
    // `onResumen` lo pasa el padre en cada render; lo que importa son los números.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cola, total, hechas]);

  const cuentas = useMemo(() => ({
    llamadas: todas.filter((t) => t.tipo === 'llamada').length,
    cobros: todas.filter((t) => t.tipo === 'cobro').length,
    mensajes: todas.filter((t) => t.tipo === 'mensaje').length,
  }), [todas]);

  const vistas = useMemo(() => {
    if (filtro === 'llamadas') return todas.filter((t) => t.tipo === 'llamada');
    if (filtro === 'cobros') return todas.filter((t) => t.tipo === 'cobro');
    if (filtro === 'mensajes') return todas.filter((t) => t.tipo === 'mensaje');
    return todas;
  }, [todas, filtro]);

  const mostradas = vistas.slice(0, MAX_FILAS);
  // Si la elegida ya no se ve (otro filtro, otra carga), se elige la primera.
  const actual = mostradas.find((t) => t.clave === elegida) || mostradas[0] || null;

  useEffect(() => {
    onElegir?.(actual);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actual?.clave]);

  const conCola = puede && !!cola;

  const pestanas = [
    { clave: 'todo' as const, texto: 'Todo', cuenta: total },
    { clave: 'llamadas' as const, texto: 'Llamadas', cuenta: cuentas.llamadas },
    ...(veCobros ? [{ clave: 'cobros' as const, texto: 'Cobros', cuenta: cuentas.cobros }] : []),
    { clave: 'mensajes' as const, texto: 'Mensajes', cuenta: cuentas.mensajes },
  ];
  const quedan = (filtro === 'todo' ? total : vistas.length) - mostradas.length;

  /** Quitarla de hoy: un paso de la cola se guarda (mañana o hecho); lo demás se aparta aquí. */
  async function apartar(t: TareaDeHoy, como: 'pospuestas' | 'hechas') {
    if (t.pasoId) {
      const ok = await ajustarPaso(t.pasoId, como === 'hechas' ? { estado: 'hecho' } : { fecha_prevista: mananaISO() }).catch(() => null);
      if (!ok) {
        toast({ title: 'No se pudo guardar', description: 'Vuelve a intentarlo.', variant: 'destructive' });
        return;
      }
    }
    // Sobre lo último guardado, no sobre lo de cuando se pulsó (CLICK-PATH-010): con
    // dos pulsaciones seguidas, la segunda llega tras el `await` de la primera y
    // pisaba lo que esa había apartado.
    setApartadas((antes) => {
      if (antes[como].includes(t.clave)) return antes;
      const siguiente = { ...antes, [como]: [...antes[como], t.clave] };
      guardarApartadas(siguiente);
      return siguiente;
    });
    toast({ title: como === 'hechas' ? `${t.nombre}: hecho` : `${t.nombre}: para mañana` });
  }

  /** Lo que hace el botón de la fila y cómo se llama. */
  function accion(t: TareaDeHoy): { texto: string; hacer: () => void } {
    if (t.tipo === 'cobro') {
      return creaLinks
        ? { texto: 'Enviar link de pago', hacer: () => setLinkPara(t) }
        : { texto: 'Cobrar', hacer: () => onAbrir(t.leadId) };
    }
    if (t.conversacionId) return { texto: 'Responder', hacer: () => navigate(`/whatsapp?conv=${t.conversacionId}`) };
    if (t.tipo === 'llamada') return { texto: 'Llamar', hacer: () => onAbrir(t.leadId) };
    return { texto: t.canal ? 'Escribir' : 'Abrir', hacer: () => onAbrir(t.leadId) };
  }

  return (
    <div className="bg-card text-sm">
      {conCola && (<>
      {/* Escritorio: pestañas subrayadas a 24 px del borde y, a la derecha, lo hecho hoy. */}
      <div className="flex items-stretch border-b border-border px-6 max-lg:hidden">
        <Pestanas etiqueta="Qué ver de la cola" pestanas={pestanas} activa={filtro} onCambiar={(k) => setFiltro(k as Filtro)} className="min-w-0 flex-1 border-b-0" />
        <span className="flex items-center gap-1.5 whitespace-nowrap px-2.5 text-sm font-medium text-muted-foreground" title="Lo que has dejado para mañana hoy">
          Pospuestas <span className="font-medium tabular-nums text-tenue">{apartadas.pospuestas.length}</span>
        </span>
        {hechas != null && (
          <span className="flex items-center gap-1.5 whitespace-nowrap px-2.5 text-sm font-medium text-muted-foreground" title="Personas atendidas hoy">
            Hechas <span className="font-medium tabular-nums text-tenue">{hechas}</span>
          </span>
        )}
      </div>
      {/* Móvil: los mismos filtros, en chips de 28 px. */}
      <div role="tablist" aria-label="Qué ver de la cola" className="flex gap-1.5 overflow-x-auto border-b border-border px-4 py-2.5 lg:hidden">
        {pestanas.map((p) => {
          const on = p.clave === filtro;
          return (
            <button
              key={p.clave}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => setFiltro(p.clave)}
              className={cn(
                'inline-flex h-7 flex-shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] border px-2.5 text-[13px] transition-colors',
                on ? 'border-primary bg-info-soft text-primary' : 'border-border bg-card text-muted-foreground',
              )}
            >
              {p.texto} {p.cuenta}
            </button>
          );
        })}
      </div>

      </>)}
      <div className={lado ? 'grid lg:grid-cols-[minmax(0,1fr)_420px]' : undefined}>
      <div className="min-w-0">
      {conCola && (<section aria-label="La cola de hoy">
      {mostradas.length === 0 ? (
        <p className="border-b border-border/60 px-4 py-3.5 text-[13px] text-muted-foreground lg:px-6">
          {filtro === 'todo' ? 'Nada en la cola para hoy.' : 'Nada de esto para hoy.'}
        </p>
      ) : (
        <ul>
          {mostradas.map((t, i) => {
            const Icono = t.tipo === 'mensaje' && t.canal === 'email' ? EnvelopeSimple : ICONO_TIPO[t.tipo];
            const { texto, hacer } = accion(t);
            const esLaElegida = actual?.clave === t.clave;
            return (
              <li
                key={t.clave}
                // En el PC, pulsar la fila la enseña a la derecha; en el móvil abre la ficha.
                onClick={() => (window.matchMedia?.('(min-width: 1024px)').matches === false ? onAbrir(t.leadId) : setElegida(t.clave))}
                className={cn(
                  'grid grid-cols-[36px_1fr] gap-3 border-b border-border/60 px-4 py-3.5 lg:cursor-pointer lg:grid-cols-[28px_1fr_auto] lg:items-center lg:px-6 lg:py-3',
                  esLaElegida && 'lg:bg-seleccion',
                )}
              >
                <span className="grid h-9 w-9 place-items-center rounded-full bg-muted text-[11px] font-semibold text-muted-foreground lg:h-7 lg:w-7">
                  {iniciales(t.nombre)}
                </span>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-semibold">{t.nombre}</span>
                    <Badge variant="secondary" className="flex-shrink-0 max-lg:hidden">
                      <Icono size={12} aria-hidden="true" />
                      {NOMBRE_TIPO[t.tipo]}
                    </Badge>
                  </div>
                  <p className="text-[13px] text-muted-foreground lg:truncate">{t.detalle}</p>
                  {/* En el móvil, las dos primeras llevan su acción debajo (34 px), con
                      «Posponer» y «Hecho»; el resto se abre tocando la fila. */}
                  {i < 2 && (
                    <div className="mt-2.5 flex items-center gap-1.5 lg:hidden">
                      <Button type="button" variant={i === 0 ? 'default' : 'outline'} className="h-[34px]" onClick={(e) => { e.stopPropagation(); hacer(); }}>
                        {texto}
                      </Button>
                      {(t.pasoId ? trabaja : true) && (<>
                        <Button type="button" variant="ghost" className="h-[34px] w-[34px] px-0" title="Posponer a mañana" aria-label={`Posponer a mañana: ${t.nombre}`} onClick={(e) => { e.stopPropagation(); apartar(t, 'pospuestas'); }}>
                          <Clock size={18} aria-hidden="true" />
                        </Button>
                        <Button type="button" variant="ghost" className="h-[34px] w-[34px] px-0" title="Hecho" aria-label={`Hecho: ${t.nombre}`} onClick={(e) => { e.stopPropagation(); apartar(t, 'hechas'); }}>
                          <Check size={18} aria-hidden="true" />
                        </Button>
                      </>)}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5 max-lg:hidden">
                  {/* Un solo botón azul por zona: el de la fila elegida. */}
                  <Button type="button" size="sm" variant={esLaElegida ? 'default' : 'outline'} onClick={(e) => { e.stopPropagation(); hacer(); }}>
                    {texto}
                  </Button>
                  {esLaElegida && (t.pasoId ? trabaja : true) && (<>
                    <Button type="button" size="sm" variant="ghost" className="w-7 px-0" title="Posponer a mañana" aria-label={`Posponer a mañana: ${t.nombre}`} onClick={(e) => { e.stopPropagation(); apartar(t, 'pospuestas'); }}>
                      <Clock size={16} aria-hidden="true" />
                    </Button>
                    <Button type="button" size="sm" variant="ghost" className="w-7 px-0" title="Hecho" aria-label={`Hecho: ${t.nombre}`} onClick={(e) => { e.stopPropagation(); apartar(t, 'hechas'); }}>
                      <Check size={16} aria-hidden="true" />
                    </Button>
                  </>)}
                  <span className="w-[62px] text-right text-xs tabular-nums text-tenue">{t.cuando}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {quedan > 0 && (
        <p className="px-4 py-3.5 text-[13px] text-tenue lg:px-6">
          {quedan} más · <Link to="/leads/cola" className="text-primary hover:underline">Ver todas</Link>
        </p>
      )}
      {linkPara && (
        <CrearLinkAsistente
          leadId={linkPara.leadId}
          conversionId={linkPara.conversionId}
          onClose={() => setLinkPara(null)}
          onCreado={(l) => window.dispatchEvent(new CustomEvent('links-pago:creado', { detail: l }))}
        />
      )}
      </section>)}
      {children}
      </div>
      {lado}
      </div>
    </div>
  );
}
