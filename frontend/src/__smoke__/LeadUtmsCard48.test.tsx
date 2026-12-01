// @vitest-environment jsdom
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import LeadUtmsCard from '@/modules/leads/components/lead-detail/LeadUtmsCard';

// #48: la ficha dice de dónde vino el prospecto, no solo el canal. Quien llega
// de Perplexity sin UTM salía como «ChatGPT IA» con todas las UTM en blanco.

describe('Origen y UTMs en la ficha', () => {
  afterEach(cleanup);

  it('enseña el referrer, el gclid y el clic de Meta cuando los hay', () => {
    render(<LeadUtmsCard utms={{
      canal_detectado: 'chatgpt_ia', referrer: 'https://www.perplexity.ai/',
      gclid: 'Cj0KCQ-prueba', fbc: 'fb.1.1700000000000.IwAR-prueba',
    }} />);
    expect(screen.getByText('Llegó desde (referrer)')).toBeTruthy();
    expect(screen.getByText('https://www.perplexity.ai/')).toBeTruthy();
    expect(screen.getByText('Cj0KCQ-prueba')).toBeTruthy();
    expect(screen.getByText('fb.1.1700000000000.IwAR-prueba')).toBeTruthy();
  });

  it('#1246: enseña el clic de TikTok como texto, sin enlace', () => {
    render(<LeadUtmsCard utms={{ canal_detectado: 'tiktok_ads', ttclid: 'E.C.P.tiktok-prueba' }} />);
    expect(screen.getByText('Clic de TikTok (ttclid)')).toBeTruthy();
    const valor = screen.getByText('E.C.P.tiktok-prueba');
    expect(valor.closest('a')).toBeNull();
  });

  it('sin ellos no pinta esas filas vacías', () => {
    render(<LeadUtmsCard utms={{ utm_source: 'google', canal_detectado: 'organico' }} />);
    expect(screen.queryByText('Llegó desde (referrer)')).toBeNull();
    expect(screen.queryByText(/gclid/)).toBeNull();
    expect(screen.queryByText(/Clic de Meta/)).toBeNull();
    expect(screen.queryByText(/ttclid/)).toBeNull();
  });
});
