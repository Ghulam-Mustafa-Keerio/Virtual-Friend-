# Technical Architecture

This document describes the system design, audio/video pipeline, WebSocket protocol, concurrency model, and security posture of **Sindhi Virtual Friend (ورچوئل دوست)**.

---

## 1. High-Level Design

The application follows a **thin-relay full-stack architecture**:

- **Browser client (`App.tsx`, `utils/audioUtils.ts`, `types.ts`)**: Manages user permissions, resilient media capture, PCM16 encoding/decoding, gapless audio playback scheduling, RTL UI rendering, and WebSocket framing.
- **Node.js relay (`server.ts`)**: Hosts an Express 5 HTTP server and a `ws` WebSocket server at `/ws/live` on the same port (`PORT`, default `3000`). It owns the `@google/genai` SDK instance, API credentials, and upstream Gemini Live session lifecycle.
- **Development vs. Production Serving**:
  - In development (`NODE_ENV !== 'production'`), `server.ts` mounts Vite in middleware mode (`hmr: false`) so frontend assets and `/ws/live` share a single origin without WebSocket port conflicts.
  - In production (`NODE_ENV === 'production'`), Express serves the static bundle from `dist/` with an Express 5 catch-all route (`app.get('/{*splat}', ...)`).

---

## 2. End-to-End Call Lifecycle

```mermaid
sequenceDiagram
    participant User
    participant Client as Browser (App.tsx)
    participant Relay as Node Relay (/ws/live)
    participant Gemini as Gemini Live API

    User->>Client: Clicks "گفتگو شروع ڪريو"
    Client->>Client: Increment callAttemptIdRef & cleanup previous resources
    Client->>Client: acquireMediaStream() (progressive fallbacks)
    Client->>Client: Create AudioContexts (16kHz in / 24kHz out w/ fallback)
    Client->>Relay: Open WebSocket ws(s)://host/ws/live
    Relay->>Gemini: liveAi.live.connect(model: "gemini-4-live")
    Gemini-->>Relay: Session established
    Relay-->>Client: { type: "open" }
    Client->>Client: Set status ACTIVE & start audio/video streaming

    loop Real-Time Duplex
        Client->>Relay: { type: "audio", data: base64 PCM16 @ 16kHz }
        Relay->>Gemini: sendRealtimeInput({ audio })
        Client->>Relay: { type: "video", data: base64 JPEG @ 1 FPS }
        Relay->>Gemini: sendRealtimeInput({ video })
        Gemini-->>Relay: 24kHz PCM chunks / transcriptions / interrupted
        Relay-->>Client: Forward normalized JSON events
    end

    User->>Client: Clicks "رابطو ختم ڪريو" (or unmount)
    Client->>Client: Cancel attempt, stop tracks, disconnect nodes, close WS
    Relay->>Gemini: session.close()
```

---

## 3. Resilient Media Acquisition Strategy

To eliminate `NotReadableError: Could not start audio source` and cross-device constraint mismatches, `acquireMediaStream()` executes a staged fallback sequence:

1. **Pre-flight cleanup**: Stops any active `MediaStreamTrack`s, detaches `video.srcObject`, disconnects audio nodes, and waits `200 ms` if a previous stream was just torn down so the OS audio driver can release the device handle.
2. **Stage 1 — Ideal combined constraints**:
   `audio: { echoCancellation: true, noiseSuppression: true }`, `video: { width: { ideal: 640 }, height: { ideal: 480 } }`.
   Immediately aborts on `NotAllowedError` / `PermissionDeniedError` (user action required).
3. **Stage 2 — Minimal combined constraints**:
   After a `300 ms` hardware-release pause, retries `{ audio: true, video: true }`.
4. **Stage 3 — Decoupled acquisition**:
   - Acquires audio independently (`{ audio: true }`).
   - If the default microphone still fails with a non-permission error, enumerates `audioinput` devices via `enumerateDevices()` and tries each non-default `deviceId` explicitly.
   - Acquires video independently; if unavailable, proceeds in **audio-only mode** and surfaces a non-blocking Sindhi notice.

If no audio track can be obtained, any partially acquired streams are closed and a localized, actionable Sindhi error message is shown.

---

## 4. Audio Signal Processing Pipeline (`utils/audioUtils.ts`)

### Uplink (Microphone → Gemini Live)
1. `createAudioContext(16000)` requests a 16 kHz input context and transparently falls back to the hardware's native sample rate if rejected.
2. `ScriptProcessorNode(4096, 1, 1)` reads raw `Float32Array` mono frames and outputs through a zero-gain `GainNode` to prevent local monitoring echo.
3. `downsampleBuffer()` averages samples into 16 kHz whenever `inputCtx.sampleRate > 16000`.
4. `createPcmBlob()` clamps each sample to `[-1, 1]` (preventing `Int16` wraparound distortion), converts to little-endian signed 16-bit PCM, and base64-encodes in `32 KB` chunks to avoid call-stack limits on `String.fromCharCode(...)`.

### Downlink (Gemini Live → Speakers)
1. `decode()` converts base64 audio payloads back to `Uint8Array`.
2. `decodeAudioData()` constructs `new Int16Array(data.buffer, data.byteOffset, Math.floor(data.byteLength / 2))` so subarray buffers with non-zero offsets remain aligned.
3. An `AudioBuffer` is populated at `24000 Hz` and scheduled with `source.start(nextStartTimeRef.current)` (`nextStartTimeRef = Math.max(nextStartTimeRef, outCtx.currentTime)`), advancing by `buffer.duration` for gapless playback.
4. On `{ type: 'interrupted' }`, every queued `AudioBufferSourceNode` is stopped, disconnected, and cleared, and `nextStartTimeRef` resets to `0`.

---

## 5. Video Frame Pipeline

- Frames are captured from the local `<video>` element onto a hidden `<canvas>` at **`320×240`**.
- Captured at **`1 FPS`** (`FRAME_RATE = 1`) and encoded as JPEG (`JPEG_QUALITY = 0.4`) to keep bandwidth modest while providing continuous visual context.
- Frame capture pauses automatically when `isCameraOffRef.current` is true or when the WebSocket is not open.

---

## 6. Concurrency, Cleanup & State Invariants

- **Attempt cancellation (`callAttemptIdRef`)**: Every `startCall()` and `endCall()` increments a monotonic counter. Async continuations verify their `attemptId` before mutating state or attaching streams; stale media streams are stopped immediately.
- **Socket identity checks (`wsRef.current === ws`)**: Prevents a closing previous socket's `onclose` or `onerror` callback from tearing down a newer active call.
- **Stale-closure avoidance**: `isMutedRef` and `isCameraOffRef` mirror React state inside `useEffect`, simultaneously updating `MediaStreamTrack.enabled` for immediate hardware muting/blackout.
- **Open-event ordering**: `server.ts` assigns `liveSession = session` *before* sending `{ type: 'open' }` to the client, ensuring early audio packets are not dropped due to setup races.
- **Session leak prevention**: Closing the client WebSocket immediately triggers `liveSession.close()`, and React unmount triggers full client-side cleanup.

---

## 7. Security & Reliability Boundaries

- The `@google/genai` SDK is never imported in browser code.
- `GEMINI_API_KEY` is read exclusively from `process.env.GEMINI_API_KEY` on the server (loaded from `.env.local` or host environment via `dotenv`).
- Incoming WebSocket payloads are validated for expected `type` and non-empty string `data` fields before being forwarded to the Gemini Live session.
- `server.ts` rejects connections gracefully with `{ type: 'error', code: 'MISSING_API_KEY' }` if the key is unconfigured.

---

## 8. Key Configuration Constants

| File | Constant | Value | Purpose |
| --- | --- | --- | --- |
| `App.tsx` | `FRAME_RATE` | `1` | Video frames per second sent to the model |
| `App.tsx` | `JPEG_QUALITY` | `0.4` | JPEG compression ratio for `320×240` frames |
| `server.ts` | `model` | `gemini-4-live` | Real-time multimodal Gemini Live model |
| `server.ts` | `apiVersion` | `v1beta` | Required endpoint version for Live API |
| `server.ts` | `voiceName` | `Kore` | Prebuilt voice profile for Sindhi output |
| `server.ts` | `PORT` | `3000` (default) | Combined HTTP & WebSocket server port |
