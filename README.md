# Sindhi Virtual Friend (ورچوئل دوست)

A real-time, full-stack multimodal voice and video companion designed for natural **Sindhi** conversation. Built with **React 19**, **TypeScript**, **Express 5**, **WebSockets**, and the **Gemini Live API**, it pairs low-latency bidirectional audio and live camera context with a warm, RTL-first interface.

![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-22%2B-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-6-646CFF?logo=vite&logoColor=white)
![WebSocket](https://img.shields.io/badge/Protocol-WebSocket-0F766E)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

---

## Executive Summary (For Hiring Managers & Organizations)

Voice-first AI products often fall short in two areas: **low-resource language support** and **browser media reliability**. **Sindhi Virtual Friend** addresses both in a focused, production-minded full-stack application:

- **Inclusive, Low-Resource Language UX:** End-to-end RTL interface (`dir="rtl"`, `lang="sd"`, `Lateef` typography) engineered for natural spoken Sindhi dialogue with Sufi-inspired conversational warmth.
- **Secure Full-Stack Architecture:** All Gemini Live API credentials and streaming sessions live strictly on the Node.js backend behind a lightweight WebSocket bridge (`/ws/live`) — API keys are never exposed to the browser bundle.
- **Resilient Browser Media Engineering:** Handles real-world hardware quirks including locked/busy microphones (`NotReadableError`), unsupported sample rates, progressive constraint fallbacks, alternate mic discovery, gapless audio playback scheduling, and barge-in interruption handling.
- **Clean, Maintainable Footprint:** Minimal dependencies, strict TypeScript separation across UI, audio signal processing, shared types, and server relay — easy for teams to audit, extend, or deploy.

---

## Core Features

- **Real-Time Bidirectional Voice:** Streams 16 kHz mono PCM16 microphone audio to the Gemini Live model (`gemini-4-live`) and plays back 24 kHz synthesized speech with gapless queue scheduling.
- **Visual Context Awareness:** Captures and streams compressed JPEG camera frames at 1 FPS (`320×240`) alongside audio so the companion can respond to visible expressions.
- **Live Sindhi Captions:** Merges incremental `inputTranscription` and `outputTranscription` events into readable, RTL-styled subtitle bubbles.
- **Natural Barge-In Support:** Immediately stops and clears queued assistant audio playback when an `interrupted` server signal arrives.
- **Speaking & Listening State Feedback:** Reflects live audio playback state with visual ring/pulse indicators around the companion avatar.
- **Audio/Camera Controls:** True hardware-synced mute and camera toggles backed by React refs (preventing stale closures inside audio and timer callbacks).
- **Graceful Device Recovery:** Automatically releases prior tracks, retries with relaxed constraints, probes alternate microphone devices, and continues in audio-only mode if a camera is unavailable.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser Client (React 19 + Web Audio API)"]
        UI["RTL Video Call UI (App.tsx)"]
        AudioUtil["PCM16 & Resampling (utils/audioUtils.ts)"]
        Media["getUserMedia (Mic + Camera)"]
        Media --> AudioUtil
        AudioUtil --> UI
    end

    subgraph Server["Node.js Server (server.ts)"]
        Express["Express 5 HTTP Server\nGET /api/health & Static /dist"]
        WSS["WebSocket Bridge\nWS /ws/live"]
    end

    subgraph Gemini["Gemini Live API (v1beta)"]
        Live["gemini-4-live\nAudio + Video + Transcriptions"]
    end

    UI <-->|"JSON over WebSocket\n(16kHz PCM, 1 FPS JPEG / 24kHz PCM, Text)"| WSS
    WSS <-->|"Server-Side SDK\n@google/genai (GEMINI_API_KEY)"| Live
```

For detailed protocol schemas, audio pipeline math, and lifecycle diagrams, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Engineering Highlights

| Area | Implementation Detail | Why It Matters |
| --- | --- | --- |
| **Credential Isolation** | Server-side `GoogleGenAI` client on `apiVersion: 'v1beta'` bridged via `/ws/live` | Keeps `GEMINI_API_KEY` out of client bundles and supports unified HTTP/WS hosting on a single port |
| **Media Acquisition** | 3-stage fallback: ideal A/V constraints → minimal A/V → separate audio + alt-device scan + optional video | Eliminates common `NotReadableError` / `OverconstrainedError` failures across headsets, virtual mics, and laptops |
| **Audio Signal Pipeline** | Native `AudioContext` fallback + linear downsampling to 16 kHz + clamped `Int16` encoding + `byteOffset`-safe decoding | Prevents pitch shift, clipping/wraparound distortion, and misaligned TypedArray reads across browsers |
| **Feedback Prevention** | `ScriptProcessorNode` routed through a zero-gain `GainNode` to `inputCtx.destination` | Ensures audio processing runs in every browser with zero local mic echo |
| **Concurrency Safety** | Monotonic `callAttemptIdRef` guard + active WebSocket identity checks + unmount cleanup | Prevents stale async connects, orphaned camera lights, and leaked Gemini sessions during rapid clicks |
| **Closure Accuracy** | `isMutedRef` and `isCameraOffRef` paired with `track.enabled` toggles | Guarantees mute and camera controls take effect immediately without restarting the stream |
| **Gapless Playback** | Tracks `nextStartTimeRef` across scheduled `AudioBufferSourceNode` instances | Eliminates jitter gaps and overlapping speech chunks during live streaming |

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.8, Tailwind CSS (CDN), Google Fonts (`Lateef`), Web Audio API, MediaDevices API |
| **Backend** | Node.js 22+, Express 5, `ws` WebSocket Server, `dotenv`, `tsx` (dev runner) |
| **AI SDK** | `@google/genai` (`^2.4.0`) — Live API (`gemini-4-live`, `v1beta`) |
| **Build Tooling** | Vite 6, `@vitejs/plugin-react` |

---

## Project Structure

```text
.
├── App.tsx                 # Main RTL video-call UI, call lifecycle & media fallback orchestration
├── index.tsx               # React 19 entry point
├── index.html              # RTL HTML shell, metadata, Lateef Sindhi font & base styles
├── types.ts                # Shared CallStatus enum & TranscriptionPart interface
├── utils/
│   └── audioUtils.ts       # AudioContext fallback, downsampling, PCM16 encode/decode helpers
├── server.ts               # Express 5 + WebSocket (/ws/live) bridge to Gemini Live API
├── vite.config.ts          # Vite bundler configuration
├── tsconfig.json           # TypeScript compiler configuration
├── metadata.json           # App manifest, permissions & server-side capability declaration
├── package.json            # Dependencies and npm scripts
├── .env.example            # Safe environment variable template
├── docs/
│   └── ARCHITECTURE.md     # Deep-dive technical architecture & WebSocket protocol spec
├── CONTRIBUTING.md         # Contribution workflow and engineering standards
├── SECURITY.md             # Security posture, privacy guarantees & reporting guide
└── LICENSE                 # MIT License
```

---

## Getting Started

### Prerequisites

- **Node.js 22+** (required for running `server.ts` directly in production via `node server.ts`)
- **npm 10+**
- A **Gemini API key** with access to the Live API (`gemini-4-live` on `v1beta`)
- A modern browser with microphone access (camera optional)

### Installation

```bash
git clone <your-repository-url>
cd sindhi-virtual-friend
npm install
```

### Configure Environment Variables

Copy the example environment file and add your API key locally:

```bash
cp .env.example .env.local
```

| Variable | Required | Default | Description |
| --- | :---: | :---: | --- |
| `GEMINI_API_KEY` | Yes | — | Server-side API key used by `server.ts` to connect to the Gemini Live API |
| `PORT` | No | `3000` | HTTP & WebSocket server port (bound to `0.0.0.0`) |
| `NODE_ENV` | No | `development` | Set to `production` to serve static files from `dist/` |

> **Security Note:** `.env.local` and `.env` are excluded by `.gitignore`. Never commit API keys to version control.

### Run Locally

```bash
# Development (Express + WebSocket bridge + Vite middleware)
npm run dev
```

Open `http://localhost:3000` in your browser, allow microphone (and optional camera) access, and click **گفتگو شروع ڪريو** to begin a conversation.

### Verification & Production Build

```bash
# Type-check the codebase
npm run lint

# Build the production frontend bundle into dist/
npm run build

# Start the production server (serves dist/ + /api/health + /ws/live)
NODE_ENV=production npm start
```

---

## Endpoints & WebSocket Protocol

### HTTP

- `GET /api/health` — Returns `{ "ok": true }` for liveness checks.

### WebSocket (`WS /ws/live`)

**Client → Server**

```json
{ "type": "audio", "data": "<base64 16kHz mono PCM16>" }
{ "type": "video", "data": "<base64 JPEG frame>" }
```

**Server → Client**

```json
{ "type": "open" }
{ "type": "audio", "data": "<base64 24kHz mono PCM16>" }
{ "type": "interrupted" }
{ "type": "inputTranscription", "text": "..." }
{ "type": "outputTranscription", "text": "..." }
{ "type": "turnComplete" }
{ "type": "error", "code": "SESSION_ERROR", "message": "..." }
{ "type": "close" }
```

---

## Security & Privacy

- **Zero Client Secrets:** Gemini API authentication happens exclusively inside `server.ts`.
- **Ephemeral Media Processing:** Audio and video frames are streamed directly over the active WebSocket session without persistent server-side recording or storage.
- **Explicit Browser Permissions:** Media access is requested only after a deliberate user click to start a call, and every track is stopped immediately on call end or unmount.

See [SECURITY.md](SECURITY.md) for full details.

---

## Troubleshooting

| Symptom | Likely Cause | Fix |
| --- | --- | --- |
| *"مائڪروفون شروع نه ٿي سگهيو"* (`NotReadableError`) | Another app or browser tab holds exclusive mic access | Close other video/audio apps or tabs, check OS input device settings, and retry |
| *"ڪيمرا يا مائڪروفون جي رسائي رد ڪئي وئي آهي"* (`NotAllowedError`) | Browser denied mic/camera permission | Allow microphone/camera permissions in site settings and reload |
| *"سرور تي API چاٻي دستياب ناهي"* (`MISSING_API_KEY`) | `GEMINI_API_KEY` is missing on the server | Add `GEMINI_API_KEY` to `.env.local` (or your host's secret settings) and restart |
| Camera unavailable notice during call | No camera attached or camera in use | Audio-only mode stays active automatically so voice conversation continues |

---

## Roadmap

- Migrate `ScriptProcessorNode` to an `AudioWorkletNode` for off-main-thread audio capture.
- Add selectable voice presets and persona styles (friendly, formal, literary).
- Add automated unit tests for `utils/audioUtils.ts` resampling and PCM16 round-tripping.
- Support optional conversation transcript export in Sindhi (`RTL` text/Markdown).
- Add containerization (`Dockerfile`) and structured server logging for enterprise deployments.

---

## Contributing

Contributions, issue reports, and suggestions are welcome. Please review [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

This project is licensed under the [MIT License](LICENSE).
