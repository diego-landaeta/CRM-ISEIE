# Reglas del diseño del CRM

> Rediseño de CRM-ISEIE (#1030, PR #1141), gemelo del de diego-landaeta/CRM#1441. Desde el 17/12/2026. Las mismas reglas en los dos CRM.
>
> **El listón:** que quien lo abra diga «qué buen CRM, quiero otro solo por lo bonito que está».
> **El orden:** cada cosa está donde estaba en la pantalla anterior. Nadie tiene que buscarla.

## Resumen

| # | Regla | En una frase | Se mide |
| --- | --- | --- | --- |
| 1 | Piezas, no clases | Todo se monta con las piezas comunes | Medidor |
| 2 | El orden de la pantalla | Cabecera, pestañas, cifras, filtros, contenido y paginación | A ojo |
| 3 | Un solo azul | Un botón principal por pantalla o diálogo | A ojo |
| 4 | Color con significado | Rojo vencido, ámbar aviso, verde cobrado; nada más | Medidor |
| 5 | Espaciado | 4 · 8 · 12 · 16 · 24 · 32, cada uno con su papel | Medidor |
| 6 | Tablas | Nombre, estado, fechas e importes, en ese orden | A ojo |
| 7 | Diálogos | Abajo «Cancelar» y la acción; en el móvil suben desde abajo | A ojo |
| 8 | Cinco estados | Cargando, vacío, sin resultados, error y lleno | A ojo |
| 9 | Textos | Verbo en los botones, «…», sin relleno | Medidor |
| 10 | Iconos | Un grosor y tres tamaños | A ojo |
| 11 | Sin aire de IA | El protagonista de cada pantalla manda; nada de adornos | Medidor y a ojo |

**Medidor:** `node scripts/reglas-diseno.cjs [base=origin/staging] [--detalle]`, desde la raíz del repo. Cuenta lo que rompe las reglas en los ficheros de pantalla que cambia la rama.

---

## 1. Piezas, no clases

**La regla.** Una pantalla se monta con las piezas de `shared/components/ui` y nunca con clases escritas a mano:

| Para | Pieza |
| --- | --- |
| Superficie | `Card` |
| Tabla | `Tabla`, `Th`, `Td`, `Fila` |
| Botón | `Button` |
| Filtros | `BarraFiltros`, `Chip` |
| Cifras | `FranjaCifras`, `Cifra` |
| Pestañas | `Pestanas` (dentro) o `SubNav` (cambian de ruta) |
| Formulario | `Field`, `FilaCampos` |
| Vacío | `EmptyState` |
| Más acciones | `MenuAcciones` («⋮») |

**Por qué.** Las medidas de dentro (alto, letra, esquinas) se deciden una vez en la pieza. Si cada pantalla las pone a mano, la 40 acaba sin parecerse a la 3.

**Si falta una pieza,** se crea la pieza. No se resuelve en la pantalla.

## 2. El orden de la pantalla

**La regla.** De arriba abajo, siempre igual:

1. **Cabecera** (`PageHeader`, en la barra). Lleva el título y, si hace falta, una línea que diga qué se ve. A la derecha, en este orden: «Ver recorrido», las acciones secundarias y, la última, la principal. Lo que no cabe va en «⋮».
2. **Pestañas**, si las hay.
3. **Cifras** (`FranjaCifras`): de borde a borde, como mucho cuatro.
4. **Filtros** (`BarraFiltros`), en una fila. Primero el buscador, luego los desplegables más usados, y a la derecha limpiar, actualizar y exportar. Si un filtro cabe, se ve.
5. **Contenido**, en secciones (`Seccion`): el título a la izquierda y su acción a la derecha.
6. **Paginación**: el total a la izquierda y las páginas a la derecha.

**En el móvil** el orden es el mismo. La acción principal queda como icono en la cabecera.

## 3. Un solo azul

**La regla.** Un botón azul por pantalla, y otro por diálogo: el de lo que más se hace allí. El resto lleva borde o es discreto. Un enlace va sin fondo y no compite.

**Ejemplo.** En Hoy, «Crear» es azul y «Cobrar» lleva borde.

## 4. Color con significado

**La regla.**

| Color | Solo para |
| --- | --- |
| Rojo | Lo vencido o lo que se ha roto |
| Ámbar | Lo que avisa |
| Verde | Lo cobrado o hecho |
| Azul | La acción principal y lo elegido |

Nunca se usa color para adornar ni para separar. Siempre con los tokens (`text-destructive`, `text-success`…) y no con colores sueltos (`text-red-500`). Se mira en claro y en oscuro, los dos.

## 5. Espaciado: ni tan grande ni tan pequeño

**La regla.**

| Medida | Papel |
| --- | --- |
| 4 px | Un icono y su texto |
| 8 px (`fila`) | Entre controles de una fila y en listas densas |
| 12 px | Dentro de un grupo (etiqueta y campo, título y contenido) |
| 16 px (`tarjeta`) | Relleno de tarjeta y borde de página en el móvil |
| 24 px (`bloque`) | Entre bloques y borde de página en el PC |
| 32 px o más | Entre zonas de verdad distintas |

6 y 10 px solo valen dentro de un control (botón, etiqueta, chip). Nunca 20 px ni medidas impares (14, 28, 36…).

**A ojo.** El mismo tipo de hueco mide lo mismo en todas partes. Nada va pegado al borde ni hay bloques flotando con aire de más.

## 6. Tablas

**La regla.** Las columnas van en este orden:

1. Quién o qué: el nombre, que es lo que abre la ficha.
2. El estado.
3. Las fechas.
4. Los importes, a la derecha y con cifras de ancho fijo.
5. «⋮» con las acciones de la fila.

Los nombres de columna van sin mayúsculas.

## 7. Diálogos

**La regla.**

- **Arriba,** el título: lo que se va a hacer, en infinitivo o como pregunta. Debajo, una línea que lo explique si hace falta.
- **En medio,** los campos.
- **Abajo a la derecha,** «Cancelar» y después la acción, en azul. Si la acción borra, en rojo.
- **En el móvil** sube desde abajo, a todo lo ancho, con los botones a mano del pulgar.

## 8. Cinco estados

**La regla.** Cada lista tiene los cinco:

| Estado | Cómo se ve |
| --- | --- |
| Cargando | Esqueleto con la forma de lo que viene, no un spinner suelto |
| Vacío | `EmptyState`: qué falta y el botón para crearlo |
| Sin resultados | «Nada coincide…» y «Limpiar filtros» |
| Error | Qué ha fallado y «Reintentar» |
| Lleno | La lista |

## 9. Textos

**La regla.**

- Español neutro y frases cortas.
- Los botones llevan verbo: «Crear venta», no «Nueva».
- «…» y no «...».
- Mayúscula solo al principio.
- Sin relleno («Gestiona tus…»), sin nombres de personas y sin marcas de herramientas.

## 10. Iconos

**La regla.** Phosphor, con un solo grosor.

| Tamaño | Dónde |
| --- | --- |
| 16 px | Botones y filas |
| 20 px | Barra de abajo del móvil |
| 24 px | Pie del menú lateral |

Un icono acompaña a un texto. Solo puede ir solo si lleva `aria-label`.

## 11. Sin aire de IA: protagonismo a lo que importa

**La regla.** Cada pantalla tiene un protagonista: lo que la gestora vino a hacer allí. Es lo más
grande, lo primero que se lee y lo único con fuerza. Todo lo demás se calla: gris, más pequeño y
sin caja.

| Pantalla | Protagonista | Lo que se calla |
| --- | --- | --- |
| Hoy | Lo que toca hacer ahora, empezando por lo vencido | Cifras del día, podio, saludos |
| Prospectos | La lista: el nombre y el siguiente paso | Cifras de arriba, filtros que no se usan |
| Ficha | La persona, lo pendiente y «Cobrar» | Datos de alta, historial antiguo |
| Clientes | A quién hay que cobrar o atender | Totales, accesos a otras pantallas |
| Por cobrar e Impagos | Lo vencido: quién, cuánto y desde cuándo | Lo que vence más adelante |
| Tareas | Lo que es mío y vence antes | Columnas vacías, tareas de otros |
| WhatsApp | La conversación abierta | Lista de chats, ajustes |

**Lo que delata a la IA (fuera):**

- Degradados, desenfoques de cristal, brillos y sombras grandes.
- Chispas ✨ e iconos de varita fuera de las pantallas de IA, y emojis en la interfaz. Los iconos van siempre en Phosphor.
- Etiquetas en MAYÚSCULAS espaciadas encima de cada dato.
- Un icono en un cuadrado de color delante de cada título.
- Todo metido en tarjetas iguales, en rejilla, con el mismo peso.
- Subtítulos de plantilla («Explora y gestiona tus…», «Aquí podrás…»). Si el subtítulo no dice algo que el título no diga, se quita.
- Animaciones que laten (`animate-pulse`) fuera de un esqueleto de carga.
- Frases que celebran o venden («¡Genial!», «potente», «inteligente»).

**A ojo.** Tapa el título y pregunta qué es lo primero que se ve. Si no es el protagonista, sobra
algo. Una pantalla buena se parece a una buena hoja de cálculo o a un buen periódico: la
información manda y el diseño no se nota.

---

## Dónde estamos

Punto de partida medido el 17/12/2026 en la rama del rediseño, en ficheros de pantalla. Se actualiza al cerrar cada pasada de revisión: cada una baja las cifras, y la última termina en cero.

| Regla rota | 360 | ISEIE |
| --- | --- | --- |
| Esquinas sueltas (regla 1) | 270 | 172 |
| Espaciado fuera de escala (regla 5) | 127 | 79 |
| Tarjeta hecha a mano (regla 1) | 93 | 72 |
| Color suelto (regla 4) | 14 | 137 |
| Tabla hecha a mano (regla 1) | 11 | 9 |
| Botón hecho a mano (regla 1) | 11 | 10 |
| Cifra con la pieza vieja `KpiCard` (regla 1) | 4 | 8 |
| «...» en un texto (regla 9) | 15 | 2 |
| Chispas fuera de IA (regla 11) | 9 | 5 |
| Sombra grande (regla 11) | 7 | 6 |
| Emoji en la interfaz (regla 11) | 7 | 3 |
| Desenfoque de cristal (regla 11) | 6 | 4 |
| MAYÚSCULAS espaciadas (regla 11) | 5 | 7 |
| Degradado (regla 11) | 0 | 1 |

