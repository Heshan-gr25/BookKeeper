# Book-Keeper: Subscription Lifecycle

## Overview

This document defines the subscription lifecycle for Book-Keeper's multi-tenant SaaS accounting platform, covering billing models, plan tiers, subscription states, renewal processes, and churn management.

---

## Billing Models

### Supported Billing Models

| Model | Description | Use Case |
|-------|-------------|----------|
| **Per Tenant** | Monthly SaaS fee per tenant account | Standard business accounts |
| **Per User** | Monthly fee per active user | Higher usage scenarios |
| **Per Transaction** | Fee per processed transaction | High-volume businesses |
| **Hybrid** | Combination of tenant + user + transaction | Enterprise accounts |

### Pricing Currency

All subscriptions are billed in Sri Lankan Rupee (LKR). International customers may be invoiced in USD with applicable conversion rates.

---

## Subscription Plans

### Plan Tiers

| Plan | Monthly Price (LKR) | Users Included | Transactions | Storage | Support Level | Features |
|------|---------------------|----------------|--------------|---------|---------------|----------|
| **Starter** | 5,000 | 5 | 1,000 | 10GB | Email (24h) | Basic accounting, invoicing |
| **Professional** | 15,000 | 25 | 10,000 | 50GB | Priority (4h) | Advanced reporting, multi-currency |
| **Business** | 35,000 | Unlimited | 100,000 | 200GB | Premium (2h) | Multi-entity, integrations |
| **Enterprise** | Custom | Custom | Custom | Custom | Dedicated 24/7 | All features plus SLA |

### Feature Matrix

| Feature | Starter | Professional | Business | Enterprise |
|---------|---------|--------------|----------|------------|
| Chart of Accounts | ✓ | ✓ | ✓ | ✓ |
| Journal Entries | ✓ | ✓ | ✓ | ✓ |
| Approval Workflows | ✗ | ✓ | ✓ | ✓ |
| Multi-Currency | ✗ | ✓ | ✓ | ✓ |
| Bank Reconciliation | ✗ | ✗ | ✓ | ✓ |
| Payroll | ✗ | ✗ | ✗ | ✓ |
| Custom Reports | ✗ | ✓ | ✓ | ✓ |
| API Access | 100 req/min | 500 req/min | 2000 req/min | Unlimited |
| Custom Domain | ✗ | ✗ | ✓ | ✓ |
| White Labeling | ✗ | ✗ | ✗ | ✓ |

---

## Subscription States

### State Machine

```
┌─────────────────┐
│  non_existent   │
└─────────────────┘
         │
         │ Create subscription
         ▼
┌─────────────────┐
│   active        │◄──────────────────────┐
└────────┬────────┘                       │
         │ Cancel/End trial               │ Resubscribe
         │ Upgrade/Downgrade              │
         ▼                                │
┌─────────────────┐                       │
│   past_due      │                       │
└────────┬────────┘                       │
         │ Retry payment                    │
         │ Payment fails                    │
         ▼                                │
┌─────────────────┐                       │
│   cancelled     │───────────────────────┘
└─────────────────┘
```

### State Definitions

| State | Description | Actions Allowed | Billing Status |
|-------|-------------|-----------------|----------------|
| **active** | Subscription is active and in good standing | CRUD operations | Paying |
| **past_due** | Payment failed, grace period active | Read-only + payment update | Delinquent |
| **cancelled** | Subscription terminated by user | Read-only access | No billing |
| **expired** | Trial ended without conversion | Read-only access | No billing |
| **suspended** | Admin action (violations, fraud) | No access | No billing |

---

## Subscription Lifecycle Events

### 1. Trial Signup

**Trigger:** User creates account and opts for 14-day trial

**Flow:**
```
1. User submits registration
2. System creates tenant with "trial" plan
3. Subscription status: active (trial)
4. Send welcome email with trial expiration
5. Day 7: Send trial reminder
6. Day 13: Send final reminder
```

**Database State:**
```json
{
  "subscription_id": "sub_123...",
  "plan_id": "starter_trial",
  "status": "active",
  "trial_end_date": "2024-02-15T23:59:59Z",
  "started_at": "2024-01-31T00:00:00Z",
  "auto_renew": false
}
```

### 2. Trial Conversion

**Trigger:** User upgrades before trial ends

**Flow:**
```
1. User selects paid plan
2. Enter payment details
3. Validate payment method
4. Update subscription to active paid status
5. Charge first period (prorated if mid-cycle)
6. Send confirmation email
```

### 3. Payment Failure

**Trigger:** Credit card charge declines

**Flow:**
```
1. Payment gateway returns decline
2. Status changes to past_due
3. Send payment failure email with 3 retry dates
4. Day 3: First retry attempt
5. Day 5: Second retry
6. Day 7: Final retry
7. Day 8: Suspend tenant access if still unpaid
```

**Notification Template:**
```
Subject: Payment Failed for [Tenant Name] - Action Required

Dear [Admin Name],

We couldn't process your payment of LKR [amount]. 
Your account will be suspended on [date] if payment isn't resolved.

Update your payment method: [link]

Questions? Contact support@bookkeeper.lk
```

### 4. Manual Cancellation

**Trigger:** User requests cancellation via portal or support

**Flow:**
```
1. User clicks "Cancel Subscription"
2. Show cancellation reason modal
3. Update subscription status to cancelled
4. Set cancellation effective date
5. Send cancellation confirmation with export options
6. Disable auto-renewal
```

**Cancellation Reasons:**
- Found better alternative
- No longer needed
- Billing issues
- Feature incomplete
- Other

### 5. Subscription Renewal

**Trigger:** Scheduled via cron job before billing period ends

**Flow:**
```
1. Run daily check for upcoming renewals
2. For subscriptions renewing in 1-3 days:
   - Fetch payment method
   - Attempt charge
   - If success: extend subscription period
   - If fail: trigger payment failure flow
3. Send renewal confirmation
```

---

## Plan Management

### Upgrading

**When user upgrades before period end:**

```
Old Plan: 5,000 LKR/month (15 days remaining)
New Plan: 15,000 LKR/month

Proration: (15/30) * (15,000 - 5,000) = 5,000 LKR charged
New period starts: [current period end]
```

**Allowed Upgrades:**
- Starter → Professional: ✓
- Starter → Business: ✓
- Professional → Business: ✓
- Any plan → Enterprise: ✓

### Downgrading

**When user downgrades:**

```
Option 1: Immediate downgrade (loss of features mid-period)
Option 2: Scheduled downgrade (effective next billing cycle)

Downgrade triggers:
- Reduce storage quota
- Limit transaction count
- Remove premium features
```

---

## Tenant Suspension Policy

### Automatic Suspension Triggers

| Condition | Grace Period | Notification |
|-----------|--------------|--------------|
| 3 failed payments | 7 days | Email + in-app |
| Security violation | Immediate | Security team |
| Legal hold | Immediate | Legal team |
| 30 days inactivity | 14 days | Win-back campaign |

### Reactivation Process

```
1. User requests reactivation
2. Verify identity (2FA required)
3. Process any outstanding balance
4. Apply reactivation fee: 5,000 LKR
5. Restore access within 1 hour
```

---

## Usage Tracking

### Metered Billing

For transaction-based plans:

```
Metrics tracked:
- Journal entries created
- Invoices generated
- Payments processed
- API requests
- File storage used

Calculation:
Total = Base amount + (Usage rate × Count)
```

### Usage Alerts

| Usage Level | Action |
|-------------|--------|
| 80% of limit | Warning email |
| 95% of limit | In-app notification |
| 100% of limit | Read-only mode enabled |

---

## Dunning Management

### Retry Schedule

```
Day 0: Initial charge fails
Day 3: First retry (same amount)
Day 7: Second retry (same amount)
Day 14: Third retry (same amount + 5% fee)
Day 21: Final reminder (account suspended)
```

### Dunning Email Sequence

**Email 1 (Day 3):**
```
Payment Issue - Action Required

We couldn't process your payment of LKR 5,000.
Please update your payment method to avoid interruption.
```

**Email 2 (Day 7):**
```
Urgent: Payment Still Pending

Your account access will be suspended in 7 days.
Update payment method: [secure link]
```

**Email 3 (Day 14):**
```
Final Notice: Account Suspension

Last attempt to charge LKR 5,000 + 5% processing fee.
Failure will result in account suspension.
```

**Email 4 (Day 21):**
```
Account Suspended - Reactivate Now

Your account is suspended. 
Reactivate with LKR 5,000 fee: [reactivate link]
```

---

## Refund Policy

### Eligibility

| Scenario | Refundable | Amount |
|----------|------------|--------|
| First 14 days (trial) | ✓ | 100% |
| First billing cycle | ✓ | 100% |
| Prorated usage (partial month) | ✓ | 100% |
| Feature not working as advertised | ✓ | Up to 100% |
| Cancellation at renewal | ✗ | N/A |
| Security policy violation | ✗ | N/A |
| Fraudulent activity | ✗ | N/A |

### Refund Process

```
1. User submits refund request
2. Support reviews within 24 hours
3. If approved:
   - Process refund via Stripe
   - Update subscription status
   - Send confirmation email
4. If denied:
   - Provide reason
   - Option to escalate to product owner
```

---

## Revenue Recognition

### ASC 606 Compliance (Sri Lanka)

Revenue recognized when:
1. Contract exists (subscription agreement)
2. Performance obligation identified (service delivery)
3. Price determined (plan selection)
4. Commercial substance (tenant account)
5. Collectible (payment method validated)

### Deferred Revenue

```
Monthly subscription: LKR 5,000
Recognized daily: 5,000 ÷ 30 = 166.67 LKR/day
```

**Accounting Entry:**
```
Debit: Cash 5,000 LKR
Credit: Deferred Revenue 5,000 LKR

Each month-end:
Debit: Deferred Revenue 5,000 LKR
Credit: Subscription Revenue 5,000 LKR
```

---

## Reporting & Analytics

### Key Metrics

| Metric | Definition | Target |
|--------|------------|--------|
| MRR (Monthly Recurring Revenue) | Sum of all active subscription monthly fees | N/A |
| ARR (Annual Recurring Revenue) | MRR × 12 | Growing |
| Churn Rate | % of subscribers cancelling monthly | < 5% |
| LTV (Lifetime Value) | Average revenue per customer × lifespan | > 24 months |
| CAC (Customer Acquisition Cost) | Marketing + Sales cost per customer | < LTV/3 |
| Conversion Rate | Trial → Paid | > 20% |

### Cohort Analysis

Track customer behavior by signup month:

| Month | New Signups | Active After 30d | Active After 90d | ARPU |
|-------|-------------|-------------------|-------------------|------|
| Jan 2024 | 150 | 85 (57%) | 65 (43%) | 5,200 LKR |

---

## Billing Operations Runbooks

### Runbook: High Churn Rate

**Symptoms:** Daily cancellation rate > historical average + 2σ

```
1. Review recent changes (product, pricing, support tickets)
2. Analyze churn reasons from cancellation surveys
3. Check competitor pricing/promotions
4. Review payment failure patterns
5. Implement retention offers (10% discount, extended trial)
6. Monitor recovery within 7 days
```

### Runbook: Revenue Leakage

**Symptoms:** Failed renewals affecting MRR

```
1. Audit failed payment notifications sent
2. Review dunning email deliverability
3. Check payment gateway integration status
4. Verify tax calculations correct
5. Review partial-month proration logic
6. Audit refunds issued
```

### Runbook: Billing Inquiry Escalation

**Level 1 (Support Agent):**
- Verify invoice details in dashboard
- Explain line items
- Update payment method

**Level 2 (Billing Specialist):**
- Review historical charges
- Apply credits/adjustments
- Process refunds

**Level 3 (Billing Manager):**
- Review account history
- Approve large adjustments
- Update contract terms

---

## API Endpoints

### Subscription Management

```http
GET /api/v1/subscriptions/{tenant_id}
GET /api/v1/subscriptions/{tenant_id}/history
POST /api/v1/subscriptions/{tenant_id}/upgrade
POST /api/v1/subscriptions/{tenant_id}/downgrade
POST /api/v1/subscriptions/{tenant_id}/cancel
PUT /api/v1/subscriptions/{tenant_id}/payment-method
GET /api/v1/subscriptions/{tenant_id}/usage
POST /api/v1/subscriptions/{tenant_id}/reactivate
```

### Webhook Events

```json
{
  "event": "invoice.payment_failed",
  "data": {
    "subscription_id": "sub_123...",
    "amount": 5000,
    "reason": "card_declined",
    "attempts_remaining": 2
  }
}

{
  "event": "customer.subscription.updated",
  "data": {
    "subscription_id": "sub_123...",
    "previous_plan": "starter",
    "current_plan": "professional",
    "effective_at": "2024-02-01T00:00:00Z"
  }
}
```

---

## Compliance & Tax

### Tax Calculations

Sri Lanka VAT is applied to subscription fees:

| Jurisdiction | Rate | Notes |
|--------------|------|-------|
| Sri Lanka | 15% | Standard VAT rate |
| International (non-resident) | 0% | Export of services |

### Invoicing

- Monthly invoices generated automatically
- Annual invoices issued March 31 each year
- Tax invoice format: `[INVOICE-{YEAR}-{NUMBER}]`

---

## References

- Error Handling: ../04.Development-Contracts/error-handling.md
- Data Validation: ../04.Development-Contracts/data-validation.md
- Security: ../04.Development-Contracts/security.md
- API Documentation: ../04.Development-Contracts/api-documentation.md