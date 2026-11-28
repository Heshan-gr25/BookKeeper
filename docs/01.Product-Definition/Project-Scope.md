# Project Scope: Book-Keeper

## 1. Executive Summary

### 1. Project Overview

**Book-Keeper** is a modern, cloud-based, multi-tenant accounting and financial management software solution designed to simplify and centralize daily business accounting operations.

The primary objective of Book-Keeper is to replace traditional manual bookkeeping processes and disconnected financial records with a centralized, reliable, and user-friendly digital accounting platform.

The system will initially target businesses in Sri Lanka, providing them with essential accounting tools, invoice management, financial reporting, user management, and subscription-based access.

Book-Keeper will operate as a Software-as-a-Service (SaaS) platform, allowing business firms to manage multiple companies through a single centralized account.

### 2. Vision and Mission

**Vision**

To become a leading accounting and financial management software provider in Sri Lanka, empowering businesses through accessible, reliable, and modern financial technology.

**Mission**

To simplify business accounting by providing an integrated platform that connects daily financial transactions, maintains accurate accounting records, minimizes manual work, and provides business owners with better financial visibility and control.

### 3. Target Market

The initial target market is Sri Lanka.

Book-Keeper is intended to support different types and sizes of businesses, including:

- Small and medium-sized businesses.
- Retail and wholesale businesses.
- Service-based businesses.
- Trading companies.
- Multiple-company business groups.
- Other organizations requiring daily accounting management.

The platform will be designed with scalability in mind, allowing additional business types and markets to be supported in the future.

### 4. Core Product Capabilities

The platform will provide the following primary capabilities:

#### Accounting Management
- Cash Book Management.
- Sales Journal Management.
- Petty Cash Book Management.
- Bank Book Management.
- Integrated accounting records.
- Centralized transaction management.
- Double-entry accounting principles.
- Financial synchronization between related accounts.

#### Invoice Management
- Create and generate invoices.
- Save and manage invoices.
- Maintain invoice records.
- Integrate invoice transactions with accounting records.

#### User and Company Management
- Firm management.
- Multiple businesses under one firm.
- Bramch creation and management.
- Role-based access control.
- Predefined permissions.
- Centralized business management.

#### Financial Reporting
- Daily financial summaries.
- Cash and bank balances.
- Sales reports.
- Accounting reports.
- Financial transaction visibility.

#### Subscription Management
- Monthly subscriptions.
- Branch Based subscription management.
- Subscription expiration management.
- Temperoraly suspend after subscription expiration.
- Subscription access notifications.

#### Audit and Monitoring
- Audit trail management.
- Financial activity tracking.
- User activity monitoring.
- Centralized system administration.

### 5. Multi-Tenant Business Structure

Book-Keeper will follow a multi-tenant, multi-company modular monolith , API first architecture.

The system will organize customers using the following hierarchy:

**Product Owner → Firm → Business  → Branch**

Key business rules:

#### 5.1 Product Owner

- Product owner can create a firm.
- Product owner can create username and password for Firm.
- Product owner can active or deactive firm, business or branch.
- Product owner can see who are the online users, ofline users, and deactivated users from the dashboard.
- The Product Owner has unrestricted administrative access to the platform.
- Product owner need a backoffice interface.

#### 5.2 Firm

- A firm can create businesses under the firm.
- A firm can manage multiple businesses.
- A firm can create branches under the businesses.
- A firm can create branch user accounts (username only; passwords are securely hashed with bcrypt/argon2 and never exposed).
- A firm can send password reset invitations via secure OTP/email flow.
- A firm can be able to generate most widely using accounting related reports Business wise and branch wise.
- A firm can be able to filter Business, Branch throu inbuilt search bar and filter columns or rows.
- A firm can be able to create daily, weekly, monthly, yearly reports using selected business or branch.
- A firm can be able to create custom date or custom date period reports.
- A firm can be able to generate statements.
- When Branches occurs end of the day inbalances firm owner can give permision to audit and correct anything from the dashboard.
- A firm can be able to see overal performance dashboard.
- A firm can be able to export generated reports as PDF or CSV.
- Firm pays manually each branch payment
- Firm needs a admin dashboard

#### 5.3 Business

- Business is a mid level of firm and branches.
- A firm can see business for monitoring and report genarating on top of that.
- Businesses are inherits branches.
- Under the buinsesses firm can create branches
- Business is here to seperate one business branches from another bsuiness branches.
- Every branch has to integrate wirth bsuiness code for maintain the health of system.

#### 5.4 Branch

- Inside Branch This is the major part of the system happening.
- Business can have 1 or more branches.
- Branch users are created by firm administrators.
- Passwords are securely hashed (bcrypt with cost factor 12); firm admins never see or handle plaintext credentials.
- Inside Branch branch has 4 accounts
 -- CashBook
 -- SalesJournal
 -- PettyCashBook
 -- BankBook
- Multiple branches can work within the same firm.
- Each branch maintains its own accounting records.
- branch need well desined UI/UX
- Branch can be able to create invoices and save them to downloads creted a folder name as bookkeeper inside the downloads and save them there.
- If customer has a printer can be able to print the invoice.

***

Reasearch How same category softwares handling in these accounts abd how interconnect these accounts. Client specially mentioned quickbook and tally.

Please research and apply best practices in Debit and Credit using by widely using related softwares in world wide.

This structure allows accounting firms and business groups to manage multiple businesses through one centralized platform.

### 6. Subscription and Access Control

Book-Keeper will use a subscription-based revenue model.

Each branch will have its own subscription, managed and paid for by its parent firm.

The system will support monthly and annual subscription plans.

When a branch's subscription expires:

- A recurring subscription-expiration notification appears every five minutes.
- The application interface becomes blurred while the notification is displayed.

The Product Owner will have the ability to suspend users or grant access to any user when necessary.

### 7. Technology Architecture

Book-Keeper will be developed using a modern technology stack designed for performance, maintainability, scalability, and long-term development.

Frontend - Next.js
Backend - Go (Golang) 
Database - PostgreSQL 
Architecture - Modular Monolith 
API Communication - REST API 
Database Architecture - Shared Multi-Tenant Database 
Deployment - Docker + VPS 
Background Processing - Redis / Background Workers 
File Storage - S3-Compatible Storage|

The frontend and backend will operate as separate application layers, communicating through REST APIs.

PostgreSQL will serve as the centralized relational database, maintaining financial records, company information, users, subscriptions, and accounting transactions.

The system will use a modular architecture to support independent development of accounting, invoicing, user management, subscriptions, and reporting modules.

### 8. Security and Reliability

Security and financial data integrity will be fundamental requirements.

The platform will prioritize:

- Secure authentication.
- Role-based and permission-based authorization.
- Tenant and company data isolation.
- Accurate financial transaction processing.
- Double-entry accounting validation.
- Audit logging.
- Secure API communication.
- Database transaction consistency.
- Maintaining databse backups.
- Regular backup and recovery capabilities.

Financial records must remain consistent and traceable throughout the accounting lifecycle.

### 9. Minimum Viable Product (MVP)

The initial MVP will focus on delivering the essential features required to operate Book-Keeper as an officially launchable product.

The MVP will include:

1. Authentication and authorization.
2. Firm management.
3. Company management.
4. User management.
5. Accounting management.
6. Invoice generation and management.
7. Permissions management.
8. Financial reporting.
9. Subscription management.
10. Audit trail management.
11. Product Owner administration.

The development strategy will prioritize a stable, usable accounting foundation before expanding into advanced financial management capabilities.

### 10. Long-Term Business Objective

Book-Keeper is intended to become more than a basic bookkeeping application.

The long-term objective is to establish a scalable financial technology platform that can serve businesses across Sri Lanka and eventually expand into international markets.

Future development opportunities may include advanced financial analytics, automation, integrations, and intelligent financial management capabilities.

**Book-Keeper aims to transform how businesses manage their finances by bringing their daily accounting operations into one centralized, reliable, and accessible platform.**

## 2. Core Objectives of the Book-Keeper Project

### 2.1 Primary Objective

- The primary objective of Book-Keeper is to develop a centralized, multi-tenant accounting and financial management platform that enables businesses to replace traditional manual bookkeeping processes with an integrated, automated, and reliable digital accounting system.

- The platform will provide a structured financial management environment where firms can manage multiple businesses and branches, while each branch independently maintains its daily accounting operations through interconnected accounting books.

- Book-Keeper aims to simplify financial operations, improve accounting accuracy, eliminate duplicate recordkeeping, and provide business owners with better financial visibility and control.

### 2.2 Centralized Accounting Management

- Replace traditional manual accounting books with a centralized digital accounting platform.
- Provide four interconnected accounting books: Cash Book, Sales Journal, Petty Cash Book, and Bank Book.
- Maintain a centralized Chart of Accounts and General Ledger for each branch.
- Automatically synchronize financial transactions across relevant accounting books.
- Ensure that every financial transaction follows double-entry accounting principles.
- Maintain accurate and up-to-date account balances.
- Eliminate duplicate financial entries across different accounting books.

### 2.3 Accurate Debit and Credit Management

- Implement standard double-entry bookkeeping principles based on established accounting practices used by internationally recognized accounting software such as QuickBooks.
- Automatically generate appropriate debit and credit entries based on transaction types and account classifications.
- Ensure that every posted financial transaction has equal total debit and credit values.
- Support asset, liability, equity, income, and expense account classifications.
- Maintain accurate transaction histories and account balances.
- Prevent unbalanced journal entries from being posted.
- Support journal adjustments, reversals, and corrections with complete audit trails.

### 2.4 Interconnected Financial Operations

- Integrate all four accounting books through a centralized accounting engine.
- Automatically update relevant account balances when financial transactions are posted.
- Ensure that cash sales, credit sales, customer payments, cash expenses, bank transactions, and petty cash transactions are correctly reflected in the General Ledger.
- Support transfers between Cash, Bank, and Petty Cash accounts without incorrectly recognizing internal transfers as income or expenses.
- Maintain transaction references between originating books and corresponding accounting entries.
- Ensure that financial transactions are recorded only once, regardless of how many accounting views display them.
- Maintain appropriate inter-branch accounting records for transactions involving multiple branches.

### 2.5 Daily Financial Control and Reconciliation

- Provide accurate opening and closing balances for each accounting book.
- Enable branches to manage daily cash receipts and payments.
- Provide daily cash closing and physical cash verification.
- Identify cash shortages, excess cash, and other accounting discrepancies.
- Support bank statement reconciliation.
- Support petty cash verification and replenishment.
- Allow authorized firm administrators to investigate and approve corrections for branch-level accounting discrepancies.
- Maintain complete records of reconciliation activities and financial adjustments.

### 2.6 Multi-Level Business Management

- Enable the Product Owner to manage firms through a centralized back-office interface.
- Allow firms to create and manage multiple businesses.
- Allow businesses to manage multiple branches.
- Provide independent accounting records for each branch.
- Enable firms to monitor financial performance across businesses and branches.
- Provide consolidated and individual financial reports.
- Maintain strict financial data isolation between firms and their respective businesses and branches.

### 2.7 Financial Reporting and Business Visibility

- Generate daily, weekly, monthly, yearly, and custom-period financial reports.
- Provide branch-wise and business-wise financial summaries.
- Generate Trial Balance, Profit and Loss Statements, Balance Sheets, and Cash Flow Statements.
- Provide cash, bank, petty cash, and sales reports.
- Generate customer and account statements.
- Support PDF and CSV report exports.
- Provide centralized firm-level financial monitoring dashboards.

### 2.8 Invoice and Transaction Management

- Generate professional business invoices.
- Maintain customer and invoice records.
- Support cash and credit sales.
- Track outstanding customer payments.
- Support full and partial invoice payments.
- Automatically synchronize invoice-related transactions with relevant accounting books.
- Allow users to download and print generated invoices.
- Maintain a complete history of invoice modifications, payments, and cancellations.

### 2.9 Security, Accountability, and Financial Integrity

- Implement secure authentication and role-based access control.
- Ensure that users can access only authorized businesses, branches, and financial information.
- Maintain a complete audit trail of financial transactions and administrative activities.
- Prevent unauthorized modifications to posted financial records.
- Ensure that sensitive authentication credentials are securely stored and never exposed to administrators.
- Maintain automated database backups and recovery capabilities.
- Ensure financial data consistency through database transactions and accounting validation rules.

### 2.10 Subscription-Based Business Management

- Provide monthly and annual subscription plans.
- Manage subscriptions at the branch level.
- Allow firms to make manual subscription payments for their branches.
- Monitor subscription validity and expiration.
- Temporarily restrict accounting operations when subscriptions expire, according to the configured access policy.
- Allow authorized Product Owner administrators to activate, deactivate, suspend, or restore access to firms, businesses, and branches.

### 2.11 Scalability and Future Development

- Develop the platform using a modular monolithic architecture.
- Separate frontend, backend, and database responsibilities.
- Build reusable accounting modules and services.
- Support future integrations and advanced financial automation.
- Maintain an architecture that can accommodate increasing numbers of firms, businesses, branches, and users.
- Provide a foundation for future expansion into international markets.

### 2.12 Overall Project Goal

Book-Keeper aims to become a comprehensive business accounting and financial management platform that connects daily financial operations, automates accounting processes, maintains accurate financial records, and provides centralized financial control across multiple businesses and branches.

The ultimate goal is to eliminate disconnected manual bookkeeping processes and establish a reliable, scalable, and accessible digital accounting environment for businesses in Sri Lanka and, eventually, international markets.

## 3. Proposed Product Features

Book-Keeper will provide a collection of simple, interconnected accounting and business management features designed to reduce manual work, improve financial accuracy, and provide better visibility into daily business operations.

The product will prioritize usability, simplicity, and performance. Features will be designed to minimize unnecessary steps, avoid complicated interfaces, and allow users to complete common accounting operations quickly.

### 3.1 Branch Dashboard

Each branch will have a centralized dashboard providing a quick overview of its daily financial activities.

Proposed features:

- Display current cash balance.
- Display current petty cash balance.
- Display bank account balances.
- Display daily sales totals.
- Display daily cash receipts and payments.
- Display outstanding customer invoices.
- Display recent financial transactions.
- Display daily cash closing status.
- Highlight cash imbalances and pending reconciliation activities.
- Provide quick-access actions for creating invoices, recording receipts, and recording expenses.

### 3.2 Quick Transaction Management

The system will provide a simple transaction creation interface to reduce repetitive data entry.

Proposed features:

- Quick access to commonly used accounting transactions.
- Create transactions without navigating through multiple screens.
- Automatically generate transaction reference numbers.
- Automatically populate relevant account information.
- Allow users to select customers, suppliers, and payment methods.
- Support transaction descriptions and optional notes.
- Allow users to attach supporting documents or receipts.
- Display transaction confirmation before final posting.

### 3.3 Customer Management

Each branch will be able to maintain its own customer records.

Proposed features:

- Create and manage customer profiles.
- Store customer contact information.
- Maintain customer transaction histories.
- View outstanding customer balances.
- View customer payment histories.
- Generate customer statements.
- Search and filter customer records.

### 3.4 Supplier Management

Each branch will be able to maintain its own supplier records.

Proposed features:

- Create and manage supplier profiles.
- Store supplier contact information.
- Maintain supplier transaction histories.
- Record supplier bills and payments.
- View outstanding supplier balances.
- Generate supplier statements.
- Search and filter supplier records.

### 3.5 Invoice Management

The system will provide a straightforward invoice creation and management interface.

Proposed features:

- Generate professional invoices using predefined templates.
- Customize invoices with business information, logo, and contact details.
- Automatically generate invoice numbers.
- Support cash and credit invoices.
- Support discounts and configurable tax fields.
- Record full and partial customer payments.
- Track invoice statuses such as Draft, Unpaid, Partially Paid, Paid, and Cancelled.
- Maintain invoice history.
- Generate printable PDF invoices.
- Download invoices directly to the user's device.
- Automatically create a Book-Keeper folder inside the Downloads directory when supported by the browser and user permissions.
- Allow users to print invoices.
- Automatically synchronize invoice transactions with the accounting engine.
- Generate customer statements and identify overdue invoices.

### 3.6 Cash Book Management

The Cash Book will manage the main physical cash account of each branch.

Proposed features:

- Record cash receipts.
- Record cash payments.
- Record cash sales.
- Record customer cash payments.
- Record cash withdrawals.
- Record bank deposits.
- Record transfers to Petty Cash.
- Display opening and closing balances.
- View daily cash transaction histories.
- Generate daily cash summaries.
- Support daily physical cash verification.
- Identify cash shortages and excess balances.

### 3.7 Sales Journal Management

The Sales Journal will manage all sales-related transactions.

Proposed features:

- Record cash sales.
- Record credit sales.
- Generate customer invoices.
- Record customer payments.
- Support partial payments.
- Manage sales returns and credit notes.
- Track outstanding customer balances.
- View sales histories.
- Generate daily, weekly, monthly, and custom-period sales reports.
- Automatically synchronize sales transactions with the General Ledger and relevant cash or bank accounts.

### 3.8 Petty Cash Book Management

The Petty Cash Book will manage small daily business expenses.

Proposed features:

- Maintain a separate petty cash balance.
- Record petty cash allocations.
- Record daily petty cash expenses.
- Categorize expenses.
- Attach expense receipts.
- Record petty cash replenishments.
- Display remaining petty cash balances.
- Generate petty cash statements.
- Support physical petty cash verification.

### 3.9 Bank Book Management

The Bank Book will manage the bank accounts maintained by each branch.

Proposed features:

- Create and manage multiple bank accounts.
- Record bank deposits.
- Record bank withdrawals.
- Record customer bank payments.
- Record supplier bank payments.
- Record bank charges and interest.
- Transfer funds between bank accounts.
- Transfer funds between cash and bank accounts.
- View individual bank account balances.
- Generate bank transaction statements.
- Support bank statement reconciliation through imported statements.
- Identify unmatched and duplicate transactions.

### 3.10 Centralized Accounting Engine

The accounting engine will be responsible for maintaining accurate financial records across all four accounting books.

Proposed features:

- Maintain a Chart of Accounts.
- Maintain a General Ledger.
- Automatically generate debit and credit entries.
- Apply double-entry accounting principles.
- Validate that total debits equal total credits before posting.
- Automatically update related account balances.
- Support account-to-account transfers.
- Prevent duplicate transaction posting.
- Maintain transaction references between accounting books.
- Support transaction reversals and adjustment entries.
- Maintain a complete accounting history.

### 3.11 Daily Closing and Reconciliation

The system will provide a simple daily closing process to help branches maintain accurate financial balances.

Proposed features:

- Display expected cash balances.
- Allow users to enter physically counted cash.
- Compare actual cash with system balances.
- Identify cash shortages and excess amounts.
- Display pending transactions.
- Generate daily closing summaries.
- Allow authorized users to investigate discrepancies.
- Record approved adjustments with proper audit trails.
- Maintain daily closing history.

### 3.12 Accounting Reports

The system will provide essential financial reports for branch and firm-level monitoring.

Proposed reports:

- Daily Transaction Report.
- Cash Book Report.
- Sales Journal Report.
- Petty Cash Report.
- Bank Book Report.
- General Ledger Report.
- Trial Balance.
- Profit and Loss Statement.
- Balance Sheet.
- Cash Flow Statement.
- Customer Statement.
- Supplier Statement.
- Accounts Receivable Report.
- Accounts Payable Report.
- Daily Closing Report.

Report functionality:

- Select predefined date ranges.
- Select custom date periods.
- Filter reports by business and branch.
- Search within report results.
- Sort report columns.
- View detailed transactions from report summaries.
- Export reports as PDF and CSV.
- Print generated reports.

### 3.13 Firm Administration Dashboard

The firm dashboard will provide centralized monitoring and management of all businesses and branches belonging to the firm.

Proposed features:

- View overall firm performance.
- View business-wise financial summaries.
- View branch-wise financial summaries.
- Monitor branch cash and bank balances.
- Monitor daily sales performance.
- Identify branches with cash imbalances.
- View branch daily closing statuses.
- Search and filter businesses and branches.
- Generate consolidated financial reports.
- Compare business and branch performance.
- Export reports as PDF and CSV.
- Manage branch users and access permissions.
- Review and authorize branch-level accounting corrections.

### 3.14 User Management and Permissions

The system will provide secure user management with role-based and permission-based access control.

Proposed features:

- Create and manage users.
- Assign users to authorized branches.
- Provide predefined user roles.
- Configure permissions for viewing, creating, editing, approving, and posting transactions.
- Restrict access to sensitive financial information.
- Allow administrators to activate and deactivate user accounts.
- Provide secure password reset functionality.
- Monitor user login activity.
- Maintain user activity histories.

### 3.15 Product Owner Back Office

The Product Owner will have a separate administrative interface for managing the entire Book-Keeper platform.

Proposed features:

- Create and manage firms.
- Activate and deactivate firms.
- Monitor businesses and branches.
- Activate and deactivate businesses and branches.
- Manage firm administrator accounts.
- Monitor active, inactive, and currently online users.
- Monitor subscription statuses.
- Manage monthly and annual subscription plans.
- Record and verify manual subscription payments.
- View platform-wide activity summaries.
- Access authorized administrative audit records.

### 3.16 Subscription Management

The subscription module will manage branch-based subscription access.

Proposed features:

- Monthly and annual subscription plans.
- Branch-level subscription records.
- Manual payment recording by firms.
- Payment verification by Product Owner administrators.
- Subscription expiration notifications.
- Subscription renewal notifications.
- Branch access status management.
- Temporary suspension of accounting operations after subscription expiration.
- Read-only access to historical accounting records according to the subscription policy.

### 3.17 Search, Navigation, and User Experience

Book-Keeper will prioritize a clean and simple user interface.

Proposed features:

- Consistent navigation across all modules.
- Global search for quickly finding customers, suppliers, invoices, and transactions.
- Quick-create actions for frequently used operations.
- Simple forms with only necessary fields.
- Clear transaction status indicators.
- Searchable and filterable data tables.
- Consistent date and currency formats.
- Responsive interface for desktop, tablet, and mobile devices.
- Confirmation messages for important actions.
- Clear error messages with instructions for resolving problems.
- Keyboard shortcuts for commonly used operations.
- Save frequently used report filters and views.

### 3.18 Audit Trail and System Reliability

Proposed features:

- Maintain a complete financial transaction audit trail.
- Record who created, modified, approved, or reversed transactions.
- Record transaction dates and timestamps.
- Maintain a history of important administrative activities.
- Prevent unauthorized changes to posted transactions.
- Maintain automated database backups.
- Provide database recovery capabilities.
- Maintain secure tenant and branch data isolation.

---

## 4. Future Enhancements

The following features may be introduced after the initial MVP once the core accounting platform is stable.

These features should not unnecessarily delay the official launch.

### 4.1 Inventory Management

- Product and service catalog.
- Stock quantity tracking.
- Stock movement history.
- Low-stock notifications.
- Purchase and sales inventory integration.
- Multiple warehouse management.

### 4.2 Advanced Banking

- Direct bank integrations where supported.
- Automatic bank transaction imports.
- Smart transaction matching.
- Automated reconciliation suggestions.
- Payment gateway integrations.

### 4.3 Advanced Financial Management

- Budget management.
- Financial forecasting.
- Department-wise expense tracking.
- Cost centre management.
- Advanced profitability analysis.
- Recurring invoices and expenses.
- Scheduled financial reports.

### 4.4 Business Communication

- Automated invoice reminders.
- Customer payment reminders.
- Email invoice delivery.
- WhatsApp invoice and statement sharing.
- Customer self-service portal.

### 4.5 Advanced User Experience

- Dedicated mobile applications.
- Advanced dashboard customization.
- Saved report configurations.
- Multi-language interface.
- Advanced keyboard navigation.

### 4.6 Intelligent Accounting Assistance

- Automatic transaction categorization suggestions.
- Unusual transaction detection.
- Financial performance insights.
- Cash flow analysis assistance.
- AI-powered accounting assistance.

## 5. Product Development Principles

All proposed features must follow these principles:

1. **Simplicity First:** Features must be easy to understand and operate, even for users with limited accounting software experience.
2. **Minimum Steps:** Common accounting operations should require as few steps as reasonably possible.
3. **Accounting Accuracy:** Financial transactions must follow established accounting principles and maintain accurate debit and credit records.
4. **Automation:** Repetitive accounting calculations and synchronization should happen automatically in the background.
5. **Consistency:** All modules must follow consistent navigation, form layouts, terminology, and interaction patterns.
6. **Visibility:** Users should be able to understand their financial position without navigating through multiple screens.
7. **Security:** Users must only access information and perform operations authorized by their roles and permissions.
8. **Scalability:** The architecture must support future business growth without requiring unnecessary complexity in the initial implementation.
9. **Performance:** Common operations, reports, and dashboard views should load quickly.
10. **User Feedback:** Important actions must provide clear confirmation, and errors must explain what happened and how users can resolve them.

The MVP should prioritize essential accounting operations, interconnected financial records, accurate reporting, and straightforward business management. Advanced features should only be introduced when they provide clear value to users without compromising the simplicity of the platform.


## 6. Key Questions & Clarifications

Before beginning implementation, the following questions must be clarified to establish the exact business requirements, accounting workflows, system behavior, and technical boundaries of Book-Keeper.

These questions are informed by established accounting software such as QuickBooks Online, Zoho Books, and TallyPrime. The objective is to adopt proven accounting practices while maintaining a simple and user-friendly experience.

### 6.1 Business Structure and Organization Management

**Q1. Firm, Business, and Branch Relationship**

Can a single firm manage multiple businesses, with each business containing multiple branches?

- A. Yes, follow the proposed hierarchy: Firm → Business → Branch.
- B. No, a firm should directly manage branches without businesses.

**Recommended: A**

**Q2. Branch Independence**

Should every branch maintain completely independent accounting records, including its own Cash Book, Sales Journal, Petty Cash Book, Bank Book, customers, and suppliers?

- A. Yes, each branch operates independently.
- B. Some records should be shared between branches.

**Recommended: A**, with centralized firm-level reporting.

**Q3. Business-Level Transactions**

Should financial transactions be recorded directly inside businesses, or should all financial transactions belong to individual branches?

- A. All transactions must belong to branches.
- B. Businesses can also maintain independent financial transactions.

**Recommended: A**

### 6.2 User Management and Permissions

**Q4. Branch User Accounts**

How should branch login accounts be managed?

- A. Each branch has one shared username and password.
- B. Each employee has an individual username and password, assigned to a branch.
- C. Support both branch-level and individual employee accounts.

**Recommended: B**

Individual accounts provide better security and transaction accountability.

**Q5. User Roles**

Which predefined roles should be available initially?

- A. Branch Administrator, Accountant, Cashier, and Viewer.
- B. Administrator, Accountant, Cashier, Salesperson, and Viewer.
- C. Allow firms to create completely custom roles.

**Recommended: B**, with customizable permissions introduced gradually.

**Q6. Transaction Approval**

Should financial transactions require approval before they become permanent accounting records?

- A. All transactions are automatically posted.
- B. Only selected transactions require approval.
- C. Every transaction requires administrator approval.

**Recommended: B**

For example, ordinary cash receipts can be posted immediately, while large expenses or sensitive adjustments may require approval.

**Q7. Firm-Level Monitoring**

Should firm administrators be able to view and monitor all branch transactions without automatically having permission to modify them?

- A. Yes, viewing and modifying permissions should be separate.
- B. No, firm administrators should have full access to all branch operations.

**Recommended: A**

### 6.3 Accounting System and Financial Operations

**Q8. Accounting Method**

Which accounting method should Book-Keeper support initially?

- A. Accrual accounting.
- B. Cash accounting.
- C. Both accrual and cash-basis reporting.

**Recommended: A**, with cash-basis reporting available through appropriate report calculations if required.

**Q9. Chart of Accounts**

How should the Chart of Accounts be maintained?

- A. Provide predefined accounting accounts that users can customize.
- B. Allow users to create every account manually.
- C. Provide predefined accounts and allow authorized users to create additional accounts.

**Recommended: C**

**Q10. Opening Balances**

When a new branch starts using Book-Keeper, how should existing financial balances be entered?

- A. Manually enter opening balances for cash, bank, petty cash, and other accounts.
- B. Import opening balances from CSV.
- C. Support both manual entry and CSV import.

**Recommended: C**

Opening balances must be recorded through balanced accounting entries.

**Q11. Cash Book Operations**

Which operations should be available in the Cash Book?

- Cash receipts.
- Cash payments.
- Cash sales.
- Customer cash payments.
- Cash withdrawals.
- Bank deposits.
- Petty cash transfers.
- Cash refunds.

Should all these operations be supported in the initial release?

**Recommended:** Yes, with simple transaction forms.

**Q12. Sales Journal Operations**

Should the Sales Journal support both cash sales and credit sales?

- A. Cash sales only.
- B. Cash and credit sales.
- C. Cash sales, credit sales, sales returns, and credit notes.

**Recommended: C**

**Q13. Petty Cash Management**

How should petty cash be managed?

- A. Maintain one fixed petty cash fund for each branch.
- B. Allow multiple petty cash funds per branch.
- C. Allow firms to configure the number of petty cash funds.

**Recommended: A** for the initial MVP.

**Q14. Bank Account Management**

Should a branch be able to maintain multiple bank accounts?

- A. One bank account per branch.
- B. Multiple bank accounts per branch.
- C. Multiple bank accounts with separate transaction histories and reconciliation.

**Recommended: C**

**Q15. Inter-Branch Transactions**

How should money transfers between branches belonging to the same firm be handled?

- A. Treat each transfer as a separate external payment.
- B. Automatically create linked inter-branch transactions using appropriate due-to and due-from accounts.
- C. Do not support inter-branch transfers.

**Recommended: B**

This prevents transfers from being incorrectly recorded as business income or expenses.

### 6.4 Invoice and Customer Management

**Q16. Invoice Customization**

How much invoice customization should be available?

- A. One standard invoice template.
- B. Multiple predefined invoice templates.
- C. Multiple templates with customizable logos, colors, fields, and layouts.

**Recommended: B** for the MVP.

**Q17. Invoice Numbering**

How should invoice numbers be generated?

- A. One sequential numbering system per firm.
- B. Separate sequential numbering for each branch.
- C. Allow configurable numbering formats for each branch.

**Recommended: C**

**Q18. Customer Payments**

Which payment methods should invoices support?

- Cash.
- Bank transfer.
- Cheque.
- Card.
- Other payment methods.

Should customers be able to pay invoices partially?

**Recommended:** Support multiple payment methods and partial payments, with payment methods configurable by each branch.

**Q19. Customer and Supplier Sharing**

Should customer and supplier records be shared across branches?

- A. Each branch maintains separate customer and supplier records.
- B. All branches share the same records.
- C. Firms can maintain shared master records while allowing branch-specific records.

**Recommended: C**, provided the shared records do not mix branch-level financial balances.

### 6.5 Expenses, Purchases, and Inventory

**Q20. Expense Management**

Should Book-Keeper support general business expenses beyond petty cash expenses?

- A. All expenses must be recorded through Petty Cash.
- B. Support expenses paid through Cash, Bank, and Petty Cash.
- C. Support expenses and supplier bills with payment tracking.

**Recommended: C**

This is important because not every business expense is paid immediately.

**Q21. Inventory Management**

Should inventory and stock management be included in the initial MVP?

- A. No, focus only on accounting and invoicing.
- B. Include basic product and stock management.
- C. Include full inventory management with stock movements and valuation.

**Recommended: A**

Inventory can be introduced as a separate module later.

### 6.6 Financial Reports and Reconciliation

**Q22. Financial Reports**

Which financial reports must be available in the initial MVP?

- Trial Balance.
- Profit and Loss Statement.
- Balance Sheet.
- Cash Flow Statement.
- General Ledger.
- Cash Book Statement.
- Bank Book Statement.
- Petty Cash Statement.
- Sales Report.
- Customer Statement.
- Supplier Statement.

Should all these reports be available at both branch and firm levels?

**Recommended:** Yes, where applicable, with consolidated firm-level reports generated from the underlying branch accounting records.

**Q23. Daily Closing**

How should the daily closing process work?

- A. Automatically calculate balances without user verification.
- B. Require users to enter physically counted cash and compare it with system balances.
- C. Require physical cash verification and administrator approval for discrepancies.

**Recommended: B**, with authorized approval for corrections.

**Q24. Bank Reconciliation**

How should bank reconciliation work initially?

- A. Manual reconciliation.
- B. Import bank statements using CSV and match transactions.
- C. Direct integration with supported banks.

**Recommended: B**

Direct bank integrations can be considered in the future.

### 6.7 Taxation and Currency

**Q25. Currency Support**

Which currency should Book-Keeper support initially?

- A. Sri Lankan Rupees (LKR) only.
- B. Multiple currencies.

**Recommended: A** for the initial Sri Lankan market, while keeping the database architecture ready for future multi-currency support.

**Q26. Tax Management**

How should taxes be managed?

- A. No tax functionality initially.
- B. Allow configurable tax rates on invoices and applicable transactions.
- C. Implement complete tax calculations, reporting, and statutory compliance.

**Recommended: B**

Tax rates and rules should be configurable rather than hardcoded. Sri Lankan tax compliance requirements should be separately validated before implementation.

### 6.8 Subscription and Access Management

**Q27. Subscription Expiration**

What should happen when a branch subscription expires?

- A. Completely block access.
- B. Allow read-only access to historical records.
- C. Allow limited access with restricted accounting operations.

**Recommended: B**

Historical financial records should remain accessible to authorized users.

**Q28. Manual Subscription Payments**

How should subscription payments be verified?

- A. Firm records payment details and Product Owner manually verifies them.
- B. Firm uploads a payment receipt and Product Owner approves it.
- C. Both manual payment recording and receipt uploads.

**Recommended: C**

### 6.9 Data Management and System Reliability

**Q29. Historical Data Import**

Should businesses be able to import existing accounting data from spreadsheets when migrating to Book-Keeper?

- A. No, start with new records.
- B. Support customer, supplier, and opening balance imports.
- C. Support comprehensive historical accounting transaction imports.

**Recommended: B** for the initial MVP.

**Q30. Financial Record Corrections**

How should posted accounting transactions be corrected?

- A. Allow direct editing and deletion.
- B. Allow authorized reversals and adjustment entries while preserving the original transaction.
- C. Allow both editing and reversal with audit logging.

**Recommended: B**

This protects the integrity of financial records.

**Q31. Data Backup and Recovery**

How should the system protect business accounting data?

- A. Daily automated database backups.
- B. Automated backups with point-in-time recovery and scheduled recovery testing.
- C. Manual backups only.

**Recommended: B**, subject to hosting and infrastructure capabilities.

### 6.10 User Interface and Experience

**Q32. Interface Design**

Which interface approach should Book-Keeper follow?

- A. Traditional accounting interface with many options and detailed tables.
- B. Modern, simple dashboard with clear navigation and straightforward transaction forms.
- C. A combination of a simple default interface and advanced options for authorized accounting users.

**Recommended: C**

**Q33. Language Support**

Which languages should be supported initially?

- A. English.
- B. English and Sinhala.
- C. English, Sinhala, and Tamil.

**Recommended:** English initially, with architecture ready for Sinhala and Tamil localization.

**Q34. Device Support**

Which devices should Book-Keeper support?

- A. Desktop and laptop browsers only.
- B. Desktop, laptop, tablet, and mobile browsers.
- C. Dedicated desktop and mobile applications.

**Recommended: B**, with a desktop-first accounting interface.

**Q35. Notifications**

Which notifications should the system provide?

- Subscription expiration.
- Outstanding customer payments.
- Cash imbalances.
- Pending transaction approvals.
- Daily closing reminders.
- Important system announcements.

Should notifications appear inside the application, through email, or both?

**Recommended:** In-app notifications initially, with email notifications for important events.

---

## 7. Research-Based Product Design Principles

The following design principles are inspired by the approaches used by established accounting platforms.

### QuickBooks-Inspired Features

- Dashboard with an overview of business income, expenses, and financial activity.
- Separate customer and supplier management.
- Simple invoice and payment workflows.
- Bank transaction matching and reconciliation.
- Permission-based user management.

### Zoho Books-Inspired Features

- Quick-create functionality accessible from different modules.
- Recent transaction history.
- Configurable user roles.
- Transaction approval workflows.
- Customizable document templates and notifications.

### TallyPrime-Inspired Features

- Voucher-based transaction entry.
- Predefined accounting ledgers and account groups.
- Fast transaction navigation.
- Drill-down reporting from summaries to individual transactions.
- Complete transaction edit history and audit controls.

### Book-Keeper's Product Design Direction

Book-Keeper will combine these proven practices into a simpler user experience.

The application should prioritize:

1. Quick transaction entry.
2. Automatic debit and credit calculations.
3. Interconnected accounting books.
4. Clear daily financial balances.
5. Easy-to-understand dashboards.
6. Simple financial reporting.
7. Strong transaction traceability.
8. Minimal navigation and unnecessary data entry.

The objective is to provide professional accounting functionality without making ordinary branch users deal with unnecessary accounting complexity.

---

## 8. Scope Finalization

The answers to these questions will be used to finalize the functional requirements, accounting workflows, database architecture, API structure, and implementation roadmap.

Any feature that is not essential to the initial official launch should be considered for a future development phase.

The final system requirements should distinguish between:

- **MVP Requirements:** Essential functionality required for the official product launch.
- **Future Requirements:** Features that can be implemented after the core platform becomes stable.
- **Out of Scope:** Features intentionally excluded from the current development plan.

All financial operations must follow the approved accounting principles and maintain accurate, traceable, and balanced accounting records.

---

## 9. Decisions Made (November 2026)

### 9.1 Q1–Q35: Question Answers

| # | Question | Decision |
|---|----------|----------|
| Q1 | Firm → Business → Branch hierarchy | ✓ Decided: **A** |
| Q2 | Branch independence | ✓ Decided: **A** |
| Q3 | Transactions belong to branches | ✓ Decided: **A** |
| Q4 | Branch user account type | ✓ Decided: **B** (individual employee accounts) |
| Q5 | Predefined user roles | ✓ Decided: **B** |
| Q6 | Transaction approval workflow | ✓ Decided: **B** (selective) |
| Q7 | Firm viewer privileges | ✓ Decided: **A** |
| Q8 | Accounting method | ✓ Decided: **A** (accrual) |
| Q9 | Chart of Accounts structure | ✓ Decided: **C** |
| Q10 | Opening balances entry | ✓ Decided: **C** |
| Q11 | Cash Book operations | ✓ Decided: **All 8 operations in MVP** |
| Q12 | Sales Journal scope | ✓ Decided: **C** |
| Q13 | Petty cash funds per branch | ✓ Decided: **A** |
| Q14 | Bank accounts per branch | ✓ Decided: **C** |
| Q15 | Inter-branch transfers | ✓ Decided: **B** (due-to/due-from) |
| Q16 | Invoice templates | ✓ Decided: **B** |
| Q17 | Invoice numbering | ✓ Decided: **C** |
| Q18 | Customer payment methods | ✓ Decided: **multiple + partial** |
| Q19 | Customer/supplier sharing | ✓ Decided: **C** |
| Q20 | Expense handling | ✓ Decided: **C** |
| Q21 | Inventory management | ✓ Decided: **A** (deferred to future) |
| Q22 | Financial reports in MVP | ✓ Decided: **All 12 reports at branch & firm level** |
| Q23 | Daily closing process | ✓ Decided: **B** |
| Q24 | Bank reconciliation | ✓ Decided: **B** |
| Q25 | Currency support | ✓ Decided: **A** (LKR only) |
| Q26 | Tax management | ✓ Decided: **B** (configurable rates, deferred specifics) |
| Q27 | Subscription expiration | ✓ Decided: **B** |
| Q28 | Payment verification | ✓ Decided: **C** |
| Q29 | Historical data import | ✓ Decided: **B** |
| Q30 | Financial record corrections | ✓ Decided: **B** |
| Q31 | Database backups | ✓ Decided: **B** |
| Q32 | Interface design | ✓ Decided: **C** |
| Q33 | Language support | ✓ Decided: **A** (English) |
| Q34 | Device support | ✓ Decided: **B** |
| Q35 | Notification channels | ✓ Decided: **B** (in-app + email) |

### 9.2 Additional Decisions (Outside Q1–Q35)

| # | Topic | Decision |
|---|-------|----------|
| S1 | Password visibility | ✓ Decided: **Passwords are hashed with bcrypt (cost factor 12); never exposed to any user**. Firm admins use secure password-reset via OTP/email. |
| S2 | Invoice download storage | ✓ Decided: **Browser download API** – saves to `Downloads/bookkeeper` folder automatically. |
| S3 | Sri Lankan tax specifics | ✓ Decided: **Deferred to future development** – no tax rates/rules configured in MVP. |
| S4 | Currency decimal precision | ✓ Decided: **Always 2 decimal places (100.00)** – amounts stored as decimals/cents to avoid rounding. |

### 9.3 Security Notice (Resolved)

✅ **Password Security - RESOLVED**  
Per industry best practices (QuickBooks, Zoho Books, TallyPrime):

- All passwords are hashed with bcrypt (cost factor 12) before storage.
- No user interface displays or exposes plaintext passwords.
- Secure password-reset flow via OTP sent to registered email addresses.
- Firm/product owner admin roles have no access to user credentials.
- OAuth 2.0 with short-lived JWTs for session management.
