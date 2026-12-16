import type {ReceiptState} from "./messageReceipts";
import { bindVoiceNoteMediaSession } from "./voiceNoteMediaSession";
import React, { useEffect, useRef, useState } from "react";
import { Check, CheckCheck, Pause, Play, User } from "lucide-react";

const fmt = (s: number) => {
  if (!isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
};

/** True on Safari and on the iOS Capacitor WKWebView (whose UA has no "Safari" token). */
const noWebmSupport = (() => {
  if (typeof document === "undefined") return false;
  try {
    return document.createElement("audio").canPlayType("audio/webm") === "";
  } catch {
    return false;
  }
})();

/** Historic recordings were stored as *.webm even though the bytes are MP4/AAC. */
const looksWebm = (u: string) => /\.webm$/i.test(u.split("?")[0]);

/** Fetch the file and hand it to <audio> as a blob with the *real* MIME type. */
async function blobUrlWithRealMime(u: string): Promise<string | undefined> {
  const r = await fetch(u);
  if (!r.ok) return undefined;
  const buf = await r.arrayBuffer();
  const head = new Uint8Array(buf.slice(0, 12));
  const ftyp = String.fromCharCode(...head.slice(4, 8)) === "ftyp";
  const ebml = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  const header = (r.headers.get("content-type") || "").split(";")[0].trim();
  const type = ftyp ? "audio/mp4" : ebml ? "audio/webm" : header || "audio/mp4";
  return URL.createObjectURL(new Blob([buf], { type }));
}

type Props = {
  url: string;
  mine?: boolean;
  avatar?: string | null;
  name?: string;
  time: string;
  errorLabel: string;
  /** Re-signs the private storage path and returns a fresh URL (expired links). */
  resolve?: () => Promise<string | undefined>;
  downloadLabel?: string;
  onPlayed?: () => void | Promise<void>;
  status?: ReceiptState;
  statusLabel?:string;
  seekLabel?: string;
  playLabel?: string;
  playbackTitle?: string;
  pauseLabel?: string;
};

export default function AudioBubble({ url, mine, avatar, name, time, errorLabel, resolve, downloadLabel, onPlayed, status, statusLabel, seekLabel = "Audio position", playLabel = "Play", pauseLabel = "Pause", playbackTitle = "Voice message" }: Props) {
  const ref = useRef<HTMLAudioElement | null>(null);
  const [src, setSrc] = useState(url);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [failed, setFailed] = useState(false);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  // 0 = original url, 1 = re-signed url, 2 = blob fallback, 3 = gave up
  const stage = useRef(0);
  const objUrl = useRef<string | null>(null);
  const wantPlay = useRef(false);
  const playedReported = useRef(false);
  const receiptInFlight = useRef(false);
  const receiptEpoch = useRef(0);
  const seeking = useRef(false);
  useEffect(() => {
    const element = ref.current;
    if (element) return bindVoiceNoteMediaSession(element, playbackTitle);
  }, [src, playbackTitle]);


  useEffect(() => {
    stage.current = 0;
    wantPlay.current = false;
    seeking.current = false;
    ref.current?.pause();
    setPlaying(false);
    setSrc(url);
    setFailed(false);
    setCur(0);
    setDur(0);
    receiptEpoch.current++;receiptInFlight.current=false;playedReported.current = false;
    setRate(1);
    if (objUrl.current) {
      URL.revokeObjectURL(objUrl.current);
      objUrl.current = null;
    }
  }, [url]);

  // WebKit refuses files whose URL extension contradicts the container, so for
  // legacy ".webm" objects (real bytes are MP4/AAC) we pre-load a typed blob.
  useEffect(() => {
    let alive = true;
    if (!noWebmSupport || !looksWebm(url)) return;
    (async () => {
      try {
        const o = await blobUrlWithRealMime(url);
        if (!alive) { if (o) URL.revokeObjectURL(o); return; }
        if (!o) return;
        if (objUrl.current) URL.revokeObjectURL(objUrl.current);
        objUrl.current = o;
        stage.current = 2;
        setSrc(o);
        setFailed(false);
      } catch {
        /* the onError recovery chain still applies */
      }
    })();
    return () => {
      alive = false;
    };
  }, [url]);

  useEffect(
    () => () => {
      if (objUrl.current) URL.revokeObjectURL(objUrl.current);
    },
    []
  );

  /** Try the next recovery strategy instead of showing an error right away. */
  const recover = async () => {
    if (stage.current === 0 && resolve) {
      stage.current = 1;
      // Expired-link renewal can fail offline; continue to the MIME-aware
      // fallback rather than leaving an unhandled rejection in the player.
      const fresh = await resolve().catch(() => undefined);
      if (fresh) {
        setSrc(fresh);
        return;
      }
    }
    if (stage.current < 2) {
      stage.current = 2;
      try {
        const o = await blobUrlWithRealMime(src);
        if (o) {
          if (objUrl.current) URL.revokeObjectURL(objUrl.current);
          objUrl.current = o;
          setSrc(o);
          setFailed(false);
          return;
        }
      } catch {
        /* fall through */
      }
    }
    stage.current = 3;
    setFailed(true);
  };

  const toggle = async () => {
    const a = ref.current;
    if (!a) return;
    try {
      if (a.paused) {
        wantPlay.current = true;
        await a.play();
        setPlaying(true);
      } else {
        wantPlay.current = false;
        a.pause();
        setPlaying(false);
      }
    } catch {
      recover();
    }
  };

  const cycleRate = () => {
    const next: 1 | 1.5 | 2 = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (ref.current) ref.current.playbackRate = next;
  };

  const pct = dur > 0 ? Math.min(100, (cur / dur) * 100) : 0;
  const bars = 36;

  const seekAt = (element: HTMLDivElement, clientX: number) => {
    const audio = ref.current;
    if (!audio || !isFinite(audio.duration) || audio.duration <= 0) return;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * audio.duration;
    setCur(audio.currentTime);
    setDur(audio.duration);
  };

  return (
    <div className="relative grid w-full min-w-0 max-w-full grid-cols-[32px_40px_minmax(0,1fr)] items-center gap-2 overflow-hidden">
      <div className={`h-[32px] w-[32px] overflow-hidden rounded-full shrink-0 grid place-items-center ring-1 ${"bg-white/65 text-slate-700 ring-slate-400/40"}`}>
        {avatar ? (
          <img src={avatar} alt={name || ""} className="w-full h-full object-cover" />
        ) : name ? (
          <span className="font-black text-sm">{name[0]?.toUpperCase()}</span>
        ) : (
          <User className="w-5 h-5" />
        )}
      </div>

      <button
        type="button"
        onClick={toggle}
        data-message-swipe-control
        aria-label={playing ? pauseLabel : playLabel}
        className="h-[40px] w-[40px] rounded-full grid place-items-center shrink-0 bg-slate-700 text-white transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
      >
        {playing ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
      </button>

      <div className="min-w-0 overflow-hidden">
        {failed ? (
          <div className="text-xs text-rose-800">
            {errorLabel}
            {" · "}
            <a href={url} target="_blank" rel="noreferrer" className="underline">
              {downloadLabel || "open"}
            </a>
          </div>
        ) : (
          <div
            data-message-gesture-ignore
            role="slider"
            tabIndex={0}
            aria-label={seekLabel}
            aria-valuemin={0}
            aria-valuemax={Math.max(0, Math.floor(dur))}
            aria-valuenow={Math.max(0, Math.floor(cur))}
            className="flex h-8 w-full min-w-0 touch-none cursor-pointer items-center justify-between gap-[2px] overflow-hidden py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
            onPointerDown={(event) => {
              event.stopPropagation();
              seeking.current = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              seekAt(event.currentTarget, event.clientX);
            }}
            onPointerMove={(event) => {
              if (!seeking.current) return;
              event.stopPropagation();
              seekAt(event.currentTarget, event.clientX);
            }}
            onPointerUp={(event) => {
              event.stopPropagation();
              seeking.current = false;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={(event) => {
              event.stopPropagation();
              seeking.current = false;
            }}
            onKeyDown={(event) => {
              const audio = ref.current;
              if (!audio || !isFinite(audio.duration) || audio.duration <= 0) return;
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const next = Math.max(0, Math.min(audio.duration, audio.currentTime + (event.key === "ArrowRight" ? 5 : -5)));
              audio.currentTime = next;
              setCur(next);
            }}
          >
            {Array.from({ length: bars }).map((_, i) => {
              const active = (i / bars) * 100 <= pct;
              const h = 5 + ((i * 11 + 3) % 17);
              return (
                <span
                  key={i}
                  style={{ height: h }}
                  className={`min-w-0 flex-1 max-w-[3px] rounded-full transition-colors ${
                    active ? "bg-slate-700" : "bg-slate-400/70"
                  }`}
                />
              );
            })}
          </div>
        )}
        <div className={`mt-0.5 flex min-w-0 flex-wrap items-center justify-between gap-1 text-[11px] leading-tight text-slate-600`}>
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              data-message-gesture-ignore
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => { e.stopPropagation(); cycleRate(); }}
              aria-label={`Playback speed ${rate}x`}
              className="min-h-7 min-w-7 rounded-full bg-slate-300/75 px-1 text-[10px] font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
            >
              {rate}x
            </button>
            <span className="tabular-nums">{fmt(cur)} / {fmt(dur)}</span>
          </div>
          <span className="flex shrink-0 items-center gap-0.5 tabular-nums">
            {time}
            {mine && <span role="img" aria-label={statusLabel||"Sent"} title={statusLabel} className="inline-flex items-center">
              {status==="read"||status==="delivered"?<CheckCheck aria-hidden className={`h-4 w-4 ${status==="read"?"text-[#856022]":"text-slate-500"}`}/>:<Check aria-hidden className={`h-4 w-4 ${status==="read-partial"?"text-[#856022]":"text-slate-500"}`}/>}
              {status?.endsWith("-partial")&&<span className="size-1 rounded-full bg-current" aria-hidden/>}
            </span>}
          </span>
        </div>
      </div>

      <audio
        ref={ref}
        src={src}
        preload="metadata"
        playsInline
        onCanPlay={() => {
          if (wantPlay.current && ref.current?.paused) ref.current.play().then(() => setPlaying(true)).catch(() => {});
        }}
        onPlay={() => { if (ref.current) ref.current.playbackRate = rate; setPlaying(true); }}
        onPlaying={()=>{
          if(!onPlayed||playedReported.current||receiptInFlight.current)return;
          const epoch=receiptEpoch.current;receiptInFlight.current=true;
          void Promise.resolve().then(onPlayed).then(()=>{if(epoch===receiptEpoch.current)playedReported.current=true;})
          .catch(()=>{}).finally(()=>{if(epoch===receiptEpoch.current)receiptInFlight.current=false;});
        }}
        onPause={() => setPlaying(false)}
        onLoadedMetadata={(e) => {
          const d = (e.target as HTMLAudioElement).duration;
          if (isFinite(d) && d > 0) setDur(d);
          else {
            // Streamed webm/mp4 recordings report Infinity until seeked to the end.
            const a = e.target as HTMLAudioElement;
            const onDur = () => {
              if (isFinite(a.duration) && a.duration > 0) {
                setDur(a.duration);
                a.currentTime = 0;
                a.removeEventListener("durationchange", onDur);
              }
            };
            a.addEventListener("durationchange", onDur);
            try {
              a.currentTime = 1e6;
            } catch {
              /* ignore */
            }
          }
        }}
        onTimeUpdate={(e) => {
          const a = e.target as HTMLAudioElement;
          setCur(a.currentTime);
          if (!isFinite(dur) || dur === 0) {
            if (isFinite(a.duration)) setDur(a.duration);
          }
        }}
        onEnded={() => {
          // An ended recording is no longer requesting playback. Otherwise,
          // a subsequent media reload can trigger onCanPlay and start it again.
          wantPlay.current = false;
          setPlaying(false);
          setCur(0);
        }}
        onError={() => recover()}
        // display:none can stop playback in some WKWebView builds — hide visually instead.
        style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
      />
    </div>
  );
}