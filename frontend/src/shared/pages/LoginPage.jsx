import { useRef, useState } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { volverDelLogin } from '@/shared/lib/volverA';
import { Eye, EyeSlash, WarningCircle } from '@phosphor-icons/react';
import OlvideLaClave from '@/shared/components/OlvideLaClave';
import { RedTopografica } from '@/shared/components/TopografiaDelAcceso';
import { MARCA } from '@/shared/config/marca';
import { ETIQUETA_VERSION } from '@/shared/config/version';

const CAMPO =
  'w-full h-11 px-4 rounded-lg border border-border bg-muted/30 text-sm caret-primary outline-none ' +
  'transition-[border-color,background-color,box-shadow] duration-150 hover:border-foreground/20 ' +
  'focus:border-primary focus:bg-background focus:ring-[3px] focus:ring-primary/15 placeholder:text-muted-foreground';

// El logo de ISEIE: en color sobre claro y en blanco sobre oscuro.
function Logo() {
  return (
    <div className="flex items-center justify-center pt-8 lg:pt-12">
      <img src="/iseie-logo-color.png" alt="ISEIE" className="h-10 w-auto object-contain dark:hidden" />
      <img src="/iseie-logo.png" alt="ISEIE" className="h-10 w-auto object-contain hidden dark:block" />
    </div>
  );
}

function Pie() {
  return (
    <p className="text-xs text-muted-foreground/60 tabular-nums">
      &copy; {new Date().getFullYear()} {MARCA}{ETIQUETA_VERSION ? ` · ${ETIQUETA_VERSION}` : ''}
    </p>
  );
}

/**
 * El panel de la derecha: la forma topográfica sobre el degradado del color,
 * con sus dos brillos. Es el de siempre; ahora las líneas se trazan al entrar,
 * unos pocos nudos laten y la forma se mueve un poco con el ratón.
 */
function PanelDeLaForma() {
  // El ratón sobre la forma: -1..1 en cada eje, en variables CSS del panel,
  // sin volver a pintar React.
  function paralaje(e) {
    const caja = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', (((e.clientX - caja.left) / caja.width) * 2 - 1).toFixed(3));
    e.currentTarget.style.setProperty('--my', (((e.clientY - caja.top) / caja.height) * 2 - 1).toFixed(3));
  }
  return (
    <div
      aria-hidden="true"
      onPointerMove={paralaje}
      className="hidden lg:flex flex-1 relative overflow-hidden bg-gradient-to-br from-primary/5 to-primary/10"
    >
      {/* Patron topografico, a la misma escala que tenía de fondo (700 px) */}
      <div className="absolute -inset-6 paralaje-acceso [--fondo:-10px]">
        <div className="absolute inset-0 scale-[0.875] text-primary/30 dark:text-primary/20">
          <RedTopografica latidos />
        </div>
      </div>
      {/* Vignette para suavizar bordes */}
      <div className="absolute inset-0 bg-gradient-to-r from-background/60 via-transparent to-transparent pointer-events-none" />
      {/* Glow circulares sutiles */}
      <div className="absolute top-1/4 right-1/4 w-96 h-96 rounded-full bg-primary/10 dark:bg-primary/5 blur-3xl pointer-events-none" />
      <div className="absolute bottom-1/4 left-1/3 w-80 h-80 rounded-full bg-success/10 dark:bg-success/5 blur-3xl pointer-events-none" />
    </div>
  );
}

/** Mientras se comprueba la sesión: la forma del formulario, no un spinner. */
function EsqueletoDelAcceso() {
  const barra = 'rounded-lg bg-muted animate-pulse';
  return (
    <div className="min-h-screen flex bg-background" aria-busy="true" aria-label="Comprobando la sesión">
      <div className="w-full lg:w-[440px] xl:w-[480px] flex flex-col justify-between p-8 lg:p-10 flex-shrink-0">
        <Logo />
        <div className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-[340px] space-y-5">
            <div className="space-y-2 mb-6"><div className={`h-6 w-32 ${barra}`} /><div className={`h-4 w-64 ${barra}`} /></div>
            <div className="space-y-1.5"><div className={`h-3 w-12 ${barra}`} /><div className={`h-11 w-full ${barra}`} /></div>
            <div className="space-y-1.5"><div className={`h-3 w-20 ${barra}`} /><div className={`h-11 w-full ${barra}`} /></div>
            <div className={`h-11 w-full ${barra}`} />
          </div>
        </div>
        <Pie />
      </div>
      <div className="hidden lg:block flex-1 bg-gradient-to-br from-primary/5 to-primary/10" />
    </div>
  );
}

/**
 * El acceso al CRM.
 *
 * #1030 · el de siempre —disposición, forma, textos y comportamiento— con los
 * colores del rediseño y pulido: campos con estados claros, el aviso de error
 * que abre su hueco y se sacude si se repite, esqueleto en vez de spinner
 * mientras se comprueba la sesión y las líneas de la forma trazándose al entrar.
 */
/** Lo mismo que pide el servidor, en grueso: algo@dominio.tld, 64 antes de la @, 254 en total. */
function correoPlausible(valor) {
  const v = String(valor || '').trim();
  return v.length <= 254 && /^[^\s@]{1,64}@[^\s@]+\.[^\s@]+$/.test(v);
}

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login, isAuthenticated, loading: authLoading } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  // Cada error nuevo vuelve a sacudir el aviso, aunque diga lo mismo.
  const [intento, setIntento] = useState(0);
  // El último texto, para que el aviso no se quede vacío mientras se cierra.
  const ultimoError = useRef('');
  if (error) ultimoError.current = error;

  if (authLoading) return <EsqueletoDelAcceso />;

  if (isAuthenticated) {
    const from = volverDelLogin(location.state, location.search, '/dashboard');
    return <Navigate to={from} replace />;
  }

  function fallo(mensaje) {
    setError(mensaje);
    setIntento((n) => n + 1);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password.trim()) {
      fallo('Completa todos los campos');
      return;
    }

    // Un correo que el servidor no va a aceptar (más de 64 letras antes de la @,
    // sin @ o sin dominio) se dice aquí y en claro: antes salía «Email invalido»
    // del servidor, sin tilde y sin decir qué hacer (QA del acceso, ronda 9).
    if (!correoPlausible(email)) {
      fallo('Ese correo no parece válido. Revísalo: suele faltar la @ o el dominio.');
      return;
    }

    setLoading(true);
    try {
      await login(email, password);
      const from = volverDelLogin(location.state, location.search, '/dashboard');
      navigate(from, { replace: true });
    } catch (err) {
      fallo(err.message || 'Credenciales incorrectas');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex bg-background selection:bg-primary/20">
      {/* Panel formulario (izquierda) */}
      <div className="w-full lg:w-[440px] xl:w-[480px] flex flex-col justify-between p-8 lg:p-10 flex-shrink-0">
        <Logo />

        {/* Form al centro vertical */}
        <div className="flex-1 flex items-center justify-center py-10">
          <div className="w-full max-w-[340px] entra-acceso">
            <div className="mb-6">
              <h1 className="text-xl font-semibold tracking-tight">Inicia sesión</h1>
              <p className="text-muted-foreground text-sm mt-1">Introduce tus credenciales para continuar.</p>
            </div>

            <form onSubmit={handleSubmit} aria-label="Formulario de inicio de sesión" noValidate className="space-y-4">
              <div>
                <label htmlFor="login-email" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nombre@empresa.com"
                  autoComplete="email"
                  autoFocus
                  aria-invalid={Boolean(error) || undefined}
                  className={CAMPO}
                />
              </div>

              <div>
                <label htmlFor="login-password" className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                  Contraseña
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Tu contraseña"
                    autoComplete="current-password"
                    aria-invalid={Boolean(error) || undefined}
                    className={`${CAMPO} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  >
                    {showPassword ? <EyeSlash size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {/* El aviso abre su hueco en vez de empujar el formulario de golpe. */}
              <div
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] ${error ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 !mt-0'}`}
              >
                <div className="overflow-hidden">
                  {error ? (
                    <div key={intento} role="alert" className="sacude-acceso flex items-start gap-2 text-sm text-destructive-soft-foreground bg-destructive-soft border border-destructive/30 rounded-lg px-4 py-2.5 font-medium">
                      <WarningCircle size={16} weight="bold" className="mt-0.5 flex-none" />
                      <span>{error}</span>
                    </div>
                  ) : (
                    <div aria-hidden="true" className="border border-transparent px-4 py-2.5 text-sm font-medium">{ultimoError.current}</div>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 bg-primary text-primary-foreground rounded-lg font-semibold text-sm shadow-sm transition-[background-color,transform] duration-150 hover:bg-primary/90 active:scale-[0.98] disabled:opacity-60 disabled:pointer-events-none focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {loading ? (
                  <span className="flex items-center justify-center gap-2">
                    <span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Iniciando sesión…
                  </span>
                ) : (
                  'Iniciar sesión'
                )}
              </button>

              {/* #37 · quien pierde la clave dependia de que alguien se la
                  cambiara a mano. Va aqui, debajo del boton, que es donde se
                  mira despues de que no te dejen entrar. */}
              <OlvideLaClave correoInicial={email} />

              {/* Era un enlace falso (cursor de mano y sin destino): ahora es texto. */}
              <p className="text-xs text-muted-foreground text-center pt-2">
                ¿No tienes cuenta? <span className="text-foreground font-medium">Contacta con el administrador</span>
              </p>
            </form>
          </div>
        </div>

        <Pie />
      </div>

      {/* Panel decoracion (derecha, solo desktop) */}
      <PanelDeLaForma />
    </div>
  );
}
