import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ArrowClockwise, SealCheck, X } from '@phosphor-icons/react';
import { toast } from '@/shared/hooks/useToast';
import { useModalAccesible } from '@/shared/hooks/useDialogA11y';
import PageHeader from '@/shared/components/ui/PageHeader';
import NoSeHaPodidoLeer from '@/shared/components/ui/NoSeHaPodidoLeer';
import EmptyState from '@/shared/components/ui/EmptyState';
import Chip from '@/shared/components/ui/Chip';
import FilaFiltros from '@/shared/components/ui/FilaFiltros';
import Iniciales from '@/shared/components/ui/Iniciales';
import { Pantalla } from '@/shared/components/ui/Seccion';
import { Badge, type BadgeVariant } from '@/shared/components/ui/badge';
import { Button } from '@/shared/components/ui/button';
import { DENTRO_DE_MATRICULAS } from '../components/piezas';
import { certifexApi, type ConsultaCertifex, type EstadoConsulta } from '../api/certifex.api';

/**
 * Certifex · Consultas: lo que la gente escribe desde la web de Certifex.
 *
 * Un centro que quiere inscribir su campus, o cualquier otra consulta. En Certifex el
 * formulario abría el correo del visitante hacia una dirección vacía y no llegaba
 * nada a nadie; ahora Certifex la guarda, la atiende en su Soporte y la reenvía aquí.
 * El aviso sale por la campana (tipo `certifex_consulta`), no por correo.
 *
 * Se responde a la persona por correo, a mano. Aquí se lleva el estado y una nota
 * interna. El estado de aquí y el del Soporte de Certifex son independientes: cada
 * equipo lleva el suyo.
 */
const PESTANAS: { clave: 'todas' | EstadoConsulta; rotulo: string }[] = [
  { clave: 'nueva', rotulo: 'Nuevas' },
  { clave: 'en_curso', rotulo: 'En curso' },
  { clave: 'resuelta', rotulo: 'Resueltas' },
  { clave: 'todas', rotulo: 'Todas' },
];

const ESTADO: Record<EstadoConsulta, { rotulo: string; tono: BadgeVariant }> = {
  nueva: { rotulo: 'Nueva', tono: 'default' },
  en_curso: { rotulo: 'En curso', tono: 'aviso' },
  resuelta: { rotulo: 'Resuelta', tono: 'exito' },
  spam: { rotulo: 'Spam', tono: 'destructive' },
};

const cuando = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()} `
    + `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** `embebida`: dentro de Matrículas → Certificaciones, sin el título de página. */
export default function CertifexConsultasPage({ embebida = false }: { embebida?: boolean } = {}) {
  const [pestana, setPestana] = useState<'todas' | EstadoConsulta>('nueva');
  const [filas, setFilas] = useState<ConsultaCertifex[]>([]);
  const [total, setTotal] = useState(0);
  const [nuevas, setNuevas] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [abierta, setAbierta] = useState<ConsultaCertifex | null>(null);

  const [fallo, setFallo] = useState(false);
  const cargar = useCallback(async () => {
    setCargando(true);
    setFallo(false);
    try {
      const r = await certifexApi.listar(pestana === 'todas' ? {} : { estado: pestana });
      if (r.success) {
        setFilas(r.data.filas);
        setTotal(r.data.total);
        setNuevas(r.data.nuevas);
      }
    } catch { setFallo(true);
    } finally { setCargando(false); }
  }, [pestana]);

  useEffect(() => { void cargar(); }, [cargar]);

  return (
    <Pantalla className={embebida ? DENTRO_DE_MATRICULAS : undefined}>
      {!embebida && <PageHeader
        title="Certifex · Consultas"
        subtitle="Centros que quieren inscribir su campus y otras consultas desde la web de Certifex"
      />}

      <FilaFiltros etiqueta="Estado de la consulta">
        {PESTANAS.map(({ clave, rotulo }) => (
          <Chip key={clave} activo={pestana === clave} aria-pressed={pestana === clave} onClick={() => setPestana(clave)}
            cuenta={clave === 'nueva' && nuevas > 0 ? nuevas : null}>
            {rotulo}
          </Chip>
        ))}
        <span className="text-sm text-tenue sm:ml-auto">{total} {total === 1 ? 'consulta' : 'consultas'}</span>
        <Button variant="ghost" size="sm" className="px-2" onClick={cargar} disabled={cargando} aria-label={cargando ? 'Cargando…' : 'Actualizar'} title="Actualizar">
          <ArrowClockwise size={16} className={cargando ? 'animate-spin' : undefined} aria-hidden="true" />
        </Button>
      </FilaFiltros>

      {/* Lo que señala el recorrido de Certificaciones (#619, tanda O). */}
      <div data-recorrido="certificaciones-consultas" className="border-b border-border bg-card">
        {fallo ? <NoSeHaPodidoLeer que="las consultas" onReintentar={cargar} /> : filas.length === 0 ? (
          <EmptyState
            icon={SealCheck}
            title={cargando ? 'Cargando…' : 'Nada por aquí'}
            description="Cuando alguien escriba desde la página de contacto de Certifex, aparecerá aquí y sonará la campana."
          />
        ) : (
          <div className="divide-y divide-border/60">
            {filas.map((c) => {
              const quien = c.tipo === 'centro' && c.organizacion ? c.organizacion : c.nombre;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setAbierta(c)}
                  className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6"
                >
                  <Iniciales nombre={quien} neutro />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 truncate text-sm font-medium">{quien}</span>
                      <span className="shrink-0 text-xs text-tenue">{c.tipo === 'centro' ? 'Campus' : 'Consulta'}</span>
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">{c.nombre} · {c.email} · {cuando(c.recibidaEn)}</span>
                    <span className="mt-1 line-clamp-2 text-sm">{c.mensaje}</span>
                  </span>
                  <Badge variant={ESTADO[c.estado].tono} className="shrink-0">{ESTADO[c.estado].rotulo}</Badge>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {abierta && (
        <Detalle
          c={abierta}
          alCerrar={() => setAbierta(null)}
          alGuardar={(c) => { setAbierta(c); void cargar(); }}
        />
      )}
    </Pantalla>
  );
}

function Detalle({ c, alCerrar, alGuardar }: {
  c: ConsultaCertifex;
  alCerrar: () => void;
  alGuardar: (c: ConsultaCertifex) => void;
}) {
  const [estado, setEstado] = useState<EstadoConsulta>(c.estado);
  const [nota, setNota] = useState(c.notaInterna ?? '');
  const [guardando, setGuardando] = useState(false);
  // Un diálogo de verdad (CRM#1423): el foco entra, Tab no sale, Escape cierra y el foco
  // vuelve a la consulta de la lista.
  const ref = useRef<HTMLDivElement>(null);
  const idTitulo = useId();
  useModalAccesible(ref, { onClose: alCerrar, bloqueado: guardando });

  async function guardar() {
    setGuardando(true);
    try {
      const r = await certifexApi.actualizar(c.id, { estado, notaInterna: nota.trim() || null });
      if (r.success) {
        toast({ title: 'Guardado' });
        alGuardar(r.data);
      } else {
        toast({ title: 'No se pudo guardar', description: r.error, variant: 'destructive' });
      }
    } finally { setGuardando(false); }
  }

  const dato = (k: string, v: React.ReactNode) => (v ? (
    <div className="flex items-baseline gap-3 py-1.5 text-sm">
      <span className="w-24 shrink-0 text-muted-foreground sm:w-28">{k}</span>
      <span className="min-w-0 break-words">{v}</span>
    </div>
  ) : null);

  return (
    // `!m-0`: el contenedor de la página pone margen al primer hijo, y con `fixed
    // inset-0` ese margen dejaba una franja sin oscurecer (igual que en Correos).
    <div className="fixed inset-0 !m-0 z-50 flex items-center justify-center p-4 bg-black/40" onClick={alCerrar}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1} onClick={(e) => e.stopPropagation()}
        className="bg-card border border-border rounded-lg w-full max-w-2xl max-h-[85vh] overflow-y-auto outline-none">
        <div className="flex items-start justify-between gap-3 p-4 border-b border-border sm:px-6">
          <div className="min-w-0">
            <h2 id={idTitulo} className="truncate text-base font-semibold">{c.tipo === 'centro' && c.organizacion ? c.organizacion : c.nombre}</h2>
            <p className="text-xs text-muted-foreground">
              {c.tipo === 'centro' ? 'Quiere inscribir su campus' : 'Consulta'} · {cuando(c.recibidaEn)}
            </p>
          </div>
          <button type="button" onClick={alCerrar} aria-label="Cerrar" title="Cerrar"
            className="-mr-2 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 p-4 sm:px-6">
          <div className="divide-y divide-border/60">
            {dato('Persona', c.nombre)}
            {dato('Correo', <span className="select-all">{c.email}</span>)}
            {dato('Teléfono', c.telefono)}
            {dato('Centro', c.organizacion)}
            {dato('Campus', c.urlCampus ? (
              <a href={c.urlCampus} target="_blank" rel="noreferrer noopener" className="text-primary underline underline-offset-2">{c.urlCampus}</a>
            ) : null)}
            {dato('Idioma', c.idioma)}
            {dato('Atendida por', c.atendidaPor)}
            {dato('En Certifex', `#${c.certifexId}`)}
          </div>

          <div className="whitespace-pre-wrap break-words rounded-md bg-muted/50 px-3 py-2.5 text-sm leading-6">{c.mensaje}</div>

          <label className="block space-y-1.5">
            <span className="text-xs text-muted-foreground">Estado</span>
            <select
              id={`certifex-${c.id}-estado`}
              value={estado}
              onChange={(e) => setEstado(e.target.value as EstadoConsulta)}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
            >
              {(Object.keys(ESTADO) as EstadoConsulta[]).map((e) => (
                <option key={e} value={e}>{ESTADO[e].rotulo}</option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs text-muted-foreground">Nota interna</span>
            <textarea
              id={`certifex-${c.id}-nota`}
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              placeholder="Qué se ha hecho, quién lo lleva… Solo la ve el equipo."
              className="min-h-[90px] w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Para responder, escribe a <span className="font-medium">{c.email}</span> desde tu correo. Desde aquí no se manda nada.
          </p>
          <div className="flex justify-end">
            <Button onClick={guardar} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
