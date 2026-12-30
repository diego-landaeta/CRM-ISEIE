/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        // Inter, la misma que el body. Antes decia 'Plus Jakarta Sans', que no
        // se descargaba en ninguna parte: `font-sans` caia a la del sistema.
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        // Codigos: factura, NIF, identificadores, claves.
        mono: ['IBM Plex Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'monospace'],
      },
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
          // Pareja suave para etiquetas y avisos: bg-destructive-soft +
          // text-destructive-soft-foreground. Correcta en claro y en oscuro
          // sin escribir la variante dark: en cada sitio.
          soft: 'hsl(var(--destructive-soft))',
          'soft-foreground': 'hsl(var(--destructive-soft-foreground))',
        },
        success: {
          DEFAULT: 'hsl(var(--success))',
          foreground: 'hsl(var(--success-foreground))',
          soft: 'hsl(var(--success-soft))',
          'soft-foreground': 'hsl(var(--success-soft-foreground))',
        },
        warning: {
          DEFAULT: 'hsl(var(--warning))',
          foreground: 'hsl(var(--warning-foreground))',
          soft: 'hsl(var(--warning-soft))',
          'soft-foreground': 'hsl(var(--warning-soft-foreground))',
        },
        info: {
          DEFAULT: 'hsl(var(--info))',
          foreground: 'hsl(var(--info-foreground))',
          soft: 'hsl(var(--info-soft))',
          'soft-foreground': 'hsl(var(--info-soft-foreground))',
        },
        // El índigo del tema (#199: «Datos validados» en Matrículas). Se usa
        // como bg-indigo-soft / text-indigo-soft-foreground, nunca con número.
        indigo: {
          DEFAULT: 'hsl(var(--indigo))',
          foreground: 'hsl(var(--indigo-foreground))',
          soft: 'hsl(var(--indigo-soft))',
          'soft-foreground': 'hsl(var(--indigo-soft-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        // El gris de las etiquetas («Teléfono», «hace 2 días»): un punto por debajo del secundario.
        tenue: 'hsl(var(--tenue))',
        lienzo: 'hsl(var(--lienzo))',
        seleccion: 'hsl(var(--seleccion))',
        lateral: 'hsl(var(--lateral))',
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
      },
      // Dos tokens que se usan también como LETRA y como letra no se leían
      // (#32, medido con la fórmula de contraste WCAG; el mínimo es 4,5:1):
      // - warning es un fondo pensado para texto oscuro encima: como letra
      //   daba 2,0:1 en claro. Como letra usa el ámbar de los avisos suaves.
      // - destructive como letra daba 4,2:1 en oscuro (3,7:1 en una tarjeta).
      // Solo cambia `text-…`: bg-, border- y ring- siguen con el color de antes.
      textColor: {
        warning: { DEFAULT: 'hsl(var(--warning-soft-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive-text))' },
        // El azul de la acción como letra (enlaces): en oscuro, más claro (#1030).
        primary: { DEFAULT: 'hsl(var(--primary-text))' },
      },
      borderRadius: {
        '2xl': 'calc(var(--radius) + 4px)',
        xl: 'calc(var(--radius) + 2px)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },

      // UNA SOLA ESCALA DE LETRA (rediseño): cinco tamaños en todo el CRM. Había
      // veintitrés, y dos textos del mismo papel salían distintos en pantallas vecinas.
      // La jerarquía la dan el peso y el gris, no más tamaños.
      //
      //   11 px  text-[11px]  contadores y píldoras
      //   12 px  text-xs      lo que acompaña: ayudas, fechas, pies
      //   13 px  text-sm      el texto: filas, botones, campos, pestañas
      //   15 px  text-base    títulos de pantalla y de diálogo
      //   20 px  text-xl      las cifras
      //
      // Los nombres mayores (`lg`, `2xl`…) caen en el de su papel: así una pantalla
      // escrita con ellos no se sale de la escala.
      fontSize: {
        xs: ['0.75rem', { lineHeight: '1rem' }],
        sm: ['0.8125rem', { lineHeight: '1.25rem' }],
        base: ['0.9375rem', { lineHeight: '1.375rem' }],
        lg: ['0.9375rem', { lineHeight: '1.375rem' }],
        xl: ['1.25rem', { lineHeight: '1.75rem' }],
        '2xl': ['1.25rem', { lineHeight: '1.75rem' }],
        '3xl': ['1.25rem', { lineHeight: '1.75rem' }],
        '4xl': ['1.25rem', { lineHeight: '1.75rem' }],
        // Los nombres por papel, en la misma escala.
        titulo: ['0.9375rem', { lineHeight: '1.375rem', fontWeight: '600' }],
        seccion: ['0.8125rem', { lineHeight: '1.25rem', fontWeight: '600' }],
        normal: ['0.8125rem', { lineHeight: '1.25rem' }],
        secundario: ['0.75rem', { lineHeight: '1rem' }],
        tabla: ['0.75rem', { lineHeight: '1rem', fontWeight: '500' }],
        cifra: ['1.25rem', { lineHeight: '1.75rem', fontWeight: '600' }],
      },

      // El ritmo de la pantalla (#32).
      //
      // Medido antes de decidir, igual que los radios. Una tarjeta se rellenaba
      // de OCHO maneras distintas —p-4 (110 veces), p-5 (70), p-3 (42), p-6
      // (39), p-8, p-2, p-7, p-12—, y para separar bloques no había ni un valor
      // dominante: space-y-5 (66), space-y-3 (54), space-y-2 (46), space-y-6
      // (31), space-y-4 (31). Esa es la razón de que dos pantallas del mismo CRM
      // no parezcan del mismo CRM aunque los colores ya sean los mismos.
      //
      // Tres nombres, uno por papel. No se elige un número: se elige qué es.
      //
      //   space-y-bloque   entre los bloques de una pantalla
      //   p-tarjeta        relleno de una tarjeta      (lo pone <Card>)
      //   gap-fila         entre controles de una fila
      //
      // La escala numérica de Tailwind sigue estando para los casos sueltos;
      // esto es para las tres decisiones que se repiten en las 82 pantallas.
      spacing: {
        bloque: '1.5rem',   // 24px
        tarjeta: '1rem',    // 16px
        fila: '0.5rem',     // 8px
      },

      // Solo hay TRES profundidades, y cada una dice a qué distancia está la
      // pieza del papel. Había cinco sombras distintas repartidas —`lg`, `xl`,
      // `2xl` y dos copias literales— para dos cosas.
      //
      //   shadow-sm       la tarjeta: está en la página, no encima  (Tailwind)
      //   shadow-popover  un menú o un aviso: flota un poco
      //   shadow-dialog   un diálogo: tapa la pantalla
      //
      // La regla de la maqueta —«tarjetas planas, no cajas flotando»— es sobre
      // la primera. Un diálogo SÍ debe despegarse: la sombra es lo que lo separa
      // de lo que hay debajo.
      boxShadow: {
        popover: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
        dialog: '0 20px 25px -5px rgb(0 0 0 / 0.1), 0 8px 10px -6px rgb(0 0 0 / 0.1)',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};
