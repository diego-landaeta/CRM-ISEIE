// Lo que dicen las acciones de Nóminas al terminar o al fallar (#1288).

export interface ResultadoGenerar {
  /** Periodos creados o recalculados. */
  hechos: number;
  /** Los que ya estaban cerrados o pagados: no se tocan. */
  cerrados: number;
  /** De quién no se ha podido generar. */
  fallos: string[];
}

interface Aviso {
  title: string;
  description?: string;
  variant?: 'destructive';
}

export function avisoDeGenerados({ hechos, cerrados, fallos }: ResultadoGenerar): Aviso {
  const yaCerrados = cerrados === 1 ? '1 ya estaba cerrado y no se ha tocado.'
    : cerrados > 1 ? `${cerrados} ya estaban cerrados y no se han tocado.` : '';
  if (fallos.length > 0) {
    return {
      title: hechos > 0 ? 'Faltan periodos por generar' : 'No se han generado los periodos',
      description: [`Sin generar: ${fallos.join(', ')}.`, yaCerrados].filter(Boolean).join(' '),
      variant: 'destructive',
    };
  }
  return {
    title: hechos > 0 ? 'Periodos generados' : 'No había periodos que generar',
    description: yaCerrados || undefined,
  };
}

export function avisoDeFallo(title: string, err: unknown): Aviso {
  const motivo = (err as { data?: { error?: string } } | null)?.data?.error;
  return { title, description: motivo || 'Inténtalo otra vez.', variant: 'destructive' };
}
