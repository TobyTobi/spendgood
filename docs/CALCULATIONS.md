# Financial calculations

All business logic lives in `src/lib/finance.ts` (pure functions, unit-tested in `src/test/finance.test.ts`). UI components never compute totals themselves.

## Money representation

- **Database:** `numeric(14,2)`. Never `float`/`real`.
- **Client:** integer **minor units** (cents). `"1,234.56"` → `123456`.
- Conversion happens only at the boundaries: `parseMoney()` (string → cents, string-based, no floating point) and `toDecimalString()` (cents → `"1234.56"` for the DB/CSV). Division by 100 happens only when formatting for display.
- Inputs with more than 2 decimal places are rejected rather than silently rounded.

## Transaction types

| Type | Effect on account | Counted as |
|---|---|---|
| `income` | + amount | Income |
| `expense` | − amount | Expense |
| `refund` | + amount | Reduces expenses in its (expense) category |
| `transfer` | − from source, + to destination | **Nothing**: excluded from income and expenses |

Amounts are always stored positive; the sign comes from the type. Database constraints enforce: transfers have a destination and no category; all other types have a category of the matching kind; transfers must be between two different accounts of the same currency.

## Formulas

| Metric | Formula | Notes |
|---|---|---|
| Total Income | Σ income in period | Transfers excluded |
| Total Expenses | Σ expenses − Σ refunds in period | Transfers excluded |
| Net Cash Flow | Income − Expenses | Can be negative |
| Account Balance | Opening + Income + Refunds − Expenses + Transfers In − Transfers Out | Always derived; never edited directly. Negative balances supported (credit cards, overdrafts). Mirrored by the `account_balances` SQL view. |
| Savings Rate | (Income − Expenses) ÷ Income × 100 | Shown as "—" when income ≤ 0, so there is no division by zero. Can be negative. |
| Remaining Budget | Allocated − Eligible expenses | Negative = over budget |
| Budget Utilization | Eligible expenses ÷ Allocated × 100 | |
| Goal Progress | Saved ÷ Target × 100 | Bars cap at 100%; raw value kept |
| Required monthly saving | ceil(Remaining ÷ months left) | Partial months count as a whole month (never under-advises) |

**Eligible expenses** for a budget = expenses − refunds that are (a) in the budget's category, or any expense category for an "All expenses" budget, (b) dated inside the current budget period, and (c) in accounts of the budget's currency.

**Percentages** are rounded half away from zero to one decimal place. **Percentage change** = (current − previous) ÷ |previous| × 100; shown as "No prior data" when previous is 0.

## Periods

- Reports use the **transaction date** (not created-at).
- Dashboard periods: calendar week (configurable first day), month, quarter, year. "Previous period" is the same unit immediately before.
- Monthly/weekly budgets repeat from their start date (e.g. a budget starting on the 15th runs 15th → 14th). Custom budgets are a single fixed range.
- Recurring schedules compute occurrence *n* from the start date, so month-end dates don't drift (Jan 31 → Feb 28 → Mar 31).

## Budget status

| Utilization | Status |
|---|---|
| 0–69% | On track |
| 70–89% | Approaching limit |
| 90–99% | Near limit |
| ≥ 100% | Exceeded |

Alerts use a stable key `budget:{id}:{periodStart}:{70|90|100}`, unique per user in the database, so each threshold fires once per budget period.

## Savings goals and double counting

A contribution is an **allocation** of money to a goal; it is never an expense.

- If the goal has a linked account and the user picks a different source account, a **transfer** transaction moves the money (source → goal account). Account balances change; income and expenses don't.
- With no source account, nothing moves; the money is assumed to already be in the goal's account.
- Withdrawals are negative contributions and cannot exceed the saved amount.
- Removing a contribution also removes the transfer it created.

## Currencies

Balances in different currencies are **never added together**. Dashboards and reports show one currency at a time (default = preference), and other currencies are listed separately as "not converted". No exchange-rate provider is configured. To add conversion, use a rate provider and store the rate and date alongside converted figures.
