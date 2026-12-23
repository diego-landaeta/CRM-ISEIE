import { useEffect, useState } from 'react';
import { GlobeHemisphereWest } from '@phosphor-icons/react';
import client from '@/shared/api/client';
import { ponerAmbito } from '@/shared/lib/ambitoInforme';
import { etiquetaCampusPais } from '@/shared/lib/paises';

/**
 * Prospectos y ventas por campus y POR DÓNDE ENTRARON, en dos vistas:
 *
 *   · «Subdominio» (la de entrada, 15/12/2026, Diego: «de qué subdominio llegó…
 *     la estadística»): la web por la que entró cada prospecto, «ISEIE ·
 *     mxn.iseie.com». Siempre que haya alguna dirección en el ámbito.
 *   · «País» (#221): «Psiko Aprende · México», el país del subdominio o, si no lo
 *     da, el del formulario. No el del teléfono: ese es «Países» de los rankings.
 *
 * Sin nada que separar en ninguna de las dos (ni una dirección ni un país), no
 * se pinta: sería una tabla con una sola fila «sin…» que no dice nada.
 */

type Vista = 'entrada' | 'pais';

interface Fila {
  project_id: number;
  campus: string | null;
  pais?: string | null;
  entrada?: string | null;
  leads: number;
  leads_convertidos: number;
  tasa_conversion: number;
  ventas: number;
  clientes: number;
  vendido: number;
  cobrado: number;
}

const eur = (n: number) => new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: 'EUR', maximumFractionDigits: 0 }).format(n || 0);
const num = (n: number) => new Intl.NumberFormat('es-ES').format(n || 0);

const TEXTO: Record<Vista, { titulo: string; columna: string; explica: string; sin: string; porQue: string }> = {
  entrada: {
    titulo: 'Por subdominio de entrada',
    columna: 'Campus · Web de entrada',
    explica: 'La web por la que entró cada prospecto (mxn.iseie.com, cl.fonoaprende.com…). Las ventas cuentan en la web de su prospecto.',
    sin: 'sin dirección de entrada',
    porQue: 'sin dirección de entrada: Make, WhatsApp o la carga inicial no la mandan.',
  },
  pais: {
    titulo: 'Por país de entrada',
    columna: 'Campus · País',
    explica: 'El país del subdominio por el que entró cada prospecto (cl., mx.…) o, si no lo da, el que puso en el formulario. Las ventas cuentan en el país de su prospecto.',
    sin: 'sin país',
    porQue: 'sin país: ni el subdominio ni el formulario lo dicen.',
  },
};

export default function PaisesDeEntrada({ from, to, issuerId = null, project = null }: {
  from: string; to: string; issuerId?: number | null; project?: { id?: number | null } | null;
}) {
  const [vista, setVista] = useState<Vista>('entrada');
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setError(null);
    setFilas(null);
    const p = new URLSearchParams({ from, to });
    if (vista === 'entrada') p.set('por', 'entrada');
    ponerAmbito(p, { activeIssuerId: issuerId, activeProject: project });
    client.get(`/informes/paises-entrada?${p.toString()}`)
      .then((r: { success?: boolean; data?: Fila[] }) => { if (vivo) setFilas(r?.success ? (r.data || []) : []); })
      .catch((e: { message?: string }) => { if (vivo) { setFilas([]); setError(e?.message || 'No se pudo cargar'); } });
    return () => { vivo = false; };
  }, [from, to, issuerId, project?.id, vista]);

  const clave = (f: Fila) => (vista === 'entrada' ? f.entrada : f.pais) || null;
  const t = TEXTO[vista];

  // Mientras carga la otra vista, el bloque se queda (no salta la página).
  if (!filas) {
    return vista === 'entrada' ? null : (
      <section className="rounded-xl border border-border bg-card p-4 sm:p-5 text-sm text-muted-foreground" data-testid="paises-de-entrada">Cargando…</section>
    );
  }
  // Sin nada que separar en la vista de entrada, ni siquiera se ofrece el bloque.
  if (!error && vista === 'entrada' && !filas.some(clave)) return null;

  const total = filas.reduce((s, f) => ({
    leads: s.leads + f.leads, ventas: s.ventas + f.ventas, vendido: s.vendido + f.vendido, cobrado: s.cobrado + f.cobrado,
  }), { leads: 0, ventas: 0, vendido: 0, cobrado: 0 });
  const sinClave = filas.filter((f) => !clave(f)).reduce((n, f) => n + f.leads, 0);

  const boton = (v: Vista, texto: string) => (
    <button
      type="button"
      onClick={() => setVista(v)}
      aria-pressed={vista === v}
      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${vista === v ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
    >
      {texto}
    </button>
  );

  return (
    <section className="rounded-xl border border-border bg-card p-4 sm:p-5" data-testid="paises-de-entrada">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold text-sm flex items-center gap-2">
            <GlobeHemisphereWest size={16} /> {t.titulo}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t.explica}
            {total.leads > 0 && sinClave > 0 && (
              <> {' '}{num(sinClave)} de {num(total.leads)} prospectos {t.porQue}</>
            )}
          </p>
        </div>
        <div className="flex gap-1 rounded-lg border border-border p-0.5" role="group" aria-label="Ver por">
          {boton('entrada', 'Subdominio')}
          {boton('pais', 'País')}
        </div>
      </div>
      {error ? (
        <p className="text-sm text-destructive">{error}</p>
      ) : !filas.some(clave) ? (
        <p className="text-sm text-muted-foreground">Ningún campus de este ámbito separa por país en estas fechas.</p>
      ) : (
        <div className="-mx-4 overflow-x-auto lg:-mx-6">
          <table className="w-full border-collapse text-[13.5px]">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="py-2 pr-3 font-medium">{t.columna}</th>
                <th className="py-2 px-3 font-medium text-right">Prospectos</th>
                <th className="py-2 px-3 font-medium text-right">Convertidos</th>
                <th className="py-2 px-3 font-medium text-right">Tasa</th>
                <th className="py-2 px-3 font-medium text-right">Ventas</th>
                <th className="py-2 px-3 font-medium text-right">Vendido</th>
                <th className="py-2 pl-3 font-medium text-right">Cobrado</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => {
                const k = clave(f);
                const etiqueta = !k
                  ? `${f.campus || '—'} · ${t.sin}`
                  : vista === 'pais' ? etiquetaCampusPais(f.campus, k) : `${f.campus || '—'} · ${k}`;
                return (
                  <tr key={`${f.project_id}-${k || 'sin'}`} className="border-b border-border/60 last:border-0">
                    <td className={`py-2 pr-3 ${k ? '' : 'text-muted-foreground'}`}>{etiqueta}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{num(f.leads)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{num(f.leads_convertidos)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{f.leads ? `${f.tasa_conversion}%` : '—'}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{num(f.ventas)}</td>
                    <td className="py-2 px-3 text-right tabular-nums">{eur(f.vendido)}</td>
                    <td className="py-2 pl-3 text-right tabular-nums">{eur(f.cobrado)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
