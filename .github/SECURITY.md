# Security policy / سياسة الأمن

## Supported versions

Click26 has no production release or production service at this time. The public `main` branch contains prototypes and test-only flows; it is not a supported deployment target. See the internal readiness register at [`docs/SECURITY.md`](../docs/SECURITY.md).

## Reporting a vulnerability

Please do not publish credentials, personal data, or exploitable details in a public issue or pull request. If GitHub's **private vulnerability reporting** feature is enabled for this repository, use it from the Security tab. Otherwise, contact the repository maintainer through the verified contact route on the GitHub profile and request a private channel before sending technical details.

Include the affected commit or path, the impact, and a minimal reproduction using synthetic data. Do not attach live credentials or customer data. A report is not permission to access or test third-party systems. There is no production incident-response SLA while the project remains a prototype.

## Scope

The demo checkout, identity, and finance paths must not be used with real users, production data, payment providers, or real money. Do not attempt to access infrastructure or accounts that you do not own or have explicit authorization to test.
