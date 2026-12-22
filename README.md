# Sindhi Virtual Friend

A browser-based Sindhi virtual friend with live microphone audio, optional camera frames, and spoken AI responses.

## Architecture

- **Frontend:** React + TypeScript + Vite, deployed as static assets on Vercel.
- **Live backend:** Express + WebSocket bridge, deployed on a persistent Node host such as Render.
- **Current live provider:** Gemini Live. Provider credentials remain on the backend.

> Important: OpenRouter and most OpenAI-compatible chat APIs expose request/response text completion endpoints. They are not drop-in replacements for the Gemini Live audio/video WebSocket protocol used by this application. A separate text-chat or provider-specific realtime adapter is required to support those APIs. Do not set `AI_PROVIDER` to another value and expect live calls to work.

## Local development

1. Install Node.js 20 or later.
2. Run `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Set `GEMINI_API_KEY` and `GEMINI_LIVE_MODEL` to valid values from your Google AI account.
5. Run `npm run dev`.

The app and WebSocket bridge run together locally. Open the URL printed by the server.

## Deploy the backend (Render)

1. Create a new **Web Service** from this repository.
2. Render can use the included `render.yaml` blueprint, or set:
   - Build command: `npm install && npm run build`
   - Start command: `npm run start`
   - Health check path: `/api/health`
3. Add these backend environment variables:
   - `NODE_ENV=production`
   - `AI_PROVIDER=gemini-live`
   - `GEMINI_API_KEY` = your secret Gemini API key
   - `GEMINI_LIVE_MODEL` = a currently supported Gemini Live model for your account
   - `ALLOWED_ORIGINS` = the exact Vercel origin, e.g. `https://your-project.vercel.app`
4. Deploy and verify `https://YOUR-BACKEND/api/health` returns JSON with `ok: true`.

Do not commit API keys or put them in frontend variables.

## Deploy the frontend (Vercel)

1. Import this GitHub repository into Vercel.
2. Set the project root to the repository root. Vercel detects Vite; the included `vercel.json` sets the build output to `dist`.
3. Add the build environment variable:
   - `VITE_WS_URL=wss://YOUR-BACKEND.onrender.com/ws/live`
4. Deploy the frontend.
5. Add the deployed Vercel origin to the backend's `ALLOWED_ORIGINS` and redeploy the backend.

Use the full secure `wss://` URL in production. Vite environment variables are public and must never contain API keys.

## Provider configuration

The live bridge currently supports:
- `AI_PROVIDER=gemini-live`
- `GEMINI_API_KEY`
- `GEMINI_LIVE_MODEL`
- Optional `GEMINI_VOICE`

The model is configurable instead of being hard-coded. The backend rejects unsupported live provider names with a clear error instead of silently trying an incompatible chat API.

## Security and operations

- Provider secrets are read only by the backend.
- WebSocket origin allowlisting is available through `ALLOWED_ORIGINS`.
- WebSocket payload size and concurrent connection limits are configurable.
- `/api/health` reports service and provider configuration status without exposing secrets.
- Use HTTPS/WSS in production.
- Add authentication and per-user quotas before opening this service to a public, untrusted audience. Origin checks and connection caps are not user authentication.

## Commands

- `npm run dev` — local full-stack development.
- `npm run lint` — TypeScript check.
- `npm run build` — TypeScript check and production Vite build.
- `npm run start` — production Node server through `tsx`.
