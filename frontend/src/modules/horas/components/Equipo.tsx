import { Fragment, useState } from 'react';
import { CaretDown, CaretRight, UsersThree } from '@phosphor-icons/react';
import { Seccion } from '@/shared/components/ui/Seccion';
import { Tabla, Th, Td, Fila } from '@/shared/components/ui/Tabla';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';
import { rangoDe } from '@/shared/components/ui/RangoRapido';
import EmptyState from '@/shared/components/ui/EmptyState';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { horasApi, errorDe, type PersonaEquipo } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { CAMPO, duracion } from '../formato';
import Ahora from './Ahora';
import Capturas from './Capturas';

/** Las horas por persona y tarea en un periodo y, con permiso, sus capturas. */
export default function Equipo() {
  const { can } = usePermission();
  const [rango, setRango] = useState(rangoDe('mes'));
  const { datos, error, recargar } = useCarga(
    () => (rango.from && rango.to ? horasApi.equipo(rango.from, rango.to) : Promise.resolve({ data: [] as PersonaEquipo[] })),
    [rango.from, rango.to],
  );
  const [abierta, setAbierta] = useState<number | null>(null);
  const [capturas, setCapturas] = useState<{ persona: PersonaEquipo; dia: string } | null>(null);
  const [bajando, setBajando] = useState(false);

  async function bajarExcel() {
    setBajando(true);
    try {
      const url = URL.createObjectURL(await horasApi.equipoExcel(rango.from, rango.to));
      const a = document.createElement('a');
      a.href = url;
      a.download = `horas_${rango.from}_${rango.to}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      toast({ title: 'No se pudo descargar el Excel', description: errorDe(e), variant: 'destructive' });
    } finally {
      setBajando(false);
    }
  }
  const total = (datos || []).reduce((s, p) => s + p.segundos, 0);

  return (
    <>
      <Ahora />
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 text-sm lg:px-6">
        <SelectorPeriodo id="horas" valor={rango} alElegir={(r) => { setRango(r); setCapturas(null); }} obligatorio />
        {datos && <span className="ml-auto text-muted-foreground">Total: {duracion(total)}</span>}
        {!!datos?.length && <Button type="button" size="sm" variant="outline" disabled={bajando} onClick={bajarExcel}>{bajando ? 'Preparando…' : 'Descargar Excel'}</Button>}
      </div>
      {error && <NoSeHaPodidoLeer que="las horas del equipo (como mucho, 93 días de una vez)" onReintentar={recargar} />}
      {!error && !datos && <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando las horas del equipo…</p>}
      {datos && !datos.length && <EmptyState icon={UsersThree} title="Nadie tiene horas en este periodo" description="Prueba con otras fechas." />}
      {!!datos?.length && (
        <Tabla>
          <thead><tr><Th>Persona y tarea</Th><Th numero>Horas</Th></tr></thead>
          <tbody>
            {datos.map((p) => (
              <Fragment key={p.user_id}>
                <Fila>
                  <Td>
                    <button type="button" className="flex items-center gap-1.5 font-medium" aria-expanded={abierta === p.user_id} onClick={() => setAbierta(abierta === p.user_id ? null : p.user_id)}>
                      {abierta === p.user_id ? <CaretDown size={14} /> : <CaretRight size={14} />}
                      {p.nombre}
                    </button>
                  </Td>
                  <Td numero>{duracion(p.segundos)}</Td>
                </Fila>
                {abierta === p.user_id && (
                  <>
                    {p.tareas.map((t) => (
                      <Fila key={`${t.tarea_id}-${t.proyecto}`}>
                        <Td className="!whitespace-normal !pl-10 text-muted-foreground [overflow-wrap:anywhere]">
                          {t.tarea || 'Sin tarea'}{t.proyecto && <span className="ml-2 text-xs text-tenue">{t.proyecto}</span>}
                        </Td>
                        <Td numero>{duracion(t.segundos)}</Td>
                      </Fila>
                    ))}
                    {can('horas.capturas') && (
                      <Fila>
                        <Td colSpan={2} className="!pl-10">
                          <Button type="button" size="sm" variant="outline" onClick={() => setCapturas({ persona: p, dia: rango.to })}>Ver capturas de {p.nombre}</Button>
                        </Td>
                      </Fila>
                    )}
                  </>
                )}
              </Fragment>
            ))}
          </tbody>
        </Tabla>
      )}
      {capturas && (
        <Seccion
          titulo={`Capturas de ${capturas.persona.nombre}`}
          accion={(
            <>
              <input type="date" className={CAMPO} value={capturas.dia} min={rango.from} max={rango.to} aria-label="Día de las capturas" onChange={(e) => e.target.value && setCapturas({ ...capturas, dia: e.target.value })} />
              <Button type="button" size="sm" variant="ghost" onClick={() => setCapturas(null)}>Cerrar</Button>
            </>
          )}
        >
          <Capturas dia={capturas.dia} userId={capturas.persona.user_id} />
        </Seccion>
      )}
    </>
  );
}
