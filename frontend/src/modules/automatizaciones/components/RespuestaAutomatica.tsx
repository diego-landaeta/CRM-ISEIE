import { useCallback, useEffect, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { Seccion } from '@/shared/components/ui/Seccion';
import Segmentado from '@/shared/components/ui/Segmentado';
import Dialogo from '@/shared/components/ui/Dialogo';
import Casilla from '@/shared/components/ui/Casilla';
import { Button } from '@/shared/components/ui/button';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import { nombreDelPais } from '@/shared/lib/paises';
import { automatizacionesApi, type Condiciones, type Modo, type Pantalla, type Regla } from '../api/automatizaciones.api';
import ReglaDialogo from './ReglaDialogo';
import HistorialDialogo from './HistorialDialogo';
import SimularDialogo from './SimularDialogo';

/**
 * «Respuesta automática» (CRM#1714): el correo que recibe quien rellena un
 * formulario, desde el CRM y no desde Make. Va en Email, encima de las
 * secuencias. Quien no tiene el permiso no la ve ni se le pide
 * nada al servidor.
 */

const MODOS: Array<{ clave: Modo; texto: string; title: string }> = [
  { clave: 'apagada', texto: 'Apagada', title: 'No hace nada' },
  { clave: 'ensayo', texto: 'Ensayo', title: 'Apunta lo que haría, sin enviar' },
  { clave: 'encendida', texto: 'Encendida', title: 'Envía el correo' },
];

export const mensajeDe = (err: unknown): string => {
  const e = err as { data?: { error?: string } };
  return e?.data?.error || 'Inténtalo de nuevo en un momento.';
};

/** A quién contesta, en una línea. */
export function aQuien(c: Condiciones): string {
  const n = (lista: unknown[] | undefined, una: string, varias: string) => (lista?.length ? `${lista.length} ${lista.length === 1 ? una : varias}` : null);
  const partes = [
    c.paises?.length ? c.paises.map(nombreDelPais).join(', ') : null,
    n(c.canales, 'origen', 'orígenes'),
    n(c.productos, 'formación', 'formaciones'),
    n(c.gestoras, 'gestora', 'gestoras'),
  ].filter(Boolean);
  return partes.length ? `Solo ${partes.join(' · ')}` : 'A todos los prospectos nuevos';
}

function cuentas(r: Regla): string {
  const partes = [
    r.enviados && `${r.enviados} ${r.enviados === 1 ? 'enviado' : 'enviados'}`, r.ensayados && `${r.ensayados} en ensayo`,
    r.omitidos && `${r.omitidos} ${r.omitidos === 1 ? 'omitido' : 'omitidos'}`, r.fallidos && `${r.fallidos} ${r.fallidos === 1 ? 'fallido' : 'fallidos'}`,
  ].filter(Boolean);
  return partes.length ? `30 días: ${partes.join(', ')}` : 'Sin actividad en 30 días';
}

export default function RespuestaAutomatica({ projectId }: { projectId: number }) {
  const { can } = usePermission();
  return can('automatizaciones.view') ? <Reglas projectId={projectId} /> : null;
}

function Reglas({ projectId }: { projectId: number }) {
  const [datos, setDatos] = useState<Pantalla | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<Regla | 'nueva' | null>(null);
  const [historial, setHistorial] = useState<Regla | null>(null);
  const [simulando, setSimulando] = useState<Regla | null>(null);
  const [encendiendo, setEncendiendo] = useState<Regla | null>(null);
  const [borrando, setBorrando] = useState<Regla | null>(null);
  const [makeApagado, setMakeApagado] = useState(false);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const res = await automatizacionesApi.pantalla(projectId);
      setDatos(Array.isArray(res?.data?.reglas) ? res.data : null);
      setError(null);
    } catch (err) {
      setDatos(null);
      // Sin permiso no se enseña nada; cualquier otro fallo, se dice.
      setError((err as { status?: number })?.status === 403 ? null : mensajeDe(err));
    }
  }, [projectId]);
  useEffect(() => { setDatos(null); cargar(); }, [cargar]);

  if (error) {
    return (
      <Seccion titulo="Respuesta automática" accion={<Button variant="outline" onClick={cargar}>Reintentar</Button>}>
        <p className="text-sm text-muted-foreground">No se han podido leer las reglas. {error}</p>
      </Seccion>
    );
  }
  if (!datos) return null;

  async function hacer(accion: () => Promise<unknown>, fallo: string): Promise<boolean> {
    setOcupado(true);
    try { await accion(); await cargar(); return true; } catch (err) {
      toast({ title: fallo, description: mensajeDe(err), variant: 'destructive' });
      return false;
    } finally { setOcupado(false); }
  }

  function cambiarModo(r: Regla, modo: Modo) {
    if (modo === r.modo || ocupado) return;
    if (modo === 'encendida') { setMakeApagado(false); setEncendiendo(r); return; }
    hacer(() => automatizacionesApi.cambiar(projectId, r.id, { modo }), 'No se pudo cambiar la regla');
  }

  const editar = datos.puede_editar;
  return (
    <Seccion
      titulo="Respuesta automática"
      detalle="El correo que recibe quien rellena un formulario. Contesta una sola regla: la que más condiciones cumple."
      accion={editar && <Button variant="outline" onClick={() => setEditando('nueva')}><Plus size={14} /> Nueva regla</Button>}
      sinRelleno
    >
      {!datos.reglas.length && <p className="px-4 pb-4 text-sm text-muted-foreground lg:px-6">Sin reglas en este campus: el CRM no contesta a nadie por su cuenta.</p>}
      <div className="divide-y divide-border">
        {datos.reglas.map((r) => (
          <div key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 lg:px-6">
            <div className="min-w-0 flex-[1_1_16rem] [overflow-wrap:anywhere]">
              <h3 className="text-sm font-medium">{r.nombre}</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {aQuien(r.condiciones)} · {r.plantilla && r.plantilla_activa ? r.plantilla : <span className="text-destructive">Falta la plantilla</span>}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {cuentas(r)}{r.modo === 'encendida' && r.encendida_por_nombre ? ` · La encendió ${r.encendida_por_nombre}` : ''}
              </p>
            </div>
            {editar
              ? <Segmentado etiqueta={`Modo de ${r.nombre}`} opciones={MODOS} valor={r.modo} onCambiar={(m) => cambiarModo(r, m)} />
              : <span className="text-xs text-muted-foreground">{MODOS.find((m) => m.clave === r.modo)?.texto}</span>}
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="ghost" onClick={() => setSimulando(r)}>Probar</Button>
              <Button variant="ghost" onClick={() => setHistorial(r)}>Historial</Button>
              {editar && <Button variant="ghost" onClick={() => setEditando(r)}>Editar</Button>}
              {editar && r.modo !== 'encendida' && <Button variant="ghost" className="text-destructive" onClick={() => setBorrando(r)}>Borrar</Button>}
            </div>
          </div>
        ))}
      </div>

      {editando && (
        <ReglaDialogo
          projectId={projectId}
          regla={editando === 'nueva' ? null : editando}
          opciones={datos.opciones}
          onCerrar={() => setEditando(null)}
          onGuardada={() => { setEditando(null); cargar(); }}
        />
      )}
      {historial && <HistorialDialogo projectId={projectId} regla={historial} puedeEditar={editar} onCerrar={() => { setHistorial(null); cargar(); }} />}
      {simulando && <SimularDialogo projectId={projectId} regla={simulando} onCerrar={() => setSimulando(null)} />}

      <Dialogo
        open={encendiendo !== null}
        onClose={() => setEncendiendo(null)}
        titulo="Encender la respuesta automática"
        ayuda={encendiendo?.nombre}
        bloqueado={ocupado}
        accion={{
          texto: 'Encender',
          disabled: !makeApagado || ocupado,
          onClick: async () => {
            const r = encendiendo;
            if (r && await hacer(() => automatizacionesApi.cambiar(projectId, r.id, { modo: 'encendida', make_apagado: true }), 'No se pudo encender')) setEncendiendo(null);
          },
        }}
      >
        <div className="space-y-3 text-sm">
          <p>Desde ahora, cada prospecto nuevo que cumpla la regla recibe el correo. A los que ya están en el CRM no se les escribe.</p>
          <Casilla
            marcada={makeApagado}
            onCambiar={setMakeApagado}
            etiqueta="Make ya no contesta en este campus"
            descripcion="Si contestan los dos, el alumno recibe dos correos."
          />
        </div>
      </Dialogo>
      <Dialogo
        open={borrando !== null}
        onClose={() => setBorrando(null)}
        titulo="¿Borrar la regla?"
        ayuda={borrando?.nombre}
        bloqueado={ocupado}
        focoEnCancelar
        accion={{
          texto: 'Borrar', tono: 'peligro', disabled: ocupado,
          onClick: async () => {
            const r = borrando;
            if (r && await hacer(() => automatizacionesApi.borrar(projectId, r.id), 'No se pudo borrar')) setBorrando(null);
          },
        }}
      >
        <p className="text-sm">Se borra también su historial. Los correos ya enviados siguen en el registro de correos.</p>
      </Dialogo>
    </Seccion>
  );
}
