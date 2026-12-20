---
title: Finanzas — modelo de datos
owner: TBD
sources:
  - apps/api/src/infrastructure/kysely/migrations/001_initial.ts
  - apps/api/src/infrastructure/kysely/migrations/003_incomes.ts
  - apps/api/src/infrastructure/kysely/migrations/004_expenses.ts
  - apps/api/src/infrastructure/kysely/migrations/005_transfers.ts
  - apps/api/src/infrastructure/kysely/migrations/006_schedules.ts
  - apps/api/src/infrastructure/kysely/migrations/010b_type_modules_time.ts
  - apps/api/src/infrastructure/kysely/database.ts
  - apps/api/src/infrastructure/kysely/account-repository.ts
  - apps/api/src/infrastructure/kysely/income-repository.ts
  - apps/api/src/infrastructure/kysely/expense-repository.ts
  - apps/api/src/infrastructure/kysely/transfer-repository.ts
  - apps/api/src/infrastructure/kysely/_mappers.ts
  - apps/api/src/domain/ports/account-repository.ts
  - apps/api/src/domain/ports/income-repository.ts
  - apps/api/src/domain/ports/expense-repository.ts
  - apps/api/src/domain/ports/transfer-repository.ts
  - apps/api/src/domain/ports/currency-repository.ts
  - apps/api/src/application/shared/money.ts
  - apps/api/src/application/shared/finance-validation.ts
  - packages/contract/src/finance/contracts.ts
  - packages/contract/src/shared/money/index.ts
  - apps/web/app/domain/finance/entities.ts
  - apps/web/app/infrastructure/finance/orpc-finance.ts
verified: 340e51f
status: current
---

# Modelo de datos

## Entidades

```mermaid
erDiagram
    USER ||--o{ ACCOUNTS : "acco_user_id"
    USER ||--o{ INCOME : "inco_user_id"
    USER ||--o{ EXPENSE : "expe_user_id"
    USER ||--o{ TRANSFER : "tran_user_id"
    CURRENCY ||--o{ ACCOUNTS : "acco_curr_id"
    CURRENCY ||--o{ INCOME : "inco_currency_id"
    CURRENCY ||--o{ EXPENSE : "expe_currency_id"
    CURRENCY ||--o{ TRANSFER : "tran_currency_id"
    ACCOUNTS ||--o{ INCOME : "inco_acco_id"
    ACCOUNTS ||--o{ EXPENSE : "expe_acco_id"
    ACCOUNTS ||--o{ TRANSFER : "tran_from_acco_id"
    ACCOUNTS ||--o{ TRANSFER : "tran_to_acco_id"

    ACCOUNTS {
        uuid acco_id PK
        uuid acco_user_id FK
        text acco_name
        text acco_icon
        text acco_color
        uuid acco_curr_id FK
        numeric acco_initial_amount
        timestamptz acco_created_at
        timestamptz acco_deleted_at
    }
    CURRENCY {
        uuid curr_id PK
        text curr_name
        text curr_symbol
        smallint curr_decimals
    }
    INCOME {
        uuid inco_id PK
        uuid inco_user_id FK
        uuid inco_acco_id FK
        numeric inco_amount
        uuid inco_currency_id FK
        text inco_description
        text inco_category
        date inco_date
        timestamptz inco_created_at
        timestamptz inco_updated_at
        timestamptz inco_deleted_at
    }
    EXPENSE {
        uuid expe_id PK
        uuid expe_user_id FK
        uuid expe_acco_id FK
        numeric expe_amount
        uuid expe_currency_id FK
        text expe_description
        text expe_category
        date expe_date
        text expe_receipt_url
        timestamptz expe_created_at
        timestamptz expe_updated_at
        timestamptz expe_deleted_at
    }
    TRANSFER {
        uuid tran_id PK
        uuid tran_user_id FK
        uuid tran_from_acco_id FK
        uuid tran_to_acco_id FK
        numeric tran_amount
        uuid tran_currency_id FK
        text tran_description
        date tran_date
        timestamptz tran_created_at
        timestamptz tran_deleted_at
    }
    USER {
        uuid user_id PK
    }
```

Las dos relaciones de `TRANSFER` hacia `ACCOUNTS` son **la misma tabla por
los dos lados**: `tran_from_acco_id` (de dónde sale la plata) y
`tran_to_acco_id` (a dónde entra). La base no puede impedir que las dos
cuentas sean distintas — eso lo hace el `CHECK`
`chk_transfer_different_accounts` (`005_transfers.ts:31`).

El diagrama **no** incluye `client`, `types` ni `categories`: ninguna tabla
financiera tiene FK hacia ellas (ver
[Entidades que no se relacionan con las finanzas](#entidades-que-no-se-relacionan-con-las-finanzas)).

## Diccionario de datos

### `accounts` — las cuentas de dinero

Migración: `001_initial.ts` (creación, tabla `accounts`).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `acco_id` | `UUID` PK | Identificador de la cuenta | UUID generado por `gen_random_uuid()` | — | `KyselyAccountRepository.insert` |
| `acco_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño de la cuenta | — | — | `KyselyAccountRepository.insert` |
| `acco_name` | `TEXT` NOT NULL | Nombre visible de la cuenta | 1–100 caracteres (`acco_name` en `packages/contract/src/finance/contracts.ts:createAccountInputSchema`); no vacío tras trim (`CreateAccount.execute`) | — | `CreateAccount.execute` |
| `acco_icon` | `TEXT` NULL | Icono de la cuenta | Libre. La convención del frontend es `bank` \| `wallet` \| `cash` (`ACCOUNT_ICONS`, `apps/web/app/domain/finance/entities.ts`); `null` = sin icono | — | `CreateAccount.execute` |
| `acco_color` | `TEXT` NULL | Color de la paleta de datos | Hex de la paleta de 8 swatches (`ACCOUNT_COLORS`, `apps/web/app/domain/finance/entities.ts`); `null` = color de fallback `#64748b` | — | `CreateAccount.execute` |
| `acco_curr_id` | `UUID` NOT NULL FK → `currency(curr_id)` | **Moneda de la cuenta**: todo movimiento de esta cuenta tiene que estar en esta moneda | Debe existir en `currency` | — | `CreateAccount.execute` (valida con `currencyRepository.findById`) |
| `acco_initial_amount` | `NUMERIC(19, 4)` NOT NULL DEFAULT 0 | Saldo inicial de la cuenta | Decimal ≥ 0 con hasta 4 decimales (`decimalAmountSchema("initial amount", true)`); la API también exige `^\d+(\.\d{1,4})?$` y `>= 0` (`CreateAccount.execute`) | NUMERIC(19,4): hasta 15 dígitos enteros + 4 decimales | `CreateAccount.execute` |
| `acco_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta de la cuenta | — | — | `KyselyAccountRepository.insert` (reloj del repositorio) |
| `acco_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = viva. **Ninguna query del código escribe esta columna**: no hay endpoint de borrado de cuentas | — | Nadie |

**No existe columna de balance.** `acco_balance` es un valor **calculado**
en `KyselyAccountRepository.listByUser`:
`acco_initial_amount + Σ ingresos − Σ gastos + Σ transferencias entrantes − Σ
transferencias salientes`, sobre movimientos con `*_deleted_at IS NULL` y
del mismo usuario. El `KyselyAccountRepository.insert` devuelve
`balance = initialAmount` y `findById` **también** devuelve
`balance = initialAmount` (no recalcula), porque esa fila se usa para
validar, no para mostrar.

### `currency` — el catálogo global de monedas

Migración: `001_initial.ts` (creación + seed).

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `curr_id` | `UUID` PK | Identificador de la moneda | UUID | — | `KyselyCurrencyRepository.insert` (o el seed de la migración) |
| `curr_name` | `TEXT` NOT NULL | Nombre de la moneda | 1–255 caracteres tras trim (`CreateCurrency.execute`) | — | `CreateCurrency.execute` (feature `config`) |
| `curr_symbol` | `TEXT` NOT NULL | Símbolo con el que se muestra el monto | 1–4 caracteres tras trim (`CreateCurrency.execute`) | — | `CreateCurrency.execute` (feature `config`) |
| `curr_decimals` | `SMALLINT` NOT NULL DEFAULT 2 | Decimales **de presentación** de la moneda | Entero 0–6 (`CreateCurrency.execute`) | Decimales de pantalla; **no** escala el monto guardado | `CreateCurrency.execute` (feature `config`) |

La tabla **no tiene `user_id`**: es global, lo que un usuario crea lo ven
todos (`apps/api/src/domain/ports/currency-repository.ts`). El seed de la
migración inserta una moneda: `'Peso argentino'`, símbolo `'$'`, 2 decimales.

### `income` — plata que entra a una cuenta

Migración: `003_incomes.ts`.

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `inco_id` | `UUID` PK | Identificador del ingreso | `gen_random_uuid()` | — | `KyselyIncomeRepository.insert` |
| `inco_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño del movimiento | — | — | `KyselyIncomeRepository.insert` |
| `inco_acco_id` | `UUID` NOT NULL FK → `accounts(acco_id)` | **Cuenta destino** (la que recibe la plata) | Debe existir y ser del usuario (`assertOwnedAccount`) | — | `CreateIncome.execute`, `UpdateIncome.execute` |
| `inco_amount` | `NUMERIC(19, 4)` NOT NULL **CHECK (> 0)** | Monto del ingreso | Mayor que cero. El contrato lo exige antes (`decimalAmountSchema("amount", false)`) y la base lo vuelve a exigir con el `CHECK` | NUMERIC(19,4): hasta 15 dígitos enteros + 4 decimales | `CreateIncome.execute` (tras `normalizeAmount`), `UpdateIncome.execute` |
| `inco_currency_id` | `UUID` NOT NULL FK → `currency(curr_id)` | Moneda del movimiento | Debe existir **y ser la misma que la de `inco_acco_id`** (`validateAccountAndCurrency`) | — | `CreateIncome.execute`, `UpdateIncome.execute` |
| `inco_description` | `TEXT` NULL | Concepto del ingreso | `null` o hasta 500 caracteres (`descriptionSchema`; revalidado en `CreateIncome.execute`) | — | `CreateIncome.execute`, `UpdateIncome.execute` |
| `inco_category` | `TEXT` NULL | Categoría **libre** | `null` o hasta 100 caracteres (`categorySchema`). Sin FK a `categories` | — | `CreateIncome.execute`, `UpdateIncome.execute` — pero **la UI nunca la manda** (ver [README](README.md#hallazgos-y-preguntas-abiertas)) |
| `inco_date` | `DATE` NOT NULL | Fecha del movimiento | `YYYY-MM-DD` y fecha real del calendario (`calendarDateSchema`); se castea con `${date}::date` para que la zona horaria no corra el día | Días (sin hora) | `CreateIncome.execute`, `UpdateIncome.execute` |
| `inco_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `DEFAULT` de la base |
| `inco_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | `KyselyIncomeRepository.insert` (`NOW()`) y `KyselyIncomeRepository.update` (`new Date()`) |
| `inco_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = vivo. Todas las queries filtran `inco_deleted_at IS NULL` | — | `KyselyIncomeRepository.softDelete` |

Índices (`003_incomes.ts`): `idx_income_user` (`inco_user_id` parcial sobre
no borrados), `idx_income_date` (`inco_user_id`, `inco_date DESC`, parcial) e
`idx_income_account` (`inco_acco_id`, parcial).

### `expense` — plata que sale de una cuenta

Migración: `004_expenses.ts`. Misma forma que `income`, con dos diferencias:
la cuenta `expe_acco_id` es la cuenta **origen** (sale la plata) y existe
`expe_receipt_url`.

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `expe_id` | `UUID` PK | Identificador del gasto | `gen_random_uuid()` | — | `KyselyExpenseRepository.insert` |
| `expe_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño del movimiento | — | — | `KyselyExpenseRepository.insert` |
| `expe_acco_id` | `UUID` NOT NULL FK → `accounts(acco_id)` | **Cuenta origen** (de la que sale la plata) | Debe existir y ser del usuario | — | `CreateExpense.execute`, `UpdateExpense.execute` |
| `expe_amount` | `NUMERIC(19, 4)` NOT NULL **CHECK (> 0)** | Monto del gasto | Mayor que cero (contrato + `CHECK`) | NUMERIC(19,4) | `CreateExpense.execute` (tras `normalizeAmount`), `UpdateExpense.execute` |
| `expe_currency_id` | `UUID` NOT NULL FK → `currency(curr_id)` | Moneda del movimiento | Debe existir **y ser la misma que la de `expe_acco_id`** | — | `CreateExpense.execute`, `UpdateExpense.execute` |
| `expe_description` | `TEXT` NULL | Concepto del gasto | `null` o hasta 500 caracteres | — | `CreateExpense.execute`, `UpdateExpense.execute` |
| `expe_category` | `TEXT` NULL | Categoría **libre** (el drawer la ofrece con `datalist`) | `null` o hasta 100 caracteres. Sin FK a `categories` | — | `CreateExpense.execute`, `UpdateExpense.execute`; el frontend sí la manda (`expense-drawer.vue`) |
| `expe_date` | `DATE` NOT NULL | Fecha del movimiento | `YYYY-MM-DD`, fecha real del calendario | Días | `CreateExpense.execute`, `UpdateExpense.execute` |
| `expe_receipt_url` | `TEXT` NULL | Link al comprobante | `null` o una URL de hasta 2000 caracteres (`expenseReceiptUrlSchema`) | — | `CreateExpense.execute`, `UpdateExpense.execute` |
| `expe_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `DEFAULT` de la base |
| `expe_updated_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Última modificación | — | — | `KyselyExpenseRepository.insert` y `.update` |
| `expe_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = vivo | — | `KyselyExpenseRepository.softDelete` |

Índices (`004_expenses.ts`): `idx_expense_user`, `idx_expense_date` e
`idx_expense_account`, los tres parciales sobre `expe_deleted_at IS NULL`.

### `transfer` — plata que pasa de una cuenta a otra

Migración: `005_transfers.ts`.

| Campo | Tipo | Significado | Valores válidos | Unidades / precisión | Quién lo escribe |
|---|---|---|---|---|---|
| `tran_id` | `UUID` PK | Identificador de la transferencia | `gen_random_uuid()` | — | `KyselyTransferRepository.insert` |
| `tran_user_id` | `UUID` NOT NULL FK → `user(user_id)` | Dueño del traslado | — | — | `KyselyTransferRepository.insert` |
| `tran_from_acco_id` | `UUID` NOT NULL FK → `accounts(acco_id)` | Cuenta **origen** | Debe existir y ser del usuario | — | `CreateTransfer.execute`, `UpdateTransfer.execute` |
| `tran_to_acco_id` | `UUID` NOT NULL FK → `accounts(acco_id)` | Cuenta **destino** | Debe existir, ser del usuario y **distinta** de la origen (`CHECK chk_transfer_different_accounts` + `CreateTransfer.execute`) | — | `CreateTransfer.execute`, `UpdateTransfer.execute` |
| `tran_amount` | `NUMERIC(19, 4)` NOT NULL **CHECK (> 0)** | Monto que se mueve | Mayor que cero (contrato + `CHECK`) | NUMERIC(19,4) | `CreateTransfer.execute` (tras `normalizeAmount`), `UpdateTransfer.execute` |
| `tran_currency_id` | `UUID` NOT NULL FK → `currency(curr_id)` | Moneda del traslado | Debe existir **y ser la de las DOS cuentas** (`validateTransferAccountAndCurrency`) | — | `CreateTransfer.execute`, `UpdateTransfer.execute` |
| `tran_description` | `TEXT` NULL | Concepto del traslado | `null` o hasta 500 caracteres | — | `CreateTransfer.execute`, `UpdateTransfer.execute` |
| `tran_date` | `DATE` NOT NULL | Fecha del traslado | `YYYY-MM-DD`, fecha real del calendario | Días | `CreateTransfer.execute`, `UpdateTransfer.execute` |
| `tran_created_at` | `TIMESTAMPTZ` NOT NULL DEFAULT NOW() | Alta | — | — | `DEFAULT` de la base |
| `tran_deleted_at` | `TIMESTAMPTZ` NULL | Soft delete | `null` = viva | — | `KyselyTransferRepository.softDelete` |

**La tabla no tiene `tran_updated_at`** (`005_transfers.ts`), aunque
`transfer` sí se puede actualizar: el `update` del repositorio no escribe
ninguna marca de tiempo.

Índices (`005_transfers.ts`): `idx_transfer_user` y `idx_transfer_date`, los
dos parciales sobre `tran_deleted_at IS NULL`.

### Columnas de otras tablas que apuntan a las finanzas

| Campo | Tipo | Entidad | Significado |
|---|---|---|---|
| `sche_acco_id` | `UUID` NOT NULL FK → `accounts(acco_id)` | `schedule` | Cuenta del pago recurrente (`006_schedules.ts`) |
| `sche_currency_id` | `UUID` NOT NULL FK → `currency(curr_id)` | `schedule` | Moneda del pago recurrente |

### Entidades que **no** se relacionan con las finanzas

| Entidad | Por qué no hay relación |
|---|---|
| `client` | La tabla se crea en `002_tasks.ts` y la referencian `task` (`task_clie_id`), `project` (`proj_clie_id`) y `type_categories_client`: **ninguna tabla financiera tiene columna de cliente**. Las migraciones `003_incomes.ts`, `004_expenses.ts` y `005_transfers.ts` no mencionan `client`, y `accounts` tampoco. |
| `types` | Tiene `type_modules` con los módulos `incomes` y `expenses` (`010b_type_modules_time.ts`), pero es un catálogo de la feature `config`: **ninguna tabla financiera lo referencia**. |
| `categories` | Igual que `types`: se relaciona con `types` por `cate_type_id`, no con las finanzas. La columna `inco_category` / `expe_category` es `TEXT` libre. |

> Inferred: los módulos `incomes` y `expenses` de `types.type_modules`
> anticipan un formulario de ingresos/gastos con tipo y categoría
> catalogados; el código leído no llega a usarlos — el drawer de gastos
> usa un `datalist` de texto libre.

## Reglas de dinero

**Moneda.** Cada cuenta tiene **una** moneda (`accounts.acco_curr_id`) y
cada movimiento tiene la suya (`*_currency_id`). El catálogo es la tabla
global `currency` (sin `user_id`), con `curr_symbol` para mostrar y
`curr_decimals` como dato de presentación. **No hay conversión de
moneda**: la API no tiene motor de cambio ni tipo de cambio en el código
leído. Por eso las validaciones exigen que el movimiento esté en la moneda
de su cuenta (`finance-validation.ts:assertCurrencyMatchesAccount`) y que
una transferencia esté en la moneda de **sus dos** cuentas
(`finance-validation.ts:validateTransferAccountAndCurrency`).

**Precisión.** El monto se guarda en `NUMERIC(19, 4)`: hasta **15 dígitos
enteros** y **4 decimales**. El límite está declarado una sola vez, en el
contrato: `AMOUNT_MAX_INTEGER_DIGITS = 15` y el patrón
`^\d+(\.\d{1,4})?$` (`packages/contract/src/shared/money/index.ts`). El
mismo contrato usan `accounts.acco_initial_amount` y `schedule.sche_amount`.

**Regla de redondeo: no hay redondeo en el backend.** El monto viaja como
**string decimal** de punta a punta (API, repositorios y wire oRPC); nunca
pasa por un `float` en el servidor. El contrato **rechaza** el monto con
más de 4 decimales en vez de redondearlo
(`decimalAmountSchema`: *"must be a decimal string with up to 4 fraction
digits"*), y la única transformación es de relleno:
`normalizeAmount` (`apps/api/src/application/shared/money.ts`) completa con
ceros a la derecha hasta 4 decimales y deja la parte entera intacta, a
propósito, porque `Number(...).toFixed(4)` convertiría *"999999999999999.9999"*
en *"1000000000000000.0000"* (fuera del rango de `NUMERIC(19,4)`) y perdería
dígitos en *"123456789012345.6789"*.

**Dónde se redondea: en la capa web, al mostrar.** Dos pérdidas de precisión
distintas, ambas en `apps/web`:

1. `formatAmount` usa `Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 })`
   (`apps/web/app/domain/finance/entities.ts`): el monto **mostrado** se
   redondea a entero (el modo por defecto de `Intl` es *halfExpand*), aunque
   el dato guardado tenga 4 decimales. Los `curr_decimals` de la moneda
   **no** se usan para formatear: sólo se muestran en Config → Monedas.
2. El adaptador web convierte el string decimal a `number`
   (`Number(wire.inco_amount)` en `apps/web/app/infrastructure/finance/orpc-finance.ts`),
   y el dominio web trabaja con `number` (`apps/web/app/domain/finance/entities.ts`).
   El wire es decimal-safe; el dominio del frontend no: por encima de
   2^53 no hay representación exacta.

**El balance se suma en SQL, no en el cliente.** La suma de
`KyselyAccountRepository.listByUser` opera sobre `NUMERIC`, así que es
aritmética decimal exacta de Postgres (sin `double`). El frontend no
recalcula saldos: los usa tal como vienen
(`apps/web/app/shared/composables/use-finance-catalogs.ts`).

**Resumen**

| Aspecto | Valor | Dónde está |
|---|---|---|
| Moneda | FK a la tabla global `currency`; sin conversión | `finance-validation.ts`, `001_initial.ts` |
| Precisión | `NUMERIC(19,4)` — 15 dígitos enteros, 4 decimales | `packages/contract/src/shared/money/index.ts` |
| Redondeo en el servidor | **ninguno**: se rechaza, no se redondea | `decimalAmountSchema`, `money.ts:normalizeAmount` |
| Redondeo en la pantalla | a entero (`maximumFractionDigits: 0`) | `apps/web/app/domain/finance/entities.ts:formatAmount` |
| Precisión en el dominio web | `number` (se pierde exactitud por encima de 2^53) | `apps/web/app/infrastructure/finance/orpc-finance.ts` |
| Regla de la moneda del movimiento | tiene que ser la de su cuenta | `finance-validation.ts:assertCurrencyMatchesAccount` |
| Regla de la moneda de la transferencia | tiene que ser la de **las dos** cuentas | `finance-validation.ts:validateTransferAccountAndCurrency` |
| Signo del monto | siempre positivo; el sentido lo da la tabla (`income` suma, `expense` resta) | `CHECK (…_amount > 0)` en las tres migraciones |
| Control de saldo insuficiente | **no existe** en el servidor | `CreateExpense.execute`, `CreateTransfer.execute` |

## Retención

- `income`, `expense` y `transfer` se borran **en soft**: se escribe
  `*_deleted_at = NOW()` (`KyselyIncomeRepository.softDelete` y sus
  equivalentes) y las queries de listado y de lectura los excluyen.
- `accounts` **no se borra nunca** por la API: la columna `acco_deleted_at`
  existe y se filtra, pero ningún código la escribe.
- No hay ninguna tarea programada de purga, ni política de retención, ni
  respaldo/restauración de borrados en el código leído: la fila queda en la
  base de forma indefinida.
- `TBD (owner: producto)` — ¿cuánto tiempo se conservan los movimientos
  borrados y quién los purga?
- `TBD (owner: producto)` — ¿debe haber una papelera (restaurar un
  movimiento borrado)? El código no la tiene.

## Ver también

- [README](README.md) · [Flujos](flows.md) ·
  [Clasificación de datos](../../security/data-classification.md) ·
  [Contrato del wire](../../api/rpc-contract.md).
