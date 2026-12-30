import { useCallback, useEffect, useState } from 'react';
import { Trash } from '@phosphor-icons/react';
import { Seccion } from '@/shared/components/ui/Seccion';
import Select from '@/shared/components/ui/Select';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import usePermission from '@/shared/hooks/usePermission';
import { toast } from '@/shared/hooks/useToast';
import CruceDialogo from './CruceDialogo';
import { cuando, fraseDe, revisionApi, type Hallazgo, type Revision, type TipoExclusion } from '../lib/revision';

const TIPOS: Array<{ value: TipoExclusion; label: string }> = [
  { value: 'pagina', label: 'Una página de la web' },
  { value: 'formulario_web', label: 'Un formulario de la web' },
  { value: 'formulario', label: 'Un webhook entero' },
];
const avisar = (title: string, err: unknown) =>
  toast({ title, description: (err as { data?: { error?: string } })?.data?.error, variant: 'destructive' });

/** Al pie de Conexión › Webhooks › Prospectos: la revisión diaria de este campus. */
export default function RevisionDiaria({ projectId, formularios }: {
  projectId: number;
  formularios: Array<{ id: number; nombre: string }>;
}) {
  // Apagada, solo la ve quien puede encenderla: a los demás no les cambia la pantalla.
  const { can } = usePermission();
  const puedeEncender = can('tareas_programadas.edit');
  const [datos, setDatos] = useState<Revision | null>(null);
  const [fallo, setFallo] = useState(false);
  const [ahora, setAhora] = useState<Hallazgo[] | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [tipo, setTipo] = useState<TipoExclusion>('pagina');
  const [valor, setValor] = useState('');
  const [formId, setFormId] = useState<number | null>(null);
  const [cruceAbierto, setCruceAbierto] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await revisionApi.ver(projectId);
      setDatos(Array.isArray(r?.data?.exclusiones) ? r.data : null);
      setFallo(false);
    } catch { setFallo(true); }
  }, [projectId]);
  useEffect(() => { setDatos(null); setAhora(null); cargar(); }, [cargar]);

  async function hacer(titulo: string, fn: () => Promise<void>) {
    setOcupado(true);
    try { await fn(); } catch (err) { avisar(titulo, err); } finally { setOcupado(false); }
  }
  const revisar = () => hacer('No se pudo revisar', async () => {
    const r = await revisionApi.revisar(projectId);
    setAhora(r.data || []);
  });
  const excluir = () => hacer('No se pudo excluir', async () => {
    const r = await revisionApi.excluir(projectId, tipo === 'formulario' ? { tipo, form_template_id: formId as number } : { tipo, valor: valor.trim() });
    if (r.data) setDatos(r.data);
    setValor('');
  });
  const quitar = (id: number) => hacer('No se pudo quitar', async () => {
    const r = await revisionApi.quitar(projectId, id);
    if (r.data) setDatos(r.data);
  });

  if (fallo && puedeEncender) {
    return (
      <Seccion titulo="Revisión diaria">
        <p className="text-sm">No se ha podido leer la revisión. <Button variant="outline" onClick={cargar}>Reintentar</Button></p>
      </Seccion>
    );
  }
  if (!datos || (!datos.encendida && !puedeEncender)) return null;

  const { ultima, cruce } = datos;
  const lista = ahora ?? ultima?.hallazgos ?? [];
  const cabecera = ahora ? 'Ahora mismo'
    : !ultima ? 'Todavía no se ha hecho ninguna'
      : ultima.estado === 'hecha' && ultima.acabada_at ? `Última: ${cuando(ultima.acabada_at)}`
        : ultima.estado === 'fallida' ? 'La última no se pudo completar' : 'Haciéndose';
  const limpio = ahora ? !ahora.length : ultima?.estado === 'hecha' && !lista.length;

  return (
    <>
      <Seccion
        titulo="Revisión diaria"
        detalle={datos.encendida
          ? 'Cada mañana mira si algún envío de la web no ha entrado y avisa por correo solo si hay algo nuevo.'
          : 'Apagada: no revisa ni avisa. Se enciende en Configuración › Módulos y tareas programadas.'}
        accion={<Button variant="outline" onClick={revisar} disabled={ocupado}>Revisar ahora</Button>}
      >
        <p className="text-xs text-muted-foreground">{cabecera}</p>
        {limpio && <p className="mt-1 text-sm">Todo ha entrado bien.</p>}
        {!!lista.length && (
          <ul className="mt-1 space-y-1 text-sm">
            {lista.map((h, i) => <li key={i} className="text-destructive [overflow-wrap:anywhere]">{fraseDe(h)}</li>)}
          </ul>
        )}
      </Seccion>

      <Seccion titulo="No avisar de" detalle="Por ejemplo, la página donde se apuntan los profesores.">
        {!!datos.exclusiones.length && (
          <ul className="mb-3 divide-y divide-border text-sm">
            {datos.exclusiones.map((e) => {
              const nombre = e.tipo === 'formulario' ? e.formulario || `#${e.form_template_id}` : e.valor;
              return (
                <li key={e.id} className="flex items-center justify-between gap-2 py-1">
                  <span className="min-w-0 break-all">{nombre} <span className="text-xs text-muted-foreground">{TIPOS.find((t) => t.value === e.tipo)?.label}</span></span>
                  <Button variant="ghost" size="icon" aria-label={`Volver a avisar de ${nombre}`} disabled={ocupado} onClick={() => quitar(e.id)}><Trash size={14} /></Button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex max-w-2xl flex-wrap items-center gap-2">
          <Select value={tipo} onChange={setTipo} options={TIPOS} ariaLabel="Qué excluir" className="w-full sm:w-56" />
          {tipo === 'formulario' ? (
            <Select value={formId} onChange={setFormId} placeholder="Elige un webhook" ariaLabel="Webhook" className="min-w-0 flex-1"
              options={formularios.map((f) => ({ value: f.id as number | null, label: f.nombre }))} />
          ) : (
            <input value={valor} onChange={(e) => setValor(e.target.value)} autoComplete="off" className={cn(inputClass, 'h-9 min-w-0 flex-1 px-3')}
              aria-label={tipo === 'pagina' ? 'Dirección de la página' : 'Nombre del formulario'}
              placeholder={tipo === 'pagina' ? 'https://…/profesores' : 'Su nombre en Elementor'} />
          )}
          <Button variant="outline" onClick={excluir} disabled={ocupado || (tipo === 'formulario' ? !formId : !valor.trim())}>Excluir</Button>
        </div>
      </Seccion>

      <Seccion
        titulo="Cruce con la web"
        detalle={cruce ? (cruce.activo ? 'Encendido: cada día se comparan los envíos de las últimas 48 horas.' : 'Puesto, pero apagado.') : 'Sin poner. Hace falta un complemento en la web.'}
        accion={<Button variant="outline" onClick={() => setCruceAbierto(true)} disabled={!formularios.length}>{cruce ? 'Cambiar' : 'Poner'}</Button>}
      />
      {cruceAbierto && (
        <CruceDialogo projectId={projectId} cruce={cruce} formularios={formularios} onCerrar={() => setCruceAbierto(false)} onGuardado={setDatos} />
      )}
    </>
  );
}
