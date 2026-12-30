import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ArrowClockwise, ClockCounterClockwise, FileText, FileZip, LockKey, PencilSimple, Plus,
  UserMinus, UserPlus, UsersThree,
} from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import Select from '@/shared/components/ui/Select';
import { inputClass } from '@/shared/lib/ui';
import {
  AREAS, AREA_ES, ESTADO, FORMA_PAGO_ES, QUIEN_FILTRO, euros, filtroDeQuien, quienDeLaDireccion, diaDelPago, diaMes, empresaCorta, facturasColaboradorApi, fechaHora, mesEscrito, primeraMayuscula,
  type Area, type Colaborador, type EmpresaDelGrupo, type EstadoFactura, type FacturaDelMes, type Mes, type QuienFactura,
  type RedactoraSinFicha,
  urlDelArchivo,
} from '../api/facturasColaborador.api';
import {
  AltaDialog, AnularDialog, BajaDialog, ColaboradorDialog, DeshacerPagoDialog, PagarDialog, RegistroDialog, esMes,
} from '../components/DialogosFacturas';
import ListaDeFacturas, { CostePorCampus } from '../components/ListaDeFacturas';
import EtiquetaDelPdf, { EtiquetaVendedora } from '../components/EtiquetaDelPdf';
import ConfirmacionDelPago from '../components/ConfirmacionDelPago';
import EnvioDelMes from '../components/EnvioDelMes';
import LeyendaFacturas, { ACCION } from '../components/LeyendaFacturas';
// El recorrido guiado de la pantalla (#611): solo con el botón (#681).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { APILADA, MOVIL } from '@/modules/accounting/lib/tablaMovil';
import Persona from '@/shared/components/ui/Persona';

/**
 * Finanzas › Facturas de colaboradores (#202).
 *
 * «Del mes»: todos los colaboradores del mes, hayan mandado o no, con quién
 * falta y lo recibido frente a lo acordado. «Colaboradores»: la lista que
 * decide a quién le llega el enlace. Las maquetas son las de la «Definición
 * acordada · Diego, 01/10». Enviadas, Por pagar, Pagadas, Historial y el ZIP
 * llegan con la segunda parte.
 *
 * El admin ve lo de las empresas de sus campus; el super admin, todo. Lo
 * decide el servidor: aquí solo se pinta lo que llega.
 *
 * Va por EMPRESA, no por campus (Diego, 10/10). En MultiCRM sigue a la empresa
 * de la cabecera. ISEIE no tiene selector de empresa en la cabecera, y el campus
 * activo siempre está puesto: seguirlo dejaría a cada uno atado a la empresa de
 * su campus. Así que aquí se abre con todas las empresas que ve cada uno (las
 * de sus campus, `projects.sociedad_emisora_id` → `invoice_issuers`; lo decide
 * el servidor) y se elige la empresa en la propia pantalla, en el desplegable
 * «Empresa» de «Del mes» y de las pestañas de facturas.
 *
 * Los tokens de texto de MultiCRM que ISEIE no tiene van escritos enteros
 * (como en BloquePlegable.tsx): `text-tabla` es 11px, seminegrita y espaciada;
 * `text-secundario`, text-xs; `text-seccion`, text-base.
 */

/**
 * La empresa de la cabecera, o null: todas las que ve cada uno. Si algún día
 * ISEIE pone la empresa en la cabecera (`activeIssuerId`, como MultiCRM), se
 * sigue sola. Con el campus no: son por empresa.
 */
function useEmpresaDeLaCabecera(): number | null {
  const { activeIssuerId } = useProjectContext() as { activeIssuerId?: number | null };
  return activeIssuerId ? Number(activeIssuerId) : null;
}

/**
 * El mes que se abre: el último preparado. El último día del mes ya es ese mes
 * (se prepara a las 10:00); los demás días, el anterior. En hora local: con
 * `toISOString` (UTC), de 00:00 a 02:00 en Madrid salía un mes menos.
 */
const mesPorDefecto = () => {
  const hoy = new Date();
  const ultimoDia = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 0).getDate();
  const d = hoy.getDate() === ultimoDia ? hoy : new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const errorDe = (err: any) => err?.data?.error || err?.message || 'Inténtalo de nuevo';

/**
 * El filtro «Vendedoras / Colaboradores» (CRM#710) y, de los colaboradores, su
 * equipo: desarrollo o tutoras redactoras (CRM-ISEIE#687). En la dirección (`?tipo=`):
 * vale para todas las pestañas.
 */
function useQuienDeLaDireccion(): [QuienFactura, (v: QuienFactura) => void] {
  const [params, setParams] = useSearchParams();
  const quien = quienDeLaDireccion(params.get('tipo'));
  const poner = (t: QuienFactura) => {
    const n = new URLSearchParams(params);
    if (t) n.set('tipo', t); else n.delete('tipo');
    setParams(n, { replace: true });
  };
  return [quien, poner];
}

function Pildora({ estado }: { estado: EstadoFactura }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${ESTADO[estado].clase}`}>{ESTADO[estado].rotulo}</span>;
}

export default function FacturasColaboradoresPage() {
  const [params, setParams] = useSearchParams();
  const [empresas, setEmpresas] = useState<EmpresaDelGrupo[]>([]);
  // Lo decide el servidor (403); aquí solo se evita enseñar una pantalla vacía
  // como si no hubiera facturas a quien no tiene permiso para verlas.
  const { can } = usePermission();
  const veElMes = can('facturas_colaborador.ver_todas');
  const gestiona = can('facturas_colaborador.gestionar');
  // «Del mes · Enviadas · Por pagar · Pagadas · Historial» (segunda parte) y la lista de colaboradores.
  const DE_FACTURAS = ['enviadas', 'por_validar', 'por_pagar', 'pagadas', 'historial'] as const;
  type Vista = 'mes' | 'envio' | 'colaboradores' | typeof DE_FACTURAS[number];
  const enLaDireccion = params.get('vista');
  const pedida: Vista = enLaDireccion === 'colaboradores' || enLaDireccion === 'envio' || (DE_FACTURAS as readonly string[]).includes(enLaDireccion ?? '')
    ? enLaDireccion as Vista : 'mes';
  // «Envío» y «Colaboradores» son de quien gestiona; las demás, de quien ve las facturas.
  const deGestion = pedida === 'colaboradores' || pedida === 'envio';
  const vista: Vista = !deGestion && !veElMes ? 'colaboradores' : deGestion && !gestiona ? 'mes' : pedida;
  const empresa = useEmpresaDeLaCabecera();
  const [quien, setQuien] = useQuienDeLaDireccion();

  useEffect(() => {
    if (!veElMes && !gestiona) return;
    facturasColaboradorApi.empresas().then((r) => setEmpresas(r.data)).catch(() => setEmpresas([]));
  }, [veElMes, gestiona]);

  const cambiar = (v: Vista) => {
    const n = new URLSearchParams(params);
    if (v === 'mes') n.delete('vista'); else n.set('vista', v);
    setParams(n, { replace: true });
  };

  const cabecera = <PageHeader title="Facturas de colaboradores" subtitle="Colaboradores y vendedoras suben su factura del mes por un enlace personal, una por empresa y mes"
    actions={vista === 'envio' ? <VerRecorrido id="envio-enlaces" /> : <VerRecorrido id="facturas-colaboradores" />} />;
  if (!veElMes && !gestiona) {
    return (
      <Pantalla>
        {cabecera}
        <EmptyState icon={LockKey} title="No tienes acceso a las facturas de colaboradores"
          description="Las ve administración. Si crees que deberías verlas, pídelo a un administrador." />
      </Pantalla>
    );
  }

  const pestanas = ([
    ['mes', 'Del mes', veElMes], ['envio', 'Envío de enlaces', gestiona], ['enviadas', 'Enviadas', veElMes], ['por_validar', 'Por validar', veElMes], ['por_pagar', 'Por pagar', veElMes],
    ['pagadas', 'Pagadas', veElMes], ['historial', 'Historial', veElMes], ['colaboradores', 'Colaboradores', gestiona],
  ] as const).filter(([, , puede]) => puede);

  // Quién factura: el mismo filtro en todas las pestañas, el último de su fila.
  const filtroQuien = (
    <div data-recorrido="facturas-colab-tipo" className="w-44 flex-none">
      <Select<QuienFactura> value={quien} onChange={setQuien} ariaLabel="Quién factura" options={QUIEN_FILTRO} />
    </div>
  );

  return (
    // El margen de scroll de lo que señala el recorrido: que la barra fija no lo tape.
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      {cabecera}
      {/* La misma medida que `Pestanas`: una tira, que en el móvil se desliza. */}
      <div data-recorrido="facturas-colab-pestanas" className="flex gap-0.5 overflow-x-auto overflow-y-hidden border-b border-border bg-card px-1.5 sin-barra lg:px-3.5">
        {pestanas.map(([clave, rotulo]) => (
          <button key={clave} type="button" aria-pressed={vista === clave} onClick={() => cambiar(clave)}
            data-recorrido={clave === 'por_validar' ? 'facturas-colab-por-validar' : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-2.5 py-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
              vista === clave ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}>
            {rotulo}
          </button>
        ))}
      </div>
      {vista === 'mes' ? <DelMes empresas={empresas} empresa={empresa} quien={quien} filtroQuien={filtroQuien} />
        : vista === 'envio' ? <EnvioDelMes empresa={empresa} />
        : vista === 'colaboradores' ? <Colaboradores empresas={empresas} empresa={empresa} quien={quien} filtroQuien={filtroQuien} />
          : <ListaDeFacturas key={vista} vista={vista} empresas={empresas} empresa={empresa} quien={quien} filtroQuien={filtroQuien} />}
    </Pantalla>
  );
}

/* ─────────────────────────── Del mes ─────────────────────────── */

function DelMes({ empresas, empresa, quien, filtroQuien }: { empresas: EmpresaDelGrupo[]; empresa: number | null; quien: QuienFactura; filtroQuien: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const periodo = params.get('periodo') || mesPorDefecto();
  // Con una empresa en la cabecera, esa: el desplegable no le lleva la contraria.
  const [elegida, setIssuerId] = useState('');
  const issuerId = empresa ? String(empresa) : elegida;
  const [estado, setEstado] = useState<'' | EstadoFactura>('');
  const [area, setArea] = useState<'' | Area>('');
  const [datos, setDatos] = useState<Mes | null>(null);
  const [cargando, setCargando] = useState(true);
  const [anular, setAnular] = useState<FacturaDelMes | null>(null);
  const [registro, setRegistro] = useState<FacturaDelMes | null>(null);
  const [pagar, setPagar] = useState<FacturaDelMes | null>(null);
  const [deshacer, setDeshacer] = useState<FacturaDelMes | null>(null);
  const { can } = usePermission();
  const puedeAnular = can('facturas_colaborador.anular');
  // «Marcar pagada»: solo un admin (segunda parte).
  const puedePagar = can('facturas_colaborador.pagar');
  const puedeReenviar = can('facturas_colaborador.gestionar');
  // «Validar» (CRM#710): la empresa la da por buena antes de pagarla.
  const puedeValidar = can('facturas_colaborador.validar');
  const [validando, setValidando] = useState<number | null>(null);
  // La fila que se está reenviando: un segundo clic mandaba otro correo y el
  // enlace del primero ya no valía.
  const [reenviando, setReenviando] = useState<number | null>(null);

  // Cuántas veces se ha cargado el mes: el coste por campus se vuelve a pedir con cada una.
  const [vueltas, setVueltas] = useState(0);
  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await facturasColaboradorApi.mes({
        periodo, issuerId: issuerId ? Number(issuerId) : undefined, estado: estado || undefined, area: area || undefined, ...filtroDeQuien(quien),
      });
      setDatos(r.data);
      setVueltas((v) => v + 1);
    } catch (err) {
      toast({ title: 'No se pudo cargar el mes', description: errorDe(err), variant: 'destructive' });
    } finally { setCargando(false); }
  }, [periodo, issuerId, estado, area, quien]);

  useEffect(() => { void cargar(); }, [cargar]);

  const ponerPeriodo = (v: string) => {
    const n = new URLSearchParams(params);
    n.set('periodo', v);
    setParams(n, { replace: true });
  };

  async function verArchivo(f: FacturaDelMes) {
    try {
      const r = await facturasColaboradorApi.archivo(f.id);
      window.open(urlDelArchivo(r.data.url), '_blank', 'noopener');
    } catch (err) {
      toast({ title: 'No se pudo abrir el archivo', description: errorDe(err), variant: 'destructive' });
    }
  }

  // El ZIP del mes es de una empresa («facturas-colaboradores_2026-09_CEDIA.zip»).
  const [bajando, setBajando] = useState(false);
  async function bajarZip() {
    // Con una empresa en la cabecera, el ZIP es de esa (y el botón ya está activo).
    const deLaEmpresa = empresas.find((e) => String(e.id) === issuerId);
    if (!deLaEmpresa || bajando) return;
    setBajando(true);
    try {
      await facturasColaboradorApi.bajarZip(periodo, deLaEmpresa.id, deLaEmpresa.razon_social);
    } catch (err) {
      toast({ title: 'No se pudo descargar el ZIP', description: errorDe(err), variant: 'destructive' });
    } finally { setBajando(false); }
  }

  async function verJustificante(f: FacturaDelMes) {
    try {
      const r = await facturasColaboradorApi.justificante(f.id);
      window.open(urlDelArchivo(r.data.url), '_blank', 'noopener');
    } catch (err) {
      toast({ title: 'No se pudo abrir el justificante', description: errorDe(err), variant: 'destructive' });
    }
  }

  async function validar(f: FacturaDelMes) {
    if (validando) return;
    setValidando(f.id);
    try {
      await facturasColaboradorApi.validar(f.id);
      toast({ title: 'Factura validada', description: `${f.colaborador_nombre}: ya se puede pagar.` });
      void cargar();
    } catch (err) {
      toast({ title: 'No se pudo validar', description: errorDe(err), variant: 'destructive' });
    } finally {
      setValidando(null);
    }
  }

  async function reenviar(f: FacturaDelMes) {
    if (reenviando) return;
    setReenviando(f.id);
    try {
      await facturasColaboradorApi.reenviar(f.id);
      toast({ title: 'Enlace nuevo', description: `Para ${f.colaborador_nombre}. El anterior deja de valer.` });
      void cargar();
    } catch (err) {
      toast({ title: 'No se pudo reenviar', description: errorDe(err), variant: 'destructive' });
    } finally {
      setReenviando(null);
    }
  }

  const cargarRegistro = useCallback(
    () => facturasColaboradorApi.registroDeLaFactura(registro!.id).then((r) => r.data),
    [registro],
  );
  const cargarDesglose = useCallback(
    () => facturasColaboradorApi.desgloseDeLaFactura(registro!.id).then((r) => r.data),
    [registro],
  );

  const r = datos?.resumen;
  return (
    <div>
      <FilaFiltros etiqueta="Filtros del mes">
        <div className="w-[10.5rem] flex-none">
          <input type="month" aria-label="Mes" value={periodo} onChange={(e) => esMes(e.target.value) && ponerPeriodo(e.target.value)} className={inputClass} />
        </div>
        {!empresa && (
          <div className="w-40 flex-none">
            <Select<string> value={issuerId} onChange={setIssuerId} ariaLabel="Empresa"
              options={[{ value: '', label: 'Todas las empresas' }, ...empresas.map((e) => ({ value: String(e.id), label: e.razon_social }))]} />
          </div>
        )}
        <div className="w-36 flex-none">
          <Select<'' | Area> value={area} onChange={setArea} ariaLabel="Área"
            options={[{ value: '', label: 'Todas las áreas' }, ...AREAS.map((a) => ({ value: a, label: AREA_ES[a] }))]} />
        </div>
        <div className="w-40 flex-none">
          <Select<'' | EstadoFactura> value={estado} onChange={setEstado} ariaLabel="Estado"
            options={[{ value: '', label: 'Todos los estados' }, ...(Object.keys(ESTADO) as EstadoFactura[]).map((e) => ({ value: e, label: ESTADO[e].rotulo }))]} />
        </div>
        {filtroQuien}
        <Button variant="outline" size="sm" className="sm:ml-auto" onClick={bajarZip} disabled={!issuerId || bajando}
          aria-label="Descargar el ZIP del mes"
          title={issuerId ? 'Descargar el ZIP: las facturas recibidas del mes y un Excel con el resumen, para la gestoría' : 'Elige una empresa: el ZIP es de una empresa y un mes'}>
          <FileZip size={13} className="mr-1.5" /> {bajando ? 'Preparando…' : 'ZIP'}
        </Button>
        <Button variant="ghost" size="sm" className="px-2" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar">
          <ArrowClockwise size={15} className={cargando ? 'animate-spin' : undefined} />
        </Button>
      </FilaFiltros>

      <div data-recorrido="facturas-colab-mes" className="border-b border-border bg-card">
        {datos && r && (
          <FranjaCifras etiqueta={`Facturas de ${datos.mes}`}>
            <CifraFranja titulo={primeraMayuscula(datos.mes.replace(' de ', ' '))} cifra={`${r.recibidas} de ${r.total}`} detalle="Recibidas"
              tono={r.total > 0 && r.recibidas === r.total ? 'bien' : 'neutro'} />
            {/* Cada moneda por su lado: «356,03 US$ y 600,00 €». */}
            <CifraFranja titulo="Importe recibido"
              cifra={r.por_moneda?.length ? r.por_moneda.map((s) => euros(s.importe_recibido, s.moneda)).join(' y ') : euros(r.importe_recibido || 0)} />
            <CifraFranja titulo="Acordado"
              cifra={r.por_moneda?.length ? r.por_moneda.map((s) => euros(s.importe_acordado, s.moneda)).join(' y ') : euros(r.importe_acordado || 0)} />
          </FranjaCifras>
        )}
        {!datos || datos.facturas.length === 0 ? (
          // Con un filtro de área o de estado, lo que no hay es eso, no el mes entero.
          (estado || area) ? (
            <EmptyState icon={FileText} title={cargando ? 'Cargando…' : 'No hay facturas con estos filtros'}
              description={cargando ? undefined : 'Prueba con otra área u otro estado.'} />
          ) : (
            <EmptyState icon={FileText} title={cargando ? 'Cargando…' : 'Nada en este mes'}
              description="Los enlaces salen el último día del mes a las 10:00, o en la fecha que pongas en «Envío de enlaces»." />
          )
        ) : (
          <div className={`overflow-x-auto ${APILADA}`}>
            <Tabla>
              <thead>
                <tr>
                  <Th className="px-2 2xl:px-2.5">Colaborador</Th><Th className="px-2 2xl:px-2.5">Área</Th><Th className="px-2 2xl:px-2.5">Empresa</Th>
                  <Th numero className="px-2 2xl:px-2.5">Acordado</Th><Th className="px-2 2xl:px-2.5">Enlace</Th><Th className="px-2 2xl:px-2.5">Factura</Th>
                  <Th numero className="px-2 2xl:px-2.5">Importe</Th><Th numero className="px-2 2xl:px-2.5 sm:max-2xl:hidden">Diferencia</Th><Th className="px-2 2xl:px-2.5" />
                </tr>
              </thead>
              <tbody>
                {datos.facturas.map((f) => (
                  <Fila key={f.id} className={f.estado === 'anulada' ? 'opacity-60' : ''}>
                    <Td className={`px-2 2xl:px-2.5 py-2 ${MOVIL.nombre}`}><Persona anchoClassName="max-w-full sm:max-w-40 2xl:max-w-80" nombre={f.colaborador_nombre} debajo={f.email}>{f.colaborador_nombre}</Persona></Td>
                    <Td className={`px-2 2xl:px-2.5 py-2 ${MOVIL.dato}`}><span className="sm:block">{AREA_ES[f.area]}</span><span className="[&>*]:!ml-0 max-sm:ml-1.5"><EtiquetaVendedora tipo={f.tipo} equipo={f.equipo} /></span></Td>
                    <Td className={`px-2 2xl:px-2.5 py-2 whitespace-nowrap ${MOVIL.dato}`} title={f.empresa}>{empresaCorta(f.empresa)}</Td>
                    <Td numero className={`px-2 2xl:px-2.5 ${MOVIL.dato}`}><span className="sm:hidden">Acordado </span>{euros(f.importe_esperado, f.moneda)}</Td>
                    <Td className={`px-2 2xl:px-2.5 py-2 text-xs text-muted-foreground whitespace-nowrap max-sm:[&_br]:hidden ${!f.abierto_at && !f.enviado_at ? MOVIL.fuera : ''}`}>
                      {f.abierto_at ? <>Abierto <br />{diaMes(f.abierto_at)}</> : f.enviado_at ? <>Enviado <br />{diaMes(f.enviado_at)}</> : '—'}
                    </Td>
                    <Td className="px-2 2xl:px-2.5 py-2">
                      <Pildora estado={f.estado} />
                      {/* El PDF dice otra cifra que la escrita, o no se pudo leer (13/10): se dejó enviar y queda marcada. */}
                      <EtiquetaDelPdf f={f} />
                      {f.numero_recepcion && (
                        <div className="text-xs text-muted-foreground mt-0.5 whitespace-nowrap">{f.numero_recepcion}<br />{fechaHora(f.subida_at)}</div>
                      )}
                      {f.motivo_anulacion && <div className="text-xs text-muted-foreground mt-0.5">«{f.motivo_anulacion}»</div>}
                      {/* Recibida y sin validar (CRM#710): primero se valida, después se paga. */}
                      {f.subida_at && !f.anulada_at && !f.validada_at && (
                        <div className="mt-0.5"><span className="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap bg-warning-soft text-warning-soft-foreground">Por validar</span></div>
                      )}
                      {/* El pago, que no se mezcla con el estado de la factura (segunda parte). */}
                      {f.pagada_at && (
                        <div className="mt-0.5">
                          <span title={`${f.forma_pago ? FORMA_PAGO_ES[f.forma_pago] : 'Pago'}${f.referencia_pago ? ` · ref. ${f.referencia_pago}` : ''}`}
                            className="rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap bg-success-soft text-success-soft-foreground">
                            Pagada {diaDelPago(f.pagada_at)}
                          </span>
                          <ConfirmacionDelPago f={f} />
                        </div>
                      )}
                    </Td>
                    <Td numero className={`px-2 2xl:px-2.5 ${MOVIL.cifra}`}>{euros(f.importe, f.moneda)}
                      {f.diferencia && Number(f.diferencia) !== 0 && (
                        <div className="hidden text-xs font-medium text-warning-soft-foreground sm:max-2xl:block" title="Diferencia con lo acordado">{Number(f.diferencia) > 0 ? '+' : ''}{euros(f.diferencia, f.moneda)}</div>
                      )}
                    </Td>
                    <Td numero className={`px-2 2xl:px-2.5 sm:max-2xl:hidden ${f.diferencia && Number(f.diferencia) !== 0 ? 'text-warning-soft-foreground font-semibold max-sm:text-xs' : MOVIL.fuera}`}>
                      <span className="sm:hidden">Diferencia </span>
                      {f.diferencia === null ? '—' : euros(f.diferencia, f.moneda)}
                    </Td>
                    <Td className={`px-2 2xl:px-2.5 py-2 ${MOVIL.acciones}`}>
                      <div className="flex justify-end gap-0.5">
                        {f.nombre_original && (
                          <Button variant="ghost" size="sm" className="px-2" title="Ver el archivo" aria-label="Ver el archivo" onClick={() => verArchivo(f)}><ACCION.archivo.Icono size={15} /></Button>
                        )}
                        <Button variant="ghost" size="sm" className="px-2" title="Ver el registro" aria-label="Ver el registro" onClick={() => setRegistro(f)}><ACCION.registro.Icono size={15} /></Button>
                        {puedeReenviar && !f.subida_at && !f.anulada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Reenviar el enlace" aria-label="Reenviar el enlace"
                            disabled={reenviando !== null} onClick={() => reenviar(f)}><ACCION.reenviar.Icono size={15} /></Button>
                        )}
                        {puedeValidar && f.subida_at && !f.anulada_at && !f.validada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Validar" aria-label="Validar"
                            disabled={validando !== null} onClick={() => validar(f)}><ACCION.validar.Icono size={15} /></Button>
                        )}
                        {puedePagar && f.subida_at && f.validada_at && !f.anulada_at && !f.pagada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Marcar pagada" aria-label="Marcar pagada" onClick={() => setPagar(f)}><ACCION.pagar.Icono size={15} /></Button>
                        )}
                        {f.pagada_at && f.con_justificante && (
                          <Button variant="ghost" size="sm" className="px-2" title="Ver el justificante" aria-label="Ver el justificante" onClick={() => verJustificante(f)}><ACCION.justificante.Icono size={15} /></Button>
                        )}
                        {puedePagar && f.pagada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Deshacer el pago" aria-label="Deshacer el pago" onClick={() => setDeshacer(f)}><ACCION.deshacer.Icono size={15} /></Button>
                        )}
                        {puedeAnular && !f.anulada_at && !f.pagada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Anular" aria-label="Anular" onClick={() => setAnular(f)}><ACCION.anular.Icono size={15} /></Button>
                        )}
                      </div>
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>
        )}
      </div>

      {/* Con la lista del mes: al anular, pagar o «Actualizar», el coste se vuelve a pedir
          (antes se quedaba con las cifras viejas, también las de una factura ya anulada). */}
      {/* Qué es cada botón y cada estado (#586): sin el ratón, en el móvil no se sabía. */}
      {datos && datos.facturas.length > 0 && <LeyendaFacturas conEnlace />}

      <CostePorCampus periodo={periodo} issuerId={issuerId} recargar={vueltas} />

      {anular && (
        <AnularDialog facturaId={anular.id} quien={`${anular.colaborador_nombre} · ${anular.empresa}`}
          alCerrar={() => setAnular(null)} alGuardar={() => { setAnular(null); void cargar(); }} />
      )}
      {pagar && (
        <PagarDialog facturas={[{ id: pagar.id, quien: `${pagar.colaborador_nombre} · ${empresaCorta(pagar.empresa)}`, importe: pagar.importe, moneda: pagar.moneda }]}
          alCerrar={() => setPagar(null)} alGuardar={() => { setPagar(null); void cargar(); }} />
      )}
      {deshacer && (
        <DeshacerPagoDialog facturaId={deshacer.id} quien={`${deshacer.colaborador_nombre} · ${empresaCorta(deshacer.empresa)}`}
          alCerrar={() => setDeshacer(null)} alGuardar={() => { setDeshacer(null); void cargar(); }} />
      )}
      {registro && (
        <RegistroDialog titulo={`Registro · ${registro.colaborador_nombre} · ${registro.empresa}`}
          cargar={cargarRegistro} alCerrar={() => setRegistro(null)}
          // Recibida: arriba del registro, el PDF frente a lo escrito y, si lo hay, el desglose.
          cargarDesglose={registro.subida_at ? cargarDesglose : undefined} />
      )}
    </div>
  );
}

/* ─────────────────────────── Colaboradores ─────────────────────────── */

function Colaboradores({ empresas, empresa, quien, filtroQuien }: { empresas: EmpresaDelGrupo[]; empresa: number | null; quien: QuienFactura; filtroQuien: ReactNode }) {
  const { tipo, equipo } = filtroDeQuien(quien);
  const [estado, setEstado] = useState<'activos' | 'de_baja' | 'todos'>('activos');
  const [q, setQ] = useState('');
  const [lista, setLista] = useState<Colaborador[]>([]);
  const [cargando, setCargando] = useState(true);
  const [editando, setEditando] = useState<Colaborador | 'nuevo' | null>(null);
  // Las tutoras redactoras sin ficha (CRM-ISEIE#687): se les hace desde aquí, con sus datos puestos.
  const [sinFicha, setSinFicha] = useState<RedactoraSinFicha[]>([]);
  const [paraRedactora, setParaRedactora] = useState<RedactoraSinFicha | null>(null);
  const conSinFicha = quien === '' || quien === 'colaborador' || quien === 'redactoras';
  const [baja, setBaja] = useState<Colaborador | null>(null);
  const [vuelve, setVuelve] = useState<Colaborador | null>(null);
  const [historial, setHistorial] = useState<Colaborador | null>(null);
  // ISEIE: sin empresa en la cabecera, se elige aquí, como en «Del mes» (son por empresa).
  const [elegida, setElegida] = useState('');
  const issuerId = empresa ?? (elegida ? Number(elegida) : null);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      // Con una empresa (la de la cabecera o la elegida), solo quienes le facturan.
      const r = await facturasColaboradorApi.colaboradores({ estado, q: q.trim() || undefined, issuerId: issuerId ?? undefined, tipo, equipo });
      setLista(r.data);
    } catch (err) {
      toast({ title: 'No se pudo cargar la lista', description: errorDe(err), variant: 'destructive' });
    } finally { setCargando(false); }
  }, [estado, q, issuerId, tipo, equipo]);

  const cargarSinFicha = useCallback(() => {
    if (!conSinFicha) { setSinFicha([]); return; }
    facturasColaboradorApi.redactorasSinFicha().then((r) => setSinFicha(r.data || [])).catch(() => setSinFicha([]));
  }, [conSinFicha]);
  useEffect(() => { cargarSinFicha(); }, [cargarSinFicha]);

  useEffect(() => {
    const t = setTimeout(() => { void cargar(); }, 250);
    return () => clearTimeout(t);
  }, [cargar]);

  const cargarHistorial = useCallback(
    () => facturasColaboradorApi.registroDelColaborador(historial!.id).then((r) => r.data),
    [historial],
  );

  const acordado = useMemo(() => (c: Colaborador) => c.empresas
    // Sin importe acordado ni modalidad: variable, lo que diga su factura (las vendedoras, CRM#710).
    .map((e) => (e.importe_acordado === null ? (e.modalidad ? '—' : 'Variable') : `${euros(e.importe_acordado, e.moneda)}/mes`)).join(' · ') || '—', []);

  return (
    <div>
      <FilaFiltros etiqueta="Filtros de colaboradores">
        <div className="w-64 flex-none">
          <input autoComplete="off" aria-label="Buscar por nombre o correo" placeholder="Buscar por nombre o correo" value={q}
            onChange={(e) => setQ(e.target.value)} className={inputClass} />
        </div>
        {!empresa && empresas.length > 1 && (
          <div className="w-44 flex-none">
            <Select<string> value={elegida} onChange={setElegida} ariaLabel="Empresa"
              options={[{ value: '', label: 'Todas las empresas' }, ...empresas.map((e) => ({ value: String(e.id), label: e.razon_social }))]} />
          </div>
        )}
        <div className="w-40 flex-none">
          <Select<'activos' | 'de_baja' | 'todos'> value={estado} onChange={setEstado} ariaLabel="Estado"
            options={[{ value: 'activos', label: 'Activos' }, { value: 'de_baja', label: 'De baja' }, { value: 'todos', label: 'Todos' }]} />
        </div>
        {filtroQuien}
        <Button size="sm" className="sm:ml-auto" onClick={() => setEditando('nuevo')}>
          <Plus size={13} weight="bold" className="mr-1.5" /> {tipo === 'vendedora' ? 'Añadir vendedora' : equipo === 'redactoras' ? 'Añadir redactora' : 'Añadir colaborador'}
        </Button>
      </FilaFiltros>

      {sinFicha.length > 0 && (
        // «Sus fichas» (CRM-ISEIE#687): las tutoras redactoras que aún no facturan por aquí.
        <Seccion aria-label="Tutoras redactoras sin ficha" titulo={`Tutoras redactoras sin ficha (${sinFicha.length})`}
          detalle="Sin ficha no les llega el enlace del mes ni ven «Mi factura». Las desactivadas también salen: su ficha se prepara antes de activarlas.">
          <ul className="divide-y divide-border">
            {sinFicha.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 py-1.5">
                <Persona nombre={r.nombre} debajo={r.email} />
                {!r.active && <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold bg-warning-soft text-warning-soft-foreground">Desactivada</span>}
                <Button size="sm" variant="outline" className="ml-auto" onClick={() => setParaRedactora(r)}>
                  <Plus size={13} weight="bold" className="mr-1.5" /> Crear su ficha
                </Button>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      <div className="border-b border-border bg-card">
        {lista.length === 0 ? (
          // Si se está buscando o se miran los de baja, no es que no haya ninguno.
          (q.trim() || estado !== 'activos') ? (
            <EmptyState icon={UsersThree}
              title={cargando ? 'Cargando…' : q.trim() ? 'Nadie coincide con la búsqueda' : estado === 'de_baja' ? 'No hay colaboradores de baja' : 'Todavía no hay colaboradores'}
              description={undefined} />
          ) : (
            <EmptyState icon={UsersThree} title={cargando ? 'Cargando…' : 'Todavía no hay colaboradores'}
              description="Da de alta a quien factura al grupo cada mes: soporte, desarrollo, WordPress, SEO, contenido…" />
          )
        ) : (
          <div className={`overflow-x-auto ${APILADA}`}>
            <Tabla>
              <thead>
                <tr>
                  <Th className="px-2.5">Nombre</Th><Th className="px-2.5">Área</Th><Th className="px-2.5">Empresas</Th>
                  <Th className="px-2.5">Acordado</Th><Th className="px-2.5">Estado</Th><Th className="px-2.5" />
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <Fila key={c.id}>
                    <Td className={`px-2.5 py-2 ${MOVIL.nombre}`}>
                      <Persona anchoClassName="max-w-full sm:max-w-52 2xl:max-w-80" nombre={c.nombre} debajo={c.email}>{c.nombre}<EtiquetaVendedora tipo={c.tipo} equipo={c.equipo} /></Persona>
                      {c.usuario_nombre && <div className="pl-10 text-xs text-muted-foreground">Usuario: {c.usuario_nombre}</div>}
                      {c.compartido && <div className="pl-10 text-xs text-muted-foreground">También factura a otras empresas</div>}
                    </Td>
                    <Td className={`px-2.5 py-2 ${MOVIL.dato}`}>{AREA_ES[c.area]}</Td>
                    <Td className={`px-2.5 py-2 whitespace-nowrap ${MOVIL.dato}`} title={c.empresas.map((e) => e.razon_social).join(' · ')}>
                      {c.empresas.map((e) => empresaCorta(e.razon_social)).join(' · ')}
                    </Td>
                    <Td className={`px-2.5 py-2 whitespace-nowrap ${MOVIL.cifra}`}>{acordado(c)}</Td>
                    <Td className="px-2.5 py-2">
                      {/* Una baja de un mes que no ha llegado: sigue activo hasta entonces. */}
                      {c.activo && !c.baja_desde && <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-success-soft text-success-soft-foreground">Activo</span>}
                      {c.activo && c.baja_desde && <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-warning-soft text-warning-soft-foreground whitespace-nowrap">Activo · baja desde {mesEscrito(c.baja_desde)}</span>}
                      {!c.activo && <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-destructive-soft text-destructive-soft-foreground whitespace-nowrap">Baja desde {mesEscrito(c.baja_desde)}</span>}
                    </Td>
                    <Td className={`px-2.5 py-2 ${MOVIL.acciones}`}>
                      {/* Iconos, como en «Del mes»: con la columna Correo, los botones con texto no cabían en un portátil. */}
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" title="Editar" aria-label="Editar" onClick={() => setEditando(c)}><PencilSimple size={15} /></Button>
                        <Button variant="ghost" size="sm" title="Historial" aria-label="Historial" onClick={() => setHistorial(c)}><ClockCounterClockwise size={15} /></Button>
                        {!c.compartido && (c.baja_desde
                          ? <Button variant="ghost" size="sm" title="Volver a dar de alta" aria-label="Volver a dar de alta" onClick={() => setVuelve(c)}><UserPlus size={15} /></Button>
                          : <Button variant="ghost" size="sm" title="Dar de baja" aria-label="Dar de baja" onClick={() => setBaja(c)}><UserMinus size={15} /></Button>)}
                      </div>
                    </Td>
                  </Fila>
                ))}
              </tbody>
            </Tabla>
          </div>
        )}
      </div>

      {editando && (
        <ColaboradorDialog colaborador={editando === 'nuevo' ? null : editando} empresas={empresas} tipoNuevo={tipo || 'colaborador'}
          semilla={editando === 'nuevo' && equipo === 'redactoras' ? { area: 'redaccion' } : undefined}
          alCerrar={() => setEditando(null)} alGuardar={() => { setEditando(null); void cargar(); cargarSinFicha(); }} />
      )}
      {paraRedactora && (
        <ColaboradorDialog colaborador={null} empresas={empresas} tipoNuevo="colaborador"
          semilla={{ nombre: paraRedactora.nombre, email: paraRedactora.email, area: 'redaccion', usuario: paraRedactora }}
          alCerrar={() => setParaRedactora(null)} alGuardar={() => { setParaRedactora(null); void cargar(); cargarSinFicha(); }} />
      )}
      {baja && <BajaDialog colaborador={baja} alCerrar={() => setBaja(null)} alGuardar={() => { setBaja(null); void cargar(); }} />}
      {vuelve && <AltaDialog colaborador={vuelve} alCerrar={() => setVuelve(null)} alGuardar={() => { setVuelve(null); void cargar(); }} />}
      {historial && <RegistroDialog titulo={`Historial · ${historial.nombre}`} cargar={cargarHistorial} empresas={empresas} alCerrar={() => setHistorial(null)} />}
    </div>
  );
}
