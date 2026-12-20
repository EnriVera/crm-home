# Cómo escribir pruebas que pasan, y pruebas que no pediste

Esta guía acompaña a la skill `moli-e2e`. Explica cómo escribir una cinta que
prueba lo que se pidió y pasa por la razón correcta, cómo sumar la órbita de
pruebas que no se pidieron pero que demuestran que nada más se rompió, y qué
revisar antes de dar una cinta por terminada.

## 1. Por qué una cinta es rápida (y dónde está el costo real)

Una cinta es un archivo JSON con los pasos de un flujo: qué selector se toca,
qué se escribe y qué se afirma. El trabajo caro (mirar el DOM, adivinar dónde
está el botón, sacar una captura, pedirle a un modelo que decida el próximo
click) se hace **una sola vez**, cuando se escribe la cinta. Después se
reproduce: el mapa de clicks queda guardado en el repositorio en lugar de
buscarse en cada corrida.

Escribir la cinta es lo que costaba tiempo, porque había que buscar cada
`data-testid` en el código. Eso ya no se hace a mano:

- **Catálogo de selectores:** `references/selectors.md` se genera desde
  `apps/web/app/**` y agrupa cada `data-testid` por pantalla, con el componente
  y el `archivo:línea` donde vive. Se regenera con:

  ```bash
  bun .pi/skills/moli-e2e/scripts/selector-catalog.ts
  ```

- **Cintas guardadas:** `apps/web/tests/moli/*.json`. El catálogo y la cinta
  juntos son el "mapa de clicks guardado": el autor lee un archivo en vez de
  recorrer el DOM.

Si agregás o renombrás un `data-testid`, corré el generador y incluí el cambio
de `selectors.md` en el mismo cambio que la vista. No edites `selectors.md` a
mano.

## 2. Cómo se escribe una cinta que pasa por la razón correcta

Cinco condiciones. Si falta una, la prueba falla tarde o pasa por accidente.

1. **Un dato propio por corrida.** Cada cinta que crea un usuario usa
   `"vars": { "email": "$unique" }`. Un email fijo choca con la corrida
   anterior y la prueba pasa o falla según el orden en que se corrió.
2. **Un selector estable, sacado del catálogo.** Se usa `data-testid` y se
   copia de `references/selectors.md` (o se confirma con `--probe` cuando el
   patrón es dinámico o se acaba de agregar). Los selectores por texto o por
   clase se rompen cuando cambia una etiqueta o un estilo. Un patrón con
   `${...}` es dinámico: se elige un id conocido o un selector que no dependa
   del valor.
3. **Esperar la condición, no el reloj.**
   - `waitFor`, `expect`, `expectGone` y `waitForUrl` esperan hasta que la
     condición se cumple o se agota su `timeoutMs`.
   - `expectUrl` **no espera**: mira la URL una sola vez y falla si no
     coincide. Para esperar una navegación se usa `waitForUrl`; `expectUrl`
     sirve para afirmar una URL que ya debería estar estable.
   - Un `sleep` de 2 s son 2 s perdidos en cada corrida y, además, una carrera
     esperando pasar. El runner lo avisa.
4. **Una aserción por regla pedida, sobre el efecto observable.** La cinta
   afirma la ruta nueva, el elemento que aparece, el texto que se lee o el
   error que no está. No afirma cómo se llegó ahí ni que un contenedor genérico
   exista. Un `expect` tiene que apuntar a algo que solo existe si la pantalla
   se dibujó de verdad (el botón de crear, el estado vacío, el total), nunca
   `body` ni un elemento que también estaba en la pantalla anterior.
5. **Un presupuesto de tiempo medido.** `budgetMs` en la cinta se pone después
   de correrla y medir: el valor es el tiempo real con un margen chico, no un
   número inventado. Si la corrida supera el presupuesto, el runner falla
   aunque los pasos hayan pasado: así una espera que se coló se ve en el mismo
   momento, no tres semanas después.

### Sobre los clicks y el fallback

Un `click` hace un click real con hit-testing. Solo cuando Moli deja geometría
vieja después de una navegación cliente (el elemento está montado pero no tiene
caja) el runner cae a un click DOM y lo reporta distinto: `(dom-click: stale
geometry)`. Un click limpio no lleva nota.

Un overlay que intercepta pointer events, un control deshabilitado o cualquier
otro error **no** cae al fallback: la cinta falla. Si ves un fallo de click con
"intercepts pointer events" o "element is not enabled", eso es un problema real
de la pantalla, no algo que se arregle poniendo `"dom": true`. `"dom": true` es
una decisión explícita del paso (se reporta `(dom-click)`), no una forma de
saltar una falla.

### Ejemplo de la cinta de login

Prueba una regla: "el código de acceso deja entrar al dashboard".

```json
{
  "name": "login-otp",
  "freshSession": true,
  "budgetMs": 8000,
  "vars": { "email": "$unique" },
  "steps": [
    { "id": "open-login", "do": "goto", "url": "/login" },
    { "id": "email-field", "do": "expect", "selector": "input[name=email]" },
    { "id": "type-email", "do": "fill", "selector": "input[name=email]", "value": "{{email}}" },
    { "id": "send-code", "do": "click", "selector": "form button[type=submit]" },
    { "id": "otp-screen", "do": "waitForUrl", "pattern": "/login-verification" },
    { "id": "otp-cells", "do": "waitFor", "selector": "[data-testid=otp-cell-0]" },
    { "id": "read-code", "do": "otp", "var": "code", "email": "{{email}}", "timeoutMs": 15000 },
    { "id": "type-code", "do": "keys", "selector": "[data-testid=otp-cell-0]", "text": "{{code}}" },
    { "id": "verify", "do": "click", "selector": "[data-testid=verify-code]" },
    { "id": "dashboard-url", "do": "waitForUrl", "pattern": "/dashboard" },
    { "id": "dashboard-empty", "do": "expect", "selector": "[data-testid=dashboard-empty]" },
    { "id": "no-login-error", "do": "expectGone", "selector": "[data-testid=login-error]", "timeoutMs": 500 }
  ]
}
```

## 3. Las pruebas que no pediste: la órbita

Probar solo lo que se pidió deja sin cubrir el resto del flujo. La órbita es el
conjunto de pruebas que rodea al cambio y contesta una sola pregunta:
**¿esto que toqué rompió algo que no era parte del pedido?**

La idea central: **después de tocar la pantalla X, afirmá que las pantallas
vecinas siguen renderizando y que los números siguen coincidiendo.** No alcanza
con que la pantalla tocada pase; las que comparten shell, store, composable o
tabla también tienen que seguir de pie, y los totales tienen que decir la
verdad.

Se elige por vecindad, no por capricho. Cuatro capas, de la más cercana a la
más lejana:

| Capa | Qué se prueba | Por qué puede romperse |
| --- | --- | --- |
| Hermanas | Las rutas que comparten shell, store o componentes con la que cambió | Un cambio en un composable o en un layout las afecta a todas |
| Shell | La navegación, la barra, el guard de sesión | Un cambio de rutas o de middleware deja al usuario afuera o adentro de más |
| Estados vacíos | Cada lista con un usuario nuevo | Un estado vacío que no renderiza parece un error de carga |
| Bordes | Ruta inexistente, sin sesión, con sesión | Un guard mal puesto redirige de más o de menos |

### Qué afirmar en la órbita

1. **Render de la vecina, con un ancla real.** Para cada ruta hermana, su
   testid que solo existe si dibujó: `tasks-new`, `clients-new`, `incomes-new`,
   `expenses-new`, `transfers-new`, `time-empty`/`time-row`/`time-total`,
   `config-perfil`, `dashboard-empty`/`dashboard-stats`. Los nombres exactos
   salen de `references/selectors.md`.
2. **Ausencia de error de la vecina.** `expectGone` contra el `*-error` de esa
   pantalla (`tasks-error`, `clients-error`, `incomes-error`, `expenses-error`,
   `transfers-error`, `time-error`, `config-error`, `dashboard-error`) con un
   `timeoutMs` corto: si el error apareciera tarde, el paso no debe quedarse
   esperando el timeout largo.
3. **Shell y guard.** El shell (`app-sidebar`, `sidebar-nav-/dashboard`,
   `topbar-theme`) sigue presente en una ruta protegida; una ruta inexistente
   muestra `not-found`; sin sesión, una ruta protegida redirige a login.
4. **Los conteos coinciden.** Si el cambio crea o borra datos, no alcanza con
   ver la fila nueva: los totales que muestran otras pantallas tienen que
   moverse en el mismo sentido y coincidir con las filas visibles. Por ejemplo,
   al crear un cliente, la lista muestra un `client-card` más y el dashboard
   muestra `dashboard-clients-total` actualizado; al crear una tarea, el
   kanban (`kanban-count` por columna) y `dashboard-tasks-total` tienen que
   reflejar la misma cantidad. Si un total queda viejo, eso es una regresión
   aunque la pantalla nueva haya pasado.
5. **Los estados vacíos siguen siendo estados, no errores.** Con un usuario
   nuevo, cada lista muestra su `*-empty` y su `*-error` no está: un estado
   vacío que no renderiza parece un error de carga y rompe la primera impresión
   del flujo.

La órbita de este repo es `apps/web/tests/moli/orbit.json`. Corre con la sesión
que dejó `login.json` y afirma, por cada ruta protegida, dos cosas: que el
elemento de la pantalla está y que el `data-testid` de error de esa pantalla no
está. Además prueba que una ruta inexistente muestra el 404. Son 9 rutas y 26
pasos, de los cuales 17 son aserciones (9 `expect`, 7 `expectGone`, 1
`expectUrl`) y 9 son las navegaciones.

Cuando se agrega una ruta nueva, la órbita crece con dos pasos y nada más:

```json
{ "id": "open-nueva", "do": "goto", "url": "/nueva" },
{ "id": "nueva-rendered", "do": "expect", "selector": "[data-testid=nueva-empty], [data-testid=nueva-new]" },
{ "id": "nueva-no-error", "do": "expectGone", "selector": "[data-testid=nueva-error]", "timeoutMs": 300 }
```

Y si el cambio tocó datos o un componente compartido, la órbita de esa cinta
suma además las vecinas afectadas, el shell y la comprobación de conteos de
arriba. Si el cambio toca una pantalla concreta, es más barato agregar esos
pasos a la cinta del cambio que esperar a que la órbita general los descubra.

## 4. Playbook: grabar una cinta nueva en cinco pasos

1. **Levantar el objetivo.** `moli serve --port 9222 --layout --timeout 60`,
   la API en el 3000 y el build de la web en el 5175 (ver la skill).
2. **Buscar los selectores en el catálogo.**
   `references/selectors.md` ya tiene el testid, la pantalla y el archivo:línea.
   Solo si el selector es dinámico, nuevo o dudoso, confirmarlo una vez con
   `bun .pi/skills/moli-e2e/scripts/moli-flow.ts --probe "[data-testid=...]" --url /ruta`.
   Agregar o renombrar un `data-testid` obliga a regenerar el catálogo.
3. **Escribir la cinta** en `apps/web/tests/moli/<flujo>.json`. Poné el
   `budgetMs` al final, después de medir la corrida real.
4. **Correrla dos veces seguidas.** La primera calienta, la segunda es la que
   vale. Si la segunda tarda lo mismo que la primera, hay un `sleep` o una
   espera de más escondida.
5. **Limpiar y comprobar.** `bun apps/web/tests/e2e/cleanup.ts --prefix moli`
   informa cuántas filas borró; si la base no está disponible sale distinto de
   cero y lo dice, así que no des por limpia una corrida que falló. Confirmar
   que `git status` solo muestra la cinta nueva y, si tocaste vistas, el
   `selectors.md` regenerado.

## 5. Cuando algo falla, qué significa

| Síntoma | Causa real | Qué hacer |
| --- | --- | --- |
| El paso 2 no encuentra `input[name=email]` | Ya hay sesión: `/login` redirige a `/dashboard` | La cinta de login lleva `"freshSession": true`; las demás no |
| Un paso tarda 10 s y el SPA no aparece | `moli serve` sin `--timeout 60`: el módulo de Nuxt dev tarda más que el corte de 10 s | Subir el timeout, o mejor, probar contra el build |
| El SPA no hidrata y no hay ningún error visible | Vite dev reoptimizó dependencias y recargó a mitad de montaje | Probar contra el build de producción |
| Un `click` tarda y falla con "intercepts pointer events" o "element is not enabled" | Un overlay tapa el elemento o el control está deshabilitado: no es geometría vieja | Arreglar la pantalla o el paso; no usar `"dom": true` para taparlo |
| Un `click` reporta `(dom-click: stale geometry)` | Geometría vieja después de una navegación cliente | Es el fallback documentado; si se repite, refrescar geometría o marcar `"dom": true` a conciencia |
| Todo pasa pero el total supera el presupuesto | Un `sleep` o un paso esperando el timeout largo | Bajar `timeoutMs` del paso y sacar el `sleep` |
| El runner no conecta | `moli serve` no está corriendo | Levantarlo; es el único proceso que se comparte entre corridas |

## 6. Qué prueba va en cada herramienta

| Lo que se quiere probar | Dónde va |
| --- | --- |
| Una regla de dominio, un composable, un componente aislado | `apps/web/tests/unit` (vitest) |
| Un flujo real de punta a punta, con API y correo | Cinta de moli en `apps/web/tests/moli/` |
| Que nada más del flujo se rompió | Órbita: `apps/web/tests/moli/orbit.json` |
| Contraste, touch targets, teclado, apariencia | Suite de Playwright (`apps/web/tests/e2e`), que ya mide geometría |

Una cinta no reemplaza a los tests unitarios ni a la suite de Playwright: los
complementa en lo que ninguno de los dos hace rápido, que es clickear el flujo
entero y volver a correrlo en segundos después de cada cambio.

## 7. Probar que la cinta puede fallar

Un verde no vale nada si la cinta no puede dar rojo. Antes de dar una cinta por
buena, rompé a propósito lo que afirma y mirá el fallo:

1. Rompé una afirmación: renombrá en la cinta un `data-testid` que la vista
   dibuja (o el testid en la vista, o bajá la API).
2. Corré la cinta: tiene que salir con código 1, nombrar el paso que falló,
   dejar la captura en `.moli-flow/` y avisar si se pasó del presupuesto.
3. Revertí el cambio y corré de nuevo en verde.

Así se ve un rojo honesto (medido en este repo sobre `b7e2908`, con
`tasks-new` renombrado a `tasks-create` sólo en la cinta):

```text
  4 ok   goto         open-tasks            161 ms
  5 FAIL expect       tasks-rendered      10001 ms  <- waitFor: Timeout 10000ms exceeded.
total 10693 ms (budget 6000 ms)  FAIL
moli-flow: over budget by 4693 ms
moli-flow: waitFor: Timeout 10000ms exceeded. (shot …/.moli-flow/app-orbit-fail-5.png)
```

Con la API caída la misma cinta falla igual, en `dashboard-rendered`, también
con código 1. Un `expect` que no encuentra el elemento espera su `timeoutMs`
completo (10 s por defecto) antes de fallar: el rojo es honesto pero lento, y
además se pasa del presupuesto.

## 8. Checklist antes de dar una cinta por terminada

- [ ] Los selectores salen de `references/selectors.md` y, si tocaste una
      vista, el catálogo está regenerado.
- [ ] Tiene `budgetMs` medido y la última corrida quedó por debajo.
- [ ] Usa `$unique` si crea un usuario.
- [ ] No tiene `sleep`.
- [ ] Cada `expect` afirma algo que solo existe si la pantalla se dibujó.
- [ ] Las esperas de URL usan `waitForUrl`; `expectUrl` solo afirma una URL ya
      estable.
- [ ] No hay `(dom-click: stale geometry)` inesperado; ningún fallo real de
      overlay o control deshabilitado quedó tapado con `"dom": true`.
- [ ] Si el cambio tocó código compartido o datos, agregaste las aserciones
      fuera de lo pedido: vecinas renderizan, sus `*-error` no están, el shell
      sigue y los conteos coinciden.
- [ ] La órbita pasó completa.
- [ ] La cinta falla en rojo cuando se rompe lo que afirma y vuelve a verde al
      revertir (ver §7).
- [ ] Corrió dos veces seguidas con el mismo resultado.
- [ ] La limpieza reportó éxito y borró lo que dejó la corrida; si falló, se
      vio el error y no se dio la cinta por terminada.
