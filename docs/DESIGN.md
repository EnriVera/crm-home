# CRM-HOME: dirección de diseño (v5)

> Documento para Claude Design y para quien implemente `apps/web-v3`. Describe cómo se ve y cómo se comporta la interfaz de **Tareas** y **Tiempo**, con el resto de la app alineado al mismo lenguaje. Acompaña a `docs/PRD-v5.md` (qué hace cada pantalla); este archivo define **cómo se ve**.
>
> **Las reglas visuales (tokens, tipografía, íconos, radios, elevación, paletas y prohibiciones) viven en el `DESIGN.md` de la raíz del repo, sistema visual v2.** Este archivo las aplica a cada pantalla y no las redefine; si algo choca, gana el de la raíz.
>
> Referencias visuales que eligió el dueño del producto:
> - itsaplan (https://github.com/croffasia/itsaplan), en el registro de Linear: monocromo, denso, sin bordes. Licencia AGPL-3.0: solo inspiración, nunca su código.
> - Drawer de tarea en ui-design.studio (https://www.ui-design.studio/post/2121887438289158265): lista agrupada por estado y un panel de tarea que se desliza por encima.
> - Sistema v2 (2026-12-07): Inter, Keyline Icons, acento **verde** solo para la acción primaria, zonas sin bordes (cambios de fondo + sombras suaves), grises OKLCH + 6 paletas elegibles.
> - Prototipo: canvas «CRM-HOME — mejora de diseño» (Tareas en tablero, Clientes en tabla, Ajustes › Apariencia).

---

## 1. Lectura de diseño

**Producto:** herramienta de trabajo diario para una sola persona (freelancer o consultor). La abre a la mañana y la deja abierta todo el día; la usa con teclado.

**Dirección:** app de productividad en el lenguaje de Linear/itsaplan. Grises neutros, jerarquía por peso tipográfico y cambios de fondo en lugar de cajas, alta densidad. El verde aparece solo donde algo está **en marcha o terminado**.

**Dial: ENERGY 1 / RHYTHM 2 / MOTION 1**
- ENERGY 1: calma. Es una herramienta de 8 horas por día, no un sitio de marketing.
- RHYTHM 2: las pantallas comparten el mismo esqueleto, y cada una tiene su protagonista: la lista en Tareas, la línea de tiempo en Tiempo, la grilla en Hoja de horas.
- MOTION 1: hover y transiciones de paneles. Nada se mueve solo, salvo los segundos del timer.

**Una frase:** se siente como una libreta ordenada que además sabe cuánto tiempo le dedicaste a cada cosa.

---

## 2. Principios

1. **El contenido es la interfaz.** Las filas de tareas y los bloques de tiempo ocupan la pantalla; los controles aparecen al pasar el mouse o con el teclado.
2. **Sin bordes.** Se separa con espacio, después con un cambio de fondo (`background` → `zone` → `surface`) y después con una sombra suave. La línea de 1 px (`rule`) es la excepción, no la regla.
3. **El verde significa algo.** Solo los cinco usos del DESIGN.md raíz §1: botón primario, ítem activo del sidebar (texto e ícono), foco, éxito/en marcha (completado, timer corriendo, progreso) y links. Nunca como decoración ni como fondo de secciones.
4. **Una acción primaria por pantalla.** Va arriba a la derecha y es el único botón verde sólido visible.
5. **Todo tiene atajo y el atajo se ve.** Los menús y tooltips muestran la tecla a la derecha, en gris (`S`, `⌘K`).
6. **Los números se alinean.** Duraciones, horas y montos van en `tabular-nums` y alineados a la derecha.

---

## 3. Color

Los valores están en el DESIGN.md raíz §2 y viven en `apps/web-v3/app/assets/css/tokens.css`. Acá solo se nombran los tokens que usa cada pantalla.

### 3.1 Superficies (de atrás hacia adelante)

| Token | Uso en estas pantallas |
| --- | --- |
| `sidebar` | Columna de navegación |
| `background` | Página: lista, tablero, día, hoja de horas |
| `zone` | Columna del tablero, encabezado de grupo, panel lateral de propiedades, fin de semana y horas fuera del día laboral |
| `surface` + `shadow-sm` | Tarjeta del tablero, nota de actividad, bloque de reporte |
| `surface` + `shadow-lg` | Popover, menú, paleta, drawer, modal, barra de acciones masivas |
| `fill` | Chip neutro, chip de filtro, input de búsqueda, kbd |
| `hover` / `selected` | Fila bajo el cursor / fila, pestaña o celda seleccionada |
| `text-primary` / `text-secondary` | Texto principal / metadatos, identificadores, placeholders y atajos |

Tema (Claro, Oscuro, Sistema) y paleta (Neutro + Nord, Catppuccin, Gruvbox, Solarized, Tokyo Night, One) se eligen en Ajustes › Apariencia; ninguna pantalla asume un fondo en particular.

### 3.2 Verde

`primary` (botón), `primary-hover`, `primary-foreground` (label), `primary-text` (verde como texto pequeño, AA), `primary-subtle` (solo la píldora del timer corriendo) y `focus` (anillo de 2 px con 2 px de separación). En claro el relleno del botón es `#15803d`, nunca `#16a34a`.

### 3.3 Estados de tarea (iconos)

SVG propios de 14 px sobre la grilla de Keyline (DESIGN.md raíz §6). **El color lo define la categoría, no el nombre del estado.**

| Categoría | Icono | Color |
| --- | --- | --- |
| backlog | círculo punteado | `text-secondary` |
| unstarted | círculo vacío | `text-secondary` |
| started ("En curso") | círculo con mitad rellena | `warning` |
| started ("En revisión", segundo estado de la categoría) | círculo con ¾ rellenos | `data-blue` |
| completed | círculo relleno con check | `primary-text` |
| canceled | círculo relleno con cruz | `text-secondary` |

"En curso" es ámbar y no verde a propósito: el verde queda para "terminado" y para "el timer corre". Si "en curso" también fuera verde, en un tablero lleno no se distinguiría qué está hecho.

### 3.4 Prioridad

Se muestra con un icono de 14 px: tres barras de altura creciente, con las barras que no aplican en gris tenue.

| Prioridad | Icono | Color |
| --- | --- | --- |
| Sin prioridad | tres puntos horizontales | `text-secondary` |
| Baja | 1 barra activa | `text-secondary` |
| Media | 2 barras activas | `text-secondary` |
| Alta | 3 barras activas | `text-primary` |
| Urgente | cuadrado redondeado con `!` | `data-orange` (fondo) + blanco |

Urgente es la única prioridad con color propio: es la que el usuario tiene que ver de un vistazo.

### 3.5 Colores de dato

Proyectos, clientes, etiquetas, tipos y bloques de tiempo usan los 8 `data-*` (blue, green, pink, cyan, amber, purple, red, gray), con los usos permitidos del DESIGN.md raíz §1:

- En chips y etiquetas, un **punto de 6–8 px** más el texto en color neutro, sobre `fill`; nunca fondo sólido.
- En los bloques de la línea de tiempo, fondo al 16 % con barra izquierda de 2 px al 100 %. Esa barra codifica el proyecto, no es decoración.

### 3.6 Semánticos

| Token | Uso |
| --- | --- |
| `error` (+ `error-fill`) | Validación, borrar, fecha vencida (chip con fondo `error-fill`) |
| `warning` | "En curso", inactividad pendiente, tramo de tiempo excedido |
| `data-rose` | Icono de tarea bloqueada |

---

## 4. Tipografía

**Familia:** Inter, única (DESIGN.md raíz §3). Identificadores en Inter con `tabular-nums`; solo el código dentro de texto enriquecido usa la pila monoespaciada del sistema.

| Rol | Tamaño / línea | Peso | Uso |
| --- | --- | --- | --- |
| `display` | 24 / 30 | 600, tracking −0.02em | Título de proyecto, total grande en reportes |
| `title` | 18 / 26 | 600 | Título de tarea en el drawer, encabezado de página |
| `heading` | 14 / 20 | 600 | Encabezado de grupo, título de sección |
| `body` | 13 / 20 | 400 | Filas, descripción, formularios |
| `body-strong` | 13 / 20 | 500 | Título de tarea en la fila |
| `meta` | 12 / 16 | 400 | Propiedades, fechas relativas, contadores |
| `id` | 12 / 16 | 500, `tabular-nums` | `WEB-42` |
| `timer` | 13 / 20 (barra) y 32 / 40 (vista Día) | 500 | Duración con `tabular-nums` |

- Sin mayúsculas con tracking amplio. Las etiquetas de sección van en sentence case y en `text-secondary`.
- El texto de la interfaz es español rioplatense con voseo ("Creá", "Ingresá"), como el resto de la app.

---

## 5. Espacio, forma, elevación

**Escala de espacio (px):** 2, 4, 6, 8, 12, 16, 20, 24, 32, 48.
- Padding horizontal de una fila: 12. Separación interna entre iconos de una fila: 8.
- Separación entre grupos de la lista: 8. Separación entre secciones del drawer: 24.

**Alturas fijas:**
| Elemento | Alto |
| --- | --- |
| Fila de lista | 36 px |
| Encabezado de grupo | 32 px |
| Ítem del sidebar | 32 px |
| Input, select, botón normal | 32 px |
| Botón chico (barra de filtros, popovers) | 26 px |
| Barra superior de página | 44 px |
| Fila de la hoja de horas | 40 px |

**Radios** (DESIGN.md raíz §4):
| Token | Valor | Uso |
| --- | --- | --- |
| `radius-sm` | 6 px | Chips, badges, checkbox, celdas, kbd |
| `radius` | 8 px | Botones, inputs, ítems del sidebar, filas en hover |
| `radius-card` | 10 px | Tarjetas del tablero, notas de actividad |
| `radius-lg` | 12 px | Columnas del tablero, tablas, popovers, menús, paleta, modales, drawer (solo las esquinas del lado izquierdo) |
| `radius-full` | 9999 px | Avatares de cliente, punto de color |

**Elevación** (tokens `shadow-sm|md|lg`, con valores propios para claro y oscuro):
- Tarjeta del tablero en reposo: `shadow-sm`, sin borde. En hover: `shadow-md`.
- Tabla o panel que se apoya sobre la página: `shadow-md`.
- Popover, menú, paleta, drawer, modal y barra de acciones masivas: `shadow-lg`, sin borde.
- Tarjeta mientras se arrastra: `shadow-lg`, con rotación de 1°.
- En oscuro las sombras también se ven (son más densas); además la capa elevada es un tono más clara.

**Iconos:** Keyline Icons (colección Iconify `keyline-icons`, MIT), solo la variante de trazo base, vendorizados en `app/shared/vendor/icons/` y registrados con `@iconify/vue` sin pedir nada a la API en runtime. 18 px en el sidebar, 16 px en la interfaz, 14 px dentro de las filas, trazo 1.75. El ítem activo del sidebar no cambia de variante: cambia de color (`primary-text`). Los estados de tarea y la prioridad son SVG propios (§3.3–3.4).

---

## 6. Movimiento

| Momento | Duración | Curva | Propósito |
| --- | --- | --- | --- |
| Hover de fila / botón | 120 ms | ease-out | Confirmar qué está bajo el cursor |
| Popover / menú abre | 140 ms | `cubic-bezier(0.23, 1, 0.32, 1)` | Escala de 0.97 a 1 más opacidad, desde el disparador |
| Drawer entra / sale | 240 ms / 180 ms | `cubic-bezier(0.32, 0.72, 0, 1)` | Se desliza desde la derecha; el overlay pasa de 0 a 40 % |
| Paleta abre | 120 ms | ease-out | Opacidad más desplazamiento de 4 px hacia abajo |
| Tarjeta soltada en otra columna | 200 ms | spring suave | La tarjeta se acomoda en su nuevo lugar |
| Cambio de estado optimista | 0 ms | — | El icono cambia al instante, sin animación |
| Timer | 1 s | paso | Solo cambian los dígitos; nada pulsa ni brilla |

Con `prefers-reduced-motion`, todo pasa a opacidad de 100 ms, sin desplazamiento.

---

## 7. Esqueleto de la app

```
┌──────────┬───────────────────────────────────────────────────────────┐
│ Sidebar  │  ┌ Barra de página (44) ─────────────────────────────────┐ │
│ 232 px   │  │ ◧ Título · ⌘K buscar · campana · tema [Timer] [+ Nueva]│ │
│ sidebar  │  ├───────────────────────────────────────────────────────┤ │
│          │  │ Tablero·Tabla·Línea de tiempo·Calendario·+ Nueva vista │ │
│          │  │ Filtros (chips)                   Filtrar · Mostrar ▾ │ │
│          │  ├───────────────────────────────────────────────────────┤ │
│          │  │  Contenido sobre `background`                         │ │
│          │  │  (zonas en `zone`, tarjetas en `surface` + sombra)    │ │
│          │  └───────────────────────────────────────────────────────┘ │
└──────────┴───────────────────────────────────────────────────────────┘
```

Ninguna de estas franjas lleva borde: se separan por espacio y por el cambio de fondo entre `sidebar` y `background`.

**Sidebar (fondo `sidebar`, sin borde):**
- Arriba: selector de espacio de trabajo (marca + nombre + "Espacio personal" + `chevrons-up-down`).
- Bloque principal: Mis tareas, Proyectos, Tiempo, Clientes.
- "Vistas fijadas": las vistas guardadas, cada una con su icono.
- "Proyectos": los activos, con su punto de color y el progreso como un anillo de 12 px.
- Grupos con título pequeño (12 px, `text-secondary`): Finanzas, Configuración. Abajo, la cuenta del usuario.
- Ítem activo: fondo `selected`, texto e icono en `primary-text`. El resto va en `text-primary` con hover `hover`.
- Ancho redimensionable entre 200 y 320 px; con `[` se colapsa a 56 px (solo iconos con `aria-label`).

**Timer en la barra de página:** píldora de 28 px de alto.
- Detenido: icono play y el texto "Iniciar timer" en `text-secondary`, sobre `fill`.
- Corriendo: fondo `primary-subtle`, un punto verde de 6 px fijo (sin pulso), la duración `1:12:05` en `primary-text`, el identificador `WEB-42` y el botón stop.

---

## 8. Componentes clave

**Fila de tarea (36 px):**
```
[□] [prio] WEB-42  [estado] Título de la tarea                     ●Etiqueta  ●Proyecto  12 dic  3  (AC)
```
- El checkbox de selección solo aparece en hover o con selección activa.
- El identificador va en `id` (`tabular-nums`), `text-secondary`, con ancho fijo de 64 px para que los títulos queden alineados.
- Hover: fondo `hover`. Foco por teclado: fondo `hover` más una barra izquierda de 2 px en `focus` (marca el cursor del teclado, por eso no es decoración). Seleccionada: fondo `selected`.
- Si el timer corre sobre esa tarea, el texto de la estimación se reemplaza por la duración en vivo en `primary-text`.
- Fecha vencida en `error` sobre `error-fill`; "hoy" en `text-primary` peso 500.

**Encabezado de grupo (32 px):** fondo `zone` y radio de 8 px; contiene el chevron, el icono de estado, el nombre, el contador en `text-secondary` y un `+` a la derecha al pasar el mouse. Queda fijo arriba mientras se hace scroll dentro del grupo.

**Chip de filtro:** un solo control dividido en tres partes, `Estado | es | En curso, En revisión ×`. Fondo `fill` y alto de 26 px. "+ Filtro" es un botón fantasma.

**Popover de propiedad:** input de búsqueda arriba, lista de opciones con icono y atajo numérico (`1`–`9`) y check en la opción actual. Ancho de 240 px.

**Tarjeta de tablero:** fondo `surface` con `shadow-sm` (sin borde), `radius-card`, padding de 12. Contenido: el identificador más el icono de prioridad arriba, el título en `body-strong` (dos líneas como máximo) y abajo las etiquetas, el vencimiento y la estimación. Columna de 296 px de ancho: una zona `zone` con `radius-lg` y 8 px de padding, sobre `background`.

**Barra de acciones masivas:** flota abajo al centro, con fondo `surface`, `shadow-lg` y `radius-lg`. Dice "3 seleccionadas" e incluye los botones Estado, Prioridad, Proyecto, Etiquetas, Archivar y `×`.

**Botones:**
| Variante | Aspecto |
| --- | --- |
| Primario | Fondo `primary`, texto `primary-foreground`, 32 px, `radius`; hover `primary-hover`. Uno por pantalla. |
| Secundario | Fondo `fill`, sin borde, texto `text-primary`; hover `hover` |
| Fantasma | Sin fondo, texto `text-secondary`; `hover` y `text-primary` al pasar el mouse |
| Peligro | Texto `error`; fondo `error` solo dentro del modal que confirma un borrado |

**Avatar de cliente:** círculo de 20 px con las iniciales en `meta` 500, fondo del color de dato del cliente al 16 % y texto en el color pleno.

---

## 9. Pantallas

Cada pantalla tiene un protagonista y una acción primaria. Al generar mockups, usar los datos de ejemplo de §11.

### 9.1 Mis tareas: lista (`/tasks`)
- **Protagonista:** la lista agrupada por estado. **Acción primaria:** "Nueva tarea" (`C`).
- Barra de página: "Mis tareas", las pestañas "Todas · Activas · Backlog" (vistas guardadas por defecto) y el selector de vista (Lista · Tablero · Línea de tiempo · Calendario).
- Grupos en orden: En curso, En revisión, Pendiente, Backlog, Hecha (colapsado). Al final de cada grupo, "+ Agregar tarea" en `text-secondary`.
- Una tarea tiene subtareas (`2/5` con un mini anillo de progreso verde). Otra corre con timer (duración en vivo). Otra está vencida.

### 9.2 Mis tareas: tablero
- Las mismas tareas en columnas por estado. Encabezado de cada columna: icono de estado, nombre, contador y `+`.
- Una tarjeta en pleno arrastre entre "Pendiente" y "En curso", con su sombra y una línea de inserción de 2 px en `focus`.

### 9.3 Drawer / peek de tarea (la referencia de ui-design.studio)
- Se desliza sobre la lista y ocupa el 56 % del ancho (mínimo 560 px). La lista queda detrás con el overlay `rgb(0 0 0 / 0.4)`.
- **Encabezado:** `WEB-42 en Rediseño sitio` en `meta`, y a la derecha los iconos copiar enlace, abrir a pantalla completa y cerrar.
- **Título** en `title`, editable en el mismo lugar.
- **Grilla de propiedades** en dos columnas (etiqueta en `text-secondary` de 96 px y valor): Estado, Prioridad, Proyecto, Cliente, Etiquetas, Vencimiento ("18 dic · en 11 días"), Estimación, Facturable, Bloquea (identificador y título de la otra tarea).
- **Tiempo** (bloque propio, porque es lo que distingue al producto):
  - "4 h 20 min registradas de 6 h estimadas", con una barra de 4 px: verde hasta el 100 % y `warning` en el tramo que se pasa.
  - Botón "Iniciar timer" (secundario) o, si corre, la duración en vivo con stop.
  - Las últimas 3 entradas: fecha, duración y descripción.
- **Descripción:** texto enriquecido, con un ejemplo de código inline en la pila monoespaciada del sistema.
- **Subtareas** "2 de 5", con barra de progreso verde de 2 px y filas con checkbox; las completadas van tachadas en `text-secondary`.
- **Actividad:** línea vertical de 1 px. Las notas propias van en una tarjeta `surface` con `shadow-sm` (sin borde) y los eventos del sistema son una línea en `meta` ("Cambiaste la prioridad a Urgente · hace 2 h"). Abajo, el campo "Agregar una nota…".

### 9.4 Detalle a pantalla completa (`/tasks/WEB-42`)
- El mismo contenido en dos columnas: la principal de 720 px como máximo y una lateral de propiedades de 280 px con fondo `zone`.
- El breadcrumb `Rediseño sitio › WEB-42` reemplaza al encabezado del drawer.

### 9.5 Paleta de comandos (`⌘K`)
- Modal de 640 px centrado al 20 % de la altura, con `radius-lg`.
- Input grande (15 px) con placeholder "Buscá una tarea o escribí un comando…".
- Secciones: "Tareas" (identificador + título + icono de estado), "Acciones" ("Crear tarea", "Iniciar timer…", "Ir a Tiempo") y "Proyectos". Cada acción muestra su atajo a la derecha.
- Ítem activo con fondo `hover`. Pie con la ayuda de teclas `↑↓ navegar · ↵ abrir · esc cerrar`.

### 9.6 Proyectos (`/projects`) y página de proyecto
- **Lista:** filas de 44 px con icono y nombre, cliente, estado (chip con punto), progreso (anillo más "24/39"), fecha objetivo, horas registradas este mes y monto facturable.
- **Página de proyecto:**
  - Encabezado: icono en un cuadrado de 32 px con `radius`, nombre en `display`, descripción en `text-secondary` y una línea de datos (cliente · estado · fecha objetivo · tarifa).
  - Barra de progreso de 6 px: `primary` para lo completado, `warning` para lo que está en curso y `selected` para el resto.
  - Debajo, las mismas pestañas y la misma lista que en Mis tareas, filtradas por el proyecto.

### 9.7 Tiempo: Día (`/time`)
- **Protagonista:** la línea de tiempo del día. **Acción primaria:** "Agregar entrada".
- **Encabezado:**
  - Fecha con flechas ‹ › y "Hoy".
  - Cuatro datos en una sola línea, con separadores verticales (no son tarjetas):
    - Registrado: `6 h 40 min`.
    - Facturable: `5 h 10 min`.
    - Objetivo: `83 %` de 8 h.
    - Foco: `2 sesiones · 1 h 40 min`.
- **Columna izquierda (60 %): línea de tiempo vertical.**
  - Horas a la izquierda en `meta` con `tabular-nums`; el día laboral (09–18) va sobre `background` y el resto sobre `zone`.
  - Los bloques de entrada usan el color del proyecto al 16 %, con barra izquierda de 2 px y adentro el título, el identificador y la duración.
  - Una franja rayada en gris tenue marca el hueco "Sin registrar · 45 min". Al pasar el mouse muestra "+ Crear entrada".
  - El bloque que corre ahora termina en una línea horizontal verde de 1 px, que es el "ahora".
- **Columna derecha (40 %): lista de entradas.**
  - Cada entrada muestra la hora de inicio y fin, la duración (alineada a la derecha), la descripción, el chip de tarea o proyecto y el icono de facturable (moneda, en `text-secondary` cuando no lo es).
  - Edición en línea.

### 9.8 Hoja de horas (`/time/timesheet`)
- **Protagonista:** la grilla. **Acción primaria:** "Agregar fila".
- **Columnas:**
  - Proyecto, con su punto de color.
  - Lun–Dom, 72 px cada una y centradas: el día de hoy lleva un encabezado en `text-primary` peso 600 con un punto verde de 6 px, y el fin de semana un fondo `zone`.
  - Total.
- Las celdas muestran `1:30` o quedan vacías. Al editar llevan el anillo `focus` de 2 px.
- Fila de totales al pie, en peso 600, con un separador de 1 px.
- Arriba a la derecha: "Semana 50 · 8–14 dic", con ‹ › y "Copiar semana anterior".

### 9.9 Reportes (`/time/reports`)
- Un rango de fechas arriba y un selector "Agrupar por".
- El primer bloque responde "¿Cuánto de lo que trabajé es facturable?": un número `display` ("128 h · 82 % facturable") más una barra horizontal de 8 px partida en `primary` (facturable) y `selected`.
- "¿A qué cliente le dediqué más horas?": barras horizontales ordenadas, con el nombre a la izquierda y las horas y el monto a la derecha, en un solo color neutro (`text-secondary`). El cliente con más horas va en `text-primary` peso 600 (sin verde: es un dato, no un éxito).
- "¿Cómo se repartió la semana?": barras apiladas por día, coloreadas por proyecto, con leyenda abajo.
- Tabla de detalle al final.

### 9.10 Modal de inactividad
- 440 px, `radius-lg`, icono de reloj en `warning`.
- "Estuviste inactivo 23 min (14:05–14:28)" en `heading`, y "El timer de WEB-42 siguió corriendo." en `text-secondary`.
- Botones apilados de 36 px, con la tecla a la derecha:
  - Descartar y seguir `↵` (primario).
  - Conservar `K`.
  - Asignar a otra cosa… `A`.
  - Descartar y detener `D`.

### 9.11 Sesión de foco
- La píldora del timer se convierte en "Foco · 32:10 restantes", con un anillo de progreso de 16 px en `primary` que se va llenando.
- Al terminar, un toast abajo a la derecha: "Completaste 50 min de foco en WEB-42. ¿Pausa de 10 min?" con los botones [Tomar pausa] y [Seguir].

---

## 10. Estados

| Estado | Diseño |
| --- | --- |
| Carga de lista | 8 filas skeleton de 36 px con bloques grises en las posiciones reales del identificador, el título y la fecha. Sin shimmer animado; solo opacidad de 0.6 a 1 una vez. |
| Datos desde caché | Una franja de 28 px arriba del contenido, fondo `zone`, con el texto "Sin conexión · mostrando datos de las 14:32" en `text-secondary`. |
| Vacío (primer uso) | Centrado en el panel: icono de 32 px en `text-secondary`, "Todavía no hay tareas.", y debajo el botón primario "Crear tarea" con la tecla `C` visible. |
| Filtro sin resultados | "Ninguna tarea cumple estos filtros." más un botón fantasma "Limpiar filtros". |
| Error | Icono en `error`, "No pudimos cargar las tareas." y el botón secundario "Reintentar". |
| Día sin entradas | La línea de tiempo vacía con el día laboral marcado y el texto "Sin entradas hoy. Iniciá el timer o arrastrá sobre la línea para crear una." |

---

## 11. Datos de ejemplo para los mockups

> Son ficticios y sirven solo para generar las pantallas en Claude Design. No van al producto ni a los seeds.

- **Clientes:** Estudio Norte (data-blue), Panadería La Espiga (data-amber), Fundación Delta (data-purple).
- **Proyectos:**
  - `WEB`: Rediseño sitio (Estudio Norte, activo, 24/39).
  - `APP`: App de pedidos (La Espiga, activo, 8/20).
  - `INT`: Interno (sin cliente).
- **Etiquetas:** Bug (red), Diseño (pink), Backend (cyan), Reunión (gray).
- **Tareas:**
  - `WEB-42`: Migrar formulario de contacto a la nueva API. En curso, urgente, 6 h estimadas, 4 h 20 min registradas, timer corriendo, 2/5 subtareas.
  - `WEB-38`: Ajustar contraste de botones en modo oscuro. En revisión, alta, etiqueta Diseño.
  - `APP-12`: Pantalla de carrito vacío. Pendiente, media, vence hoy.
  - `APP-9`: Error al guardar pedido sin dirección. Pendiente, alta, Bug, vencida hace 2 días.
  - `WEB-45`: Definir tipografía para títulos. Backlog, baja.
  - `INT-3`: Preparar factura de noviembre. Pendiente, sin prioridad.
  - `WEB-31`: Exportar assets del logo. Hecha.
- **Tarifa:** Estudio Norte USD 40/h; La Espiga USD 30/h.

---

## 12. Lo que no va

- Gradientes, glassmorphism, brillos, orbes de fondo.
- Tarjetas de métricas con deltas inventados ("+12 % esta semana"), salvo que haya una serie real detrás y el período esté nombrado.
- Emojis en la interfaz.
- Badges decorativos ("Nuevo", "Pro").
- Puntos de estado que laten en loop.
- Sombras duras, de color o fuera de los tres niveles `shadow-sm|md|lg`.
- Bordes de 1 px para separar regiones, cajas alrededor de cada bloque o tarjeta dentro de tarjeta.
- Otra familia tipográfica que no sea Inter, o íconos que no sean Keyline (trazo base).
- Colores escritos a mano en vez de tokens; pantallas que solo funcionan con la paleta Neutro.
- Bordes de color a la izquierda que no marcan el proyecto ni el cursor del teclado.
- El verde como fondo de secciones o encabezados.
- Mayúsculas con tracking amplio en etiquetas.
- Más de un botón primario visible a la vez.

---

## 13. Prompt sugerido para Claude Design

> Diseñá las pantallas de una app web de tareas y registro de tiempo para un freelancer, siguiendo el documento adjunto (`DESIGN.md`). Respetá el sistema visual v2: tipografía Inter, íconos Keyline Icons (trazo), un solo botón verde por pantalla, zonas separadas por cambios de fondo y sombras suaves sin bordes, grises neutros OKLCH; y los tokens, radios y alturas de §3–§5, el esqueleto de §7 y los componentes de §8. Usá los datos de ejemplo de §11. Generá, en este orden y en modo claro: 9.1 Lista de tareas, 9.3 Drawer de tarea abierto sobre la lista, 9.2 Tablero, 9.5 Paleta de comandos, 9.7 Tiempo · Día, 9.8 Hoja de horas, 9.9 Reportes, 9.10 Modal de inactividad. Después repetí 9.1, 9.3 y 9.7 en modo oscuro. Resolución 1440 × 900. Todo el texto en español rioplatense. No agregues secciones, métricas ni elementos que el documento no pida.
