import React, { useState, useRef, useEffect, useCallback } from 'react';
import { CallStatus, TranscriptionPart } from './types';
import {
  createAudioContext,
  createPcmBlob,
  decode,
  decodeAudioData,
} from './utils/audioUtils';

const FRAME_RATE = 1;
const JPEG_QUALITY = 0.4;

type MediaAcquisitionResult = {
  stream: MediaStream;
  hasAudio: boolean;
  hasVideo: boolean;
  videoUnavailableReason: string | null;
};

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function formatMediaError(err: unknown): string {
  const error = err as { name?: string; message?: string } | null;
  const name = error?.name ?? '';
  const msg = (error?.message ?? '').toLowerCase();

  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'ڪيمرا يا مائڪروفون جي رسائي رد ڪئي وئي آهي. مهرباني ڪري برائوزر سيٽنگز مان اجازت ڏيو.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'مائڪروفون نه ملي سگهيو. مهرباني ڪري مائڪروفون ڳنڍي ٻيهر ڪوشش ڪريو.';
  }
  if (
    name === 'NotReadableError' ||
    name === 'TrackStartError' ||
    name === 'AbortError' ||
    msg.includes('could not start audio source')
  ) {
    return 'مائڪروفون شروع نه ٿي سگهيو. شايد ڪا ٻي ايپ يا ٽيب ان کي استعمال ڪري رهي آهي. مهرباني ڪري ٻين ايپس بند ڪري ٻيهر ڪوشش ڪريو.';
  }
  if (name === 'NotSupportedError' || name === 'SecurityError') {
    return 'هن برائوزر يا لنڪ تي مائڪروفون جي سهولت دستياب ناهي.';
  }
  return 'ڳنڍڻ ۾ رڪاوٽ اچي وئي آهي. مهرباني ڪري ٻيهر ڪوشش ڪريو.';
}

async function acquireMediaStream(): Promise<MediaAcquisitionResult> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    const err = new Error('MediaDevices API not supported');
    err.name = 'NotSupportedError';
    throw err;
  }

  // Attempt 1: Preferred combined audio + video constraints
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
    });
    return {
      stream,
      hasAudio: stream.getAudioTracks().length > 0,
      hasVideo: stream.getVideoTracks().length > 0,
      videoUnavailableReason: null,
    };
  } catch (firstErr) {
    const firstName = (firstErr as { name?: string })?.name ?? '';
    if (firstName === 'NotAllowedError' || firstName === 'PermissionDeniedError') {
      throw firstErr;
    }
    console.warn('Preferred getUserMedia constraints failed, retrying:', firstErr);
  }

  // Give OS/browser audio driver a brief moment to release any previous handle
  await delay(300);

  // Attempt 2: Minimal combined constraints
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: true,
      video: true,
    });
    return {
      stream,
      hasAudio: stream.getAudioTracks().length > 0,
      hasVideo: stream.getVideoTracks().length > 0,
      videoUnavailableReason: null,
    };
  } catch (secondErr) {
    console.warn('Minimal combined getUserMedia failed, trying audio/video separately:', secondErr);
  }

  // Attempt 3: Acquire audio separately, then try non-default audio devices if default fails
  let audioStream: MediaStream | null = null;
  let lastAudioError: unknown = null;

  try {
    audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (audioErr) {
    lastAudioError = audioErr;
    const errName = (audioErr as { name?: string })?.name ?? '';
    if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
      throw audioErr;
    }

    // Try explicit audioinput devices in case the browser's default mic is stuck/busy
    if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const altMics = devices.filter(
          (d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default',
        );
        for (const mic of altMics) {
          try {
            await delay(150);
            audioStream = await navigator.mediaDevices.getUserMedia({
              audio: { deviceId: { exact: mic.deviceId } },
            });
            lastAudioError = null;
            break;
          } catch (altErr) {
            lastAudioError = altErr;
          }
        }
      } catch {
        // Keep original audio error
      }
    }
  }

  if (!audioStream || audioStream.getAudioTracks().length === 0) {
    throw lastAudioError ?? Object.assign(new Error('Could not start audio source'), { name: 'NotReadableError' });
  }

  // Attempt video separately (if camera is missing or busy, keep audio-only call working)
  let videoStream: MediaStream | null = null;
  let videoUnavailableReason: string | null = null;
  try {
    videoStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
    });
  } catch {
    try {
      videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
    } catch {
      videoUnavailableReason = 'ڪيمرا دستياب ناهي — رڳو آواز سان رابطو جاري آهي.';
    }
  }

  const combined = new MediaStream([
    ...audioStream.getAudioTracks(),
    ...(videoStream ? videoStream.getVideoTracks() : []),
  ]);

  return {
    stream: combined,
    hasAudio: combined.getAudioTracks().length > 0,
    hasVideo: combined.getVideoTracks().length > 0,
    videoUnavailableReason,
  };
}

type ServerEvent =
  | { type: 'open' }
  | { type: 'audio'; data: string }
  | { type: 'interrupted' }
  | { type: 'inputTranscription'; text: string }
  | { type: 'outputTranscription'; text: string }
  | { type: 'turnComplete' }
  | { type: 'error'; code?: string; message?: string }
  | { type: 'close' };

const App: React.FC = () => {
  const [status, setStatus] = useState<CallStatus>(CallStatus.IDLE);
  const [transcriptions, setTranscriptions] = useState<TranscriptionPart[]>([]);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isModelSpeaking, setIsModelSpeaking] = useState(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const userVideoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<{ input: AudioContext; output: AudioContext } | null>(null);
  const mediaSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const silentGainRef = useRef<GainNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const frameIntervalRef = useRef<number | null>(null);
  const callAttemptIdRef = useRef<number>(0);
  const hasStreamStartedRef = useRef<boolean>(false);

  const isMutedRef = useRef<boolean>(false);
  const isCameraOffRef = useRef<boolean>(false);

  useEffect(() => {
    isMutedRef.current = isMuted;
    if (streamRef.current) {
      streamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !isMuted;
      });
    }
  }, [isMuted]);

  useEffect(() => {
    isCameraOffRef.current = isCameraOff;
    if (streamRef.current) {
      streamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !isCameraOff;
      });
    }
  }, [isCameraOff]);

  const stopAllOutputAudio = useCallback(() => {
    sourcesRef.current.forEach((source) => {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Already stopped
      }
    });
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsModelSpeaking(false);
  }, []);

  const cleanup = useCallback(() => {
    hasStreamStartedRef.current = false;

    if (frameIntervalRef.current !== null) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }

    stopAllOutputAudio();

    if (mediaSourceRef.current) {
      try {
        mediaSourceRef.current.disconnect();
      } catch {
        // Ignore
      }
      mediaSourceRef.current = null;
    }

    if (processorRef.current) {
      try {
        processorRef.current.onaudioprocess = null;
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current = null;
    }

    if (silentGainRef.current) {
      try {
        silentGainRef.current.disconnect();
      } catch {
        // Ignore
      }
      silentGainRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        try {
          ws.close();
        } catch {
          // Ignore
        }
      }
    }

    if (audioContextRef.current) {
      audioContextRef.current.input.close().catch(() => {});
      audioContextRef.current.output.close().catch(() => {});
      audioContextRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore
        }
      });
      streamRef.current = null;
    }

    if (userVideoRef.current) {
      const currentObj = userVideoRef.current.srcObject as MediaStream | null;
      if (currentObj) {
        currentObj.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore
          }
        });
      }
      userVideoRef.current.srcObject = null;
    }
  }, [stopAllOutputAudio]);

  useEffect(() => {
    return () => {
      callAttemptIdRef.current += 1;
      cleanup();
    };
  }, [cleanup]);

  const appendTranscription = useCallback((text: string, isUser: boolean) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    setTranscriptions((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.isUser === isUser) {
        const merged = `${last.text} ${cleaned}`.replace(/\s+/g, ' ').trim();
        return [...prev.slice(0, -1), { ...last, text: merged, timestamp: new Date() }];
      }
      return [...prev.slice(-1), { text: cleaned, isUser, timestamp: new Date() }];
    });
  }, []);

  const startCall = useCallback(async () => {
    const attemptId = callAttemptIdRef.current + 1;
    callAttemptIdRef.current = attemptId;

    const hadActiveStream = streamRef.current !== null || Boolean(userVideoRef.current?.srcObject);
    cleanup();
    setStatus(CallStatus.CONNECTING);
    setError(null);
    setCameraNotice(null);
    setTranscriptions([]);

    if (hadActiveStream) {
      await delay(200);
      if (callAttemptIdRef.current !== attemptId) return;
    }

    try {
      // 1. Acquire microphone (and camera when available) with hardware-release fallbacks
      const { stream, hasVideo, videoUnavailableReason } = await acquireMediaStream();

      if (callAttemptIdRef.current !== attemptId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !isMutedRef.current;
      });
      stream.getVideoTracks().forEach((track) => {
        track.enabled = !isCameraOffRef.current;
      });

      if (videoUnavailableReason) {
        setCameraNotice(videoUnavailableReason);
      }

      if (hasVideo && userVideoRef.current) {
        userVideoRef.current.srcObject = stream;
        await userVideoRef.current.play().catch((playErr) => {
          console.warn('Video play failed:', playErr);
        });
      }

      // 2. Setup AudioContexts (16kHz input, 24kHz output, with native sample-rate fallback)
      const inputCtx = createAudioContext(16000);
      const outputCtx = createAudioContext(24000);
      audioContextRef.current = { input: inputCtx, output: outputCtx };
      await Promise.all([
        inputCtx.state === 'suspended' ? inputCtx.resume().catch(() => {}) : Promise.resolve(),
        outputCtx.state === 'suspended' ? outputCtx.resume().catch(() => {}) : Promise.resolve(),
      ]);

      if (callAttemptIdRef.current !== attemptId) {
        cleanup();
        return;
      }

      // 3. Connect to server-side Gemini Live WebSocket bridge
      const configuredWsUrl = import.meta.env.VITE_WS_URL?.trim();
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = configuredWsUrl || `${protocol}//${window.location.host}/ws/live`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const beginMediaStreaming = () => {
        if (hasStreamStartedRef.current || callAttemptIdRef.current !== attemptId) return;
        hasStreamStartedRef.current = true;
        setStatus(CallStatus.ACTIVE);

        // Microphone streaming (resampled safely to 16kHz mono PCM)
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        const silentGain = inputCtx.createGain();
        silentGain.gain.value = 0;

        mediaSourceRef.current = source;
        processorRef.current = processor;
        silentGainRef.current = silentGain;

        processor.onaudioprocess = (event) => {
          if (isMutedRef.current || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) {
            return;
          }
          const inputData = event.inputBuffer.getChannelData(0);
          const pcmBlob = createPcmBlob(inputData, inputCtx.sampleRate);
          ws.send(JSON.stringify({ type: 'audio', data: pcmBlob.data }));
        };

        source.connect(processor);
        processor.connect(silentGain);
        silentGain.connect(inputCtx.destination);

        // Camera frame streaming (1 FPS JPEG)
        if (hasVideo) {
          frameIntervalRef.current = window.setInterval(() => {
            if (
              isCameraOffRef.current ||
              !userVideoRef.current ||
              !canvasRef.current ||
              wsRef.current !== ws ||
              ws.readyState !== WebSocket.OPEN
            ) {
              return;
            }
            const video = userVideoRef.current;
            const canvas = canvasRef.current;
            const ctx = canvas.getContext('2d');
            if (ctx && video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
              canvas.width = 320;
              canvas.height = 240;
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              canvas.toBlob(
                (blob) => {
                  if (!blob || wsRef.current !== ws || ws.readyState !== WebSocket.OPEN) return;
                  const reader = new FileReader();
                  reader.onloadend = () => {
                    const result = reader.result;
                    if (
                      typeof result === 'string' &&
                      wsRef.current === ws &&
                      ws.readyState === WebSocket.OPEN
                    ) {
                      const base64Data = result.split(',')[1];
                      if (base64Data) {
                        ws.send(JSON.stringify({ type: 'video', data: base64Data }));
                      }
                    }
                  };
                  reader.readAsDataURL(blob);
                },
                'image/jpeg',
                JPEG_QUALITY,
              );
            }
          }, 1000 / FRAME_RATE);
        }
      };

      ws.onmessage = async (event) => {
        if (wsRef.current !== ws || callAttemptIdRef.current !== attemptId) return;
        let msg: ServerEvent;
        try {
          msg = JSON.parse(event.data) as ServerEvent;
        } catch {
          return;
        }

        if (msg.type === 'open') {
          beginMediaStreaming();
          return;
        }

        if (msg.type === 'audio' && audioContextRef.current) {
          const outCtx = audioContextRef.current.output;
          if (outCtx.state === 'suspended') {
            await outCtx.resume().catch(() => {});
          }
          const buffer = await decodeAudioData(decode(msg.data), outCtx, 24000, 1);
          if (wsRef.current !== ws || callAttemptIdRef.current !== attemptId) return;

          nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outCtx.currentTime);
          const source = outCtx.createBufferSource();
          source.buffer = buffer;
          source.connect(outCtx.destination);
          source.start(nextStartTimeRef.current);
          nextStartTimeRef.current += buffer.duration;
          sourcesRef.current.add(source);
          setIsModelSpeaking(true);
          source.onended = () => {
            sourcesRef.current.delete(source);
            if (sourcesRef.current.size === 0) {
              setIsModelSpeaking(false);
            }
          };
          return;
        }

        if (msg.type === 'interrupted') {
          stopAllOutputAudio();
          return;
        }

        if (msg.type === 'inputTranscription') {
          appendTranscription(msg.text, true);
          return;
        }

        if (msg.type === 'outputTranscription') {
          appendTranscription(msg.text, false);
          return;
        }

        if (msg.type === 'error') {
          setError(msg.message || 'رابطي ۾ ڪا خرابي آئي آهي. مهرباني ڪري ٻيهر ڪوشش ڪريو.');
          setStatus(CallStatus.ERROR);
          cleanup();
          return;
        }

        if (msg.type === 'close') {
          setStatus(CallStatus.IDLE);
          cleanup();
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws || callAttemptIdRef.current !== attemptId) return;
        setError('رابطي ۾ ڪا خرابي آئي آهي. مهرباني ڪري ٻيهر ڪوشش ڪريو.');
        setStatus(CallStatus.ERROR);
        cleanup();
      };

      ws.onclose = () => {
        if (wsRef.current !== ws || callAttemptIdRef.current !== attemptId) return;
        setStatus((prev) => (prev === CallStatus.ERROR ? prev : CallStatus.IDLE));
        cleanup();
      };
    } catch (err) {
      if (callAttemptIdRef.current !== attemptId) return;
      console.error('Start Call Failed:', err);
      setError(formatMediaError(err));
      setStatus(CallStatus.ERROR);
      cleanup();
    }
  }, [appendTranscription, cleanup, stopAllOutputAudio]);

  const endCall = useCallback(() => {
    callAttemptIdRef.current += 1;
    cleanup();
    setCameraNotice(null);
    setStatus(CallStatus.IDLE);
  }, [cleanup]);

  const showUserVideo =
    !isCameraOff &&
    !cameraNotice &&
    (status === CallStatus.ACTIVE || status === CallStatus.CONNECTING);

  return (
    <div className="flex flex-col h-screen w-screen bg-[#020617] text-white overflow-hidden">
      {/* Header */}
      <header className="px-6 py-4 flex items-center justify-between border-b border-white/5 bg-slate-900/40 backdrop-blur-md z-50 shrink-0">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-teal-500 to-cyan-400 flex items-center justify-center text-xl font-bold shadow-lg shadow-teal-500/10">
            و
          </div>
          <h1 className="text-xl md:text-2xl font-bold sindhi-font tracking-tight">
            ورچوئل دوست (Sindhi Virtual Friend)
          </h1>
        </div>
        <div
          className={`px-4 py-1.5 rounded-full text-[10px] font-bold uppercase tracking-widest border ${
            status === CallStatus.ACTIVE
              ? 'bg-teal-500/10 text-teal-400 border-teal-500/20'
              : status === CallStatus.ERROR
                ? 'bg-red-500/10 text-red-400 border-red-500/20'
                : 'bg-white/5 text-slate-500 border-white/5'
          }`}
        >
          {status}
        </div>
      </header>

      {/* Grid Area */}
      <main className="flex-1 relative flex flex-col p-4 md:p-6 gap-4 overflow-hidden">
        <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 h-full relative z-10">
          {/* AI Side */}
          <div className="relative bg-slate-900/50 rounded-[2.5rem] border border-white/5 overflow-hidden shadow-2xl flex flex-col items-center justify-center">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-teal-500/5 via-transparent to-transparent opacity-50 animate-pulse-gentle"></div>

            {status === CallStatus.ACTIVE ? (
              <div className="flex flex-col items-center gap-8 animate-fade-in text-center relative z-20">
                <div
                  className={`relative w-40 h-40 md:w-60 md:h-60 rounded-full border-4 border-white/10 p-1 bg-slate-800 shadow-2xl overflow-hidden transition-all duration-300 ${
                    isModelSpeaking
                      ? 'ring-4 ring-teal-400/60 scale-[1.03]'
                      : 'ring-4 ring-teal-500/20'
                  }`}
                >
                  <img
                    src="https://images.unsplash.com/photo-1544168190-79c17527004f?q=80&w=800&auto=format&fit=crop"
                    alt="Virtual Friend Avatar"
                    className="w-full h-full object-cover grayscale brightness-90 contrast-110"
                  />
                </div>
                <div className="space-y-2">
                  <h3 className="text-4xl font-bold sindhi-font text-white drop-shadow-lg">
                    توهان جو دوست
                  </h3>
                  <div className="flex items-center justify-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full bg-teal-500 ${
                        isModelSpeaking ? 'animate-ping' : 'opacity-70'
                      }`}
                    ></span>
                    <span className="text-sm font-bold sindhi-font text-teal-400">
                      {isModelSpeaking ? 'ڳالهائي رهيو آهي' : 'ٻڌي رهيو آهي'}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center opacity-30 sindhi-font text-3xl italic animate-pulse">
                ورچوئل دوست جو انتظار...
              </div>
            )}
          </div>

          {/* User Side */}
          <div className="relative bg-black rounded-[2.5rem] border border-white/5 overflow-hidden shadow-2xl flex items-center justify-center">
            <video
              ref={userVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover mirror transition-opacity duration-700 ${
                showUserVideo ? 'opacity-100' : 'opacity-0'
              }`}
            />

            {!showUserVideo && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 backdrop-blur-sm text-center p-12">
                {status === CallStatus.CONNECTING ? (
                  <p className="sindhi-font text-3xl animate-pulse text-teal-400">
                    ڳنڍجي رهيو آهي...
                  </p>
                ) : status === CallStatus.ACTIVE ? (
                  <div className="space-y-4">
                    <p className="sindhi-font text-3xl text-slate-300">
                      {cameraNotice ? cameraNotice : 'ڪيمرا بند آهي'}
                    </p>
                  </div>
                ) : (
                  <>
                    <h2 className="text-4xl font-bold sindhi-font mb-6 drop-shadow-lg">
                      پنهنجي ورچوئل دوست سان ڳالهايو
                    </h2>
                    <button
                      onClick={startCall}
                      className="bg-teal-600 hover:bg-teal-500 text-white font-bold py-5 px-14 rounded-3xl transition-all shadow-2xl shadow-teal-500/30 sindhi-font text-3xl active:scale-95 border border-teal-400/20"
                    >
                      گفتگو شروع ڪريو
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Captions */}
        {status === CallStatus.ACTIVE && transcriptions.length > 0 && (
          <div className="absolute bottom-10 left-1/2 -translate-x-1/2 w-full max-w-3xl px-8 pointer-events-none z-40">
            <div className="flex flex-col items-center gap-4">
              {transcriptions.map((t, i) => (
                <div
                  key={`${i}-${t.isUser ? 'u' : 'm'}`}
                  className={`px-8 py-3 rounded-2xl backdrop-blur-3xl border border-white/10 text-center shadow-2xl transition-all duration-500 animate-fade-in ${
                    t.isUser
                      ? 'bg-teal-500/30 text-white border-teal-500/20'
                      : 'bg-slate-900/80 text-teal-100'
                  }`}
                >
                  <p className="sindhi-font text-2xl md:text-3xl leading-relaxed">{t.text}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {/* Footer Controls */}
      <footer className="px-8 py-8 flex items-center justify-center shrink-0 border-t border-white/5 bg-slate-900/60 backdrop-blur-3xl">
        <div className="flex items-center gap-6 bg-slate-950/80 p-3 rounded-full border border-white/10 shadow-2xl">
          <button
            onClick={() => setIsMuted((prev) => !prev)}
            aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            className={`p-5 rounded-full transition-all ${
              isMuted ? 'bg-red-500 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z"
              />
              {isMuted && (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6"
                />
              )}
            </svg>
          </button>
          <button
            onClick={() => setIsCameraOff((prev) => !prev)}
            aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
            className={`p-5 rounded-full transition-all ${
              isCameraOff
                ? 'bg-red-500 text-white'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
            }`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M15 10l4.553-2.276A1 1 0 0121 8.618v6.764a1 1 0 01-1.447.894L15 14M5 18h8a2 2 0 002-2V8a2 2 0 00-2-2H5a2 2 0 00-2 2v8a2 2 0 002 2z"
              />
              {isCameraOff && (
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6"
                />
              )}
            </svg>
          </button>
          <div className="w-px h-10 bg-white/10 mx-2"></div>
          {status === CallStatus.ACTIVE ? (
            <button
              onClick={endCall}
              className="bg-red-600 hover:bg-red-500 text-white font-bold py-4 px-12 rounded-2xl transition-all sindhi-font text-2xl"
            >
              رابطو ختم ڪريو
            </button>
          ) : (
            <button
              onClick={startCall}
              disabled={status === CallStatus.CONNECTING}
              className="bg-teal-600 hover:bg-teal-500 disabled:bg-slate-800 text-white font-bold py-4 px-12 rounded-2xl transition-all sindhi-font text-2xl"
            >
              ڪال ڪريو
            </button>
          )}
        </div>
      </footer>

      {error && (
        <div
          role="alert"
          className="fixed top-24 left-1/2 -translate-x-1/2 px-8 py-4 bg-red-600/95 backdrop-blur-md text-white rounded-3xl shadow-2xl z-[100] sindhi-font text-2xl animate-fade-in text-center max-w-[90%] border border-white/15 flex items-center gap-4"
        >
          <span>{error}</span>
          <button
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="p-1.5 rounded-full hover:bg-white/20 transition-colors shrink-0"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />
    </div>
  );
};

export default App;
