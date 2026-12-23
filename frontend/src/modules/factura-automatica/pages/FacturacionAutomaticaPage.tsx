import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowClockwise,
} from '@phosphor-icons/react';
import client from '@/shared/api/client';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { formatDateNumeric } from '@/shared/lib/format';
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { facturaAutomaticaApi, type Panel, type Formulario } from '../api/facturaAutomatica.api';
import PorEnviar from '../components/PorEnviar';

/*
  FACTURACIÓN AUTOMÁTICA (#764) Y AUDITORÍA (#765), EN UN SITIO (24/11).

  Diego, al encender la factura automática en producción: «un sitio para VER la
  facturación automática y la auditoría», dentro de Facturación y para quien
  gestiona facturas (`facturas.automatica`). Solo mira; lo que se hace sigue
  donde estaba: la cola de facturación (Facturas), la ficha de la venta y el
  aviso fijo de la pausa (arriba, para la administración).

    · Formularios de datos fiscales: enviados, contestados, vencidos, esperando.
    · Facturas que salieron solas: su número, si se mandó el PDF y a qué correo.
    · Lo que necesita a una persona: en revisión, posible duplicada…, con su
      motivo y qué hacer.
    · La auditoría (con `facturas.auditoria`): la última vuelta, sus
      incidencias, las pausas y la pasada en seco.
*/

const euros = (n: unknown) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR' }).format(Number(n || 0));
const cuando = (t: string | null | undefined) => (t
  ? new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '—');

const SITUACION: Record<string, { texto: string; tono: string }> = {
  esperando: { texto: 'Esperando', tono: 'bg-info-soft text-info-soft-foreground' },
  contestado: { texto: 'Contestado', tono: 'bg-success-soft text-success-soft-foreground' },
  vencido: { texto: 'Vencido', tono: 'bg-warning-soft text-warning-soft-foreground' },
  revision: { texto: 'En revisión', tono: 'bg-destructive-soft text-destructive-soft-foreground' },
};
const FILTROS = [['todos', 'Todos'], ['esperando', 'Esperando'], ['contestado', 'Contestados'], ['vencido', 'Vencidos'], ['revision', 'En revisión']] as const;

function Chip({ s }: { s: string }) {
  const c = SITUACION[s] || { texto: s, tono: 'bg-muted text-muted-foreground' };
  return <span className={`px-2 py-px rounded-full text-[11px] font-medium whitespace-nowrap ${c.tono}`}>{c.texto}</span>;
}

function useAmbito(): string {
  const { activeProject, activeIssuer } = useProjectContext() as {
    activeProject: { id?: number | null } | null; activeIssuer: { id: number } | null;
  };
  if (activeIssuer?.id) return `?issuerId=${activeIssuer.id}`;
  const pid = Number(activeProject?.id || 0);
  return pid > 0 ? `?projectId=${pid}` : '';
}

export default function FacturacionAutomaticaPage() {
  const { can } = usePermission();
  const puede = can('facturas.automatica');
  const ambito = useAmbito();
  const [panel, setPanel] = useState<Panel | null>(null);
  const [cargando, setCargando] = useState(true);
  const [filtro, setFiltro] = useState<(typeof FILTROS)[number][0]>('todos');

  const cargar = useCallback(() => {
    if (!puede) { setCargando(false); return; }
    setCargando(true);
    facturaAutomaticaApi.panel(ambito)
      .then((r) => { if (r?.success && r.data) setPanel(r.data); })
      .catch((err) => toast({ title: 'No se pudo cargar', description: (err as Error)?.message, variant: 'destructive' }))
      .finally(() => setCargando(false));
  }, [puede, ambito]);
  useEffect(() => { cargar(); }, [cargar]);

  const formularios = useMemo(
    () => (panel?.formularios || []).filter((f) => filtro === 'todos' || f.situacion === filtro || (filtro === 'revision' && f.estado === 'revision')),
    [panel, filtro],
  );

  if (!puede) {
    return <div className="p-8 text-muted-foreground">No tienes acceso a la facturación automática.</div>;
  }
  const r = panel?.resumen;

  return (
    <Pantalla>
      <div className="px-4 pt-3 lg:px-6">
      <Link to="/accounting/facturas" className="inline-flex min-h-8 items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} /> Facturas
      </Link>
      </div>
      <PageHeader
        title="Facturación automática"
        subtitle={panel
          ? (panel.activa
            ? `Encendida · el alumno tiene ${panel.dias} días para dar sus datos · PDF al alumno: ${panel.enviar_pdf ? 'sí' : 'no (apagado en este servidor)'}`
            : 'Apagada en este servidor: las facturas se emiten desde la cola, como siempre.')
          : 'Cargando…'}
        actions={(
          <span className="flex sm:gap-2">
            <VerRecorrido id="facturacion-automatica" listo={!cargando} />
            <button type="button" onClick={cargar} aria-label="Actualizar" title="Actualizar"
              className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[7px] text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
              <ArrowClockwise size={14} /> <span className="max-sm:hidden">Actualizar</span>
            </button>
          </span>
        )}
      />

      {r && (
        <FranjaCifras etiqueta="Resumen de la facturación automática" recorrido="fa-resumen">
          <CifraFranja titulo="Formularios enviados" cifra={r.enviados} detalle={`${r.contestados} contestados · ${r.esperando} esperando`} />
          <CifraFranja titulo="Vencidos (sin respuesta)" cifra={r.vencidos} tono={r.vencidos > 0 ? 'aviso' : 'neutro'} />
          <CifraFranja titulo="Necesitan a una persona" cifra={r.atencion} tono={r.atencion > 0 ? 'peligro' : 'neutro'} />
          <CifraFranja titulo="Facturas solas" cifra={r.facturas} />
        </FranjaCifras>
      )}

      {/* «Por enviar» (25/11): con el modo de revisión, o si queda alguna de antes. */}
      {panel && (panel.revision || (panel.por_enviar?.length ?? 0) > 0) && (
        <PorEnviar facturas={panel.por_enviar || []} rutaVenta={(id) => `/ventas/${id}`} onEnviada={cargar} />
      )}

      {/* Lo que necesita a una persona */}
      <section className="border-b border-border bg-card" data-recorrido="fa-atencion">
        <h2 className="px-4 pt-5 pb-2 font-semibold text-sm flex flex-wrap items-baseline gap-x-2 lg:px-6">
          Necesitan a una persona
          <span className="text-xs font-normal text-muted-foreground">· en revisión, posible duplicada, sin correo…</span>
        </h2>
        {!panel?.atencion.length ? (
          <p className="px-4 pb-5 text-sm text-muted-foreground lg:px-6">{cargando ? 'Cargando…' : 'Nada: todo sale solo o está esperando al alumno.'}</p>
        ) : (
          <div className="overflow-x-auto border-t border-border [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="tabla-cifras w-full text-[13px]">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2 font-medium text-left">Alumno</th>
                  <th className="px-3 py-2 font-medium text-left">Motivo</th>
                  <th className="px-3 py-2 font-medium text-left">Qué hacer</th>
                  <th className="px-3 py-2 font-medium text-right">Acción</th>
                </tr>
              </thead>
              <tbody>
                {panel.atencion.map((a) => (
                  <tr key={a.id} className="border-b border-border/50 last:border-0 align-top">
                    <td className="px-3 py-2">
                      <span className="font-medium">{a.alumno || '—'}</span>
                      <span className="block text-[11px] text-muted-foreground">{a.campus}{a.gestora ? ` · ${a.gestora}` : ''}</span>
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-semibold text-warning-soft-foreground">{a.motivo}</span>
                      {a.detalle && <span className="block text-[11px] text-muted-foreground max-w-[28rem] whitespace-normal">{a.detalle}</span>}
                    </td>
                    <td className="px-3 py-2 text-[12px] max-w-[24rem] whitespace-normal">{a.texto}</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      {a.donde === 'cola' && a.cobro_id ? (
                        <Link to={`/accounting/facturas?cobro=${a.cobro_id}&campus=${a.project_id}`} className="text-[12px] font-semibold text-primary hover:underline">Abrir en la cola</Link>
                      ) : a.donde === 'config' ? (
                        <Link to="/accounting/facturas/configuracion" className="text-[12px] font-semibold text-primary hover:underline">Configuración</Link>
                      ) : (
                        <Link to={`/ventas/${a.conversion_id}`} className="text-[12px] font-semibold text-primary hover:underline">Ver la venta</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Formularios de datos fiscales */}
      <section className="border-b border-border bg-card" data-recorrido="fa-formularios">
        <div className="px-4 pt-5 pb-2 flex flex-wrap items-center justify-between gap-2 lg:px-6">
          <h2 className="font-semibold text-sm">Formularios de datos fiscales</h2>
          <div className="-mx-2.5 flex max-w-[calc(100%+1.25rem)] gap-1 overflow-x-auto whitespace-nowrap text-xs font-medium sin-barra">
            {FILTROS.map(([k, t]) => (
              <button key={k} type="button" onClick={() => setFiltro(k)} aria-pressed={filtro === k}
                className={`h-7 px-2.5 rounded-[7px] ${filtro === k ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'}`}>{t}</button>
            ))}
          </div>
        </div>
        {!formularios.length ? (
          <p className="px-4 pb-5 text-sm text-muted-foreground lg:px-6">{cargando ? 'Cargando…' : 'Ninguno.'}</p>
        ) : (
          <div className="overflow-x-auto border-t border-border [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="tabla-cifras w-full text-[13px]">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2 font-medium text-left">Alumno</th>
                  <th className="px-3 py-2 font-medium text-left">Enviado a</th>
                  <th className="px-3 py-2 font-medium text-left">Estado</th>
                  <th className="px-3 py-2 font-medium text-left">Plazo / respuesta</th>
                  <th className="px-3 py-2 font-medium text-left">Factura</th>
                </tr>
              </thead>
              <tbody>
                {formularios.map((f: Formulario) => (
                  <tr key={f.id} className="border-b border-border/50 last:border-0 align-top">
                    <td className="px-3 py-2">
                      <Link to={`/ventas/${f.conversion_id}`} className="font-medium hover:underline">{f.alumno || '—'}</Link>
                      <span className="block text-[11px] text-muted-foreground">{f.campus}{f.gestora ? ` · ${f.gestora}` : ''}</span>
                    </td>
                    <td className="px-3 py-2">
                      {f.enviado_a || <span className="text-destructive">{f.envio_error || 'no salió'}</span>}
                      <span className="block text-[11px] text-muted-foreground">{cuando(f.enviado_at)}</span>
                    </td>
                    <td className="px-3 py-2"><Chip s={f.estado === 'revision' ? 'revision' : f.situacion} /></td>
                    <td className="px-3 py-2 text-[12px]">
                      {f.respondido_at ? `Contestó ${cuando(f.respondido_at)}`
                        : f.origen_datos === 'ficha' ? 'Sin respuesta: con su ficha'
                          : `Hasta ${cuando(f.caduca_at)}`}
                    </td>
                    <td className="px-3 py-2 text-[12px]">
                      {f.facturas ? `${f.facturas} emitida${f.facturas > 1 ? 's' : ''}` : '—'}
                      <span className={`block text-[11px] ${f.factura_envio_auto !== true ? 'text-warning-soft-foreground' : 'text-muted-foreground'}`}>
                        {f.factura_envio_auto !== true ? f.envio_nota : `PDF a ${f.envio_email || '—'}`}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {panel && panel.formularios.length >= panel.limite && (
          <p className="px-4 py-2 text-xs text-muted-foreground border-t border-border lg:px-6">Se enseñan los {panel.limite} más recientes.</p>
        )}
      </section>

      {/* Facturas que salieron solas */}
      <section className="border-b border-border bg-card" data-recorrido="fa-facturas">
        <h2 className="px-4 pt-5 pb-2 font-semibold text-sm lg:px-6">Facturas emitidas solas</h2>
        {!panel?.facturas.length ? (
          <p className="px-4 pb-5 text-sm text-muted-foreground lg:px-6">{cargando ? 'Cargando…' : 'Todavía ninguna.'}</p>
        ) : (
          <div className="overflow-x-auto border-t border-border [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="tabla-cifras w-full text-[13px]">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr>
                  <th className="px-3 py-2 font-medium text-left">Número</th>
                  <th className="px-3 py-2 font-medium text-left">Cliente</th>
                  <th className="px-3 py-2 font-medium text-right">Total</th>
                  <th className="px-3 py-2 font-medium text-left">PDF</th>
                </tr>
              </thead>
              <tbody>
                {panel.facturas.map((i) => (
                  <tr key={i.id} className="border-b border-border/50 last:border-0 align-top">
                    <td className="px-3 py-2">
                      <span className="font-mono text-[12px] font-semibold">{i.codigo}</span>
                      <span className="block text-[11px] text-muted-foreground">{formatDateNumeric(i.fecha)} · {i.campus}</span>
                    </td>
                    <td className="px-3 py-2">
                      {i.conversion_id
                        ? <Link to={`/ventas/${i.conversion_id}`} className="hover:underline">{i.cliente_nombre || '—'}</Link>
                        : (i.cliente_nombre || '—')}
                      <span className="block text-[11px] text-muted-foreground">
                        {i.cliente_nif || 'sin NIF'} · {i.origen_datos === 'ficha' ? 'con su ficha' : 'con el formulario'}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold">{euros(i.total)}</td>
                    <td className="px-3 py-2 text-[12px]">
                      {i.sent_at
                        ? <span className="text-success">{i.sent_to_email ? `Enviado a ${i.sent_to_email}` : (i.envio_nota || 'Enviada')} · {cuando(i.sent_at)}</span>
                        : i.envio_nota
                          ? <span className="text-warning-soft-foreground">{i.envio_nota}</span>
                          : <span className="text-muted-foreground">No se envió{panel.enviar_pdf ? '' : ' (envío del PDF apagado)'}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {can('facturas.auditoria') && <AuditoriaFacturacion />}
      {can('facturas.automatica_configurar') && <AjustesFacturacionAutomatica />}
    </Pantalla>
  );
}

// ── La auditoría (#765) ─────────────────────────────────────────────────────

type Incidencia = { tipo: string; serie?: string | null; texto: string };
type EstadoAuditoria = {
  activa: boolean; dias?: number; pausar?: boolean; desde?: string | null; pausada?: boolean;
  pausa?: { id: number; pausada_at: string; motivo: string } | null;
  ultima?: { id: number; termino: string; limpia: boolean; incidencias: Incidencia[]; resumen: Record<string, number>; origen: string } | null;
  cola?: { cobros: number; importe: number };
};
type Historial = {
  vueltas: Array<{ id: number; termino: string; limpia: boolean; incidencias: number; origen: string }>;
  pausas: Array<{ id: number; pausada_at: string; motivo: string; reanudada_at: string | null; reanudada_por: string | null }>;
};
type Simulacion = {
  desde: string; hasta: string; limpia: boolean; pausaria: boolean; total: number;
  resumen: Record<string, number>; incidencias: Incidencia[];
};

const TIPOS: Record<string, string> = {
  numero_repetido: 'Números repetidos',
  datos_fiscales: 'Facturas sin datos fiscales',
  cobro_sin_factura: 'Cobros sin factura',
};

function ListaDeIncidencias({ lista }: { lista: Incidencia[] }) {
  if (!lista.length) return null;
  return (
    <ul className="space-y-1 text-[12px] max-h-72 overflow-y-auto">
      {lista.map((i, k) => (
        <li key={k} className="flex gap-2">
          <span className="font-semibold whitespace-nowrap text-warning-soft-foreground">{TIPOS[i.tipo] || i.tipo}</span>
          <span className="text-muted-foreground">{i.texto}</span>
        </li>
      ))}
    </ul>
  );
}

function AuditoriaFacturacion() {
  const [estado, setEstado] = useState<EstadoAuditoria | null>(null);
  const [historial, setHistorial] = useState<Historial | null>(null);
  const [desde, setDesde] = useState('');
  const [sim, setSim] = useState<Simulacion | null>(null);
  const [simulando, setSimulando] = useState(false);

  useEffect(() => {
    client.get<EstadoAuditoria>('/facturacion-auditoria/estado')
      .then((r) => { if (r?.success) setEstado(r.data || null); })
      .catch(() => setEstado({ activa: false }));
    client.get<Historial>('/facturacion-auditoria/historial?limite=10')
      .then((r) => { if (r?.success) setHistorial(r.data || null); })
      .catch(() => {});
  }, []);

  async function simular() {
    setSimulando(true);
    try {
      const r = await client.get<Simulacion>(`/facturacion-auditoria/simular${desde ? `?desde=${desde}` : ''}`);
      if (r?.data) setSim(r.data);
    } catch (err) {
      const e = err as { data?: { error?: string }; message?: string };
      toast({ title: 'No se pudo hacer la pasada en seco', description: e?.data?.error || e?.message, variant: 'destructive' });
    } finally { setSimulando(false); }
  }

  const u = estado?.ultima;
  return (
    <section className="border-b border-border bg-card" data-recorrido="fa-auditoria">
      <h2 className="px-4 pt-5 pb-2 font-semibold text-sm lg:px-6">
        Auditoría de facturación
      </h2>
      <div className="px-4 pb-5 pt-1 space-y-4 text-sm lg:px-6">
        {!estado ? <p className="text-muted-foreground">Cargando…</p> : !estado.activa ? (
          <p className="text-muted-foreground">
            Apagada en este servidor. Encendida, cada 2 horas mira tres cosas por serie —números repetidos, facturas sin
            datos fiscales y cobros sin factura— y, si algo falla, pausa la emisión hasta que se arregla.
            Abajo puedes ver qué encontraría hoy, sin pausar nada.
          </p>
        ) : (
          <>
            <p>
              <strong>Encendida</strong>{estado.pausar === false ? ' en modo aviso (no pausa la facturación)' : ''} · cada 2 horas ·
              {' '}cobros y facturas de más de {estado.dias} días · audita desde el {estado.desde ? formatDateNumeric(estado.desde) : 'día de la primera vuelta'}.
            </p>
            {estado.pausada && estado.pausa ? (
              <p role="alert" className="rounded-md bg-destructive-soft text-destructive-soft-foreground px-3 py-2">
                Facturación PAUSADA desde {cuando(estado.pausa.pausada_at)}: {estado.pausa.motivo}.
                {' '}Se reanuda con «Marcar como solucionado» en el aviso de arriba.
                {estado.cola?.cobros ? ` ${estado.cola.cobros} cobro(s) esperan en la cola de la pausa (${euros(estado.cola.importe)}).` : ''}
              </p>
            ) : null}
            {u ? (
              <div className="space-y-2">
                <p>
                  Última vuelta: {cuando(u.termino)} ({u.origen}) ·{' '}
                  {u.limpia ? <span className="text-success font-semibold">limpia</span>
                    : <span className="text-warning-soft-foreground font-semibold">{u.incidencias.length} incidencia(s)</span>}
                </p>
                <ListaDeIncidencias lista={u.incidencias || []} />
              </div>
            ) : <p className="text-muted-foreground">Todavía no ha dado ninguna vuelta.</p>}
            {historial && (historial.pausas.length > 0 || historial.vueltas.length > 0) && (
              <div className="grid md:grid-cols-2 gap-4 text-[12px]">
                <div>
                  <h3 className="font-semibold mb-1">Vueltas</h3>
                  <ul className="space-y-0.5">
                    {historial.vueltas.map((v) => (
                      <li key={v.id}>{cuando(v.termino)} · {v.limpia ? 'limpia' : `${v.incidencias} incidencia(s)`} · {v.origen}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="font-semibold mb-1">Pausas</h3>
                  {historial.pausas.length ? (
                    <ul className="space-y-0.5">
                      {historial.pausas.map((p) => (
                        <li key={p.id}>
                          {cuando(p.pausada_at)} · {p.motivo}
                          {p.reanudada_at ? ` · reanudada ${cuando(p.reanudada_at)}${p.reanudada_por ? ` por ${p.reanudada_por}` : ''}` : ' · sigue abierta'}
                        </li>
                      ))}
                    </ul>
                  ) : <p className="text-muted-foreground">Ninguna.</p>}
                </div>
              </div>
            )}
          </>
        )}

        <div className="border-t border-border pt-3 space-y-2" data-recorrido="fa-pasada-en-seco">
          <h3 className="font-semibold">Pasada en seco</h3>
          <p className="text-[12px] text-muted-foreground">
            Las mismas comprobaciones, sin guardar, pausar ni avisar a nadie. Sin fecha, desde la que usaría la auditoría
            (el día de su primera vuelta): lo de antes no cuenta, para que las cargas antiguas no pausen la facturación.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-[12px] space-y-1">
              <span className="block font-medium">Desde (opcional)</span>
              <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)}
                className="h-9 px-2 rounded-md border border-border bg-background text-sm" />
            </label>
            <button type="button" onClick={simular} disabled={simulando}
              className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
              {simulando ? 'Mirando…' : 'Hacer la pasada en seco'}
            </button>
          </div>
          {sim && (
            <div className="space-y-2">
              <p>
                Desde el {formatDateNumeric(sim.desde)} (cobros y facturas hasta el {formatDateNumeric(sim.hasta)}):{' '}
                {sim.limpia
                  ? <span className="text-success font-semibold">limpia, no pausaría nada.</span>
                  : <span className="text-warning-soft-foreground font-semibold">
                    {sim.total} incidencia(s) — {Object.entries(TIPOS).map(([k, t]) => `${t}: ${sim.resumen[k] || 0}`).join(' · ')}.
                    {sim.pausaria ? ' Encendida, pausaría la facturación.' : ' En modo aviso, solo avisaría.'}
                  </span>}
              </p>
              <ListaDeIncidencias lista={sim.incidencias} />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

// ── Ajustes (#835, gemela de CRM#1202): encender por campus y todos los ajustes desde la pantalla,
// sin tocar el .env. Antes exigía SSH + editar el .env + reiniciar la API.

type Origen = 'pantalla' | 'servidor' | 'serie';
type Con<T> = { valor: T; origen: Origen };
type AjustesGlobales = {
  dias: Con<number>;
  enviarPdf: Con<boolean>;
  auditoriaEstado: Con<'apagada' | 'aviso' | 'pausa'>;
  auditoriaCorreos: Con<string[]>;
  auditoriaDesde: Con<string | null>;
  actualizado: { en: string; por: number | null } | null;
};
type CampusAjuste = { project_id: number; campus: string; activo: boolean; origen: Origen };
type AjustesData = { global: AjustesGlobales; campus: CampusAjuste[] };
type RegistroFila = {
  id: number; action: string; created_at: string; usuario: string | null;
  details: { campos?: string[]; project_id?: number | null };
};

const ORIGEN_TEXTO: Record<Origen, string> = { pantalla: 'desde la pantalla', servidor: 'del servidor (.env)', serie: 'de serie' };

function Origencito({ o }: { o: Origen }) {
  return <span className="text-[10px] text-muted-foreground">({ORIGEN_TEXTO[o]})</span>;
}

function AjustesFacturacionAutomatica() {
  const [datos, setDatos] = useState<AjustesData | null>(null);
  const [registro, setRegistro] = useState<RegistroFila[] | null>(null);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [guardandoCampus, setGuardandoCampus] = useState<Record<number, boolean>>({});

  const [fijarDias, setFijarDias] = useState(false);
  const [dias, setDias] = useState(7);
  const [fijarPdf, setFijarPdf] = useState(false);
  const [enviarPdf, setEnviarPdf] = useState(true);
  const [fijarAuditoria, setFijarAuditoria] = useState(false);
  const [auditoriaEstado, setAuditoriaEstado] = useState<'apagada' | 'aviso' | 'pausa'>('apagada');
  const [correos, setCorreos] = useState('');
  const [fijarDesde, setFijarDesde] = useState(false);
  const [auditoriaDesde, setAuditoriaDesde] = useState('');

  const cargar = useCallback(() => {
    setCargando(true);
    client.get<AjustesData>('/facturacion-ajustes')
      .then((r) => {
        if (!r?.success || !r.data) return;
        const g = r.data.global;
        setDatos(r.data);
        setFijarDias(g.dias.origen === 'pantalla'); setDias(g.dias.valor);
        setFijarPdf(g.enviarPdf.origen === 'pantalla'); setEnviarPdf(g.enviarPdf.valor);
        setFijarAuditoria(g.auditoriaEstado.origen === 'pantalla'); setAuditoriaEstado(g.auditoriaEstado.valor);
        setCorreos((g.auditoriaCorreos.valor || []).join(', '));
        setFijarDesde(g.auditoriaDesde.origen === 'pantalla'); setAuditoriaDesde(g.auditoriaDesde.valor || '');
      })
      .catch((err) => toast({ title: 'No se pudieron cargar los ajustes', description: (err as Error)?.message, variant: 'destructive' }))
      .finally(() => setCargando(false));
    client.get<RegistroFila[]>('/facturacion-ajustes/registro?limite=20')
      .then((r) => { if (r?.success) setRegistro(r.data || []); })
      .catch(() => {});
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  async function guardar() {
    setGuardando(true);
    try {
      const body = {
        dias: fijarDias ? dias : null,
        enviarPdf: fijarPdf ? enviarPdf : null,
        auditoriaEstado: fijarAuditoria ? auditoriaEstado : null,
        auditoriaCorreos: correos.split(',').map((s) => s.trim()).filter(Boolean),
        auditoriaDesde: fijarDesde ? (auditoriaDesde || null) : null,
      };
      const r = await client.put('/facturacion-ajustes', body);
      if (!r?.success) throw new Error(r?.error || 'No se pudo guardar');
      toast({ title: 'Ajustes guardados' });
      cargar();
    } catch (err) {
      toast({ title: 'No se pudo guardar', description: (err as Error)?.message, variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  async function toggleCampus(projectId: number, next: boolean) {
    setDatos((d) => (d ? { ...d, campus: d.campus.map((c) => (c.project_id === projectId ? { ...c, activo: next } : c)) } : d));
    setGuardandoCampus((p) => ({ ...p, [projectId]: true }));
    try {
      const r = await client.patch(`/facturacion-ajustes/campus/${projectId}`, { activo: next });
      if (!r?.success) throw new Error(r?.error || 'No se pudo guardar');
    } catch (err) {
      setDatos((d) => (d ? { ...d, campus: d.campus.map((c) => (c.project_id === projectId ? { ...c, activo: !next } : c)) } : d));
      toast({ title: 'No se pudo guardar', description: (err as Error)?.message, variant: 'destructive' });
    } finally {
      setGuardandoCampus((p) => ({ ...p, [projectId]: false }));
    }
  }

  if (cargando && !datos) return null;
  if (!datos) return null;

  return (
    <section className="border-b border-border bg-card" data-recorrido="fa-ajustes">
      <h2 className="px-4 pt-5 pb-2 font-semibold text-sm flex flex-wrap items-baseline gap-x-2 lg:px-6">
        Ajustes
        <span className="text-xs font-normal text-muted-foreground">· antes solo se cambiaban por SSH + .env + reiniciar la API</span>
      </h2>
      <div className="px-4 pb-5 pt-1 space-y-5 text-sm lg:px-6">
        <div>
          <h3 className="font-semibold mb-2">Por campus</h3>
          <div className="overflow-x-auto border-t border-border [&_td:first-child]:pl-4 [&_th:first-child]:pl-4 lg:[&_td:first-child]:pl-6 lg:[&_th:first-child]:pl-6 [&_td:last-child]:pr-4 [&_th:last-child]:pr-4 lg:[&_td:last-child]:pr-6 lg:[&_th:last-child]:pr-6">
            <table className="tabla-cifras w-full text-[13px]">
              <thead className="text-xs text-muted-foreground border-b border-border">
                <tr><th className="px-3 py-2 font-medium text-left">Campus</th><th className="px-3 py-2 font-medium text-left">Factura automáticamente</th></tr>
              </thead>
              <tbody>
                {datos.campus.map((c) => (
                  <tr key={c.project_id} className="border-b border-border/50 last:border-0">
                    <td className="px-3 py-2">{c.campus}</td>
                    <td className="px-3 py-2">
                      <label className="inline-flex items-center gap-2">
                        <input type="checkbox" checked={c.activo} disabled={!!guardandoCampus[c.project_id]}
                          onChange={(e) => toggleCampus(c.project_id, e.target.checked)} />
                        <Origencito o={c.origen} />
                      </label>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="border-t border-border pt-4 space-y-3">
          <h3 className="font-semibold">Ajustes globales</h3>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={fijarDias} onChange={(e) => setFijarDias(e.target.checked)} /> Días de plazo
            </label>
            <input type="number" min={1} max={30} value={dias} disabled={!fijarDias}
              onChange={(e) => setDias(Number(e.target.value))}
              className="h-8 w-20 px-2 rounded-md border border-border bg-background text-sm disabled:opacity-50" />
            <Origencito o={datos.global.dias.origen} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={fijarPdf} onChange={(e) => setFijarPdf(e.target.checked)} /> Enviar el PDF al alumno
            </label>
            <select value={enviarPdf ? '1' : '0'} disabled={!fijarPdf} onChange={(e) => setEnviarPdf(e.target.value === '1')}
              className="h-8 px-2 rounded-md border border-border bg-background text-sm disabled:opacity-50">
              <option value="1">Sí</option><option value="0">No</option>
            </select>
            <Origencito o={datos.global.enviarPdf.origen} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={fijarAuditoria} onChange={(e) => setFijarAuditoria(e.target.checked)} /> Auditoría
            </label>
            <select value={auditoriaEstado} disabled={!fijarAuditoria}
              onChange={(e) => setAuditoriaEstado(e.target.value as 'apagada' | 'aviso' | 'pausa')}
              className="h-8 px-2 rounded-md border border-border bg-background text-sm disabled:opacity-50">
              <option value="apagada">Apagada</option>
              <option value="aviso">Solo avisa (no pausa)</option>
              <option value="pausa">Pausa la facturación</option>
            </select>
            <Origencito o={datos.global.auditoriaEstado.origen} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={fijarDesde} onChange={(e) => setFijarDesde(e.target.checked)} /> Auditar desde
            </label>
            <input type="date" value={auditoriaDesde} disabled={!fijarDesde} onChange={(e) => setAuditoriaDesde(e.target.value)}
              className="h-8 px-2 rounded-md border border-border bg-background text-sm disabled:opacity-50" />
            <Origencito o={datos.global.auditoriaDesde.origen} />
          </div>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium">Correos de más para la auditoría (además de administración)</span>
            <input type="text" value={correos} onChange={(e) => setCorreos(e.target.value)} placeholder="correo@dominio.com, otro@dominio.com"
              className="h-9 w-full px-2 rounded-md border border-border bg-background text-sm" />
          </label>

          <button type="button" onClick={guardar} disabled={guardando}
            className="h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold disabled:opacity-50">
            {guardando ? 'Guardando…' : 'Guardar ajustes'}
          </button>
        </div>

        {registro && registro.length > 0 && (
          <div className="border-t border-border pt-3">
            <h3 className="font-semibold mb-1 text-[12px]">Registro de cambios</h3>
            <ul className="space-y-0.5 text-[12px] text-muted-foreground max-h-48 overflow-y-auto">
              {registro.map((r) => (
                <li key={r.id}>
                  {cuando(r.created_at)} · {r.usuario || 'alguien'} ·{' '}
                  {r.action === 'ajuste_facturacion.campus' ? `campus #${r.details.project_id}` : (r.details.campos || []).join(', ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
