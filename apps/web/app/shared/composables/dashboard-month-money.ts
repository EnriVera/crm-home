/**
 * The money of the dashboard (S1).
 *
 * The dashboard asks the API for the movements of the last six months (the
 * chart needs them) and the totals of the current month come out of the
 * same movements. A currency with no movement in the month has no total, so
 * the money cards had nothing to draw: a card with a label and no figure
 * reads as broken, not as empty.
 *
 * The zero of a month is a fact a card can say, and the rest of the app
 * says it the same way (the finance screens draw "$ 0" for an amount that
 * does not exist). To say it, the card needs the money of the user: a
 * total arrives with the currency of every movement that happened, and the
 * ones that did not happen need the list to be named.
 */
import { ref } from "vue";
import type { Currency } from "~/domain/config/entities";
import type { CurrencyTotal } from "~/domain/dashboard/summary";
import { listCurrencies } from "~/infrastructure/config/orpc-config";
import { listAccounts } from "~/infrastructure/finance/orpc-finance";

/**
 * The money of the user: the currencies of his accounts.
 *
 * The list of currencies of the app is global (the same coins for
 * everybody), but the money of the user is in his accounts: a coin that
 * nobody has an account in is not his money, and a card that draws its
 * zero would be counting something that does not exist.
 */
export function useDashboardMoney() {
  const money = ref<Currency[]>([]);

  async function load(): Promise<void> {
    try {
      const [currencies, accounts] = await Promise.all([
        listCurrencies(),
        listAccounts(),
      ]);
      const inUse = new Set(accounts.map((account) => account.currencyId));
      money.value = currencies.filter((currency) => inUse.has(currency.id));
    } catch {
      // The list only names the figures: if it does not come, the totals
      // that do come are still drawn.
      money.value = [];
    }
  }

  return { money, load };
}

/**
 * The totals of a month, one figure per money of the user.
 *
 * A currency with no movement in the month shows its zero; a total whose
 * currency is not in the list is still counted (it is real money).
 */
export function monthFigures(
  totals: CurrencyTotal[],
  money: Currency[],
): CurrencyTotal[] {
  const figures = money.map((currency) => {
    const total = totals.find((entry) => entry.currencyId === currency.id);
    return (
      total ?? {
        currencyId: currency.id,
        symbol: currency.symbol,
        amount: 0,
      }
    );
  });

  const known = new Set(money.map((currency) => currency.id));
  for (const total of totals) {
    if (!known.has(total.currencyId)) figures.push(total);
  }

  return figures;
}
