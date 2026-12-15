import React, { useEffect, useRef, useState } from "react";
import { Mic, Pause, Play, Send, Trash2 } from "lucide-react";
import type { Words } from "./i18n";

export function pickAudioMime(): { mime: string; ext: string } {
  const candidates: { mime: string; ext: string }[] = [
    { mime: "audio/mp4", ext: "m4a" },
    { mime: "audio/mpeg", ext: "mp3" },
    { mime: "audio/webm;codecs=opus", ext: "webm" },
    { mime: "audio/webm", ext: "webm" },
    { mime: "audio/ogg;codecs=opus", ext: "ogg" },
  ];
  const MR: any = typeof window !== "undefined" ? (window as any).MediaRecorder : undefined;
  for (const c of candidates) {
    if (MR && typeof MR.isTypeSupported === "function" && MR.isTypeSupported(c.mime)) return c;
  }
  return { mime: "", ext: "m4a" };
}

/** Extension that always matches the real container the recorder produced. */
export function extForMime(type?: string | null): string {
  const m = (type || "").toLowerCase();
  if (m.includes("mp4") || m.includes("aac") || m.includes("m4a")) return "m4a";
  if (m.includes("mpeg") || m.includes("mp3")) return "mp3";
  if (m.includes("ogg")) return "ogg";
  if (m.includes("webm")) return "webm";
  return "m4a";
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const MAX_SECONDS = 20 * 60;

export type VoiceSendOutcome = "sent" | "retryable" | "unconfirmed";

type Props = { t: Words; onSend: (file: File) => Promise<VoiceSendOutcome>; onClose: () => void };

export default function VoiceRecorder({ t, onSend, onClose }: Props) {
  const [secs, setSecs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [ready, setReady] = useState(false);
  const [sendOutcome, setSendOutcome] = useState<Exclude<VoiceSendOutcome, "sent"> | null>(null);
  const draftFile = useRef<File | null>(null);
  const sending = useRef(false);
  const unconfirmed = useRef(false);
  const mounted = useRef(false);
  const actions = useRef({ onSend, onClose });
  actions.current = { onSend, onClose };
  const [level, setLevel] = useState<number[]>(Array(24).fill(4));
  const rec = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const cancelled = useRef(false);
  const ext = useRef("m4a");
  const raf = useRef<number | null>(null);
  const ctx = useRef<AudioContext | null>(null);

  const cleanup = () => {
    if (raf.current) cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((x) => x.stop());
    ctx.current?.close().catch(() => {});
    raf.current = null;
    stream.current = null;
    ctx.current = null;
  };

  const submit = async (file: File) => {
    if (!mounted.current || sending.current || unconfirmed.current) return;
    sending.current = true;
    setBusy(true);
    setSendOutcome(null);
    try {
      let outcome: VoiceSendOutcome;
      try { outcome = await actions.current.onSend(file); }
      catch { outcome = "unconfirmed"; }
      if (!mounted.current) return;
      if (outcome === "sent") {
        draftFile.current = null;
        actions.current.onClose();
      } else {
        unconfirmed.current = outcome === "unconfirmed";
        setSendOutcome(outcome);
      }
    } finally {
      sending.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  useEffect(() => {
    let alive = true;
    mounted.current = true;
    cancelled.current = false;
    (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!alive) {
          s.getTracks().forEach((x) => x.stop());
          return;
        }
        stream.current = s;
        const picked = pickAudioMime();
        ext.current = picked.ext;
        const r = picked.mime ? new MediaRecorder(s, { mimeType: picked.mime }) : new MediaRecorder(s);
        chunks.current = [];
        r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
        r.onstop = async () => {
          if (!alive) return;
          cleanup();
          if (cancelled.current) {
            actions.current.onClose();
            return;
          }
          const type = r.mimeType || picked.mime || "audio/mp4";
          // Never trust the pre-flight guess: the real container wins so the
          // filename extension and the Content-Type always agree.
          ext.current = extForMime(type);
          const blob = new Blob(chunks.current, { type });
          const file = new File([blob], `voice-${Date.now()}.${ext.current}`, { type });
          if (!file.size) {
            actions.current.onClose();
            return;
          }
          draftFile.current = file;
          setReady(false);
          setPaused(true);
          await submit(file);
        };
        rec.current = r;
        r.start(250);
        setReady(true);

        // live level meter
        const AC: any = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AC) {
          const ac: AudioContext = new AC();
          ctx.current = ac;
          const an = ac.createAnalyser();
          an.fftSize = 256;
          ac.createMediaStreamSource(s).connect(an);
          const buf = new Uint8Array(an.frequencyBinCount);
          const tick = () => {
            an.getByteFrequencyData(buf);
            const avg = buf.reduce((a, b) => a + b, 0) / buf.length;
            setLevel((prev) => [...prev.slice(1), Math.max(4, Math.min(24, (avg / 255) * 40))]);
            raf.current = requestAnimationFrame(tick);
          };
          raf.current = requestAnimationFrame(tick);
        }
      } catch {
        if (alive) actions.current.onClose();
      }
    })();
    return () => {
      alive = false;
      mounted.current = false;
      cancelled.current = true;
      draftFile.current = null;
      try {
        if (rec.current && rec.current.state !== "inactive") rec.current.stop();
      } catch {}
      cleanup();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Preserve the draft recording but never capture microphone audio silently
  // while the app is in the background. Resume is always a deliberate tap.
  useEffect(() => {
    const pauseWhenHidden = () => {
      if (document.visibilityState !== "hidden") return;
      const recorder = rec.current;
      if (recorder?.state === "recording") {
        try {
          recorder.pause();
          setPaused(true);
        } catch {
          // A stopped recorder will be cleaned up by its normal lifecycle.
        }
      }
    };
    document.addEventListener("visibilitychange", pauseWhenHidden);
    window.addEventListener("pagehide", pauseWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", pauseWhenHidden);
      window.removeEventListener("pagehide", pauseWhenHidden);
    };
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (rec.current?.state !== "recording") return;
      setSecs((s) => {
        const n = s + 1;
        if (n >= MAX_SECONDS) {
          cancelled.current = false;
          try {
            rec.current?.stop();
          } catch {
            /* ignore */
          }
        }
        return n;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const stopAndSend = () => {
    if (sending.current || unconfirmed.current) return;
    if (draftFile.current) { void submit(draftFile.current); return; }
    cancelled.current = false;
    if (rec.current && rec.current.state !== "inactive") {
      setReady(false);
      rec.current.stop();
    }
  };
  const cancel = () => {
    cancelled.current = true;
    if (rec.current && rec.current.state !== "inactive") rec.current.stop();
    else onClose();
  };
  const togglePause = () => {
    const r = rec.current;
    if (!r) return;
    if (r.state === "recording") {
      r.pause();
      setPaused(true);
    } else if (r.state === "paused" && document.visibilityState === "visible") {
      r.resume();
      setPaused(false);
    }
  };

  return (
    <div className="w-full min-w-0">
      {sendOutcome && <p role="status" className="mb-1 px-2 text-xs text-foreground">{sendOutcome === "retryable" ? t.voiceSendRetry : t.voiceSendUnconfirmed}</p>}
      <div className="flex items-center gap-2 w-full">
      <button onClick={cancel} disabled={busy} aria-label={t.cancel} className="w-11 h-11 rounded-full bg-zinc-900 text-red-300 grid place-items-center shrink-0">
        <Trash2 className="w-5 h-5" />
      </button>
      <div className="flex-1 min-w-0 min-h-11 rounded-full bg-zinc-900 border border-amber-400/50 px-2.5 flex items-center gap-2">
        <span className={`w-2.5 h-2.5 rounded-full bg-red-500 shrink-0 ${paused ? "" : "animate-pulse"}`} />
        <Mic className="w-4 h-4 text-amber-300 shrink-0" />
        <span className="text-sm tabular-nums text-white shrink-0">{fmt(secs)}</span>
        <div className="flex-1 min-w-0 flex items-center gap-[2px] overflow-hidden h-6">
          {level.map((h, i) => (
            <span key={i} style={{ height: paused ? 4 : h }} className="w-[3px] rounded-full bg-amber-300/80" />
          ))}
        </div>
        {ready && <button onClick={togglePause} aria-label={paused ? t.resume : t.pause} className="w-9 h-9 rounded-full bg-black/40 text-amber-200 grid place-items-center shrink-0">
          {paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
        </button>}
      </div>
      <button
        onClick={stopAndSend}
        disabled={busy || (!ready && sendOutcome !== "retryable")}
        aria-label={sendOutcome === "retryable" ? t.retry : t.send}
        className="w-11 h-11 rounded-full bg-amber-400 text-zinc-950 grid place-items-center shrink-0 disabled:opacity-60"
      >
        <Send className="w-5 h-5" />
      </button>
      </div>
    </div>
  );
}