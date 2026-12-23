import { useState, type ReactNode } from 'react';
import { Question, ArrowSquareOut } from '@phosphor-icons/react';

/**
 * El paso a paso de una tarjeta de configuración (#893): qué es, de dónde se
 * saca cada dato (con la ruta de menús de la otra web), qué pasa al guardarlo
 * y cómo saber que funciona.
 *
 * Plegado con un botón «Cómo se rellena, paso a paso». Sale abierto la primera
 * vez si la tarjeta aún no está configurada (`abiertoAlEmpezar`), que es
 * cuando hace falta. En el móvil sale siempre plegado: abierto llenaba la pantalla
 * entera y los campos quedaban debajo, sin verse.
 */
export default function PasoAPaso({
  que, pasos, alGuardar, comprobar, abiertoAlEmpezar = false, etiqueta = 'Cómo se rellena, paso a paso', id,
}: {
  /** Qué es, en una o dos frases. */
  que: ReactNode;
  /** Los pasos, en orden. Cada uno dice dónde se saca el dato. */
  pasos: ReactNode[];
  /** Qué pasa al guardarlo. */
  alGuardar?: ReactNode;
  /** Cómo saber que funciona. */
  comprobar?: ReactNode;
  abiertoAlEmpezar?: boolean;
  etiqueta?: string;
  /** Para las pruebas y para «Ver recorrido». */
  id?: string;
}) {
  const [abierto, setAbierto] = useState<boolean | null>(null);
  const [enMovil] = useState(() => window.innerWidth < 640);
  const visible = abierto ?? (abiertoAlEmpezar && !enMovil);
  return (
    <div data-paso-a-paso={id}>
      <button type="button" onClick={() => setAbierto(!visible)} aria-expanded={visible}
        className="inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
        <Question size={12} weight="bold" /> {visible ? 'Ocultar los pasos' : etiqueta}
      </button>
      {visible && (
        <div className="mt-3 max-w-3xl text-xs space-y-2.5">
          <div>
            <p className="font-semibold text-foreground">Qué es</p>
            <div className="text-muted-foreground">{que}</div>
          </div>
          <div>
            <p className="font-semibold text-foreground">Paso a paso</p>
            <ol className="list-decimal list-inside space-y-1.5 pl-1 text-muted-foreground">
              {pasos.map((p, i) => <li key={i}>{p}</li>)}
            </ol>
          </div>
          {alGuardar && (
            <div>
              <p className="font-semibold text-foreground">Al guardar</p>
              <div className="text-muted-foreground">{alGuardar}</div>
            </div>
          )}
          {comprobar && (
            <div>
              <p className="font-semibold text-foreground">Cómo saber que funciona</p>
              <div className="text-muted-foreground">{comprobar}</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Un enlace a la otra web, en pestaña nueva. */
export function EnlaceFuera({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="text-primary inline-flex items-center gap-0.5 hover:underline">
      {children} <ArrowSquareOut size={10} weight="bold" />
    </a>
  );
}

/** Una ruta de menús: «Ajustes › Avanzado › REST API». */
export function Ruta({ children }: { children: ReactNode }) {
  return <strong className="text-foreground">{children}</strong>;
}

