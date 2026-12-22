# Sindhi Virtual Friend

A browser-based, Sindhi-first voice companion built with React and TypeScript. It streams microphone audio to a server-side Gemini Live session, can optionally send camera frames, and plays spoken AI responses with live transcriptions.

[![GitHub stars](https://img.shields.io/github/stars/Ghulam-Mustafa-Keerio/Virtual-Friend-?style=flat-square)](https://github.com/Ghulam-Mustafa-Keerio/Virtual-Friend-/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/Ghulam-Mustafa-Keerio/Virtual-Friend-?style=flat-square)](https://github.com/Ghulam-Mustafa-Keerio/Virtual-Friend-/network/members)
[![Open issues](https://img.shields.io/github/issues/Ghulam-Mustafa-Keerio/Virtual-Friend-?style=flat-square)](https://github.com/Ghulam-Mustafa-Keerio/Virtual-Friend-/issues)

> **Project status:** Active prototype. The current real-time audio/video path uses Gemini Live. Review the limitations below before deploying it for public or organizational use.

## Project overview

Sindhi speakers should be able to interact with conversational AI in a familiar language and through a natural voice interface. Sindhi Virtual Friend explores that experience in the browser, with an optional camera stream and user-controlled microphone and camera settings.

The project is also a full-stack example of connecting browser media APIs to a persistent WebSocket backend and a real-time generative AI service.

## Current capabilities

- Sindhi-first conversational interface and assistant instructions.
- Browser microphone capture and PCM audio streaming.
- Optional camera capture; sampled JPEG frames are sent during an active session.
- Generated speech playback and live transcription events.
- Microphone mute, camera toggle, call start and call end controls.
- Audio-only fallback when camera access is unavailable.
- Server-side provider credentials; the Gemini API key is not sent to the browser.

## Technology

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Frontend | React 19, TypeScript, Vite | Browser interface and interaction state |
| Browser media | MediaDevices, Web Audio API, Canvas | Microphone capture, audio processing and optional camera frames |
| Backend | Node.js, Express | HTTP health endpoint and application server |
| Real-time transport | WebSocket (ws) | Browser-to-backend media and event transport |
| AI integration | Google GenAI SDK / Gemini Live | Real-time audio conversation and optional visual context |
| Frontend hosting | Vercel | Static Vite build |
| Backend hosting | Render or another persistent Node host | Long-lived WebSocket connection |

## Architecture

The frontend and backend are deployed separately in production. The browser connects to the backend using a secure WebSocket URL; the backend creates and manages the Gemini Live session.

```mermaid
flowchart LR
    U[User browser] -->|Microphone audio| F[React + TypeScript UI]
    U -->|Optional camera frames| F
    F -->|JSON media messages over WSS| B[Express + WebSocket backend]
    B -->|Gemini Live session| G[Google Gemini Live]
    G -->|Audio and transcription events| B
    B -->|WebSocket events| F
    F -->|Spoken response and captions| U
```

### Runtime flow

1. The user starts a conversation and grants the required browser media permissions.
2. The frontend opens a WebSocket connection to /ws/live.
3. The backend validates the connection origin and checks connection capacity.
4. The backend opens a Gemini Live session using server-side credentials.
5. The browser streams microphone audio; camera frames are sent only when camera access is available and enabled.
6. The backend forwards provider audio and transcription events to the browser.
7. Ending the call closes the WebSocket, releases media tracks and audio resources, and closes the provider session.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for implementation details.

## Run locally

### Requirements

- Node.js 20 or later
- npm
- A Google AI API key with access to a supported Gemini Live model
- A modern browser with microphone support; camera access is optional

### Setup

```bash
git clone https://github.com/Ghulam-Mustafa-Keerio/Virtual-Friend-.git
cd Virtual-Friend-
npm install
cp .env.example .env.local
```

Edit .env.local and provide your server-side Gemini credentials:

```env
AI_PROVIDER=gemini-live
GEMINI_API_KEY=your_server_side_api_key
GEMINI_LIVE_MODEL=your_supported_gemini_live_model
GEMINI_VOICE=Kore
PORT=3000
NODE_ENV=development
ALLOWED_ORIGINS=http://localhost:3000,http://localhost:5173
```

Start the application:

```bash
npm run dev
```

Open the local URL printed in the terminal. Express and Vite development middleware run together.

## Configuration reference

| Variable | Required | Description |
| --- | --- | --- |
| AI_PROVIDER | Yes | Currently supported live value: gemini-live. |
| GEMINI_API_KEY | Yes | Gemini credential. Backend only; never expose it in a VITE_* variable. |
| GEMINI_LIVE_MODEL | Yes | Gemini Live model identifier available to your account. |
| GEMINI_VOICE | No | Provider voice name; defaults to Kore. |
| PORT | No | HTTP/WebSocket server port; defaults to 3000. |
| NODE_ENV | No | Set to production for production static-file serving. |
| ALLOWED_ORIGINS | Production | Comma-separated exact browser origins permitted to open WebSocket connections. |
| WS_MAX_CONNECTIONS | No | Maximum concurrent WebSocket clients; defaults to 20. |
| WS_MAX_PAYLOAD_BYTES | No | WebSocket payload limit in bytes; defaults to 1048576. |
| VITE_WS_URL | Production frontend | Full backend WebSocket URL, e.g. wss://your-service.onrender.com/ws/live. Public frontend setting, not a secret. |

Keep .env.local out of Git. The committed .env.example contains placeholders only.

## Deployment

The repository includes configuration for a split deployment.

### Deploy the backend

1. Create a Node.js Web Service from this repository on Render.
2. Use render.yaml, or configure:
   - Build: npm install && npm run build
   - Start: npm run start
   - Health check: /api/health
3. Configure GEMINI_API_KEY, GEMINI_LIVE_MODEL and ALLOWED_ORIGINS as backend environment variables.
4. Set ALLOWED_ORIGINS to the exact deployed frontend origin.
5. Deploy and check https://YOUR-BACKEND/api/health.

### Deploy the frontend

1. Import the repository into Vercel.
2. Keep the project root at the repository root.
3. Set VITE_WS_URL=wss://YOUR-BACKEND.onrender.com/ws/live in the Vercel project environment.
4. Deploy the frontend.
5. Confirm the Vercel origin is included in the backend ALLOWED_ORIGINS setting.

Use HTTPS and WSS in production. vercel.json configures the Vite build output and SPA rewrite. render.yaml describes the persistent WebSocket backend.

## Commands

| Command | Purpose |
| --- | --- |
| npm run dev | Start the full-stack local development server. |
| npm run build | Run the TypeScript check and create the production Vite build. |
| npm run lint | Run the TypeScript check. |
| npm run start | Start the production Node server. |
| npm run preview | Preview the built frontend with Vite. |

## Current scope and limitations

Transparency matters when evaluating an AI project. The current implementation has these boundaries:

- **Gemini Live is the only implemented live provider.** OpenRouter and most OpenAI-compatible APIs provide text request/response interfaces; they are not drop-in replacements for this application's real-time audio/video session protocol. Supporting another provider requires a separate adapter and a defined text or real-time interaction mode.
- **No application-level user authentication is implemented.** Origin allowlisting and connection limits are operational safeguards, not identity or access control.
- **No application database or conversation-history persistence is implemented in the current server path.**
- **Camera input is optional.** The browser sends sampled image frames during an active call; this is not a continuous video recording feature.
- **Provider processing is involved.** Audio and optional image frames are transmitted to Google Gemini Live. Review the provider's current terms, privacy documentation and data-handling settings before using this with sensitive or organizational information.
- **Production readiness requires additional work**, including user authentication, per-user quotas, abuse controls, observability, operational alerting and a documented data-retention policy.

These limitations define the next engineering work rather than features that should be assumed to exist.

## Security and privacy

- Never commit API keys, access tokens or production environment files.
- Keep provider credentials on the backend.
- Configure an explicit ALLOWED_ORIGINS list in production.
- Use HTTPS/WSS and restrict deployment secrets to the backend service.
- Do not use this prototype to process confidential, regulated or sensitive personal information without an approved security and privacy review.
- Report suspected vulnerabilities privately; see [SECURITY.md](SECURITY.md).

## Contributing

Bug reports, reproducible fixes, documentation improvements and provider-adapter proposals are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

No license has been specified in this repository yet. Until a license is added by the project owner, do not assume that the code is available for reuse, redistribution or commercial use.

## Maintainer

**Ghulam Mustafa**  
[GitHub](https://github.com/Ghulam-Mustafa-Keerio) · [LinkedIn](https://www.linkedin.com/in/ghulammustafakeerio/)

For technical questions, open a GitHub issue with a clear description and reproduction steps.
