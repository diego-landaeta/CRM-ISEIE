import { useCallback, useEffect, useState } from 'react';
import { Warning } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import Field from '@/shared/components/ui/Field';
import { Button } from '@/shared/components/ui/button';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { FranjaCifras, CifraFranja } from '@/shared/components/ui/FranjaCifras';
import { inputClass } from '@/shared/lib/ui';
import { consultasApi, type MiCarga, type NivelCarga, type DatosReales } from '../api/consultas.api';
import ConsultasNav, { mensajeDeError } from '../components/ConsultasNav';
// El recorrido guiado de la pantalla (#941, tanda E).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/*
  «Mi carga de trabajo» (#189): el tutor escribe en qué está y elige un nivel.
  Cada cambio queda en el historial. Al lado, sus datos reales. Si pasa una
  semana sin actualizarla (decisión 9), sale «desactualizada».
*/

export const NIVELES: Array<{ valor: NivelCarga; texto: string; clase: string }> = [
  { valor: 'baja', texto: 'Baja', clase: 'bg-success-soft text-success-soft-foreground' },
  { valor: 'media', texto: 'Media', clase: 'bg-info-soft text-info-soft-foreground' },
  { valor: 'alta', texto: 'Alta', clase: 'bg-warning-soft text-warning-soft-foreground' },
  { valor: 'completa', texto: 'Completa', clase: 'bg-destructive-soft text-destructive-soft-foreground' },
];

export function NivelCargaChip({ nivel }: { nivel: NivelCarga | null | undefined }) {
  const n = NIVELES.find((x) => x.valor === nivel);
  if (!n) return <span className="text-xs text-muted-foreground">Sin indicar</span>;
  return <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-semibold ${n.clase}`}>{n.texto}</span>;
}

export function DatosRealesTutor({ d }: { d: DatosReales | undefined }) {
  const filas: Array<[string, number]> = [
    ['Alumnos activos', d?.alumnos_activos ?? 0],
    ['Consultas abiertas', d?.consultas_abiertas ?? 0],
    ['Alumnos sin mensajes', d?.alumnos_sin_mensajes ?? 0],
  ];
  // Rediseño CRM#1441: una franja de cifras, sin tarjetas.
  return (
    <FranjaCifras etiqueta="Tus datos reales" className="border-b-0 border-t border-t-border/60">
      {filas.map(([t, n]) => (
        <CifraFranja key={t} titulo={t} cifra={n} />
      ))}
    </FranjaCifras>
  );
}

const fechaHora = (s: string) => new Date(s).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' });

export default function MiCargaPage() {
  const [datos, setDatos] = useState<MiCarga | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nivel, setNivel] = useState<NivelCarga | null>(null);
  const [texto, setTexto] = useState('');
  const [faltaNivel, setFaltaNivel] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await consultasApi.miCarga();
      if (r.success && r.data) {
        setDatos(r.data);
        setNivel(r.data.actual?.nivel ?? null);
        setTexto(r.data.actual?.texto ?? '');
      }
    } catch (e) {
      // Sin esto se quedaba en «Cargando…» para siempre (p. ej., un admin que no es tutor).
      setError(mensajeDeError(e) || 'No se ha podido cargar.');
      toast({ title: 'No se ha podido cargar tu carga de trabajo', description: mensajeDeError(e), variant: 'destructive' });
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function guardar() {
    if (!nivel) { setFaltaNivel(true); return; }
    setGuardando(true);
    try {
      const r = await consultasApi.guardarCarga(nivel, texto.trim() || null);
      if (r.success && r.data) setDatos(r.data);
      toast({ title: 'Carga de trabajo actualizada' });
    } catch (e) {
      toast({ title: 'No se ha podido guardar', description: mensajeDeError(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  return (
    <>
      <ConsultasNav />
      {/* Rediseño CRM#1441: de borde a borde, sin tarjetas. `Pantalla` deshace el
          relleno del contenido y el margen de debajo de las pestañas, y pone el
          margen de scroll de lo que señala el recorrido (#941); en el móvil, más. */}
      <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
        <PageHeader title="Mi carga de trabajo"
          subtitle="Cuéntale a administración en qué estás y cuánta carga tienes. Actualízala al menos una vez por semana."
          actions={<VerRecorrido id="consultas-carga" listo={!!datos} />} />

        {error && !datos ? (
          <p role="alert" className="border-b border-border bg-destructive-soft px-4 py-2 text-[13px] text-destructive-soft-foreground lg:px-6">
            No se ha podido cargar tu carga de trabajo: {error}
          </p>
        ) : !datos ? (
          <p className="px-4 py-8 text-center text-[13px] text-muted-foreground lg:px-6">Cargando…</p>
        ) : (
          <>
            {datos.desactualizada && (
              <div role="status" className="flex items-start gap-2 border-b border-border bg-warning-soft px-4 py-2 text-[13px] text-warning-soft-foreground lg:px-6">
                <Warning size={16} weight="bold" className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>
                  {datos.actual
                    ? `Desactualizada: hace más de ${datos.diasPlazo} días que no la cambias. Revísala y guárdala aunque siga igual.`
                    : 'Aún no has indicado tu carga de trabajo.'}
                </span>
              </div>
            )}

            {/* Sigue siendo un `aside`: lo que cuenta el CRM, al lado de lo que indica el tutor. */}
            <aside data-recorrido="consultas-carga-datos">
              <Seccion
                titulo="Tus datos reales"
                detalle="Los cuenta el CRM, al lado de lo que tú indicas."
                sinRelleno
              >
                <DatosRealesTutor d={datos.datosReales} />
              </Seccion>
            </aside>

            <div className="border-b border-border bg-card px-4 py-4 lg:px-6">
              <div className="max-w-2xl space-y-3">
                <Field label="Nivel de carga" required
                  error={faltaNivel ? 'Falta el nivel: elige baja, media, alta o completa en «Nivel de carga».' : undefined}
                  hint="Con «Completa» no te llegan consultas nuevas si hay otro tutor en el campus.">
                  <div role="radiogroup" aria-label="Nivel de carga" data-recorrido="consultas-carga-nivel" className="flex flex-wrap gap-2">
                    {NIVELES.map((n) => (
                      <button key={n.valor} type="button" role="radio" aria-checked={nivel === n.valor}
                        onClick={() => { setNivel(n.valor); setFaltaNivel(false); }}
                        className={`h-8 rounded-[7px] border px-3 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 ${nivel === n.valor ? 'border-primary bg-info-soft text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground'}`}>
                        {n.texto}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="En qué estás trabajando" htmlFor="carga-texto" hint="Opcional. Lo ve administración en el panel de tutores.">
                  <textarea id="carga-texto" rows={4} value={texto} maxLength={2000} onChange={(e) => setTexto(e.target.value)}
                    className={`${inputClass} h-auto py-2`} />
                </Field>
                <div data-recorrido="consultas-carga-guardar" className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] text-muted-foreground">
                    {datos.actual ? `Última actualización: ${fechaHora(datos.actual.created_at)}` : 'Sin actualizar todavía'}
                  </span>
                  <Button onClick={guardar} disabled={guardando}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
                </div>
              </div>
            </div>

            <Seccion titulo="Historial" data-recorrido="consultas-carga-historial" sinRelleno={datos.historial.length > 0}>
              {datos.historial.length === 0 ? (
                <p className="text-[13px] text-muted-foreground">Sin cambios todavía.</p>
              ) : (
                <ul aria-label="Historial de la carga">
                  {datos.historial.map((h) => (
                    <li key={h.id} className="border-t border-border/60 px-4 py-2.5 text-sm lg:px-6">
                      <div className="flex max-w-2xl items-center justify-between gap-2">
                        <NivelCargaChip nivel={h.nivel} />
                        <span className="text-xs text-tenue">{fechaHora(h.created_at)}</span>
                      </div>
                      {h.texto && <p className="mt-1 max-w-2xl whitespace-pre-line">{h.texto}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Seccion>
          </>
        )}
      </Pantalla>
    </>
  );
}
