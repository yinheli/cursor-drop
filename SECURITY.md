# Security Policy

## Supported Versions

Cursor Drop is currently in preview. Security fixes are provided for the latest release and the current `main` branch. Please upgrade to the latest release before reporting an issue; older preview builds are not supported.

| Version | Supported |
| --- | --- |
| Latest release | ✅ |
| `main` branch | ✅ |
| Older releases | ❌ |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Use GitHub's private vulnerability reporting:

1. Open the repository's **Security and quality** tab.
2. Click **Report a vulnerability**.
3. Describe the issue in the private advisory form.

If private vulnerability reporting is not available, open a minimal public issue asking for a private contact channel — do not include vulnerability details, affected versions, or reproduction steps.

Please include as much of the following as possible:

- Affected version, commit, or operating system.
- Steps to reproduce or a proof of concept.
- Impact (for example: unauthorized pasting, token disclosure, path traversal, or local privilege escalation).
- Any suggested fix or mitigation (optional).

## Scope

Security issues we especially care about include:

- Pairing token or authentication bypass, or unauthorized devices sending content.
- The LAN listener exposing information it should not, or logs/receipts leaking tokens or clipboard contents.
- Paste pipeline issues (clipboard writes, simulated paste) and Accessibility permission checks.
- Path handling for themes, static assets, or saved images (path traversal or arbitrary file read/write).
- Supply-chain issues in dependencies, builds, or packaging.

The following are generally not considered security vulnerabilities:

- Issues that require an attacker to already have local login or physical access to the computer.
- SmartScreen or Gatekeeper warnings caused by unsigned preview builds (a known limitation of the preview).
- Expected failures when using Cursor Drop in secure input/password fields — unless the failure is not properly detected and reported.

## What to Expect

This is a small project, so response times may vary. We will review reports privately, ask for clarification if needed, and work on a fix without public disclosure until a remediation is available. We will coordinate disclosure with you and can credit you in the advisory unless you prefer to remain anonymous.

Thank you for reporting responsibly.
