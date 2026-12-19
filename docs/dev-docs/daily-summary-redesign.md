# Daily summary redesign

Build on the uncommitted daily drawer correction. Keep its business rules: existing business cash, no opening approval, exact decimal amounts, and day-end variance review only.

## Design direction

A cash-desk worksheet: the main visual is the actual cash equation, with the current workflow action alongside it. Avoid four equal KPI cards, technical ledger terminology in primary copy, false zeroes during loading, and duplicate closing buttons.

- Palette: ink `#16261e`, muted green `#61756a`, action emerald `#07865e`, pale mint `#edf8f3`, separator `#e4ebe7`, review amber `#92400e`. Keep the product's existing font and shared primitives.
- Type: sentence-case headings, 14px labels, large tabular expected amount, smaller supporting figures. No extra display fonts or decorative labels.
- Layout: left alignment, maximum readable workspace width, 2:1 desktop columns collapsing on mobile. Start-of-day entry is a compact section directly below the balance. Recent closes use DataTable.

```text
Daily summary                        [Business date] [Today]
Opening saved            Receipts and payments       Day open
┌ Expected in the drawer ─────────┐ ┌ Close the day ──────┐
│ LKR 5,000.00                   │ │ Count, compare, save│
│ Opening + Receipts − Payments  │ │ [Count drawer]      │
└────────────────────────────────┘ └─────────────────────┘
Opening cash: [amount / entry]         pending entry warning
Recent closing records: date | expected | counted | difference | state
```

## Interaction and state

- Wait for both opening and summary before showing figures. Loading uses a single skeleton structure; failures offer retry and never pretend the balance is zero. Show unavailable separately from empty history.
- Opening form is prominent only before saving; afterwards show starting amount, saved time and optional notes. Accounting-reference details live in a disclosure. Notes remain optional; no approval CTA.
- Closing dialog uses BranchDialog for focus trapping/Escape/return focus, react-hook-form and Zod. Start the physical count blank, not prefilled with expected cash. Exact cents for comparison and optional denomination counter. Explain only actual differences; show review requirement when beyond tolerance.
- Respect subscription read-only and effective entry/review permissions. Prevent self-review. Keep actions disabled while saving. Change date remounts count/notes state; reject future dates in the selector.
- Hooks own requests, tenant/date keys and invalidation. Keep the page focused on composition; use separate count dialog and history table. Existing shared primitives keep behavior consistent with both workspace and backoffice; no global CSS or new UI framework.

## Verification

Test state progression, unknown versus zero amounts, exact-cent variance/tolerance and denomination totals. Run frontend tests/type-check/lint/build; rebuild full Docker stack and verify health. Attempt visual review only if the browser host is available; report that limitation otherwise.

Implemented verification: all 144 frontend tests passed, TypeScript and production build passed, and targeted lint passed. Browser review was blocked because the browser access host was unavailable.
