import type { ReactNode } from 'react';
import PasoAPaso, { EnlaceFuera, Ruta } from '@/shared/components/ui/PasoAPaso';
import type { TipoConector } from '../api/connectors.api';

/**
 * El paso a paso de cada tipo de conector (#893). Antes solo había la ayuda
 * de una línea debajo de cada campo («Empieza por ck_»), que no decía de dónde
 * se saca.
 */

const DESPUES: ReactNode = <>Pulsa <Ruta>Crear</Ruta> (o <Ruta>Guardar</Ruta>). En la lista, pulsa <Ruta>Probar y mapear</Ruta>: el CRM trae una muestra, dices qué dato va a cada campo del CRM y guardas el mapeo. Luego <Ruta>Importar</Ruta>.</>;

const COMPROBAR: ReactNode = <>En <Ruta>Probar y mapear</Ruta> debe salir una muestra con datos de verdad del otro sitio; si sale un error, dice cuál (dirección, clave o permisos). Tras <Ruta>Importar</Ruta>, lo traído aparece en la parte del CRM que elegiste en «Dónde acaba».</>;

const GUARDAR: ReactNode = <>Las claves y contraseñas se guardan cifradas y no se vuelven a enseñar (al editar, déjalas vacías para mantenerlas). Guardar no trae nada todavía: solo deja la conexión lista.</>;

const WOO_CLAVES = [
  <>En el WordPress de la tienda, con un usuario administrador: <Ruta>WooCommerce › Ajustes › Avanzado › API REST › Añadir clave</Ruta>. Descripción «CRM», permisos <Ruta>Lectura</Ruta>, y <Ruta>Generar clave API</Ruta>.</>,
  <>Copia la <Ruta>Consumer key</Ruta> (<code>ck_…</code>) y la <Ruta>Consumer secret</Ruta> (<code>cs_…</code>) en sus campos. La secreta solo se ve en ese momento.</>,
];

const WP_CONTRASENA = <>Si el contenido no es público: en ese WordPress, <Ruta>Usuarios › Perfil › Contraseñas de aplicación</Ruta>, escribe «CRM» y pulsa <Ruta>Añadir nueva contraseña de aplicación</Ruta>. Pon aquí ese usuario y la contraseña generada (con sus espacios).</>;

const GUIAS: Record<TipoConector, { que: ReactNode; pasos: ReactNode[] }> = {
  woocommerce_products: {
    que: <>Trae al catálogo del CRM los productos (cursos) de una tienda WooCommerce. Si es la tienda del propio campus, es más cómodo hacerlo en Catálogo › WooCommerce, que además se mantiene al día sola.</>,
    pasos: [<>En «Dirección de la tienda», la de la web, con <code>https://</code>.</>, ...WOO_CLAVES],
  },
  woocommerce_orders: {
    que: <>Trae los pedidos de una tienda WooCommerce, para tener en el CRM quién compró qué.</>,
    pasos: [<>En «Dirección de la tienda», la de la web, con <code>https://</code>.</>, ...WOO_CLAVES],
  },
  wp_rest: {
    que: <>Trae entradas o páginas de un WordPress (por ejemplo, las fichas de los cursos) por su API, que todos los WordPress tienen.</>,
    pasos: [
      <>En «Dirección del sitio», la de la web, con <code>https://</code>.</>,
      <>En «Ruta», qué se trae: vacío son las entradas (<code>wp/v2/posts</code>); <code>wp/v2/pages</code> las páginas; para un tipo propio, su nombre. Para saberlo, abre <code>https://tusitio.com/wp-json/wp/v2/types</code> en el navegador.</>,
      WP_CONTRASENA,
    ],
  },
  acf: {
    que: <>Como «WordPress (REST)», pero con los campos personalizados de ACF (temario, horas, precio…), que la API normal no da.</>,
    pasos: [
      <>En ese WordPress tiene que estar el plugin <Ruta>ACF to REST API</Ruta> (<Ruta>Plugins › Añadir nuevo</Ruta>); sin él no hay ruta <code>acf/v3</code>.</>,
      <>En «Dirección del sitio», la de la web, con <code>https://</code>. En «Ruta», vacío para las entradas (<code>acf/v3/posts</code>) o el nombre del tipo propio.</>,
      WP_CONTRASENA,
    ],
  },
  custom_api: {
    que: <>Trae datos de cualquier sitio que los dé en JSON por una dirección (un programa propio, una hoja publicada…).</>,
    pasos: [
      <>Pide a quien lleve ese sistema la dirección que devuelve los datos en JSON y, si tiene clave, el token. Ábrela en el navegador: debe salir texto con llaves y corchetes.</>,
      <>«Dirección completa»: esa dirección. «Dónde está la lista»: si el JSON empieza por <code>{'{"data": [ … ]}'}</code>, pon <code>data</code>; si empieza directamente por <code>[</code>, déjalo vacío.</>,
      <>«Token»: solo si la dirección pide clave; se manda como <code>Authorization: Bearer</code>.</>,
    ],
  },
  mcp: {
    que: <>No trae datos: es la dirección para consultar el CRM desde Claude. Se hace mejor en <Ruta>Conexión › MCP</Ruta>, que la crea por persona y con su seguridad.</>,
    pasos: [
      <>Ve a <Ruta>Conexión › MCP</Ruta> y crea ahí la conexión de Claude.</>,
      <>En Claude: <EnlaceFuera href="https://claude.ai/settings/connectors">Ajustes › Conectores</EnlaceFuera> › <Ruta>Agregar conector personalizado</Ruta> y pega la URL que te da el CRM.</>,
    ],
  },
};

export default function GuiaConector({ tipo, nuevo }: { tipo: TipoConector; nuevo: boolean }) {
  const g = GUIAS[tipo];
  if (!g) return null;
  const esMcp = tipo === 'mcp';
  return (
    <PasoAPaso
      id={`conector-${tipo}`}
      abiertoAlEmpezar={nuevo}
      que={g.que}
      pasos={esMcp ? g.pasos : [
        <>«Para quién»: el campus, la empresa o todo el sistema que puede usar este conector; «Nombre», para reconocerlo; «Dónde acaba», a qué parte del CRM van los datos.</>,
        ...g.pasos,
        DESPUES,
      ]}
      alGuardar={esMcp ? undefined : GUARDAR}
      comprobar={esMcp ? undefined : COMPROBAR}
    />
  );
}

/** Para las pruebas: que ningún tipo se quede sin guía. */
export const TIPOS_CON_GUIA = Object.keys(GUIAS) as TipoConector[];

