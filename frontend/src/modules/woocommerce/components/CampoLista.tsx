import { useState } from 'react';

interface Props {
  valores: string[];
  alCambiar: (valores: string[]) => void;
  /** 'linea': una por línea, en un cuadro grande. 'coma': separadas por comas, en una línea. */
  separa: 'linea' | 'coma';
  placeholder?: string;
  rows?: number;
  className?: string;
  'aria-label'?: string;
}

const partir = (texto: string, separa: Props['separa']): string[] =>
  texto.split(separa === 'linea' ? /\r?\n/ : ',').map((s) => s.trim()).filter(Boolean);
const juntar = (valores: string[], separa: Props['separa']): string => valores.join(separa === 'linea' ? '\n' : ', ');

/**
 * Una lista que se escribe como texto. Guarda lo tecleado tal cual: rehacerlo desde la lista ya
 * limpia se comía el separador recién escrito y no dejaba empezar el siguiente valor. Si la lista
 * cambia desde fuera (al cargar o al detectar los tipos), manda la de fuera.
 */
export default function CampoLista({ valores, alCambiar, separa, rows = 4, ...resto }: Props) {
  const [texto, setTexto] = useState(juntar(valores, separa));
  const visible = juntar(partir(texto, separa), separa) === juntar(valores, separa) ? texto : juntar(valores, separa);
  const cambia = (nuevo: string): void => { setTexto(nuevo); alCambiar(partir(nuevo, separa)); };
  return separa === 'linea'
    ? <textarea {...resto} rows={rows} value={visible} onChange={(e) => cambia(e.target.value)} />
    : <input {...resto} value={visible} onChange={(e) => cambia(e.target.value)} />;
}
