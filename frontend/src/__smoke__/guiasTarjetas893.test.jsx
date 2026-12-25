// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';

/**
 * #893 · Las tarjetas que se configuraban sin explicar cómo: cada una con su
 * paso a paso dentro (qué es, de dónde se saca cada dato, qué pasa al guardar
 * y cómo saber que funciona). Gemela de CRM#1279 (PR #1287).
 *
 * Links de pago e Integraciones › Campus (Moodle) quedan fuera: en ISEIE ya
 * tienen su propio tutorial plegable, más detallado que el `PasoAPaso`
 * genérico (ver `modules/accounting/pages/IntegrationsPage.tsx`).
 */

const { default: PasoAPaso } = await import('@/shared/components/ui/PasoAPaso');
const { default: GuiaConector, TIPOS_CON_GUIA } = await import('@/modules/connectors/components/GuiaConector');
const { default: GuiaMake } = await import('@/modules/make-webhooks/components/GuiaMake');
const { TIPOS } = await import('@/modules/connectors/api/connectors.api');

const SRC = path.resolve(__dirname, '..');
const leer = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

afterEach(() => cleanup());

describe('PasoAPaso', () => {
  it('plegado, con el botón; abierto, las cuatro partes', () => {
    render(<PasoAPaso que="Qué es esto" pasos={['Uno', 'Dos']} alGuardar="Se guarda" comprobar="Se prueba" />);
    expect(screen.queryByText('Qué es esto')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Cómo se rellena, paso a paso/ }));
    for (const t of ['Qué es', 'Paso a paso', 'Al guardar', 'Cómo saber que funciona', 'Qué es esto', 'Uno', 'Dos', 'Se guarda', 'Se prueba']) {
      expect(screen.getByText(t)).toBeTruthy();
    }
    expect(screen.getByRole('button', { name: /Ocultar los pasos/ }).getAttribute('aria-expanded')).toBe('true');
  });

  it('sin configurar, sale abierto la primera vez', () => {
    render(<PasoAPaso abiertoAlEmpezar que="Abierto ya" pasos={['Paso']} />);
    expect(screen.getByText('Abierto ya')).toBeTruthy();
  });
});

describe('cada pantalla de la issue lleva su paso a paso, con sus cuatro partes', () => {
  // [qué tarjeta, fichero donde está la guía]
  const GUIAS = [
    ['Clave de Claude y diálogo de clave', 'shared/pages/SettingsPage.jsx'],
    ['Buzones de correo', 'modules/correos/components/BuzonesDialog.tsx'],
    ['Facturación › Configuración', 'modules/invoices/pages/InvoicingConfigPage.tsx'],
    ['WooCommerce', 'modules/woocommerce/pages/WooCommercePage.tsx'],
    ['Webhook de prospectos', 'modules/webhooks/pages/WebhookDetailPage.tsx'],
    ['Make', 'modules/make-webhooks/components/GuiaMake.tsx'],
    ['Conectores', 'modules/connectors/components/GuiaConector.tsx'],
    ['GitHub del tablero', 'modules/tasks/components/GithubConfig.tsx'],
  ];

  it.each(GUIAS)('%s', (_, fichero) => {
    const s = leer(fichero);
    expect(s).toMatch(/<PasoAPaso[\s\S]*?que=/);
    expect(s).toMatch(/pasos=/);
    expect(s).toMatch(/alGuardar=/);
    expect(s).toMatch(/comprobar=/);
  });

  it('la clave de Claude tiene su propia guía en la tarjeta, además del diálogo general', () => {
    const s = leer('shared/pages/SettingsPage.jsx');
    expect((s.match(/<PasoAPaso/g) || []).length).toBeGreaterThanOrEqual(2);
    expect(s).toContain('DE_DONDE');
  });

  it('Make se ve en la lista y en el detalle', () => {
    expect(leer('modules/make-webhooks/pages/MakeWebhooksPage.tsx')).toContain('<GuiaMake');
    expect(leer('modules/make-webhooks/pages/MakeWebhookDetailPage.tsx')).toContain('<GuiaMake');
  });
});

describe('Conectores: cada tipo tiene su guía', () => {
  it('ningún tipo de la lista se queda sin paso a paso', () => {
    expect([...TIPOS_CON_GUIA].sort()).toEqual(TIPOS.map((t) => t.id).sort());
  });

  it.each(TIPOS.map((t) => t.id).filter((t) => t !== 'mcp'))('%s: qué es, pasos, al guardar y cómo probarlo', (tipo) => {
    render(<GuiaConector tipo={tipo} nuevo />);
    expect(screen.getByText('Qué es')).toBeTruthy();
    expect(screen.getByText('Al guardar')).toBeTruthy();
    expect(screen.getByText('Cómo saber que funciona')).toBeTruthy();
    expect(screen.getAllByText(/Probar y mapear/).length).toBeGreaterThan(0);
  });

  it('WooCommerce dice de dónde salen Consumer key y Consumer secret', () => {
    render(<GuiaConector tipo="woocommerce_products" nuevo />);
    expect(screen.getByText(/WooCommerce › Ajustes › Avanzado › API REST › Añadir clave/)).toBeTruthy();
  });

  it('Claude (MCP) manda a Conexión › MCP', () => {
    render(<GuiaConector tipo="mcp" nuevo />);
    expect(screen.getAllByText(/Conexión › MCP/).length).toBeGreaterThan(0);
  });
});

describe('Make', () => {
  it('de Pruebas a Activo, con la URL, el secret y el mapeo', () => {
    render(<GuiaMake abiertoAlEmpezar />);
    expect(screen.getByText(/HTTP › Make a request/)).toBeTruthy();
    expect(screen.getAllByText(/X-Make-Secret/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Activo/).length).toBeGreaterThan(0);
  });
});

