import { useState } from 'react';
import { Clock } from '@phosphor-icons/react';
import { Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import EmptyState from '@/shared/components/ui/EmptyState';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import { hoyEnMadrid } from '@/shared/lib/fechas';
import { horasApi } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { diaEscrito, duracion, hora, lunesDe, sumarDias } from '../formato';
import Capturas from './Capturas';
import Descarga from './Descarga';
import MisTareas from './MisTareas';

/** Lo de cada persona: sus tramos por día, sus totales, sus tareas y sus capturas. */
export default function MiTiempo() {
  const hoy = hoyEnMadrid();
  const [lunes, setLunes] = useState(() => lunesDe(hoy));
  const domingo = sumarDias(lunes, 6);
  const estaSemana = lunes === lunesDe(hoy);
  const { datos, error, recargar } = useCarga(() => horasApi.tramos(lunes, domingo), [lunes]);
  const [conCapturas, setConCapturas] = useState<string | null>(null);

  const dias = [...(datos?.dias || [])].reverse();
  const total = dias.reduce((s, d) => s + d.segundos, 0);

  return (
    <>
      <Descarga />
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-4 py-2.5 text-sm lg:px-6">
        <Button type="button" size="sm" variant="outline" onClick={() => setLunes(sumarDias(lunes, -7))}>Semana anterior</Button>
        <Button type="button" size="sm" variant="outline" disabled={estaSemana} onClick={() => setLunes(sumarDias(lunes, 7))}>Semana siguiente</Button>
        {!estaSemana && <Button type="button" size="sm" variant="ghost" onClick={() => setLunes(lunesDe(hoy))}>Esta semana</Button>}
        <span className="text-muted-foreground">Del {diaEscrito(lunes)} al {diaEscrito(domingo)}</span>
      </div>
      {datos && (
        <FranjaCifras etiqueta="Totales">
          {estaSemana && <CifraFranja titulo="Hoy" cifra={duracion(dias.find((d) => d.dia === hoy)?.segundos || 0)} detalle="Según el contador" />}
          <CifraFranja titulo={estaSemana ? 'Esta semana' : 'Semana elegida'} cifra={duracion(total)} detalle="De lunes a domingo" />
        </FranjaCifras>
      )}
      {error && <NoSeHaPodidoLeer que="tus horas" onReintentar={recargar} />}
      {!error && !datos && <p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando tus horas…</p>}
      {datos && !dias.length && (
        <EmptyState icon={Clock} title="Sin horas esta semana" description="Las horas salen solas al usar el contador. Aquí no se pueden añadir ni cambiar." />
      )}
      {dias.map((d) => (
        <Seccion
          key={d.dia}
          titulo={<span className="first-letter:uppercase">{diaEscrito(d.dia)}</span>}
          detalle={duracion(d.segundos)}
          accion={(
            <Button type="button" size="sm" variant="outline" aria-expanded={conCapturas === d.dia} onClick={() => setConCapturas(conCapturas === d.dia ? null : d.dia)}>
              {conCapturas === d.dia ? 'Ocultar capturas' : 'Ver capturas'}
            </Button>
          )}
        >
          <ul className="divide-y divide-border/60">
            {datos!.tramos.filter((t) => t.partes.some((p) => p.dia === d.dia)).map((t) => (
              <li key={t.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2 text-sm">
                <span className="tabular-nums text-muted-foreground">{hora(t.inicio)} – {t.abierto ? 'en marcha' : hora(t.fin)}</span>
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  {t.tarea || t.nota || 'Sin tarea'}
                  {t.proyecto && <span className="ml-2 text-xs text-tenue">{t.proyecto}</span>}
                </span>
                <span className="tabular-nums font-medium">{duracion(t.partes.find((p) => p.dia === d.dia)!.segundos)}</span>
              </li>
            ))}
          </ul>
          {conCapturas === d.dia && <Capturas dia={d.dia} />}
        </Seccion>
      ))}
      <MisTareas />
    </>
  );
}
