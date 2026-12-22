# Contributing

Thank you for considering a contribution to Sindhi Virtual Friend.

## Before you start

- Check existing issues and pull requests to avoid duplicate work.
- For significant changes, open an issue first and describe the problem and proposed approach.
- Do not include API keys, access tokens, personal media, private logs or other sensitive information in issues or pull requests.

## Local setup

1. Install Node.js 20 or later and npm.
2. Clone the repository.
3. Run npm install.
4. Copy .env.example to .env.local.
5. Configure a server-side Gemini API key and a supported Gemini Live model.
6. Run npm run dev.

See the README for full setup and deployment instructions.

## Development expectations

- Keep provider credentials on the backend. Never expose secrets through VITE_* variables.
- Preserve audio-only operation when optional camera access is unavailable.
- Handle browser media permissions and cleanup paths carefully.
- Keep WebSocket event names and payloads consistent between frontend and backend.
- Avoid claiming support for providers or features that have not been implemented and tested.
- Keep user-facing Sindhi messages clear and respectful.
- Add or update documentation when changing configuration, deployment or event contracts.

## Before opening a pull request

Run:

```bash
npm run lint
npm run build
```

In your pull request description, include:

- The problem being solved and why the change is needed.
- A concise summary of implementation decisions.
- How the change was tested, including browser and device details when relevant.
- Screenshots or a short recording for visible UI changes, with no personal or sensitive data.
- Any new environment variables, deployment steps or security implications.

## Pull request scope

Prefer focused pull requests with one clear purpose. Do not combine unrelated refactors, visual changes and provider rewrites unless they are required to deliver the same feature.
