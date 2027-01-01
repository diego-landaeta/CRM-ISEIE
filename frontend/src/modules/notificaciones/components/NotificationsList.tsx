import { useEffect, useState } from 'react';
import { conMayuscula } from '@/shared/lib/fechas';
import { useNavigate } from 'react-router-dom';
import { CheckCircle, Checks, ArrowRight } from '@phosphor-icons/react';
import { Badge } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import {
  listarAvisos, marcarGrupoLeido, marcarTodasLeidas, type Aviso,
} from '../api/avisos.api';

/**
 * Todas las notificaciones (#111).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * QUE CAMBIA Y POR QUE
 *
 * Diego, el 07/09: 98 sin leer y casi todas la misma —«Revisión diaria: hay
 * cosas sin atar»—. «Si todo avisa, nada avisa».
 *
 * Dos listas, no una. Arriba lo que pide hacer algo; abajo lo que solo hay que
 * saber. Mezclados, un aviso de «tienes un prospecto nuevo» se pierde entre
 * veinte copias del informe diario, y entonces la campana deja de mirarse.
 *
 * Y lo repetido va en una fila con su «×6». El número lo cuenta el servidor en
 * SQL, no esta pantalla: contándolo aquí, con `limit: 100`, un grupo de 200
 * diría «×100».
 * ─────────────────────────────────────────────────────────────────────────────
 */

function haceCuanto(iso: string): string {
  const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'ahora';
  if (s < 3600) return `hace ${Math.floor(s / 60)}m`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)}h`;
  if (s < 7 * 86400) return `hace ${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
}

function Fila({ n, alAbrir }: { n: Aviso; alAbrir: (n: Aviso) => void }) {
  const sinLeer = n.sin_leer > 0;
  return (
    <li>
      <button
        onClick={() => alAbrir(n)}
        className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-muted/40 transition-colors lg:px-6 ${sinLeer ? 'bg-primary/[0.03]' : ''}`}
      >
        <span aria-hidden="true" className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${sinLeer ? 'bg-primary' : 'border border-border'}`} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start sm:items-center justify-between gap-2">
            <span className={`min-w-0 text-sm [overflow-wrap:anywhere] sm:truncate ${sinLeer ? 'font-semibold' : 'font-medium text-muted-foreground'}`}>
              {n.title}
            </span>
            <span className="flex-shrink-0 text-xs text-tenue tabular-nums">{conMayuscula(haceCuanto(n.created_at))}</span>
          </div>

          <div className="flex items-center gap-2 mt-0.5">
            <span className="text-xs text-tenue">{n.etiqueta}</span>
            {n.veces > 1 && (
              // El «desde» es lo que convierte «×6» en información: seis veces
              // en un día y seis en dos meses no son lo mismo.
              <span
                className="rounded-full bg-muted px-2 text-xs font-medium text-muted-foreground tabular-nums"
                title={`${n.veces} avisos iguales, el primero ${haceCuanto(n.desde)}`}
              >
                ×{n.veces}
              </span>
            )}
          </div>

          {n.message && <p className="mt-1 text-sm text-muted-foreground line-clamp-2">{n.message}</p>}
        </div>

        {n.link_path
          ? <ArrowRight size={16} aria-hidden="true" className="mt-0.5 flex-shrink-0 text-tenue" />
          : !sinLeer && <CheckCircle size={16} aria-hidden="true" className="mt-0.5 flex-shrink-0 text-tenue" />}
      </button>
    </li>
  );
}

function Seccion({
  titulo, ayuda, avisos, alAbrir,
}: { titulo: string; ayuda: string; avisos: Aviso[]; alAbrir: (n: Aviso) => void }) {
  const sinLeer = avisos.filter((n) => n.sin_leer > 0).length;
  return (
    <section>
      <header className="flex h-9 items-center gap-2 border-b border-border/60 bg-muted/30 px-4 lg:px-6">
        <h3 className="text-xs font-medium text-muted-foreground">{titulo}</h3>
        {sinLeer > 0 && <span className="text-xs font-semibold tabular-nums text-foreground">{sinLeer}</span>}
        <span className="ml-auto hidden text-xs text-tenue sm:inline">{ayuda}</span>
      </header>
      {avisos.length === 0 ? (
        <p className="px-4 py-3.5 text-sm text-tenue lg:px-6">Nada por aquí.</p>
      ) : (
        <ul className="divide-y divide-border/60">
          {avisos.map((n) => <Fila key={n.grupo} n={n} alAbrir={alAbrir} />)}
        </ul>
      )}
    </section>
  );
}

export default function NotificationsList() {
  const [items, setItems] = useState<Aviso[] | null>(null);
  const [marcando, setMarcando] = useState(false);
  // No se han podido pedir. Se dice, y se deja reintentar: «No tienes
  // notificaciones» con el servidor caído es mentira.
  const [fallo, setFallo] = useState(false);
  const navigate = useNavigate();

  async function cargar() {
    const r = await listarAvisos(100);
    if (r === null) { setFallo(true); return; }
    setFallo(false); setItems(r);
  }
  useEffect(() => { cargar(); }, []);

  async function abrir(n: Aviso) {
    // El grupo entero, no solo la última. Marcando una de seis quedan cinco y
    // el globo no baja: la agrupación sería maquillaje.
    if (n.sin_leer > 0) { try { await marcarGrupoLeido(n.grupo); } catch { /* no crítico */ } }
    if (n.link_path) navigate(n.link_path);
    else cargar();
  }

  async function marcarTodas() {
    setMarcando(true);
    try { await marcarTodasLeidas(); await cargar(); } catch { /* no crítico */ } finally { setMarcando(false); }
  }

  const lista = items || [];
  const hacer = lista.filter((n) => n.clase === 'accion');
  const saber = lista.filter((n) => n.clase !== 'accion');
  const sinLeer = lista.reduce((a, n) => a + n.sin_leer, 0);

  return (
    // Rediseño #1441: una sección de borde a borde, sin tarjeta.
    <div className="border-b border-border bg-card" data-recorrido="notificaciones-lista">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 pb-2 pt-3.5 lg:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="whitespace-nowrap text-sm font-semibold">Todas las notificaciones</h2>
          {sinLeer > 0 && <Badge>{sinLeer} sin leer</Badge>}
        </div>
        {sinLeer > 0 && (
          <Button variant="ghost" size="sm" onClick={marcarTodas} disabled={marcando} data-recorrido="notificaciones-marcar" className="-mr-2.5 flex-shrink-0 max-sm:-ml-2.5">
            <Checks size={16} aria-hidden="true" /> {marcando ? 'Marcando…' : 'Marcar todas como leídas'}
          </Button>
        )}
      </div>

      {fallo ? (
        <div role="alert" className="flex flex-col items-center gap-3 border-t border-border/60 p-6 text-center text-sm text-muted-foreground">
          <span>No se han podido cargar las notificaciones.</span>
          <Button variant="outline" onClick={cargar}>
            Reintentar
          </Button>
        </div>
      ) : items === null ? (
        <div className="border-t border-border/60 p-6 text-center text-sm text-muted-foreground">Cargando…</div>
      ) : lista.length === 0 ? (
        <div className="border-t border-border/60 p-8 text-center text-sm text-muted-foreground">No tienes notificaciones.</div>
      ) : (
        <div className="divide-y divide-border/60 border-t border-border/60">
          <Seccion
            titulo="Para hacer" ayuda="Piden que alguien actúe"
            avisos={hacer} alAbrir={abrir}
          />
          <Seccion
            titulo="Para saber" ayuda="Han pasado, no piden nada"
            avisos={saber} alAbrir={abrir}
          />
        </div>
      )}

      {!fallo && items !== null && lista.some((n) => n.veces > 1) && (
        <p className="border-t border-border/60 px-4 py-2 text-xs text-tenue lg:px-6">
          Los avisos que se repiten van juntos. El «×N» es el total, y al abrirlo se marcan todos.
        </p>
      )}
    </div>
  );
}
