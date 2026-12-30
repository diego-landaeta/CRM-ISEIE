import { useEffect, useMemo, useState } from 'react';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { Button } from '@/shared/components/ui/button';
import { horasApi, type Captura } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { hora } from '../formato';

function Imagen({ captura }: { captura: Captura }) {
  const [src, setSrc] = useState('');
  const [fallo, setFallo] = useState(false);
  useEffect(() => {
    if (!captura.con_imagen) return undefined;
    let vivo = true;
    let url = '';
    horasApi.imagen(captura.id)
      .then((b) => { if (vivo) { url = URL.createObjectURL(b); setSrc(url); } })
      .catch(() => { if (vivo) setFallo(true); });
    return () => { vivo = false; if (url) URL.revokeObjectURL(url); };
  }, [captura.id, captura.con_imagen]);

  const hueco = !captura.con_imagen ? 'Sin imagen' : fallo ? 'No se pudo cargar' : 'Cargando…';
  return (
    <figure className="min-w-0">
      {src
        ? <a href={src} target="_blank" rel="noreferrer"><img src={src} alt={`Captura de las ${hora(captura.momento)}`} className="aspect-video w-full rounded-lg border border-border object-cover" /></a>
        : <div className="flex aspect-video items-center justify-center rounded-lg border border-border bg-muted/40 text-xs text-tenue">{hueco}</div>}
      <figcaption className="mt-1 text-xs text-muted-foreground">
        {hora(captura.momento)} · {captura.actividad} % de actividad
        {captura.programa && <span className="block truncate" title={captura.programa}>{captura.programa}</span>}
      </figcaption>
    </figure>
  );
}

/**
 * Las capturas de un día. Son una por minuto: se ven hora a hora para no pedir
 * cientos de imágenes de golpe.
 */
export default function Capturas({ dia, userId }: { dia: string; userId?: number }) {
  const { datos, error, recargar } = useCarga(() => horasApi.capturas(dia, userId), [dia, userId]);
  const [elegida, setElegida] = useState('');
  const horas = useMemo(() => [...new Set((datos || []).map((c) => hora(c.momento).slice(0, 2)))], [datos]);
  const activa = horas.includes(elegida) ? elegida : horas[0];

  if (error) return <NoSeHaPodidoLeer que="las capturas" onReintentar={recargar} />;
  if (!datos) return <p className="py-2 text-sm text-muted-foreground">Cargando capturas…</p>;
  if (!datos.length) return <p className="py-2 text-sm text-muted-foreground">No hay capturas de ese día.</p>;
  return (
    <div className="space-y-2 py-2">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Hora">
        {horas.map((h) => (
          <Button key={h} type="button" size="sm" variant={h === activa ? 'default' : 'outline'} aria-pressed={h === activa} onClick={() => setElegida(h)}>{h}:00</Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {datos.filter((c) => hora(c.momento).startsWith(activa)).map((c) => <Imagen key={c.id} captura={c} />)}
      </div>
    </div>
  );
}
