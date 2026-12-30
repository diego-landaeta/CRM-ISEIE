import { TrendUp, TrendDown } from '@phosphor-icons/react';
import { cn } from '@/shared/lib/utils';
import { CifraFranja } from './FranjaCifras';

/**
 * KpiCard - la cifra de las pantallas de antes del rediseño.
 *
 * Desde la pasada 2 (G1, gemela del 360) pinta por dentro `CifraFranja`, la de
 * Hoy: etiqueta, número y, debajo, la tendencia en su tono. Sin borde, sin caja
 * y sin icono. Se conserva la firma para no tocar las pantallas que la usan.
 *
 * props:
 *  - icon, iconBg, tone: se aceptan y ya no pintan nada
 *  - label: etiqueta superior
 *  - value: valor formateado (string) — alternativo a numericValue + format
 *  - numericValue: número crudo (se formatea con `format` si se pasa)
 *  - format: función (n: number) => string para formatear el valor
 *  - badge: texto de la tendencia (opcional)
 *  - badgeColor: clases de color del texto de la tendencia
 *  - trend: 'up' | 'down'
 */
export default function KpiCard({
  icon: _Icon,
  iconBg: _iconBg = null,
  label,
  value = null,
  numericValue = null,
  format = null,
  badge = null,
  badgeColor = 'text-success',
  trend = 'up',
  className = '',
  tone: _tone = null,
}) {
  const TrendIcon = trend === 'up' ? TrendUp : TrendDown;
  const showBadge = badge && badge !== '--';
  const displayValue = value !== null
    ? value
    : numericValue !== null
      ? (format ? format(numericValue) : String(numericValue))
      : '';
  return (
    <CifraFranja
      className={className}
      titulo={label}
      cifra={displayValue}
      detalle={showBadge ? (
        // Solo el color del texto, sin píldora de fondo.
        <span className={cn('inline-flex items-center gap-1 font-medium', badgeColor, 'bg-transparent dark:bg-transparent')}>
          <TrendIcon size={12} aria-hidden="true" />
          {badge}
        </span>
      ) : undefined}
    />
  );
}
