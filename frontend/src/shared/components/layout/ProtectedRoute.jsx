import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { soloEsTutor, soloEsColaborador, soloEsTutorRedactor } from '@/shared/lib/roles';

// Dev-only bypass: si VITE_DEV_BYPASS_AUTH=true en .env.local, deja pasar sin login.
// Solo para validar UI/menus en local sin backend. NUNCA activar en producción.
const BYPASS = String(import.meta.env.VITE_DEV_BYPASS_AUTH || '').toLowerCase() === 'true';

// Lo unico que un tutor puede abrir. Se declara lo permitido y no lo prohibido:
// enumerar lo prohibido deja fuera siempre alguna pantalla nueva, y esa pantalla
// es la que acaba enseñandole las ventas de todos.
//
// Esto es el recorte de la barra de direcciones. El de verdad esta en el
// servidor, que le fuerza su propio identificador; aqui solo se evita que vea
// pantallas que no son suyas.
// /consultas: su bandeja de consultas de alumnos (#188).
// /products/pending: sus cursos por desarrollar (#336, gemela de CRM#843). Es a donde
// llevan sus avisos («Te han asignado un curso»); sin esto, el enlace le echaba
// a «Mis cursos». Solo esa pestaña: el catálogo, no.
// /tareas: su tablero (Diego, 04/11). El menú le enseña «Mi tablero» y el
// servidor ya le deja `/api/tasks` (RUTAS_DEL_TUTOR en shared/utils/roles.js);
// aquí faltaba y la entrada le devolvía a «Mi campus». Lo de dentro que no es
// suyo (configurar el tablero) lo cierra el permiso (`rutaPermitida`).
// /notificaciones: lo que le avisa la campana, entero (gemela de CRM#1420; Diego,
// 08/12: «La tutora en Notificaciones: sí, que entre»; 14/12: también la redactora
// y el colaborador, que tienen la misma campana). «Ver todas» les echaba fuera.
const RUTAS_DEL_TUTOR = ['/mis-cursos', '/consultas', '/tareas', '/products/pending', '/notificaciones', '/preferencias', '/perfil', '/set-password'];

function tutorPuede(pathname) {
  return RUTAS_DEL_TUTOR.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

// Lo unico que abre un colaborador (#210, fase 5). El corte de verdad esta en
// el servidor (`verifyToken`), que le responde 403 en todo lo demas.
// «Mi factura» (#202): su factura del mes, y nada más de Finanzas.
// /meta-ads (26/10/2026): solo a quien se le da `meta_ads.view`; el servidor le
// responde 403 si no lo tiene, y el menú no se la enseña.
const RUTAS_DEL_COLABORADOR = ['/tareas', '/mi-factura', '/meta-ads', '/notificaciones', '/preferencias', '/perfil', '/set-password'];

function colaboradorPuede(pathname) {
  return RUTAS_DEL_COLABORADOR.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

// Lo unico que abre un tutor redactor (CRM#708): su tablero y su factura, como
// un colaborador, y sus consultas y sus cursos, como un tutor. El corte de
// verdad esta en el servidor (`RUTAS_DEL_TUTOR_REDACTOR`). Y los cursos que
// tiene que desarrollar (gemela de CRM#843), como el tutor.
// Y «Subir al campus» (Diego, 11/12, gemela de CRM#1514): lo que hace, a los módulos de sus cursos en Moodle.
// '/products/formaciones': solo si se le da el permiso a ella (Diego, 15/12); sin él,
// la pantalla dice «No tienes acceso», como a cualquiera.
const RUTAS_DEL_TUTOR_REDACTOR = ['/tareas', '/mi-factura', '/mis-cursos', '/consultas', '/products/pending', '/products/formaciones', '/moodle/subir', '/notificaciones', '/preferencias', '/perfil', '/set-password'];

function redactorPuede(pathname) {
  return RUTAS_DEL_TUTOR_REDACTOR.some((p) => pathname === p || pathname.startsWith(p + '/'));
}

export default function ProtectedRoute({ children }) {
  const { isAuthenticated, loading, user } = useAuth();
  const location = useLocation();
  if (BYPASS) return children;

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-primary/30 border-t-primary rounded-full animate-spin" />
          <p className="text-sm text-muted-foreground font-medium">Verificando sesión...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  // Un tutor que entra por cualquier otro sitio —al iniciar sesion cae en la
  // portada, que no es suya— acaba en «Mi campus» (#1392, como en el 360).
  // Solo si es tutor Y NADA MAS: con otro rol encima entra al CRM entero.
  if (soloEsTutor(user) && !tutorPuede(location.pathname)) {
    return <Navigate to="/mis-cursos/campus" replace />;
  }

  // A su tablero (aprobado para producción en la 2.2.0).
  if (soloEsColaborador(user) && !colaboradorPuede(location.pathname)) {
    return <Navigate to="/tareas" replace />;
  }

  if (soloEsTutorRedactor(user) && !redactorPuede(location.pathname)) {
    return <Navigate to="/tareas" replace />;
  }

  return children;
}
