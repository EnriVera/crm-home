import type { ExpenseRepository } from "../../domain/ports/expense-repository";
import type { AccountRepository } from "../../domain/ports/account-repository";
import type { CurrencyRepository } from "../../domain/ports/currency-repository";
import type { ClientRepository } from "../../domain/ports/client-repository";
import type { ExpenseRow } from "../../domain/types";
import {
  assertCurrencyExists,
  assertOwnedAccount,
  assertOwnedClient,
  validateAccountAndCurrency,
} from "../shared/finance-validation";
import { normalizeAmount } from "../shared/money";
import { InvalidExpenseInput } from "./errors";

export interface CreateExpenseInput {
  userId: string;
  accountId: string;
  amount: string;
  currencyId: string;
  description: string | null;
  category: string | null;
  /** Cliente del movimiento. NULL = sin cliente (no es obligatorio). */
  clientId: string | null;
  date: string;
  receiptUrl: string | null;
}

export interface CreateExpenseDependencies {
  expenseRepository: ExpenseRepository;
  accountRepository: AccountRepository;
  currencyRepository: CurrencyRepository;
  clientRepository: ClientRepository;
}

export class CreateExpense {
  constructor(private readonly deps: CreateExpenseDependencies) {}

  async execute(input: CreateExpenseInput): Promise<ExpenseRow> {
    const amount = input.amount.trim();
    const normalized = normalizeAmount(amount);

    if (input.description !== null && input.description.length > 500) {
      throw new InvalidExpenseInput("description exceeds 500 chars");
    }
    if (input.category !== null && input.category.length > 100) {
      throw new InvalidExpenseInput("category exceeds 100 chars");
    }
    if (input.receiptUrl !== null && input.receiptUrl.length > 2000) {
      throw new InvalidExpenseInput("receipt_url exceeds 2000 chars");
    }

    await validateAccountAndCurrency(
      this.deps,
      {
        userId: input.userId,
        accountId: input.accountId,
        currencyId: input.currencyId,
      },
      (message) => new InvalidExpenseInput(message),
    );

    await assertOwnedClient(
      this.deps,
      { userId: input.userId, clientId: input.clientId },
      (message) => new InvalidExpenseInput(message),
    );

    return this.deps.expenseRepository.insert({
      userId: input.userId,
      accountId: input.accountId,
      amount: normalized,
      currencyId: input.currencyId,
      description: input.description,
      category: input.category,
      clientId: input.clientId,
      date: input.date,
      receiptUrl: input.receiptUrl,
    });
  }
}
