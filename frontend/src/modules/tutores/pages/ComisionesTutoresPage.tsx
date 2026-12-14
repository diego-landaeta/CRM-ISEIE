import { useCallback, useEffect, useMemo, useState } from 'react';
import { Coins, ArrowsClockwise, Warning, Info, CheckCircle, ArrowCounterClockwise, CaretRight, Envelope, Bank, Copy, PaperPlaneTilt } from '@phosphor-icons/react';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import Entregables from '../components/Entregables';
import LoQueFactura from '../components/LoQueFactura';
import AvisarTutorDialog, { avisadoEnLaFila, cuandoFue } from '../components/AvisarTutorDialog';
import { useProyectosDelAmbito } from '@/shared/hooks/useAmbito';
import usePermission from '@/shared/hooks/usePermission';
// El recorrido guiado de la pantalla (CRM-ISEIE#619, gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import {
  tutoresApi,
  type ComisionReal, type ResumenComision, type AjustesTutores, type PagoSinFormacion,
} from '../api/tutores.api';

// Lo que hay que pagarle a cada tutor este mes, y el botón de darlo por pagado.
//
// Esto YA es dinero: cada línea es una comisión escrita en la base, atada a un
// cobro concreto. No se recalcula sola cambiando un porcentaje — lo devengado,
// devengado está.
//
// Se paga POR PERSONA y no por curso: al final es una transferencia por tutor,
// aunque dé cuatro formaciones. Por eso la fila principal es el tutor y el
// desglose por curso vive dentro.

const euros = (n: number | string) =>
  Number(n || 0).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';

const soloFecha = (f: string | null) => (f ? String(f).slice(0, 10) : null);

const ETIQUETA_ESTADO: Record<string, string> = {
  pendiente: 'Pendiente',
  notificada: 'Notificada',
  falta_factura: 'Falta factura',
  pagada: 'Pagada',
  revertida: 'Revertida',
};


function mesActual() {
  const h = new Date();
  return `${h.getFullYear()}-${String(h.getMonth() + 1).padStart(2, '0')}`;
}

function mesLegible(p: string) {
  const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const [a, m] = p.split('-');
  return `${meses[Number(m) - 1] || m} de ${a}`;
}

export default function ComisionesTutoresPage() {
  const { user } = useAuth() as { user: { role?: string; gestor_colaboraciones?: boolean } | null };
  const { activeProject, activeIssuer, activeIssuerId } = useProjectContext() as {
    activeProject: { id: number; nombre?: string } | null;
    activeIssuer: { id?: number; nombre?: string } | null;
    activeIssuerId: number | null;
  };
  // Los campus de la empresa elegida. Aqui no hay sociedades en el selector
  // --un solo proyecto--, asi que no llega a aparecer; va igual para que los dos
  // CRM lleven el mismo codigo.
  const campus = useProyectosDelAmbito<{ id: number; nombre: string }>();
  const [soloCampus, setSoloCampus] = useState<number | null>(null);
  useEffect(() => { setSoloCampus(null); }, [activeIssuerId, activeProject?.id]);
  const esAdmin = ['admin', 'superadmin'].includes(user?.role || '');
  // «Gestionar colaboraciones» del catálogo (#423; antes, admin o la casilla).
  const { can } = usePermission();
  const puede = can('tutores.gestionar');
  const elegido = activeProject?.id && activeProject.id !== -1 ? activeProject.id : null;
  const projectId = elegido ?? soloCampus;
  const issuerId = !projectId ? activeIssuerId : null;

  const [periodo, setPeriodo] = useState(mesActual());
  const [resumen, setResumen] = useState<ResumenComision[]>([]);
  // Con el mes vacío, el último que sí tiene comisiones (CRM#1269: el mes actual suele
  // salir vacío y no se sabía adónde ir). null: no hay ninguno o el mes no está vacío.
  const [ultimoConComisiones, setUltimoConComisiones] = useState<string | null>(null);
  const [lineas, setLineas] = useState<ComisionReal[]>([]);
  const [sinFormacion, setSinFormacion] = useState<PagoSinFormacion[]>([]);
  const [ajustes, setAjustes] = useState<AjustesTutores | null>(null);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [trabajando, setTrabajando] = useState(false);
  const [cambiando, setCambiando] = useState<number | null>(null);
  // «Avisar al tutor»: la fila de la que se abre el diálogo (CRM#165 / CRM-ISEIE#188).
  const [avisando, setAvisando] = useState<ResumenComision | null>(null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const finDeMes = new Date(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)), 0)
        .toISOString().slice(0, 10);
      const [r, l, a, sf] = await Promise.all([
        tutoresApi.resumenComisiones({ periodo, projectId, issuerId }),
        tutoresApi.comisiones({ periodo, projectId, issuerId }),
        // Los ajustes son de quien gestiona tutores; sin eso, 403 (#631).
        puede ? tutoresApi.ajustes() : Promise.resolve({ success: false, data: null }),
        tutoresApi.pagosSinFormacion(`${periodo}-01`, finDeMes, projectId, issuerId),
      ]);
      setResumen(r.success ? (r.data || []) : []);
      setUltimoConComisiones(null);
      if (r.success && !(r.data || []).length) {
        // Sin mes, el resumen trae todos los meses del mismo ámbito: el mayor es el último.
        const todos = await tutoresApi.resumenComisiones({ projectId, issuerId }).catch(() => null);
        const meses: string[] = ((todos?.data || []) as ResumenComision[]).map((x) => x.periodo);
        const ultimo = meses.length ? meses.reduce((m, p) => (p > m ? p : m)) : null;
        setUltimoConComisiones(ultimo && ultimo !== periodo ? ultimo : null);
      }
      setLineas(l.success ? (l.data || []) : []);
      setAjustes(a.success ? a.data : null);
      setSinFormacion(sf.success ? (sf.data || []) : []);
    } finally { setCargando(false); }
  }, [periodo, projectId, issuerId, puede]);

  useEffect(() => { if (puede) cargar(); }, [cargar, puede]);

  const total = useMemo(() => ({
    pendiente: resumen.reduce((s, r) => s + Number(r.pendiente), 0),
    pagada: resumen.reduce((s, r) => s + Number(r.pagada), 0),
    base: resumen.reduce((s, r) => s + Number(r.base), 0),
    sinAtribuir: sinFormacion.reduce((s, p) => s + Number(p.importe), 0),
  }), [resumen, sinFormacion]);

  async function calcular() {
    setTrabajando(true);
    try {
      const finDeMes = new Date(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)), 0)
        .toISOString().slice(0, 10);
      const r = await tutoresApi.calcularComisiones({
        desde: `${periodo}-01`, hasta: finDeMes, projectId,
        projectIds: !projectId && activeIssuerId ? campus.map((c) => c.id) : null,
      });
      if (!r.success) throw new Error(r.error || 'no se pudo');
      toast({
        title: r.data!.creadas > 0 ? `${r.data!.creadas} comisiones nuevas` : 'Nada nuevo que calcular',
        description: r.data!.creadas > 0
          ? `${euros(r.data!.importe)} para ${r.data!.tutores} ${r.data!.tutores === 1 ? 'tutor' : 'tutores'}.`
          : 'Todos los cobros de este mes ya tenían su comisión.',
      });
      cargar();
    } catch (e) {
      toast({ title: 'No se ha podido calcular', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally { setTrabajando(false); }
  }

  async function pagar(r: ResumenComision) {
    setTrabajando(true);
    try {
      const res = await tutoresApi.liquidar({ periodo: r.periodo, tutorId: r.tutor_id });
      if (!res.success) throw new Error(res.error || 'no se pudo');
      toast({
        title: `${r.tutor}: ${euros(res.data!.importe)} marcados como pagados`,
        description: `${res.data!.liquidadas} ${res.data!.liquidadas === 1 ? 'línea' : 'líneas'} de ${mesLegible(r.periodo)}.`,
      });
      cargar();
    } catch (e) {
      toast({ title: 'No se ha podido marcar', description: e instanceof Error ? e.message : '', variant: 'destructive' });
    } finally { setTrabajando(false); }
  }

  /** Pendiente ⇄ Notificada ⇄ Falta factura. Nada mas: pagar y revertir van por
   *  su lado porque mueven dinero y dejan rastro de quien y cuando. */
  async function cambiarEstado(c: ComisionReal, estado: string) {
    setCambiando(c.id);
    try {
      const r = await tutoresApi.cambiarEstadoComision(c.id, estado);
      if (!r?.success) throw new Error('no');
      toast({ title: `Marcada como ${(ETIQUETA_ESTADO[estado] || estado).toLowerCase()}` });
      await cargar();
    } catch (err) {
      toast({
        title: 'No se ha podido cambiar',
        description: (err as { message?: string })?.message || 'Vuelve a intentarlo.',
        variant: 'destructive',
      });
    } finally { setCambiando(null); }
  }

  async function revertir(c: ComisionReal) {
    const motivo = window.prompt('¿Por qué se revierte? Queda escrito con tu nombre.');
    if (motivo === null) return;
    const r = await tutoresApi.revertirComision(c.id, motivo);
    if (r.success) { toast({ title: 'Comisión revertida' }); cargar(); }
    else toast({ title: 'No se ha podido revertir', description: r.error || '', variant: 'destructive' });
  }

  // Copiar el IBAN sin abrir nada. Se avisa de que se copio: si no, nadie sabe
  // si el clic hizo algo y acaba copiandolo a mano igualmente.
  async function copiarIban(iban: string) {
    try {
      await navigator.clipboard.writeText(iban);
      toast({ title: 'IBAN copiado', description: iban });
    } catch {
      toast({ title: 'No se pudo copiar', description: iban, variant: 'destructive' });
    }
  }

  if (!puede) {
    return (
      <Pantalla>
        <p className="px-4 py-10 text-center text-[13px] text-muted-foreground lg:px-6">
          Esta pantalla es para administradores y gestores de colaboraciones.
        </p>
      </Pantalla>
    );
  }

  const campo = 'h-8 rounded-[7px] border border-border bg-card px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40';

  return (
    /* Margen de scroll en lo que señala el recorrido (#619): la barra fija de
       arriba no tapa el principio al subir hasta ello. En el móvil la cabecera
       de esta pantalla ocupa cuatro filas (la barra mide más de 300 px).
       Rediseño CRM#1441: de borde a borde, sin tarjetas. */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-96">
      <PageHeader
        title="Comisiones de tutores"
        subtitle={projectId
          ? `${mesLegible(periodo)} · ${elegido ? (activeProject?.nombre || 'este proyecto') : (campus.find((c) => c.id === projectId)?.nombre || 'este campus')}`
          : activeIssuer
          ? `${mesLegible(periodo)} · los ${campus.length} campus de ${activeIssuer.nombre}`
          : `${mesLegible(periodo)} · todos los proyectos`}
        actions={(
          <>
            <VerRecorrido id="comisiones-tutores" listo={!cargando} />
            <Button data-recorrido="comtutores-calcular" onClick={calcular} disabled={trabajando}>
              <ArrowsClockwise size={14} weight="bold" aria-hidden="true" />
              {trabajando ? 'Calculando…' : 'Calcular'}
            </Button>
          </>
        )}
      />

      {/* El campus y el mes, en la pantalla y no en la cabecera (#1390): con
          ellos arriba no cabía el título. Es lo que señala el paso «El mes». */}
      <div data-recorrido="comtutores-periodo" role="group" aria-label="Periodo" className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        {/* El campus, dentro de la empresa. Sin esto habia que cambiar el
            selector de arriba para mirar uno solo. */}
        {activeIssuer && !elegido && campus.length > 1 && (
          <select
            value={soloCampus ?? ''}
            onChange={(e) => setSoloCampus(e.target.value ? Number(e.target.value) : null)}
            aria-label="Filtrar por campus"
            className={campo}>
            <option value="">Todos los campus</option>
            {campus.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        )}
        <label className="inline-flex items-center gap-2 text-[13px]">
          <span className="text-muted-foreground">Mes</span>
          <input type="month" value={periodo} onChange={(e) => setPeriodo(e.target.value)}
            aria-label="Mes"
            className={campo} />
        </label>
      </div>

      <div data-recorrido="comtutores-tarjetas">
        <FranjaCifras etiqueta="Las comisiones del mes">
          <CifraFranja titulo="Por pagar" cifra={euros(total.pendiente)} />
          <CifraFranja titulo="Ya pagado este mes" cifra={euros(total.pagada)} />
          <CifraFranja titulo="Cobrado de sus formaciones" cifra={euros(total.base)} />
        </FranjaCifras>
      </div>

      {ajustes && (
        <p className="flex items-start gap-2 border-b border-border/60 px-4 py-2 text-[13px] text-muted-foreground lg:px-6">
          <Info size={16} weight="fill" className="mt-0.5 shrink-0 text-tenue" />
          <span>
            Se paga un porcentaje de lo <strong className="text-foreground">cobrado de verdad</strong>, nunca
            de lo vendido. No se genera nada anterior al{' '}
            <strong className="text-foreground tabular-nums">{soloFecha(String(ajustes.aplica_desde))}</strong>,
            ni anterior a la fecha de inicio de cada tutor.
          </span>
        </p>
      )}

      {/* El dinero que no se puede atribuir. Se enseña a proposito: esconderlo
          haria parecer cuadrado un mes que no lo esta. */}
      {sinFormacion.length > 0 && (
        <div data-recorrido="comtutores-sin-formacion" className="border-b border-border bg-warning-soft px-4 py-2.5 text-warning-soft-foreground lg:px-6">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold">
            <Warning size={16} weight="fill" />
            {euros(total.sinAtribuir)} cobrados sin saber de qué formación son
          </p>
          <p className="mt-0.5 max-w-4xl text-[12.5px] leading-relaxed">
            {sinFormacion.length} {sinFormacion.length === 1 ? 'cobro' : 'cobros'} de ventas que no están atadas
            al catálogo. Nadie cobra comisión por ellos. Se arregla eligiendo la formación en cada venta:
            {' '}{sinFormacion.slice(0, 3).map((p) => `#${p.venta} ${p.alumno}`).join(' · ')}
            {sinFormacion.length > 3 ? ` y ${sinFormacion.length - 3} más` : ''}.
          </p>
        </div>
      )}

      <Seccion
        data-recorrido="comtutores-lista"
        sinRelleno
        titulo={cargando ? 'cargando…' : `${resumen.length} ${resumen.length === 1 ? 'tutor' : 'tutores'} en ${mesLegible(periodo)}`}
        accion={<span className="text-base font-semibold tabular-nums">{euros(total.pendiente)}</span>}
      >
        {!cargando && resumen.length === 0 ? (
          <EmptyState icon={Coins} title={`Ninguna comisión en ${mesLegible(periodo)}`}
            description={`${ultimoConComisiones ? `La última es de ${mesLegible(ultimoConComisiones)}. ` : ''}Pulsa Calcular para crearlas a partir de los cobros. Si sigue vacío: o no hay tutores con formaciones, o sus fechas de inicio son posteriores, o los cobros no están atados al catálogo.`}
            action={ultimoConComisiones ? (
              <Button type="button" variant="outline" size="sm" onClick={() => setPeriodo(ultimoConComisiones)}>
                Ver {mesLegible(ultimoConComisiones)}
              </Button>
            ) : null} />
        ) : (
          <div>
            {resumen.map((r, i) => {
              const suyas = lineas.filter((l) => l.tutor_id === r.tutor_id);
              const desplegado = abierto === r.tutor_id;
              return (
                <div key={`${r.periodo}-${r.tutor_id}`} className="border-t border-border/60">
                  {/* La primera fila: el paso «Pagar y avisar» del recorrido (#619, #188). */}
                  <div data-recorrido={i === 0 ? 'comtutores-fila' : undefined} className="flex flex-wrap items-center gap-3 px-4 py-3 lg:px-6">
                    {/* El ancho minimo importa: con `min-w-0` este hueco se
                        encogia hasta nada en cuanto la fila llevaba una cosa
                        mas —el «avisado el ...» de quien ya tiene aviso— y el
                        nombre quedaba en «Sa...» con el resto partido en
                        vertical. Con un minimo, la fila prefiere partirse
                        (`flex-wrap`) antes que aplastar al tutor. */}
                    <button type="button" onClick={() => setAbierto(desplegado ? null : r.tutor_id)}
                      className="flex min-w-[13rem] flex-1 items-center gap-2 text-left">
                      <CaretRight size={14} weight="bold"
                        className={`shrink-0 text-tenue transition-transform ${desplegado ? 'rotate-90' : ''}`} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{r.tutor}</span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {r.lineas} {r.lineas === 1 ? 'cobro' : 'cobros'} · base {euros(r.base)}
                          {Number(r.pagada) > 0 && ` · ${euros(r.pagada)} ya pagados`}
                          {Number(r.revertida) > 0 && ` · ${euros(r.revertida)} revertidos`}
                        </span>
                      </span>
                    </button>

                    {/* El correo y la cuenta, en su propio hueco de la fila.
                        Van FUERA del boton que despliega: dentro, copiar el IBAN
                        abriria y cerraria el detalle de paso. */}
                    <span className="hidden min-w-0 basis-64 items-center gap-1.5 text-xs text-muted-foreground md:flex">
                      {r.tutor_email
                        ? <>
                            <Envelope size={13} weight="bold" className="shrink-0 text-tenue" />
                            <span className="truncate" title={r.tutor_email}>{r.tutor_email}</span>
                          </>
                        : <span className="italic text-tenue">sin correo</span>}
                    </span>

                    <span className="hidden min-w-0 basis-56 items-center gap-1.5 text-xs text-muted-foreground md:flex">
                      {r.tutor_iban
                        ? <button type="button" title="Copiar el IBAN"
                            onClick={(e) => { e.stopPropagation(); copiarIban(r.tutor_iban!); }}
                            className="inline-flex min-w-0 items-center gap-1.5 hover:text-foreground">
                            <Bank size={13} weight="bold" className="shrink-0 text-tenue" />
                            <span className="truncate font-mono tabular-nums">{r.tutor_iban}</span>
                            <Copy size={11} weight="bold" className="shrink-0 text-tenue" />
                          </button>
                        : <span className="italic text-tenue">sin IBAN</span>}
                    </span>

                    <span className="shrink-0 text-[15px] font-semibold tabular-nums">{euros(r.pendiente)}</span>

                    {esAdmin && can('tutores.liquidar') && Number(r.pendiente) > 0 && (
                      <Button size="sm" disabled={trabajando} onClick={() => pagar(r)}>
                        <CheckCircle size={14} weight="bold" aria-hidden="true" /> Marcar pagado
                      </Button>
                    )}
                    {/* «Avisar al tutor» (CRM#165 / CRM-ISEIE#188). Va junto a pagar
                        y no dentro del desplegable: es la otra cosa que se hace
                        con una fila. Lo que pide el servidor: `tutores.avisar` y
                        gestionar colaboraciones (`exigirGestion`), no liquidar. */}
                    {puede && can('tutores.avisar') && Number(r.pendiente) > 0 && (
                      <Button size="sm" variant="outline"
                        title={r.tutor_email ? `Escribir a ${r.tutor_email}` : 'Este tutor no tiene correo en su ficha'}
                        onClick={() => setAvisando(r)}>
                        <PaperPlaneTilt size={14} weight="bold" aria-hidden="true" />
                        Avisar al tutor
                      </Button>
                    )}

                    {/* Que ya se le avisó, quién y cuántas veces, al lado: no en el
                        estado del dinero, que sigue debiéndosele hasta que se pague. */}
                    {r.avisado_at && (
                      // «05/03/2026» en hora de Madrid, igual que el diálogo (con
                      // formatDateNumeric salía «5/3/2026»).
                      <span className="shrink-0 text-xs text-muted-foreground" title={`Avisado el ${cuandoFue(r.avisado_at)}`}>
                        {avisadoEnLaFila(r)}
                      </span>
                    )}
                    {Number(r.pendiente) === 0 && r.ultima_liquidacion && (
                      <span className="shrink-0 text-xs font-semibold text-success">
                        pagado el {soloFecha(r.ultima_liquidacion)}
                      </span>
                    )}
                  </div>

                  {desplegado && (
                    <div className="border-t border-border/60 bg-muted/20 pb-3">
                      <Tabla className="text-[12.5px]">
                        <thead>
                          <tr>
                            <Th>Cobro</Th>
                            <Th>Alumno</Th>
                            <Th>Formación</Th>
                            {!projectId && <Th>Proyecto</Th>}
                            <Th numero>Base</Th>
                            <Th numero>%</Th>
                            <Th numero>Comisión</Th>
                            {/* Lo que ha entregado de esa formacion. Diego lo
                                pidio justo aqui: es la fila donde se pulsa
                                «Marcar pagado». */}
                            <Th>Entregado</Th>
                            <Th>Estado</Th>
                            <Th><span className="sr-only">Revertir</span></Th>
                          </tr>
                        </thead>
                        <tbody>
                          {suyas.map((l) => (
                            <Fila key={l.id} className={l.estado === 'revertida' ? 'opacity-50 line-through' : ''}>
                              <Td className="tabular-nums">{soloFecha(l.fecha_cobro)}</Td>
                              <Td className="max-w-[10rem] truncate">{l.alumno}</Td>
                              <Td className="max-w-[16rem] truncate">{l.formacion}</Td>
                              {!projectId && <Td className="text-muted-foreground">{l.proyecto}</Td>}
                              <Td numero>{euros(l.base_calculo)}</Td>
                              <Td numero>{Number(l.pct)} %</Td>
                              <Td numero className="font-semibold">{euros(l.importe)}</Td>
                              <Td>
                                <Entregables valor={l} soloLectura />
                              </Td>
                              <Td>
                                {l.estado === 'pagada' ? (
                                  <span className="font-semibold text-success">
                                    pagada {soloFecha(l.fecha_liquidacion)}
                                  </span>
                                ) : l.estado === 'revertida' ? (
                                  <span className="text-muted-foreground">revertida</span>
                                ) : puede ? (
                                  // Los tres estados del seguimiento, editables aqui mismo.
                                  // Pagada y revertida NO estan en la lista: esas dos mueven
                                  // dinero y tienen su propio boton, con su rastro.
                                  <select
                                    value={l.estado}
                                    disabled={cambiando === l.id}
                                    onChange={(e) => cambiarEstado(l, e.target.value)}
                                    aria-label={`Estado de la comisión de ${l.alumno}`}
                                    className={`h-7 rounded-[7px] border border-border bg-card px-1.5 text-xs font-semibold
                                      focus:outline-none focus:ring-2 focus:ring-primary/40 disabled:opacity-50 ${
                                        l.estado === 'falta_factura'
                                          ? 'text-destructive'
                                          : l.estado === 'notificada'
                                            ? 'text-info'
                                            : 'text-warning'
                                      }`}
                                  >
                                    <option value="pendiente">Pendiente</option>
                                    <option value="notificada">Notificada</option>
                                    <option value="falta_factura">Falta factura</option>
                                  </select>
                                ) : (
                                  <span className="font-semibold text-warning">
                                    {ETIQUETA_ESTADO[l.estado] || l.estado}
                                  </span>
                                )}
                              </Td>
                              <Td className="pr-5 text-right">
                                {esAdmin && can('tutores.liquidar') && l.estado !== 'revertida' && (
                                  <button type="button" onClick={() => revertir(l)}
                                    title="Revertir esta comisión"
                                    className="text-tenue hover:text-destructive">
                                    <ArrowCounterClockwise size={13} weight="bold" />
                                  </button>
                                )}
                              </Td>
                            </Fila>
                          ))}
                        </tbody>
                      </Tabla>

                      {/* Lo que el profesional tiene que facturar. El mismo
                          cuadro lo ve el tutor en «Mis cursos». */}
                      <LoQueFactura
                        className="mx-4 mt-3 lg:mx-6"
                        base={suyas
                          .filter((x) => x.estado !== 'revertida' && x.estado !== 'pagada')
                          .reduce((a, x) => a + Number(x.importe), 0)}
                        // Con el mes ya pagado dice «Todo pagado», en vez de
                        // quedarse en blanco y parecer un fallo (Diego, 13/10).
                        comisiones={suyas}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Seccion>

      {/* La vista previa y el envío (CRM#165 / CRM-ISEIE#188): primero se ve el
          correo tal cual sale, y si ya se le mandó el de ese mes, se dice. */}
      {avisando && (
        <AvisarTutorDialog
          tutorId={avisando.tutor_id}
          periodo={avisando.periodo}
          ambito={{ projectId, issuerId }}
          onClose={() => setAvisando(null)}
          onEnviado={() => { setAvisando(null); cargar(); }}
        />
      )}
    </Pantalla>
  );
}
