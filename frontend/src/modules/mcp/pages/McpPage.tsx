import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Robot, Key, Plus, Copy, Trash, ShieldCheck, Buildings, UsersThree, WarningCircle, CheckCircle,
} from '@phosphor-icons/react';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Button } from '@/shared/components/ui/button';
import EmptyState from '@/shared/components/ui/EmptyState';
import { toast } from '@/shared/hooks/useToast';
import { mcpApi, urlDelMcp, type McpEstado, type McpPersona, type McpToken } from '../api/mcp.api';
import { nombreDelCliente } from '../lib/cliente';
import ConexionesClaude from '../components/ConexionesClaude';
import EstadoCodigoUrl, { FilaConexion } from '../components/EstadoCodigoUrl';
import ActividadMcp from '../components/ActividadMcp';
import InterruptorMcp from '../components/InterruptorMcp';
import ConsultasDisponibles from '../components/ConsultasDisponibles';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { Tabla } from '@/shared/components/ui/Tabla';

/**
 * Conexión → MCP.
 *
 * Diego, 28/09: «Vas a hacer una conexión por Claude MCP a CRM… Solo hará
 * consulta el MCP». Aquí cada persona con acceso crea su token personal y ve
 * cómo pegarlo en Claude. Super admin y admin, además, deciden quién más tiene
 * acceso.
 *
 * Y desde el 29/09 las CONEXIONES de Claude viven aquí, no en Conectores:
 * «lo de Claude MCP, ese formulario pasa a esa parte de MCP en conexión». Una
 * conexión acota lo que ve Claude a un campus, una empresa o todo el sistema,
 * y dice quién la creó y quién tiene URL (`ConexionesClaude`).
 *
 * Una sola sección para cada uno (Diego, 05/10: «una sola, no ambas»; y eligió
 * «Conexiones como antes»). Quien administra trabaja SOLO con conexiones: la
 * URL personal suelta ya no se le ofrece, y si le queda alguna viva se enseña
 * como «URLs sin conexión», para poder revocarla. Las gestoras con acceso, que
 * no ven conexiones, siguen con su URL personal (todo lo que ven por su rol).
 *
 * El token se enseña UNA vez, justo al crearlo. No se guarda en ningún estado
 * que sobreviva a cerrar el aviso: el servidor tampoco lo tiene, solo su huella.
 */

const ROL: Record<string, string> = {
  superadmin: 'Super admin', admin: 'Admin', gestor: 'Gestor', soporte: 'Soporte', project_manager: 'Project manager',
};

/** Por qué se revocó una URL (#194). */
const MOTIVO: Record<string, string> = {
  manual: 'Revocada',
  sin_uso: 'Revocada por no usarse',
  usuario_desactivado: 'Revocada al desactivar el usuario',
  conector: 'Revocada (conector)',
};


function fecha(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

function copiar(texto: string, que = 'Copiado al portapapeles') {
  navigator.clipboard?.writeText(texto);
  toast({ title: que });
}

const configEscritorio = (url: string, token: string) => JSON.stringify({
  mcpServers: {
    'crm-iseih': {
      command: 'npx',
      args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${CRM_MCP_AUTH}'],
      env: { CRM_MCP_AUTH: `Bearer ${token}` },
    },
  },
}, null, 2);

/**
 * La URL personal: lo único que pide «Agregar conector personalizado» en Claude
 * Desktop y claude.ai. El token va dentro, así que ESTA URL ES LA LLAVE.
 */
const urlPersonal = (url: string, token: string) => `${url}/u/${token}`;

const comandoClaudeCode = (url: string, token: string) =>
  `claude mcp add --transport http crm-iseih ${url} --header "Authorization: Bearer ${token}"`;

function Bloque({ titulo, texto }: { titulo: string; texto: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <p className="text-[12.5px] font-medium text-muted-foreground">{titulo}</p>
        <button
          onClick={() => copiar(texto)}
          className="inline-flex items-center gap-1 text-[12.5px] font-medium text-primary hover:underline"
        ><Copy size={12} weight="bold" /> Copiar</button>
      </div>
      <pre className="overflow-x-auto whitespace-pre-wrap break-all rounded-[7px] bg-muted p-3 text-[12px]">{texto}</pre>
    </div>
  );
}

export default function McpPage() {
  const [estado, setEstado] = useState<McpEstado | null>(null);
  const [personas, setPersonas] = useState<McpPersona[]>([]);
  const [cargando, setCargando] = useState(true);
  const [nombre, setNombre] = useState('');
  const [creando, setCreando] = useState(false);
  // El token recien creado. Vive solo aqui y se olvida al cerrar el aviso.
  const [nuevo, setNuevo] = useState<string | null>(null);

  const url = urlDelMcp();

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await mcpApi.estado();
      const e = r.data as McpEstado;
      setEstado(e);
      if (e.puedeAdministrar) {
        const p = await mcpApi.personas();
        setPersonas(p.data as McpPersona[]);
      }
    } catch (e) {
      toast({ title: 'No se pudo cargar la conexión MCP', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  async function crear() {
    if (!nombre.trim()) return;
    setCreando(true);
    try {
      const r = await mcpApi.crearToken(nombre.trim());
      setNuevo((r.data as McpToken & { token: string }).token);
      setNombre('');
      cargar();
    } catch (e) {
      toast({ title: 'No se pudo crear la URL', description: (e as Error).message, variant: 'destructive' });
    } finally { setCreando(false); }
  }

  async function revocar(t: McpToken) {
    if (!window.confirm(`Se va a revocar la URL «${t.nombre}».\n\nEl Claude que la use dejará de poder consultar el CRM al momento. Borra también el conector en Claude → Configuración → Conectores. ¿Seguir?`)) return;
    try {
      await mcpApi.revocarToken(t.id);
      toast({ title: 'URL revocada' });
      cargar();
    } catch (e) {
      toast({ title: 'No se pudo revocar', description: (e as Error).message, variant: 'destructive' });
    }
  }

  async function cambiarAcceso(p: McpPersona, valor: boolean) {
    // Quitar el acceso PAUSA, no borra: su URL deja de traer datos, pero si se
    // le devuelve el acceso vuelve a funcionar en su Claude sin tocar nada.
    if (!valor && p.tokens_vivos > 0
      && !window.confirm(`${p.nombre} dejará de poder consultar el CRM desde Claude.

Su URL no se borra: si le devuelves el acceso, volverá a funcionar sin que tenga que cambiar nada. ¿Seguir?`)) return;
    try {
      await mcpApi.cambiarAcceso(p.id, valor);
      setPersonas((lista) => lista.map((x) => (x.id === p.id
        ? { ...x, tieneAcceso: valor } : x)));
      toast({ title: valor ? `Acceso dado a ${p.nombre}` : `Acceso pausado a ${p.nombre}` });
    } catch (e) {
      toast({ title: 'No se pudo cambiar el acceso', description: (e as Error).message, variant: 'destructive' });
    }
  }

  const porEmpresa = useMemo(() => {
    const grupos = new Map<string, string[]>();
    for (const p of estado?.proyectos || []) {
      const k = p.sociedad_nombre || 'Sin empresa';
      grupos.set(k, [...(grupos.get(k) || []), p.nombre]);
    }
    return [...grupos.entries()];
  }, [estado]);

  if (cargando && !estado) {
    return <p className="p-8 text-center text-sm text-muted-foreground">Cargando…</p>;
  }

  // Rediseño CRM#1441: de borde a borde, sin tarjetas; cada bloque en su sección, separados por una línea.
  return (
    <Pantalla>
      <PageHeader
        title="Conexión MCP"
        subtitle="Conecta Claude al CRM para consultar prospectos, ventas y facturas · solo consulta"
      />

      {/* Interruptor de emergencia (#196): aviso para todos si está apagado; botón para super admin. */}
      {estado?.interruptor && (
        <InterruptorMcp estado={estado.interruptor} puedeApagar={!!estado.puedeApagar} onCambio={cargar} />
      )}

      {/* Las conexiones por campus, empresa o todo el sistema: quien administra. */}
      {estado?.tieneAcceso && estado.puedeAdministrar && (
        <ConexionesClaude
          onCambio={cargar}
          todasSusUrls={estado.codigo?.obligatorio ? estado.codigo.urls : undefined}
          urlsSueltas={estado.tokens.filter((t) => t.vivo).map((t) => t.id)}
        />
      )}

      {!estado?.tieneAcceso ? (
        <div className="border-b border-border bg-card">
          <EmptyState
            icon={Robot}
            title="No tienes acceso al MCP"
            description="Lo tienen super admin y admin, y las personas a las que ellos se lo den. Pídeselo a un administrador."
          />
        </div>
      ) : (
        <>
          {/* Alcance: lo primero que tiene que quedar claro es QUE va a ver Claude. */}
          <Seccion titulo={(
            <span className="inline-flex items-center gap-2">
              <ShieldCheck size={16} weight="bold" className="text-success" aria-hidden="true" />
              Lo que Claude podrá consultar{estado.puedeAdministrar ? '' : ' con tu URL personal'}
            </span>
          )}>
            <p className="max-w-4xl text-sm text-muted-foreground">
              {estado.soloLoSuyo
                ? 'Solo tus propios prospectos, ventas y facturas, dentro de tus campus.'
                : estado.puedeAdministrar
                  ? 'Como mucho, todos los datos de tus campus: cada conexión lo recorta a su «Para quién».'
                  : 'Todos los datos de tus campus.'}
              {' '}Nunca datos de otros campus, ni DNI, IBAN, datos fiscales o contraseñas. No puede crear, cambiar ni borrar nada.
            </p>
            {porEmpresa.length === 0 ? (
              <p className="mt-3 flex items-center gap-1.5 text-sm text-warning">
                <WarningCircle size={16} weight="fill" /> No tienes ningún campus asignado: Claude no verá nada.
              </p>
            ) : (
              <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                {porEmpresa.map(([empresa, campus]) => (
                  <div key={empresa} className="flex items-start gap-2 text-sm">
                    <Buildings size={16} className="mt-0.5 text-tenue" />
                    <span><strong className="font-medium">{empresa}</strong>: {campus.join(', ')}</span>
                  </div>
                ))}
              </div>
            )}
          </Seccion>

          {/* #326: el super admin puede rechazar cualquier Claude conectado, por si una URL se cuela. */}
          {!!estado.conexionesDelEquipo?.length && (
            <Seccion
              titulo="Claude conectados del equipo"
              detalle="Cada Claude conectado con la URL de otra persona. Los pendientes los autoriza su dueño; tú puedes rechazar o quitar cualquiera si ves algo raro."
            >
              <ul className="space-y-1">
                {estado.conexionesDelEquipo.map((c) => <FilaConexion key={c.id} conexion={c} onCambio={cargar} deOtraPersona />)}
              </ul>
            </Seccion>
          )}

          {/* El token recien creado, UNA vez. */}
          {nuevo && (
            <div className="space-y-3 border-b border-border bg-success-soft px-4 py-4 lg:px-6">
              <div className="flex items-start gap-2">
                <CheckCircle size={18} weight="fill" className="mt-0.5 flex-shrink-0 text-success" />
                <div>
                  <p className="text-sm font-semibold">URL creada. Cópiala ahora: no se volverá a mostrar.</p>
                  <p className="text-[12.5px] text-muted-foreground">Si la pierdes, revócala y crea otra. No la compartas: da acceso a tus datos del CRM.</p>
                </div>
              </div>
              <Bloque titulo="Tu URL para Claude · Conectores → Agregar conector personalizado" texto={urlPersonal(url, nuevo)} />
              <p className="flex items-start gap-1.5 text-[12.5px] text-warning">
                <WarningCircle size={14} weight="fill" className="flex-shrink-0 mt-0.5" />
                Esta URL es tu llave: quien la tenga consulta el CRM con tus permisos. No la compartas ni la pegues en capturas.
              </p>
              <details className="text-sm">
                <summary className="cursor-pointer text-[12.5px] font-medium text-muted-foreground">Otras formas de conectar (Claude Code, archivo de configuración) · más seguras: la llave no va en la dirección</summary>
                <div className="space-y-3 mt-3">
                  <Bloque titulo="Claude Code · terminal" texto={comandoClaudeCode(url, nuevo)} />
                  <Bloque titulo="Claude Desktop · claude_desktop_config.json" texto={configEscritorio(url, nuevo)} />
                  <Bloque titulo="Solo el token" texto={nuevo} />
                </div>
              </details>
              <button
                onClick={() => setNuevo(null)}
                className="inline-flex border border-border bg-card hover:bg-muted items-center justify-center gap-[7px] h-8 px-3 rounded-[7px] text-[13px] font-medium"
              >Ya lo he copiado</button>
            </div>
          )}

          {/* Mis URLs: las gestoras con acceso. Quien administra usa las conexiones de arriba y
              solo ve aquí las URLs sueltas que le queden vivas, para revocarlas. */}
          {(!estado.puedeAdministrar || estado.tokens.some((t) => t.vivo)) && (
          <div className="border-b border-border bg-card">
            <div className="flex flex-wrap items-center gap-2 px-4 pb-2.5 pt-4 lg:px-6">
              <Key size={16} weight="bold" className="text-primary" />
              <div className="min-w-[200px] flex-1">
                <h2 className="text-sm font-semibold">{estado.puedeAdministrar ? 'URLs sin conexión' : 'Tu URL personal'}</h2>
                <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                  {estado.puedeAdministrar
                    ? 'URLs de antes, que ven todo lo tuyo. Ya no se crean: usa una conexión de arriba.'
                    : 'Todo lo que ves tú, en todos tus campus.'}
                </p>
                {/* Caducidad y rotación (#194). */}
                {(estado.diasDeVida || estado.diasSinUso) && (
                  <p className="text-[12.5px] text-muted-foreground">
                    {estado.diasDeVida ? `Cada URL caduca a los ${estado.diasDeVida} días (te avisamos por correo antes). ` : ''}
                    {estado.diasSinUso ? `Si no se usa en ${estado.diasSinUso} días, se revoca sola.` : ''}
                  </p>
                )}
              </div>
              {!estado.puedeAdministrar && (<>
              <input
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') crear(); }}
                maxLength={100}
                placeholder="Nombre, p. ej. «Claude del portátil»"
                className="h-8 min-w-[220px] rounded-[7px] border border-border bg-card px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              />
              <Button
                onClick={crear}
                disabled={creando || !nombre.trim()}
              ><Plus size={14} weight="bold" /> Crear mi URL personal</Button>
              </>)}
            </div>
            {!estado.tokens.length ? (
              <EmptyState icon={Key} title="Aún no tienes URL personal"
                description={estado.diasDeVida
                  ? `Crea una para conectar tu Claude. Caduca a los ${estado.diasDeVida} días.`
                  : 'Crea una para conectar tu Claude. No caduca: funciona hasta que la revoques.'} />
            ) : (
              <Tabla>
                <thead>
                  <tr className="text-[12px] text-muted-foreground">
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Nombre</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">URL</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Creado</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Caduca</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Último uso</th>
                    <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6"></th>
                  </tr>
                </thead>
                <tbody>
                  {estado.tokens.map((t) => (
                    <tr key={t.id} className={`transition-colors hover:bg-muted/40 ${t.vivo ? '' : 'opacity-50'}`}>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 font-medium">{t.nombre}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6"><code className="text-[13px] text-muted-foreground">{t.prefijo}…</code></td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">{fecha(t.created_at)}</td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">
                        {t.revoked_at ? (MOTIVO[t.revocado_motivo || ''] || 'Revocada') : !t.vivo ? 'Caducada' : t.expires_at ? fecha(t.expires_at) : 'Nunca'}
                        {/* Y cuándo volverá a pedir el código (#192, Diego 05/10). */}
                        {t.vivo && <div className="mt-1"><EstadoCodigoUrl codigo={t.codigo} tokenId={t.id} onCambio={cargar} /></div>}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">
                        {fecha(t.last_used_at)}
                        {/* Desde dónde (#194): para notar un cliente o una IP que no son tuyos. */}
                        {t.last_used_at && (t.last_used_cliente || t.last_used_ip) && (
                          <span className="block text-[12px]" title={t.last_used_cliente || ''}>
                            {[nombreDelCliente(t.last_used_cliente), t.last_used_ip].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-right">
                        {t.vivo && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => revocar(t)}
                            aria-label={`Revocar la URL ${t.nombre}`}
                            className="hover:bg-destructive-soft hover:text-destructive"
                          ><Trash size={14} weight="bold" /> Revocar</Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Tabla>
            )}
          </div>
          )}

          {/* Como conectar */}
          <Seccion titulo="Cómo conectar Claude">
            <ol className="max-w-4xl list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
              <li>
                {estado.puedeAdministrar
                  ? <>Pulsa <strong>Sacar mi URL</strong> en una conexión (o crea una con <strong>Nueva conexión con Claude</strong>) y cópiala.</>
                  : <>Ponle un nombre, pulsa <strong>Crear mi URL personal</strong> y cópiala.</>}
              </li>
              <li>Claude Desktop o claude.ai: <em>Configuración → Conectores → Agregar → Agregar conector personalizado</em>, ponle un nombre y pega la URL.</li>
              <li>
                <strong>Sin OAuth:</strong> deja vacíos «OAuth Client ID» y «OAuth Client Secret» (en «Configuración avanzada»).
                La llave ya va en la URL; con OAuth puesto, Claude dice «Couldn&apos;t register with … sign-in service».
              </li>
              {estado.codigo?.obligatorio ? (<>
                {/* #326: con el código encendido, cada Claude se conecta con la URL e inicia sesión; la llave sola en una cabecera ya no da datos. */}
                <li>
                  Al pulsar <strong>Conectar</strong>, Claude abre un momento el CRM en el navegador y vuelve: es su inicio de sesión.
                  Con Claude Code, conéctalo también con tu URL: <code>claude mcp add --transport http crm &lt;tu URL&gt;</code>.
                </li>
                <li>
                  Ese Claude aparece debajo de tu URL como <strong>pendiente</strong>: pulsa <strong>Autorizar</strong>. Si no lo has conectado tú,
                  pulsa <strong>Rechazar</strong>: alguien tiene tu URL.
                </li>
                <li>
                  Cuando Claude te pida el código, pulsa <strong>Sacar código</strong> en la fila de <strong>esa misma URL</strong> y díselo:
                  el código solo vale para la URL donde lo sacas. Solo la primera vez: después no lo vuelve a pedir.
                  Si tu Claude dice que no tiene la herramienta «desbloquear», pulsa
                  <strong> Desbloquear desde aquí</strong> en esa fila y pídele que vuelva a consultar.
                </li>
              </>) : (
                <li>
                  Claude Code, o Claude Desktop por archivo de configuración: usa «Otras formas de conectar». <strong>Es la opción más segura</strong>:
                  la llave viaja en una cabecera y no en la dirección, así que no queda escrita en ningún registro.
                </li>
              )}
              <li>Pregúntale a Claude, por ejemplo: «¿cuántos prospectos nuevos entraron este mes en mis campus?».</li>
            </ol>
            <p className="mb-3 mt-3 text-[12.5px] text-muted-foreground">
              «Agregar conector personalizado» solo acepta direcciones <strong>https</strong>: funciona con el CRM publicado, no con uno abierto en tu equipo (localhost).
            </p>
            <Bloque titulo="Dirección general del MCP (sin tu llave)" texto={url} />
          </Seccion>

          {/* Que puede consultar */}
          <ConsultasDisponibles herramientas={estado.herramientas} verMoodle={estado.puedeAdministrar} />
        </>
      )}

      {/* Actividad (#195): qué ha consultado cada uno. Solo super admin y admin. */}
      {estado?.puedeAdministrar && <ActividadMcp />}

      {/* Quien tiene acceso: solo super admin y admin. */}
      {estado?.puedeAdministrar && (
        <Seccion
          titulo={(
            <span className="inline-flex items-center gap-2">
              <UsersThree size={16} weight="bold" className="text-primary" aria-hidden="true" />
              Quién tiene acceso
            </span>
          )}
          sinRelleno
        >
          <Tabla>
            <thead>
              <tr className="text-[12px] text-muted-foreground">
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Persona</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Rol</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">URLs activas</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Último uso</th>
                <th className="h-9 whitespace-nowrap px-3.5 first:pl-4 lg:first:pl-6 text-left">Acceso</th>
              </tr>
            </thead>
            <tbody>
              {personas.map((p) => (
                <tr key={p.id} className="transition-colors hover:bg-muted/40">
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                    <p className="font-medium">{p.nombre}</p>
                    <p className="text-[12px] text-tenue">{p.email}</p>
                  </td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">{ROL[p.role] || p.role}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">{p.tokens_vivos}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6 text-muted-foreground">{fecha(p.ultimo_uso)}</td>
                  <td className="h-11 border-b border-border/60 px-3.5 first:pl-4 lg:first:pl-6">
                    {p.porRol ? (
                      <span className="text-[12.5px] text-muted-foreground">Por su rol</span>
                    ) : (
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={p.tieneAcceso}
                          onChange={(e) => cambiarAcceso(p, e.target.checked)}
                          className="h-4 w-4 accent-primary"
                          aria-label={`Acceso MCP de ${p.nombre}`}
                        />
                        <span className="text-[12.5px]">{p.tieneAcceso ? 'Sí' : 'No'}</span>
                      </label>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabla>
        </Seccion>
      )}
    </Pantalla>
  );
}
