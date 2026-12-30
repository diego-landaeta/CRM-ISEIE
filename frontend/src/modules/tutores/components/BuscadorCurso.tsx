import { useEffect, useMemo, useRef, useState } from 'react';
import { MagnifyingGlass, X } from '@phosphor-icons/react';

// Buscador de cursos, para elegir uno entre cientos.
//
// Nace de un problema real: ISEIE tiene 787 cursos y el desplegable de siempre
// no deja escribir, asi que encontrar el «Máster Profesional en Neuropsicología
// y Logopedia Clínica» era bajar por la lista a ojo. Con esa lista, el curso
// parecia no existir.
//
// Se busca sin acentos y por trozos sueltos: escribir «neuro logo» encuentra
// «Neuropsicología y Logopedia», que es como la gente recuerda los titulos —por
// dos palabras, no por el nombre exacto ni por el orden—.

// `nota`, si viene, va a la derecha en vez del precio y también se busca en ella: es
// el campus de cada curso en «Añadir formación» (#223), «ISEIE · 1200,00 €».
export interface CursoElegible { id: number; nombre: string; precio?: string | number | null; nota?: string }

const aLaDerecha = (c: CursoElegible) => (c.nota != null ? c.nota : c.precio != null ? euros(c.precio) : '');

const sinAcentos = (s: string) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const euros = (n: string | number | undefined) =>
  n == null ? '' : Number(n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as unknown as boolean }) + ' €';

export default function BuscadorCurso({
  cursos, valor, onElegir, excluir = [], placeholder = 'Escribe para buscar un curso…', autoFocus = false, id,
}: {
  cursos: CursoElegible[];
  valor: number | null;
  onElegir: (id: number | null) => void;
  excluir?: number[];
  placeholder?: string;
  autoFocus?: boolean;
  /** El `id` del campo de texto: lo enlaza con su etiqueta (Field, #106). */
  id?: string;
}) {
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [resaltado, setResaltado] = useState(0);
  const caja = useRef<HTMLDivElement>(null);

  const elegido = useMemo(() => cursos.find((c) => c.id === valor) || null, [cursos, valor]);

  // Cerrar al pulsar fuera: si no, la lista se queda abierta encima del resto
  // del formulario y tapa lo siguiente que hay que rellenar.
  useEffect(() => {
    function fuera(e: MouseEvent) {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false);
    }
    document.addEventListener('mousedown', fuera);
    return () => document.removeEventListener('mousedown', fuera);
  }, []);

  // La busqueda, suelta de la lista: se usa dos veces --sobre lo disponible y
  // sobre lo excluido-- y repetirla era como se colaba la diferencia.
  const casa = useMemo(() => {
    const t = sinAcentos(texto).trim();
    const trozos = t ? t.split(/\s+/) : [];
    return (c: { nombre: string; nota?: string }) => {
      if (!trozos.length) return true;
      const n = sinAcentos(`${c.nombre} ${c.nota ?? ''}`);
      return trozos.every((p) => n.includes(p));
    };
  }, [texto]);

  const resultados = useMemo(
    () => cursos.filter((c) => !excluir.includes(c.id)).filter(casa).slice(0, 60),
    [cursos, excluir, casa],
  );

  // Lo que casa pero esta fuera: si no queda nada que enseñar, el problema no
  // es el nombre --es que ya lo tiene--. Decir «ningun curso con ese nombre»
  // mientras la tabla lo esta enseñando manda a probar sinonimos de algo que
  // esta ahi. Diego, 14/09, con un curso desactivado de Tatiana delante.
  const excluidoQueCasa = useMemo(
    () => (resultados.length ? null : cursos.filter((c) => excluir.includes(c.id)).find(casa) || null),
    [cursos, excluir, casa, resultados.length],
  );

  useEffect(() => { setResaltado(0); }, [texto]);

  function elegir(id: number) {
    onElegir(id);
    setTexto('');
    setAbierto(false);
  }

  if (elegido) {
    return (
      <div className="flex items-center gap-2 h-9 px-3 rounded-md border border-border bg-background text-sm">
        <span className="flex-1 truncate">{elegido.nombre}</span>
        {aLaDerecha(elegido) && (
          <span className="text-xs text-muted-foreground tabular-nums shrink-0">{aLaDerecha(elegido)}</span>
        )}
        <button type="button" onClick={() => onElegir(null)} aria-label="Quitar"
          className="text-muted-foreground hover:text-foreground shrink-0">
          <X size={14} weight="bold" />
        </button>
      </div>
    );
  }

  return (
    <div ref={caja} className="relative">
      <div className="flex items-center gap-2 h-9 px-2.5 rounded-md border border-border bg-background">
        <MagnifyingGlass size={14} className="text-muted-foreground shrink-0" />
        <input
          id={id}
          autoComplete="off"
          value={texto}
          autoFocus={autoFocus}
          onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
          onFocus={() => setAbierto(true)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setResaltado((r) => Math.min(r + 1, resultados.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setResaltado((r) => Math.max(r - 1, 0)); }
            else if (e.key === 'Enter' && resultados[resaltado]) { e.preventDefault(); elegir(resultados[resaltado].id); }
            // Con la lista abierta, Escape la cierra a ella y no llega a la
            // ventana: si no, cerraba «Añadir formación» entera (#106).
            else if (e.key === 'Escape' && abierto) { e.stopPropagation(); setAbierto(false); }
          }}
          placeholder={placeholder}
          className="flex-1 bg-transparent text-sm outline-none min-w-0"
        />
        {texto && (
          <button type="button" onClick={() => setTexto('')} aria-label="Limpiar"
            className="text-muted-foreground hover:text-foreground shrink-0">
            <X size={13} weight="bold" />
          </button>
        )}
      </div>

      {abierto && (
        <div className="absolute z-50 mt-1 w-full max-h-60 overflow-y-auto bg-card border border-border rounded-md shadow-lg">
          {resultados.length === 0 ? (
            <p className="px-3 py-2.5 text-xs text-muted-foreground">
              {excluidoQueCasa
                ? `«${excluidoQueCasa.nombre}» ya la tiene asignada. Si sale como desactivada, reactívala desde su tabla en vez de añadirla otra vez.`
                : `Ningún curso con «${texto}». Prueba con una palabra suelta.`}
            </p>
          ) : (
            <>
              {resultados.map((c, i) => (
                <button key={c.id} type="button" onMouseEnter={() => setResaltado(i)} onClick={() => elegir(c.id)}
                  className={`w-full text-left px-3 py-2 flex items-center gap-2 text-sm ${
                    i === resaltado ? 'bg-primary/10' : 'hover:bg-muted/50'
                  }`}>
                  <span className="flex-1 truncate">{c.nombre}</span>
                  {aLaDerecha(c) && (
                    <span className="text-xs text-muted-foreground tabular-nums shrink-0">{aLaDerecha(c)}</span>
                  )}
                </button>
              ))}
              {/* Se enseñan los 60 primeros: con 787 cursos, pintarlos todos va
                  lento y nadie baja hasta el final — se afina escribiendo. */}
              {resultados.length === 60 && (
                <p className="px-3 py-1.5 text-xs text-muted-foreground border-t border-border">
                  Hay más. Escribe otra palabra para afinar.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
