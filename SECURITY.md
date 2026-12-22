# Security Policy

## Credential & Key Management

- **Server-Side Only:** All Gemini Live API requests originate from `server.ts` using `process.env.GEMINI_API_KEY`. No API keys or secrets are embedded in client bundles.
- **Environment Isolation:** `.env`, `.env.*` (except `.env.example`), and `*.local` files are excluded via `.gitignore`.
- **No Key Entry UI:** End users are never asked to enter or store API keys in the browser.

## Privacy & Media Handling

- **Explicit Consent:** Camera and microphone streams are requested only when a user initiates a call and remain under browser permission controls.
- **Ephemeral Streaming:** Audio and video frames are forwarded over the active WebSocket session in memory and are not stored or logged on disk by the server.
- **Immediate Release:** Ending a call, encountering a fatal error, or closing/unmounting the app stops all active `MediaStreamTrack`s and closes the upstream Live API session.

## Deployment Recommendations

When hosting this application publicly:
- Serve the application over **HTTPS / WSS** (required by modern browsers for `getUserMedia` outside `localhost`).
- Configure `GEMINI_API_KEY` using your hosting provider's secret manager.
- Apply origin checks, rate limiting, or authentication in front of `/ws/live` according to your organization's access policy.

## Reporting a Vulnerability

If you discover a security vulnerability, please do **not** open a public issue containing exploit details or sensitive data. Contact the repository maintainer directly through their GitHub profile or private security advisory tab with steps to reproduce and impact details.
