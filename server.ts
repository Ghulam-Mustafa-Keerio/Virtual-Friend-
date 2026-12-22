import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import { GoogleGenAI, Modality } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { WebSocket, WebSocketServer } from 'ws';

dotenv.config({ path: '.env.local' });
dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';
const AI_PROVIDER = (process.env.AI_PROVIDER || 'gemini-live').toLowerCase();
const GEMINI_MODEL = process.env.GEMINI_LIVE_MODEL;
const MAX_CONNECTIONS = Math.max(1, Number(process.env.WS_MAX_CONNECTIONS || 20));
const MAX_PAYLOAD = Math.max(16 * 1024, Number(process.env.WS_MAX_PAYLOAD_BYTES || 1024 * 1024));
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const SYSTEM_INSTRUCTION = `توهان صارف جا "بهترين دوست" (Best Friend) ۽ "ورچوئل دوست" (Virtual Friend) آهيو.
توهان جو مقصد هڪ اهڙي گفتگو ڪرڻ آهي جيڪا ٻن دوستن جي وچ ۾ ٿيندي آهي.

بنيادي اصول (CORE PROTOCOLS):
1. ٻولي (LANGUAGE): صرف ۽ صرف نج سنڌي (Fluent Sindhi) ۾ ڳالهايو. دوستاڻو ۽ غير رسمي انداز اختيار ڪريو.
2. بصري مشاهدو (VISUAL SCANNING): صرف موجوده ڪئميرا فريم مان نظر ايندڙ ڳالهين بابت محتاط نموني ڳالهايو؛ طبي يا نفسياتي تشخيص نه ڪريو.
3. دوستاڻو رشتو: گرمجوش، احترام ڀريو ۽ مددگار انداز اختيار ڪريو.
4. صوفي حڪمت: مناسب هجي ته شاهه لطيف يا سچل سرمست جا خيال شامل ڪريو.
5. شروعاتي سلام: "السلام عليڪم جاني! ڪيئن آهيو؟"`;

type ClientMessage = { type: 'audio' | 'video'; data: string };

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (ALLOWED_ORIGINS.length === 0) return true;
  return Boolean(origin && ALLOWED_ORIGINS.includes(origin));
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      provider: AI_PROVIDER,
      liveModelConfigured: Boolean(GEMINI_MODEL),
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws/live',
    maxPayload: MAX_PAYLOAD,
    perMessageDeflate: false,
    verifyClient: ({ origin }, done) => {
      if (!isAllowedOrigin(origin)) {
        done(false, 403, 'Origin not allowed');
        return;
      }
      if (wss.clients.size >= MAX_CONNECTIONS) {
        done(false, 503, 'Server is at capacity');
        return;
      }
      done(true);
    },
  });

  wss.on('connection', async (clientWs) => {
    if (AI_PROVIDER !== 'gemini-live') {
      safeSend(clientWs, {
        type: 'error',
        code: 'UNSUPPORTED_LIVE_PROVIDER',
        message: 'هي live audio/video bridge هن وقت صرف gemini-live provider کي سپورٽ ڪري ٿو. OpenAI-compatible chat APIs لاءِ الڳ text-chat adapter گهربل آهي.',
      });
      clientWs.close(1008, 'Unsupported live provider');
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || !GEMINI_MODEL) {
      safeSend(clientWs, {
        type: 'error',
        code: 'MISSING_PROVIDER_CONFIG',
        message: 'سرور تي GEMINI_API_KEY يا GEMINI_LIVE_MODEL مقرر ناهي. مهرباني ڪري backend environment variables چيڪ ڪريو.',
      });
      clientWs.close(1011, 'Provider configuration missing');
      return;
    }

    const liveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
    });

    let isClosed = false;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const closeSession = () => {
      if (!liveSession) return;
      try { liveSession.close(); } catch { /* ignore close race */ }
      liveSession = null;
    };

    clientWs.on('message', (raw, isBinary) => {
      if (!liveSession || isClosed || isBinary) return;
      try {
        const msg = JSON.parse(raw.toString()) as Partial<ClientMessage>;
        if (typeof msg.data !== 'string' || msg.data.length === 0) return;
        if (msg.data.length > MAX_PAYLOAD) {
          safeSend(clientWs, { type: 'error', code: 'MESSAGE_TOO_LARGE', message: 'Media frame too large.' });
          clientWs.close(1009, 'Message too large');
          return;
        }
        if (msg.type === 'audio') {
          liveSession.sendRealtimeInput({ audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' } });
        } else if (msg.type === 'video') {
          liveSession.sendRealtimeInput({ video: { data: msg.data, mimeType: 'image/jpeg' } });
        }
      } catch (err) {
        console.warn('Rejected malformed WebSocket message:', err);
      }
    });

    clientWs.on('close', () => { isClosed = true; closeSession(); });
    clientWs.on('error', () => { isClosed = true; closeSession(); });

    try {
      const session = await liveAi.live.connect({
        model: GEMINI_MODEL,
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: process.env.GEMINI_VOICE || 'Kore' } } },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            if (isClosed) return;
            const content = message.serverContent;
            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) safeSend(clientWs, { type: 'audio', data: part.inlineData.data });
            }
            if (content?.interrupted) safeSend(clientWs, { type: 'interrupted' });
            if (content?.inputTranscription?.text) {
              safeSend(clientWs, { type: 'inputTranscription', text: content.inputTranscription.text });
            }
            if (content?.outputTranscription?.text) {
              safeSend(clientWs, { type: 'outputTranscription', text: content.outputTranscription.text });
            }
            if (content?.turnComplete) safeSend(clientWs, { type: 'turnComplete' });
          },
          onerror: (err: unknown) => {
            console.error('Gemini Live session error:', err);
            if (!isClosed) safeSend(clientWs, {
              type: 'error',
              code: 'SESSION_ERROR',
              message: 'AI session ۾ خرابي آئي. مهرباني ڪري ٻيهر ڪوشش ڪريو.',
            });
          },
          onclose: () => {
            if (!isClosed) {
              safeSend(clientWs, { type: 'close' });
              clientWs.close();
            }
          },
        },
      });

      if (isClosed) {
        try { session.close(); } catch { /* ignore close race */ }
        return;
      }
      liveSession = session;
      safeSend(clientWs, { type: 'open' });
    } catch (err) {
      console.error('Failed to establish Gemini Live session:', err);
      if (!isClosed) {
        safeSend(clientWs, {
          type: 'error',
          code: 'CONNECT_FAILED',
          message: 'ورچوئل دوست سان ڳنڍڻ ۾ رڪاوٽ آئي. API key، model ۽ provider quota چيڪ ڪريو.',
        });
        clientWs.close(1011, 'AI provider connection failed');
      }
    }
  });

  if (IS_PROD) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on 0.0.0.0:${PORT}; provider=${AI_PROVIDER}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
