import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { WarningCircle, UserMinus, ClockCountdown } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { useProjectContext } from '@/contexts/ProjectContext';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import usePermission from '@/shared/hooks/usePermission';
import { cn } from '@/shared/lib/utils';

/**
 * LAS CIFRAS DE HOY (gemela de CRM#884; #534 del 360, parte 5; rediseño, gemela de
 * CRM#1441). Una franja de cuatro cifras,
 * cada una con su nombre y su recuento: lo cobrado, las cuotas vencidas, los
 * prospectos nuevos (con las dos alertas, que llevan a Prospectos filtrado) y las
 * ventas nuevas.
 *
 * DE DÓNDE SALE CADA UNA, sin contar nada aquí:
 *   · Cobrado y ventas nuevas: `/informes/mi-puesto`, lo mismo que «El equipo
 *     este mes». A quien manda, el total del equipo con «Sin gestora»; a una
 *     gestora, lo suyo.
 *   · Cuotas vencidas: `/accounting/receivable`, lo mismo que «Cuentas por
 *     cobrar» (a una gestora, las suyas), con su permiso.
 *   · Prospectos y las dos alertas: `/leads/stats` y `/leads/today`, que ya pide
 *     el Dashboard. Cada alerta usa en el servidor la misma condición que el
 *     filtro de la lista a la que lleva, así que la cifra y la lista cuadran.
 *     En ISEIE los filtros rápidos los hace el servidor (`?qf=`, `filtrosRapidos.ts`).
 *
 * Lo facturado del mes ya no va aquí: está en «Productos vendidos · Mes», de la
 * misma consulta (`/ventas/facturado`), justo debajo.
 */

export interface CifrasDeHoyProps {
  /** De `/leads/stats` (ya normalizado). */
  stats: { sin_asignar?: number } | null;
  /** De `/leads/today`. */
  today: { nuevos_hoy?: number; nuevos_mes?: number; inactivos?: number } | null;
  /** En la columna de la derecha (la de una gestora): de dos en dos, sin franja. */
  enPanel?: boolean;
}

interface Cifras { cobrado: number; cobros: number; ventas: number; vendido: number }

const euros = (n: number) =>
  new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', maximumFractionDigits: 0 })
    .format(Number(n || 0));
const numero = (n: number) => new Intl.NumberFormat('es-ES').format(Number(n || 0));
const cuantos = (n: number, uno: string, varios: string) => `${numero(n)} ${Number(n) === 1 ? uno : varios}`;

function Tarjeta({ titulo, cifra, detalle, ayuda }: { titulo: string; cifra: string; detalle: ReactNode; ayuda: string }) {
  return (
    // Rediseño (gemela de CRM#1441): una celda de la franja, 14 px arriba y abajo y 24 a los lados
    // (16 en el móvil). Las rayas entre celdas las pone la franja.
    <div className="min-w-0 px-4 py-3.5 lg:px-6" title={ayuda}>
      <p className="truncate text-[12.5px] text-muted-foreground">{titulo}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums leading-tight tracking-[-0.01em]">{cifra}</p>
      <div className="truncate text-xs text-tenue">{detalle}</div>
    </div>
  );
}

/** Una alerta dentro de «Prospectos nuevos»: la cifra y lo que cuenta, y lleva a la lista filtrada. */
function Alerta({ icono: Icono, cifra, texto, ayuda, onClick }: {
  icono: typeof WarningCircle; cifra: number; texto: string; ayuda: string; onClick: () => void;
}) {
  const hay = cifra > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      title={ayuda}
      className={cn(
        'inline-flex items-center gap-1 rounded px-0.5 text-xs transition-colors hover:text-foreground hover:underline',
        hay ? 'text-warning-soft-foreground' : 'text-tenue',
      )}
    >
      <Icono size={12} aria-hidden="true" />
      <span className="tabular-nums font-medium">{numero(cifra)}</span>
      <span>{texto}</span>
    </button>
  );
}

interface Vencidas { importe: number; personas: number }

export default function CifrasDeHoy({ stats, today, enPanel = false }: CifrasDeHoyProps) {
  const navigate = useNavigate();
  const { can } = usePermission();
  const veCobros = can('accounting.por_cobrar');
  const { activeProject } = useProjectContext();
  const [mes, setMes] = useState<Cifras | null>(null);
  const [vencidas, setVencidas] = useState<Vencidas | null>(null);

  useEffect(() => {
    let vivo = true;
    const p = ponerAmbito(new URLSearchParams(), { activeProject });
    client.get(`/informes/mi-puesto?${p.toString()}`)
      .then((r: any) => {
        if (!vivo || !r?.success) return;
        const d = r.data;
        // Quien manda: el total (con «Sin gestora»). Una gestora: lo suyo.
        const fuente = d?.total || d;
        setMes({
          cobrado: Number(fuente?.cobrado || 0),
          cobros: Number(fuente?.cobros || 0),
          ventas: Number(fuente?.ventas || 0),
          vendido: Number(fuente?.vendido || 0),
        });
      })
      // Sin ruido: si falla, las tarjetas de dinero no salen y el resto sí.
      .catch(() => { if (vivo) setMes(null); });
    return () => { vivo = false; };
    // Por el id del campus y no por el objeto: el contexto lo rehace en cada carga.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeProject?.id]);

  useEffect(() => {
    if (!veCobros) return undefined;
    let vivo = true;
    const p = ponerAmbito(new URLSearchParams(), { activeProject });
    client.get(`/accounting/receivable?${p.toString()}`)
      .then((r: any) => {
        if (!vivo || !r?.success) return;
        const filas = (r.data?.items || []).filter((x: any) => x.vencido);
        const gente = new Set(filas.map((x: any) => x.lead_id ?? `c-${x.conversion_id}`));
        setVencidas({ importe: Number(r.data?.resumen?.total_vencido || 0), personas: gente.size });
      })
      .catch(() => { if (vivo) setVencidas(null); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veCobros, activeProject?.id]);

  return (
    // `data-recorrido`: los sitios que señala el recorrido de «Hoy» (#611).
    // Rediseño (gemela de CRM#1441): una franja a todo el ancho, con raya abajo y una fina entre
    // celdas. En el móvil (y en la columna de una gestora) van de dos en dos.
    <section
      aria-label="Las cifras de hoy"
      data-recorrido="hoy-cifras"
      className={cn(
        'grid grid-cols-2 bg-card [&>*]:border-border/60',
        enPanel
          ? '[&>*]:border-b [&>*:nth-child(odd)]:border-r [&>*:last-child:nth-child(odd)]:col-span-2 [&>*:last-child:nth-child(odd)]:border-r-0'
          : 'border-b border-border max-lg:[&>*]:border-b max-lg:[&>*:nth-child(odd)]:border-r max-lg:[&>*:last-child:nth-child(odd)]:col-span-2 max-lg:[&>*:last-child:nth-child(odd)]:border-r-0 lg:flex lg:[&>*+*]:border-l lg:[&>*]:flex-1',
      )}
    >
      {mes && (
        <Tarjeta
          titulo="Cobrado"
          cifra={euros(mes.cobrado)}
          detalle={`${cuantos(mes.cobros, 'cobro', 'cobros')} · este mes`}
          ayuda="Los pagos registrados este mes, por su fecha de cobro."
        />
      )}
      {vencidas && (
        <Tarjeta
          titulo="Cuotas vencidas"
          cifra={euros(vencidas.importe)}
          detalle={cuantos(vencidas.personas, 'persona', 'personas')}
          ayuda="Lo que ya venció y no se ha cobrado: cuotas y pagos únicos, como en «Cuentas por cobrar»."
        />
      )}
      <Tarjeta
        titulo="Prospectos nuevos"
        cifra={numero(today?.nuevos_mes || 0)}
        detalle={(
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>este mes · {numero(today?.nuevos_hoy || 0)} hoy</span>
            <span data-recorrido="hoy-alertas" className="inline-flex items-center gap-1.5">
              <Alerta
                icono={UserMinus}
                cifra={Number(stats?.sin_asignar || 0)}
                texto="sin gestora"
                ayuda="Prospectos abiertos que no lleva nadie. Abre la lista con ellos."
                onClick={() => navigate('/leads?qf=sin-gestora')}
              />
              <Alerta
                icono={ClockCountdown}
                cifra={Number(today?.inactivos || 0)}
                texto="sin actividad"
                ayuda="Prospectos abiertos sin moverse más días que la alerta de su campus. Abre la lista con ellos."
                onClick={() => navigate('/leads?qf=sin-actividad')}
              />
            </span>
          </span>
        )}
        ayuda="Prospectos entrados este mes, por su fecha de solicitud."
      />
      {mes && (
        <Tarjeta
          titulo="Ventas nuevas"
          cifra={numero(mes.ventas)}
          detalle={`${euros(mes.vendido)} vendidos · este mes`}
          ayuda="Ventas cerradas este mes, por su fecha de venta."
        />
      )}
    </section>
  );
}
