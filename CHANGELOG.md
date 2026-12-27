# Changelog

All notable changes to TTU Marketplace will be documented in this file.

This project follows Semantic Versioning.

## [Unreleased]

### Changed
- Replaced Firebase-based registration with Cognito email-code sign-up and confirmation.
- Added Pre Sign-up TTU email enforcement and Post Confirmation profile provisioning.
- Applied verified TTU membership checks to protected backend functions.
- Removed retired registration source and synchronized active Lambda source with deployed package hashes.
- Kept existing production frontend design and deployment workflow.

### Planned
- Permanent account deletion.
- Transactional database statistics counters.
- Final security and accessibility testing.
- Multi-user integration testing.

## [0.1.0] - 2026-11-29

### Added
- TTU email verification integration.
- AWS Cognito authentication.
- User profiles and account settings.
- Marketplace listings and categories.
- Saved items.
- Direct messaging.
- Notifications.
- User discovery and search.
- Reporting and support.
- Administrator dashboard.
- Multi-factor authentication.
- Shared administrator statistics cache.

### Fixed
- Administrator statistics IAM permission issue.
- Navigation and authentication errors.

### Known Issues
- TTU verification email delivery requires further testing.
- Permanent account deletion is pending.
- Full live integration testing is pending.