import type { HTMLAttributes } from 'react';

export type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'exito' | 'aviso' | 'outline';

export interface BadgeProps extends HTMLAttributes<HTMLDivElement> {
  variant?: BadgeVariant;
}

export declare function Badge(props: BadgeProps): JSX.Element;
