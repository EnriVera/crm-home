# Cómo escribir pruebas que pasan, y pruebas que no pediste

Esta guía acompaña a la skill `moli-e2e`. Explica cómo grabar una cinta que
prueba lo que se pidió, cómo sumar la órbita de pruebas que no se pidieron pero
que demuestran que nada más se rompió, y qué hace que una corrida tarde
segundos y no horas.

## 1. Por qué una cinta es rápida

Una cinta es un archivo JSON con los pasos de un flujo: qué selector se toca,
qué se escribe y qué se afirma. El trabajo caro (mirar el DOM, adivinar dónde
está el botón, sacar una captura, pedirle a un modelo que decida el próximo
click) se hace **una sola vez**, cuando se escribe la cinta. Después se
reproduce: el mapa de clicks queda guardado en el repositorio en lugar de
buscarse en cada corrida.

Medido en este repo, contra el build de producción y con la sesión ya abierta:

| Cinta | Qué hace | Pasos | Total |
| --- | --- | --- | --- |
| `apps/web/tests/moli/login.json` | login completo con código por Mailpit | 12 | 1,2 s |
| `apps/web/tests/moli/orbit.json` | 9 rutas y 26 aserciones | 26 | 3,9 s |

Comparado con la suite de Playwright, que además levanta su propio navegador,
la diferencia no está en la velocidad del motor: está en que la cinta no
vuelve a explorar la interfaz.

## 2. Anatomía de una prueba que pasa

Cinco condiciones. Si falta una, la prueba falla tarde o pasa por accidente.

1. **Un dato propio por corrida.** Cada cinta que crea un usuario usa
   `"vars": { "email": "$unique" }`. Un email fijo choca con la corrida
   anterior y la prueba pasa o falla según el orden en que se corrió.
2. **Un selector estable por elemento.** Se usa `data-testid`. Los selectores
   por texto o por clase se rompen cuando cambia una etiqueta o un estilo, y
   obligan a reescribir la cinta cada vez que se toca el diseño.
3. **Esperar la condición, no el reloj.** `waitFor`, `expect`, `expectUrl`,
   `expectGone` vuelven en cuanto la condición se cumple. Un `sleep` de 2 s es
   2 s perdidos en cada corrida y, además, una carrera esperando pasar.
4. **Una aserción por regla pedida.** La cinta afirma el efecto observable:
   la ruta nueva, el elemento que aparece, el texto que se lee, el error que no
   está. No afirma cómo se llegó ahí.
5. **Un presupuesto de tiempo.** `budgetMs` en la cinta. Si la corrida se pasa,
   el runner falla aunque los pasos hayan pasado: así una espera que se coló
   se ve en el mismo momento, no tres semanas después.

Ejemplo de la cinta de login, que prueba una regla: "el código de acceso deja
entrar al dashboard".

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
    { "id": "read-code", "do": "otp", "var": "code", "email": "{{email}}" },
    { "id": "type-code", "do": "keys", "selector": "[data-testid=otp-cell-0]", "text": "{{code}}" },
    { "id": "verify", "do": "click", "selector": "[data-testid=verify-code]" },
    { "id": "dashboard-url", "do": "waitForUrl", "pattern": "/dashboard" },
    { "id": "dashboard-empty", "do": "expect", "selector": "[data-testid=dashboard-empty]" }
  ]
}
```

## 3. Las pruebas que no pediste: la órbita

Probar solo lo que se pidió deja sin cubrir el resto del flujo. La órbita es el
conjunto de pruebas que rodea al cambio y que contesta una sola pregunta:
**¿esto que toqué rompió algo que no era parte del pedido?**

Se elige por vecindad, no por capricho. Cuatro capas, de la más cercana a la
más lejana:

| Capa | Qué se prueba | Por qué puede romperse |
| --- | --- | --- |
| Hermanas | Las rutas que comparten shell, store o componentes con la que cambió | Un cambio en un composable o en un layout las afecta a todas |
| Shell | La navegación, la barra, el guard de sesión | Un cambio de rutas o de middleware deja al usuario afuera o adentro de más |
| Estados vacíos | Cada lista con un usuario nuevo | Un estado vacío que no renderiza parece un error de carga |
| Bordes | Ruta inexistente, sin sesión, con sesión | Un guard mal puesto redirige de más o de menos |

La órbita de este repo es `apps/web/tests/moli/orbit.json`. Corre con la sesión
que dejó `login.json` y afirma, por cada ruta protegida, dos cosas: que el
elemento de la pantalla está y que el `data-testid` de error de esa pantalla no
está. Además prueba que una ruta inexistente muestra el 404.

Cuando se agrega una ruta nueva, la órbita crece con dos pasos y nada más:

```json
{ "id": "open-nueva", "do": "goto", "url": "/nueva" },
{ "id": "nueva-rendered", "do": "expect", "selector": "[data-testid=nueva-empty], [data-testid=nueva-new]" },
{ "id": "nueva-no-error", "do": "expectGone", "selector": "[data-testid=nueva-error]", "timeoutMs": 300 }
```

La regla para escribir la aserción de "está": un selector que solo existe si la
pantalla se dibujó de verdad (el botón de crear, el estado vacío o el total),
nunca `body` ni un contenedor que también está en la pantalla anterior.

## 4. Playbook: grabar una cinta nueva en cinco pasos

1. **Levantar el objetivo.** `moli serve --port 9222 --layout --timeout 60`,
   la API en el 3000 y el build de la web en el 5175 (ver la skill).
2. **Descubrir los selectores una sola vez.**
   `bun .pi/skills/moli-e2e/scripts/moli-flow.ts --probe "[data-testid=...]" --url /ruta`
   imprime cuántos elementos matchean y el HTML del primero. Con eso alcanza
   para escribir el paso; no hace falta una captura ni un snapshot completo.
3. **Escribir la cinta** en `apps/web/tests/moli/<flujo>.json` con el
   presupuesto al final, después de medir: el primer número es el doble del
   tiempo real, el que se deja en la cinta es el real con un margen chico.
4. **Correrla dos veces seguidas.** La primera calienta, la segunda es la que
   vale. Si la segunda tarda lo mismo que la primera, hay un `sleep` o una
   espera de más escondida.
5. **Limpiar.** `bun apps/web/tests/e2e/cleanup.ts --prefix moli` y confirmar
   que `git status` solo muestra la cinta nueva.

## 5. Cuando algo falla, qué significa

| Síntoma | Causa real | Qué hacer |
| --- | --- | --- |
| El paso 2 no encuentra `input[name=email]` | Ya hay sesión: `/login` redirige a `/dashboard` | La cinta de login lleva `"freshSession": true`; las demás no |
| Un paso tarda 10 s y el SPA no aparece | `moli serve` sin `--timeout 60`: el módulo de Nuxt dev tarda más que el corte de 10 s | Subir el timeout, o mejor, probar contra el build |
| El SPA no hidrata y no hay ningún error visible | Vite dev reoptimizó dependencias y recargó a mitad de montaje | Probar contra el build de producción |
| Un `click` tarda ~1,5 s y sigue | Geometría vieja después de una navegación cliente | Ya cae a DOM click; si se repite, `"dom": true` en ese paso |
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

## 7. Checklist antes de dar una cinta por terminada

- [ ] Tiene `budgetMs` y la última corrida quedó por debajo.
- [ ] Usa `$unique` si crea un usuario.
- [ ] No tiene `sleep`.
- [ ] Cada `expect` afirma algo que solo existe si la pantalla se dibujó.
- [ ] Si el cambio tocó código compartido, la órbita pasó completa.
- [ ] Corrió dos veces seguidas con el mismo resultado.
- [ ] Se limpiaron los usuarios `moli-*` de la base de desarrollo.
