import { useEffect } from 'react';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import { horasApi } from '../api/horas.api';
import { useCarga } from '../hooks/useCarga';
import { hora } from '../formato';

const CADA_MS = 60_000;

/** Quién tiene el contador en marcha. Se relee cada minuto, que es lo que tarda en avisar. */
export default function Ahora() {
  const { datos, error, recargar, releer } = useCarga(horasApi.ahora, []);
  useEffect(() => {
    const reloj = setInterval(releer, CADA_MS);
    return () => clearInterval(reloj);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (error) return <NoSeHaPodidoLeer que="quién trabaja ahora" onReintentar={recargar} />;
  return (
    <section aria-label="Trabajando ahora" className="border-b border-border bg-card px-4 py-2.5 text-sm lg:px-6">
      <span className="font-medium">Trabajando ahora{datos ? `: ${datos.length || 'nadie'}` : '…'}</span>
      {!!datos?.length && (
        <ul className="mt-1.5 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
          {datos.map((p) => (
            <li key={`${p.user_id}-${p.inicio}`} className="min-w-0 [overflow-wrap:anywhere]">
              {p.nombre} <span className="text-muted-foreground">desde las {hora(p.inicio)} · {p.tarea || 'Sin tarea'}{p.proyecto ? ` (${p.proyecto})` : ''}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
