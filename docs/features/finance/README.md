---
title: Finanzas (ingresos, gastos, transferencias y cuentas) — feature
owner: TBD
sources:
  - apps/web/app/ui/views/incomes.vue
  - apps/web/app/ui/views/expenses.vue
  - apps/web/app/ui/views/transfers.vue
  - apps/web/app/ui/organisms/finance-drawers/income-drawer.vue
  - apps/web/app/ui/organisms/finance-drawers/expense-drawer.vue
  - apps/web/app/ui/organisms/finance-drawers/transfer-drawer.vue
  - apps/web/app/ui/organisms/finance-drawers/account-drawer.vue
  - apps/web/app/shared/composables/use-incomes.ts
  - apps/web/app/shared/composables/use-expenses.ts
  - apps/web/app/shared/composables/use-transfers.ts
  - apps/web/app/shared/composables/use-finance-catalogs.ts
  - apps/web/app/domain/finance/entities.ts
  - apps/web/app/infrastructure/finance/orpc-finance.ts
  - apps/web/app/shared/vendor/orpc/client.ts
  - apps/api/src/http/incomes/incomes-routes.ts
  - apps/api/src/http/expenses/expenses-routes.ts
  - apps/api/src/http/transfers/transfers-routes.ts
  - apps/api/src/http/accounts/accounts-routes.ts
  - apps/api/src/http/rpc-server.ts
  - apps/api/src/http/composition-root.ts
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/application/incomes/create-income.ts
  - apps/api/src/application/incomes/update-income.ts
  - apps/api/src/application/incomes/remove-income.ts
  - apps/api/src/application/incomes/list-incomes.ts
  - apps/api/src/application/expenses/create-expense.ts
  - apps/api/src/application/expenses/update-expense.ts
  - apps/api/src/application/expenses/remove-expense.ts
  - apps/api/src/application/expenses/list-expenses.ts
  - apps/api/src/application/transfers/create-transfer.ts
  - apps/api/src/application/transfers/update-transfer.ts
  - apps/api/src/application/transfers/remove-transfer.ts
  - apps/api/src/application/transfers/list-transfers.ts
  - apps/api/src/application/accounts/create-account.ts
  - apps/api/src/application/accounts/list-accounts.ts
  - apps/api/src/application/shared/finance-validation.ts
  - apps/api/src/application/shared/money.ts
  - apps/api/src/infrastructure/kysely/income-repository.ts
  - apps/api/src/infrastructure/kysely/expense-repository.ts
  - apps/api/src/infrastructure/kysely/transfer-repository.ts
  - apps/api/src/infrastructure/kysely/account-repository.ts
  - packages/contract/src/finance/contracts.ts
  - packages/contract/src/shared/money/index.ts
verified: 340e51f
status: current
---

# Finanzas (ingresos, gastos, transferencias y cuentas)

## Qué hace

El registro de la plata del usuario: cuatro entidades que comparten el
mismo catálogo de **cuentas** y de **monedas**.

- **Cuentas** (`accounts`): el contenedor de dinero (banco, Mercado Pago,
  efectivo). Cada cuenta tiene **una** moneda y un saldo inicial. El saldo
  **no se guarda**: se calcula por consulta.
- **Ingresos** (`income`): plata que **entra** a una cuenta.
- **Gastos** (`expense`): plata que **sale** de una cuenta; es el único
  movimiento con comprobante (`expe_receipt_url`).
- **Transferencias** (`transfer`): plata que **sale de una cuenta y entra en
  otra** del mismo usuario (nunca entre usuarios).

Casos de uso, uno por línea:

- Ver las tres pantallas de catálogo (`/incomes`, `/expenses`, `/transfers`),
  cada una con sus tarjetas de mes, buscador y drawer de alta/edición.
- Registrar un ingreso o un gasto contra una cuenta, con monto, fecha,
  descripción y (en el gasto) categoría libre y comprobante.
- Mover plata entre dos cuentas del usuario.
- Dar de alta una cuenta nueva (icono, color, moneda, saldo inicial) desde
  cualquiera de los tres drawers de finanzas.
- Ver el saldo de una cuenta (el drawer de transferencia muestra el
  disponible del origen y el saldo actual del destino) y el resumen del mes
  en el dashboard.

## Quién la usa

El usuario autenticado de la aplicación, en su navegador: `apps/web` es una
SPA Nuxt 4 (`ssr: false`) y las tres pantallas son rutas de
`apps/web/app/router/routes.ts` (`/incomes`, `/expenses`, `/transfers`).

Del lado de la API, la identidad sale de la sesión, no del pedido:
`apps/api/src/http/request-user.ts:requireUserId` resuelve el `userId` desde
el contexto oRPC y tira `Unauthorized` si no hay. **El código no tiene
modelo de roles ni permisos**: la única distinción es "hay sesión" o "no la
hay"; todas las queries de la feature filtran por `*_user_id`
(`apps/api/src/infrastructure/kysely/income-repository.ts`, y los otros tres
repositorios).

## Componentes (C4 nivel 3)

```mermaid
flowchart TB
    subgraph web["apps/web — Nuxt 4 (SPA)"]
        views["Vistas de catálogo<br/>ui/views/incomes.vue, expenses.vue, transfers.vue"]
        drawers["Drawers de finanzas<br/>ui/organisms/finance-drawers/"]
        comps["useIncomes / useExpenses / useTransfers<br/>+ useFinanceCatalogs"]
        dom["entities.ts<br/>domain/finance/entities.ts"]
        adapt["orpc-finance.ts<br/>infrastructure/finance/orpc-finance.ts"]
    end
    subgraph api["apps/api — Nitro 3"]
        proc["Procedimientos oRPC<br/>http/incomes, expenses, transfers, accounts"]
        uc["Casos de uso<br/>application/incomes, expenses, transfers, accounts"]
        shared["Validación compartida<br/>application/shared/finance-validation.ts, money.ts"]
        repos["Repositorios kysely<br/>infrastructure/kysely/"]
    end
    db[("PostgreSQL 17<br/>income, expense, transfer, accounts, currency")]
    contract["@crm/contract<br/>finance/contracts.ts + shared/money"]

    views --> drawers
    views --> comps
    drawers --> comps
    comps --> dom
    comps --> adapt
    adapt -->|"RPCLink: /rpc/incomes, expenses, transfers, accounts"| proc
    proc --> uc
    uc --> shared
    uc --> repos
    repos --> db
    contract -.->|"zod: entrada y salida"| proc
```

| Componente | Responsabilidad | Código |
|---|---|---|
| `IncomesView` | Pantalla de `/incomes`: tarjetas de mes, buscador, tabla y puente con el drawer | `apps/web/app/ui/views/incomes.vue` |
| `ExpensesView` | Idem para `/expenses`; además muestra la categoría que más plata concentra | `apps/web/app/ui/views/expenses.vue` |
| `TransfersView` | Pantalla de `/transfers`: tabla origen → destino y último traslado | `apps/web/app/ui/views/transfers.vue` |
| `IncomeDrawer` | Alta/edición de ingreso: monto, cuenta, fecha y nota. La **moneda se deriva de la cuenta** (no es un control) | `apps/web/app/ui/organisms/finance-drawers/income-drawer.vue` |
| `ExpenseDrawer` | Alta/edición de gasto: monto, cuenta, fecha, categoría (texto libre con `datalist`) y comprobante | `apps/web/app/ui/organisms/finance-drawers/expense-drawer.vue` |
| `TransferDrawer` | Alta/edición de transferencia: origen, destino, monto, fecha y nota; **deriva la moneda del origen**, avisa si las dos cuentas están en monedas distintas y previsualiza los saldos | `apps/web/app/ui/organisms/finance-drawers/transfer-drawer.vue` |
| `AccountDrawer` | Alta de cuenta: nombre, icono (`bank`/`wallet`/`cash`), color de la paleta, moneda y saldo inicial ≥ 0 | `apps/web/app/ui/organisms/finance-drawers/account-drawer.vue` |
| `useIncomes` / `useExpenses` / `useTransfers` | Estado de cada pantalla: cargan la lista una vez y **filtran en el cliente**; exponen `add` / `edit` / `delete*` | `apps/web/app/shared/composables/use-incomes.ts`, `use-expenses.ts`, `use-transfers.ts` |
| `useFinanceCatalogs` | Catálogos compartidos por las tres pantallas: **cuentas** (con su balance) y **monedas**; resuelve nombre/icono/color de cuenta y símbolo de moneda | `apps/web/app/shared/composables/use-finance-catalogs.ts` |
| `entities.ts` (dominio web) | Modelo de lectura en camelCase y funciones puras: `formatMoney`, `formatAmount`, `formatDateShort`, `categoryColor`, `totalOfMonth`, `largestCategory` | `apps/web/app/domain/finance/entities.ts` |
| `orpc-finance.ts` (adaptador web) | Único lugar que habla con la API sobre plata: traduce snake_case ↔ camelCase y **convierte los montos a `number`** | `apps/web/app/infrastructure/finance/orpc-finance.ts` |
| `callFinance` / `callAccounts` | Puertas al cliente oRPC: `income.*`, `expense.*`, `transfer.*` y `accounts.*` | `apps/web/app/shared/vendor/orpc/client.ts` |
| `createIncomeProcedures` / `createExpenseProcedures` / `createTransferProcedures` / `createAccountProcedures` | Procedimientos oRPC de los cuatro contextos; resuelven el `userId` y mapean la fila de dominio al wire `inco_*` / `expe_*` / `tran_*` / `acco_*` | `apps/api/src/http/incomes/incomes-routes.ts`, `apps/api/src/http/expenses/expenses-routes.ts`, `apps/api/src/http/transfers/transfers-routes.ts`, `apps/api/src/http/accounts/accounts-routes.ts` |
| Casos de uso | `CreateIncome`, `UpdateIncome`, `RemoveIncome`, `ListIncomes`; el mismo juego para `expenses` y `transfers`; `CreateAccount` y `ListAccounts` | `apps/api/src/application/incomes/`, `expenses/`, `transfers/`, `accounts/` |
| `finance-validation.ts` | Validación compartida: la cuenta es del usuario, la moneda existe y la moneda del movimiento es la de su cuenta (y la de **las dos** cuentas, en una transferencia) | `apps/api/src/application/shared/finance-validation.ts` |
| `money.ts` | `normalizeAmount`: normaliza el monto **textualmente** a 4 decimales (rellena con ceros, no redondea, no pasa por un `double`) | `apps/api/src/application/shared/money.ts` |
| Repositorios kysely | `KyselyIncomeRepository`, `KyselyExpenseRepository`, `KyselyTransferRepository` (CRUD + soft delete) y `KyselyAccountRepository` (alta + **cálculo del balance en la misma query**) | `apps/api/src/infrastructure/kysely/income-repository.ts`, `expense-repository.ts`, `transfer-repository.ts`, `account-repository.ts` |
| Contrato | Schemas zod de entrada/salida de los cuatro contextos y los errores declarados (`INCOME_NOT_FOUND`, `INVALID_EXPENSE_INPUT`, …); los montos y las fechas comparten `packages/contract/src/shared/money/index.ts` | `packages/contract/src/finance/contracts.ts` |

## El balance de una cuenta

El saldo **no es una columna**: se calcula en la query del listado de
cuentas, sumando los movimientos no borrados.

```mermaid
flowchart LR
    ini["accounts.acco_initial_amount"]
    inc["Σ income.inco_amount"]
    exp["Σ expense.expe_amount"]
    tin["Σ transfer.tran_amount<br/>(destino)"]
    tout["Σ transfer.tran_amount<br/>(origen)"]
    bal["balance = initial + inc − exp + tin − tout"]
    ini --> bal
    inc --> bal
    exp --> bal
    tin --> bal
    tout --> bal
```

Las cinco sumas son `NUMERIC` en Postgres: la aritmética es decimal exacta,
sin `double`. La query completa está en
`apps/api/src/infrastructure/kysely/account-repository.ts:KyselyAccountRepository.listByUser`
(que además filtra por `acco_user_id` y `acco_deleted_at IS NULL`); la
pertenencia de una cuenta al usuario, en cambio, se valida en el caso de uso
con `apps/api/src/application/shared/finance-validation.ts:assertOwnedAccount`.

> Inferred: la ausencia de una columna de balance es deliberada ("saldos
> calculados, no mutados", según los comentarios de
> `apps/api/src/domain/ports/account-repository.ts` y
> `packages/contract/src/finance/contracts.ts`): así no puede quedar un saldo
> desincronizado de sus movimientos.

## Dependencias

**Usa**:

- **Auth** — el `userId` de todos los procedimientos sale de la sesión
  (`apps/api/src/http/request-user.ts:requireUserId`). Toda la feature
  está detrás de un login con OTP; ver [Autenticación](../../security/auth.md).
- **Config (monedas)** — el catálogo de monedas es la tabla global `currency`
  (`curr_name`, `curr_symbol`, `curr_decimals`), que **no tiene `user_id`**:
  lo que crea un usuario lo ven todos
  (`apps/api/src/domain/ports/currency-repository.ts`). Las tres pantallas lo
  leen por el contexto `config`
  (`apps/web/app/shared/composables/use-finance-catalogs.ts:loadCatalogs` →
  `listCurrencies`) y de ahí salen el símbolo y el nombre de la moneda.
- **Types / Categories** — **relación de catálogo, no de datos**: el esquema
  contempla tipos de los módulos `incomes` y `expenses`
  (`types.type_modules`, conjunto cerrado `{tasks, incomes, expenses, time}`
  en `apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts`),
  pero **ninguna tabla financiera tiene columna ni FK hacia `types` o
  `categories`**: `income.inco_category` y `expense.expe_category` son
  `TEXT` libre. Ver [Datos](data.md#entidades-que-no-se-relacionan-con-las-finanzas).
- **Clients** — **ninguna relación**: `client` (`002_tasks.ts`) no es
  referenciada por `income`, `expense`, `transfer` ni `accounts`. El
  movimiento financiero no tiene columna de cliente.

**Usada por**:

- **Dashboard** — carga ingresos y gastos por ventana de fechas y arma los
  totales por moneda y la serie del gráfico
  (`apps/web/app/shared/composables/use-dashboard.ts` →
  `listIncomesInWindow` / `listExpensesInWindow`).
- **Schedules (pagos recurrentes)** — la tabla `schedule` apunta a una
  cuenta: `sche_acco_id UUID NOT NULL REFERENCES accounts(acco_id)` y
  `sche_currency_id` (`apps/api/src/infrastructure/kysely/migrations/006_schedules.ts`).
  Es la única otra tabla que depende de `accounts`.
- **El propio módulo `config`** — la pantalla de Config → Monedas administra
  el catálogo `currency` del que dependen las cuentas y los movimientos.

## Ciclo de vida de las entidades

**No hay documento de estados**: ninguna de las cuatro entidades tiene
columna de estado, enum ni máquina de estados. Verificado en las tres
migraciones de la feature y en la tabla `accounts`:

- `income` (`003_incomes.ts`), `expense` (`004_expenses.ts`) y `transfer`
  (`005_transfers.ts`) tienen **exactamente** las columnas de negocio
  (cuenta, monto, moneda, texto, fecha) más las de auditoría
  (`*_created_at`, `*_updated_at` — salvo en `transfer`—) y `*_deleted_at`.
- `accounts` (`001_initial.ts`) tiene `acco_created_at` y `acco_deleted_at`,
  y nada más de auditoría.

Lo que el código sí ofrece es un **borrado lógico** (soft delete): el
borrado escribe `*_deleted_at = NOW()` y las queries de listado y de
lectura filtran `*_deleted_at IS NULL`
(`apps/api/src/infrastructure/kysely/income-repository.ts:softDelete` y sus
equivalentes). Por lo tanto las entidades financieras **no son inmutables**:
existen `UpdateIncome`, `UpdateExpense` y `UpdateTransfer`, que editan la
fila en el sitio y sólo tocan los campos enviados (update parcial).

Dos matices que quedan fuera del modelo de estados:

- `transfer` **no tiene `tran_updated_at`**: su tabla sólo lleva
  `tran_created_at` y `tran_deleted_at` (`005_transfers.ts`), aunque el
  repositorio y el contrato sí manejan un update.
- `accounts.acco_deleted_at` existe y las queries lo filtran, pero **ningún
  código lo escribe**: la API sólo expone `accounts.list` y
  `accounts.create` (`packages/contract/src/finance/contracts.ts:accountsContract`).
  No hay borrado de cuentas.

## Hallazgos y preguntas abiertas

- **Sin verificación de saldo**: ni `CreateExpense` ni `CreateTransfer`
  comprueban que la cuenta tenga saldo suficiente
  (`apps/api/src/application/expenses/create-expense.ts`,
  `apps/api/src/application/transfers/create-transfer.ts`). El `TransferDrawer`
  sólo **previsualiza** el saldo resultante
  (`apps/web/app/ui/organisms/finance-drawers/transfer-drawer.vue`). Una
  transferencia puede dejar la cuenta en negativo. *Open question (owner:
  producto):* ¿debe la API rechazar un gasto o una transferencia sin saldo?
- **El comentario de `CreateIncome` promete una traducción que el código no
  hace**: el docstring dice que un `CHECK` de la base que rechace el INSERT se
  traduce a `InvalidIncomeInput`, pero `CreateIncome.execute` devuelve
  `incomeRepository.insert(...)` sin `try`/`catch`
  (`apps/api/src/application/incomes/create-income.ts:64`). En la práctica
  ese fallo sale como **500 `INTERNAL_SERVER_ERROR`**, no como 400.
- **La categoría no existe en el contrato de ingresos**: `createIncome` y
  `updateIncome` del adaptador web no mandan `inco_category`
  (`apps/web/app/infrastructure/finance/orpc-finance.ts`), y el
  `IncomeDrawer` no tiene campo de categoría. La columna y el filtro por
  categoría existen en la API, pero **desde la UI un ingreso nunca tiene
  categoría**. *Open question (owner: frontend):* ¿se agrega el campo al
  drawer de ingresos como en el de gastos?
- **Los tres `get` pueden dar 404 por un movimiento que sí existe**: el
  procedimiento `get` lista hasta 100 movimientos ordenados por fecha
  descendente y busca el id entre ellos
  (`apps/api/src/http/transfers/transfers-routes.ts:get`, y sus gemelos de
  ingresos y gastos), así que un movimiento más antiguo que los 100 más
  recientes no se encuentra. El cliente web no usa `get` (sólo `list`,
  `create`, `update`, `remove`).
- **El `list` del API y el filtro del frontend no coinciden**: el backend
  busca con `ILIKE` en descripción **y** categoría
  (`apps/api/src/infrastructure/kysely/income-repository.ts:list`), pero
  `useIncomes` filtra en el cliente **sólo por descripción**
  (`apps/web/app/shared/composables/use-incomes.ts:visibleIncomes`). El
  buscador de la pantalla de ingresos no encuentra por categoría aunque la
  API sí lo haga.
- **Sin idempotencia**: no hay clave de idempotencia ni reintentos en
  ningún camino de la feature; un reintento tras un timeout de red puede
  duplicar el movimiento (ver [Flujos](flows.md)).

## Ver también

- [Datos](data.md) — modelo de datos, diccionario y reglas de dinero.
- [Flujos](flows.md) — registrar un ingreso, un gasto y una transferencia.
- [Contrato del wire](../../api/rpc-contract.md) — los schemas de entrada y
  salida de los cuatro contextos.
- [Catálogo de errores](../../operations/errors.md) — `code` → status HTTP.
- [Clasificación de datos](../../security/data-classification.md) — los datos
  financieros son **restringidos** y se borran en soft.
- [Contenedores (C4 nivel 2)](../../architecture/c4-containers.md) ·
  [Autenticación](../../security/auth.md) ·
  [Tasks](../tasks/README.md) · [Projects](../projects/README.md).
