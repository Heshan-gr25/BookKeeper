# Audit-log access policy

General audit logs include authentication and staff activity and are restricted to
Product Owner, Firm Administrator, Business Owner, and Branch Admin. Existing
tenant hierarchy and RLS constraints continue to scope each request. Platform
audit access remains exclusive to Product Owner.

Accountant, Cashier, Salesperson, and Viewer do not receive general audit access.
Their existing accounting records, reports, and workflows retain their existing
permissions. A separate accounting-history view or dedicated auditor role is not
introduced by this change; neither should be implemented by granting a generic
Viewer unrestricted access to security events.

This supersedes the original specification's all-role audit matrix. It applies
least privilege to Book-Keeper's roles; standards do not prescribe these job titles.
See [OWASP Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
and [NIST SP 800-53 AU-9](https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-53r5.pdf).

JSON and CSV requests require the audit permission and an eligible role. Legacy
branch grants cannot restore access for excluded roles, and new grants are rejected.
The capabilities UI locks those cells. No migration or deletion of stored audit
events is required. Navigation excludes audit logs for these roles, direct workspace
URLs fall back to the dashboard, and hydration skips audit requests even if cached
client permissions still contain the old grant.
