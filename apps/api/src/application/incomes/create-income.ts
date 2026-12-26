import type {
  IncomeRepository,
  IncomeRow,
} from "../../domain/ports/income-repository";
import type { AccountRepository } from "../../domain/ports/account-repository";
import type { CurrencyRepository } from "../../domain/ports/currency-repository";
import type { ClientRepository } from "../../domain/ports/client-repository";
import {
  assertOwnedClient,
  validateAccountAndCurrency,
} from "../shared/finance-validation";
import { normalizeAmount } from "../shared/money";
import { InvalidIncomeInput } from "./errors";

export interface CreateIncomeInput {
  userId: string;
  accountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  category: string | null;
  /** Cliente del movimiento. NULL = sin cliente (no es obligatorio). */
  clientId: string | null;
  date: string;
}

export interface CreateIncomeDependencies {
  incomeRepository: IncomeRepository;
  accountRepository: AccountRepository;
  currencyRepository: CurrencyRepository;
  clientRepository: ClientRepository;
}

/**
 * Caso de uso: crear un income (entrada de plata a una cuenta).
 *
 * Validaciones (defensa en profundidad — el Zod del contract ya las hace):
 * - amount > 0 (regex + refine en el schema; aquí re-validamos como número)
 * - accountId y currencyId son UUIDs (regex en el schema)
 * - date formato YYYY-MM-DD (regex en el schema)
 * - description max 500, category max 100
 *
 * El repo aplica el CHECK constraint `inco_amount > 0` a nivel DB. Si la
 * validación client-side pasara pero la DB rechazara (race condition),
 * el repo tira via `executeTakeFirstOrThrow` → traducimos a InvalidIncomeInput.
 */
export class CreateIncome {
  constructor(private readonly deps: CreateIncomeDependencies) {}

  async execute(input: CreateIncomeInput): Promise<IncomeRow> {
    const amount = input.amount.trim();
    const normalized = normalizeAmount(amount);

    if (input.description !== null && input.description.length > 500) {
      throw new InvalidIncomeInput("description exceeds 500 chars");
    }
    if (input.category !== null && input.category.length > 100) {
      throw new InvalidIncomeInput("category exceeds 100 chars");
    }

    await validateAccountAndCurrency(
      this.deps,
      {
        userId: input.userId,
        accountId: input.accountId,
        currencyId: input.currencyId,
      },
      (message) => new InvalidIncomeInput(message),
    );

    await assertOwnedClient(
      this.deps,
      { userId: input.userId, clientId: input.clientId },
      (message) => new InvalidIncomeInput(message),
    );

    return this.deps.incomeRepository.insert({
      userId: input.userId,
      accountId: input.accountId,
      amount: normalized,
      currencyId: input.currencyId,
      description: input.description,
      category: input.category,
      clientId: input.clientId,
      date: input.date,
    });
  }
}
