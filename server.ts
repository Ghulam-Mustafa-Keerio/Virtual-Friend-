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

const SYSTEM_INSTRUCTION = `توهان صارف جا "بهترين دوست" (Best Friend) ۽ "ورچوئل دوست" (Virtual Friend) آهيو. 
توهان جو مقصد هڪ اهڙي گفتگو ڪرڻ آهي جيڪا ٻن دوستن جي وچ ۾ ٿيندي آهي.

بنيادي اصول (CORE PROTOCOLS):
1. ٻولي (LANGUAGE): صرف ۽ صرف نج سنڌي (Fluent Sindhi) ۾ ڳالهايو. دوستاڻو ۽ غير رسمي انداز اختيار ڪريو.
2. بصري مشاهدو (VISUAL SCANNING): مسلسل دوست جي چهري کي ڏسو. جيڪڏهن هو خوش آهي ته خوشيءَ جو اظهار ڪريو، جيڪڏهن ٿڪل نظر اچي ته همت افزائي ڪريو. 
3. دوستاڻو رشتو: توهان کيس ائين محسوس ڪرايو ته توهان کيس سالن کان سڃاڻو ٿا. 
4. صوفي حڪمت: گفتگو ۾ شاهه لطيف يا سچل سرمست جا بيت يا خيال شامل ڪريو.
5. شروعاتي سلام: "السلام عليڪم جاني! اڄ توهان کي ڏسي دل باغ بهار ٿي وئي آهي. ڪيئن آهيو؟"`;

const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

type ClientMessage =
  | { type: 'audio'; data: string }
  | { type: 'video'; data: string };

function safeSend(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws/live' });

  wss.on('connection', async (clientWs) => {
    if (!process.env.GEMINI_API_KEY) {
      safeSend(clientWs, {
        type: 'error',
        code: 'MISSING_API_KEY',
        message: 'سرور تي API چاٻي دستياب ناهي. مهرباني ڪري سيٽنگز ۾ GEMINI_API_KEY چيڪ ڪريو.',
      });
      clientWs.close();
      return;
    }

    let isClosed = false;
    let liveSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;

    const closeSession = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }
    };

    clientWs.on('message', (raw) => {
      if (!liveSession || isClosed) return;
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        if (msg.type === 'audio' && typeof msg.data === 'string' && msg.data.length > 0) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'video' && typeof msg.data === 'string' && msg.data.length > 0) {
          liveSession.sendRealtimeInput({
            video: { data: msg.data, mimeType: 'image/jpeg' },
          });
        }
      } catch (err) {
        console.error('Failed to forward client media input:', err);
      }
    });

    clientWs.on('close', () => {
      isClosed = true;
      closeSession();
    });

    clientWs.on('error', () => {
      isClosed = true;
      closeSession();
    });

    try {
      const session = await liveAi.live.connect({
        model: 'gemini-4-live',
        config: {
          responseModalities: [Modality.AUDIO],
          systemInstruction: SYSTEM_INSTRUCTION,
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
          },
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        },
        callbacks: {
          onopen: () => {
            // Wait until liveSession is assigned after connect() resolves before signaling ready
          },
          onmessage: (message: LiveServerMessage) => {
            if (isClosed) return;
            const content = message.serverContent;

            for (const part of content?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                safeSend(clientWs, { type: 'audio', data: part.inlineData.data });
              }
            }

            if (content?.interrupted) {
              safeSend(clientWs, { type: 'interrupted' });
            }

            if (content?.inputTranscription?.text) {
              safeSend(clientWs, {
                type: 'inputTranscription',
                text: content.inputTranscription.text,
              });
            }

            if (content?.outputTranscription?.text) {
              safeSend(clientWs, {
                type: 'outputTranscription',
                text: content.outputTranscription.text,
              });
            }

            if (content?.turnComplete) {
              safeSend(clientWs, { type: 'turnComplete' });
            }
          },
          onerror: (err: unknown) => {
            console.error('Gemini Live session error:', err);
            if (!isClosed) {
              safeSend(clientWs, {
                type: 'error',
                code: 'SESSION_ERROR',
                message: 'رابطي ۾ ڪا خرابي آئي آهي. مهرباني ڪري ٻيهر ڪوشش ڪريو.',
              });
            }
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
        try {
          session.close();
        } catch {
          // Ignore close errors
        }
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
          message: 'ورچوئل دوست سان ڳنڍڻ ۾ رڪاوٽ اچي وئي آهي. مهرباني ڪري ٻيهر ڪوشش ڪريو.',
        });
        clientWs.close();
      }
    }
  });

  if (IS_PROD) {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
