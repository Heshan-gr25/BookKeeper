# Book-Keeper: Business Requirements

## 1. Business Overview

Book-Keeper is a multi-tenant SaaS accounting platform designed to replace manual bookkeeping processes for Sri Lankan businesses. The platform provides centralized, automated financial management enabling businesses to track transactions across multiple companies and branches from a single interface.

## 2. Target Market

- **Geographic Focus:** Sri Lanka
- **Business Types:**
  - Small and medium-sized businesses
  - Retail and wholesale businesses
  - Service-based businesses
  - Trading companies
  - Multiple-company business groups

## 3. Business Objectives

### 3.1 Primary Objective
Simplify business accounting by replacing manual bookkeeping with an integrated digital platform that provides accurate financial visibility, reduces manual work, and eliminates duplicate recordkeeping.

### 3.2 Long-Term Vision
Establish a scalable financial technology platform that serves businesses across Sri Lanka and eventually expands into international markets with advanced financial automation capabilities.

## 4. Multi-Tenant Business Structure

### 4.1 Hierarchy
**Product Owner → Firm → Business → Branch**

### 4.2 Business Rules by Role

| Role | Capabilities |
|------|--------------|
| **Product Owner** | Create firms, activate/deactivate entities, monitor user status, unrestricted admin access, backoffice interface |
| **Firm** | Create/manage businesses and branches, generate reports, view performance dashboards, manual branch subscription payments |
| **Business** | Separate branch groups, maintain branch health via business code integration |
| **Branch** | Day-to-day accounting operations, invoice creation, access to 4 accounting books |

## 5. Core Business Capabilities

### 5.1 Accounting Management
- Four interconnected accounting books: Cash Book, Sales Journal, Petty Cash Book, Bank Book
- Double-entry accounting with automatic synchronization
- Centralized Chart of Accounts and General Ledger per branch
- Transaction reversal and adjustment capabilities

### 5.2 Invoice Management
- Create professional invoices with configurable numbering
- Support cash and credit sales
- PDF generation and direct download (to `Downloads/bookkeeper` folder)
- Payment tracking with full and partial payments
- Print capability

### 5.3 Financial Reporting
- **Required Reports:** Trial Balance, Profit & Loss, Balance Sheet, Cash Flow Statement
- **Daily Reports:** Cash balances, sales totals, receivables, cash closing status
- **Export Formats:** PDF and CSV
- **Scope:** Branch-wise and business-wise reporting

### 5.4 Subscription Management
- Branch-level subscriptions managed by parent firm
- Monthly and annual subscription plans
- Manual payment verification with receipt upload
- Read-only historical access when subscription expires
- Five-minute expiration notification reminders

## 6. User Roles and Access Control

### 6.1 Predefined User Roles (MVP)
| Role | Access Level |
|------|--------------|
| Admin | Full system access |
| Accountant | Accounting operations, reports |
| Cashier | Cash book operations |
| Salesperson | Sales and invoicing |
| Viewer | Read-only access |

### 6.2 Branch User Creation
- Created by firm administrators
- Passwords are securely hashed (bcrypt); never exposed
- Secure password-reset via OTP/email verification

## 7. Data Management Requirements

### 7.1 User & Entity Management
- Product Owner creates and manages firms
- Firms create and manage multiple businesses
- Businesses manage multiple branches
- Branch-level accounting records with tenant isolation

### 7.2 Financial Data Integrity
- Double-entry validation: Sum of Debits must equal Sum of Credits
- Immutable ledger for posted entries (no UPDATE/DELETE)
- Corrections via reversing entries and adjusting entries
- Audit trail for all financial transactions

### 7.3 Customer & Supplier Management
- Customer profiles with transaction history
- Outstanding balance tracking
- Supplier bills and payment records
- Shared master data with branch-specific records

## 8. Operational Requirements

### 8.1 Daily Operations
- Physical cash verification at branch level
- End-of-day imbalance identification and audit
- Bank statement reconciliation via CSV import
- Petty cash verification and replenishment

### 8.2 Multi-Branch Support
- Inter-branch transfers using due-to/due-from accounts
- Separate accounting records per branch
- Consolidated firm-level reporting across all branches

## 9. Security Requirements

### 9.1 Authentication & Access
- Secure login with hashed passwords
- Role-based access control
- Session management with short-lived JWTs
- OAuth 2.0 for SSO integration capability

### 9.2 Data Protection
- Tenant data isolation via Row-Level Security (RLS)
- Encrypted storage of sensitive columns (bank details, tax IDs, PII)
- HTTPS enforced on all endpoints
- No plaintext password exposure to any user role

## 10. Integration & External Requirements

### 10.1 File Storage
- S3-compatible storage for document attachments
- PDF invoices saved to Downloads/bookkeeper directory

### 10.2 Background Processing
- Redis-based job queues for report generation
- Asynchronous invoice processing

## 11. MVP Scope Definition

### 11.1 Included Features (Must Ship)
1. Authentication and authorization with secure password handling
2. Firm → Business → Branch hierarchy with management interfaces
3. Core accounting engine with four accounting books
4. Invoice generation and management with PDF export
5. Financial reporting (Trial Balance, P&L, Balance Sheet, Cash Flow)
6. Subscription system with expiration controls
7. Audit trail functionality
8. Product Owner administration interface

### 11.2 Excluded from MVP (Post-MVP)
- Inventory management
- Tax compliance calculations (rates in config only)
- Direct bank integrations
- Mobile applications

## 12. Success Metrics

- Businesses can manage multiple companies through one platform
- Reduced manual bookkeeping effort
- Accurate financial transaction processing
- Compliance with double-entry accounting standards
- Multi-branch financial oversight capability