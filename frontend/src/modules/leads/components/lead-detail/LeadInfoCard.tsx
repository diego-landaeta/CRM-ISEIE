import { useEffect, useState, type ReactNode } from 'react';
import { X, Check } from '@phosphor-icons/react';
import { telefonoImposible } from '@/shared/lib/telefono';
import { nombreDelPais } from '@/shared/lib/paises';
import { CHANNEL_LABELS } from '@/shared/components/ui/ChannelBadge';
import SeccionPlegable, { ListaDatos } from '@/shared/components/ui/SeccionPlegable';
import { toast } from '@/shared/hooks/useToast';
import { inputClass } from './InfoField';
import Field from '@/shared/components/ui/Field';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import Select from '@/shared/components/ui/Select';
import type { Lead } from '@/shared/types';

interface LeadInfoCardProps {
  lead: Lead;
  onUpdate: (fields: Partial<Lead>) => Promise<unknown> | unknown;
  /** La campaña por la que entró (de sus UTM), para «Origen». */
  campana?: string | null;
  /** El detalle del origen (todas sus UTM): se abre pulsando «Origen». */
  detalleOrigen?: ReactNode;
}

const CANAL_OPTIONS = [
  { value: 'directo', label: 'Directo' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'meta_whatsapp', label: 'Meta · WhatsApp' },
  { value: 'meta_ads', label: 'Meta Ads' },
  { value: 'google_ads', label: 'Google Ads' },
  { value: 'tiktok_ads', label: 'TikTok Ads' },
  { value: 'organico', label: 'Orgánico' },
  { value: 'referido', label: 'Referido' },
  { value: 'chatgpt_ia', label: 'ChatGPT IA' },
];

export default function LeadInfoCard({ lead, onUpdate, campana, detalleOrigen }: LeadInfoCardProps) {
  const [editMode, setEditMode] = useState(false);
  const [verOrigen, setVerOrigen] = useState(false);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [telefono, setTelefono] = useState('');
  const [notas, setNotas] = useState('');
  const [canal, setCanal] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (editMode && lead) {
      setNombre(lead.nombre || '');
      setEmail(lead.email || '');
      setTelefono(lead.telefono || '');
      setNotas(lead.notas || '');
      setCanal((lead as any).canal_detectado || (lead as any).origen || 'directo');
    }
  }, [editMode, lead]);

  async function handleSave() {
    setLoading(true);
    try {
      const fields: Partial<Lead> & { canal?: string } = {};
      if (nombre !== lead.nombre) fields.nombre = nombre.trim();
      if ((email || '') !== (lead.email || '')) (fields as any).email = email.trim() || null;
      if ((telefono || '') !== (lead.telefono || '')) fields.telefono = telefono.trim() || null;
      if ((notas || '') !== (lead.notas || '')) fields.notas = notas.trim() || null;
      const currentCanal = (lead as any).canal_detectado || (lead as any).origen || 'directo';
      if (canal !== currentCanal) fields.canal = canal;
      if (Object.keys(fields).length === 0) {
        setEditMode(false);
        return;
      }
      const result = await onUpdate(fields);
      if (
        result &&
        typeof result === 'object' &&
        'success' in result &&
        (result as { success?: boolean }).success === false
      ) {
        throw new Error((result as { error?: string }).error || 'No se pudo guardar el prospecto');
      }
      toast({ title: 'Lead actualizado' });
      setEditMode(false);
    } catch (err: unknown) {
      toast({ title: 'No se pudo guardar el prospecto', description: err instanceof Error ? err.message : String(err), variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }

  const canalActual = (lead as any).canal_detectado || lead.origen;
  const origen = [canalActual ? (CHANNEL_LABELS as Record<string, string>)[canalActual] || canalActual : null, campana ? `campaña ${campana}` : null].filter(Boolean).join(' · ');
  const imposible = telefonoImposible(lead.telefono);

  return (
    // `data-recorrido`: el paso «Sus datos» del recorrido de la ficha (#619).
    <SeccionPlegable
      titulo="Contacto"
      data-recorrido="ficha-datos"
      accion={!editMode ? (
        <button type="button" onClick={() => setEditMode(true)} aria-label="Editar"
          className="text-sm font-medium text-primary hover:underline">Editar</button>
      ) : (
        <span className="flex items-center gap-1">
          <button type="button" onClick={() => setEditMode(false)} disabled={loading}
            className="inline-flex h-7 items-center gap-1 rounded-[7px] px-2 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={14} aria-hidden="true" /> Cancelar
          </button>
          <button type="button" onClick={handleSave} disabled={loading}
            className="inline-flex h-7 items-center gap-1 rounded-[7px] bg-primary px-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50">
            <Check size={14} aria-hidden="true" /> {loading ? 'Guardando…' : 'Guardar'}
          </button>
        </span>
      )}
    >
      {!editMode ? (
        <ListaDatos filas={[
          ['Teléfono', lead.telefono ? (
            <>
              <span className="tabular-nums">{lead.telefono}</span>
              {/* Un número que no puede ser de nadie (#42): se avisa, no se bloquea. */}
              {imposible && (
                <p className="mt-1 text-xs font-medium text-warning-soft-foreground" role="status">
                  {imposible === 'corto'
                    ? 'Este número tiene muy pocos dígitos para ser real. Compruébalo antes de escribirle: el chat se abre igual y no le llega a nadie.'
                    : 'Este número tiene más dígitos de los que existen. Compruébalo antes de escribirle.'}
                </p>
              )}
            </>
          ) : <span className="text-tenue">Sin teléfono</span>],
          // Sin correo, lo dice: antes el campo quedaba en blanco (QA, 07/12).
          ['Correo', lead.email || <span className="text-tenue">Sin correo</span>],
          ['País', nombreDelPais(lead.pais || lead.pais_origen) || <span className="text-tenue">Sin país</span>],
          // El origen se lee de un vistazo; las UTM completas, al pulsarlo.
          ['Origen', detalleOrigen ? (
            <>
              <button type="button" onClick={() => setVerOrigen((v) => !v)} aria-expanded={verOrigen}
                title={verOrigen ? 'Ocultar el detalle del origen' : 'Ver el detalle del origen (UTM)'}
                className="text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                {origen || <span className="text-tenue">Sin origen</span>}
              </button>
              {verOrigen && <div className="mt-2">{detalleOrigen}</div>}
            </>
          ) : origen || <span className="text-tenue">Sin origen</span>],
          lead.notas && ['Notas', <span key="notas" className="whitespace-pre-line">{lead.notas}</span>],
        ]} />
      ) : (
        // Las piezas comunes, como en «Nuevo prospecto» (#106).
        <FilaCampos>
          <Field label="Nombre" htmlFor="ficha-nombre">
            <input autoComplete="off" id="ficha-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Email" htmlFor="ficha-email">
            <input autoComplete="off"
              id="ficha-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="correo@ejemplo.com"
              className={inputClass}
            />
          </Field>
          <Field label="Teléfono" htmlFor="ficha-telefono">
            <input autoComplete="off" id="ficha-telefono" value={telefono} onChange={(e) => setTelefono(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Canal" htmlFor="ficha-canal">
            <Select<string> id="ficha-canal" value={canal} onChange={setCanal} ariaLabel="Canal" options={CANAL_OPTIONS} placeholder={canal} />
          </Field>
          <Field label="Notas" htmlFor="ficha-notas" className="sm:col-span-2">
            <textarea autoComplete="off"
              id="ficha-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              rows={3}
              className={`${inputClass} h-auto py-2 resize-none`}
            />
          </Field>
        </FilaCampos>
      )}
    </SeccionPlegable>
  );
}
