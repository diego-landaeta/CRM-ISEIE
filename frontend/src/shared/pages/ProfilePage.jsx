import { useState, useRef, lazy, Suspense } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useProjectContext } from '@/contexts/ProjectContext';
import { useTheme } from '@/contexts/ThemeContext';
import { toast } from '@/shared/hooks/useToast';
import client from '@/shared/api/client';
import usePermission from '@/shared/hooks/usePermission';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  User,
  Lock,
  Eye,
  EyeSlash,
  Sun,
  Moon,
  ShieldCheck,
  Camera,
  Trash,
  CaretDown,
} from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { inputClass } from '@/shared/lib/ui';
import Field from '@/shared/components/ui/Field';
import { Pantalla } from '@/shared/components/ui/Seccion';
const ConfirmDialog = lazy(() => import('@/shared/components/ui/ConfirmDialog'));

// Lo que se le dice a quien ha pulsado cuando la petición falla. Si el servidor
// da un motivo («La contraseña actual no es correcta»), ese. Un «Error interno
// del servidor», un «Network Error» o un «status code 502» no le dicen nada:
// lo que le sirve es saber que no ha sido cosa suya y que puede repetirlo.
const SIN_MOTIVO = /^(error interno( del servidor)?|internal server error|network error|error)\.?$|status code \d+|timeout/i;
function motivoDe(err) {
  const motivo = String(err?.data?.error || err?.message || '').trim();
  const caido = !motivo || SIN_MOTIVO.test(motivo) || Number(err?.status) >= 500;
  return caido ? 'Ha fallado el servidor. Prueba otra vez en un momento.' : motivo;
}

// El correo no se cambia desde aqui: es con lo que se entra, y el servidor
// solo acepta el nombre.
const profileSchema = z.object({
  nombre: z.string().trim().min(2, 'Mínimo 2 caracteres'),
  email: z.string().optional(),
});

// Las mismas reglas que aplica el servidor, para avisar antes de enviar.
const passwordSchema = z.object({
  current: z.string().min(1, 'Requerido'),
  nueva: z.string()
    .min(8, 'Mínimo 8 caracteres')
    .regex(/[A-Z]/, 'Al menos una mayúscula')
    .regex(/[0-9]/, 'Al menos un número'),
  confirmar: z.string().min(1, 'Requerido'),
}).refine((d) => d.nueva === d.confirmar, { message: 'Las contraseñas no coinciden', path: ['confirmar'] })
  .refine((d) => d.nueva !== d.current, { message: 'Tiene que ser distinta de la actual', path: ['nueva'] });


const primaryBtn = 'inline-flex items-center justify-center h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold hover:bg-primary/90 transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40';

const ROLE_LABELS = {
  superadmin: 'Super-admin',
  admin: 'Admin',
  gestor: 'Gestor',
  soporte: 'Soporte',
  // Los que faltaban: a una tutora le salía «tutor», en minúscula.
  lider_equipo: 'Líder de equipo',
  tutor: 'Tutor',
  colaborador: 'Colaborador',
  tutor_redactor: 'Tutor redactor',
};

// Las dos pestañas (#1420): lo de quién eres, y la contraseña aparte.
const PESTANAS = [
  { id: 'perfil', label: 'Perfil' },
  { id: 'clave', label: 'Contraseña' },
];
const secundario = 'inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-md border border-border bg-card text-xs font-medium hover:bg-muted transition-colors disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-primary/40';

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { logout } = useAuth();
  // El propio correo (#197, gemela de CRM#211), en dos pasos: con su contraseña,
  // un código a la dirección NUEVA; con el código, el cambio. Quien tenga
  // «Cambiar su correo»: todos los roles (Diego, 06/11).
  const { can } = usePermission();
  const puedeCambiarCorreo = can('cuenta.cambiar_correo');
  const [correoNuevo, setCorreoNuevo] = useState('');
  const [claveActual, setClaveActual] = useState('');
  const [errCorreoNuevo, setErrCorreoNuevo] = useState('');
  const [codigo, setCodigo] = useState('');
  // null hasta que se manda el código; luego, a qué dirección fue.
  const [codigoEnviadoA, setCodigoEnviadoA] = useState(null);
  // A un tutor, mientras siga el freno de correos a tutores, no le sale el código
  // (Diego, 06/11): se le explica en vez del formulario. Lo dice /auth/me
  // de entrada, y por si acaso también la respuesta al pedirlo.
  const [frenadoAlPedir, setFrenado] = useState(null);
  const frenado = frenadoAlPedir || user?.correo_propio_frenado || null;
  const [cambiandoCorreo, setCambiandoCorreo] = useState(false);
  const mismoCorreo = correoNuevo.trim().toLowerCase() === String(user?.email || '').toLowerCase();
  async function onPedirCodigo(e) {
    e.preventDefault();
    const nuevo = correoNuevo.trim().toLowerCase();
    if (!nuevo || mismoCorreo || !claveActual) return;
    // Lo decimos nosotros: el aviso del navegador sale en el idioma del navegador.
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nuevo)) { setErrCorreoNuevo('Escribe un correo válido, con su @.'); return; }
    setCambiandoCorreo(true);
    try {
      const r = await client.post('/auth/me/email/codigo', { email: nuevo, password: claveActual });
      setClaveActual('');
      if (r?.data?.frenado) { setFrenado(r.data.motivo); return; }
      setCodigoEnviadoA(nuevo);
      // Sin la dirección: ya sale en la pantalla, y una larga se salía del aviso.
      toast({ title: 'Te hemos mandado un código', description: `Míralo en tu correo nuevo. Caduca en ${r?.data?.minutos || 15} minutos.` });
    } catch (err) {
      toast({ title: 'No se pudo mandar el código', description: motivoDe(err), variant: 'destructive' });
    } finally { setCambiandoCorreo(false); }
  }
  async function onConfirmarCodigo(e) {
    e.preventDefault();
    if (!/^\d{6}$/.test(codigo.trim())) return;
    setCambiandoCorreo(true);
    try {
      await client.patch('/auth/me/email', { codigo: codigo.trim() });
      // Es con lo que se entra: el servidor cierra las sesiones, hay que volver a entrar.
      toast({ title: 'Correo cambiado', description: `Vuelve a entrar con ${codigoEnviadoA}.` });
      setTimeout(() => { logout?.(); }, 2500);
    } catch (err) {
      toast({ title: 'No se pudo cambiar', description: motivoDe(err), variant: 'destructive' });
      // Ese código ya no vale: fuera, para escribir otro sin borrarlo a mano.
      setCodigo('');
      document.getElementById('correo-codigo')?.focus();
    } finally { setCambiandoCorreo(false); }
  }
  const { projects: allProjects } = useProjectContext();
  const { theme, toggleTheme } = useTheme();
  const [showPassword, setShowPassword] = useState(false);
  const [pestana, setPestana] = useState('perfil');
  // Los campus, plegados: a una superadmin le salían 33 etiquetas antes de su nombre.
  const [verCampus, setVerCampus] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarVersion, setAvatarVersion] = useState(Date.now());
  const [confirmDeleteAvatar, setConfirmDeleteAvatar] = useState(false);
  const fileInputRef = useRef(null);

  const userProjects = allProjects || [];

  const initials = user?.nombre?.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2) || '??';

  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const avatarSrc = user?.avatar_url ? `${baseUrl}/api/users/${user.id}/avatar?v=${avatarVersion}` : null;

  async function handleAvatarUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Se rechaza aquí lo que el servidor va a rechazar, diciendo por qué. Y se
    // vacía el campo: si no, elegir otra vez el mismo archivo no hace nada.
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      e.target.value = '';
      toast({ title: 'Ese archivo no es una foto', description: 'Sube un PNG, un JPG o un WebP.', variant: 'destructive' });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      e.target.value = '';
      const mb = (file.size / (1024 * 1024)).toFixed(1).replace('.', ',');
      toast({ title: 'La foto pesa demasiado', description: `Pesa ${mb} MB y el máximo son 2 MB.`, variant: 'destructive' });
      return;
    }
    setUploadingAvatar(true);
    try {
      await client.upload(`/users/${user.id}/avatar`, file);
      toast({ title: 'Foto actualizada' });
      setAvatarVersion(Date.now());
      refreshUser?.();
    } catch (err) {
      toast({ title: 'No se pudo subir la foto', description: motivoDe(err), variant: 'destructive' });
    } finally {
      setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  async function doAvatarDelete() {
    try {
      await client.delete(`/users/${user.id}/avatar`);
      toast({ title: 'Foto eliminada' });
      // Primero la sesión: cambiando antes la versión se pedía otra vez una foto
      // que ya no existe, y el navegador recibía un 404.
      await refreshUser?.();
      setAvatarVersion(Date.now());
    } catch (err) {
      toast({ title: 'No se pudo quitar la foto', description: motivoDe(err), variant: 'destructive' });
    } finally { setConfirmDeleteAvatar(false); }
  }

  // Profile form
  const {
    register: regProfile,
    handleSubmit: handleProfile,
    formState: { errors: errProfile, isSubmitting: subProfile },
  } = useForm({
    resolver: zodResolver(profileSchema),
    defaultValues: { nombre: user?.nombre || '', email: user?.email || '' },
  });

  // Password form
  const {
    register: regPass,
    handleSubmit: handlePass,
    reset: resetPass,
    formState: { errors: errPass, isSubmitting: subPass },
  } = useForm({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: '', nueva: '', confirmar: '' },
  });

  // Hasta el 01/10 estos dos esperaban medio segundo y decian «guardado» sin
  // llamar a nada: la contraseña no cambiaba aunque la pantalla dijera que si.
  async function onSaveProfile(data) {
    try {
      await client.patch('/auth/me', { nombre: data.nombre.trim() });
      toast({ title: 'Perfil actualizado', description: 'Tu nombre se ha guardado.' });
      refreshUser?.();
    } catch (err) {
      toast({ title: 'No se pudo guardar', description: motivoDe(err), variant: 'destructive' });
    }
  }

  async function onChangePassword(data) {
    try {
      await client.post('/auth/change-password', {
        currentPassword: data.current,
        newPassword: data.nueva,
        confirmPassword: data.confirmar,
      });
      resetPass();
      toast({ title: 'Contraseña actualizada', description: 'La próxima vez entra con la nueva.' });
    } catch (err) {
      toast({ title: 'No se pudo cambiar', description: motivoDe(err), variant: 'destructive' });
    }
  }

  return (
    <Pantalla className="max-w-5xl mx-auto">
      <PageHeader
        title="Mi cuenta"
        subtitle="Tus datos, tu contraseña y el aspecto."
      />

      <div role="tablist" aria-label="Mi cuenta" className="flex items-center gap-1 border-b border-border">
        {PESTANAS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`cuenta-pestana-${t.id}`}
            aria-selected={pestana === t.id}
            aria-controls={`cuenta-panel-${t.id}`}
            // Como unas pestañas: el tabulador entra en la elegida y las flechas
            // pasan de una a otra (Inicio y Fin, a los extremos).
            tabIndex={pestana === t.id ? 0 : -1}
            onKeyDown={(e) => {
              const i = PESTANAS.findIndex((x) => x.id === t.id);
              const n = PESTANAS.length;
              const a = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
              if (a === undefined) return;
              e.preventDefault();
              setPestana(PESTANAS[a].id);
              document.getElementById(`cuenta-pestana-${PESTANAS[a].id}`)?.focus();
            }}
            onClick={() => setPestana(t.id)}
            className={`inline-flex -mb-px border-b-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium ${
              pestana === t.id
                ? 'border-primary text-foreground'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {pestana === 'perfil' && (
        <div role="tabpanel" id="cuenta-panel-perfil" aria-labelledby="cuenta-pestana-perfil" className="grid grid-cols-1 lg:grid-cols-3 items-start border-b border-border md:[&>*:nth-child(odd)]:border-r [&>*]:border-border/60">
          {/* En el móvil la columna se deshace (`contents`) para que el orden sea
              foto, datos y aspecto: el tema no va antes que el nombre. */}
          <div className="contents lg:block lg:space-y-4">
            {/* La foto, y quién eres */}
            <section aria-label="Tu foto y tu rol" className="order-1 flex flex-col items-center text-center border-b border-border py-4 px-4 lg:px-6">
              <div className="w-24 h-24 rounded-full bg-primary/10 flex items-center justify-center text-primary text-3xl font-semibold overflow-hidden">
                {avatarSrc ? (
                  <img src={avatarSrc} alt="" width={96} height={96} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                ) : initials}
              </div>
              <input ref={fileInputRef} type="file" accept="image/png,image/jpeg,image/webp" onChange={handleAvatarUpload} className="hidden" />
              <h2 className="text-base font-semibold mt-3 max-w-full truncate">{user?.nombre}</h2>
              <p className="text-sm text-muted-foreground max-w-full truncate">{user?.email}</p>
              <span className="inline-flex h-[22px] items-center rounded-[6px] px-2 text-[12px] font-medium mt-2 bg-primary/10 text-primary gap-1">
                <ShieldCheck size={12} weight="regular" /> {ROLE_LABELS[user?.role] || user?.role}
              </span>
              <div className="flex flex-wrap justify-center gap-2 mt-4">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingAvatar}
                  aria-label={avatarSrc ? 'Cambiar foto de perfil' : 'Subir foto de perfil'}
                  className={secundario}
                >
                  <Camera size={14} weight="regular" /> {uploadingAvatar ? 'Subiendo…' : avatarSrc ? 'Cambiar foto' : 'Subir foto'}
                </button>
                {avatarSrc && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteAvatar(true)}
                    aria-label="Eliminar foto de perfil"
                    className={secundario + ' text-destructive hover:bg-destructive-soft focus:ring-destructive/40'}
                  >
                    <Trash size={14} weight="regular" /> Eliminar
                  </button>
                )}
              </div>
              <p className="text-[12px] text-muted-foreground mt-2">PNG, JPG o WebP, hasta 2 MB.</p>

              {userProjects.length > 0 && (
                <div className="w-full mt-4 pt-4 border-t border-border text-left">
                  <button
                    type="button"
                    aria-expanded={verCampus}
                    aria-controls="cuenta-campus"
                    onClick={() => setVerCampus((v) => !v)}
                    className="w-full min-h-9 flex items-center justify-between gap-2 text-sm font-medium rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    <span>{userProjects.length} campus</span>
                    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground font-normal">
                      {verCampus ? 'Ocultar' : 'Ver cuáles'}
                      <CaretDown size={12} className={verCampus ? 'rotate-180 transition-transform' : 'transition-transform'} />
                    </span>
                  </button>
                  {verCampus && (
                    <ul id="cuenta-campus" role="list" aria-label="Tus campus" className="mt-2 max-h-56 overflow-y-auto space-y-1">
                      {userProjects.map((p) => (
                        <li key={p.id} className="px-2.5 py-1.5 rounded-md bg-muted text-[12px] font-medium truncate">{p.nombre}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {/* El aspecto */}
            <section aria-label="Aspecto" className="order-3 border-b border-border py-4 px-4 lg:px-6">
              <div className="flex items-center gap-2 mb-3">
                {theme === 'dark' ? <Moon size={18} weight="regular" className="text-primary" /> : <Sun size={18} weight="regular" className="text-primary" />}
                <h3 className="text-base font-semibold">Aspecto</h3>
              </div>
              <p className="text-sm font-medium">Tema de la interfaz</p>
              <p className="text-xs text-muted-foreground mt-0.5">{theme === 'dark' ? 'Modo oscuro activado' : 'Modo claro activado'}</p>
              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro'}
                className={secundario + ' mt-3 w-full text-sm'}
              >
                {theme === 'dark' ? 'Cambiar a claro' : 'Cambiar a oscuro'}
              </button>
            </section>
          </div>

          {/* Los datos y el correo */}
          <section className="order-2 lg:order-none lg:col-span-2 border-b border-border py-4 px-4 lg:px-6">
            <div className="flex items-center gap-2 mb-4">
              <User size={18} weight="regular" className="text-primary" />
              <h3 className="text-base font-semibold">Información básica</h3>
            </div>
            <form onSubmit={handleProfile(onSaveProfile)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Nombre" required htmlFor="cuenta-nombre" error={errProfile.nombre?.message}>
                  <input id="cuenta-nombre" {...regProfile('nombre')} autoComplete="name" className={inputClass} />
                </Field>
                <Field label="Correo" htmlFor="cuenta-correo"
                  hint={puedeCambiarCorreo && !frenado ? 'Es con lo que entras. Puedes cambiarlo abajo.' : 'Es con lo que entras. Para cambiarlo, pídeselo a administración.'}>
                  <input id="cuenta-correo" {...regProfile('email')} type="email" readOnly aria-readonly="true"
                    className={inputClass + ' bg-muted/40 text-muted-foreground cursor-not-allowed'} />
                </Field>
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={subProfile} className={primaryBtn}>
                  {subProfile ? 'Guardando…' : 'Guardar cambios'}
                </button>
              </div>
            </form>
            {puedeCambiarCorreo && frenado && (
              <p role="status" className="mt-5 pt-4 border-t border-border text-sm text-muted-foreground">
                {frenado}
              </p>
            )}
            {puedeCambiarCorreo && !frenado && !codigoEnviadoA && (
              <form onSubmit={onPedirCodigo} noValidate aria-label="Cambiar mi correo" className="mt-5 pt-4 border-t border-border space-y-3">
                <h4 className="text-sm font-semibold">Cambiar mi correo</h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Field label="Mi correo nuevo" htmlFor="correo-nuevo" error={errCorreoNuevo}>
                    <input id="correo-nuevo" value={correoNuevo} onChange={(e) => { setCorreoNuevo(e.target.value); setErrCorreoNuevo(''); }} type="email" maxLength={255}
                      placeholder="tu.correo.nuevo@ejemplo.com" autoComplete="email" className={inputClass} />
                  </Field>
                  <Field label="Mi contraseña actual" htmlFor="correo-clave">
                    <input id="correo-clave" value={claveActual} onChange={(e) => setClaveActual(e.target.value)} type="password"
                      autoComplete="current-password" className={inputClass} />
                  </Field>
                </div>
                <p className="text-xs text-muted-foreground">
                  Te mandamos un código de 6 cifras a la dirección nueva. Hasta que lo metas, sigues entrando con la de siempre.
                </p>
                <div className="flex justify-end">
                  <button type="submit" className={primaryBtn}
                    disabled={cambiandoCorreo || !correoNuevo.trim() || mismoCorreo || !claveActual}>
                    {cambiandoCorreo ? 'Mandando…' : 'Mandarme el código'}
                  </button>
                </div>
              </form>
            )}
            {puedeCambiarCorreo && !frenado && codigoEnviadoA && (
              <form onSubmit={onConfirmarCodigo} aria-label="Confirmar mi correo nuevo" className="mt-5 pt-4 border-t border-border space-y-3">
                <h4 className="text-sm font-semibold">Cambiar mi correo</h4>
                {/* El correo va en su renglón y puede partirse: dentro de la
                    etiqueta, uno largo se salía de la tarjeta en el móvil. */}
                <p className="text-sm text-muted-foreground">
                  Te lo hemos mandado a <strong className="font-medium text-foreground break-all">{codigoEnviadoA}</strong>
                </p>
                <div className="max-w-xs">
                  <Field label="El código de 6 cifras" htmlFor="correo-codigo">
                    <input id="correo-codigo" value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      inputMode="numeric" autoComplete="one-time-code" placeholder="000000" maxLength={6}
                      className={inputClass + ' tracking-[0.3em] font-mono'} />
                  </Field>
                </div>
                <p className="text-xs text-muted-foreground">
                  Caduca a los 15 minutos y admite 5 intentos. Al confirmarlo se cierra tu sesión y entras con el correo nuevo.
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <button type="button" className="inline-flex items-center border border-border hover:bg-muted disabled:opacity-50 justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium"
                    onClick={() => { setCodigoEnviadoA(null); setCodigo(''); }} disabled={cambiandoCorreo}>
                    Pedir otro
                  </button>
                  <button type="submit" className={primaryBtn} disabled={cambiandoCorreo || !/^\d{6}$/.test(codigo)}>
                    {cambiandoCorreo ? 'Cambiando…' : 'Cambiar mi correo'}
                  </button>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {pestana === 'clave' && (
        <section role="tabpanel" id="cuenta-panel-clave" aria-labelledby="cuenta-pestana-clave" className="bg-card p-5 rounded-lg border border-border max-w-2xl">
          <div className="flex items-center gap-2 mb-1">
            <Lock size={18} weight="regular" className="text-primary" />
            <h3 className="text-base font-semibold">Cambiar contraseña</h3>
          </div>
          <p className="text-sm text-muted-foreground mb-4">Mínimo 8 caracteres, con al menos una mayúscula y un número.</p>
          <form onSubmit={handlePass(onChangePassword)} className="space-y-4">
            <Field label="Contraseña actual" required htmlFor="clave-actual" error={errPass.current?.message}>
              <input id="clave-actual" {...regPass('current')} type="password" autoComplete="current-password" placeholder="Tu contraseña actual" className={inputClass} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Nueva contraseña" required htmlFor="clave-nueva" error={errPass.nueva?.message}>
                <div className="relative">
                  <input id="clave-nueva" {...regPass('nueva')} type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="La nueva" className={inputClass + ' pr-10'} />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-muted-foreground hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                  >
                    {showPassword ? <EyeSlash size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
              <Field label="Confirmar la nueva" required htmlFor="clave-confirmar" error={errPass.confirmar?.message}>
                <input id="clave-confirmar" {...regPass('confirmar')} type={showPassword ? 'text' : 'password'} autoComplete="new-password" placeholder="Repítela" className={inputClass} />
              </Field>
            </div>
            <div className="flex justify-end">
              <button type="submit" disabled={subPass} className={primaryBtn}>
                {subPass ? 'Cambiando…' : 'Cambiar contraseña'}
              </button>
            </div>
          </form>
        </section>
      )}

      <Suspense fallback={null}>
        <ConfirmDialog
          open={confirmDeleteAvatar}
          title="¿Eliminar foto de perfil?"
          message="Se eliminará tu foto de perfil y no podrá recuperarse."
          tone="destructive"
          confirmLabel="Eliminar"
          onConfirm={doAvatarDelete}
          onCancel={() => setConfirmDeleteAvatar(false)}
        />
      </Suspense>
    </Pantalla>
  );
}
