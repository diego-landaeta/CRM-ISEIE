import { useState } from 'react';
import { X, Plus } from '@phosphor-icons/react';
import PromptDialog from '@/shared/components/ui/PromptDialog';
import type { WebhookDestination, WebhookFieldMapping, WebhookTarget } from '../lib/types';

const TARGETS_BY_DEST: Record<WebhookDestination, WebhookTarget[]> = {
  lead: [
    { key: 'nombre', label: 'Nombre', required: true },
    { key: 'email', label: 'Email', required: true },
    { key: 'telefono', label: 'Teléfono' },
    { key: 'pais', label: 'País' },
    { key: 'notas', label: 'Notas' },
    { key: 'producto_interes_id', label: 'Producto interés (id)' },
    { key: 'utm_source', label: 'UTM source' },
    { key: 'utm_campaign', label: 'UTM campaign' },
  ],
  matricula: [
    { key: 'dni', label: 'DNI / Identificación', required: true },
    { key: 'titulo', label: 'Título / Programa' },
    { key: 'email', label: 'Email' },
    { key: 'notas', label: 'Notas' },
  ],
};

const MAX_DEPTH = 6;
const MAX_OBJECT_KEYS = 50;
const MAX_ARRAY_ITEMS = 5;

// Devuelve los paths como array para cualquier formato del mapping
function pathsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  if (value && typeof value === 'object' && Array.isArray((value as any).sources)) {
    return (value as any).sources.filter((v: any): v is string => typeof v === 'string');
  }
  return [];
}

// Busca a qué target del CRM se mapeó un path dado (puede estar en string o array)
function findTargetUsing(path: string, mapping: WebhookFieldMapping): string | null {
  for (const [target, value] of Object.entries(mapping)) {
    if (pathsOf(value).includes(path)) return target;
  }
  return null;
}

interface PayloadTreeProps {
  obj: unknown;
  path?: string;
  onSelect: (path: string) => void;
  mapping?: WebhookFieldMapping;
  depth?: number;
}

function PayloadTree({ obj, path = '', onSelect, mapping, depth = 0 }: PayloadTreeProps) {
  if (obj === null || obj === undefined) return <span className="text-muted-foreground italic">null</span>;
  if (typeof obj !== 'object') {
    const usedAs = mapping ? findTargetUsing(path, mapping) : null;
    return (
      <button
        type="button"
        onClick={() => onSelect(path)}
        className={`text-left px-1.5 py-0.5 rounded text-[11px] font-mono hover:bg-primary/10 ${usedAs ? 'bg-success-soft text-success-soft-foreground' : ''}`}
        title={usedAs ? `Mapeado a: ${usedAs}` : 'Pulsa para mapearlo'}
      >
        {String(obj).slice(0, 80)}{usedAs && ` ← ${usedAs}`}
      </button>
    );
  }
  if (depth >= MAX_DEPTH) {
    return <span className="text-xs text-muted-foreground italic">… (profundidad máx)</span>;
  }
  if (Array.isArray(obj)) {
    return (
      <ul className="ml-3 space-y-0.5">
        {obj.slice(0, MAX_ARRAY_ITEMS).map((v, i) => (
          <li key={i} className="text-xs">
            <span className="text-muted-foreground">[{i}]:</span>{' '}
            <PayloadTree obj={v} path={`${path}.${i}`.replace(/^\./, '')} onSelect={onSelect} mapping={mapping} depth={depth + 1} />
          </li>
        ))}
        {obj.length > MAX_ARRAY_ITEMS && <li className="text-xs text-muted-foreground italic">... +{obj.length - MAX_ARRAY_ITEMS} más</li>}
      </ul>
    );
  }
  const entries = Object.entries(obj);
  const visible = entries.slice(0, MAX_OBJECT_KEYS);
  return (
    <ul className="space-y-0.5">
      {visible.map(([k, v]) => {
        const childPath = path ? `${path}.${k}` : k;
        return (
          <li key={k} className="text-xs">
            <span className="font-medium text-foreground">{k}:</span>{' '}
            <PayloadTree obj={v} path={childPath} onSelect={onSelect} mapping={mapping} depth={depth + 1} />
          </li>
        );
      })}
      {entries.length > MAX_OBJECT_KEYS && (
        <li className="text-xs text-muted-foreground italic">... +{entries.length - MAX_OBJECT_KEYS} campos más</li>
      )}
    </ul>
  );
}

interface PayloadMapperProps {
  payload: unknown;
  mapping: WebhookFieldMapping;
  destination?: WebhookDestination;
  onChange: (next: WebhookFieldMapping) => void;
}

export default function PayloadMapper({ payload, mapping, destination = 'lead', onChange }: PayloadMapperProps) {
  const targets = TARGETS_BY_DEST[destination] || TARGETS_BY_DEST.lead;
  const [mapPath, setMapPath] = useState<string | null>(null);

  // Añade un path al target. Si ya tenía un path, convierte a array y suma.
  function addPathToTarget(target: string, path: string): void {
    const existing = mapping[target];
    const existingPaths = pathsOf(existing);

    if (existingPaths.includes(path)) {
      // Ya estaba, no duplicar
      return;
    }

    const newPaths = [...existingPaths, path];
    const next = { ...mapping };
    if (newPaths.length === 1) {
      next[target] = newPaths[0];           // string simple
    } else {
      next[target] = newPaths as any;       // array → backend lo concatena con espacio
    }
    onChange(next);
  }

  // Quita un path concreto del target (no todo el target)
  function removePath(target: string, path: string): void {
    const existingPaths = pathsOf(mapping[target]);
    const remaining = existingPaths.filter(p => p !== path);
    const next = { ...mapping };
    if (remaining.length === 0) {
      delete next[target];
    } else if (remaining.length === 1) {
      next[target] = remaining[0];
    } else {
      next[target] = remaining as any;
    }
    onChange(next);
  }

  // Quita todo el target
  function clearTarget(target: string): void {
    const next = { ...mapping };
    delete next[target];
    onChange(next);
  }

  return (
    <div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="min-w-0">
          <p className="mb-1.5 text-xs text-muted-foreground">Lo que ha llegado: pulsa un valor para mapearlo</p>
          <div className="max-h-80 overflow-auto rounded-md bg-muted/50 p-3">
            <PayloadTree obj={payload} mapping={mapping} onSelect={setMapPath} />
          </div>
        </div>
        <div className="min-w-0">
          <p className="mb-1.5 text-xs text-muted-foreground">
            Campos {destination === 'matricula' ? 'de la solicitud' : 'del prospecto'}. Dos valores en el mismo campo se juntan con un espacio.
          </p>
          <ul className="divide-y divide-border">
            {targets.map((t) => {
              const paths = pathsOf(mapping[t.key]);
              return (
                <li key={t.key} className="flex min-h-9 items-center gap-2 py-1 text-xs">
                  <span className="w-36 shrink-0">
                    {t.label}{t.required && <span className="text-destructive"> *<span className="sr-only"> (obligatorio)</span></span>}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                    {paths.length === 0 && <span className="text-muted-foreground">Sin mapear</span>}
                    {paths.map((p) => (
                      <span key={p} className="inline-flex max-w-full items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-mono">
                        <span className="truncate" title={p}>{p}</span>
                        <button type="button" onClick={() => removePath(t.key, p)} className="shrink-0 text-muted-foreground hover:text-destructive"
                          aria-label={`Quitar ${p}`} title="Quitar este valor">
                          <X size={12} />
                        </button>
                      </span>
                    ))}
                  </div>
                  {paths.length > 1 && (
                    <button type="button" onClick={() => clearTarget(t.key)} aria-label={`Limpiar ${t.label}`}
                      className="shrink-0 text-muted-foreground hover:text-destructive">
                      Quitar todo
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <PromptDialog
        open={!!mapPath}
        title="Asignar a campo del CRM"
        message={mapPath ? (
          <>
            Selecciona a qué campo del CRM va <code className="font-mono text-foreground">{mapPath}</code>.
            <br />
            <span className="text-xs text-muted-foreground">
              Si ya hay un valor en ese campo, este se <strong>añade</strong> y se concatenarán.
            </span>
          </>
        ) : null}
        options={targets.map(t => {
          const existingCount = pathsOf(mapping[t.key]).length;
          const suffix = existingCount > 0 ? ` (${existingCount} ya asignado${existingCount > 1 ? 's' : ''})` : '';
          return { value: t.key, label: t.label + (t.required ? ' *' : '') + suffix };
        })}
        confirmLabel="Asignar"
        onConfirm={(target: string) => {
          if (target && mapPath && targets.find((t) => t.key === target)) addPathToTarget(target, mapPath);
          setMapPath(null);
        }}
        onCancel={() => setMapPath(null)}
      />
    </div>
  );
}
