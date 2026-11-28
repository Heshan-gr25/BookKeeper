# Changelog

All notable changes to the Book-Keeper project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Architecture Decision Record (ADR-001) template for documenting major architectural decisions
- Comprehensive CLAUDE.md guide with clean architecture principles, Go naming conventions, security best practices
- Operational documentation suite in `docs/06.Operations/`:
  - Subscription lifecycle management with billing models and dunning strategy
  - Audit trail design with event schema and retention policies
  - Backup and disaster recovery procedures with RTO/RPO objectives

### Security
- bcrypt password hashing with cost factor 12
- RS256 JWT authentication (24-hour access token expiry, 30-day refresh token expiry)
- Multi-tenant data isolation via tenant_id on all tenant-scoped tables
- PostgreSQL Row-Level Security (RLS) policies for defense in depth

## [0.1.0] - 2024-01-15

### Added
- Initial project structure with clean architecture layers
- Multi-tenant SaaS accounting platform foundation
- Four books of accounting: Cash, Sales, Petty Cash, Bank
- Journal Entry state machine: Draft → Pending Approval → Approved → Posted → Cancelled
- Sri Lankan Rupee (LKR) base currency with 15% VAT rate default
- Basic user authentication and authorization framework
- API endpoints for subscription management
- Documentation for development, security, and operational procedures

---

For older versions, please check the git history.