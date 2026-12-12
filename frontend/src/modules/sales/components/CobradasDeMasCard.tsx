import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { WarningCircle, CaretDown } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { formatCurrency } from '@/shared/lib/format';

/*
  COBRADAS DE MÁS (CRM#1433 / CRM-ISEIE#1024).

  Ventas con más cobrado que su importe total, en una lista para revisarlas
  a mano. El QA del 07/12 encontró 5 en el 360 y 10 en ISEIE. Casi siempre
  es un cobro real (Stripe, PayPal, banco) que el sistema deja entrar aunque
  se pase del total, porque el dinero entró de verdad: lo que suele estar
  mal es el total de la venta, no el cobro.

  Solo para quien puede editar ventas (`conversions.edit`). Cerrada de
  entrada: se pide al abrirla.
*/

interface VentaCobradaDeMas {
  id: number;
  campus?: string | null;
  alumno?: string | null;
  email?: string | null;
  fecha?: string | null;
  total: number;
  cobrado: number;
  cobrado_de_mas: number;
  gestora?: string | null;
}

export default function CobradasDeMasCard({ projectId }: { projectId: number | null }) {
  const [abierta, setAbierta] = useState(false);
  const [ventas, setVentas] = useState<VentaCobradaDeMas[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierta) return;
    let vivo = true;
    setVentas(null);
    setError(null);
    client.get('/conversions/cobradas-de-mas', { params: projectId ? { projectId } : {} })
      .then((r: any) => { if (vivo) setVentas(r?.success ? (r.data || []) : []); })
      .catch((e: any) => { if (vivo) setError(e?.data?.error || e?.message || 'No se pudo cargar'); });
    return () => { vivo = false; };
  }, [abierta, projectId]);

  return (
    <section data-recorrido="cobradas-de-mas-lista" className="bg-card border border-border rounded-lg">
      <button
        type="button"
        onClick={() => setAbierta((v) => !v)}
        aria-expanded={abierta}
        className="w-full flex items-center gap-2 px-4 py-3 text-left"
      >
        <WarningCircle size={16} className="text-amber-600 dark:text-amber-400" />
        <span className="font-semibold text-sm flex-1">
          Cobrado de más
          {ventas && <span className="ml-1.5 text-muted-foreground font-normal">· {ventas.length} {ventas.length === 1 ? 'venta' : 'ventas'}</span>}
        </span>
        <span className="text-xs text-muted-foreground hidden sm:inline">Han cobrado más que su importe total</span>
        <CaretDown size={14} className={abierta ? 'rotate-180 transition-transform' : 'transition-transform'} />
      </button>

      {abierta && (
        <div className="border-t border-border px-4 py-3 space-y-3 text-sm">
          {error && <p className="text-destructive">{error}</p>}
          {!error && !ventas && <p className="text-muted-foreground">Buscando…</p>}
          {ventas && ventas.length === 0 && (
            <p className="text-muted-foreground">No hay ventas cobradas de más.</p>
          )}
          {ventas && ventas.length > 0 && (
            <p className="text-xs text-muted-foreground">
              Suele ser un cobro real (Stripe, PayPal o banco) que entró de más: revisa cada una en su ficha.
            </p>
          )}
          {ventas && ventas.length > 0 && (
            <ul className="divide-y divide-border rounded-md border border-border">
              {ventas.map((v) => (
                <li key={v.id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <Link to={`/ventas/${v.id}`} className="text-primary hover:underline font-medium">Venta {v.id}</Link>
                  <span className="text-muted-foreground">{v.fecha || ''}</span>
                  <span className="truncate max-w-[14rem]" title={v.email || undefined}>{v.alumno}</span>
                  <span className="tabular-nums">{formatCurrency(v.cobrado)} de {formatCurrency(v.total)}</span>
                  <span className="text-xs text-amber-700 dark:text-amber-400 tabular-nums">de más {formatCurrency(v.cobrado_de_mas)}</span>
                  {!projectId && v.campus && <span className="text-xs text-muted-foreground">· {v.campus}</span>}
                  {v.gestora && <span className="text-xs text-muted-foreground">{v.gestora}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}