import { useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';
import Casilla from '@/shared/components/ui/Casilla';
import { Button } from '@/shared/components/ui/button';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/hooks/useToast';
import { generarClave, revisionApi, type Cruce, type Revision } from '../lib/revision';

export default function CruceDialogo({ projectId, cruce, formularios, onCerrar, onGuardado }: {
  projectId: number;
  cruce: Cruce | null;
  formularios: Array<{ id: number; nombre: string }>;
  onCerrar: () => void;
  onGuardado: (r: Revision) => void;
}) {
  const [formId, setFormId] = useState<number | null>(cruce?.form_template_id ?? formularios[0]?.id ?? null);
  const [url, setUrl] = useState(cruce?.url || '');
  const [nombres, setNombres] = useState((cruce?.formularios_web || []).join(', '));
  const [clave, setClave] = useState('');
  const [activo, setActivo] = useState(cruce?.activo ?? false);
  const [guardando, setGuardando] = useState(false);
  const falta = !formId || !url.trim() || (!cruce && !clave.trim());

  async function guardar() {
    if (falta || !formId) return;
    setGuardando(true);
    try {
      const r = await revisionApi.guardarCruce(projectId, {
        form_template_id: formId, url: url.trim(), activo,
        formularios_web: nombres.split(',').map((n) => n.trim()).filter(Boolean),
        ...(clave.trim() ? { clave: clave.trim() } : {}),
      });
      if (r.data) onGuardado(r.data);
      onCerrar();
    } catch (err) {
      toast({ title: 'No se pudo guardar', description: (err as { data?: { error?: string } })?.data?.error, variant: 'destructive' });
      setGuardando(false);
    }
  }

  return (
    <Dialogo
      open
      onClose={onCerrar}
      titulo="Cruce con la web"
      ayuda="La web dice cuántos envíos tuvo en 48 horas, sin dar ningún dato personal, y el CRM mira si falta alguno."
      bloqueado={guardando}
      accion={{ texto: guardando ? 'Guardando…' : 'Guardar', onClick: guardar, disabled: falta || guardando }}
    >
      <div className="space-y-4">
        <Field label="Formulario del CRM" htmlFor="cruce-form">
          <Select id="cruce-form" value={formId} onChange={setFormId} options={formularios.map((f) => ({ value: f.id as number | null, label: f.nombre }))} />
        </Field>
        <Field label="Dirección del complemento en la web" htmlFor="cruce-url">
          <input id="cruce-url" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/wp-json/crm-revision/v1/envios" className={cn(inputClass, 'h-9 px-3')} />
        </Field>
        <Field label="Formularios de la web que se cuentan" htmlFor="cruce-nombres" hint="Su nombre en Elementor, separados por comas. Vacío: todos.">
          <input id="cruce-nombres" autoComplete="off" value={nombres} onChange={(e) => setNombres(e.target.value)} className={cn(inputClass, 'h-9 px-3')} />
        </Field>
        <Field
          label="Clave compartida"
          htmlFor="cruce-clave"
          hint={cruce ? 'Hay una guardada. Déjalo vacío para no cambiarla.' : 'La misma que en la web. Cópiala antes de guardar: después no se vuelve a ver.'}
        >
          <div className="flex gap-2">
            <input id="cruce-clave" autoComplete="off" value={clave} onChange={(e) => setClave(e.target.value)} className={cn(inputClass, 'h-9 min-w-0 flex-1 px-3')} />
            <Button variant="outline" onClick={() => setClave(generarClave())}>Generar</Button>
          </div>
        </Field>
        <Casilla marcada={activo} onCambiar={setActivo} etiqueta="Cruzar cada día" />
      </div>
    </Dialogo>
  );
}
