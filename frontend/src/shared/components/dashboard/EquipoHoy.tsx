import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProjectContext } from '@/contexts/ProjectContext';
import usePermission from '@/shared/hooks/usePermission';
import { ambitoComoObjeto } from '@/shared/lib/ambitoInforme';
import { getActividad, type FilaActividad } from '@/modules/reports/api/actividadComercial.api';
import { traerResumen } from '@/modules/proceso/api/agenda.api';
import { PROCESO_EN_PRUEBAS } from '@/shared/lib/enPruebas';

/**
 * «EL EQUIPO HOY» (rediseño, gemela de CRM#1441). Para quien lleva equipo: cada gestora, a
 * cuántas personas ha atendido hoy frente a lo que le queda en la cola.
 *
 *   · Hechas: `personas` de `/informes/actividad-comercial` de hoy (la misma
 *     cifra que «Actividad por comercial»).
 *   · Le quedan: atrasados + hoy de `/proceso/cola/resumen` de esa gestora (la
 *     misma cuenta que la cola del día).
 *
 * A una gestora el servidor le da solo su fila: con una fila no sale (su
 * puesto ya está en «Cómo voy»).
 */

interface Props {
  projectId?: number | null;
  projectIds?: string | null;
  /** En la columna ancha de Hoy (pasada 1): el margen de 24 px de sus vecinos, no el del panel. */
  enColumnaAncha?: boolean;
}

interface Fila { id: number; nombre: string; hechas: number; quedan: number | null }

const MAX_GESTORAS = 12;

function hoyISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function iniciales(nombre: string) {
  return nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
}

export default function EquipoHoy({ projectId = null, projectIds = null, enColumnaAncha = false }: Props) {
  const navigate = useNavigate();
  const { activeProject } = useProjectContext();
  const { can } = usePermission();
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const puede = can('reports.mis_informes');
  // La cola del proceso, solo donde está aprobada (en ISEIE, `PROCESO_EN_PRUEBAS`).
  const conCola = PROCESO_EN_PRUEBAS && can('proceso.view');

  useEffect(() => {
    if (!puede) return;
    let vivo = true;
    const hoy = hoyISO();
    getActividad(ambitoComoObjeto({ activeProject }) as any, hoy, hoy)
      .then(async (act) => {
        const gente = (act?.filas || []).filter((f: FilaActividad) => f.user_id != null).slice(0, MAX_GESTORAS);
        if (!vivo) return;
        if (gente.length < 2) { setFilas([]); return; }
        const base: Fila[] = gente.map((f) => ({ id: f.user_id as number, nombre: f.comercial, hechas: Number(f.personas || 0), quedan: null }));
        setFilas(base);
        if (!conCola) return;
        const colas = await Promise.all(base.map((f) =>
          traerResumen({ projectId, projectIds, gestoraId: f.id }).catch(() => null)));
        if (!vivo) return;
        setFilas(base.map((f, i) => {
          const c: any = colas[i];
          return c ? { ...f, quedan: Number(c.atrasados || 0) + Number(c.hoy || 0) } : f;
        }));
      })
      .catch(() => { if (vivo) setFilas([]); });
    return () => { vivo = false; };
  }, [puede, conCola, activeProject?.id, projectId, projectIds]);

  if (!puede || !filas || filas.length === 0) return null;

  return (
    // Rediseño: sin tarjeta; vive en la columna de la derecha, que ya trae su raya.
    // Título a 16/22, cabecera de 36 px en gris de fondo y filas de 44.
    <section aria-labelledby="hoy-equipo-titulo" data-recorrido="hoy-equipo" className="bg-card">
      <div className={`flex items-center justify-between px-4 pb-1.5 pt-4 ${enColumnaAncha ? 'lg:px-6' : 'lg:px-[22px]'}`}>
        <h2 id="hoy-equipo-titulo" className="text-sm font-semibold">El equipo hoy</h2>
        {conCola && (
          <button type="button" onClick={() => navigate('/leads/cola')} className="text-xs font-medium text-muted-foreground hover:text-foreground">
            Ver la cola
          </button>
        )}
      </div>
      <table className="w-full border-collapse text-[13.5px]">
        <thead>
          <tr>
            <th className={`h-9 whitespace-nowrap border-b border-border bg-background px-3.5 pl-4 text-left text-[12.5px] font-medium text-tenue ${enColumnaAncha ? 'lg:pl-6' : 'lg:pl-[22px]'}`}>Gestora</th>
            {conCola && <th className="h-9 whitespace-nowrap border-b border-border bg-background px-3.5 text-left text-[12.5px] font-medium text-tenue">Cola</th>}
            {/* La última columna, con el margen de la cabecera de arriba («Ver la cola»): pasada 1. */}
            <th className={`h-9 whitespace-nowrap border-b border-border bg-background px-3.5 pr-4 text-right text-[12.5px] font-medium text-tenue ${enColumnaAncha ? 'lg:pr-6' : 'lg:pr-[22px]'}`}>Hechas</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => {
            const total = f.quedan == null ? null : f.hechas + f.quedan;
            const pct = total ? Math.round((f.hechas / total) * 100) : 0;
            return (
              <tr key={f.id} className="[&>td]:h-11 [&>td]:border-b [&>td]:border-border/60">
                <td className={`px-3.5 pl-4 ${enColumnaAncha ? 'lg:pl-6' : 'lg:pl-[22px]'}`}>
                  <span className="flex min-w-0 items-center gap-[9px] font-medium">
                    <span className="grid h-6 w-6 flex-shrink-0 place-items-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground">
                      {iniciales(f.nombre)}
                    </span>
                    <span className="truncate">{f.nombre}</span>
                  </span>
                </td>
                {conCola && (
                  <td className="px-3.5">
                    {total != null && (
                      <span
                        className="block h-1.5 w-[72px] overflow-hidden rounded-[3px] bg-muted"
                        role="img"
                        aria-label={`${f.hechas} de ${total}`}
                      >
                        <span className="block h-full bg-muted-foreground" style={{ width: `${pct}%` }} />
                      </span>
                    )}
                  </td>
                )}
                <td className={`whitespace-nowrap px-3.5 pr-4 text-right tabular-nums ${enColumnaAncha ? 'lg:pr-6' : 'lg:pr-[22px]'}`}>
                  {total != null ? `${f.hechas} de ${total}` : f.hechas}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
