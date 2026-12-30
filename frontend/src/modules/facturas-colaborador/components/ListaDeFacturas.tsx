import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowClockwise, FileText, X } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import Select from '@/shared/components/ui/Select';
import { inputClass } from '@/shared/lib/ui';
import {
  ESTADO, FORMA_PAGO_ES, diaDelPago, empresaCorta, enSusMonedas, euros, facturasColaboradorApi, fechaHora, primeraMayuscula, urlDelArchivo,
  type CosteDeCampus, type EmpresaDelGrupo, type EstadoFactura, type FacturaDelMes, type QuienFactura, type SumaPorMoneda, type VistaDeFacturas,
  filtroDeQuien,
} from '../api/facturasColaborador.api';
import { DeshacerPagoDialog, PagarDialog, RegistroDialog, errorDe, esMes } from './DialogosFacturas';
import EtiquetaDelPdf, { EtiquetaVendedora } from './EtiquetaDelPdf';
import ConfirmacionDelPago from './ConfirmacionDelPago';
import LeyendaFacturas, { ACCION } from './LeyendaFacturas';
import { Seccion } from '@/shared/components/ui/Seccion';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { APILADA, MOVIL } from '@/modules/accounting/lib/tablaMovil';
import Persona from '@/shared/components/ui/Persona';

/*
  Las pestañas de la segunda parte (#202, «Añadido 01/10 (tarde)»):
  Enviadas · Por pagar (con el total pendiente) · Pagadas · Historial,
  filtrables por colaborador, empresa, mes y estado. El estado de la factura
  (recibida, no cuadra o PDF sin leer, anulada) y el del pago (por pagar, pagada con su fecha)
  no se mezclan: van en columnas distintas.
*/

// Sin filtros puestos no se dice «con estos filtros» (ni se propone cambiarlos).
const VACIO: Record<VistaDeFacturas, string> = {
  enviadas: 'Ninguna factura enviada con estos filtros',
  por_validar: 'Nada por validar con estos filtros',
  por_pagar: 'Nada por pagar con estos filtros',
  pagadas: 'Ninguna pagada con estos filtros',
  historial: 'Nada con estos filtros',
};
const VACIO_SIN_FILTROS: Record<VistaDeFacturas, string> = {
  enviadas: 'Todavía no hay facturas enviadas',
  por_validar: 'No hay nada pendiente de validar',
  por_pagar: 'No hay nada pendiente de pagar',
  pagadas: 'Todavía no hay facturas pagadas',
  historial: 'Todavía no hay facturas',
};
/** «2026-09» → «Septiembre 2026». */
const nombreDelMes = (periodo: string) => primeraMayuscula(
  new Date(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)) - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }),
).replace(' de ', ' ');

export default function ListaDeFacturas({ vista, empresas, empresa, quien: quienFactura = '', filtroQuien }: {
  /** El filtro «Quién factura», que va en la misma fila que los demás. */
  filtroQuien?: ReactNode;
  vista: VistaDeFacturas; empresas: EmpresaDelGrupo[];
  /** «Vendedoras / Colaboradores» (CRM#710) y el equipo (CRM-ISEIE#687): vacío, todos. */
  quien?: QuienFactura;
  /** La empresa de la cabecera (Diego, 10/10: «son por EMPRESA»), o null con «Todos los proyectos». */
  empresa: number | null;
}) {
  // Con una empresa en la cabecera, esa: el desplegable no le lleva la contraria.
  const [elegida, setIssuerId] = useState('');
  const issuerId = empresa ? String(empresa) : elegida;
  // `?colaborador=` y `?periodo=` los trae el buscador (Ctrl K, #591): abre esa factura filtrada.
  const [params] = useSearchParams();
  const [colaboradorId, setColaboradorId] = useState(() => params.get('colaborador') ?? '');
  const [periodo, setPeriodo] = useState(() => params.get('periodo') ?? '');
  const [estado, setEstado] = useState('');
  const [colaboradores, setColaboradores] = useState<{ id: number; nombre: string }[]>([]);
  const [datos, setDatos] = useState<{ resumen: { total: number; importe: number; pendiente: number; por_moneda?: SumaPorMoneda<'importe' | 'pendiente'>[] }; facturas: FacturaDelMes[] } | null>(null);
  const [cargando, setCargando] = useState(true);
  const [marcadas, setMarcadas] = useState<Set<number>>(new Set());
  const [pagar, setPagar] = useState<FacturaDelMes[] | null>(null);
  const [deshacer, setDeshacer] = useState<FacturaDelMes | null>(null);
  const [registro, setRegistro] = useState<FacturaDelMes | null>(null);
  const { can } = usePermission();
  const puedePagar = can('facturas_colaborador.pagar');
  // «Validar» (CRM#710): primero se valida, después se paga.
  const puedeValidar = can('facturas_colaborador.validar');
  const [validando, setValidando] = useState<number | null>(null);
  const { tipo, equipo } = filtroDeQuien(quienFactura);

  // El filtro por colaborador: la lista la da «Colaboradores» (si no se puede pedir, no sale).
  // Con una empresa en la cabecera, solo quienes le facturan; al cambiarla, se quita el elegido.
  // Al abrir no: el que trae la dirección (`?colaborador=`, del buscador) se queda.
  const empresaAnterior = useRef(empresa);
  useEffect(() => {
    if (empresaAnterior.current !== empresa) setColaboradorId('');
    empresaAnterior.current = empresa;
    facturasColaboradorApi.colaboradores({ estado: 'todos', issuerId: empresa ?? undefined, tipo, equipo })
      .then((r) => setColaboradores(r.data.map((c) => ({ id: c.id, nombre: c.nombre }))))
      .catch(() => setColaboradores([]));
  }, [empresa, tipo, equipo]);

  // Solo cuenta la última petición: si se cambia de filtro rápido, la respuesta del
  // anterior no puede pisar la tabla (y «Marcar pagadas» pagaría las filas de otro filtro).
  const peticion = useRef(0);
  const cargar = useCallback(async () => {
    const esta = ++peticion.current;
    setCargando(true);
    try {
      const r = await facturasColaboradorApi.vista({ vista, issuerId, colaboradorId, periodo, estado, tipo, equipo });
      if (esta !== peticion.current) return;
      setDatos(r.data);
      setMarcadas(new Set());
    } catch (err) {
      if (esta !== peticion.current) return;
      toast({ title: 'No se pudo cargar la lista', description: errorDe(err), variant: 'destructive' });
    } finally { if (esta === peticion.current) setCargando(false); }
  }, [vista, issuerId, colaboradorId, periodo, estado, tipo, equipo]);

  useEffect(() => { void cargar(); }, [cargar]);

  async function abrir(f: FacturaDelMes, que: 'archivo' | 'justificante') {
    try {
      const r = que === 'archivo' ? await facturasColaboradorApi.archivo(f.id) : await facturasColaboradorApi.justificante(f.id);
      // El del disco del servidor llega relativo a la API (revisión del 10/10).
      window.open(urlDelArchivo(r.data.url), '_blank', 'noopener');
    } catch (err) {
      toast({ title: `No se pudo abrir el ${que}`, description: errorDe(err), variant: 'destructive' });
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

  const cargarRegistro = useCallback(
    () => facturasColaboradorApi.registroDeLaFactura(registro!.id).then((r) => r.data),
    [registro],
  );
  const cargarDesglose = useCallback(
    () => facturasColaboradorApi.desgloseDeLaFactura(registro!.id).then((r) => r.data),
    [registro],
  );

  const conFiltros = Boolean(colaboradorId || periodo || estado || (!empresa && elegida));
  // En «Por pagar» se marcan varias para pagarlas a la vez.
  const conCasillas = vista === 'por_pagar' && puedePagar;
  const filas = useMemo(() => datos?.facturas ?? [], [datos]);
  const todas = conCasillas && filas.length > 0 && filas.every((f) => marcadas.has(f.id));
  const alternar = (id: number) => setMarcadas((m) => { const n = new Set(m); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const quien = (f: FacturaDelMes) => `${f.colaborador_nombre} · ${empresaCorta(f.empresa)} · ${nombreDelMes(f.periodo)}`;

  return (
    <div>
      <FilaFiltros etiqueta="Filtros de facturas">
        {colaboradores.length > 0 && (
          <div className="w-44 flex-none">
            <Select<string> value={colaboradorId} onChange={setColaboradorId} ariaLabel="Colaborador"
              options={[{ value: '', label: 'Todos los colaboradores' }, ...colaboradores.map((c) => ({ value: String(c.id), label: c.nombre }))]} />
          </div>
        )}
        {!empresa && (
          <div className="w-40 flex-none">
            <Select<string> value={issuerId} onChange={setIssuerId} ariaLabel="Empresa"
              options={[{ value: '', label: 'Todas las empresas' }, ...empresas.map((e) => ({ value: String(e.id), label: e.razon_social }))]} />
          </div>
        )}
        <div className="w-[10.5rem] flex-none">
          <input type="month" aria-label="Mes" value={periodo} title="Vacío: todos los meses"
            onChange={(e) => (e.target.value === '' || esMes(e.target.value)) && setPeriodo(e.target.value)} className={inputClass} />
        </div>
        {periodo && <Button variant="ghost" size="sm" className="px-2" onClick={() => setPeriodo('')} aria-label="Todos los meses" title="Todos los meses"><X size={14} /></Button>}
        <div className="w-40 flex-none">
          <Select<string> value={estado} onChange={setEstado} ariaLabel="Estado"
            options={[
              { value: '', label: 'Todos los estados' },
              ...(Object.keys(ESTADO) as EstadoFactura[]).map((e) => ({ value: e, label: ESTADO[e].rotulo })),
              { value: 'no_cuadra', label: 'No cuadra' },
            ]} />
        </div>
        {filtroQuien}
        {conCasillas && marcadas.size > 0 && (
          <Button size="sm" className="sm:ml-auto" onClick={() => setPagar(filas.filter((f) => marcadas.has(f.id)))}>
            <ACCION.pagar.Icono size={13} className="mr-1.5" /> Marcar pagadas ({marcadas.size})
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar"
          className={conCasillas && marcadas.size > 0 ? 'px-2' : 'px-2 sm:ml-auto'}>
          <ArrowClockwise size={15} className={cargando ? 'animate-spin' : undefined} />
        </Button>
      </FilaFiltros>

      <div className="border-b border-border bg-card">
        {datos && (
          <FranjaCifras etiqueta="Resumen de las facturas">
            <CifraFranja titulo={datos.resumen.total === 1 ? 'Factura' : 'Facturas'} cifra={datos.resumen.total} />
            <CifraFranja titulo="Importe" cifra={datos.resumen.por_moneda ? enSusMonedas(datos.resumen.por_moneda, 'importe') : euros(datos.resumen.importe)} />
            {vista === 'por_pagar' && (
              <CifraFranja titulo="Pendiente de pagar" tono="aviso"
                cifra={datos.resumen.por_moneda ? enSusMonedas(datos.resumen.por_moneda.filter((s) => s.pendiente), 'pendiente') : euros(datos.resumen.pendiente)} />
            )}
          </FranjaCifras>
        )}
        {filas.length === 0 ? (
          <EmptyState icon={FileText} title={cargando ? 'Cargando…' : conFiltros ? VACIO[vista] : VACIO_SIN_FILTROS[vista]}
            description={!cargando && conFiltros ? 'Prueba con otro mes, otra empresa u otro estado.' : undefined} />
        ) : (
          <div className={`overflow-x-auto ${APILADA}`}>
            <Tabla>
              <thead>
                <tr>
                  {conCasillas && (
                    <Th className="w-8 px-2.5">
                      <input type="checkbox" aria-label="Marcarlas todas" checked={todas}
                        onChange={() => setMarcadas(todas ? new Set() : new Set(filas.map((f) => f.id)))} />
                    </Th>
                  )}
                  <Th className="px-2.5">Colaborador</Th><Th className="px-2.5">Empresa</Th><Th className="px-2.5">Mes</Th>
                  <Th className="px-2.5">Factura</Th><Th numero className="px-2.5">Importe</Th><Th className="px-2.5">Pago</Th>
                  <Th className="px-2.5" />
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <Fila key={f.id} className={f.estado === 'anulada' ? 'opacity-60' : ''}>
                    {conCasillas && (
                      <Td className={`px-2.5 py-2 ${MOVIL.casilla}`}>
                        <input type="checkbox" aria-label={`Marcar ${quien(f)}`} checked={marcadas.has(f.id)} onChange={() => alternar(f.id)} />
                      </Td>
                    )}
                    <Td className={`px-2.5 py-2 ${MOVIL.nombre}`}><Persona anchoClassName="max-w-full sm:max-w-52 2xl:max-w-80" nombre={f.colaborador_nombre}>{f.colaborador_nombre}<EtiquetaVendedora tipo={f.tipo} equipo={f.equipo} /></Persona></Td>
                    <Td className={`px-2.5 py-2 whitespace-nowrap ${MOVIL.dato}`} title={f.empresa}>{empresaCorta(f.empresa)}</Td>
                    <Td className={`px-2.5 py-2 whitespace-nowrap ${MOVIL.dato}`}>{nombreDelMes(f.periodo)}</Td>
                    <Td className="px-2.5 py-2 max-sm:!flex max-sm:basis-full max-sm:flex-wrap max-sm:items-center max-sm:gap-x-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold whitespace-nowrap ${ESTADO[f.estado].clase}`}>{ESTADO[f.estado].rotulo}</span>
                      {/* «No cuadra» (el PDF dice otra cifra que la escrita) o «PDF sin leer» (13/10). */}
                      <EtiquetaDelPdf f={f} />
                      {f.numero_recepcion && (
                        <div className="text-xs text-muted-foreground mt-0.5 whitespace-nowrap">{f.numero_recepcion}<span className="sm:hidden"> · </span><br className="max-sm:hidden" />{fechaHora(f.subida_at)}</div>
                      )}
                    </Td>
                    <Td numero className={`px-2.5 ${MOVIL.cifra}`}>{euros(f.importe, f.moneda)}</Td>
                    <Td className={`px-2.5 py-2 whitespace-nowrap ${f.pagada_at || (f.subida_at && !f.anulada_at) ? '' : MOVIL.fuera}`}>
                      {f.pagada_at ? (
                        <>
                          <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-success-soft text-success-soft-foreground">Pagada {diaDelPago(f.pagada_at)}</span>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {f.forma_pago ? FORMA_PAGO_ES[f.forma_pago] : ''}{f.referencia_pago ? ` · ref. ${f.referencia_pago}` : ''}
                          </div>
                          <ConfirmacionDelPago f={f} />
                        </>
                      ) : f.subida_at && !f.anulada_at ? (
                        // Primero se valida, después se paga (CRM#710).
                        <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-warning-soft text-warning-soft-foreground">{f.validada_at ? 'Por pagar' : 'Por validar'}</span>
                      ) : '—'}
                    </Td>
                    <Td className={`px-2.5 py-2 ${MOVIL.acciones}`}>
                      <div className="flex justify-end gap-0.5">
                        {f.nombre_original && (
                          <Button variant="ghost" size="sm" className="px-2" title="Ver el archivo" aria-label="Ver el archivo" onClick={() => abrir(f, 'archivo')}><ACCION.archivo.Icono size={15} /></Button>
                        )}
                        <Button variant="ghost" size="sm" className="px-2" title="Ver el registro" aria-label="Ver el registro" onClick={() => setRegistro(f)}><ACCION.registro.Icono size={15} /></Button>
                        {puedeValidar && f.subida_at && !f.anulada_at && !f.validada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Validar" aria-label="Validar"
                            disabled={validando !== null} onClick={() => validar(f)}><ACCION.validar.Icono size={15} /></Button>
                        )}
                        {puedePagar && f.subida_at && f.validada_at && !f.anulada_at && !f.pagada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Marcar pagada" aria-label="Marcar pagada" onClick={() => setPagar([f])}><ACCION.pagar.Icono size={15} /></Button>
                        )}
                        {f.pagada_at && f.con_justificante && (
                          <Button variant="ghost" size="sm" className="px-2" title="Ver el justificante" aria-label="Ver el justificante" onClick={() => abrir(f, 'justificante')}><ACCION.justificante.Icono size={15} /></Button>
                        )}
                        {puedePagar && f.pagada_at && (
                          <Button variant="ghost" size="sm" className="px-2" title="Deshacer el pago" aria-label="Deshacer el pago" onClick={() => setDeshacer(f)}><ACCION.deshacer.Icono size={15} /></Button>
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

      {/* Qué es cada botón y cada estado (#586), también en Enviadas, Por pagar, Pagadas e Historial. */}
      {filas.length > 0 && <LeyendaFacturas />}

      {pagar && (
        <PagarDialog facturas={pagar.map((f) => ({ id: f.id, quien: quien(f), importe: f.importe, moneda: f.moneda }))}
          alCerrar={() => setPagar(null)} alGuardar={() => { setPagar(null); void cargar(); }} />
      )}
      {deshacer && (
        <DeshacerPagoDialog facturaId={deshacer.id} quien={quien(deshacer)}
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

/**
 * Coste por campus del mes («Añadido 01/10 (tarde)»): con las líneas del
 * desglose, cuántas horas y cuánto dinero (la base, sin IVA ni IRPF) de
 * colaboradores se va a cada campus. Sin líneas en el mes, no se pinta.
 */
export function CostePorCampus({ periodo, issuerId, recargar }: {
  periodo: string; issuerId?: string;
  /** Cambia cada vez que se recarga la lista del mes: entonces se pide otra vez el coste. */
  recargar?: unknown;
}) {
  const [filas, setFilas] = useState<CosteDeCampus[]>([]);
  useEffect(() => {
    // Solo la respuesta de la empresa y el mes de ahora: al cambiar deprisa, una vieja no pisa a la nueva.
    let vigente = true;
    facturasColaboradorApi.costePorCampus(periodo, issuerId)
      .then((r) => { if (vigente) setFilas(r.data.campus); })
      .catch(() => { if (vigente) setFilas([]); });
    return () => { vigente = false; };
  }, [periodo, issuerId, recargar]);
  if (!filas.length) return null;
  // Con todas las empresas, cada fila dice de cuál es: son por empresa (Diego, 10/10).
  const conEmpresa = !issuerId;
  return (
    <Seccion titulo="Coste por campus" detalle="Base de los desgloses del mes, sin IVA ni IRPF" sinRelleno>
      <Tabla>
        <thead>
          <tr>
            {conEmpresa && <Th className="px-2.5">Empresa</Th>}
            <Th className="px-2.5">Campus</Th><Th numero className="px-2.5">Horas</Th><Th numero className="px-2.5">Importe</Th><Th numero className="px-2.5">Facturas</Th>
          </tr>
        </thead>
        <tbody>
          {filas.map((c) => (
            <Fila key={`${c.issuer_id}-${c.project_id ?? 'empresa'}`}>
              {conEmpresa && <Td className="px-2.5 py-2 whitespace-nowrap" title={c.empresa}>{empresaCorta(c.empresa)}</Td>}
              <Td className="px-2.5 py-2">{c.campus ?? <span className="text-muted-foreground">Toda la empresa</span>}</Td>
              <Td numero className="px-2.5">{c.horas === null ? '—' : c.horas.toLocaleString('es-ES')}</Td>
              <Td numero className="px-2.5">{euros(c.importe, c.moneda)}</Td>
              <Td numero className="px-2.5">{c.facturas}</Td>
            </Fila>
          ))}
        </tbody>
      </Tabla>
    </Seccion>
  );
}
