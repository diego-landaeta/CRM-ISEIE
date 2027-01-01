import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import PageHeader from '@/shared/components/ui/PageHeader';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import VerComoFunciona from '@/shared/components/ui/VerComoFunciona';
// El recorrido del día a día (#941, tanda J); el de arriba es para probar la función.
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { ponerAmbito, TODOS_LOS_PROYECTOS } from '@/shared/lib/ambitoInforme';
import { formatCurrency, formatDateShort } from '@/shared/lib/format';
import { ArrowsClockwise, CheckCircle, UploadSimple, XCircle } from '@phosphor-icons/react';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import Pestanas from '@/shared/components/ui/Pestanas';
import Chip from '@/shared/components/ui/Chip';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import { APILADA, MOVIL } from '@/modules/accounting/lib/tablaMovil';
import { Button } from '@/shared/components/ui/button';
import {
  cobrosExternosApi, type CobroPaypal, type EstadoCobrosExternos, type ExtractoBanco, type MovimientoBanco,
} from '../api/cobrosExternos.api';

/*
  REGISTRO AUTOMÁTICO DE COBROS (#766): PayPal y los extractos del banco.

  PayPal entra solo (sondeo y webhook) y aquí se ve qué se ha enlazado y qué
  no. Del banco se sube el extracto y aquí se deciden los abonos dudosos: el
  CRM solo enlaza solo cuando hay UN candidato y casan nombre e importe.

  Cada parte va detrás de su interruptor (Configuración › Módulos y tareas
  programadas); apagada, la pestaña dice dónde se enciende y no enseña nada más.
*/

type Pestana = 'paypal' | 'banco';

function errorDe(e: unknown): string {
  const err = e as { data?: { error?: string }; message?: string };
  return err?.data?.error || err?.message || 'Error desconocido';
}

export default function CobrosExternosPage() {
  const { activeProject, activeIssuerId } = useProjectContext() as {
    activeProject: { id?: number | null; nombre?: string };
    activeIssuerId?: number | null;
  };
  const { can } = usePermission();
  const puedeEditar = can('cobros_externos.edit');
  const campus = activeProject?.id && activeProject.id !== TODOS_LOS_PROYECTOS && !activeIssuerId ? activeProject.id : null;
  const [estado, setEstado] = useState<EstadoCobrosExternos | null>(null);
  const [pestana, setPestana] = useState<Pestana>('paypal');

  useEffect(() => {
    cobrosExternosApi.estado()
      .then((r) => {
        const e = r.data || { paypal: false, santander: false };
        setEstado(e);
        if (!e.paypal && e.santander) setPestana('banco');
      })
      .catch(() => setEstado({ paypal: false, santander: false }));
  }, []);

  const qs = useCallback((extra: Record<string, string> = {}) =>
    ponerAmbito(new URLSearchParams(extra), { activeIssuerId, activeProject }), [activeIssuerId, activeProject]);

  return (
    // Rediseño #1441: de borde a borde. Las dos vistas con Pestanas, los filtros en
    // una barra y los cobros en tabla o en filas.
    <Pantalla>
      <PageHeader
        title="Cobros de PayPal y del banco"
        subtitle="Lo que entra por PayPal se registra solo en su venta. Del banco se sube el extracto y se deciden los abonos dudosos."
        actions={estado && (
          // El recorrido para probar la pestaña abierta (CRM-ISEIE#522).
          <div className="flex flex-wrap items-center gap-2">
            <VerRecorrido id="cobros-externos" />
            <VerComoFunciona
              id={pestana === 'paypal' ? 'cobros-paypal' : 'extractos-banco'}
              apagada={pestana === 'paypal' ? !estado.paypal : !estado.santander}
            />
          </div>
        )}
      />
      <div className="bg-card px-4 lg:px-6 border-b border-border" data-recorrido="cobros-pestanas">
        <Pestanas<Pestana>
          pestanas={[{ clave: 'paypal', texto: 'PayPal' }, { clave: 'banco', texto: 'Banco (extractos)' }]}
          activa={pestana} onCambiar={setPestana} etiqueta="Cobros externos" className="border-b-0" />
      </div>
      {!estado ? (
        <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando…</p>
      ) : pestana === 'paypal' ? (
        estado.paypal
          ? <PestanaPaypal qs={qs} campus={campus} puedeEditar={puedeEditar} />
          : <Apagado que="PayPal está apagado" modulo="Cobros de PayPal" puedeEncender={can('tareas_programadas.edit')} />
      ) : (
        estado.santander
          ? <PestanaBanco qs={qs} campus={campus} puedeEditar={puedeEditar} />
          : <Apagado que="Los extractos del banco están apagados" modulo="Extractos del banco (Santander)" puedeEncender={can('tareas_programadas.edit')} />
      )}
    </Pantalla>
  );
}

/** Dónde se enciende. El enlace, solo a quien puede entrar en esa pantalla. */
function Apagado({ que, modulo, puedeEncender }: { que: string; modulo: string; puedeEncender: boolean }) {
  const donde = 'Configuración › Módulos y tareas programadas';
  return (
    <div className="border-b border-border bg-card px-4 py-6 text-sm text-muted-foreground lg:px-6">
      {que}. {puedeEncender ? 'Se enciende' : 'Un super admin puede encenderlo'} en{' '}
      {puedeEncender
        ? <Link to="/configuracion/tareas-programadas" className="text-primary hover:underline">{donde}</Link>
        : donde}
      , en «{modulo}».
    </div>
  );
}

/** Un número de venta para enlazar a mano. `recorrido`: su anclaje para «Ver cómo funciona». */
function EnlazarAVenta({ alEnlazar, recorrido }: { alEnlazar: (conversionId: number) => Promise<void>; recorrido?: string }) {
  const [venta, setVenta] = useState('');
  const [enviando, setEnviando] = useState(false);
  const id = Number(venta);
  return (
    <span className="inline-flex items-center gap-1" data-recorrido={recorrido}>
      <input value={venta} onChange={(e) => setVenta(e.target.value.replace(/\D/g, ''))} placeholder="Nº venta"
        className="h-7 w-20 rounded-[7px] border border-border bg-card px-2 text-sm" aria-label="Número de venta" />
      <Button size="sm" variant="outline" disabled={!id || enviando}
        onClick={async () => { setEnviando(true); try { await alEnlazar(id); setVenta(''); } finally { setEnviando(false); } }}>
        Enlazar
      </Button>
    </span>
  );
}

// ─── PayPal ─────────────────────────────────────────────────────────────────
function PestanaPaypal({ qs, campus, puedeEditar }: { qs: (e?: Record<string, string>) => URLSearchParams; campus: number | null; puedeEditar: boolean }) {
  const [filas, setFilas] = useState<CobroPaypal[]>([]);
  const [enlazado, setEnlazado] = useState<'' | 'si' | 'no'>('no');
  const [cargando, setCargando] = useState(true);
  const [sincronizando, setSincronizando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await cobrosExternosApi.paypal(qs({ limit: '100', ...(enlazado ? { enlazado } : {}) }));
      setFilas(r.data || []);
    } catch (e) {
      toast({ title: 'No se han podido traer los cobros', description: errorDe(e), variant: 'destructive' });
    } finally { setCargando(false); }
  }, [qs, enlazado]);
  useEffect(() => { cargar(); }, [cargar]);

  async function sincronizar() {
    if (!campus) return;
    setSincronizando(true);
    try {
      const r = await cobrosExternosApi.sincronizarPaypal(campus);
      toast({ title: 'PayPal sincronizado', description: `${r.data?.importados ?? 0} cobros leídos, ${r.data?.enlazados ?? 0} registrados en su venta.` });
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido sincronizar', description: errorDe(e), variant: 'destructive' });
    } finally { setSincronizando(false); }
  }

  async function enlazar(id: number, conversionId: number) {
    try {
      await cobrosExternosApi.enlazarPaypal(id, conversionId);
      toast({ title: 'Cobro registrado en la venta', description: `Venta ${conversionId}. Queda en la cola de facturación.` });
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido enlazar', description: errorDe(e), variant: 'destructive' });
    }
  }

  return (
    <div>
      <div className="fila-desliza flex flex-wrap items-center gap-2 border-b border-border px-4 py-2.5 lg:px-6">
        <select value={enlazado} onChange={(e) => setEnlazado(e.target.value as '' | 'si' | 'no')}
          data-recorrido="paypal-filtro" aria-label="Qué cobros ver"
          className="h-8 rounded-[7px] border border-border bg-card px-2.5 text-sm">
          <option value="no">Sin registrar en una venta</option>
          <option value="si">Registrados en su venta</option>
          <option value="">Todos</option>
        </select>
        {puedeEditar && (
          <Button variant="outline" onClick={sincronizar} disabled={!campus || sincronizando} data-recorrido="paypal-sincronizar"
            title={campus ? 'Traer ahora los cobros de PayPal de este campus' : 'Elige un campus arriba para sincronizar'}>
            <ArrowsClockwise size={14} weight="bold" /> {sincronizando ? 'Sincronizando…' : 'Sincronizar'}
          </Button>
        )}
      </div>
      <div className="border-b border-border bg-card" data-recorrido="paypal-tabla">
        <div className={APILADA}><Tabla>
          <thead>
            <tr>
              <Th>Fecha</Th>
              <Th>Cliente</Th>
              <Th numero>Importe</Th>
              <Th>Estado</Th>
              <Th>Venta</Th>
            </tr>
          </thead>
          <tbody>
            {cargando ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted-foreground"><span className="block max-sm:sticky max-sm:left-4 max-sm:w-[calc(100vw-2rem)]">Cargando…</span></td></tr>
            ) : !filas.length ? (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-sm text-muted-foreground"><span className="block max-sm:sticky max-sm:left-4 max-sm:w-[calc(100vw-2rem)]">No hay cobros con este filtro.</span></td></tr>
            ) : filas.map((f) => (
              <Fila key={f.id}>
                <Td className={MOVIL.dato}>{formatDateShort(f.paypal_created_at)}</Td>
                <Td className={`h-12 ${MOVIL.nombre}`}>
                  <div className="max-w-80 truncate font-medium" title={f.lead_nombre || f.customer_name || undefined}>{f.lead_nombre || f.customer_name || '—'}</div>
                  <div className="max-w-80 truncate text-xs text-muted-foreground" title={f.customer_email || undefined}>{f.customer_email || 'Sin correo'}{f.custom_id ? ` · ${f.custom_id}` : ''}</div>
                </Td>
                <Td numero className={MOVIL.cifra}>
                  {f.tipo === 'reembolso' ? '−' : ''}{f.currency === 'EUR' ? formatCurrency(Number(f.amount)) : `${f.amount} ${f.currency}`}
                </Td>
                <Td className="text-xs">{f.tipo === 'reembolso' ? 'Reembolso' : f.status === 'completed' ? 'Cobrado' : f.status}</Td>
                <Td className="max-sm:!order-4">
                  {f.conversion_payment_id && f.conversion_id ? (
                    <Link to={`/ventas/${f.conversion_id}`} className="text-primary hover:underline">
                      Venta {f.conversion_id}{f.producto_contratado ? ` · ${f.producto_contratado}` : ''}
                    </Link>
                  ) : f.tipo === 'cobro' && f.status === 'completed' && f.currency === 'EUR' && puedeEditar ? (
                    <EnlazarAVenta recorrido="paypal-enlazar" alEnlazar={(v) => enlazar(f.id, v)} />
                  ) : <span className="text-xs text-muted-foreground">—</span>}
                </Td>
              </Fila>
            ))}
          </tbody>
        </Tabla></div>
      </div>
    </div>
  );
}

// ─── Banco ──────────────────────────────────────────────────────────────────
const ESTADOS: Array<[MovimientoBanco['estado'], string]> = [
  ['a_revisar', 'A revisar'], ['sin_candidato', 'Sin candidato'], ['enlazado', 'Registrados'], ['descartado', 'Descartados'],
];

function PestanaBanco({ qs, campus, puedeEditar }: { qs: (e?: Record<string, string>) => URLSearchParams; campus: number | null; puedeEditar: boolean }) {
  const [estado, setEstado] = useState<MovimientoBanco['estado']>('a_revisar');
  const [filas, setFilas] = useState<MovimientoBanco[]>([]);
  const [porEstado, setPorEstado] = useState<Record<string, number>>({});
  const [extractos, setExtractos] = useState<ExtractoBanco[]>([]);
  const [cargando, setCargando] = useState(true);
  const [subiendo, setSubiendo] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const [m, e] = await Promise.all([
        cobrosExternosApi.movimientos(qs({ estado, limit: '100' })),
        cobrosExternosApi.extractos(qs()),
      ]);
      setFilas(m.data || []);
      setPorEstado(m.porEstado || {});
      setExtractos(e.data || []);
    } catch (err) {
      toast({ title: 'No se han podido traer los movimientos', description: errorDe(err), variant: 'destructive' });
    } finally { setCargando(false); }
  }, [qs, estado]);
  useEffect(() => { cargar(); }, [cargar]);

  async function subir(fichero: File | undefined) {
    if (!fichero || !campus) return;
    setSubiendo(true);
    try {
      const r = await cobrosExternosApi.subirExtracto(campus, fichero);
      const d = r.data;
      toast({
        title: 'Extracto subido',
        description: d ? `${d.nuevos} ${Number(d.nuevos) === 1 ? 'abono nuevo' : 'abonos nuevos'}: ${d.enlazados} registrados, ${d.yaApuntados} ya estaban apuntados, `
          + `${d.aRevisar} a revisar, ${d.sinCandidato} sin candidato${d.repetidos ? `, ${d.repetidos} repetidos de otro extracto` : ''}.` : undefined,
      });
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido subir', description: errorDe(e), variant: 'destructive' });
    } finally { setSubiendo(false); }
  }

  async function confirmar(id: number, conversionId: number) {
    try {
      await cobrosExternosApi.confirmar(id, conversionId);
      toast({ title: 'Cobro registrado en la venta', description: `Venta ${conversionId}. Queda en la cola de facturación.` });
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido registrar', description: errorDe(e), variant: 'destructive' });
    }
  }

  async function descartar(id: number) {
    if (!window.confirm('¿Descartar este abono? No se registrará en ninguna venta.')) return;
    try {
      await cobrosExternosApi.descartar(id);
      await cargar();
    } catch (e) {
      toast({ title: 'No se ha podido descartar', description: errorDe(e), variant: 'destructive' });
    }
  }

  // El último extracto, a la vista; los anteriores, plegados.
  const lineaExtracto = (x: (typeof extractos)[number]) => (
    <p key={x.id}>
      {formatDateShort(x.created_at)} · {x.nombre_fichero || x.formato.toUpperCase()} {x.cuenta ? `(${x.cuenta})` : ''} ·
      {' '}{x.abonos_nuevos} {Number(x.abonos_nuevos) === 1 ? 'abono nuevo' : 'abonos nuevos'}, {x.enlazados} registrados, {x.a_revisar} a revisar
      {x.subido_por_nombre ? ` · ${x.subido_por_nombre}` : ''}
    </p>
  );

  return (
    <div>
      {puedeEditar && (
        <Seccion titulo="Subir un extracto" data-recorrido="banco-subir">
        <div className="space-y-2 text-sm">
          <p className="text-xs text-muted-foreground">
            Fichero Norma 43 («Cuaderno 43») o CSV de movimientos. Solo se leen los abonos, y subirlo dos veces no duplica nada.
          </p>
          <label className={`inline-flex h-8 items-center gap-1.5 rounded-[7px] bg-primary px-3 text-sm font-medium text-primary-foreground ${!campus || subiendo ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}`}>
            <UploadSimple size={14} weight="bold" /> {subiendo ? 'Subiendo…' : 'Elegir fichero'}
            <input type="file" accept=".n43,.aeb,.aeb43,.q43,.txt,.csv,.dat" className="hidden" disabled={!campus || subiendo}
              onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {!campus && <p className="text-xs text-warning-soft-foreground">Elige un campus arriba: el extracto se sube a un campus.</p>}
          {!!extractos.length && (
            <div className="pt-2 text-xs text-muted-foreground">
              {lineaExtracto(extractos[0])}
              {extractos.length > 1 && (
                <details>
                  <summary className="mt-1 cursor-pointer select-none font-medium text-foreground">Ver los anteriores</summary>
                  <div className="mt-1 space-y-1">{extractos.slice(1, 5).map(lineaExtracto)}</div>
                </details>
              )}
            </div>
          )}
        </div>
        </Seccion>
      )}

      <div className="fila-desliza flex flex-wrap gap-1.5 border-b border-border px-4 py-2.5 lg:px-6" data-recorrido="banco-estados">
        {ESTADOS.map(([k, label]) => (
          <Chip key={k} onClick={() => setEstado(k)} activo={estado === k} aria-pressed={estado === k}>
            {label} {porEstado[k] ? `(${porEstado[k]})` : ''}
          </Chip>
        ))}
      </div>

      <div className="border-b border-border bg-card">
        {cargando ? (
          <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando…</p>
        ) : !filas.length ? (
          <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">No hay abonos en este estado.</p>
        ) : filas.map((m) => (
          <div key={m.id} className="border-b border-border/60 px-4 py-3 text-sm transition-colors last:border-b-0 hover:bg-muted/40 lg:px-6">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="font-semibold tabular-nums">{formatCurrency(Number(m.importe))}</span>
              <span className="text-xs text-muted-foreground">{formatDateShort(m.fecha_operacion)}{m.cuenta ? ` · ${m.cuenta}` : ''}</span>
              <span className="flex-1 min-w-0 break-words">{m.concepto || m.referencia || '(sin concepto)'}</span>
            </div>
            {m.estado === 'enlazado' && m.conversion_id && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-success-soft-foreground">
                <CheckCircle size={12} weight="fill" />
                <Link to={`/ventas/${m.conversion_id}`} className="hover:underline">
                  Venta {m.conversion_id}{m.lead_nombre ? ` · ${m.lead_nombre}` : ''}
                </Link>
                {m.link_method?.includes('dedup') ? ' · ya estaba apuntado a mano' : m.link_method === 'auto' ? ' · registrado solo' : ''}
              </p>
            )}
            {m.estado === 'descartado' && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                <XCircle size={12} /> {m.link_method === 'auto_liquidacion' ? 'Liquidación de Stripe o PayPal: cada cobro ya entra por su lado.' : 'Descartado a mano.'}
              </p>
            )}
            {(m.estado === 'a_revisar' || m.estado === 'sin_candidato') && puedeEditar && (
              <div className="mt-2 flex flex-wrap items-center gap-2" data-recorrido="banco-acciones">
                {m.candidatos.map((c) => (
                  <button key={c.conversion_id} onClick={() => confirmar(m.id, c.conversion_id)}
                    title={`Coincide en: ${c.motivos.join(' e ')}`}
                    className="min-h-7 rounded-md border border-border bg-card px-2.5 py-1 text-left text-xs hover:bg-muted">
                    Es de {c.nombre} · venta {c.conversion_id}{c.pendiente > 0 ? ` · faltan ${formatCurrency(c.pendiente)}` : ''}
                    {c.motivos.length === 2 ? ' · Coincide en todo' : ''}
                  </button>
                ))}
                <EnlazarAVenta alEnlazar={(v) => confirmar(m.id, v)} />
                <button onClick={() => descartar(m.id)}
                  className="h-7 rounded-[7px] px-2.5 text-xs text-destructive hover:bg-destructive-soft">
                  Descartar
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
