// Helpers de formato y avatar para LeadsPage. Extraídos de la página
// para facilitar su test unitario y aliviar el archivo principal.
import type { Lead } from '@/shared/types';
import type { ExportColumn } from '@/shared/lib/export';
import { nombreDelPais } from '@/shared/lib/paises';
import { soloFecha, diasHasta } from '@/shared/lib/fechas';

const AVATAR_COLORS: ReadonlyArray<string> = [
  'bg-destructive-soft text-destructive-soft-foreground',
  'bg-info-soft text-info-soft-foreground',
  'bg-success-soft text-success-soft-foreground',
  'bg-warning-soft text-warning-soft-foreground',
  'bg-indigo-soft text-indigo-soft-foreground',
  'bg-success-soft text-success-soft-foreground',
  'bg-pink-100 text-pink-700',
  'bg-indigo-soft text-indigo-soft-foreground',
];

// Una sola forma de sacar las iniciales en todo el CRM: la de shared/lib/ui (QA, 07/12).
export { getInitials } from '@/shared/lib/ui';

export function getAvatarColor(id: number): string {
  return AVATAR_COLORS[id % AVATAR_COLORS.length];
}

// Alias compatible con la version anterior de ISEIE (algunos componentes
// importan `avatarColor`; ISEIH usa `getAvatarColor`). Mantenemos ambos.
export function avatarColor(id: number | string | null | undefined): string {
  const n = typeof id === 'number' ? id : Number(id);
  return AVATAR_COLORS[(Number.isFinite(n) ? n : 0) % AVATAR_COLORS.length];
}

export function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '--';
  // Strings 'YYYY-MM-DD' se interpretan como local para evitar desfase TZ (-1 día).
  const m = typeof dateStr === 'string' ? dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '--';
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

// Fecha REAL (no relativa). En "Último contacto" el equipo necesita ver el día
// exacto en que se registró el contacto, no "hoy"/"hace 3d".
export function formatFecha(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const m = typeof dateStr === 'string' ? dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  const d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: '2-digit' });
}

export function formatRelative(
  dateStr: string | null | undefined,
  { future = false }: { future?: boolean } = {},
): string | null {
  // Por DÍAS enteros (15/10): con las horas redondeadas, un recordatorio de
  // mañana salía «hoy» a partir del mediodía. Como MultiCRM (shared/lib/fechas).
  const d = soloFecha(dateStr);
  if (!d) return null;
  const hasta = diasHasta(dateStr) ?? 0;
  const diffDays = future ? hasta : -hasta;
  if (diffDays < 0) return future ? `hace ${-diffDays}d` : null;
  if (diffDays === 0) return 'hoy';
  if (diffDays === 1) return future ? 'mañana' : 'ayer';
  if (diffDays < 7) return future ? `en ${diffDays}d` : `hace ${diffDays}d`;
  if (diffDays < 30) return future ? `en ${Math.round(diffDays / 7)} sem` : `hace ${Math.round(diffDays / 7)} sem`;
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

export function cleanPhone(phone: string | null | undefined): string {
  return (phone || '').replace(/[^\d]/g, '');
}

const STATUS_LABELS_ES: Record<string, string> = {
  nuevo: 'Nuevo',
  por_contactar: 'Por contactar',
  contactado: 'Contactado',
  en_seguimiento: 'En seguimiento',
  convertido: 'Convertido',
  no_interesado: 'No interesado',
  proxima_convocatoria: 'Próxima convocatoria',
};

// Columnas para el export universal (CRM-196). Usado por ExportDialog.
export function getLeadExportColumns(): ExportColumn<Lead>[] {
  return [
    { key: 'proyecto', label: 'Proyecto', type: 'string', value: (l) => l.proyecto_nombre || '', width: 18 },
    // País de entrada (#221): el del subdominio por el que entró.
    { key: 'pais_entrada', label: 'País de entrada', type: 'string', value: (l) => nombreDelPais(l.pais_origen), width: 14 },
    { key: 'nombre', label: 'Nombre', type: 'string', value: (l) => l.nombre || '', width: 24 },
    { key: 'email', label: 'Email', type: 'string', value: (l) => l.email || '', width: 28 },
    { key: 'telefono', label: 'Teléfono', type: 'string', value: (l) => l.telefono || '', width: 16 },
    { key: 'estado', label: 'Estado', type: 'string', value: (l) => STATUS_LABELS_ES[l.estado] || l.estado || '' },
    { key: 'canal', label: 'Canal', type: 'string', value: (l) => l.canal || l.canal_detectado || '' },
    { key: 'origen', label: 'Origen', type: 'string', value: (l) => l.origen || '' },
    { key: 'responsable', label: 'Responsable', type: 'string', value: (l) => l.responsable_nombre || '' },
    { key: 'producto_interes', label: 'Producto interés', type: 'string', value: (l) => l.producto_interes || '' },
    { key: 'pais', label: 'País', type: 'string', value: (l) => l.pais || '' },
    { key: 'notas', label: 'Notas', type: 'string', value: (l) => l.notas || '' },
    { key: 'created_at', label: 'Creado', type: 'date', value: (l) => l.created_at || null },
    { key: 'last_interaction_at', label: 'Último contacto', type: 'date', value: (l) => l.last_interaction_at || null },
    { key: 'next_reminder_at', label: 'Próximo recordatorio', type: 'date', value: (l) => l.next_reminder_at || null },
  ];
}

export function exportLeadsCSV(leads: Lead[], filename: string): void {
  const rows = [
    ['Nombre', 'Email', 'Teléfono', 'Estado', 'Canal', 'Responsable', 'Producto interés', 'Notas', 'Creado', 'Último contacto', 'Próximo recordatorio'],
    ...leads.map((l) => [
      l.nombre || '',
      l.email || '',
      l.telefono || '',
      STATUS_LABELS_ES[l.estado] || l.estado || '',
      l.canal || '',
      l.responsable_nombre || '',
      l.producto_interes || '',
      l.notas || '',
      l.created_at ? new Date(l.created_at).toLocaleDateString('es-ES') : '',
      l.last_interaction_at ? new Date(l.last_interaction_at).toLocaleDateString('es-ES') : '',
      l.next_reminder_at ? (soloFecha(l.next_reminder_at)?.toLocaleDateString('es-ES') ?? '') : '',
    ]),
  ];
  const csv = rows.map((r) => r.map((v: unknown) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
