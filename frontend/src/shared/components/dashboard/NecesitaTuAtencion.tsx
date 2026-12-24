import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Certificate, Bank, ShieldWarning, ChatCircleText, Receipt, CheckCircle, Clock, UserPlus, ListChecks } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import { Button } from '@/shared/components/ui/button';

/**
 * «NECESITA TU ATENCIÓN» (rediseño, gemela de CRM#1441). Lo que espera a alguien, sacado de
 * cada pantalla y puesto en una lista, con el botón que lleva a resolverlo.
 *
 * No cuenta nada aquí: cada fila pregunta a la misma ruta que su pantalla, con
 * el mismo permiso. Sin el permiso, la fila no se pide ni sale. Si no hay nada
 * pendiente, la fila tampoco sale; si una ruta falla (un campus sin banco, una
 * empresa sin Stripe), esa fila se calla y el resto sigue.
 *
 *   · Diplomas por aprobar: `/certifex/diplomas/resumen` → pendientes (si
 *     `/certifex/emisiones/estado` dice que está conectado).
 *   · Banco por conciliar: `/cobros-externos/banco/movimientos` → porEstado.a_revisar
 *     (si `/cobros-externos/estado` dice que el banco está encendido).
 *   · Disputas abiertas: `/stripe-payments/disputas` → resumen.abiertas.
 *   · Consultas sin responder: `/consultas?estado=pendientes` → total.
 *   · Ventas sin factura: `/invoices/ventas-sin-factura` → cuántas.
 *   · Tareas vencidas: `/tasks?ver=mias&vencidas=true` (lo que lleva, supervisa o
 *     creó quien mira, sin terminar y con la fecha pasada), como «Solo vencidas».
 *   · Prospectos sin gestora: el `sin_asignar` de `/leads/stats` que Hoy ya pide;
 *     solo a quien puede asignar (`leads.assign`), que es quien lo resuelve.
 */

/*
  POSPONER (pasada 2, como la propuesta): el reloj de cada fila la aparta hasta
  mañana, en este navegador. No cambia nada en el servidor: lo pendiente sigue
  pendiente y mañana vuelve a salir. Se guarda la fecha local del día.
*/
const CLAVE_POSPUESTAS = 'hoy-atencion-pospuestas';
function hoyLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function leerPospuestas(): Record<string, string> {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE_POSPUESTAS) || '{}');
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

interface Fila {
  clave: string;
  icono: typeof Certificate;
  titulo: string;
  detalle: string;
  boton: string;
  a: string;
}

const numero = (n: number) => new Intl.NumberFormat('es-ES').format(Number(n || 0));
const plural = (n: number, uno: string, varios: string) => `${numero(n)} ${n === 1 ? uno : varios}`;

const HORA = 3600 * 1000;

interface Props {
  /** Todo con borde: en el Hoy de la gestora el azul ya es el de la fila elegida de la cola (pasada 1). */
  sinPrimario?: boolean;
  /** Prospectos abiertos sin gestora (de `/leads/stats`, que Hoy ya pide). */
  sinGestora?: number | null;
}

export default function NecesitaTuAtencion({ sinPrimario = false, sinGestora = null }: Props = {}) {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  const { can } = usePermission();
  const [filas, setFilas] = useState<Record<string, Fila | null>>({});
  const [pendientes, setPendientes] = useState(0);

  useEffect(() => {
    let vivo = true;
    const ambito = () => ponerAmbito(new URLSearchParams(), { activeProject });
    const peticiones: Array<[string, () => Promise<Fila | null>]> = [];

    if (can('diplomas.view') || can('diplomas.emit')) {
      peticiones.push(['diplomas', async () => {
        // Primero, si Certifex está conectado (esa ruta nunca falla); si no, el
        // resumen contesta 503 y no hay nada que aprobar.
        const e: any = await client.get('/certifex/emisiones/estado');
        if (!e?.data?.conectado) return null;
        const r: any = await client.get('/certifex/diplomas/resumen');
        const n = Number(r?.data?.pendientes || 0);
        return n > 0 ? {
          clave: 'diplomas', icono: Certificate,
          titulo: `Aprobar ${plural(n, 'diploma', 'diplomas')}`,
          detalle: 'Solicitudes de diploma esperando el visto bueno',
          boton: 'Revisar', a: '/matriculas/diplomas',
        } : null;
      }]);
    }
    if (can('cobros_externos.view')) {
      peticiones.push(['banco', async () => {
        // Con el banco apagado, sus rutas contestan 404: primero, si está encendido.
        const e: any = await client.get('/cobros-externos/estado');
        if (!e?.data?.santander) return null;
        const p = ambito(); p.set('estado', 'a_revisar'); p.set('limit', '1');
        const r: any = await client.get(`/cobros-externos/banco/movimientos?${p.toString()}`);
        const n = Number(r?.porEstado?.a_revisar ?? r?.data?.porEstado?.a_revisar ?? 0);
        return n > 0 ? {
          clave: 'banco', icono: Bank,
          titulo: `Conciliar ${plural(n, 'movimiento del banco', 'movimientos del banco')}`,
          detalle: 'Con un cobro propuesto que hay que confirmar',
          boton: 'Conciliar', a: '/accounting/cobros-externos',
        } : null;
      }]);
    }
    if (can('stripe.edit')) {
      peticiones.push(['disputas', async () => {
        const p = ambito(); p.set('estado', 'abiertas');
        const r: any = await client.get(`/stripe-payments/disputas?${p.toString()}`);
        const res = r?.data?.resumen || r?.resumen || {};
        const n = Number(res.abiertas || 0);
        const pronto = Number(res.vencenPronto || 0);
        return n > 0 ? {
          clave: 'disputas', icono: ShieldWarning,
          titulo: n === 1 ? 'Una disputa de Stripe abierta' : `${numero(n)} disputas de Stripe abiertas`,
          detalle: pronto > 0 ? `${plural(pronto, 'vence', 'vencen')} en pocos días` : 'Hay que responder antes de que venza el plazo',
          boton: 'Responder', a: '/accounting/disputas',
        } : null;
      }]);
    }
    if (can('consultas.view')) {
      peticiones.push(['consultas', async () => {
        const p = ambito(); p.set('estado', 'pendientes');
        const r: any = await client.get(`/consultas?${p.toString()}`);
        const d = r?.data || {};
        const n = Number(d.total ?? d.consultas?.length ?? 0);
        const ahora = Date.now();
        const viejas = (d.consultas || []).filter((c: any) => {
          const desde = Date.parse(c.espera_desde || c.entrada_at || '');
          return Number.isFinite(desde) && ahora - desde > 48 * HORA;
        }).length;
        return n > 0 ? {
          clave: 'consultas', icono: ChatCircleText,
          titulo: `${plural(n, 'consulta', 'consultas')} de alumnos sin responder`,
          detalle: viejas > 0 ? `${plural(viejas, 'lleva', 'llevan')} más de 48 h` : 'Esperando respuesta de su tutor',
          boton: 'Ver', a: '/consultas',
        } : null;
      }]);
    }
    if (can('facturas.view')) {
      peticiones.push(['facturar', async () => {
        const r: any = await client.get(`/invoices/ventas-sin-factura?${ambito().toString()}`);
        const lista = Array.isArray(r?.data) ? r.data : [];
        const n = lista.length;
        return n > 0 ? {
          clave: 'facturar', icono: Receipt,
          titulo: `${plural(n, 'venta pendiente', 'ventas pendientes')} de facturar`,
          detalle: 'Ventas con importe y sin factura',
          boton: 'Facturar', a: '/accounting/facturas',
        } : null;
      }]);
    }

    if (can('tasks.view_own') || can('tasks.view_all')) {
      peticiones.push(['tareas', async () => {
        const r: any = await client.get('/tasks?ver=mias&vencidas=true');
        const lista = Array.isArray(r?.data) ? r.data : [];
        const n = lista.length;
        return n > 0 ? {
          clave: 'tareas', icono: ListChecks,
          titulo: n === 1 ? 'Una tarea vencida' : `${numero(n)} tareas vencidas`,
          detalle: 'Tuyas o que supervisas, con la fecha límite pasada',
          boton: 'Ver tareas', a: '/tareas',
        } : null;
      }]);
    }

    setFilas({});
    setPendientes(peticiones.length);
    for (const [clave, pedir] of peticiones) {
      pedir()
        .catch(() => null)
        .then((fila) => {
          if (!vivo) return;
          setFilas((f) => ({ ...f, [clave]: fila }));
          setPendientes((n) => n - 1);
        });
    }
    return () => { vivo = false; };
    // `can` cambia de identidad en cada render; los permisos no cambian aquí.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

  const [pospuestas, setPospuestas] = useState<Record<string, string>>(leerPospuestas);
  const posponer = (clave: string) => {
    const v = { ...leerPospuestas(), [clave]: hoyLocal() };
    try { localStorage.setItem(CLAVE_POSPUESTAS, JSON.stringify(v)); } catch { /* sin almacenamiento: solo en esta vista */ }
    setPospuestas(v);
  };
  const hoy = hoyLocal();

  // «Sin gestora» no pide nada: el número llega de Hoy. En ISEIE Prospectos vive en /leads.
  const nSinGestora = Number(sinGestora || 0);
  const filaSinGestora: Fila | null = can('leads.assign') && nSinGestora > 0 ? {
    clave: 'sin_gestora', icono: UserPlus,
    titulo: `${plural(nSinGestora, 'prospecto', 'prospectos')} sin gestora`,
    detalle: 'Abiertos y sin nadie que los lleve',
    boton: 'Asignar', a: '/leads?qf=sin-gestora',
  } : null;

  const visibles = ['tareas', 'sin_gestora', 'diplomas', 'banco', 'disputas', 'consultas', 'facturar']
    .map((k) => (k === 'sin_gestora' ? filaSinGestora : filas[k]))
    .filter((f): f is Fila => !!f)
    .filter((f) => pospuestas[f.clave] !== hoy);
  const cargando = pendientes > 0;

  return (
    // Rediseño: sin tarjeta; es la columna de la izquierda, con el título a
    // 16/24 y filas de 12/24 separadas por una raya fina (16 a los lados en el móvil).
    <section aria-labelledby="hoy-atencion-titulo" data-recorrido="hoy-atencion" className="bg-card">
      <h2 id="hoy-atencion-titulo" className="px-4 pb-1.5 pt-4 text-sm font-semibold lg:px-6">Necesita tu atención</h2>
      {visibles.length > 0 && (
        <ul>
          {visibles.map((f, i) => (
            <li key={f.clave} className="grid grid-cols-[28px_1fr_auto_auto] items-center gap-3 border-b border-border/60 px-4 py-3 lg:px-6">
              <span className="grid h-7 w-7 place-items-center rounded-md bg-muted text-muted-foreground">
                <f.icono size={16} aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{f.titulo}</p>
                <p className="truncate text-sm text-muted-foreground">{f.detalle}</p>
              </div>
              {/* Un solo botón azul por zona: el de la primera fila (ninguno con `sinPrimario`). */}
              <Button type="button" size="sm" variant={i === 0 && !sinPrimario ? 'default' : 'outline'} onClick={() => navigate(f.a)}>
                {f.boton}
              </Button>
              <button
                type="button"
                onClick={() => posponer(f.clave)}
                title="Posponer hasta mañana"
                aria-label={`Posponer hasta mañana: ${f.titulo}`}
                className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Clock size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {cargando && visibles.length === 0 && (
        <div className="space-y-2 px-4 py-3 lg:px-6" aria-hidden="true">
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
          <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      )}
      {!cargando && visibles.length === 0 && (
        <p className="flex items-center gap-2 border-b border-border/60 px-4 py-3 text-sm text-muted-foreground lg:px-6">
          <CheckCircle size={16} className="text-success" aria-hidden="true" />
          Nada pendiente por aquí. Todo al día.
        </p>
      )}
    </section>
  );
}
