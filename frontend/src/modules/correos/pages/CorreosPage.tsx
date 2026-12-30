import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  EnvelopeSimple, MagnifyingGlass, X, ArrowClockwise, TrayArrowDown, GearSix, Warning,
} from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import PageHeader from '@/shared/components/ui/PageHeader';
import { Pantalla } from '@/shared/components/ui/Seccion';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import Iniciales from '@/shared/components/ui/Iniciales';
import EmptyState from '@/shared/components/ui/EmptyState';
import { Button } from '@/shared/components/ui/button';
import SelectorPeriodo from '@/shared/components/ui/SelectorPeriodo';
import usePermission from '@/shared/hooks/usePermission';
import { correosApi, type CorreoEnLista, type CorreoCompleto, type Buzon } from '../api/correos.api';
import BuzonesDialog from '../components/BuzonesDialog';
// El recorrido guiado de la pantalla (#619, tanda E; gemela de CRM#941).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';

/**
 * La Bandeja de correos (CRM-ISEIE#701, gemela de CRM#146 y CRM#1032).
 *
 * Diego, 23/11: «poder conectar varios correos de Hostinger como hicimos en
 * CEDIA», y lo mismo en ISEIE. Aquí se ve lo que LLEGA a los buzones conectados
 * (facturación, soporte, admisiones…): uno elegido o todos juntos, cada correo
 * con la etiqueta de su buzón. Se conectan en «Buzones» (`correos.buzones`).
 *
 * DIFERENCIA CON EL 360, a propósito: solo lo recibido. En ISEIE el envío sigue
 * por Brevo con su plantilla (Diego, CRM#1058: «por ahora solo leer») y lo que
 * sale no guarda su texto; eso se mira en Status › Correos.
 *
 * El CRM abre los buzones en SOLO LECTURA: no marca, no borra, no mueve nada.
 */

/** «María Eugenia · admisiones@…», o la dirección sola si no es de nadie del CRM. */
const conNombre = (nombre: string | null | undefined, direccion: string) => (nombre ? `${nombre} · ${direccion}` : direccion);

const cuando = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} `
    + `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * El texto del correo, AISLADO. Lo que entra no lo escribimos nosotros: puede
 * traer cualquier HTML. Va en un iframe con `sandbox` SIN `allow-scripts`, así
 * que ningún script del correo se ejecuta ni toca el CRM (el 360 lo pinta con
 * `dangerouslySetInnerHTML`; aquí no). `allow-same-origin` solo sirve para medir
 * su alto desde fuera; los enlaces se abren en otra pestaña.
 */
function CuerpoDelCorreo({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [alto, setAlto] = useState(240);
  const documento = '<!doctype html><html><head><meta charset="utf-8"><base target="_blank">'
    + '<style>body{margin:0;padding:16px;font:14px/1.5 system-ui,sans-serif;color:#18181b;background:#fff;'
    + 'overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style></head><body>'
    + html + '</body></html>';
  const medir = () => {
    try {
      const h = ref.current?.contentDocument?.documentElement?.scrollHeight;
      if (h) setAlto(Math.min(Math.max(h, 120), 4000));
    } catch { /* sin acceso, se queda el alto de serie */ }
  };
  return (
    <iframe
      ref={ref}
      title="Texto del correo"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={documento}
      onLoad={medir}
      style={{ height: alto, colorScheme: 'light' }}
      className="w-full border border-border rounded-md bg-white"
    />
  );
}

export default function CorreosPage() {
  const [filas, setFilas] = useState<CorreoEnLista[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [trayendo, setTrayendo] = useState(false);
  const [busca, setBusca] = useState('');
  const [rango, setRango] = useState({ from: '', to: '' });
  const [abierto, setAbierto] = useState<CorreoCompleto | null>(null);
  const [abriendo, setAbriendo] = useState<number | null>(null);
  const [buzones, setBuzones] = useState<Buzon[]>([]);
  // '' = todos los buzones; si no, el id del elegido.
  const [buzon, setBuzon] = useState<string>('');
  const [gestionando, setGestionando] = useState(false);
  const { can } = usePermission();
  const puedeConectar = can('correos.buzones');
  const puedeTraer = can('correos.sincronizar');
  // El aviso de un buzón que no se lee (CRM-ISEIE#879, gemela de CRM#1261) trae aquí con `?buzones=<id>`:
  // se abre «Buzones» con ese buzón señalado, donde están «Probar» y «Cambiar».
  const [params, setParams] = useSearchParams();
  const pedido = params.get('buzones');
  const senalado = Number(pedido) || null;
  useEffect(() => { if (pedido !== null) setGestionando(true); }, [pedido]);
  const cerrarBuzones = () => {
    setGestionando(false);
    if (pedido !== null) {
      setParams((p) => { const n = new URLSearchParams(p); n.delete('buzones'); return n; }, { replace: true });
    }
  };
  const fallando = buzones.filter((b) => b.ultimo_resultado === 'error').length;

  const cargarBuzones = useCallback(async () => {
    try {
      const r = await correosApi.buzones();
      if (r.success) {
        setBuzones(r.data);
        // Si el elegido ya no está (se quitó), vuelta a todos.
        setBuzon((b) => (b && !r.data.some((x) => String(x.id) === b) ? '' : b));
      }
    } catch { /* sin buzones, la Bandeja funciona igual */ }
  }, []);

  useEffect(() => { cargarBuzones(); }, [cargarBuzones]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await correosApi.listar({
        busca: busca || null,
        desde: rango.from || null, hasta: rango.to || null,
        buzon: buzon ? Number(buzon) : null,
      });
      if (r.success) { setFilas(r.data.filas); setTotal(r.data.total); }
    } catch (e) {
      toast({ title: 'No se pudo cargar la Bandeja', description: (e as Error).message, variant: 'destructive' });
    } finally { setCargando(false); }
  }, [busca, rango.from, rango.to, buzon]);

  /** Lee ahora los buzones. El servidor ya lo hace solo cada media hora. */
  async function traerDelBuzon() {
    setTrayendo(true);
    try {
      // El elegido, o todos los que ve quien pulsa.
      const r = await correosApi.sincronizar(buzon ? Number(buzon) : null);
      const fallidos = (r.data.buzones || []).filter((b) => b.motivo === 'ERROR');
      if (r.success && r.data.motivo === 'SIN_BUZON') {
        toast({
          title: 'No hay buzones conectados',
          description: puedeConectar
            ? 'Conéctalos en «Buzones».'
            : 'Pide a una administradora que conecte el buzón.',
        });
      } else if (r.success && r.data.motivo === 'ERROR') {
        toast({
          title: 'No se pudo leer el buzón',
          description: fallidos.map((b) => `${b.nombre}: ${b.detalle || 'sin conexión'}`).join(' · ') || r.data.detalle,
          variant: 'destructive',
        });
      } else if (r.success) {
        toast({
          title: r.data.nuevos > 0 ? `${r.data.nuevos} correos nuevos` : 'Nada nuevo en el buzón',
          description: `Leídos ${r.data.leidos}.`
            + (fallidos.length ? ` No se pudo leer: ${fallidos.map((b) => b.nombre).join(', ')}.` : ''),
        });
      }
      await Promise.all([cargar(), cargarBuzones()]);
    } catch (e) {
      toast({ title: 'No se pudo leer el buzón', description: (e as Error).message, variant: 'destructive' });
    } finally { setTrayendo(false); }
  }

  // Al escribir no se pide en cada tecla: se espera a que pare.
  useEffect(() => {
    const t = setTimeout(cargar, busca ? 350 : 0);
    return () => clearTimeout(t);
  }, [cargar, busca]);

  async function abrir(c: CorreoEnLista) {
    setAbriendo(c.id);
    try {
      const r = await correosApi.uno(c.id);
      if (r.success) setAbierto(r.data);
    } catch (e) {
      toast({ title: 'No se pudo abrir el correo', description: (e as Error).message, variant: 'destructive' });
    } finally { setAbriendo(null); }
  }

  return (
    /* El margen de scroll de lo que señala el recorrido (#619, tanda E). */
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title="Correos"
        subtitle="Lo que llega a los buzones conectados, con su texto"
        actions={(
          <>
            <VerRecorrido id="correos" listo={!cargando} />
            <div data-recorrido="correos-buzon" className="flex items-center gap-2">
            {puedeConectar && (
              <Button variant="outline" size="sm" title="Buzones" className="h-8 max-sm:px-2" onClick={() => setGestionando(true)}>
                <GearSix size={16} className="sm:mr-1.5" />
                <span className="max-sm:sr-only">Buzones{buzones.length ? ` (${buzones.length})` : ''}</span>
                {fallando > 0 && (
                  <span className="ml-1.5 inline-flex items-center gap-0.5 text-destructive font-semibold"
                    title={fallando === 1 ? 'Un buzón no se puede leer' : `${fallando} buzones no se pueden leer`}>
                    <Warning size={12} weight="fill" /> {fallando === 1 ? '1 falla' : `${fallando} fallan`}
                  </span>
                )}
              </Button>
            )}
            {puedeTraer && (
              <Button variant="outline" size="sm" title="Traer del buzón" className="h-8 max-sm:px-2" onClick={traerDelBuzon} disabled={trayendo}>
                <TrayArrowDown size={16} className="sm:mr-1.5" />
                <span className="max-sm:sr-only">{trayendo ? 'Leyendo el buzón…' : 'Traer del buzón'}</span>
              </Button>
            )}
            </div>
          </>
        )}
      />

      {/* Filtros */}
      <FilaFiltros etiqueta="Filtros de correos">
        <div data-recorrido="correos-buscar" className="flex items-center gap-2 h-8 px-2.5 rounded-md border border-border bg-card min-w-0 max-sm:w-full sm:flex-[1_1_12rem] sm:max-w-sm">
          <MagnifyingGlass size={13} className="text-muted-foreground shrink-0" />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar por remitente o asunto…"
            aria-label="Buscar"
            className="flex-1 bg-transparent text-sm outline-none min-w-0"
          />
          {busca && (
            <button type="button" onClick={() => setBusca('')} aria-label="Limpiar"
              className="text-muted-foreground hover:text-foreground">
              <X size={12} weight="bold" />
            </button>
          )}
        </div>

        <SelectorPeriodo id="correos" valor={rango} alElegir={setRango} />

        {/* El buzón: uno, o todos juntos con su etiqueta. Solo si hay más de uno. */}
        {buzones.length > 1 && (
          <select
            value={buzon}
            onChange={(e) => setBuzon(e.target.value)}
            aria-label="Buzón"
            data-recorrido="correos-elegir-buzon"
            className="h-8 px-2 rounded-[7px] border border-border bg-card text-sm max-w-full sm:max-w-[14rem]"
          >
            <option value="">Todos los buzones</option>
            {buzones.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        )}

        <div className="flex items-center sm:ml-auto">
          <Button variant="ghost" size="sm" className="px-2" onClick={cargar} disabled={cargando} aria-label="Actualizar" title="Actualizar">
            <ArrowClockwise size={15} className={cargando ? 'animate-spin' : undefined} />
          </Button>
        </div>
      </FilaFiltros>

      <div className="border-b border-border bg-card" data-recorrido="correos-lista">
        <div className="border-b border-border/60 px-4 py-2 text-xs text-tenue lg:px-6">
          {total} {total === 1 ? 'correo recibido' : 'correos recibidos'}
        </div>

        {filas.length === 0 ? (
          <EmptyState
            icon={EnvelopeSimple}
            title={cargando ? 'Cargando…' : 'Ningún correo con esos filtros'}
            description={buzones.length
              ? 'Aquí aparece lo que llega a los buzones conectados. Se leen solos cada media hora.'
              : 'Aún no hay buzones conectados. Conéctalos en «Buzones» y lo que llegue aparecerá aquí.'}
          />
        ) : (
          <div className="divide-y divide-border/60">
            {filas.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => abrir(c)}
                disabled={abriendo === c.id}
                className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6"
              >
                <Iniciales nombre={c.de_quien || c.remitente} neutro />
                {/* Como una bandeja: quién escribe y su asunto; la hora, a la derecha. */}
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-sm font-medium">{conNombre(c.de_quien, c.remitente || '(sin remitente)')}</span>
                    <span className="flex-none text-xs tabular-nums text-tenue">{cuando(c.cuando)}</span>
                  </span>
                  <span className="block truncate text-sm text-muted-foreground">{c.asunto}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 empty:hidden">
                {/* El buzón por el que entró. */}
                {c.buzon_nombre && (
                  <span className="max-w-full truncate rounded bg-muted px-1.5 py-0.5 text-xs text-muted-foreground"
                    title={[c.buzon_nombre, c.buzon_direccion].filter(Boolean).join(' · ')}>
                    {c.buzon_nombre}
                  </span>
                )}
                {!c.buzon_id && (
                  <span className="text-xs px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-semibold shrink-0">
                    Buzón del servidor
                  </span>
                )}
                {c.campus && (
                  <span className="max-w-full truncate text-xs text-tenue" title={c.campus}>{c.campus}</span>
                )}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {gestionando && (
        <BuzonesDialog
          onCerrar={cerrarBuzones}
          senalado={senalado}
          onCambio={() => { cargarBuzones(); cargar(); }}
        />
      )}

      {/* El correo. z-[75]: por encima del botón de atajos (z-[70]) y por debajo de
          los avisos de confirmación (z-[80]). `!m-0`: la capa es hija del `space-y-4` y, sin él, el margen
          la baja 16 px y deja una franja sin oscurecer arriba. */}
      {abierto && (
        <div className="fixed inset-0 !m-0 z-[75] flex items-center justify-center p-4 bg-black/50"
          onClick={() => setAbierto(null)}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={abierto.asunto}
            className="bg-card border border-border rounded-lg shadow-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 p-4 border-b border-border">
              <div className="min-w-0">
                <h2 className="text-base font-semibold truncate">{abierto.asunto}</h2>
                <p className="text-xs text-muted-foreground break-words">
                  {abierto.remitente ? `${conNombre(abierto.de_quien, abierto.remitente)} → ` : ''}
                  {abierto.destinatarios}
                  {abierto.buzon_nombre ? ` · ${abierto.buzon_nombre}` : ''}
                  {abierto.campus ? ` · ${abierto.campus}` : ''}
                  {' · '}{cuando(abierto.cuando)}
                </p>
              </div>
              <button type="button" onClick={() => setAbierto(null)} aria-label="Cerrar"
                className="text-muted-foreground hover:text-foreground shrink-0">
                <X size={16} weight="bold" />
              </button>
            </div>

            <div className="p-4">
              {abierto.cuerpo_html ? (
                <CuerpoDelCorreo html={abierto.cuerpo_html} />
              ) : (
                <p className="text-sm text-muted-foreground italic">Este correo llegó sin texto.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Pantalla>
  );
}
