# Architecture

This document describes the current implementation, not a proposed future design.

## Components

### Browser application

- Entry point: index.tsx
- Main interface and call lifecycle: App.tsx
- Shared call and transcription types: types.ts
- Audio encoding/decoding helpers: utils/audioUtils
- Build tool: Vite

The browser requests microphone access and attempts camera access. If the camera is unavailable but microphone access succeeds, the interface can continue in audio-only mode.

The frontend creates an input audio context targeting 16 kHz and an output audio context targeting 24 kHz. Microphone audio is converted to PCM and sent as JSON WebSocket messages. When video is enabled, the client samples a frame approximately once per second, scales it to 320 × 240 and encodes it as JPEG before sending it.

### Backend

The Express server in server.ts hosts:

- GET /api/health — a lightweight health/configuration response.
- /ws/live — the WebSocket endpoint for live sessions.
- Production static-file serving from dist.
- Vite middleware during local development.

The backend owns the Gemini API key and creates one Gemini Live session for each accepted WebSocket client.

### Provider integration

The current provider adapter is Gemini Live through @google/genai. The server sends a Sindhi-language system instruction and configures audio responses and transcription events.

The AI_PROVIDER setting is a guard/configuration selector, not a universal provider abstraction. Any value other than gemini-live is rejected for live audio/video sessions. Supporting OpenRouter, OpenAI-compatible chat APIs or another real-time provider requires an explicit adapter with a defined input/output contract.

## WebSocket event contract

### Browser to server

| Event | Payload | Meaning |
| --- | --- | --- |
| audio | { type: "audio", data: string } | Base64-encoded PCM audio data. |
| video | { type: "video", data: string } | Base64-encoded JPEG frame. |

### Server to browser

| Event | Payload fields | Meaning |
| --- | --- | --- |
| open | type | Provider session is ready. |
| audio | data | Base64-encoded generated audio. |
| inputTranscription | text | User speech transcription. |
| outputTranscription | text | Assistant speech transcription. |
| interrupted | type | Provider interrupted the current response. |
| turnComplete | type | Provider reports completion of a response turn. |
| error | code, message | Session or configuration error. |
| close | type | Provider session closed. |

Malformed messages are ignored by the current server handler. Payload size is also constrained by the WebSocket server configuration.

## Configuration and deployment

The Vercel frontend uses VITE_WS_URL to connect to the persistent backend. The Render service uses render.yaml and exposes the HTTP health endpoint. Production deployments should use an exact frontend origin allowlist and a secure wss:// endpoint.

## Security boundaries

Current safeguards include:

- Server-side provider credentials.
- WebSocket origin allowlisting when ALLOWED_ORIGINS is configured.
- Maximum WebSocket payload size.
- Maximum concurrent WebSocket connections.
- WebSocket compression disabled.

Current gaps include:

- No user authentication or authorization.
- No per-user or per-IP rate limiting.
- No application-level quota or billing controls.
- No application database or conversation-history storage.
- No dedicated monitoring, tracing or alerting integration.

Origin validation is not authentication. Connection and payload limits reduce some operational risks but do not make an unauthenticated endpoint production-safe.

## Data flow and privacy

The browser captures microphone audio and, when enabled, camera frames. Those media payloads travel to the application backend and are forwarded to Gemini Live. Provider-generated audio and transcription events travel back through the backend to the browser.

The current application server does not implement an application database or media archive. This statement does not describe or guarantee the provider's retention or processing practices. Review Google's current terms and data-handling documentation before using the service with sensitive data.
