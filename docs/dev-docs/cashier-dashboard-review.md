# Cashier dashboard review

The integration branch carries PR #47's cashier ledger and dashboard changes plus these review fixes:

- Add an expense opens cash payment mode with Money Out, defaulting to debit Expense and credit Cash.
- Record cash sale opens cash receipt mode, defaulting to debit Cash and credit Sales. Credit sales continue to use the Sales Book.
- Daily close petty cash includes opening balances and posted movements through the requested date, across all books. Draft and future movements are excluded.

Regression coverage is in `web/tests/transaction-defaults.test.ts` and `backend/tests/repository/daily_close*_test.go`. Database tests require a disposable `TEST_DATABASE_URL` with the `bookkeeper_app` runtime role provisioned before migrations; CI provisions this automatically.

The original fork PR remains separate until the reviewed integration PR is approved and merged into `develop`.
