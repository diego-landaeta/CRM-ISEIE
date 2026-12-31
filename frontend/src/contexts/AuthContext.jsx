import { createContext, useState, useContext, useCallback, useEffect, useMemo, useRef } from 'react';
import client, { setAccessToken, setOnAuthFailure, API_BASE_URL } from '@/shared/api/client';
import { borrarCuentas } from '@/shared/lib/cuentasDelMenu';

const AuthContext = createContext(null);

// Dev-only bypass: fake superadmin user para validar UI/menus sin backend.
const BYPASS = String(import.meta.env.VITE_DEV_BYPASS_AUTH || '').toLowerCase() === 'true';
const FAKE_USER = { id: 1, userId: 1, nombre: 'Dev Bypass', email: 'dev@local', role: 'superadmin' };
const FAKE_PROJECT = { id: 10, nombre: 'ISEIE', slug: 'iseie' };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(BYPASS ? FAKE_USER : null);
  const [projects, setProjects] = useState(BYPASS ? [FAKE_PROJECT] : []);
  const [activeProjectId, setActiveProjectId] = useState(BYPASS ? FAKE_PROJECT.id : null);
  const [loading, setLoading] = useState(!BYPASS); // bypass salta el loader

  // LOS PERMISOS DE CADA UNO, los que calcula el backend en `/auth/me`.
  //
  // Sin esto la pantalla solo sabia el rol: lo que se le da a una persona
  // suelta en el panel de permisos no le llegaba nunca. En MultiCRM, Ana,
  // Dayana y Yosbely tenian «venta sin gestora» y no les salia (28/09).
  const [permissions, setPermissions] = useState(null);
  // El equipo comercial que lleva (QA del 09/11/2026): null si no lleva
  // ninguno; si lleva, [ella, ...sus gestoras]. Llega con /auth/me, al lado de
  // los permisos. Con él, los desplegables de gestora ofrecen solo su equipo y
  // se esconden los botones que el servidor le niega.
  const [alcanceComercial, setAlcanceComercial] = useState(null);
  // Lo personal del menú (`menu_fijado`), también de /auth/me, como en MultiCRM.
  const [view, setView] = useState(null);
  // Ni el refresh ni el login los traen: se piden aparte y sin esperar. Hasta
  // que llegan, vale la tabla del rol, que es lo que habia.
  const cargarPermisos = useCallback(() => {
    client.get('/auth/me')
      .then((me) => {
        if (!me.success) return;
        setPermissions(me.data.permissions || null);
        setAlcanceComercial(me.data.alcance_comercial || null);
        setView(me.data.view || null);
        // Lo que el login y el refresh no traen y /auth/me sí: `funciones` (lo que el
        // servidor tiene encendido: links de pago, plugin de Moodle), `lleva_equipo`…
        // Diego, 23/11/2026: en producción nadie veía «Links de pago» aunque el
        // servidor los tuviera encendidos (LINKS_PAGO_EN_PRODUCCION=1) y la persona
        // tuviera los permisos: sin `user.funciones`, `linksPagoEncendidos()` caía a
        // «solo en pruebas» (falso en producción). Se suma al usuario que ya había.
        if (me.data.user) setUser((u) => (u ? { ...u, ...me.data.user } : u));
      })
      .catch(() => {});
  }, []);
  const initialized = useRef(false);

  // Al montar, intentar restaurar sesión con refresh token (cookie httpOnly)
  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    async function restoreSession() {
      try {
        // /auth/refresh devuelve accessToken + user + projects → un único
        // round-trip al arrancar (antes eran dos: refresh + /me).
        const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) return;

        const { success, data } = await res.json();
        if (!success || !data?.accessToken) return;

        setAccessToken(data.accessToken);
        setUser(data.user);
        const userProjects = data.projects || [];
        setProjects(userProjects);
        setActiveProjectId(data.activeProjectId || userProjects[0]?.id || null);
        cargarPermisos();
      } catch {
        // sin sesión válida — caer al login
      } finally {
        setLoading(false);
      }
    }

    restoreSession();
  }, [cargarPermisos]);

  // Configurar callback de fallo de auth para limpiar estado
  useEffect(() => {
    setOnAuthFailure(() => {
      // Las cuentas del menú (Hoy, WhatsApp, avisos) eran de esta sesión.
      borrarCuentas();
      setUser(null);
      setPermissions(null);
      setAlcanceComercial(null);
      setView(null);
      setProjects([]);
      setActiveProjectId(null);
      setAccessToken(null);
    });
  }, []);

  const login = useCallback(async (email, password) => {
    const res = await client.post('/auth/login', { email, password });

    if (!res.success) {
      throw new Error(res.error || 'Error al iniciar sesión');
    }

    const { accessToken: token, user: userData, projects: userProjects, activeProjectId: apiProjectId, permissions: mapa } = res.data;
    // El mapa de permisos llega ya con el login (#423): no hay tabla de respaldo.
    if (mapa) setPermissions(mapa);

    setAccessToken(token);
    setUser(userData);
    setProjects(userProjects || []);
    setActiveProjectId(apiProjectId || userProjects?.[0]?.id || null);
    cargarPermisos();

    return userData;
  }, [cargarPermisos]);

  const logout = useCallback(async () => {
    try {
      await client.post('/auth/logout');
    } catch {
      // Ignorar errores de logout — limpiar estado igual
    }
    setAccessToken(null);
    // Las cuentas del menú (Hoy, WhatsApp, avisos) eran de esta sesión.
    borrarCuentas();
    setUser(null);
    setPermissions(null);
    setAlcanceComercial(null);
    setView(null);
    setProjects([]);
    setActiveProjectId(null);
  }, []);

  const isAuthenticated = !!user;
  const activeProject = projects.find((p) => p.id === activeProjectId) || projects[0] || null;

  const refreshUser = useCallback(async () => {
    try {
      const res = await client.get('/auth/me');
      if (res.success) {
        setUser(res.data.user);
        setPermissions(res.data.permissions || null);
        setAlcanceComercial(res.data.alcance_comercial || null);
        setView(res.data.view || null);
        setProjects(res.data.projects || []);
      }
    } catch { /* ignore */ }
  }, []);

  const value = useMemo(() => ({
    user,
    permissions,
    view,
    alcanceComercial,
    projects,
    activeProject,
    activeProjectId: activeProject?.id || null,
    isAuthenticated,
    loading,
    login,
    logout,
    refreshUser,
  }), [user, permissions, view, alcanceComercial, projects, activeProject, isAuthenticated, loading, login, logout, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
