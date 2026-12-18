# Invoice entry and payment UI — 18 December 2026

## Flow

Prepare the invoice at `/invoices/new`, then choose **Save draft** or **Continue to payment**. The latter saves the draft and opens `/invoices/[invoiceNumber]/payment`. Draft rows in the invoice register also expose **Continue to payment**; the route reloads the existing invoice rather than creating another one.

Payment terms describe when money is due, independently of the payment method. The repeated issuer headings, payment timing toggle and verbose instructions were removed. Existing green colors, shared typography, primitives and motion tokens remain in use. Invoice rows share one responsive grid; the form stacks labeled fields below a 64rem container width.

## Payment entry

The same `InvoicePaymentEditor` is used by the dedicated payment route and the existing collection dialog.

| Method | Fields |
| --- | --- |
| Cash | Amount and optional receipt note |
| Card | Amount, network, optional last four digits, POS/approval reference |
| Bank transfer | Amount and transfer reference |
| Cheque | Amount, cheque number, bank and cheque date/deposit-eligible date |

Card details belong to each payment leg; two cards no longer share one metadata block. Last-four validation excludes full card numbers. Card identification is stored in the existing tender reference field; there are no new card-data columns.

Add up to five payment legs to split a collection, including a mixture of cash/card/bank and cheques. Exact decimal-string cents determine allocation. Amounts must be positive with at most two decimals; allocations cannot exceed the available balance. Partial collections leave the remainder due. The cheque date may be in the future; the received date cannot.

## Accounting and recovery

- Recording against a draft first issues that existing invoice. The current server status is checked before issuing, including on retries.
- Cash/card/bank legs form one receipt through the existing collection endpoint. It follows the existing draft/approval/posting rules.
- Cheques use the existing cheque-register endpoint and reserve receivables. They become collected only when clearance posts. Receipt and cheque allocations remain separate operations, not an atomic combined transaction.
- Once recording begins, inputs are locked and each request keeps its idempotency key. Successful steps are checkpointed in memory; retry skips completed steps and replays uncertain requests with the same keys.
- If a page is refreshed after a partial failure, the payment plan in memory is lost. The invoice persists; review pending receipts and cheques before continuing with its remaining available balance. The UI does not claim that the entire split was rolled back.
- No new backend financial rules, schema changes, or approval bypasses were introduced by this UI redesign.

## Validation

Frontend type-check and all 196 tests pass. Seven payment-plan tests cover exact cents and over-allocation, partial splits with cheques, independent card references, cheque identity/dates, full-card-number rejection, and retry recovery. The production Docker stack is rebuilt after UI edits.
