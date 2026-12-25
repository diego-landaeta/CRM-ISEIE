import { useEffect, useState, useCallback } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { leadSchema, ORIGEN_OPTIONS, PAIS_OPTIONS, type LeadFormData } from '../validation/lead.schema';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useAuth } from '@/contexts/AuthContext';
import { useProducts } from '@/modules/products/hooks/useProducts';
import { X, Warning, Link as LinkIcon } from '@phosphor-icons/react';
import Portal from '@/shared/components/ui/portal';
import Select from '@/shared/components/ui/Select';
import ProductCombobox from './ProductCombobox';
import client from '@/shared/api/client';
import { detectCountryFromPhone } from '../lib/phoneCountry';
import { useEscapeKey } from '@/shared/hooks/useDialogA11y';
import type { Lead } from '@/shared/types';
import Field from '@/shared/components/ui/Field';
import FilaCampos from '@/shared/components/ui/FilaCampos';
import { inputClass } from '@/shared/lib/ui';
import { rutaApp } from '@/shared/lib/rutaApp';
import { esRolDeGestora } from '@/shared/lib/roles';
import { conMayuscula } from '@/shared/lib/fechas';
import { STATUS_LABELS } from '@/shared/components/ui/StatusBadge';

interface CustomFieldDef {
  id: number;
  field_key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'textarea' | 'select' | 'boolean';
  required?: boolean;
  options?: string[];
}

interface DuplicateLead {
  id: number;
  nombre: string;
  email: string;
  status?: string;
  estado?: string;
  created_at: string;
  responsable_id?: number | null;
  responsable_nombre?: string | null;
}

interface Props {
  open: boolean;
  onClose: () => void;
  lead: Lead | null;
  onSubmit: (data: LeadFormData & { custom_fields: Record<string, unknown> }) => Promise<void> | void;
}

export default function LeadFormDialog({ open, onClose, lead, onSubmit }: Props) {
  useEscapeKey(onClose, open);
  const { activeProject } = useProjectContext() as { activeProject: any };
  const effectiveProjectId = activeProject?.id ?? null;
  const effectiveProject = activeProject;

  const { user } = useAuth() as any;
  const isGestor = esRolDeGestora(user?.role);
  const { products, refetch: refetchProducts } = useProducts(effectiveProjectId);
  const isEdit = !!lead;
  const productoLabel = (effectiveProject as any)?.producto_label || 'Producto';

  const [customFields, setCustomFields] = useState<CustomFieldDef[]>([]);
  const [customValues, setCustomValues] = useState<Record<string, unknown>>({});
  const [duplicates, setDuplicates] = useState<DuplicateLead[]>([]);
  // Confirmación de duplicado bloqueante (busca por email O teléfono)
  const [pendingDup, setPendingDup] = useState<{
    lead: { id: number; nombre?: string; email?: string; telefono?: string; status?: string; responsable_nombre?: string; created_at?: string; masked?: boolean; message?: string };
    formData: LeadFormData;
    nombreFinal: string;
  } | null>(null);

  // Los personalizados obligatorios que se quedaron vacíos al pulsar «Crear».
  // Antes lo decía el globo del navegador; ahora, el Field de cada uno (#106).
  const [faltanPersonalizados, setFaltanPersonalizados] = useState<string[]>([]);
  // Y los de número con algo que no es un número: sin el globo del navegador
  // (noValidate) pasaban como vacíos.
  const [numerosMalos, setNumerosMalos] = useState<string[]>([]);
  const vacio = (k: string) => (customValues[k] ?? '') === '';
  // El nombre vacío sin marcar «No tiene nombre». En ISEIE el esquema deja el
  // nombre opcional (por esa casilla), así que lo dice el formulario, con la
  // misma frase que el CRM hermano: «Falta el nombre» (QA de Diego, 22/10).
  const [faltaNombre, setFaltaNombre] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    getValues,
    setValue,
    control,
    formState: { errors, isSubmitting },
  } = useForm<LeadFormData>({
    resolver: zodResolver(leadSchema),
    defaultValues: {
      nombre: '', email: '', telefono: '', whatsapp_usuario: '',
      origen: 'directo', producto_interes: '', pais: '', notas: '',
    },
  });

  // El aviso de un `refine` sin `path` (la forma de contacto) no cuelga de
  // ningún campo: zodResolver lo deja en la clave vacía, o en `root`.
  const errorSinCampo = (errors as Record<string, { message?: string } | undefined>)['']?.message
    ?? errors.root?.message;

  const watchedEmail = watch('email');
  const watchedTelefono = watch('telefono');
  const watchedUsuario = watch('whatsapp_usuario');
  const watchedNombre = watch('nombre');
  const avisoContacto = errorSinCampo && !(watchedEmail || watchedTelefono || watchedUsuario)
    ? errorSinCampo : undefined;
  const sinNombreMarcado = (customValues as any)?._sin_nombre === true;
  // Sin la casilla, el nombre sigue pidiendo al menos 2 letras (QA de CRM#1382:
  // «A» se creaba al dejar el nombre opcional en el esquema).
  const nombreEscrito = (watchedNombre || '').trim();
  const avisoNombre = !faltaNombre || sinNombreMarcado ? undefined
    : !nombreEscrito ? 'Falta el nombre'
    : nombreEscrito.length < 2 ? 'El nombre debe tener al menos 2 caracteres'
    : undefined;

  // Que se esta escribiendo: el numero, el usuario, o los dos.
  //
  // Al abrir una ficha que ya tiene usuario se enseña solo, sin que nadie tenga
  // que acordarse de cambiar el desplegable para verlo.
  type ModoContacto = 'numero' | 'usuario' | 'ambos';
  const [modoContacto, setModoContacto] = useState<ModoContacto>('numero');

  // Cargar custom fields al abrir dialog
  useEffect(() => {
    if (!open || !effectiveProjectId) return;
    (async () => {
      try {
        const res = await client.get(`/field-definitions/project/${effectiveProjectId}?entity=lead`);
        if (res.success) setCustomFields(res.data || []);
      } catch {}
    })();
  }, [open, effectiveProjectId]);

  useEffect(() => {
    if (open) {
      setDuplicates([]);
      // Los avisos de la vez anterior no se arrastran.
      setFaltanPersonalizados([]);
      setNumerosMalos([]);
      setFaltaNombre(false);
      reset(lead ? {
        nombre: lead.nombre || '',
        email: lead.email || '',
        telefono: lead.telefono || '',
        whatsapp_usuario: lead.whatsapp_usuario || '',
        origen: ((lead.origen as string)?.toLowerCase().replace(' ', '_') || 'directo') as LeadFormData['origen'],
        pais: lead.pais || '',
        producto_interes: lead.producto_interes || '',
        notas: lead.notas || '',
      } : {
        nombre: '', email: '', telefono: '', whatsapp_usuario: '', origen: 'directo', producto_interes: '', notas: '',
      });
      // Si ya tiene usuario, el desplegable se pone solo donde toca: nadie
      // tiene que acordarse de cambiarlo para ver lo que ya estaba guardado.
      setModoContacto(lead?.whatsapp_usuario
        ? (lead.telefono ? 'ambos' : 'usuario')
        : 'numero');
      setCustomValues((lead?.custom_fields as Record<string, unknown>) || {});
    }
  }, [open, lead, reset]);

  // Deteccion de duplicado debounce.
  // Usa /leads/lookup-by-email que IGNORA el filtro RBAC de gestor para
  // que pueda detectar duplicados aunque el lead pertenezca a otra asesora.
  const checkDuplicates = useCallback(async (email: string | undefined): Promise<void> => {
    if (!email || !email.includes('@') || !effectiveProjectId || isEdit) { setDuplicates([]); return; }
    try {
      const res = await client.get(`/leads/lookup-by-email?email=${encodeURIComponent(email)}&projectId=${effectiveProjectId}`);
      if (res.success) {
        setDuplicates((res.data as DuplicateLead[]) || []);
      }
    } catch { setDuplicates([]); }
  }, [effectiveProjectId, isEdit]);

  useEffect(() => {
    const t = setTimeout(() => checkDuplicates(watchedEmail), 600);
    return () => clearTimeout(t);
  }, [watchedEmail, checkDuplicates]);

  if (!open) return null;

  // El nombre vacío, sin la casilla «No tiene nombre». Se mira también cuando
  // el esquema falla por otra cosa: así salen todos los avisos a la vez.
  function nombreQueFalta(): boolean {
    const falta = !sinNombreMarcado && String(getValues('nombre') || '').trim().length < 2;
    setFaltaNombre(falta);
    return falta;
  }

  async function handleFormSubmit(data: LeadFormData, evento?: { target?: EventTarget | null }): Promise<void> {
    if (!effectiveProjectId) return;
    const sinNombre = nombreQueFalta();
    // Los mismos que comprobaba el navegador: los de texto, número, fecha y
    // área de texto. El desplegable y el sí/no nunca se comprobaron.
    const faltan = customFields
      .filter((f) => f.required && f.type !== 'select' && f.type !== 'boolean' && vacio(f.field_key))
      .map((f) => f.field_key);
    setFaltanPersonalizados(faltan);
    const malos = [...((evento?.target as Element | null)?.querySelectorAll<HTMLInputElement>('input[type=number][id^="prospecto-cf-"]') || [])]
      .filter((c) => c.validity?.badInput)
      .map((c) => c.id.replace('prospecto-cf-', ''));
    setNumerosMalos(malos);
    if (sinNombre || faltan.length || malos.length) return;
    let nombre = data.nombre;
    const sinNombreFlag = (customValues as any)?._sin_nombre === true;
    // Con la casilla marcada manda ella, aunque quedara algo escrito; y sin
    // teléfono, el correo: un número al azar no dice de quién es (QA de CRM#1382).
    if (sinNombreFlag) {
      const tag = data.telefono ? `tel ${data.telefono}` : data.email ? data.email : `${Date.now().toString().slice(-6)}`;
      nombre = `Anónimo (${tag})`;
    }

    // Check duplicado por email O teléfono (solo en creación, no edición)
    if (!isEdit && (data.email || data.telefono)) {
      try {
        const res = await client.post('/leads/check-duplicate', {
          project_id: effectiveProjectId,
          email: data.email || null,
          telefono: data.telefono || null,
          whatsapp_usuario: data.whatsapp_usuario || null,
        }) as { success: boolean; data?: { duplicate: any } };
        if (res?.success && res.data?.duplicate) {
          setPendingDup({ lead: res.data.duplicate, formData: data, nombreFinal: nombre });
          return; // espera decisión del usuario
        }
      } catch {
        // si el check falla, no bloqueamos — seguimos con el submit
      }
    }

    await proceedSubmit(data, nombre);
  }

  async function proceedSubmit(data: LeadFormData, nombre: string): Promise<void> {
    await onSubmit({ ...data, nombre, custom_fields: customValues, _project_id: effectiveProjectId } as any);
    onClose();
  }

  return (
    <Portal>
      <div role="dialog" aria-label={isEdit ? 'Editar prospecto' : 'Nuevo prospecto'} className="fixed inset-0 !m-0 z-[70] flex items-center justify-center sm:p-4">
        <div className="fixed inset-0 !m-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />

        <div className="relative bg-card rounded-lg border border-border shadow-[0_20px_25px_-5px_rgb(0_0_0/0.1)] w-full max-w-2xl mx-4 p-4 sm:p-6 overflow-y-auto max-h-[90vh]">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-lg font-semibold">{isEdit ? 'Editar prospecto' : 'Nuevo prospecto'}</h2>
              <p className="text-muted-foreground text-sm mt-0.5">{isEdit ? 'Actualiza la información del prospecto' : 'Registra un nuevo prospecto manualmente'}</p>
            </div>
            <button onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors p-1.5 rounded-lg hover:bg-muted">
              <X size={18} weight="bold" />
            </button>
          </div>

          {/* noValidate: los avisos los da el CRM (el esquema y los Field), no
              el globo del navegador (#106). */}
          <form onSubmit={handleSubmit(handleFormSubmit, () => { nombreQueFalta(); })} noValidate className="space-y-3">
            <FilaCampos>
              {/* La casilla, pegada al Nombre: en móvil quedaba bajo el Email (QA de CRM#1382). */}
              <div className="space-y-2">
                <Field label="Nombre"
                  required={!sinNombreMarcado} error={avisoNombre || errors.nombre?.message} htmlFor="prospecto-nombre">
                  <input autoComplete="off" id="prospecto-nombre"
                    {...register('nombre')}
                    placeholder={sinNombreMarcado ? 'Se guardará como «Anónimo»' : 'Nombre completo'}
                    className={inputClass}
                    disabled={sinNombreMarcado}
                  />
                </Field>
                {/* Para quien llega sin nombre: evita juntar a todos los «Sin nombre» como duplicados. */}
                <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sinNombreMarcado}
                    onChange={(e) => {
                      const marcado = e.target.checked;
                      setCustomValues((v) => ({ ...(v as any), _sin_nombre: marcado }));
                      if (marcado) { setValue('nombre', ''); setFaltaNombre(false); }
                    }}
                    className="accent-primary"
                  />
                  <span><strong>No tiene nombre</strong>: se guarda como «Anónimo» con su teléfono o su correo.</span>
                </label>
              </div>
              <Field label="Email" error={errors.email?.message} hint="Opcional si pones teléfono" htmlFor="prospecto-email">
                <input autoComplete="off" id="prospecto-email" {...register('email')} type="email" placeholder="correo@ejemplo.com (opcional)" className={inputClass} />
              </Field>
            </FilaCampos>

            {duplicates.length > 0 && (
              <div className="bg-warning-soft border border-warning/30 rounded-md p-3 flex gap-3 items-start">
                <Warning size={16} weight="fill" className="text-warning flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-warning dark:text-warning">
                    Ya existe {duplicates.length} lead{duplicates.length > 1 ? 's' : ''} con ese email
                  </p>
                  {duplicates.slice(0, 3).map(d => {
                    // Gestor solo puede abrir leads asignados a él/ella.
                    // Si es de otra gestora, mostramos info pero sin link clicable.
                    const isMine = !isGestor || d.responsable_id === user?.id;
                    const responsableLabel = d.responsable_nombre || 'Sin asignar';
                    const inner = (
                      <>
                        <LinkIcon size={10} /> {d.nombre} — {d.status || d.estado} — Asignado a <strong>{responsableLabel}</strong> — {new Date(d.created_at).toLocaleDateString('es-ES')}
                      </>
                    );
                    return isMine ? (
                      <a key={d.id} href={rutaApp(`/leads/${d.id}`)} target="_blank" rel="noopener noreferrer"
                        className="text-secundario text-warning hover:underline flex items-center gap-1 mt-0.5"
                      >{inner}</a>
                    ) : (
                      <div key={d.id} className="text-secundario text-warning flex items-center gap-1 mt-0.5"
                        title="Este lead pertenece a otra asesora — contacta con ella para coordinar"
                      >{inner}</div>
                    );
                  })}
                  {isGestor && duplicates.some(d => d.responsable_id !== user?.id) && (
                    <p className="text-secundario text-warning mt-1.5 italic">
                      Hay duplicados asignados a otras asesoras. Coordina con ellas antes de crear un registro nuevo.
                    </p>
                  )}
                </div>
              </div>
            )}

            <FilaCampos>
              <Field label="Teléfono" error={errors.telefono?.message} hint="Opcional si pones email" htmlFor="prospecto-telefono">
                <div className="relative">
                  <input autoComplete="off" id="prospecto-telefono" {...register('telefono')} placeholder="+34 600 000 000 (opcional)" className={inputClass + ' pr-14'} />
                  {(() => {
                    const c = detectCountryFromPhone(watchedTelefono);
                    if (!c) return null;
                    return (
                      <span
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-base leading-none pointer-events-none"
                        title={c.name}
                      >
                        {c.flag} <span className="text-xs text-muted-foreground align-middle">{c.code}</span>
                      </span>
                    );
                  })()}
                </div>
              </Field>
              <Field label="Origen" required error={errors.origen?.message} htmlFor="prospecto-origen">
                <Controller
                  name="origen"
                  control={control}
                  render={({ field }) => (
                    <Select<LeadFormData['origen']>
                      id="prospecto-origen"
                      value={field.value}
                      onChange={field.onChange}
                      options={ORIGEN_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
                      ariaLabel="Origen"
                    />
                  )}
                />
              </Field>
            </FilaCampos>
              {/* Numero o usuario de WhatsApp.
                  El desplegable elige QUE se esta escribiendo, no «uno u otro
                  para siempre»: la misma persona puede tener los dos, y con
                  «Ambos» se ven los dos campos a la vez.

                  Se valida distinto segun el tipo: un numero lleva prefijo de
                  pais y solo cifras; un usuario no. Validar un usuario con las
                  reglas de un telefono lo rechazaria siempre. */}
              <Field label="Contacto de WhatsApp" htmlFor="prospecto-whatsapp"
                hint="Elige si tienes su número, su usuario, o los dos">
                {/* El ancho lo ponen las envolturas, NO las clases del campo.
                    Antes el desplegable llevaba `w-40` encima de `inputClass`,
                    que ya trae `w-full`: en la hoja de estilos gana `w-full`, el
                    desplegable ocupaba la fila entera y empujaba el campo del
                    usuario FUERA del dialogo. El campo existia —salia la barra de
                    desplazamiento horizontal— pero no se podia ver ni rellenar,
                    asi que eligiendo «Ambos» solo se podia poner el numero.

                    `min-w-0` en el segundo hace falta: sin el, un elemento flex
                    no baja de su contenido y vuelve a desbordar. */}
                <div className="flex gap-2 items-start">
                  {/* El desplegable del CRM, no el del sistema. Era el unico
                      control del formulario con la flecha del navegador, al
                      lado de «Origen» y «Pais» que llevan la del CRM: un solo
                      campo distinto en un formulario se ve enseguida (#125). */}
                  <div className="w-40 flex-none">
                    <Select<ModoContacto>
                      id="prospecto-whatsapp"
                      value={modoContacto}
                      onChange={(v) => setModoContacto(v)}
                      ariaLabel="Qué tienes de WhatsApp"
                      options={[
                        { value: 'numero', label: 'Número' },
                        { value: 'usuario', label: 'Usuario de WhatsApp' },
                        { value: 'ambos', label: 'Ambos' },
                      ]}
                    />
                  </div>
                  {modoContacto !== 'numero' && (
                    <div className="flex-1 min-w-0">
                      <input autoComplete="off" {...register('whatsapp_usuario')}
                        aria-label="Usuario de WhatsApp"
                        placeholder="@usuario o como lo tengas guardado"
                        className={inputClass} />
                    </div>
                  )}
                </div>
              </Field>

            <FilaCampos>
              <Field label={`${productoLabel} de interés`} htmlFor="prospecto-producto">
                <Controller
                  name="producto_interes"
                  control={control}
                  render={({ field }) => (
                    <ProductCombobox
                      id="prospecto-producto"
                      value={field.value}
                      onChange={field.onChange}
                      products={products}
                      projectId={effectiveProjectId}
                      projectLabel={productoLabel}
                      onProductCreated={() => refetchProducts?.()}
                    />
                  )}
                />
              </Field>
              <Field label="País" htmlFor="prospecto-pais">
                <Controller
                  name="pais"
                  control={control}
                  render={({ field }) => (
                    <Select<string>
                      id="prospecto-pais"
                      value={field.value || ''}
                      onChange={field.onChange}
                      options={[
                        { value: '', label: 'Sin especificar' },
                        ...PAIS_OPTIONS.map((p) => ({ value: p, label: p })),
                      ]}
                      ariaLabel="País"
                    />
                  )}
                />
              </Field>
            </FilaCampos>

            {customFields.length > 0 && (
              <div className="border-t border-border pt-3 mt-3 space-y-3">
                <p className="text-xs text-muted-foreground text-muted-foreground">Campos personalizados</p>
                <FilaCampos>
                  {customFields.map(f => (
                    <Field key={f.id} label={f.label} required={f.required} htmlFor={`prospecto-cf-${f.field_key}`}
                      className={f.type === 'textarea' ? 'sm:col-span-2' : undefined}
                      error={faltanPersonalizados.includes(f.field_key) && vacio(f.field_key)
                        ? `Falta «${f.label}»: es obligatorio.`
                        : numerosMalos.includes(f.field_key) ? `En «${f.label}», escribe solo un número.` : undefined}>
                      {f.type === 'textarea' ? (
                        // `h-auto`, no `h-20`: en la hoja de estilos `h-9` (de
                        // inputClass) va después de `h-20` y la dejaba en 36 px.
                        <textarea autoComplete="off"
                          id={`prospecto-cf-${f.field_key}`}
                          value={(customValues[f.field_key] as string) || ''}
                          onChange={e => setCustomValues({ ...customValues, [f.field_key]: e.target.value })}
                          required={f.required}
                          rows={3}
                          className={`${inputClass} h-auto py-2 resize-none`}
                        />
                      ) : f.type === 'select' ? (
                        <Select<string>
                          id={`prospecto-cf-${f.field_key}`}
                          value={(customValues[f.field_key] as string) || ''}
                          onChange={(v) => setCustomValues({ ...customValues, [f.field_key]: v })}
                          options={[
                            { value: '', label: 'Elige una opción…' },
                            ...(f.options || []).map(o => ({ value: o, label: o })),
                          ]}
                          ariaLabel={f.label}
                        />
                      ) : f.type === 'boolean' ? (
                        <label className="flex items-center gap-2 h-9">
                          <input type="checkbox"
                            id={`prospecto-cf-${f.field_key}`}
                            checked={!!customValues[f.field_key]}
                            onChange={e => setCustomValues({ ...customValues, [f.field_key]: e.target.checked })}
                          />
                          <span className="text-sm">Sí</span>
                        </label>
                      ) : (
                        <input autoComplete="off"
                          id={`prospecto-cf-${f.field_key}`}
                          type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                          value={(customValues[f.field_key] as string) || ''}
                          onChange={e => setCustomValues({ ...customValues, [f.field_key]: e.target.value })}
                          required={f.required}
                          className={inputClass}
                        />
                      )}
                    </Field>
                  ))}
                </FilaCampos>
              </div>
            )}

            <Field label="Notas" htmlFor="prospecto-notas">
              <textarea autoComplete="off"
                id="prospecto-notas"
                {...register('notas')}
                placeholder="Notas adicionales sobre el prospecto..."
                rows={3}
                className={`${inputClass} h-auto py-2 resize-none`}
              />
            </Field>

            {/* Lo que no es de un campo concreto: «hace falta al menos una forma
                de contacto». El esquema lo devolvía sin campo y no se pintaba en
                ningún sitio, así que al pulsar «Crear» no pasaba nada (#106). */}
            {avisoContacto && (
              <p role="alert" className="px-1 text-secundario text-destructive">{avisoContacto}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose}
                className="h-8 px-4 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted transition-colors"
              >Cancelar</button>
              <button type="submit" disabled={isSubmitting}
                className="h-8 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50"
              >{isSubmitting ? 'Guardando...' : isEdit ? 'Guardar cambios' : 'Crear prospecto'}</button>
            </div>
          </form>
        </div>
      </div>

      {pendingDup && (
        <div role="dialog" aria-label="Lead duplicado detectado" className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setPendingDup(null)} />
          <div className="relative bg-card border border-border rounded-xl shadow-dialog w-full max-w-md p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold mb-1">Ya existe un lead con estos datos</h3>
              <p className="text-sm text-muted-foreground">
                {pendingDup.lead.masked
                  ? pendingDup.lead.message || 'Existe un lead duplicado asignado a otro gestor.'
                  : 'Se encontró un prospecto que coincide por email o teléfono. ¿Qué quieres hacer?'}
              </p>
            </div>
            <div className="bg-muted/40 border border-border rounded-lg p-3 text-xs space-y-1">
              {pendingDup.lead.masked ? (
                <>
                  {pendingDup.lead.responsable_nombre && <div><span className="text-muted-foreground">Gestor responsable:</span> <span className="font-medium">{pendingDup.lead.responsable_nombre}</span></div>}
                  {pendingDup.lead.status && <div><span className="text-muted-foreground">Estado:</span> {(STATUS_LABELS as Record<string, string>)[pendingDup.lead.status] || conMayuscula(pendingDup.lead.status)}</div>}
                  <div className="italic text-muted-foreground/80 pt-1">Contacta con el gestor responsable para coordinar el seguimiento.</div>
                </>
              ) : (
                <>
                  <div><span className="text-muted-foreground">Nombre:</span> <span className="font-medium">{pendingDup.lead.nombre || '--'}</span></div>
                  {pendingDup.lead.email && <div><span className="text-muted-foreground">Email:</span> {pendingDup.lead.email}</div>}
                  {pendingDup.lead.telefono && <div><span className="text-muted-foreground">Teléfono:</span> {pendingDup.lead.telefono}</div>}
                  {pendingDup.lead.responsable_nombre && <div><span className="text-muted-foreground">Gestor:</span> {pendingDup.lead.responsable_nombre}</div>}
                  {pendingDup.lead.status && <div><span className="text-muted-foreground">Estado:</span> {(STATUS_LABELS as Record<string, string>)[pendingDup.lead.status] || conMayuscula(pendingDup.lead.status)}</div>}
                </>
              )}
            </div>
            <div className="flex flex-col gap-2 pt-2">
              {!pendingDup.lead.masked && (
                <button
                  type="button"
                  onClick={() => { const id = pendingDup.lead.id; setPendingDup(null); onClose(); const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, ''); window.location.href = `${base}/leads/${id}`; }}
                  className="h-8 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90"
                >Ver lead existente</button>
              )}
              <button
                type="button"
                onClick={async () => { const p = pendingDup; setPendingDup(null); await proceedSubmit(p.formData, p.nombreFinal); }}
                className="h-8 px-4 rounded-md border border-border bg-card text-sm font-semibold hover:bg-muted"
              >Crear igualmente (marcar como duplicado)</button>
              <button
                type="button"
                onClick={() => setPendingDup(null)}
                className="h-9 px-4 rounded-md text-sm text-muted-foreground hover:bg-muted"
              >Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </Portal>
  );
}
