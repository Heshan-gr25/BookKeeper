# Book-Keeper: Decisions Made (Nov 2026)

## Tech Stack (Final)
- **Frontend:** Next.js
- **Backend:** Go (Golang)
- **Database:** PostgreSQL (modular monolith, shared multi-tenant)
- **API:** REST
- **Deployment:** Docker + VPS
- **File Storage:** S3-compatible
- **Background Jobs:** Redis + Workers

## Q1–Q35 Scope Decisions

### Business Structure (Q1–Q3)
| # | Question | Decision |
|---|----------|----------|
| Q1 | Firm → Business → Branch hierarchy | ✓ **A** |
| Q2 | Branch independence | ✓ **A** (each branch fully independent) |
| Q3 | Transactions belong to branches | ✓ **A** |

### Users & Permissions (Q4–Q7)
| # | Question | Decision |
|---|----------|----------|
| Q4 | Branch user account type | ✓ **B** (individual employee accounts) |
| Q5 | Predefined user roles | ✓ **B** (Admin, Accountant, Cashier, Salesperson, Viewer) |
| Q6 | Transaction approval workflow | ✓ **B** (selective) |
| Q7 | Firm viewer privileges | ✓ **A** (view only) |

### Accounting Engine (Q8–Q15)
| # | Question | Decision |
|---|----------|----------|
| Q8 | Accounting method | ✓ **A** (accrual) |
| Q9 | Chart of Accounts | ✓ **C** (predefined + user-created) |
| Q10 | Opening balances | ✓ **C** (manual + CSV import) |
| Q11 | Cash Book ops | ✓ **All 8 in MVP** |
| Q12 | Sales Journal | ✓ **C** (cash, credit, returns, notes) |
| Q13 | Petty cash funds | ✓ **A** (one fund per branch) |
| Q14 | Bank accounts | ✓ **C** (multiple, reconciliation-ready) |
| Q15 | Inter-branch transfers | ✓ **B** (due-to/due-from accounts) |

### Invoicing & Customers (Q16–Q19)
| # | Question | Decision |
|---|----------|----------|
| Q16 | Invoice templates | ✓ **B** (multiple predefined) |
| Q17 | Invoice numbering | ✓ **C** (config per branch) |
| Q18 | Customer payments | ✓ **multiple methods + partial** |
| Q19 | Customer/supplier sharing | ✓ **C** (shared masters, branch-specific records) |

### Expenses, Inventory & Reporting (Q20–Q24)
| # | Question | Decision |
|---|----------|----------|
| Q20 | Expense handling | ✓ **C** (expenses + supplier bills) |
| Q21 | Inventory | ✓ **A** (deferred to future) |
| Q22 | Financial reports | ✓ **All 12 reports at branch & firm level** |
| Q23 | Daily closing | ✓ **B** (physical cash verification) |
| Q24 | Bank reconciliation | ✓ **B** (CSV import + matching) |

### Tax, Currency & Subscriptions (Q25–Q28)
| # | Question | Decision |
|---|----------|----------|
| Q25 | Currency | ✓ **A** (LKR only) |
| Q26 | Tax | ✓ **B** (configurable rates, specifics deferred) |
| Q27 | Subscription expiry | ✓ **B** (read-only historical access) |
| Q28 | Payment verification | ✓ **C** (recording + receipt upload) |

### Data Management & Reliability (Q29–Q31)
| # | Question | Decision |
|---|----------|----------|
| Q29 | Historical data import | ✓ **B** (customers, suppliers, balances) |
| Q30 | Financial corrections | ✓ **B** (reversals + adjustments) |
| Q31 | Database backups | ✓ **B** (automated + PITR) |

### UX (Q32–Q35)
| # | Question | Decision |
|---|----------|----------|
| Q32 | Interface design | ✓ **C** (simple default + advanced roles) |
| Q33 | Language | ✓ **A** (English; ready for Sinhala/Tamil) |
| Q34 | Devices | ✓ **B** (desktop, tablet, mobile) |
| Q35 | Notifications | ✓ **B** (in-app + email for important) |

---

## Additional Decisions

| ID | Topic | Decision |
|----|-------|----------|
| S1 | Password visibility | ✓ **Passwords hashed with bcrypt (cost factor 12); never exposed**. Secure reset via OTP/email. |
| S2 | Invoice download | ✓ **Browser download API** → `Downloads/bookkeeper` |
| S3 | Tax specifics | ✓ **Deferred to future development** |
| S4 | Currency format | ✓ **Always 2 decimal places (100.00)** |

---

## Security Assurance

✅ **Password Security - RESOLVED**  
Per industry best practices (QuickBooks, Zoho Books, TallyPrime):

- All passwords are hashed with bcrypt (cost factor 12) before storage.
- No user interface displays or exposes plaintext passwords.
- Secure password-reset flow via OTP sent to registered email addresses.
- Firm/product owner admin roles have no access to user credentials.