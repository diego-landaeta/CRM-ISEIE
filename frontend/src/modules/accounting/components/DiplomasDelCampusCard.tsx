import { useCallback, useEffect, useState } from 'react';
import { GraduationCap, FloppyDisk, WarningCircle, ArrowCounterClockwise } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import usePermission from '@/shared/hooks/usePermission';
import { useCertifexPanel } from '@/shared/lib/certifexPanel';
import { certifexApi, errorDe, type EstadoDiplomas, type CambiosDiplomas, type Origen } from '../api/certifex.api';

/*
  EL BLOQUE «DIPLOMAS» DEL CAMPUS (CRM#1206), en Integraciones.

  La confirmación de datos antes de emitir el diploma (#768), por campus: si se
  pide, cuántos días e intentos tiene el alumno, si el correo sale de verdad y
  si se pide sola cuando Moodle avisa de que terminó. Antes, todo en el `.env`
  (DIPLOMA_CONFIRMACION_*): ahora lo de aquí manda y el `.env` queda de serie.
  Cada ajuste dice de dónde sale.

  Lo ve quien ve Integraciones; lo cambia quien tiene `diplomas.ajustes`.
*/

type Clave = 'confirmacion' | 'dias' | 'intentos' | 'enviar_correo' | 'automatica';
type Borrador = { confirmacion: boolean; dias: string; intentos: string; enviar_correo: boolean; automatica: boolean };

const DE_DONDE: Record<Origen, string> = {
  pantalla: 'puesto aquí',
  servidor: 'del servidor',
  defecto: 'de serie',
};

function borradorDe(d: EstadoDiplomas): Borrador {
  return {
    confirmacion: d.ajustes.confirmacion.valor,
    dias: String(d.ajustes.dias.valor),
    intentos: String(d.ajustes.intentos.valor),
    enviar_correo: d.ajustes.enviar_correo.valor,
    automatica: d.ajustes.automatica.valor,
  };
}

function DeDonde({ origen, alVolver, puede }: { origen: Origen; alVolver: () => void; puede: boolean }) {
  return (
    <span className="text-[11px] text-muted-foreground inline-flex items-center gap-1.5">
      {DE_DONDE[origen]}
      {origen === 'pantalla' && puede && (
        <button type="button" onClick={alVolver} className="inline-flex items-center gap-0.5 text-primary hover:underline">
          <ArrowCounterClockwise size={11} weight="bold" /> volver al de serie
        </button>
      )}
    </span>
  );
}

/** Dos opciones como botones (sí/no), con su texto: el estado no va solo por el color. */
function DosOpciones({ id, valor, si, no, alCambiar, deshabilitado }: {
  id: string; valor: boolean; si: string; no: string; alCambiar: (v: boolean) => void; deshabilitado: boolean;
}) {
  const boton = (v: boolean, texto: string) => (
    <button type="button" role="radio" aria-checked={valor === v} disabled={deshabilitado} onClick={() => alCambiar(v)}
      className={`h-9 px-3 text-sm font-semibold first:rounded-l-md last:rounded-r-md border border-border disabled:opacity-60 ${valor === v ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-muted'}`}>
      {texto}
    </button>
  );
  return <div role="radiogroup" aria-labelledby={id} className="inline-flex">{boton(true, si)}{boton(false, no)}</div>;
}

/**
 * Con `key`, cambiar de campus monta la tarjeta de cero: la respuesta tardía del campus anterior
 * no puede pisar la del nuevo.
 */
export default function DiplomasDelCampusCard({ projectId }: { projectId: number }) {
  return <DiplomasDeUnCampus key={projectId} projectId={projectId} />;
}

function DiplomasDeUnCampus({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  const panel = useCertifexPanel();
  const ver = panel && can('integrations.view');
  const puede = can('diplomas.ajustes');
  const [data, setData] = useState<EstadoDiplomas | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [b, setB] = useState<Borrador | null>(null);
  const [guardando, setGuardando] = useState(false);

  const aplicar = useCallback((d: EstadoDiplomas) => { setData(d); setB(borradorDe(d)); }, []);

  useEffect(() => {
    if (!ver) return;
    setData(null); setB(null); setError(null);
    certifexApi.diplomas(projectId)
      .then((r) => { if (r?.data?.ajustes) aplicar(r.data); else setError('El servidor no ha devuelto los ajustes.'); })
      .catch((e) => setError(errorDe(e)));
  }, [ver, projectId, aplicar]);

  if (!ver) return null;

  const [minDias, maxDias] = data?.limites.dias || [1, 60];
  const [minInt, maxInt] = data?.limites.intentos || [1, 50];
  const fuera = (t: string, min: number, max: number) => {
    const n = Number(t);
    return !/^\d+$/.test(t.trim()) || n < min || n > max;
  };
  const errorDias = b && fuera(b.dias, minDias, maxDias) ? `Días para contestar: de ${minDias} a ${maxDias}.` : null;
  const errorIntentos = b && fuera(b.intentos, minInt, maxInt) ? `Intentos del enlace: de ${minInt} a ${maxInt}.` : null;

  /** Solo lo que cambia respecto a lo que hay. */
  function cambios(): CambiosDiplomas {
    if (!data || !b) return {};
    const c: CambiosDiplomas = {};
    if (b.confirmacion !== data.ajustes.confirmacion.valor) c.confirmacion = b.confirmacion;
    if (Number(b.dias) !== data.ajustes.dias.valor) c.dias = Number(b.dias);
    if (Number(b.intentos) !== data.ajustes.intentos.valor) c.intentos = Number(b.intentos);
    if (b.enviar_correo !== data.ajustes.enviar_correo.valor) c.enviar_correo = b.enviar_correo;
    if (b.automatica !== data.ajustes.automatica.valor) c.automatica = b.automatica;
    return c;
  }

  async function mandar(c: CambiosDiplomas, aviso: string) {
    setGuardando(true);
    try {
      const r = await certifexApi.guardarDiplomas(projectId, c);
      aplicar(r.data);
      // Lo cambiado en otros campos y aún sin guardar se queda como estaba.
      if (b) {
        const sinGuardar = Object.fromEntries(
          (Object.keys(b) as Clave[])
            .filter((k) => !(k in c) && String(b[k]) !== String(data?.ajustes[k].valor))
            .map((k) => [k, b[k]]),
        ) as Partial<Borrador>;
        setB((nuevo) => (nuevo ? { ...nuevo, ...sinGuardar } : nuevo));
      }
      toast({ title: aviso });
    } catch (e) {
      toast({ title: 'No se han podido guardar los ajustes', description: errorDe(e), variant: 'destructive' });
    } finally { setGuardando(false); }
  }

  const volver = (k: Clave) => mandar({ [k]: null }, 'Vuelve al valor de serie');
  const pendientes = Object.keys(cambios()).length;

  return (
    <section aria-label="Diplomas del campus" data-testid="integracion-diplomas" className="bg-card border border-border rounded-lg overflow-hidden">
      <div className="px-5 py-4 border-b border-border flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-info-soft text-info-soft-foreground flex items-center justify-center flex-shrink-0">
          <GraduationCap size={22} weight="duotone" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-base">Diplomas{data ? ` de ${data.campus.nombre}` : ''}</h3>
          <p className="text-xs text-muted-foreground">
            Antes de emitir el diploma, el CRM puede pedir al alumno que confirme su nombre y su documento. Aquí se decide cómo, solo en este campus.
          </p>
          {data?.cambiado_por && (
            <p className="text-[11px] text-muted-foreground mt-1">
              Cambiado por {data.cambiado_por}{data.cambiado_at ? `, ${new Date(data.cambiado_at).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}.
            </p>
          )}
        </div>
      </div>

      <div className="p-5 space-y-4 text-sm">
        {error && <p role="alert" className="text-xs text-destructive">No se han podido cargar los ajustes: {error}</p>}
        {!data && !error && <p className="text-xs text-muted-foreground">Cargando…</p>}
        {data && b && (
          <>
            {!data.modulo_encendido && (
              <p role="alert" className="text-xs p-2 rounded-md bg-warning-soft text-warning-soft-foreground flex items-start gap-1.5" data-testid="diplomas-modulo-apagado">
                <WarningCircle size={14} weight="bold" className="flex-shrink-0 mt-0.5" />
                La confirmación de datos está apagada para todo el CRM (Configuración › Módulos). Lo de aquí se guarda, pero no vale hasta que se encienda.
              </p>
            )}

            <div className="grid grid-cols-1 gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p id={`dip-conf-${projectId}`} className="font-semibold text-sm">Confirmación previa de datos</p>
                  <DeDonde origen={data.ajustes.confirmacion.origen} puede={puede} alVolver={() => volver('confirmacion')} />
                </div>
                <DosOpciones id={`dip-conf-${projectId}`} valor={b.confirmacion} si="Sí, se pide" no="No, se emite directo"
                  deshabilitado={!puede || guardando} alCambiar={(v) => setB({ ...b, confirmacion: v })} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor={`dip-dias-${projectId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">Días para contestar</label>
                  <input id={`dip-dias-${projectId}`} inputMode="numeric" value={b.dias} disabled={!puede || guardando}
                    onChange={(e) => setB({ ...b, dias: e.target.value.replace(/\D/g, '') })} aria-invalid={!!errorDias}
                    className="w-full sm:w-32 h-10 px-3 rounded-md border border-border bg-card text-sm disabled:opacity-60" />
                  <div className="mt-1"><DeDonde origen={data.ajustes.dias.origen} puede={puede} alVolver={() => volver('dias')} /></div>
                  {errorDias && <p role="alert" className="text-[11px] text-destructive">{errorDias}</p>}
                </div>
                <div>
                  <label htmlFor={`dip-int-${projectId}`} className="text-[11px] font-semibold text-muted-foreground mb-1 block">Intentos del enlace</label>
                  <input id={`dip-int-${projectId}`} inputMode="numeric" value={b.intentos} disabled={!puede || guardando}
                    onChange={(e) => setB({ ...b, intentos: e.target.value.replace(/\D/g, '') })} aria-invalid={!!errorIntentos}
                    className="w-full sm:w-32 h-10 px-3 rounded-md border border-border bg-card text-sm disabled:opacity-60" />
                  <div className="mt-1"><DeDonde origen={data.ajustes.intentos.origen} puede={puede} alVolver={() => volver('intentos')} /></div>
                  {errorIntentos && <p role="alert" className="text-[11px] text-destructive">{errorIntentos}</p>}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p id={`dip-correo-${projectId}`} className="font-semibold text-sm">Correo al alumno</p>
                  <DeDonde origen={data.ajustes.enviar_correo.origen} puede={puede} alVolver={() => volver('enviar_correo')} />
                </div>
                <DosOpciones id={`dip-correo-${projectId}`} valor={b.enviar_correo} si="Sale de verdad" no="Simulado"
                  deshabilitado={!puede || guardando} alCambiar={(v) => setB({ ...b, enviar_correo: v })} />
              </div>
              {!b.enviar_correo && (
                <p className="text-[11px] text-muted-foreground -mt-2">Simulado: el correo no sale; a quien lo pide se le da el enlace para probarlo.</p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p id={`dip-auto-${projectId}`} className="font-semibold text-sm">Cómo se pide</p>
                  <DeDonde origen={data.ajustes.automatica.origen} puede={puede} alVolver={() => volver('automatica')} />
                </div>
                <DosOpciones id={`dip-auto-${projectId}`} valor={b.automatica} si="Sola, al terminar el curso" no="La pide una persona"
                  deshabilitado={!puede || guardando} alCambiar={(v) => setB({ ...b, automatica: v })} />
              </div>
            </div>

            {puede ? (
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border">
                <button type="button" disabled={guardando || !pendientes || !!errorDias || !!errorIntentos}
                  onClick={() => mandar(cambios(), 'Ajustes de los diplomas guardados')}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 disabled:opacity-50">
                  <FloppyDisk size={14} weight="bold" /> {guardando ? 'Guardando…' : 'Guardar'}
                </button>
                {pendientes > 0 && <span className="text-xs text-muted-foreground">{pendientes === 1 ? 'Un cambio sin guardar' : `${pendientes} cambios sin guardar`}</span>}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Solo para ver: los cambia un administrador del campus.</p>
            )}
          </>
        )}
      </div>
    </section>
  );
}
