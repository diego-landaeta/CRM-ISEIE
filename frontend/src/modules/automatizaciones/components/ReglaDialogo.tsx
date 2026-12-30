import { useEffect, useState } from 'react';
import Dialogo from '@/shared/components/ui/Dialogo';
import Field from '@/shared/components/ui/Field';
import Select from '@/shared/components/ui/Select';
import Casilla from '@/shared/components/ui/Casilla';
import { CHANNEL_LABELS } from '@/shared/components/ui/ChannelBadge';
import { inputClass } from '@/shared/lib/ui';
import { cn } from '@/shared/lib/utils';
import { toast } from '@/shared/hooks/useToast';
import { emailTemplatesApi, type EmailTemplate } from '@/modules/email-templates/api/templates.api';
import { automatizacionesApi, type Condiciones, type Opcion, type Pantalla, type Regla } from '../api/automatizaciones.api';

const CANALES = ['meta_ads', 'meta_whatsapp', 'instagram', 'google_ads', 'tiktok_ads', 'organico', 'chatgpt_ia', 'directo', 'referido', 'whatsapp'];
const ETIQUETAS = CHANNEL_LABELS as Record<string, string>;

/** «ES, ie» → ['ES', 'IE'] */
export const leerPaises = (texto: string): string[] =>
  [...new Set(texto.toUpperCase().split(/[\s,;]+/).filter(Boolean))];

function Elegir<T extends string | number>({ titulo, opciones, elegidas, onCambiar }: {
  titulo: string;
  opciones: Array<{ clave: T; texto: string }>;
  elegidas: T[];
  onCambiar: (v: T[]) => void;
}) {
  const [busca, setBusca] = useState('');
  const visibles = opciones.filter((o) => o.texto.toLowerCase().includes(busca.toLowerCase())).slice(0, 100);
  return (
    <fieldset>
      <legend className="mb-1 text-xs font-medium">{titulo} <span className="font-normal text-muted-foreground">{elegidas.length ? `Elegido: ${elegidas.length}` : 'Sin límite'}</span></legend>
      {opciones.length > 12 && (
        <input autoComplete="off" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label={`Buscar en ${titulo.toLowerCase()}`} placeholder="Buscar" className={cn(inputClass, 'mb-1 h-8')} />
      )}
      <div className="max-h-36 space-y-1 overflow-y-auto rounded-md border border-border p-2">
        {visibles.map((o) => (
          <Casilla
            key={o.clave}
            etiqueta={o.texto}
            marcada={elegidas.includes(o.clave)}
            onCambiar={(si) => onCambiar(si ? [...elegidas, o.clave] : elegidas.filter((x) => x !== o.clave))}
          />
        ))}
        {!visibles.length && <p className="text-xs text-muted-foreground">Nada que elegir</p>}
      </div>
    </fieldset>
  );
}

const deOpciones = (o: Opcion[]) => o.map((x) => ({ clave: x.id, texto: x.nombre }));

export default function ReglaDialogo({ projectId, regla, opciones, onCerrar, onGuardada }: {
  projectId: number;
  regla: Regla | null;
  opciones: Pantalla['opciones'];
  onCerrar: () => void;
  onGuardada: () => void;
}) {
  const [nombre, setNombre] = useState(regla?.nombre || '');
  const [plantillaId, setPlantillaId] = useState<number | null>(regla?.template_id ?? null);
  const [paises, setPaises] = useState((regla?.condiciones.paises || []).join(', '));
  const [cond, setCond] = useState<Condiciones>(regla?.condiciones || {});
  const [plantillas, setPlantillas] = useState<EmailTemplate[] | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    let vivo = true;
    emailTemplatesApi.list(projectId, false)
      .then((r) => { if (vivo) setPlantillas(Array.isArray(r?.data) ? r.data : []); })
      .catch(() => { if (vivo) setPlantillas([]); });
    return () => { vivo = false; };
  }, [projectId]);

  const codigos = leerPaises(paises);
  const paisMal = codigos.find((c) => !/^[A-Z]{2}$/.test(c));

  async function guardar() {
    if (!nombre.trim() || !plantillaId || paisMal) return;
    setGuardando(true);
    const d = { nombre: nombre.trim(), template_id: plantillaId, condiciones: { ...cond, paises: codigos } };
    try {
      if (regla) await automatizacionesApi.cambiar(projectId, regla.id, d);
      else await automatizacionesApi.crear(projectId, d);
      toast({ title: regla ? 'Regla guardada' : 'Regla creada, apagada' });
      onGuardada();
    } catch (err) {
      const e = err as { data?: { error?: string } };
      toast({ title: 'No se pudo guardar la regla', description: e?.data?.error || 'Inténtalo de nuevo en un momento.', variant: 'destructive' });
      setGuardando(false);
    }
  }

  return (
    <Dialogo
      open
      onClose={onCerrar}
      titulo={regla ? 'Editar regla' : 'Nueva regla'}
      ayuda="Cuando entra un prospecto por un formulario, se le contesta con la plantilla."
      ancho="xl"
      bloqueado={guardando}
      accion={{ texto: 'Guardar', onClick: guardar, disabled: guardando || !nombre.trim() || !plantillaId || !!paisMal }}
    >
      <div className="space-y-4">
        <Field label="Nombre" required htmlFor="regla-nombre">
          <input id="regla-nombre" autoComplete="off" maxLength={150} value={nombre} onChange={(e) => setNombre(e.target.value)} className={cn(inputClass, 'h-9')} />
        </Field>
        <Field label="Plantilla" required htmlFor="regla-plantilla" hint={plantillas && !plantillas.length ? 'Este campus no tiene plantillas activas: crea una en Email › Plantillas.' : undefined}>
          <Select<number | null>
            id="regla-plantilla"
            value={plantillaId}
            onChange={setPlantillaId}
            options={(plantillas || []).map((t) => ({ value: t.id as number | null, label: t.name }))}
            placeholder="Elige una"
            ariaLabel="Plantilla"
          />
        </Field>
        <p className="text-xs font-medium text-muted-foreground">A quién contesta. Sin elegir nada, a todos.</p>
        <Field label="Países" htmlFor="regla-paises" hint={paisMal ? `«${paisMal}» no es un código de dos letras.` : 'El de la web por la que entra, con dos letras: IE, FR.'}>
          <input id="regla-paises" autoComplete="off" value={paises} onChange={(e) => setPaises(e.target.value)} className={cn(inputClass, 'h-9')} />
        </Field>
        <Elegir titulo="Orígenes" opciones={CANALES.map((c) => ({ clave: c, texto: ETIQUETAS[c] || c }))} elegidas={cond.canales || []} onCambiar={(canales) => setCond({ ...cond, canales })} />
        <Elegir titulo="Formaciones" opciones={deOpciones(opciones.productos)} elegidas={cond.productos || []} onCambiar={(productos) => setCond({ ...cond, productos })} />
        <Elegir titulo="Gestoras" opciones={deOpciones(opciones.gestoras)} elegidas={cond.gestoras || []} onCambiar={(gestoras) => setCond({ ...cond, gestoras })} />
      </div>
    </Dialogo>
  );
}
