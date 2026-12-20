---
title: Finanzas — flujos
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
  - apps/api/src/http/error-mapping.ts
  - apps/api/src/http/request-user.ts
  - apps/api/src/application/incomes/create-income.ts
  - apps/api/src/application/expenses/create-expense.ts
  - apps/api/src/application/transfers/create-transfer.ts
  - apps/api/src/application/transfers/update-transfer.ts
  - apps/api/src/application/shared/finance-validation.ts
  - apps/api/src/application/shared/money.ts
  - apps/api/src/infrastructure/kysely/income-repository.ts
  - apps/api/src/infrastructure/kysely/expense-repository.ts
  - apps/api/src/infrastructure/kysely/transfer-repository.ts
  - packages/contract/src/finance/contracts.ts
  - packages/contract/src/shared/money/index.ts
verified: 340e51f
status: current
---

# Flujos

Los tres flujos de alta comparten la misma forma: **drawer → vista →
composable → adaptador oRPC → procedimiento → caso de uso → validación
compartida → repositorio → PostgreSQL**, y vuelven por el mismo camino. Lo
que cambia entre ellos es el conjunto de validaciones.

## Registrar un ingreso

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as IncomeDrawer
    participant V as IncomesView
    participant C as useIncomes
    participant A as orpc-finance.ts
    participant R as oRPC incomes.create
    participant UC as CreateIncome
    participant VAL as finance-validation
    participant REPO as Repositorios kysely
    participant DB as PostgreSQL

    U->>V: "Nuevo ingreso" (URL ?drawer=new)
    V->>D: abre el drawer
    U->>D: monto, cuenta, fecha y nota
    D->>D: moneda derivada de la cuenta; monto con coma → punto; valida /^\d+(\.\d{1,4})?$/ y > 0
    U->>D: Guardar
    D->>V: emit submit {accountId, amount, currencyId, description, date}
    V->>C: add(values)
    C->>A: createIncome(input)
    A->>R: POST /rpc/incomes/create {json: {...}}
    R->>R: requireUserId(context) — el userId sale de la sesión
    R->>UC: execute({userId, accountId, amount, currencyId, description, date})
    UC->>UC: amount = normalizeAmount(amount.trim())
    UC->>UC: description ≤ 500 y category ≤ 100
    UC->>VAL: validateAccountAndCurrency({userId, accountId, currencyId})
    VAL->>REPO: accountRepository.findById({userId, accountId})
    REPO->>DB: SELECT accounts WHERE acco_user_id = userId AND acco_id = accountId
    DB-->>REPO: fila o nada
    alt la cuenta no existe o es de otro usuario
        VAL-->>UC: InvalidIncomeInput("account does not belong to the user")
        UC-->>R: error de dominio
        R-->>A: 400 {code: "INVALID_INCOME_INPUT"}
    else la cuenta es del usuario
        VAL->>REPO: currencyRepository.findById(currencyId)
        DB-->>VAL: fila o nada
        alt la moneda no existe
            VAL-->>UC: InvalidIncomeInput("currency does not exist")
            UC-->>R: error de dominio
            R-->>A: 400 {code: "INVALID_INCOME_INPUT"}
        else la moneda no es la de la cuenta
            VAL-->>UC: InvalidIncomeInput("the movement currency must match the account currency")
            UC-->>R: error de dominio
            R-->>A: 400 {code: "INVALID_INCOME_INPUT"}
        else todo ok
            VAL-->>UC: AccountRow
            UC->>REPO: insert({userId, accountId, amount, currencyId, description, category, date})
            REPO->>DB: INSERT income (inco_date = date::date)
            alt el CHECK inco_amount > 0 rechaza la fila
                DB-->>REPO: error del driver (no es un code de dominio)
                REPO-->>UC: excepción
                UC-->>R: error desconocido
                R-->>A: 500 {code: "INTERNAL_SERVER_ERROR"}
            else ok
                DB-->>REPO: fila insertada
                REPO-->>UC: IncomeRow
                UC-->>R: IncomeRow
                R-->>A: wire inco_* (snake_case)
                A-->>C: Income (camelCase, amount = Number(...))
                C->>C: incomes.value = [created, ...incomes.value]
                C-->>V: Income
                V->>V: closeDrawer() — la URL pierde ?drawer
            end
        end
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión válida | `apps/api/src/http/request-user.ts:requireUserId` | 401 `UNAUTHORIZED` | El `catch` de `incomes.vue:submitIncome` deja `drawerError = "incomes.saveError"` y el drawer muestra ese mensaje |
| Monto con más de 4 decimales, con letras, o ≤ 0; fecha que no es `YYYY-MM-DD` o que no existe (31 de febrero); ids que no son UUID; `description` > 500; `category` > 100 | Contrato (`packages/contract/src/finance/contracts.ts`, `packages/contract/src/shared/money/index.ts`) | 400 (`VALIDATION_ERROR` / `HTTP_ERROR` de `mapDomainErrorToStatus`) | Ídem (el frontend ya evita la mayoría con su propio regex, pero la diferencia es entre la coma y el punto) |
| La cuenta no existe, es de otro usuario o está borrada | `finance-validation.ts:assertOwnedAccount` | 400 `INVALID_INCOME_INPUT` | Ídem |
| La moneda no existe | `finance-validation.ts:assertCurrencyExists` | 400 `INVALID_INCOME_INPUT` | Ídem |
| La moneda del movimiento no es la de la cuenta | `finance-validation.ts:assertCurrencyMatchesAccount` | 400 `INVALID_INCOME_INPUT` | Ídem — la UI lo evita: el drawer deriva la moneda de la cuenta |
| El `CHECK inco_amount > 0` de la base rechaza la fila | `KyselyIncomeRepository.insert` (`executeTakeFirstOrThrow`) | 500 `INTERNAL_SERVER_ERROR` | Ídem. El docstring de `CreateIncome` promete traducirlo a `InvalidIncomeInput`, pero el código no lo hace (ver [README](README.md#hallazgos-y-preguntas-abiertas)) |
| Error de base de datos | — | 500 `INTERNAL_SERVER_ERROR` (el detalle no se filtra al cliente) | Ídem |

**No hay idempotencia ni reintentos**: cada "Guardar" es un `POST` y el
frontend no reintenta (`apps/web/app/ui/views/incomes.vue:submitIncome`).
Un timeout de red deja al usuario con la duda de si el ingreso se grabó, y
reintentar a mano puede duplicarlo.

**El frontend no filtra por categoría**: `useIncomes.visibleIncomes` busca
sólo en la descripción, aunque la API busque en descripción **y** categoría
(`apps/api/src/infrastructure/kysely/income-repository.ts:list`).

## Registrar un gasto

El flujo es el mismo con tres diferencias: el gasto tiene **categoría** y
**comprobante** (`receiptUrl`), y la cuenta es la **origen** (de la que sale
la plata) en lugar del destino.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as ExpenseDrawer
    participant V as ExpensesView
    participant C as useExpenses
    participant A as orpc-finance.ts
    participant R as oRPC expenses.create
    participant UC as CreateExpense
    participant VAL as finance-validation
    participant REPO as Repositorios kysely
    participant DB as PostgreSQL

    U->>V: "Nuevo gasto" (URL ?drawer=new)
    V->>D: abre el drawer
    U->>D: monto, cuenta, categoría (datalist), comprobante y fecha
    D->>D: moneda derivada de la cuenta; monto con coma → punto; valida /^\d+(\.\d{1,4})?$/ y > 0
    U->>D: Guardar
    D->>V: emit submit {accountId, amount, currencyId, description, category, receiptUrl, date}
    V->>C: add(values)
    C->>A: createExpense(input)
    A->>R: POST /rpc/expenses/create {json: {...}}
    R->>R: requireUserId(context)
    R->>UC: execute({userId, accountId, amount, currencyId, description, category, receiptUrl, date})
    UC->>UC: amount = normalizeAmount(amount.trim())
    UC->>UC: description ≤ 500, category ≤ 100, receiptUrl ≤ 2000
    UC->>VAL: validateAccountAndCurrency({userId, accountId, currencyId})
    VAL->>REPO: accountRepository.findById({userId, accountId})
    DB-->>VAL: fila o nada
    alt la cuenta no es del usuario
        VAL-->>UC: InvalidExpenseInput("account does not belong to the user")
        UC-->>R: error de dominio
        R-->>A: 400 {code: "INVALID_EXPENSE_INPUT"}
    else la moneda no existe o no es la de la cuenta
        VAL-->>UC: InvalidExpenseInput("currency does not exist" / "...must match the account currency")
        UC-->>R: error de dominio
        R-->>A: 400 {code: "INVALID_EXPENSE_INPUT"}
    else todo ok
        VAL-->>UC: AccountRow
        UC->>REPO: insert({..., receiptUrl})
        REPO->>DB: INSERT expense (expe_date = date::date)
        DB-->>REPO: fila insertada
        REPO-->>UC: ExpenseRow
        UC-->>R: ExpenseRow
        R-->>A: wire expe_*
        A-->>C: Expense (camelCase)
        C->>C: expenses.value = [created, ...expenses.value]
        C-->>V: Expense
        V->>V: closeDrawer()
    end
```

Caminos de falla (los del ingreso, más los propios):

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| `receiptUrl` que no es una URL válida o de más de 2000 caracteres | `expenseReceiptUrlSchema` (contrato) | 400 de validación | `expenses.saveError` en el drawer |
| `category` de más de 100 caracteres | `categorySchema` (contrato) y `CreateExpense.execute` | 400 | Ídem |
| **Saldo insuficiente** | — | — | **No hay comprobación**: la API no valida que la cuenta tenga saldo. Ninguna de las tres pantallas de catálogo muestra el saldo de la cuenta: el usuario no ve el saldo disponible mientras carga (sólo aparece en el drawer de transferencia y en el dashboard) |

Igual que en el ingreso: sin idempotencia, sin reintentos, y el `CHECK
expe_amount > 0` de la base saldría como 500 si llegara a dispararse.

## Transferir plata entre dos cuentas

Es el camino más delicado por una razón concreta: **el saldo de una cuenta
no se muta**. Un traslado no toca dos saldos, escribe **una fila** en
`transfer`, y los dos saldos afectados se recalculan después, en la query de
cuentas. Por eso **no hay transacción de base de datos**: el use case no usa
el `TransactionManager` (que sí usan `auth` y `tasks`), y antes del INSERT
sólo hay lecturas.

```mermaid
sequenceDiagram
    autonumber
    actor U as Usuario
    participant D as TransferDrawer
    participant V as TransfersView
    participant C as useTransfers
    participant A as orpc-finance.ts
    participant R as oRPC transfers.create
    participant UC as CreateTransfer
    participant VAL as finance-validation
    participant REPO as Repositorios kysely
    participant DB as PostgreSQL

    U->>V: "Nueva transferencia" (URL ?drawer=new)
    V->>D: abre el drawer
    U->>D: elige origen y destino, carga el monto y la fecha
    D->>D: moneda derivada de la cuenta de ORIGEN; previsualiza saldo origen − monto y destino + monto
    D->>D: avisa si las dos cuentas están en monedas distintas (no bloquea el envío)
    D->>D: canSubmit exige monto > 0, origen ≠ destino y fecha no vacía
    U->>D: Guardar
    D->>V: emit submit {fromAccountId, toAccountId, amount, currencyId, description, date}
    V->>C: add(values)
    C->>A: createTransfer(input)
    A->>R: POST /rpc/transfers/create {json: {...}}
    R->>R: requireUserId(context)
    R->>UC: execute({userId, fromAccountId, toAccountId, amount, currencyId, description, date})
    UC->>UC: if fromAccountId === toAccountId → InvalidTransferInput("from and to accounts must differ")
    UC->>UC: description ≤ 500
    UC->>VAL: validateTransferAccountAndCurrency({userId, fromAccountId, toAccountId, currencyId})
    VAL->>REPO: accountRepository.findById({userId, fromAccountId})
    DB-->>VAL: fila o nada
    VAL->>REPO: accountRepository.findById({userId, toAccountId})
    DB-->>VAL: fila o nada
    alt alguna de las dos cuentas no es del usuario
        VAL-->>UC: InvalidTransferInput("account does not belong to the user")
        UC-->>R: error de dominio
        R-->>A: 400 {code: "INVALID_TRANSFER_INPUT"}
    else las dos cuentas son del usuario
        VAL->>REPO: currencyRepository.findById(currencyId)
        DB-->>VAL: fila o nada
        alt la moneda no existe
            VAL-->>UC: InvalidTransferInput("currency does not exist")
            UC-->>R: error de dominio
            R-->>A: 400 {code: "INVALID_TRANSFER_INPUT"}
        else la moneda no es la de las DOS cuentas
            VAL-->>UC: InvalidTransferInput("the transfer currency must match the currency of both accounts")
            UC-->>R: error de dominio
            R-->>A: 400 {code: "INVALID_TRANSFER_INPUT"}
        else todo ok
            VAL-->>UC: void
            UC->>REPO: insert({userId, fromAccountId, toAccountId, amount, currencyId, description, date})
            REPO->>DB: INSERT transfer (una sola fila, tran_date = date::date)
            alt el CHECK tran_from_acco_id != tran_to_acco_id o tran_amount > 0 rechaza la fila
                DB-->>REPO: error del driver
                REPO-->>UC: excepción
                UC-->>R: error desconocido
                R-->>A: 500 {code: "INTERNAL_SERVER_ERROR"}
            else ok
                DB-->>REPO: fila insertada
                REPO-->>UC: TransferRow
                UC-->>R: TransferRow
                R-->>A: wire tran_*
                A-->>C: Transfer (camelCase)
                C->>C: transfers.value = [created, ...transfers.value]
                C-->>V: Transfer
                V->>V: closeDrawer()
            end
        end
    end
```

Caminos de falla:

| Falla | Dónde | Respuesta | Qué ve el usuario |
|---|---|---|---|
| Sin sesión | `requireUserId` | 401 `UNAUTHORIZED` | `transfers.saveError` en el drawer |
| Origen = destino | `CreateTransfer.execute` (y el `CHECK chk_transfer_different_accounts` de `005_transfers.ts`) | 400 `INVALID_TRANSFER_INPUT` | El drawer ya lo bloquea (`sameAccount`); el mensaje sale del servidor si se llega igual |
| Alguna de las dos cuentas no es del usuario o no existe | `finance-validation.ts:assertOwnedAccount` (dos veces) | 400 `INVALID_TRANSFER_INPUT` | `transfers.saveError` |
| La moneda no existe | `finance-validation.ts:assertCurrencyExists` | 400 `INVALID_TRANSFER_INPUT` | Ídem |
| La moneda no es la de las dos cuentas | `finance-validation.ts:validateTransferAccountAndCurrency` | 400 `INVALID_TRANSFER_INPUT` | El drawer **avisa** pero **no bloquea** (`differentCurrency`): el error llega del servidor |
| Monto ≤ 0 o con más de 4 decimales; fecha inválida | Contrato | 400 de validación | Ídem |
| El `CHECK` de la base rechaza la fila | `KyselyTransferRepository.insert` | 500 `INTERNAL_SERVER_ERROR` | Ídem |
| **Saldo insuficiente en el origen** | — | — | **No se valida en ningún lado**: la API no mira el balance y el drawer sólo previsualiza. Se puede transferir más de lo que hay y dejar la cuenta en negativo |

Qué pasa si falla a mitad de camino:

- **Antes del INSERT** (validaciones): sólo hubo lecturas, no se escribió
  nada. La transferencia no queda a medio crear.
- **En el INSERT**: es **una sola sentencia** contra Postgres, atómica. Si
  falla, no queda nada escrito: no hay estado parcial que deshacer.
- **Después del INSERT**: la fila existe y las dos cuentas quedan
  consistentes por construcción, porque **el saldo no se guarda**: se
  recalcula sumando los movimientos
  (`apps/api/src/infrastructure/kysely/account-repository.ts:KyselyAccountRepository.listByUser`).
  Un traslado affecta el saldo de origen (`−`) y el de destino (`+`) en la
  misma lectura, así que no puede quedar un saldo actualizado y el otro no.

> Inferred: la decisión de no mutar saldos es lo que hace que la
> transferencia no necesite transacción de base de datos: la consistencia
> está garantizada por la derivación, no por el aislamiento.

Observaciones:

- **Sin idempotencia ni reintentos**: si el INSERT se ejecutó y la respuesta
  se perdió (timeout de red), reintentar a mano **crea una segunda
  transferencia** con el mismo monto. No hay clave de idempotencia en el
  contrato ni en la API.
- **La actualización de una transferencia revalida las dos cuentas**: si el
  update cambia origen, destino o moneda, `UpdateTransfer.execute` busca la
  fila actual y llama a `validateTransferCurrencyChange`, que vuelve a exigir
  que las dos cuentas sean del usuario y estén en la moneda del traslado. Si
  el update **no** toca ninguna de las tres, no se valida nada
  (`finance-validation.ts:validateTransferCurrencyChange`).
- **El saldo que ve el usuario antes de confirmar es una previsualización**
  calculada en el cliente con el balance que带来 la API
  (`apps/web/app/ui/organisms/finance-drawers/transfer-drawer.vue`); la API
  no lo devuelve ni lo valida.

## Actualizar y borrar un movimiento

No tienen diagrama propio porque son el mismo camino que el alta con dos
diferencias:

- **Update** (`income.update`, `expense.update`, `transfer.update`): es
  **parcial** — sólo se escriben los campos enviados
  (`KyselyIncomeRepository.update` arma el `SET` campo por campo). El wire
  usa `.optional()` en cada campo (`packages/contract/src/finance/contracts.ts`).
  Si el update cambia la cuenta o la moneda, el caso de uso revalida la
  pareja cuenta/moneda antes de escribir (`validateMovementCurrencyChange`,
  `validateTransferCurrencyChange`). Si la fila no existe o no es del
  usuario, el repositorio no actualiza nada y el error se traduce a
  `INCOME_NOT_FOUND` / `EXPENSE_NOT_FOUND` / `TRANSFER_NOT_FOUND` (404).
- **Remove** (`income.remove`, `expense.remove`, `transfer.remove`): es un
  **soft delete**: `UPDATE … SET *_deleted_at = NOW() WHERE … AND
  *_deleted_at IS NULL`. Si la fila no existe o ya estaba borrada, el
  `executeTakeFirstOrThrow` del repositorio tira y el caso de uso lo
  traduce a `*_NOT_FOUND` (404). **Borrar dos veces no es idempotente**: la
  segunda devuelve 404.

Las **cuentas no tienen update ni remove**: la API sólo expone
`accounts.list` y `accounts.create`
(`packages/contract/src/finance/contracts.ts:accountsContract`).

## Ver también

- [README](README.md) · [Datos](data.md) ·
  [Catálogo de errores](../../operations/errors.md) ·
  [Autenticación](../../security/auth.md) ·
  [Contrato del wire](../../api/rpc-contract.md).
