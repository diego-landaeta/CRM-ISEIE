import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CaretRight } from '@phosphor-icons/react';
import Chip from '@/shared/components/ui/Chip';
import Persona from '@/shared/components/ui/Persona';
import { Badge } from '@/shared/components/ui/badge';
import { Seccion } from '@/shared/components/ui/Seccion';
import usePermission from '@/shared/hooks/usePermission';
import { cn } from '@/shared/lib/utils';
import { alumnosApi, type AlumnosDeFormacion as Datos } from '../api/alumnos.api';
import {
  fechaCorta, filtrarAlumnos, rutaDeVenta, textoEstado, TEXTO_PAGO, type FiltroAlumnos,
} from '../lib/alumnosFormacion';

/**
 * La sección «Alumnos» de la ficha de una formación (CRM#1113): cuántos tiene
 * activos, terminados y en total; de los activos, cómo van de pagos; y la lista
 * con su gestora, la venta, hasta cuándo tiene acceso y su estado de pago, que
 * lleva a la venta.
 *
 * Activo = venta no anulada ni devuelta cuyo acceso sigue vigente. El fin del
 * acceso lo calcula el servidor: fin de la formación, su duración publicada, o la
 * regla del campus por tipo (se cambia en la lista de Formaciones).
 *
 * Con el permiso `products.alumnos` y el alcance de Ventas: la gestora, los suyos.
 */

// El estado del pago, en una píldora.
const PILDORA_PAGO = { al_dia: 'exito', pendiente: 'aviso', impago: 'destructive' } as const;

const FILTROS: Array<{ id: FiltroAlumnos; texto: string }> = [
  { id: 'activos', texto: 'Activos' },
  { id: 'impago', texto: 'Con impago' },
  { id: 'pendiente', texto: 'Cuotas pendientes' },
  { id: 'terminados', texto: 'Terminados' },
  { id: 'baja', texto: 'De baja' },
  { id: 'todos', texto: 'Todos' },
];

export default function AlumnosDeFormacion({ productId, campusId }: { productId: number; campusId: number }) {
  const { can } = usePermission();
  const puede = can('products.alumnos');
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [filtro, setFiltro] = useState<FiltroAlumnos>('activos');

  useEffect(() => {
    if (!puede) return undefined;
    let vivo = true;
    setCargando(true);
    setError(null);
    alumnosApi.deFormacion(productId, campusId)
      .then((r) => { if (vivo) setDatos(r.data ?? null); })
      .catch((e) => { if (vivo) setError((e as Error).message); })
      .finally(() => { if (vivo) setCargando(false); });
    return () => { vivo = false; };
  }, [puede, productId, campusId]);

  const lista = useMemo(() => filtrarAlumnos(datos?.alumnos ?? [], filtro), [datos, filtro]);

  if (!puede) return null;
  const r = datos?.resumen;

  return (
    <Seccion
      titulo={(
        <>
          Alumnos
          {datos?.solo_lo_suyo && <>{' '}<span className="font-normal text-muted-foreground">(solo los de tus ventas)</span></>}
        </>
      )}
      sinRelleno
    >
      {error && <p className="bg-destructive-soft px-4 py-2.5 text-[13px] text-destructive-soft-foreground lg:px-6" role="alert">{error}</p>}
      {cargando && !datos && <p className="px-4 pb-4 text-[13px] text-muted-foreground lg:px-6">Cargando…</p>}

      {r && (
        <>
          <dl className="grid grid-cols-3 gap-x-4 gap-y-2 px-4 pb-1 pt-1 sm:flex sm:flex-wrap sm:gap-x-8 lg:px-6">
            <Dato etiqueta="Activos" valor={r.activos} />
            <Dato etiqueta="Terminados" valor={r.terminados} />
            <Dato etiqueta="De baja" valor={r.baja ?? 0} />
            <Dato etiqueta="Total" valor={r.total} />
            <Dato etiqueta="Al día" valor={r.al_dia} />
            <Dato etiqueta="Cuotas pendientes" valor={r.pendiente} />
            <Dato etiqueta="Impago" valor={r.impago} peligro={r.impago > 0} />
          </dl>
          <details className="px-4 text-[13px] text-muted-foreground lg:px-6">
            <summary className="inline-flex cursor-pointer py-1.5 font-medium hover:text-foreground">Cómo se cuenta</summary>
            <p className="max-w-3xl pb-2 leading-relaxed">
              Activo: venta sin anular ni devolver, sin baja y con el acceso vigente (la baja se apunta en la venta y cuenta desde su fecha). El acceso acaba con la fecha de fin de la formación, su
              duración publicada o, sin ellas, la regla del campus (curso {datos.regla.curso}, diplomado {datos.regla.diplomado},
              máster {datos.regla.master} meses{datos.regla.configurada ? '' : ', la de serie'}). El estado de pago es de los activos:
              impago = una cuota vencida sin cobrar.
              {r.fuera > 0 && ` No cuentan ${r.fuera} con la venta anulada o devuelta.`}
            </p>
          </details>

          <div className="flex gap-1.5 overflow-x-auto px-4 py-2 sin-barra lg:px-6" role="group" aria-label="Qué alumnos ver">
            {FILTROS.map((f) => (
              <Chip key={f.id} activo={filtro === f.id} aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>{f.texto}</Chip>
            ))}
          </div>

          {lista.length === 0 ? (
            <p className="border-t border-border/60 px-4 py-6 text-center text-[13px] text-muted-foreground lg:px-6">
              {datos.alumnos.length ? 'Ningún alumno con este filtro.' : 'Esta formación aún no tiene ventas.'}
            </p>
          ) : (
            <ul className="divide-y divide-border/60 border-t border-border/60" aria-label="Alumnos de la formación">
              {lista.map((a) => (
                <li key={`${a.lead_id ?? 'v'}-${a.venta_id}`}>
                  <Link to={rutaDeVenta(a.venta_id)}
                    className="flex items-center gap-3 px-4 py-2 text-[13.5px] transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6">
                    <span className="flex min-w-0 flex-1 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                      <Persona
                        nombre={a.nombre || a.email || `Venta ${a.venta_id}`}
                        debajo={[a.gestora || 'Sin gestora', a.fecha_venta ? `venta ${fechaCorta(a.fecha_venta)}` : null].filter(Boolean).join(' · ')}
                        className="sm:flex-1"
                      />
                      <span className="flex flex-wrap items-center gap-1.5 max-sm:pl-[42px] sm:shrink-0">
                        <span className="text-[13px] text-muted-foreground" title={a.detalle_fin}>
                          {a.fin_acceso ? `${a.estado === 'terminado' ? 'Acabó' : a.estado === 'baja' ? 'Baja el' : 'Hasta'} ${fechaCorta(a.fin_acceso)}` : 'Sin fecha'}
                        </span>
                        <Badge variant={a.estado === 'activo' ? 'default' : a.estado === 'baja' ? 'aviso' : 'secondary'}>{textoEstado(a)}</Badge>
                        {a.estado === 'activo' && a.fecha_baja && <Badge variant="aviso">Baja el {fechaCorta(a.fecha_baja)}</Badge>}
                        {a.pago && a.estado === 'activo' && <Badge variant={PILDORA_PAGO[a.pago]}>{TEXTO_PAGO[a.pago]}</Badge>}
                      </span>
                    </span>
                    <CaretRight size={16} aria-label="Abrir la venta" className="shrink-0 text-tenue" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Seccion>
  );
}

function Dato({ etiqueta, valor, peligro }: { etiqueta: string; valor: number; peligro?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-[12.5px] text-muted-foreground">{etiqueta}</dt>
      <dd className={cn('text-[15px] font-semibold tabular-nums', peligro && 'text-destructive')}>{valor}</dd>
    </div>
  );
}
