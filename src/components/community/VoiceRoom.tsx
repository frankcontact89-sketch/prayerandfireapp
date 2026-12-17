import CommunityMemberProfile, { COMMUNITY_PROFILE_FIELDS } from "./CommunityMemberProfile";
import {createPrayerReconnectGate} from "./prayerReconnectGate";
import {prayerStatus, prayerSessionAction, managedPrayerSessions, managedRoomControls, managedRoomAction} from "./prayerRoomLifecycle";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import PrayerMiniDock, {type PrayerMiniPlacement} from "./PrayerMiniDock";
import { OFFICIAL_PRAYER_FIRE_LOGO } from "@/lib/prayerFireBrand";
import { attachPrayerCapture, prayerCaptureFailure } from "./prayerCaptureSender";
import { createPrayerPeerRecovery } from "./prayerPeerRecovery";
import { audioTransportStats, iceExpiryMs, localAudioDescription, usableTurnServers, type PrayerIceCredentials } from "./prayerAudioTransport";
import { isPrayerPeerMuted, readPrayerVoicePolicy, type PrayerVoicePolicy } from "./prayerVoicePolicy";
import { createPrayerSpeakingPresence } from "./prayerSpeakingPresence";
import { GENERAL_PRAYER_ROOM_ID } from "./generalPrayerRoom";
import { createPrayerFloatLimiter, MAX_VISIBLE_PRAYER_FLOATS, PRAYER_FLOATS, type PrayerFloat, decodePrayerReaction, localizedReaction, prayerReactionText, PRAYER_EMOJIS, PRAYER_PHRASES, type PrayerReaction } from "./prayerReactions";
import "./prayerFloatingReactions.css";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from "react";
import { RotateCw, Mic, MicOff, Hand, Smile, ChevronDown, Users, Volume2, AudioLines, Phone, Smartphone, Bluetooth, Headphones, Check, Settings2 } from "lucide-react";
import { nativePrayerAudio, prayerAudioRoute } from "./prayerAudioRoute";
import { supabase } from "@/integrations/supabase/client";
import { getPrayersPolicy } from "@/lib/prayers-internal";

// Small-group WebRTC beta: Realtime broadcasts are signaling only; microphone
// audio flows peer-to-peer. Private Realtime channel policies are required.
type Signal = { from: string; to: string } & (
  { kind: "offer" | "answer"; data: RTCSessionDescriptionInit } |
  { kind: "ice"; data: RTCIceCandidateInit }
);
type Participant = { id: string; name: string; hand?: boolean; muted?: boolean };

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

export default function VoiceRoom({ groupId, sessionId, name, userId, userName, userAvatar, onClose, language, notifyOnStart = true, inviteUserIds, inviteGroupIds, channelClosed, minimized, minimizedCallHost, onConnectedRoomChange, onMinimize, onRestore }: {
  groupId: string; sessionId?:string; name: string; userId: string; userName: string; onClose: () => void; language: string;
  userAvatar?: string | null;
  notifyOnStart?: boolean;
  inviteUserIds?: string[];
  inviteGroupIds?: string[] | null;
  minimized: boolean;
  onConnectedRoomChange?: (id: string | undefined) => void;
  minimizedCallHost?: HTMLDivElement | null;
  onMinimize: () => void;
  onRestore: () => void;
  channelClosed: MutableRefObject<Promise<unknown>>;
}) {
  const [muted, setMuted] = useState(true);
  const [hand, setHand] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [status, setStatus] = useState<"connecting" | "connected" | "failure" | "session" | "audio" | "denied" | "interrupted" | "microphone">("connecting");
  const [connected, setConnected] = useState(false);
  // A signaling retry isn't the end of the native call. Keep system controls
  // registered, but never allow capture while the room is being reauthorized.
  const [hasConnected, setHasConnected] = useState(false);
  const systemControlsActive = hasConnected && (status === "connected" || status === "interrupted" || status === "connecting");
  const roomConnectedRef = useRef(false);
  roomConnectedRef.current = connected;

  useEffect(() => {
    onConnectedRoomChange?.(connected ? groupId : undefined);
    return () => onConnectedRoomChange?.(undefined);
  }, [connected, groupId, onConnectedRoomChange]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [profiles, setProfiles] = useState<Record<string, { avatar_url: string | null; username: string | null }>>({});
  const [reactions, setReactions] = useState<Record<string, PrayerReaction>>({});
  const [floatingReactions, setFloatingReactions] = useState<Array<{ id: number; emoji: PrayerFloat }>>([]);
  const floatingSequence = useRef(0);
  const floatingLimiter = useRef(createPrayerFloatLimiter());
  const miniPosition = useRef<PrayerMiniPlacement|null>(null);
  const minimizedRef = useRef(minimized);
  minimizedRef.current = minimized;
  useEffect(() => { if (minimized) setFloatingReactions([]); }, [minimized]);
  const [speaking, setSpeaking] = useState<Set<string>>(new Set());
  const speakingPresence = useRef(createPrayerSpeakingPresence());
  const speakingAt = useRef<number>();

  const iceCredentials = useRef<{ generation: number; expiresAt: number; servers: RTCIceServer[] }>();
  const iceRequest = useRef<{ generation: number; promise: Promise<RTCIceServer[]> }>();
  const [selectedPerson, setSelectedPerson] = useState<string>();
  const [voicePolicy, setVoicePolicy] = useState<PrayerVoicePolicy | null>(null);
  const voiceRef = useRef<PrayerVoicePolicy | null>(null);
  const voiceRevision = useRef(0);
  const voiceSupport = useRef<"unknown" | "legacy" | "current">("unknown");
  const voiceInFlight = useRef(false);
  const leaseHeartbeat = useRef(0);
  const [confirmEnd,setConfirmEnd]=useState(false);
  const [endBusy,setEndBusy]=useState(false);
  const nativeCall = useRef<string>();
  const [authority, setAuthority] = useState({ admin: false, moderator: false });
  const [moderationStatus, setModerationStatus] = useState<"saving" | "saved" | "error">();
  const [removeTarget, setRemoveTarget] = useState<string>();
  const [turnNotice, setTurnNotice] = useState(false);
  const lastTurn = useRef<string>();
  const removedParticipants = useRef(new Set<string>());
  const closeRoomRef = useRef(onClose);
  closeRoomRef.current = onClose;
  const [profileOpen, setProfileOpen] = useState(false);
  const profileTrigger = useRef<HTMLButtonElement>(null);
  const closeProfile = () => { setProfileOpen(false); profileTrigger.current?.focus({ preventScroll: true }); };
  const [blockedUsers, setBlockedUsers] = useState<Set<string>>(() => new Set());
  const blockedUsersRef = useRef(new Set<string>());
  const [menu, setMenu] = useState<"reactions" | "route" | "participants" | null>(null);
  const [routes, setRoutes] = useState<Awaited<ReturnType<typeof prayerAudioRoute.routes>>>();
  const [routeError, setRouteError] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [ownElapsed, setOwnElapsed] = useState(0);
  const connectedAt = useRef<number>();
  const joinedAt = useRef<number>();
  const reactionSentAt = useRef(new Map<string, number>());
  const mutedRef = useRef(true);
  const reactionTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const audioContext = useRef<AudioContext | null>(null);
  const analysers = useRef(new Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode }>());
  const t = useCallback((en: string, es: string, pt: string) => language === "es" ? es : language === "pt" ? pt : en, [language]);
  const stream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const audioNodes = useRef(new Map<string, HTMLAudioElement>());
  const channel = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const peerTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const peerRecovery = useRef(new Map<string, () => void>());
  const iceQueues = useRef(new Map<string, RTCIceCandidateInit[]>());
  const offering = useRef(new Set<string>());
  const knownParticipants = useRef(new Set<string>());
  const connecting = useRef(false);
  const generation = useRef(0);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [micControlError, setMicControlError] = useState(false);
  const [micCaptureFailure, setMicCaptureFailure] = useState<ReturnType<typeof prayerCaptureFailure>>(null);
  const [peerStates, setPeerStates] = useState<Record<string, "connecting" | "ready" | "failed">>({});
  const handRef = useRef(false);
  const reconnect = useRef(createPrayerReconnectGate());
  const announced = useRef(false);
  const retryRef = useRef<() => void>(() => {});
  retryRef.current = () => { reconnect.current.manual(); setAttempt(n => n + 1); };
  const labels = language === "es"
    ? { connecting: "Conectando…", connected: "Conectado", you: "Tú", title: "Sala de oración", mute: "Silenciar", unmute: "Activar micrófono", leave: "Salir", raised: "Mano levantada", hand: "Levantar la mano", participants: "Participantes", retry: "Reintentar conexión", failure: "No se pudo conectar. Comprueba tu conexión y los permisos de la sala." }
    : language === "pt"
    ? { connecting: "Conectando…", connected: "Conectado", you: "Você", title: "Sala de oração", mute: "Silenciar", unmute: "Ativar microfone", leave: "Sair", raised: "Mão levantada", hand: "Levantar a mão", participants: "Participantes", retry: "Tentar novamente", failure: "Não foi possível conectar. Verifique a conexão e as permissões da sala." }
    : { connecting: "Connecting…", connected: "Connected", you: "You", title: "Prayer room", mute: "Mute", unmute: "Unmute", leave: "Leave", raised: "Hand raised", hand: "Raise hand", participants: "Participants", retry: "Retry connection", failure: "Could not connect. Check your connection and room permissions." };

  const statusLabel = status === "session"
    ? t("Your session expired. Please sign in again.", "Tu sesión expiró. Inicia sesión de nuevo.", "Sua sessão expirou. Entre novamente.")
    : status === "audio"
    ? t("Could not activate iPhone audio.", "No se pudo activar el audio del iPhone.", "Não foi possível ativar o áudio do iPhone.")
    : status === "denied"
    ? t("Room access denied", "Acceso a la sala denegado", "Acesso à sala negado")
    : status === "interrupted"
    ? t("Connection interrupted. Reconnecting…", "Conexión interrumpida. Reconectando…", "Conexão interrompida. Reconectando…")
    : status === "microphone"
    ? t("Allow microphone access in Settings to join the room.", "Permite el acceso al micrófono en Ajustes para entrar a la sala.", "Permita o acesso ao microfone nos Ajustes para entrar na sala.")
    : labels[status];

  const publishPresence = useCallback(() => channel.current?.track({
    name: userName, hand: handRef.current, muted: mutedRef.current, startedAt: joinedAt.current,
    ...(!mutedRef.current && speakingAt.current !== undefined ? { speakingAt: speakingAt.current } : {}),
  }), [userName]);

  const showReaction = useCallback((id: string, reaction: PrayerReaction) => {
    const now = Date.now();
    if (now - (reactionSentAt.current.get(id) ?? 0) < 750) return;
    reactionSentAt.current.set(id, now);
    clearTimeout(reactionTimers.current.get(id));
    setReactions(current => ({ ...current, [id]: reaction }));
    reactionTimers.current.set(id, setTimeout(() => {
      reactionTimers.current.delete(id);
      setReactions(current => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }, "phrase" in reaction ? 4000 : 3000));
  }, []);

  const showFloatingReaction = useCallback((sender: string, emoji: PrayerFloat) => {
    if (minimizedRef.current || !floatingLimiter.current.accept(sender, performance.now())) return false;
    const id = ++floatingSequence.current;
    setFloatingReactions(current => [...current.slice(-(MAX_VISIBLE_PRAYER_FLOATS - 1)), { id, emoji }]);
    return true;
  }, []);

  const analyseAudio = useCallback((id: string, media: MediaStream) => {
    const context = audioContext.current;
    if (!context || !media.getAudioTracks().length) return;
    analysers.current.get(id)?.source.disconnect();
    try {
      const source = context.createMediaStreamSource(media);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analysers.current.set(id, { source, analyser });
    } catch { /* Some devices allow playback without an analysis node. */ }
  }, []);

  const applyBlocks = useCallback((ids: string[]) => {
    const next = new Set([...blockedUsersRef.current, ...ids]);
    blockedUsersRef.current = next;
    setBlockedUsers(next);
    for (const [id, audio] of audioNodes.current) {
      audio.muted = next.has(id) || isPrayerPeerMuted(voiceRef.current, id);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void supabase.from("community_blocks").select("blocked_id").eq("blocker_id", userId)
      .then(({ data }) => {
        if (active && data) applyBlocks(data.map(row => row.blocked_id));
      });
    return () => { active = false; };
  }, [applyBlocks, userId]);

  const participantIds = participants.map(person => person.id).sort().join(",");
  useEffect(() => {
    if (!participantIds) return;
    let active = true;
    void supabase.from("profiles").select(COMMUNITY_PROFILE_FIELDS)
      .in("id", participantIds.split(",")).then(({ data }) => {
        if (active && data) setProfiles(Object.fromEntries(data.map(profile => [profile.id, profile])));
      });
    return () => { active = false; };
  }, [participantIds]);

  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => {
      const next = new Set<string>();
      for (const [id, { analyser }] of analysers.current) {
        const samples = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(samples);
        const power = samples.reduce((sum, sample) => sum + ((sample - 128) / 128) ** 2, 0);
        if (power / samples.length > 0.002) next.add(id);
      }
      setSpeaking(previous => previous.size === next.size && [...next].every(id => previous.has(id)) ? previous : next);
      if (import.meta.env.VITE_PF_PRAYERS_INTERNAL !== "1") {
        const track = stream.current?.getAudioTracks()[0];
        const observation = speakingPresence.current.sample({
          now: Date.now(),
          micLive: !mutedRef.current && track?.readyState === "live" && track.enabled && !track.muted,
          voice: next.has(userId),
        });
        if (observation.changed) {
          speakingAt.current = observation.speakingAt;
          // The existing private presence channel carries only the small status signal.
          void publishPresence()?.catch(() => {});
        }
      }
    }, 180);
    return () => clearInterval(timer);
  }, [connected, userId, publishPresence]);

  const setPeerState = useCallback((id: string, state: "connecting" | "ready" | "failed") => {
    setPeerStates(current => current[id] === state ? current : { ...current, [id]: state });
  }, []);

  const disposePeer = useCallback((id: string) => {
    clearTimeout(peerTimers.current.get(id));
    peerTimers.current.delete(id);
    peerRecovery.current.get(id)?.();
    peerRecovery.current.delete(id);
    analysers.current.get(id)?.source.disconnect();
    analysers.current.delete(id);
    reactionSentAt.current.delete(id);
    floatingLimiter.current.remove(id);
    peers.current.get(id)?.close(); peers.current.delete(id);
    const node = audioNodes.current.get(id);
    if (node) { node.pause(); node.srcObject = null; node.remove(); }
    audioNodes.current.delete(id);
    iceQueues.current.delete(id);
    offering.current.delete(id);
    setPeerStates(current => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  const send = useCallback(async (signal: Signal) => {
    const active = channel.current;
    if (!active || active.state !== "joined") throw new Error("Signaling channel unavailable");
    const result = await active.send({ type: "broadcast", event: "rtc", payload: signal });
    if (result !== "ok") throw new Error(`Signaling acknowledgment: ${result}`);
  }, []);

  const getIceServers = useCallback(async () => {
    if (import.meta.env.VITE_PF_ISOLATED_STAGE === "1") return []; // Same-LAN test only: never request TURN from the push function.
    const version = generation.current;
    const cached = iceCredentials.current;
    if (cached?.generation === version && cached.expiresAt > Date.now() + 60_000) return cached.servers;
    if (iceRequest.current?.generation === version) return iceRequest.current.promise;

    const fallback = RTC_CONFIG.iceServers ?? [];
    const promise = (async () => {
      const relay = await supabase.functions.invoke<PrayerIceCredentials>("community-push", {
        body: { kind: "ice", group_id: groupId, session_id:sessionId },
        signal: typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(12_000) : undefined,
      }).catch(() => null);
      const turnServers = usableTurnServers(relay?.data);
      const providerStun = relay?.data?.iceServers?.flatMap(server => {
        const urls = [server?.urls].flat().filter(url => typeof url === "string" && /^stun:/i.test(url));
        return urls.length ? [{ urls }] : [];
      }) ?? [];
      const servers = [...(turnServers.length && providerStun.length ? providerStun : fallback), ...turnServers];
      if (generation.current === version && turnServers.length) {
        iceCredentials.current = { generation: version, expiresAt: iceExpiryMs(relay?.data?.expiresAt), servers };
      }
      if (!turnServers.length) console.warn("[voice-room] TURN credentials unavailable; using STUN");
      return servers;
    })();
    iceRequest.current = { generation: version, promise };
    try { return await promise; }
    finally { if (iceRequest.current?.promise === promise) iceRequest.current = undefined; }
  }, [groupId, sessionId]);

  const captureEpoch = useRef(0);
  const stopCapture = useCallback(() => {
    ++captureEpoch.current;
    speakingPresence.current.clear();
    speakingAt.current = undefined;
    const captured = stream.current;
    stream.current = null;
    captured?.getTracks().forEach(track => {
      track.enabled = false;
      track.stop();
    });
    const analysis = analysers.current.get(userId);
    analysis?.source.disconnect();
    analysers.current.delete(userId);
    for (const pc of peers.current.values()) {
      for (const tx of pc.getTransceivers()) {
        if (tx.receiver.track.kind === "audio" && tx.sender.track) void tx.sender.replaceTrack(null).catch(() => {});
      }
    }
  }, [userId]);

  const attachCaptureToPeer = useCallback(async (pc: RTCPeerConnection, preparingAnswer = false) => {
    const track = stream.current?.getAudioTracks().find(track => track.readyState === "live") ?? null;
    await attachPrayerCapture(pc, track, preparingAnswer);
  }, []);

  const refreshModeration = useCallback(async (cancelled: () => boolean = () => false) => {
    const requestGeneration = generation.current;
    const revision = ++voiceRevision.current;
    const managedStatus=sessionId?await prayerStatus(groupId):null;
    if(cancelled() || requestGeneration!==generation.current || revision!==voiceRevision.current)return false;
    if(sessionId&&managedStatus&&managedStatus.active_id!==sessionId){
      stopCapture();
      reconnect.current.fail(false);
      closeRoomRef.current();
      return false;
    }
    if(sessionId&&!managedStatus)return false;
    if(sessionId&&managedStatus?.can_moderate&&Date.now()-leaseHeartbeat.current>25000){
      leaseHeartbeat.current=Date.now();
      void prayerSessionAction("heartbeat",groupId,sessionId).catch(()=>{});
    }
    const query = sessionId?managedRoomControls(groupId,sessionId):supabase.rpc("prayer_room_controls", { _room: groupId });
    const { data, error } = await (typeof AbortSignal.timeout === "function" ? query.abortSignal(AbortSignal.timeout(2500)) : query);
    if (cancelled() || requestGeneration !== generation.current || revision !== voiceRevision.current) return false;
    if (error?.code === "42501") {
      stopCapture();
      reconnect.current.fail(false);
      closeRoomRef.current();
      return false;
    }
    if (error || !data || typeof data!=="object" || Array.isArray(data)) return false;
    if (import.meta.env.VITE_PF_PRAYERS_INTERNAL !== "1") {
      const policy = readPrayerVoicePolicy(data);
      if (policy) {
        voiceSupport.current = "current";
        const newlyMuted = policy.ownMuted && !voiceRef.current?.ownMuted;
        voiceRef.current = policy;
        setVoicePolicy(policy);
        if (policy.ownMuted && (newlyMuted || !mutedRef.current || stream.current)) {
          stopCapture();
          mutedRef.current = true;
          setMuted(true);
          void publishPresence()?.catch(() => {});
          if (nativeCall.current) void prayerAudioRoute.requestSystemMute({ id: nativeCall.current, muted: true }).catch(() => {});
        }
        for (const [id, audio] of audioNodes.current) {
          audio.muted = blockedUsersRef.current.has(id) || isPrayerPeerMuted(policy, id);
        }
        if (handRef.current !== policy.requested) {
          handRef.current = policy.requested;
          setHand(policy.requested);
          void publishPresence()?.catch(() => {});
        }
      } else if (voiceSupport.current === "current" || "voice_version" in data) {
        return false; // A bad response never clears a verified mute.
      } else {
        voiceSupport.current = "legacy";
      }
    }
    const controls=data as {admin:boolean;moderator:boolean;removed_users?:string[];departed_users?:string[];turn_at?:string};
    setAuthority(sessionId
      ? {admin:managedStatus?.can_grant===true,moderator:managedStatus?.can_moderate===true}
      : {admin:controls.admin,moderator:controls.moderator});
    const removed=[...(Array.isArray(controls.removed_users)?controls.removed_users:[]),...(Array.isArray(controls.departed_users)?controls.departed_users:[])];
    removedParticipants.current = new Set(removed);
    if (removedParticipants.current.has(userId)) {
      stopCapture();
      closeRoomRef.current();
      return;
    }
    for (const id of removed) {
      knownParticipants.current.delete(id);
      disposePeer(id);
    }
    setParticipants(current => current.some(person => removedParticipants.current.has(person.id))
      ? current.filter(person => !removedParticipants.current.has(person.id)) : current);
    if (controls.turn_at && controls.turn_at !== lastTurn.current) {
      lastTurn.current = controls.turn_at;
      setTurnNotice(true);
    }
    return true;
  }, [disposePeer, groupId, sessionId, publishPresence, userId, stopCapture]);

  useEffect(() => {
    let cancelled = false;
    const update = () => { if (!voiceInFlight.current) void refreshModeration(() => cancelled).catch(() => {}); };
    update();
    const timer = window.setInterval(update, 4000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [refreshModeration]);

  const moderate = async (id: string, action: "turn" | "moderator" | "remove") => {
    if (!connected || !authority.moderator || (action === "moderator" && (!authority.admin||managedPrayerSessions))) return;
    setRemoveTarget(undefined);
    setModerationStatus("saving");
    try {
      const { error } = await (sessionId?managedRoomAction(groupId,sessionId,id,action):supabase.rpc("prayer_room_moderate", { _room: groupId, _target: id, _action: action }));
      setModerationStatus(error ? "error" : "saved");
      if (!error) await refreshModeration();
    } catch { setModerationStatus("error"); }
  };

  const getPeer = useCallback(async (id: string): Promise<RTCPeerConnection> => {
    const existing = peers.current.get(id);
    if (existing) return existing;
    const version = generation.current;
    const iceServers = await getIceServers();
    if (version !== generation.current || !knownParticipants.current.has(id)) throw new Error("Audio participant no longer present");
    const concurrent = peers.current.get(id);
    if (concurrent) return concurrent;
    const pc = new RTCPeerConnection({ iceServers });

    const markFailed = (reason: unknown) => {
      if (peers.current.get(id) !== pc) return;
      void audioTransportStats(pc).then(stats => {
        const playback = audioNodes.current.get(id);
        const local = stream.current?.getAudioTracks()[0];
        console.warn("[voice-room] peer transport failed", {
          reason, ...stats, microphoneLive: local?.readyState === "live",
          microphoneEnabled: local?.enabled ?? false, microphoneSourceMuted: local?.muted ?? null,
          negotiatedAudio: pc.getTransceivers().find(tx => tx.receiver.track.kind === "audio")?.currentDirection,
          playback: playback ? { paused: playback.paused, muted: playback.muted, readyState: playback.readyState } : null,
        });
      }).catch(() => console.warn("[voice-room] peer transport failed", { reason, ice: pc.iceConnectionState }));
      setPeerState(id, "failed");
    };
    const watchAudio = (deadline: number) => {
      clearTimeout(peerTimers.current.get(id));
      const timer = setTimeout(async () => {
        if (peers.current.get(id) !== pc) return;
        try {
          const stats = await audioTransportStats(pc);
          if (peers.current.get(id) !== pc) return;
          if (pc.connectionState === "connected" && stats.inboundPackets > 0) {
            peerTimers.current.delete(id);
            setPeerState(id, "ready");
            return;
          }
        } catch (error) { console.warn("[voice-room] audio stats unavailable", error); }
        if (peers.current.get(id) !== pc) return;
        if (Date.now() >= deadline) {
          // A connected, muted peer can legitimately transmit no RTP.
          if (pc.connectionState === "connected") {
            peerTimers.current.delete(id);
            setPeerState(id, "ready");
          } else markFailed("NO_INBOUND_AUDIO");
        }
        else watchAudio(deadline);
      }, 1500);
      peerTimers.current.set(id, timer);
    };
    setPeerState(id, "connecting");
    watchAudio(Date.now() + 18000);
    pc.onicecandidateerror = event => {
      console.warn("[voice-room] ICE server error", { code: event.errorCode });
    };
    pc.onicecandidate = event => {
      if (event.candidate) void send({ from: userId, to: id, kind: "ice", data: event.candidate.toJSON() })
        .catch(error => console.warn("[voice-room] trickle ICE delivery failed", error));
    };
    pc.ontrack = event => {
      if (event.track.kind !== "audio") return;
      const remoteAudio = event.streams[0] ?? new MediaStream([event.track]);
      analyseAudio(id, remoteAudio);
      let el = audioNodes.current.get(id);
      if (!el) {
        el = document.createElement("audio");
        el.autoplay = true;
        el.setAttribute("playsinline", "");
        // On iOS WKWebView, display:none can prevent remote audio playback.
        // Keep the element visually hidden without removing it from layout.
        Object.assign(el.style, {
          position: "absolute",
          width: "1px",
          height: "1px",
          opacity: "0",
          pointerEvents: "none",
        });
        document.body.appendChild(el);
        audioNodes.current.set(id, el);
      }
      el.muted = blockedUsersRef.current.has(id) || isPrayerPeerMuted(voiceRef.current, id);
      el.srcObject = remoteAudio;
      const playRemote = () => {
        if (peers.current.get(id) !== pc) return;
        void el.play().catch(() => { if (peers.current.get(id) === pc) setAudioBlocked(true); });
      };
      event.track.addEventListener("unmute", playRemote, { once: true });
      playRemote();
    };
    const alive = () => peers.current.get(id) === pc && generation.current === version;
    const transportState = () => pc.connectionState;
    const recovery = createPrayerPeerRecovery({
      initiator: userId < id,
      alive,
      state: transportState,
      stable: () => pc.signalingState === "stable",
      update: state => {
        if (state === "failed") markFailed("ICE_RECOVERY_TIMEOUT");
        else setPeerState(id, state);
      },
      restart: async () => {
        const freshServers = await getIceServers();
        if (!alive() || transportState() === "connected") return false;
        if (pc.signalingState !== "stable") throw new Error("ICE restart signaling unavailable");
        pc.setConfiguration({ ...pc.getConfiguration(), iceServers: freshServers });
        const offer = await pc.createOffer({ iceRestart: true });
        if (!alive() || transportState() === "connected") return false;
        const description = await localAudioDescription(pc, offer);
        if (!alive()) return false;
        await send({ from: userId, to: id, kind: "offer", data: description });
        return true;
      },
    });
    peerRecovery.current.set(id, recovery.dispose);
    pc.onconnectionstatechange = () => {
      if (!alive()) return;
      clearTimeout(peerTimers.current.get(id));
      peerTimers.current.delete(id);
      recovery.update();
      if (pc.connectionState === "connected") watchAudio(Date.now() + 12000);
    };
    peers.current.set(id, pc);
    return pc;
  }, [send, userId, setPeerState, analyseAudio, getIceServers]);

  const flushIce = useCallback(async (id: string) => {
    const pc = peers.current.get(id);
    if (!pc?.remoteDescription) return;
    const pending = iceQueues.current.get(id) || [];
    iceQueues.current.delete(id);
    for (const candidate of pending) {
      try { await pc.addIceCandidate(candidate); }
      catch (error) { console.warn("[voice-room] queued ICE candidate rejected", error); }
    }
  }, []);

  useEffect(() => {
    const muteMicrophone = () => {
      stopCapture();
      mutedRef.current = true;
      setMuted(true);
      void publishPresence();
    };
    // The native iOS call can continue behind the lock screen. A real page
    // exit still mutes immediately, as does hiding the browser version.
    const onVisibilityChange = () => {
      if (!nativePrayerAudio && document.visibilityState === "hidden") muteMicrophone();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", muteMicrophone);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", muteMicrophone);
    };
  }, [publishPresence, stopCapture]);

  // Retry once the device regains internet connectivity, rather than requiring
  // the member to close and reopen the prayer room.
  useEffect(() => {
    const retryWhenOnline = () => { if (reconnect.current.automatic(navigator.onLine)) setAttempt(n => n + 1); };
    const retryWhenForeground = () => {
      if (nativePrayerAudio && document.visibilityState === "visible") retryWhenOnline();
    };
    window.addEventListener("online", retryWhenOnline);
    document.addEventListener("visibilitychange", retryWhenForeground);
    return () => {
      window.removeEventListener("online", retryWhenOnline);
      document.removeEventListener("visibilitychange", retryWhenForeground);
    };
  }, []);

  useEffect(() => {
    const roomPeers = peers.current;
    const roomOffers = offering.current;
    const roomParticipants = knownParticipants.current;
    const roomReactionTimers = reactionTimers.current;
    const roomAnalysers = analysers.current;
    const thisGeneration = ++generation.current;
    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let subscribeTimer: ReturnType<typeof setTimeout> | null = null;
    const stopSubscribeTimer = () => {
      if (subscribeTimer !== null) clearTimeout(subscribeTimer);
      subscribeTimer = null;
    };
    let phase = "channel-cleanup";
    const diagnose = (code: string) => {
      console.warn("[prayer-room]", { code, phase, attempt, online: navigator.onLine });
    };
    const release = () => {
      stopSubscribeTimer();
      generation.current += 1;
      stopCapture();
      for (const id of roomPeers.keys()) disposePeer(id);
      const activeChannel = channel.current;
      channel.current = null;
      if (activeChannel) {
        channelClosed.current = Promise.all([channelClosed.current, supabase.removeChannel(activeChannel)]);
      }
      setParticipants([]);
      mutedRef.current = true;
      setMuted(true);
      setConnected(false);
    };
    const fail = (code: string, retry = false, message: typeof status = "failure") => {
      if (cancelled || generation.current !== thisGeneration) return;
      diagnose(code);
      release();
      reconnect.current.fail(retry);
      setStatus(message);
      setFailed(true);
      if (retry && !reconnectTimer) {
        reconnectTimer = setTimeout(() => {
          if (!cancelled && reconnect.current.automatic(navigator.onLine)) setAttempt(n => n + 1);
        }, reconnect.current.delay());
      }
    };
    const start = async () => {
      if (connecting.current) return;
      connecting.current = true;
      reconnect.current.beginning();
      setFailed(false);
      setConnected(false);
      setParticipants([]);
      setAudioBlocked(false);
      setMicControlError(false);
      mutedRef.current = true;
      setMuted(true);
      setHand(false);
      handRef.current = false;
      setStatus("connecting");
      try {
        if (!window.RTCPeerConnection) throw new Error("Live audio is not supported on this device");
        // Finish leaving the old channel before reading the current session.
        await channelClosed.current.catch(error => { console.warn('[voice-room] previous channel cleanup failed', error); });
        if (cancelled || generation.current !== thisGeneration) return;
        // When Prayer Room was the last channel, removeChannel() resolves
        // before the shared socket finishes closing. subscribe() cannot start
        // a successor socket while the client is still disconnecting.
        const socketCloseDeadline = Date.now() + 600;
        while (supabase.realtime.isDisconnecting() && Date.now() < socketCloseDeadline) {
          await new Promise(resolve => setTimeout(resolve, 25));
          if (cancelled || generation.current !== thisGeneration) return;
        }
        if (supabase.realtime.isDisconnecting()) {
          fail("REALTIME_SOCKET_STILL_CLOSING", true, "interrupted");
          return;
        }
        phase = "authentication";
        if (import.meta.env.VITE_PF_PRAYERS_INTERNAL === "1" && !getPrayersPolicy().allowsRoom(groupId, userId)) {
          fail("CONTROLLED_ROOM_DENIED", false, "denied");
          return;
        }
        const { data: sessionData, error: authError } = await supabase.auth.getSession();
        if (authError || !sessionData.session?.access_token) {
          fail("SESSION_UNAVAILABLE", false, "session");
          return;
        }
        // Let Realtime use the Supabase client's current access token callback.
        await supabase.realtime.setAuth();
        if (cancelled || generation.current !== thisGeneration) return;
        if (nativePrayerAudio) {
          phase = "audio-session";
          try { await prayerAudioRoute.prepare(); }
          catch {
            fail("AUDIO_SESSION_ACTIVATION_FAILED", false, "audio");
            return;
          }
        }
        if (cancelled || generation.current !== thisGeneration) return;
        try {
          audioContext.current = new AudioContext();
          void audioContext.current.resume().catch(() => {});
        } catch { /* Voice playback does not require audio analysis. */ }
        if(managedPrayerSessions&&!sessionId){fail("MISSING_AUTHORIZED_SESSION",false,"denied");return;}
        const ch = supabase.channel(sessionId?`voice-session:${sessionId}`:`voice-room:${groupId}`, {
          config: { private: true, broadcast: { self: false, ack: true }, presence: { key: userId } },
        });
        channel.current = ch;
        ch.on("broadcast", { event: "reaction" }, ({ payload }) => {
          if (cancelled || generation.current !== thisGeneration) return;
          const reaction = decodePrayerReaction(payload);
          if (reaction && knownParticipants.current.has(reaction.from) && !blockedUsersRef.current.has(reaction.from)) {
            const { from, ...choice } = reaction;
            if ("float" in choice) showFloatingReaction(from, choice.float);
            else showReaction(from, choice);
          }
        });
        const earlySignals = new Map<string, { received: number; signals: Signal[] }>();
        const signalWork = new Map<string, Promise<void>>();
        const handleSignal = async (msg: Signal) => {
          if (cancelled || generation.current !== thisGeneration || !roomParticipants.has(msg.from)) return;
          try {
            const existing = peers.current.has(msg.from);
            const pc = await getPeer(msg.from);
            if (cancelled || generation.current !== thisGeneration || peers.current.get(msg.from) !== pc) return;
            if (msg.kind === "offer") {
              if (existing && pc.remoteDescription) {
                const iceServers = await getIceServers();
                if (cancelled || generation.current !== thisGeneration || peers.current.get(msg.from) !== pc) return;
                pc.setConfiguration({ ...pc.getConfiguration(), iceServers });
              }
              await pc.setRemoteDescription(new RTCSessionDescription(msg.data));
              await flushIce(msg.from);
              for (const transceiver of pc.getTransceivers()) {
                transceiver.direction = transceiver.receiver.track.kind === "audio" ? "sendrecv" : "inactive";
              }
              await attachCaptureToPeer(pc, true);
              const answer = await localAudioDescription(pc, await pc.createAnswer());
              if (cancelled || generation.current !== thisGeneration || peers.current.get(msg.from) !== pc) return;
              await send({ from: userId, to: msg.from, kind: "answer", data: answer });
            } else if (msg.kind === "answer") {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.data));
              await flushIce(msg.from);
            } else if (msg.kind === "ice") {
              if (pc.remoteDescription) await pc.addIceCandidate(msg.data);
              else {
                const queued = iceQueues.current.get(msg.from) ?? [];
                if (queued.length < 64) queued.push(msg.data);
                iceQueues.current.set(msg.from, queued);
              }
            }
          } catch (error) {
            if (!cancelled && generation.current === thisGeneration) {
              diagnose(`SIGNAL_${msg.kind.toUpperCase()}_FAILED`);
              console.warn("[voice-room] signaling error", error);
              setPeerState(msg.from, "failed");
            }
          }
        };
        const enqueueSignal = (msg: Signal) => {
          const next = (signalWork.get(msg.from) ?? Promise.resolve()).then(() => handleSignal(msg));
          signalWork.set(msg.from, next);
          void next.finally(() => { if (signalWork.get(msg.from) === next) signalWork.delete(msg.from); });
        };
        ch.on("broadcast", { event: "rtc" }, ({ payload }) => {
          if (cancelled || generation.current !== thisGeneration) return;
          const msg = payload as Signal;
          if (!msg || typeof msg.from !== "string" || msg.from === userId || removedParticipants.current.has(msg.from) || msg.to !== userId || !msg.data ||
              (msg.kind !== "offer" && msg.kind !== "answer" && msg.kind !== "ice")) return;
          if (roomParticipants.has(msg.from)) { enqueueSignal(msg); return; }
          const now = Date.now();
          for (const [id, batch] of earlySignals) if (now - batch.received > 15000) earlySignals.delete(id);
          const batch = earlySignals.get(msg.from);
          if (batch) {
            if (batch.signals.length < 64) batch.signals.push(msg);
          } else if (earlySignals.size < 32) {
            earlySignals.set(msg.from, { received: now, signals: [msg] });
          }
        });
        ch.on("presence", { event: "sync" }, () => {
          if (cancelled || generation.current !== thisGeneration) return;
          const state = ch.presenceState<{ name?: string; hand?: boolean; muted?: boolean; startedAt?: number }>();
          const now = Date.now();
          let earliest = joinedAt.current ?? now;
          for (const [id, entries] of Object.entries(state)) {
            const startedAt = entries[0]?.startedAt;
            if (id !== userId && !id.startsWith("observer:") && typeof startedAt === "number" && startedAt > 0 && startedAt <= now) {
              earliest = Math.min(earliest, startedAt);
            }
          }
          if (earliest !== joinedAt.current) {
            joinedAt.current = earliest;
            setElapsed(Math.floor((now - earliest) / 1000));
            if (state[userId]?.length) void publishPresence();
          }
          const people = Object.entries(state).filter(([id]) => id !== userId && !id.startsWith("observer:") && !removedParticipants.current.has(id)).map(([id, values]) => ({ id, name: values[0]?.name || "Member", hand: !!values[0]?.hand, muted: values[0]?.muted !== false }));
          roomParticipants.clear();
          for (const person of people) {
            roomParticipants.add(person.id);
            const batch = earlySignals.get(person.id);
            earlySignals.delete(person.id);
            if (batch && now - batch.received <= 15000) batch.signals.forEach(enqueueSignal);
          }
          setParticipants([{ id: userId, name: userName }, ...people]);
          if (state[userId]?.length && !announced.current) {
            announced.current = true;
            if (import.meta.env.VITE_PF_ISOLATED_STAGE !== "1" && notifyOnStart && groupId === GENERAL_PRAYER_ROOM_ID && inviteGroupIds !== undefined) {
              void supabase.functions.invoke("community-push", {
                body: { kind: "call_audience", group_ids: inviteGroupIds, session_id:sessionId },
              }).catch(() => {});
            }
            if (import.meta.env.VITE_PF_ISOLATED_STAGE !== "1" && notifyOnStart && groupId !== GENERAL_PRAYER_ROOM_ID && (inviteUserIds?.length || !people.length)) {
              void supabase.functions.invoke("community-push", {
                body: inviteUserIds?.length
                  ? { kind: "call_selected", group_id: groupId, user_ids: inviteUserIds, session_id:sessionId }
                  : { kind: "call", group_id: groupId, session_id:sessionId },
              }).catch(() => {});
            }
          }
          for (const id of peers.current.keys()) if (!people.some(p => p.id === id)) disposePeer(id);
          // Only the lexicographically smaller id initiates each peer connection.
          for (const p of people) {
            if (userId >= p.id || offering.current.has(p.id) || peers.current.get(p.id)?.localDescription) continue;
            offering.current.add(p.id);
            void (async () => {
              const pc = await getPeer(p.id);
              if (cancelled || generation.current !== thisGeneration || pc.signalingState !== "stable" || pc.localDescription) return;
              if (!pc.getTransceivers().some(tx => tx.receiver.track.kind === "audio")) {
                pc.addTransceiver("audio", { direction: "sendrecv" });
              }
              await attachCaptureToPeer(pc);
              const offer = await pc.createOffer();
              if (cancelled || peers.current.get(p.id) !== pc) return;
              const description = await localAudioDescription(pc, offer);
              if (cancelled || generation.current !== thisGeneration || peers.current.get(p.id) !== pc) return;
              await send({ from: userId, to: p.id, kind: "offer", data: description });
            })().catch(error => {
              if (!cancelled && generation.current === thisGeneration && roomParticipants.has(p.id)) {
                diagnose("SIGNAL_OFFER_FAILED");
                console.warn("[voice-room] offer error", error);
                setPeerState(p.id, "failed");
              }
            }).finally(() => { if (generation.current === thisGeneration) offering.current.delete(p.id); });
          }
        });
        phase = "subscription";
        ch.subscribe(async (state, error) => {
          if (cancelled || generation.current !== thisGeneration) return;
          if (state === "SUBSCRIBED") {
            phase = "presence";
            joinedAt.current ??= Date.now();
            try {
              const result = await ch.track({ name: userName, hand: handRef.current, muted: mutedRef.current, startedAt: joinedAt.current });
              if (cancelled || generation.current !== thisGeneration) return;
              if (result !== "ok") { fail(`PRESENCE_${result.toUpperCase()}`, true); return; }
              stopSubscribeTimer();
              phase = "connected";
              reconnect.current.joined();
              setFailed(false);
              connectedAt.current = Date.now();
              setOwnElapsed(0);
              setConnected(true);
              setHasConnected(true);
              setStatus("connected");
            } catch { fail("PRESENCE_EXCEPTION", true); }
          } else if (state === "CHANNEL_ERROR" || state === "TIMED_OUT" || state === "CLOSED") {
            const denied = /unauthori[sz]ed|permission|forbidden/i.test(error?.message ?? "");
            fail(denied ? "CHANNEL_PERMISSION_DENIED" : state, !denied, denied ? "denied" : "interrupted");
          }
        });
        subscribeTimer = setTimeout(() => fail("ROOM_JOIN_TIMEOUT", true), 20000);
      } catch (error) {
        const reason = error instanceof Error ? error.name : "";
        const micDenied = reason === "NotAllowedError" || reason === "PermissionDeniedError";
        fail(micDenied ? "MICROPHONE_PERMISSION_DENIED" : "ROOM_START_FAILED", false, micDenied ? "microphone" : "failure");
      }
    };
    const stopOnOffline = () => fail("NETWORK_OFFLINE", true, "interrupted");
    window.addEventListener("offline", stopOnOffline);
    void start();
    return () => {
      window.removeEventListener("offline", stopOnOffline);
      cancelled = true;
      stopSubscribeTimer();
      clearTimeout(reconnectTimer);
      generation.current++;
      if (channel.current) channelClosed.current = Promise.all([channelClosed.current, supabase.removeChannel(channel.current)]);
      setParticipants([]);
      channel.current = null;
      roomOffers.clear();
      roomParticipants.clear();
      for (const id of Array.from(roomPeers.keys())) disposePeer(id);
      stopCapture();
      for (const timer of roomReactionTimers.values()) clearTimeout(timer);
      roomReactionTimers.clear();
      setReactions({});
      floatingLimiter.current.clear();
      setFloatingReactions([]);
      roomAnalysers.clear();
      if (audioContext.current) void audioContext.current.close().catch(() => {});
      audioContext.current = null;
      connecting.current = false;
    };
  }, [groupId, sessionId, userId, userName, notifyOnStart, inviteUserIds, inviteGroupIds, getPeer, getIceServers, flushIce, send, disposePeer, attempt, channelClosed, analyseAudio, showReaction, showFloatingReaction, publishPresence, setPeerState, stopCapture, attachCaptureToPeer]);

  const [handUpdating, setHandUpdating] = useState(false);
  const [handError, setHandError] = useState(false);
  const handInFlight = useRef(false);
  const toggleHand = async () => {
    if (!connected || handInFlight.current || channel.current?.state !== "joined") return;
    const version = generation.current;
    const previous = handRef.current;
    handInFlight.current = true;
    setHandUpdating(true);
    setHandError(false);
    handRef.current = !previous;
    try {
      const result = await publishPresence();
      if (version !== generation.current) return;
      if (result !== "ok") throw new Error("presence tracking was not confirmed");
      setHand(!previous);
    } catch {
      if (version === generation.current) {
        handRef.current = previous;
        setHand(previous);
        setHandError(true);
      }
    } finally {
      handInFlight.current = false;
      setHandUpdating(false);
    }
  };

  const voiceAction = async (action: "mute" | "mute_all" | "request" | "cancel" | "grant" | "deny", target: string | null = null) => {
    if (!connected || !voiceRef.current || voiceInFlight.current) return;
    if (action !== "request" && action !== "cancel" && !authority.moderator) return;
    const version = generation.current;
    const cancelled = () => generation.current !== version;
    voiceInFlight.current = true;
    setModerationStatus("saving");
    // A stalled write must not freeze voice controls or suspend policy polling.
    // Do not replay a write automatically: its server-side outcome is unknown.
    const controller = new AbortController();
    const deadline = window.setTimeout(() => controller.abort(), 4000);
    try {
      const query=sessionId?managedRoomAction(groupId,sessionId,target,action):supabase.rpc("prayer_room_voice_action", { _room: groupId, _target: target, _action: action });
      const { error } = await query.abortSignal(controller.signal);
      if (cancelled()) return;
      if (error || !await refreshModeration(cancelled)) throw Error();
      if (!cancelled()) setModerationStatus("saved");
    } catch {
      if (!cancelled()) setModerationStatus("error");
    } finally {
      window.clearTimeout(deadline);
      voiceInFlight.current = false;
    }
  };

  const resumeRemoteAudio = useCallback(async () => {
    const session = generation.current;
    const entries = [...audioNodes.current];
    const outcomes = await Promise.allSettled(entries.map(([, element]) => element.play()));
    if (session !== generation.current) return;
    setAudioBlocked(current => {
      // Tracks may be replaced while play() is pending; ignore obsolete results.
      if (entries.length !== audioNodes.current.size || entries.some(([id, el]) => audioNodes.current.get(id) !== el)) return current;
      return outcomes.some(result => result.status === "rejected");
    });
  }, []);


  useEffect(() => {
    if (!nativePrayerAudio) return;
    const resumeAfterForeground = () => {
      if (document.visibilityState !== "visible") return;
      if (connected && channel.current?.state === "joined") {
        // Recover playback after WebKit suspends the document. Do not restore
        // capture or start a second call when returning from the lock screen.
        void audioContext.current?.resume().catch(() => {});
        void resumeRemoteAudio();
      }
    };
    document.addEventListener("visibilitychange", resumeAfterForeground);
    return () => document.removeEventListener("visibilitychange", resumeAfterForeground);
  }, [connected, resumeRemoteAudio]);

  const applyMute = useCallback(async (next: boolean) => {
    setMicCaptureFailure(null);
    if (next) {
      stopCapture();
      mutedRef.current = true;
      setMuted(true);
      setMicControlError(false);
      void publishPresence();
      return true;
    }
    if (!mutedRef.current && stream.current) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    stopCapture();
    const version = generation.current;
    const epoch = ++captureEpoch.current;
    const current = () => version === generation.current && epoch === captureEpoch.current;
    try {
      if (import.meta.env.VITE_PF_PRAYERS_INTERNAL !== "1" && voiceSupport.current !== "legacy") {
        // The moderator can revoke permission, never activate the microphone.
        if (voiceRef.current?.ownMuted || !await refreshModeration(() => !current())
            || !current() || voiceRef.current?.ownMuted) return false;
      }
      const mic = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true }, video: false,
      });
      const track = mic.getAudioTracks()[0];
      if (!current() || !track || track.readyState !== "live") {
        mic.getTracks().forEach(item => item.stop());
        return false;
      }
      track.enabled = false;
      stream.current = mic;
      await Promise.all([...peers.current.values()].map(async pc => {
        try { await attachCaptureToPeer(pc); }
        catch (error) { if (pc.signalingState !== "closed") throw error; }
      }));
      if (!current()) return false;
      if (track.readyState !== "live") { stopCapture(); return false; }
      track.addEventListener("ended", () => {
        if (!current()) return;
        stopCapture();
        mutedRef.current = true;
        setMuted(true);
        setMicControlError(true);
        void publishPresence();
        const id = nativeCall.current;
        if (id) void prayerAudioRoute.requestSystemMute({ id, muted: true }).catch(() => {});
      }, { once: true });
      track.enabled = true;
      analyseAudio(userId, mic);
      mutedRef.current = false;
      setMuted(false);
      setMicControlError(false);
      void publishPresence();
      return true;
    } catch (error) {
      if (current()) {
        stopCapture();
        setMicCaptureFailure(prayerCaptureFailure(error));
      }
      return false;
    }
  }, [analyseAudio, attachCaptureToPeer, publishPresence, refreshModeration, stopCapture, userId]);

  useEffect(() => {
    if (!nativePrayerAudio || !systemControlsActive) return;
    let disposed = false;
    let callId: string | undefined;
    const muteListener = prayerAudioRoute.addListener("systemMute", ({ id, actionID, muted }) => {
      void (async () => {
        const version = generation.current;
        const applied = !disposed && id === callId && (muted || roomConnectedRef.current) && await applyMute(muted);
        if (!applied && !muted && !disposed && id === callId && generation.current === version) setMicControlError(true);
        const result = await prayerAudioRoute.completeSystemMute({ actionID, applied: applied && !disposed });
        if (applied && !muted && !result.accepted && !disposed && generation.current === version) {
          await applyMute(true);
          setMicControlError(true);
        }
      })().catch(() => {});
    });
    const timedOut = prayerAudioRoute.addListener("systemMuteTimedOut", ({ id }) => {
      if (disposed || id !== callId) return;
      void applyMute(true).then(() => setMicControlError(true));
    });
    const endListener = prayerAudioRoute.addListener("systemCallEnded", ({ id }) => {
      if (disposed || id !== callId) return;
      applyMute(true);
      closeRoomRef.current();
    });
    void Promise.all([muteListener, endListener, timedOut]).then(async () => {
      if (disposed) return;
      const { id } = await prayerAudioRoute.startSystemCall({ name });
      if (disposed) { await prayerAudioRoute.endSystemCall({ id }); return; }
      callId = id;
      nativeCall.current = id;
      await prayerAudioRoute.requestSystemMute({ id, muted: mutedRef.current });
    }).catch(error => {
      console.warn("[prayer-room] CallKit unavailable", error);
      if (callId) {
        if (nativeCall.current === callId) nativeCall.current = undefined;
        void prayerAudioRoute.endSystemCall({ id: callId }).catch(() => {});
      }
    });
    return () => {
      disposed = true;
      if (callId && nativeCall.current === callId) nativeCall.current = undefined;
      if (callId) void prayerAudioRoute.endSystemCall({ id: callId }).catch(() => {});
      void muteListener.then(listener => listener.remove()).catch(() => {});
      void endListener.then(listener => listener.remove()).catch(() => {});
      void timedOut.then(listener => listener.remove()).catch(() => {});
    };
  }, [systemControlsActive, name, applyMute]);

  useEffect(() => {
    const id = nativeCall.current;
    if (systemControlsActive && !connected && id) {
      void prayerAudioRoute.requestSystemMute({ id, muted: true }).catch(() => {});
    }
  }, [connected, systemControlsActive]);

  const toggleMute = () => {
    if (!connected || document.visibilityState !== "visible") return;
    const next = !mutedRef.current;
    if (!next && voiceRef.current?.ownMuted) return;
    const id = nativeCall.current;
    if (id) {
      // A mute tap must disable capture immediately, even if CallKit rejects it.
      // Unmuting still requires a successful action through the system bridge.
      if (next) applyMute(true);
      else setMicControlError(false);
      const session = generation.current;
      void prayerAudioRoute.requestSystemMute({ id, muted: next }).catch(() => {
        if (generation.current === session && nativeCall.current === id) setMicControlError(true);
      });
    } else {
      const version = generation.current;
      void applyMute(next).then(applied => {
        if (!applied && generation.current === version) setMicControlError(true);
      });
    }
    void audioContext.current?.resume().catch(() => {});
    void resumeRemoteAudio();
  };

  const refreshRoutes = useCallback(() => {
    if (nativePrayerAudio) void prayerAudioRoute.routes().then(setRoutes).catch(() => setRouteError(true));
  }, []);

  useEffect(() => {
    if (!nativePrayerAudio || !connected) return;
    refreshRoutes();
    const recoverPlayback = () => {
      refreshRoutes();
      void resumeRemoteAudio();
    };
    const route = prayerAudioRoute.addListener("routeChanged", recoverPlayback);
    const activation = prayerAudioRoute.addListener("systemAudioActivated", recoverPlayback);
    const interruption = prayerAudioRoute.addListener("interrupted", ({ ended }) => {
      if (ended) {
        void prayerAudioRoute.prepare().then(() => {
          refreshRoutes();
          return resumeRemoteAudio();
        }).catch(() => setAudioBlocked(true));
        return;
      }
      stopCapture();
      mutedRef.current = true;
      setMuted(true);
      void publishPresence();
    });
    return () => {
      void route.then(listener => listener.remove()).catch(() => {});
      void activation.then(listener => listener.remove()).catch(() => {});
      void interruption.then(listener => listener.remove()).catch(() => {});
      void prayerAudioRoute.reset().catch(() => {});
    };
  }, [connected, refreshRoutes, publishPresence, resumeRemoteAudio, stopCapture]);

  useEffect(() => {
    const update = () => {
      if (joinedAt.current !== undefined) setElapsed(Math.floor((Date.now() - joinedAt.current) / 1000));
      if (connectedAt.current !== undefined) setOwnElapsed(Math.max(0, Math.floor((Date.now() - connectedAt.current) / 1000)));
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);

  const formatElapsed = (seconds: number) => [
    ...(seconds >= 3600 ? [Math.floor(seconds / 3600)] : []),
    Math.floor(seconds / 60) % 60, seconds % 60,
  ].map(value => String(value).padStart(2, "0")).join(":");
  const duration = formatElapsed(elapsed);
  const lowerHandLabel = t("Lower hand", "Bajar la mano", "Abaixar a mão");
  const activeLabel = t("Prayer in progress", "Oración en curso", "Oração em andamento");
  const count = `${participants.length} ${participants.length === 1 ? t("participant", "participante", "participante") : labels.participants.toLowerCase()}`;
  const control = (tone = "bg-background text-foreground ring-border") =>
    `grid size-12 shrink-0 place-items-center rounded-full ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40 sm:size-14 ${tone}`;
  const buttonClass = "grid size-11 place-items-center rounded-full bg-secondary text-foreground focus-visible:ring-2 focus-visible:ring-primary";
  const activeTone = "bg-[#5C061F] text-white ring-[#B7893E]";
  const handTone = "bg-[#E5BB70] text-[#361321] ring-[#98702D]";
  const closeParticipantActions = () => {
    setSelectedPerson(undefined);
    setProfileOpen(false);
  };
  const closeMenu = () => { setMenu(null); setRemoveTarget(undefined); };
  const sendReaction = (reaction: PrayerReaction) => {
    closeMenu();
    const active = channel.current;
    if (!connected || active?.state !== "joined" ||
        Date.now() - (reactionSentAt.current.get(userId) ?? 0) < 750) return;
    showReaction(userId, reaction);
    void active.send({ type: "broadcast", event: "reaction", payload: { from: userId, ...reaction } }).catch(() => {});
  };
  const sendFloatingReaction = (emoji: PrayerFloat) => {
    const active = channel.current;
    if (!connected || active?.state !== "joined" || !showFloatingReaction(userId, emoji)) return;
    void active.send({ type: "broadcast", event: "reaction", payload: { from: userId, float: emoji } }).catch(() => {});
  };
  const reactionsLabel = t("Reactions", "Reacciones", "Reações");
  const selectRoute = async (route: string) => {
    try {
      await prayerAudioRoute.select({ route });
      setRouteError(false);
      refreshRoutes();
      void resumeRemoteAudio();
    } catch { setRouteError(true); }
  };

  const peerFailed = Object.values(peerStates).includes("failed");
  const waitingForPeer = participants.some(person => person.id !== userId && peerStates[person.id] !== "ready");
  const audioStatus = failed ? status : peerFailed
    ? t("Could not establish audio with a participant.", "No se pudo establecer audio con un participante.", "Não foi possível estabelecer áudio com um participante.")
    : waitingForPeer ? t("Connecting audio…", "Conectando audio…", "Conectando áudio…") : "";
  if (minimized) {
    const audible = connected && [...speaking].some(id =>
      id === userId ? !muted : peerStates[id] === "ready" &&
        !blockedUsers.has(id) && !isPrayerPeerMuted(voicePolicy, id));
    const banner = <PrayerMiniDock position={miniPosition} connected={connected} onRestore={onRestore}
      regionLabel={t("Active prayer room", "Sala de oración activa", "Sala de oração ativa")}
      showLabel={t("Show prayer bar", "Mostrar barra de oración", "Mostrar barra de oração")}>
      <div className="flex min-h-14 items-center gap-1 rounded-2xl border border-[var(--pf-gold)]/30 bg-[var(--pf-black)] px-2 text-foreground shadow-lg">
      <button data-mini-grab type="button" onClick={onRestore} className="flex min-h-11 min-w-0 flex-1 touch-none select-none items-center gap-2 rounded-xl text-left focus-visible:ring-2 focus-visible:ring-[var(--pf-gold)]"
        aria-label={t("Return to call", "Volver a la llamada", "Voltar à chamada")}>
        <img src={OFFICIAL_PRAYER_FIRE_LOGO} alt="Prayer & Fire" draggable={false} className="size-9 shrink-0 rounded-full object-contain" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-xs font-semibold" title={name}>{name}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-[var(--pf-gold)]">
            <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full bg-current ${connected ? "" : "opacity-45"}`} />
            <span className="truncate" title={audioStatus || statusLabel}>{audioStatus || (connected ? labels.connected : statusLabel)}</span>
            {connected && <time data-prayer-elapsed className="shrink-0 tabular-nums">{formatElapsed(ownElapsed)}</time>}
          </span>
        </span>
        <span role="img" data-prayer-audio-active={audible} aria-label={audible
          ? t("Audio active", "Audio activo", "Áudio ativo")
          : t("No current audio activity", "Sin actividad de audio", "Sem atividade de áudio")}
          className={`hidden shrink-0 text-[var(--pf-gold)] min-[340px]:block ${audible ? "motion-safe:animate-pulse" : "opacity-45"}`}>
          <AudioLines size={16} aria-hidden="true" />
        </span>
      </button>
      {failed ? <button type="button" className="grid size-11 shrink-0 place-items-center rounded-full bg-secondary" aria-label={labels.retry}
        onClick={() => retryRef.current()}><RotateCw size={17} aria-hidden="true" /></button> :
      <button type="button" className="grid size-11 place-items-center rounded-full bg-secondary" disabled={!connected} aria-label={muted ? labels.unmute : labels.mute} aria-pressed={!muted} aria-disabled={muted && voicePolicy?.ownMuted || undefined}
        onClick={toggleMute}>{muted ? <MicOff size={17} /> : <Mic size={17} />}</button>}
      <button type="button" className="grid size-11 place-items-center rounded-full bg-red-600 text-white" aria-label={t("Leave call for me", "Salir solo yo", "Sair apenas eu")}
        onClick={onClose}><Phone size={17} className="rotate-[135deg]" /></button>
      </div>
    </PrayerMiniDock>;
    return minimizedCallHost ? createPortal(banner, minimizedCallHost)
      : <div className="pointer-events-none fixed inset-x-2 bottom-[max(8px,env(safe-area-inset-bottom))] z-[160] [&_[data-prayer-mini]]:pointer-events-auto">{banner}</div>;
  }

  return (
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/35" onClick={event => { if (menu) closeMenu(); if (event.target === event.currentTarget) closeParticipantActions(); }}
      onKeyDown={event => { if (event.key === "Escape" && selectedPerson) { if (profileOpen) closeProfile(); else closeParticipantActions(); } }}>
      <section role="dialog" aria-modal="true" aria-label={labels.title}
        className="relative flex h-[min(78dvh,720px)] min-h-0 w-full max-w-2xl flex-col rounded-t-[2rem] pf-flame-surface bg-background px-3 text-foreground shadow-2xl sm:px-5"
        style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        <div aria-hidden="true" className="mx-auto flex h-6 w-16 shrink-0 items-center justify-center">
          <span className="h-1 w-9 rounded-full bg-muted-foreground/40" />
        </div>
        <header className="grid shrink-0 grid-cols-[44px_minmax(0,1fr)_44px] items-start gap-2 border-b border-border pb-3 text-center">
          <button type="button" className={buttonClass} aria-label={t("Minimize call", "Minimizar llamada", "Minimizar chamada")}
            onClick={() => { closeMenu(); closeParticipantActions(); onMinimize(); }}><ChevronDown size={20} /></button>
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold">{name}</h2>
            <p className="text-xs font-medium text-foreground" role="status">
              {connected ? activeLabel : statusLabel}
            </p>
            {connected && <p className="text-xs text-muted-foreground tabular-nums">{count} · {duration}</p>}
          </div>
          <button type="button" className={buttonClass} aria-label={labels.participants} aria-expanded={menu === "participants"}
            onClick={event => { event.stopPropagation(); closeParticipantActions(); setRemoveTarget(undefined); setMenu(current => current === "participants" ? null : "participants"); }}><Users size={18} /></button>
        </header>
        {menu === "participants" && <ul onClick={event => event.stopPropagation()} className="absolute inset-x-3 top-24 z-10 max-h-[45%] overflow-auto rounded-2xl border border-border bg-popover p-3 shadow-lg" aria-label={labels.participants}>
          {participants.map(person => <li key={person.id} className="border-b border-border py-1 text-sm last:border-0">
            <div className="flex min-h-10 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><span className="truncate">{profiles[person.id]?.username || person.name}</span>{(person.id === userId ? hand : person.hand) && <Hand size={15} className="shrink-0 text-[#B7893E]" aria-label={labels.raised} />}</span>
              {(person.id === userId ? muted : person.muted || isPrayerPeerMuted(voicePolicy, person.id)) ? <MicOff size={15} /> : <Mic size={15} />}
            </div>
            {connected && authority.moderator && person.id !== userId && import.meta.env.VITE_PF_PRAYERS_INTERNAL !== "1" && (
              <div className="flex flex-wrap gap-x-1">
                {(voicePolicy ? voicePolicy.requests.has(person.id) : person.hand) &&
                  <button type="button" disabled={moderationStatus === "saving"} className="min-h-11 rounded-lg px-2 hover:bg-secondary"
                    onClick={() => voicePolicy ? void voiceAction("grant", person.id) : void moderate(person.id, "turn")}>{t("Give the floor", "Dar la palabra", "Dar a palavra")}</button>}
                {voicePolicy?.requests.has(person.id) &&
                  <button type="button" disabled={moderationStatus === "saving"} className="min-h-11 rounded-lg px-2 hover:bg-secondary"
                    onClick={() => void voiceAction("deny", person.id)}>{t("Decline request", "Rechazar solicitud", "Recusar pedido")}</button>}
                {authority.admin && !managedPrayerSessions &&
                  <button type="button" disabled={moderationStatus === "saving"} className="min-h-11 rounded-lg px-2 hover:bg-secondary"
                    onClick={() => void moderate(person.id, "moderator")}>{t("Make moderator", "Asignar moderador", "Nomear moderador")}</button>}
                <button type="button" disabled={moderationStatus === "saving"} className="min-h-11 rounded-lg px-2 text-destructive hover:bg-secondary"
                  onClick={() => setRemoveTarget(removeTarget === person.id ? undefined : person.id)}>{removeTarget === person.id ? t("Cancel removal", "Cancelar retiro", "Cancelar remoção") : t("Remove from room", "Retirar de la sala", "Remover da sala")}</button>
                {removeTarget === person.id &&
                  <button type="button" disabled={moderationStatus === "saving"} className="min-h-11 rounded-lg px-2 font-semibold text-destructive hover:bg-secondary"
                    onClick={() => void moderate(person.id, "remove")}>{t("Confirm removal", "Confirmar retiro", "Confirmar remoção")}</button>}
              </div>
            )}
          </li>)}
        </ul>}
        {connected && hand && (
          <div className="pointer-events-none absolute inset-x-0 top-24 z-[5] flex justify-center">
            <button type="button" onClick={voicePolicy ? () => void voiceAction(voicePolicy.requested ? "cancel" : "request") : toggleHand} disabled={handUpdating} className="pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-full border border-[#B7893E] bg-[#5C061F] px-4 text-sm font-semibold text-white shadow-md">
              <Hand size={16} aria-hidden="true" />{lowerHandLabel}
            </button>
          </div>
        )}
        {connected && handError && <p role="alert" className="mt-2 text-center text-sm text-destructive">{t("Could not update your raised hand.", "No se pudo actualizar tu mano.", "Não foi possível atualizar sua mão.")}</p>}
        {connected && audioStatus && <p className="mt-2 text-center text-sm text-muted-foreground" role={failed || peerFailed ? "alert" : "status"}>{audioStatus}</p>}
        {audioBlocked && <button type="button" className="mt-2 rounded-lg bg-secondary p-2 text-sm text-foreground"
          onClick={() => { void audioContext.current?.resume().catch(() => {}); void resumeRemoteAudio(); }}>
          {t("Enable audio", "Activar audio", "Ativar áudio")}
        </button>}
        {micControlError && <p role="alert" className="mt-2 text-center text-sm text-destructive">{muted && micCaptureFailure === "permission"
          ? t("Allow microphone access in iPhone Settings, then try again.", "Permite el acceso al micrófono en Ajustes del iPhone y vuelve a intentarlo.", "Permita o acesso ao microfone nos Ajustes do iPhone e tente novamente.")
          : muted && micCaptureFailure === "transport"
          ? t("The microphone is off because the room audio connection is not ready.", "El micrófono sigue apagado porque la conexión de audio de la sala no está lista.", "O microfone continua desligado porque a conexão de áudio da sala ainda não está pronta.")
          : muted
          ? t("Microphone is off. Tap the microphone to retry.", "El micrófono está apagado. Tócalo para reintentar.", "O microfone está desligado. Toque para tentar novamente.")
          : t("Could not update the iPhone call controls.", "No se pudieron actualizar los controles de llamada del iPhone.", "Não foi possível atualizar os controles de chamada do iPhone.")}</p>}
        {(failed || peerFailed) && <button type="button" className="mt-2 rounded-lg bg-secondary p-2 text-sm text-foreground" onClick={() => retryRef.current()}>{labels.retry}</button>}
        <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 ${hand ? "pt-16" : "pt-5"}`}>
          <div className="mx-auto flex max-w-lg flex-wrap justify-center gap-y-4">
            {participants.map(person => {
              const local = person.id === userId;
              const isMuted = local ? muted : person.muted || isPrayerPeerMuted(voicePolicy, person.id);
              const profile = profiles[person.id];
              const displayName = profile?.username || person.name;
              const avatar = profile?.avatar_url || (local ? userAvatar : null);
              const reaction = reactions[person.id];
              const talking = !isMuted && !blockedUsers.has(person.id) && speaking.has(person.id);
              const selectPerson = () => {
                closeMenu();
                setSelectedPerson(current => current === person.id ? undefined : person.id);
                setProfileOpen(false);
                if (moderationStatus !== "saving") setModerationStatus(undefined);
              };
              return <div key={person.id} className={`relative flex min-w-0 flex-col items-center gap-2 px-1 ${participants.length === 1 ? "basis-full" : "basis-1/3"}`}>
                <button type="button" disabled={import.meta.env.VITE_PF_PRAYERS_INTERNAL === "1"} aria-label={displayName} aria-expanded={selectedPerson === person.id}
                  onClick={selectPerson}
                  className={`relative grid place-items-center rounded-full bg-[#5C061F] font-semibold text-[#FFE6B2] size-[clamp(3.75rem,22vw,6rem)] text-xl sm:text-2xl ${talking ? "ring-2 ring-[#BB8A3E] ring-offset-2 ring-offset-background" : ""}`}>
                  {talking && <span aria-hidden="true" className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-[#C39143] motion-safe:animate-ping" />}
                  {displayName.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase()}
                  {avatar && <img key={avatar} src={avatar} alt="" className="absolute inset-0 size-full rounded-full object-cover"
                    onError={event => { event.currentTarget.hidden = true; }} />}
                  <span className={`absolute -bottom-1 -right-1 grid size-6 place-items-center rounded-full ring-2 ring-background ${isMuted ? "bg-secondary text-foreground" : "bg-[#5C061F] text-white"}`}>
                    {isMuted ? <MicOff size={13} aria-label={t("Muted", "Silenciado", "Silenciado")} /> : <Mic size={13} aria-label={t("Microphone on", "Micrófono activo", "Microfone ativo")} />}
                  </span>
                  {(local ? hand : person.hand) && <Hand size={15} aria-label={labels.raised} className="absolute -left-2 -top-1 rounded bg-background text-[#A8782D]" />}
                </button>
                {reaction && <span role="status" className={`pointer-events-none absolute left-1/2 top-0 z-10 max-w-[min(8rem,30vw)] -translate-x-1/2 -translate-y-2/3 rounded-xl border border-[#B7893E] bg-card px-2 py-0.5 text-center font-semibold leading-tight text-card-foreground shadow-sm motion-safe:animate-in motion-safe:fade-in ${"phrase" in reaction ? "w-max text-xs" : "text-lg"}`}>
                  {prayerReactionText(reaction, language)}
                </span>}
                <span className="relative flex h-4 w-full justify-center">
                  {talking && <AudioLines size={16} aria-hidden="true" className="text-[#A8782D] dark:text-[#E5BB70] motion-safe:animate-pulse" />}
                </span>
                <button type="button" disabled={import.meta.env.VITE_PF_PRAYERS_INTERNAL === "1"} onClick={selectPerson} aria-expanded={selectedPerson === person.id} className="-mt-3 min-h-11 max-w-full truncate rounded px-1 text-xs font-medium focus-visible:ring-2 focus-visible:ring-primary">{displayName}{local ? ` · ${labels.you}` : ""}</button>
              </div>;
            })}
          </div>
        </div>
        {turnNotice && <div role="status" className="mb-2 flex items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm">
          <span className="flex-1">{t("You have the floor. Turn on your microphone when ready.", "Te dieron la palabra. Activa el micrófono cuando estés listo.", "Você está com a palavra. Ative o microfone quando estiver pronto.")}</span>
          <button type="button" className="min-h-11 px-2" onClick={() => setTurnNotice(false)}>{t("Dismiss", "Cerrar", "Fechar")}</button>
        </div>}
        {connected && voicePolicy && authority.moderator && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3 py-1.5 text-xs">
          <button type="button" className="min-h-11 rounded-lg bg-secondary px-3 text-foreground" disabled={moderationStatus === "saving"}
            onClick={() => void voiceAction("mute_all")}>{t("Mute everyone", "Silenciar a todos", "Silenciar todos")}</button>
          {voicePolicy.requests.size > 0 && <span>{t("Requests:", "Solicitudes:", "Pedidos:")} {voicePolicy.requests.size}</span>}
        </div>}
        {voicePolicy?.ownMuted && <p role="status" className="text-center text-xs">{t("A moderator muted your microphone. You can still listen and request to speak.", "Un moderador silenció tu micrófono. Puedes seguir escuchando y pedir la palabra.", "Um moderador silenciou seu microfone. Você ainda pode ouvir e pedir a palavra.")}</p>}
        {selectedPerson && participants.some(person => person.id === selectedPerson) && (
          <div role="group" aria-label={t("Participant actions", "Acciones del participante", "Ações do participante")}
            className="mx-auto mb-2 w-full max-w-sm shrink-0 rounded-xl border border-border bg-card p-1.5 shadow-sm">
            <div className="flex flex-wrap items-center justify-center gap-1">
              {connected && voicePolicy && authority.moderator && selectedPerson !== userId &&
                <button type="button" disabled={moderationStatus === "saving" || isPrayerPeerMuted(voicePolicy, selectedPerson)}
                  className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium hover:bg-secondary disabled:opacity-60"
                  onClick={() => void voiceAction("mute", selectedPerson)}>
                  <MicOff size={16} aria-hidden="true" />{t("Mute microphone", "Silenciar micrófono", "Silenciar microfone")}
                </button>}
              <button ref={profileTrigger} type="button" className="min-h-11 rounded-lg px-3 text-sm font-medium hover:bg-secondary" aria-expanded={profileOpen} onClick={() => profileOpen ? closeProfile() : setProfileOpen(true)}>
                {t("View profile", "Ver perfil", "Ver perfil")}
              </button>
            </div>
            {profileOpen && <CommunityMemberProfile key={groupId + ":" + selectedPerson}
              groupId={groupId} id={selectedPerson} profile={profiles[selectedPerson]}
              language={language} onClose={closeProfile}/>}
          </div>
        )}
        {connected&&sessionId&&authority.moderator&&<button type="button" className="min-h-11 rounded-xl px-3 text-destructive"
          onClick={()=>setConfirmEnd(true)}>{t("End room for everyone","Finalizar sala para todos","Encerrar sala para todos")}</button>}
        <AlertDialog open={confirmEnd} onOpenChange={setConfirmEnd}>
          <AlertDialogContent className="z-[190]">
            <AlertDialogHeader>
              <AlertDialogTitle>{t("End room for everyone?","¿Finalizar la sala para todos?","Encerrar a sala para todos?")}</AlertDialogTitle>
              <AlertDialogDescription>{t("This disconnects everyone in this room.","Esto desconectará a todos los participantes.","Isso desconectará todos os participantes.")}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{t("Cancel","Cancelar","Cancelar")}</AlertDialogCancel>
              <AlertDialogAction disabled={endBusy} onClick={event=>{
                event.preventDefault();
                if(!sessionId||endBusy||!authority.moderator)return;
                setEndBusy(true);
                void prayerSessionAction("end",groupId,sessionId).then(ok=>{
                  if(ok){setConfirmEnd(false);onClose();}
                  else setModerationStatus("error");
                }).catch(()=>setModerationStatus("error")).finally(()=>setEndBusy(false));
              }}>{t("End room","Finalizar sala","Encerrar sala")}</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {authority.moderator && moderationStatus === "saved" && <p role="status" className="mb-1 text-center text-xs">{t("Action applied", "Acción aplicada", "Ação aplicada")}</p>}
        {authority.moderator && moderationStatus === "error" && <p role="alert" className="mb-1 text-center text-xs text-destructive">{t("Action could not be applied", "No se pudo aplicar la acción", "Não foi possível aplicar a ação")}</p>}
        {floatingReactions.length > 0 && <div aria-hidden="true" className="pointer-events-none absolute bottom-20 right-1 top-20 z-[1] w-[4.5rem] overflow-hidden">
          {floatingReactions.map(({ id, emoji }) => <span key={id} className="pf-prayer-float"
            style={{ "--pf-float-left": `${9 + id % 4 * 11}px`, "--pf-float-drift": `${(id % 5 - 2) * 6}px` } as CSSProperties}
            onAnimationEnd={() => setFloatingReactions(current => current.filter(reaction => reaction.id !== id))}>{emoji}</span>)}
        </div>}
        <footer className="relative mx-auto flex w-full max-w-[360px] shrink-0 items-center justify-between gap-1 rounded-full bg-secondary px-2 py-2 shadow-md sm:px-3"
          onClick={event => event.stopPropagation()}>
          {menu === "reactions" && <div role="group" aria-label={reactionsLabel}
            className="absolute bottom-full left-1/2 z-10 mb-2 w-full max-h-[38vh] supports-[height:100dvh]:max-h-[calc((100dvh-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))*0.38)] -translate-x-1/2 space-y-1 overflow-y-auto overscroll-contain rounded-[1.2rem] border border-border bg-popover p-1.5 text-popover-foreground shadow-lg dark:bg-[#1A1416]">
            <div aria-hidden="true" className="mx-auto mb-1 h-1 w-7 rounded-full bg-muted-foreground/45" />
            <div role="group" aria-label={t("Personal reactions", "Reacciones personales", "Reações pessoais")} className="grid grid-cols-6 gap-x-0.5">
              {PRAYER_EMOJIS.map(emoji => <button type="button" key={emoji.value} aria-label={localizedReaction(emoji, language)}
                className="grid min-h-11 min-w-0 place-items-center rounded-full bg-transparent text-lg focus-visible:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                onClick={() => sendReaction({ emoji: emoji.value })}>{emoji.value}</button>)}
            </div>
            <div role="group" aria-label={t("Christian expressions", "Expresiones cristianas", "Expressões cristãs")} className="flex flex-wrap justify-center gap-x-1">
              {PRAYER_PHRASES.map(phrase => <button type="button" key={phrase.value}
                className="group grid min-h-11 min-w-11 w-max max-w-full place-items-center px-0.5 focus-visible:outline-none"
                onClick={() => sendReaction({ phrase: phrase.value })}>
                <span className="grid min-h-8 w-full place-items-center rounded-full bg-[#5C061F] px-2 py-0.5 text-center text-xs text-balance font-semibold leading-tight text-[#FFE2A3] group-hover:bg-[#3B071A] group-focus-visible:ring-2 group-focus-visible:ring-[#B7893E]">{localizedReaction(phrase, language)}</span>
              </button>)}
            </div>
            <div role="group" aria-label={t("Live floating reactions", "Reacciones flotantes en vivo", "Reações flutuantes ao vivo")} className="flex items-center justify-center gap-3 pb-0.5">
              {PRAYER_FLOATS.map(emoji => <button type="button" key={emoji}
                aria-label={emoji === "🔥" ? t("Send floating fire", "Enviar fuego flotante", "Enviar fogo flutuante")
                  : t("Send floating heart", "Enviar corazón flotante", "Enviar coração flutuante")}
                className={`grid size-12 shrink-0 touch-manipulation place-items-center rounded-full border border-[#B7893E] text-[1.65rem] leading-none text-[#FFE2A3] shadow-[inset_0_1px_0_#FFE2A340,0_1px_3px_#00000030] hover:border-[#E5BB70] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B7893E] ${emoji === "🔥" ? "bg-[#3C281E]" : "bg-[#391C28]"}`}
                onClick={() => sendFloatingReaction(emoji)}>{emoji}</button>)}
            </div>
          </div>}
          {menu === "route" && <div className="absolute bottom-full left-1/2 z-10 mb-2 w-60 -translate-x-1/2 rounded-2xl border border-border bg-popover p-2 text-sm text-popover-foreground shadow-lg">
            <p className="px-2 py-1 font-semibold">{t("Audio output", "Salida de audio", "Saída de áudio")}</p>
            {routes?.currentOutput && routes.currentOutput !== "none" && <p className="px-2 pb-1 text-xs text-muted-foreground" role="status">
              {t("Playing through:", "Sonido por:", "Som pelo:")} {routes.currentOutput === "receiver" ? "iPhone"
                : routes.currentOutput === "speaker" ? t("Speaker", "Altavoz", "Alto-falante")
                : routes.currentOutput === "headphones" ? t("Headphones", "Auriculares", "Fones de ouvido")
                : routes.currentOutput === "bluetooth" ? "Bluetooth" : t("System audio", "Audio del sistema", "Áudio do sistema")}
            </p>}
            {routes?.options.map(route => {
              const Icon = route.kind === "automatic" ? Settings2 : route.kind === "phone" ? Smartphone : route.kind === "bluetooth" ? Bluetooth : route.kind === "headphones" ? Headphones : Volume2;
              const title = route.kind === "automatic" ? t("Automatic", "Automática", "Automática")
                : route.kind === "speaker" ? t("Speaker", "Altavoz", "Alto-falante")
                : route.kind === "headphones" ? t("Headphones", "Auriculares", "Fones de ouvido")
                : route.name;
              return <button type="button" key={route.id} onClick={() => void selectRoute(route.id)}
                aria-pressed={routes.selected === route.id} className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:text-accent-foreground">
                <Icon size={17} className="shrink-0" aria-hidden="true" /><span className="min-w-0 flex-1">{title}</span>
                {routes.selected === route.id && <Check size={17} aria-hidden="true" />}
              </button>;
            })}
            {routeError && <p role="alert" className="px-2 text-destructive">{t("Audio output unavailable", "Salida de audio no disponible", "Saída de áudio indisponível")}</p>}
          </div>}
          <button type="button" className={control(menu === "reactions" ? activeTone : undefined)} disabled={!connected} aria-expanded={menu === "reactions"}
            aria-label={reactionsLabel} onClick={() => setMenu(current => current === "reactions" ? null : "reactions")}><Smile size={20} aria-hidden="true" /></button>
          <button type="button" className={control(routes?.selected === "speaker" || menu === "route" ? activeTone : undefined)} disabled={!connected || !nativePrayerAudio}
            aria-expanded={menu === "route"} aria-label={t("Audio output", "Salida de audio", "Saída de áudio")}
            onClick={() => { refreshRoutes(); setMenu(current => current === "route" ? null : "route"); }}><Volume2 size={19} /></button>
          <button type="button" className={control(hand ? handTone : undefined)} disabled={!connected || handUpdating || moderationStatus === "saving"} aria-pressed={hand}
            aria-label={hand ? lowerHandLabel : labels.hand} onClick={voicePolicy ? () => void voiceAction(voicePolicy.requested ? "cancel" : "request") : toggleHand}><Hand size={19} /></button>
          <button type="button" className={control(muted ? "bg-muted text-muted-foreground ring-border" : activeTone)} disabled={!connected} aria-pressed={!muted} aria-disabled={muted && voicePolicy?.ownMuted || undefined}
            aria-label={muted ? labels.unmute : labels.mute} onClick={toggleMute}>{muted ? <MicOff size={19} /> : <Mic size={19} />}</button>
          <button type="button" className={control("bg-red-600 text-white ring-red-700 hover:bg-red-700")} aria-label={t("Leave call for me", "Salir solo yo", "Sair apenas eu")} onClick={onClose}><Phone size={19} className="rotate-[135deg]" /></button>
        </footer>
      </section>
    </div>
  );
}
