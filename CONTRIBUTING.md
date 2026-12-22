# Contributing to Sindhi Virtual Friend

Thank you for your interest in improving **Sindhi Virtual Friend (ورچوئل دوست)**. Whether you are fixing a bug, improving Sindhi localization, or enhancing audio/video reliability, please follow the workflow below.

## Local Setup

1. Ensure **Node.js 22+** and **npm 10+** are installed.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy `.env.example` to `.env.local` and configure `GEMINI_API_KEY`.
4. Start the development server:
   ```bash
   npm run dev
   ```

## Development Workflow

1. Create a descriptive branch from `main` (e.g., `fix/audio-worklet-capture`, `docs/improve-setup`).
2. Keep changes focused and minimal; preserve existing RTL layout and Sindhi copy conventions unless the task targets them.
3. Never commit secrets, `.env`, `.env.local`, or personally identifiable logs.
4. Keep `@google/genai` usage strictly server-side inside `server.ts` — do not expose API keys to browser code.

## Verification Checklist

Before opening a pull request, verify both type checking and the production bundle succeed:

```bash
npm run lint
npm run build
```

When modifying `server.ts`, also verify Node 22 native TypeScript compatibility (avoid TypeScript `enum`, `namespace`, or parameter properties, and use `import type` for type-only imports) and confirm:

```bash
node --check server.ts
```

## Pull Request Guidelines

- Provide a clear summary of **what** changed and **why**.
- Include browser/OS details when changing Web Audio, `getUserMedia`, or WebSocket behavior.
- Note any new environment variables in `.env.example` and `README.md`.

## Reporting Bugs

Please open an issue including:
- Expected vs. actual behavior
- Browser name/version and operating system
- Relevant console errors (with any secrets or personal data removed)
