import { useState, useEffect } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
// La descripción viene de la web del curso: se limpia antes de pintarla (XSS), como en MultiCRM.
import DOMPurify from 'dompurify';
import { useProjectContext as useProject } from '@/contexts/ProjectContext';
import { getProduct } from '../api/products.api';
import DossierPanel from '../components/DossierPanel';
import EmptyState from '@/shared/components/ui/EmptyState';
import PageHeader from '@/shared/components/ui/PageHeader';
// El recorrido guiado de la pantalla (#619, tanda O).
import VerRecorrido from '@/shared/components/ui/VerRecorrido';
import { Badge } from '@/shared/components/ui/badge';
import { textoDeSeccion } from '@/shared/lib/entidadesHtml';
import { Button } from '@/shared/components/ui/button';
import { Progress } from '@/shared/components/ui/progress';
import { Pantalla, Seccion } from '@/shared/components/ui/Seccion';
import { ArrowSquareOut, Package } from '@phosphor-icons/react';

interface Product {
  id: number;
  nombre: string;
  sku?: string | null;
  precio?: number | null;
  moneda?: string | null;
  descripcion?: string | null;
  image_url?: string | null;
  url_info?: string | null;
  duracion?: string | null;
  horas?: string | null;
  num_modulos?: number | null;
  modalidad?: string | null;
  fecha_inicio_texto?: string | null;
  // Convocatoria (#86). `plazas_ocupadas`, `plazas_libres` y `dias_para_cierre`
  // los calcula el servidor a cada consulta; no hay columna para ellos.
  plazas_totales?: number | null;
  plazas_ocupadas?: number | null;
  plazas_libres?: number | null;
  fecha_cierre_convocatoria?: string | null;
  dias_para_cierre?: number | null;
  categoria_nombre?: string | null;
  subcategoria_nombre?: string | null;
  presentacion_texto?: string | null;
  objetivos_texto?: string | null;
  beneficios_texto?: string | null;
  dirigido_a_texto?: string | null;
  para_que_te_prepara_texto?: string | null;
  por_que_estudiar_texto?: string | null;
  modulos_texto?: string | null;
  metodologia_texto?: string | null;
  faqs_texto?: string | null;
  profesores_texto?: string | null;
  otras_secciones?: Record<string, string> | null;
  source_type?: string | null;
  wc_product_id?: number | null;
}

const SECTION_LABELS: Array<{ key: keyof Product; label: string }> = [
  { key: 'presentacion_texto', label: 'Presentación' },
  { key: 'objetivos_texto', label: 'Objetivos' },
  { key: 'beneficios_texto', label: 'Beneficios' },
  { key: 'dirigido_a_texto', label: 'A quién va dirigido' },
  { key: 'para_que_te_prepara_texto', label: 'Para qué te prepara' },
  { key: 'por_que_estudiar_texto', label: 'Por qué estudiar' },
  { key: 'modulos_texto', label: 'Módulos / Temario' },
  { key: 'metodologia_texto', label: 'Metodología' },
  { key: 'faqs_texto', label: 'Preguntas frecuentes' },
  { key: 'profesores_texto', label: 'Profesorado' },
];

/** El precio con la moneda del producto: formatCurrency solo sabe euros. */
function precioDe(p: Product): string {
  const n = Number(p.precio);
  if (p.precio == null || Number.isNaN(n)) return '—';
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', useGrouping: 'always' as unknown as boolean, currency: p.moneda || 'EUR' }).format(n);
  } catch {
    return `${n.toLocaleString('es-ES')} ${p.moneda || ''}`.trim();
  }
}

/** Un dato de la ficha: su nombre en gris y el valor debajo. */
function MetaPill({ label, value }: { label: string; value: any }) {
  if (value == null || value === '') return null;
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="min-w-0 font-semibold [overflow-wrap:anywhere]">{String(value)}</span>
    </div>
  );
}

// Cuándo avisar. Son dos umbrales y están aquí, con nombre, en vez de sueltos
// dentro del JSX: son la regla de negocio, no un detalle de pintado.
const POCAS_PLAZAS = 5;
const CIERRE_CERCA_DIAS = 7;

function ConvocatoriaCard({ product }: { product: Product }) {
  const llevaPlazas = product.plazas_totales != null;
  const cierre = product.fecha_cierre_convocatoria;
  if (!llevaPlazas && !cierre) return null;

  const libres = Number(product.plazas_libres ?? 0);
  const dias = product.dias_para_cierre;

  const agotada = llevaPlazas && libres <= 0;
  const pocas = llevaPlazas && libres > 0 && libres <= POCAS_PLAZAS;
  const cerrada = dias != null && dias < 0;
  const cierraYa = dias != null && dias >= 0 && dias <= CIERRE_CERCA_DIAS;

  // Lo que hay que mirar, en una píldora: el cupo y el cierre.
  const cupo = agotada ? 'Sin plazas' : pocas ? 'Quedan pocas' : null;
  const ocupadas = Number(product.plazas_ocupadas ?? 0);
  const total = Number(product.plazas_totales ?? 0);

  return (
    <Seccion
      titulo="Convocatoria"
      data-recorrido="producto-convocatoria"
      detalle="Las ocupadas se cuentan de las ventas. Este es el número de ahora: compruébalo antes de cada envío."
    >
      <div className="grid max-w-3xl gap-x-10 gap-y-4 pt-1 text-sm sm:grid-cols-2">
        {llevaPlazas && (
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                <span className="font-semibold tabular-nums">{Math.max(libres, 0)}</span>{' '}
                {libres === 1 ? 'plaza libre' : 'plazas libres'} de {product.plazas_totales}
                <span className="text-muted-foreground"> · {product.plazas_ocupadas} {Number(product.plazas_ocupadas) === 1 ? 'ocupada' : 'ocupadas'}</span>
              </span>
              {/* Sobrevendida: se dice, no se esconde. Enseñar un 0 tranquilo cuando
                  hay más matrículas que plazas es como se descubre tarde. */}
              {libres < 0
                ? <Badge variant="destructive">{Math.abs(libres)} por encima del cupo</Badge>
                : cupo && <Badge variant={agotada ? 'destructive' : 'aviso'}>{cupo}</Badge>}
            </div>
            {total > 0 && (
              <Progress className="mt-2 h-1.5" value={Math.min(100, Math.round((ocupadas / total) * 100))} aria-hidden="true" />
            )}
          </div>
        )}

        {cierre && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 self-start">
            <span>Cierre: <span className="font-semibold">{new Date(cierre).toLocaleDateString('es-ES')}</span></span>
            {dias != null && (
              <Badge variant={cerrada ? 'destructive' : cierraYa ? 'aviso' : 'secondary'}>
                {cerrada
                  ? `Cerró hace ${Math.abs(dias)} ${Math.abs(dias) === 1 ? 'día' : 'días'}`
                  : dias === 0 ? 'Cierra hoy' : `Quedan ${dias} ${dias === 1 ? 'día' : 'días'}`}
              </Badge>
            )}
          </div>
        )}
      </div>
    </Seccion>
  );
}

/** Un «<p></p>» de la web no es contenido: no lleva tarjeta (#234). */
const conTexto = (v: unknown) => !!v && textoDeSeccion(String(v)).trim() !== '';

function SectionBlock({ label, content }: { label: string; content: string }) {
  const text = textoDeSeccion(content);
  const [expanded, setExpanded] = useState(text.length < 800);
  const isLong = text.length > 600;
  const shown = expanded || !isLong ? text : text.slice(0, 600);
  return (
    <Seccion titulo={label}>
      <div className="max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-foreground/80 [overflow-wrap:anywhere]">
        {shown}
        {!expanded && isLong && '…'}
      </div>
      {isLong && (
        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="mt-1 min-h-8 text-sm font-medium text-primary hover:underline"
        >
          {expanded ? 'Mostrar menos' : `Mostrar todo (${text.length} caracteres)`}
        </button>
      )}
    </Seccion>
  );
}

export default function ProductDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { activeProject } = useProject();
  const projectId = activeProject?.id;
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  // Un 500 no es un producto que no existe: se dice y se reintenta.
  const [fallo, setFallo] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  // Solo un entero positivo es un producto (QA de /staging del 21/11): con
  // «cursos-moodle» u otra palabra se pedía `GET /api/products/NaN`.
  const idValido = /^[1-9]\d*$/.test(String(id || ''));

  useEffect(() => {
    if (!projectId || !id) return;
    if (!idValido) { setProduct(null); setLoading(false); return; }
    setLoading(true);
    setFallo(null);
    getProduct(Number(id), projectId)
      .then((p: any) => setProduct(p))
      .catch((e: any) => { setProduct(null); if (e?.status !== 404) setFallo(e?.message || 'Error del servidor'); })
      .finally(() => setLoading(false));
  }, [id, idValido, projectId, intento]);

  const cabecera = (titulo: string) => <PageHeader title={titulo} alVolver={() => navigate('/products')} />;

  if (!projectId) return <Pantalla>{cabecera('Producto')}<EmptyState icon={Package} title="Selecciona un proyecto." /></Pantalla>;
  if (loading) return <Pantalla>{cabecera('Producto')}<p className="px-4 py-4 text-sm text-muted-foreground lg:px-6">Cargando producto…</p></Pantalla>;
  if (fallo) return (
    <Pantalla>
      {cabecera('Producto')}
      <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-border bg-destructive-soft px-4 py-3 text-sm text-destructive-soft-foreground lg:px-6">
        <div className="min-w-0">
          <p className="font-semibold">No se ha podido cargar el producto</p>
          <p>El servidor ha respondido con un error ({fallo}).</p>
        </div>
        <Button variant="outline" size="sm" className="text-foreground" onClick={() => setIntento((n) => n + 1)}>Reintentar</Button>
      </div>
    </Pantalla>
  );
  if (!product) return (
    <Pantalla>
      {cabecera('Producto')}
      <EmptyState icon={Package} title="Producto no encontrado."
        action={<Link to="/products" className="text-sm font-medium text-primary hover:underline">Volver al Catálogo</Link>} />
    </Pantalla>
  );

  const hasMeta = !!(product.duracion || product.horas || product.num_modulos || product.modalidad || product.fecha_inicio_texto);
  const sectionsWithContent = SECTION_LABELS.filter((s) => conTexto(product[s.key]));
  const otrasSecciones = product.otras_secciones && typeof product.otras_secciones === 'object'
    ? Object.entries(product.otras_secciones).filter(([, v]) => conTexto(v))
    : [];

  return (
    <Pantalla className="max-sm:[&_[data-recorrido]]:scroll-mt-64">
      <PageHeader
        title={product.nombre}
        subtitle={product.nombre}
        alVolver={() => navigate('/products')}
        estado={product.categoria_nombre ? <Badge variant="secondary">{product.categoria_nombre}</Badge> : null}
        actions={<VerRecorrido id="ficha-producto" />}
      />

      {/* Lo que identifica el producto. En el móvil el título de arriba se corta: aquí va el nombre entero. */}
      <div className="flex items-start gap-4 border-b border-border bg-card px-4 py-4 lg:px-6">
        <div className="min-w-0 flex-1">
          <p className="mb-1 font-semibold [overflow-wrap:anywhere] lg:hidden">{product.nombre}</p>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            {product.categoria_nombre && <Badge variant="secondary" className="sm:hidden">{product.categoria_nombre}</Badge>}
            {product.subcategoria_nombre && <Badge variant="secondary">{product.subcategoria_nombre}</Badge>}
            {product.source_type && <Badge>{product.source_type}</Badge>}
            {product.sku && <span className="[overflow-wrap:anywhere]">SKU: {product.sku}</span>}
          </div>
          {product.descripcion && (
            <p
              className="mt-2 max-w-3xl whitespace-pre-wrap text-sm leading-relaxed text-foreground/80 [overflow-wrap:anywhere]"
              dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(product.descripcion) }}
            />
          )}
          {product.url_info && (
            <p data-recorrido="producto-landing" className="mt-2 flex min-w-0 items-center gap-1.5 text-sm">
              <span className="shrink-0 text-muted-foreground">Landing pública:</span>
              <a href={product.url_info} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-center gap-1 text-primary hover:underline">
                <span className="truncate">{product.url_info}</span>
                <ArrowSquareOut size={14} aria-hidden="true" className="shrink-0" />
              </a>
            </p>
          )}
        </div>
        {product.image_url && (
          <img src={product.image_url} alt={product.nombre} className="h-20 w-20 flex-none rounded-lg border border-border object-cover sm:h-28 sm:w-28" />
        )}
      </div>

      {/* Los datos, en una fila. */}
      {(hasMeta || product.precio != null) && (
        <div data-recorrido="producto-datos" className="flex flex-wrap gap-x-10 gap-y-3 border-b border-border bg-card px-4 py-3 text-sm lg:px-6">
          {product.precio != null && (
            <MetaPill label="Precio" value={precioDe(product)} />
          )}
          <MetaPill label="Duración" value={product.duracion} />
          <MetaPill label="Horas" value={product.horas} />
          <MetaPill label="Nº Módulos" value={product.num_modulos} />
          <MetaPill label="Modalidad" value={product.modalidad} />
          <MetaPill label="Fecha inicio" value={product.fecha_inicio_texto} />
        </div>
      )}

      {/* CONVOCATORIA · plazas y cierre (#86)
          Va en su propio bloque y no como una pastilla más porque es el dato que
          la gestora tiene que mirar ANTES de cada envío: el proceso comercial lo
          pide en cuatro de sus cinco pasos y prohíbe expresamente arrastrar el
          del mensaje anterior. */}
      <ConvocatoriaCard product={product} />

      {/* SECCIONES extraídas por scraper / ACF */}
      {sectionsWithContent.length === 0 && otrasSecciones.length === 0 ? (
        <div data-recorrido="producto-secciones" className="border-b border-border bg-warning-soft px-4 py-2.5 text-sm text-warning-soft-foreground lg:px-6">
          <p>Este producto no tiene secciones extraídas (Módulos, FAQs, Profesores, etc.).</p>
          <p>
            Configura el scraper y el mapeo en <Link to="/woocommerce" className="font-semibold underline">WooCommerce → Mapeo</Link> y vuelve a importar.
          </p>
        </div>
      ) : (
        <div data-recorrido="producto-secciones">
          {sectionsWithContent.map((s) => (
            <SectionBlock key={s.key as string} label={s.label} content={product[s.key] as string} />
          ))}
          {otrasSecciones.map(([k, v]) => (
            <SectionBlock key={`otra-${k}`} label={`Otra sección: ${k}`} content={String(v)} />
          ))}
        </div>
      )}

      <DossierPanel productId={product.id} projectId={projectId} />
    </Pantalla>
  );
}
