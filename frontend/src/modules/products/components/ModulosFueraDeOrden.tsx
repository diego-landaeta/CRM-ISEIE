import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle, ListNumbers, X } from '@phosphor-icons/react';
import { Button } from '@/shared/components/ui/button';
import ConfirmDialog from '@/shared/components/ui/ConfirmDialog';
import usePermission from '@/shared/hooks/usePermission';
import { rutaDeFormacion } from '../lib/rutasFormacion';
import { ordenModulosApi, type FueraDeOrden, type OrdenHecho } from '../api/ordenModulos.api';

/**
 * Productos › Formaciones · el aviso de las formaciones con el orden de los
 * módulos fuera de sitio y «Ordenar 1…n» (CRM-ISEIE#876, gemela de CRM#1258).
 *
 * Desde CRM#1215 los módulos se guardan 1…n. Lo guardado antes puede estar 0…n-1
 * (o con huecos): se ve y va a Moodle bien, porque todo se lee por orden, pero el
 * número no es el de la sección. Esto hace desde la pantalla lo que CRM#1226 dejó
 * como SQL: ver cuáles, por campus, y renumerarlas conservando su orden.
 *
 * Solo con `products.ordenar_modulos`, y de SUS campus (lo recorta el servidor),
 * así que no depende del campus elegido arriba. Sin nada fuera de sitio, o si la
 * lectura falla, no sale nada: es un aviso, no bloquea la lista.
 */

const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
/** «6 módulos: 0–5, deben ir 1–6»; con uno solo, «1 módulo: 0, debe ir 1» (no «0–0, deben ir 1–1»). */
const comoVan = (f: { modulos: number; desde: number; hasta: number }) => (f.modulos === 1
  ? `1 módulo: ${f.desde}, debe ir 1`
  : `${f.modulos} módulos: ${f.desde}–${f.hasta}, deben ir 1–${f.modulos}`);
/** «1…n» de una pieza: el navegador partía la línea tras los puntos («1…» y, debajo, «n»). */
const UnoAN = ({ pre = '' }: { pre?: string }) => <span className="whitespace-nowrap">{pre}1…n</span>;

export default function ModulosFueraDeOrden() {
  const { can } = usePermission();
  const puede = can('products.ordenar_modulos');
  const [datos, setDatos] = useState<FueraDeOrden | null>(null);
  const [confirmar, setConfirmar] = useState(false);
  const [ordenando, setOrdenando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hecho, setHecho] = useState<OrdenHecho | null>(null);

  useEffect(() => {
    if (!puede) { setDatos(null); return undefined; }
    let vivo = true;
    ordenModulosApi.ver()
      .then((r) => { if (vivo) setDatos(r.data ?? null); })
      .catch(() => { if (vivo) setDatos(null); });
    return () => { vivo = false; };
  }, [puede]);

  if (!puede) return null;

  const ordenar = async () => {
    setOrdenando(true);
    setError(null);
    try {
      const r = await ordenModulosApi.ordenar();
      setHecho(r.data ?? null);
      setDatos(r.data?.quedan ?? null);
      setConfirmar(false);
    } catch (e) {
      // Sin red, fetch falla con un TypeError («Failed to fetch»): eso no se le enseña a nadie.
      const red = e instanceof TypeError;
      const status = (e as { status?: number }).status ?? 0;
      const motivo = red ? 'no hay conexión con el servidor' : ((e as Error).message || 'error desconocido').replace(/\.$/, '');
      setError(`No se pudo ordenar: ${motivo}.${red || status >= 500 ? ' Vuelve a intentarlo.' : ''}`);
      setConfirmar(false);
    } finally {
      setOrdenando(false);
    }
  };

  const hay = Boolean(datos && datos.total > 0);
  if (!hay && !hecho) return null;

  return (
    <>
      {hecho && (
        <div role="status" className="flex items-start gap-2 border-b border-border bg-success-soft px-4 py-2.5 text-sm text-success-soft-foreground lg:px-6">
          <CheckCircle size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <p className="min-w-0 flex-1">
            {hecho.formaciones
              ? <>Ordenadas <UnoAN />: {plural(hecho.formaciones, 'formación', 'formaciones')} ({plural(hecho.modulos, 'módulo renumerado', 'módulos renumerados')}). Queda en el Registro.</>
              : <>No quedaba ninguna formación con los módulos fuera de sitio.</>}
          </p>
          <button type="button" onClick={() => setHecho(null)} aria-label="Cerrar aviso"
            className="shrink-0 rounded p-0.5 hover:bg-success/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-success">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}

      {hay && datos && (
        <section data-recorrido="formaciones-fuera-de-orden" aria-labelledby="modulos-fuera-de-orden" className="border-b border-border bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <ListNumbers size={16} aria-hidden="true" className="shrink-0" />
            <h2 id="modulos-fuera-de-orden" className="min-w-0 flex-1 basis-60 font-medium">
              {plural(datos.total, 'formación', 'formaciones')} con el orden de los módulos fuera de sitio
            </h2>
            <Button variant="outline" size="sm" className="text-foreground" onClick={() => { setError(null); setConfirmar(true); }} disabled={ordenando}>
              Ordenar 1…n
            </Button>
          </div>

          {error && (
            <p role="alert" className="mt-2 rounded-md bg-destructive-soft px-2 py-1 text-xs text-destructive-soft-foreground">{error}</p>
          )}

          <details className="mt-1 sm:pl-7">
            <summary className="cursor-pointer text-xs font-medium">Ver cuáles, por campus</summary>
            <p className="mt-1.5 max-w-3xl text-xs">
              Se guardaron antes de que el orden fuera <UnoAN />. Se ven y van a Moodle bien, pero el número no es el de su sección.
              {' '}<UnoAN pre="«Ordenar " />» las renumera sin cambiar qué módulo va antes de cuál, ni títulos, horas o días de desbloqueo.
            </p>
            <ul className="mt-2 space-y-2.5">
              {datos.campus.map((c) => (
                <li key={c.project_id}>
                  <p className="text-xs font-semibold">
                    {c.campus} <span className="font-normal">· {plural(c.formaciones.length, 'formación', 'formaciones')}</span>
                  </p>
                  <ul className="mt-0.5 divide-y divide-warning/20 border-t border-warning/20">
                    {c.formaciones.map((f) => (
                      <li key={f.id}>
                        <Link to={rutaDeFormacion(f.id, c.project_id)}
                          className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-1.5 text-xs hover:underline focus-visible:underline focus-visible:outline-none">
                          {/* El nombre entero, partido si no cabe: en el móvil, cortado se quedaba en «T.»
                              o «Diplomado en…» y no se sabía cuál era. Con poco ancho, las cifras bajan. */}
                          <span className="min-w-0 flex-1 basis-48 break-words font-medium">{f.nombre}</span>
                          {!f.activa && <span className="shrink-0 rounded-full bg-muted px-2 text-muted-foreground">Desactivada</span>}
                          <span className="shrink-0 tabular-nums">{comoVan(f)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>
        </section>
      )}

      <ConfirmDialog
        open={confirmar}
        tone="warning"
        title="Ordenar 1…n los módulos"
        message={datos ? (
          <>
            Se renumeran <UnoAN /> los módulos de {plural(datos.total, 'formación', 'formaciones')}
            {' '}({plural(datos.modulos, 'módulo', 'módulos')} fuera de sitio) de tus campus.
            Cada formación conserva el orden que tiene: no cambia qué módulo va antes de cuál,
            ni títulos, horas o días de desbloqueo. Queda en el Registro.
          </>
        ) : null}
        confirmLabel="Ordenar 1…n"
        loading={ordenando}
        onConfirm={ordenar}
        onCancel={() => setConfirmar(false)}
      />
    </>
  );
}
