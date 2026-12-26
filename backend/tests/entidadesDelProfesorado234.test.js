import { describe, it, expect } from 'vitest';
import { htmlToText } from '../src/modules/woocommerce/html-scraper.js';

/**
 * El Profesorado de los productos se guardaba con la entidad dentro (#234): el
 * lector de la web del curso solo conocía cinco, y las numéricas las cambiaba
 * por un espacio. En la ficha del producto se pinta como texto.
 */
describe('el texto que se saca de la web del curso', () => {
  it('trae las letras, no las entidades', () => {
    expect(htmlToText('<p>Luc&iacute;a Mu&ntilde;oz</p><p>M&aacute;ster en Psicolog&iacute;a &amp; Salud</p>'))
      .toBe('Lucía Muñoz Máster en Psicología & Salud');
  });

  it('las numéricas no se pierden', () => {
    expect(htmlToText('Formaci&#243;n &#8211; 2.&#xaa; edici&#xF3;n')).toBe('Formación – 2.ª edición');
  });

  it('sigue quitando etiquetas, guiones de script y espacios de más', () => {
    expect(htmlToText('<style>p{}</style><p>12&nbsp;meses</p>\n\n<script>x()</script><b>Online</b>')).toBe('12 meses Online');
    expect(htmlToText(null)).toBe('');
  });
});
