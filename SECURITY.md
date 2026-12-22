# Security Policy

## Supported project status

Sindhi Virtual Friend is an active prototype. It is not currently an authenticated, multi-tenant production service. Do not send confidential, regulated or sensitive personal information through a public deployment.

## Reporting a vulnerability

Please do not publish exploitable details in a public issue.

Use GitHub's private vulnerability reporting for this repository when available. If private reporting is unavailable, contact the maintainer through the public contact channels on the maintainer's GitHub profile and request a private security contact route.

Include, where possible:

- A concise description of the vulnerability and its potential impact.
- Affected file, endpoint or deployment configuration.
- Reproduction steps or a proof of concept that does not access other people's data.
- Any suggested mitigation.

Allow reasonable time for investigation and a fix before public disclosure.

## Security notes

- Keep GEMINI_API_KEY server-side and out of source control.
- Configure ALLOWED_ORIGINS with exact production frontend origins.
- Use HTTPS/WSS.
- Treat origin allowlisting and connection caps as safeguards, not authentication.
- Add authentication, authorization, per-user quotas and abuse controls before opening the service to a public audience.
- Review the AI provider's current data-processing and retention terms before sending media.
