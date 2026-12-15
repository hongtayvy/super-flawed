import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { socket } from '../socket';
import { useGame } from './GameContext';
import { useToast } from '../hooks/useToast';

// Voice chat: every player in voice connects directly to every other one (WebRTC), so audio never
// passes through the game server. The server only relays the connection setup messages.
// Only free public STUN is used. A few strict networks can't connect peer to peer without a TURN relay.
const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
const SPEAKING_LEVEL = 0.04;

type Signal = { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };

interface Peer {
  pc: RTCPeerConnection;
  audio: HTMLAudioElement | null;
  makingOffer: boolean;
  ignoreOffer: boolean;
  stopMeter: (() => void) | null;
}

interface VoiceContextType {
  joined: boolean;
  muted: boolean;
  connecting: boolean;
  speaking: Record<string, boolean>;
  join: () => Promise<void>;
  leave: () => void;
  toggleMute: () => void;
}

const VoiceContext = createContext<VoiceContextType | undefined>(undefined);

// Calls `onLevel` about 8 times a second with whether this stream is currently loud enough to be speech.
const meter = (stream: MediaStream, onLevel: (loud: boolean) => void) => {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.fftSize);
  const timer = setInterval(() => {
    analyser.getByteTimeDomainData(buf);
    let peak = 0;
    for (const v of buf) peak = Math.max(peak, Math.abs(v - 128) / 128);
    onLevel(peak > SPEAKING_LEVEL);
  }, 120);
  return () => {
    clearInterval(timer);
    void ctx.close();
  };
};

export const VoiceProvider = ({ children }: { children: ReactNode }) => {
  const { state } = useGame();
  const { toast } = useToast();
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [speaking, setSpeaking] = useState<Record<string, boolean>>({});

  const peers = useRef(new Map<string, Peer>());
  const local = useRef<MediaStream | null>(null);
  const stopLocalMeter = useRef<(() => void) | null>(null);
  const joinedRef = useRef(false);
  const meId = useRef<string>('');
  meId.current = state?.you ?? '';
  const latestPlayers = useRef(state?.players ?? []);
  latestPlayers.current = state?.players ?? [];

  const setSpeakingFor = useCallback((id: string, loud: boolean) => {
    setSpeaking((prev) => (Boolean(prev[id]) === loud ? prev : { ...prev, [id]: loud }));
  }, []);

  const closePeer = useCallback(
    (id: string) => {
      const peer = peers.current.get(id);
      if (!peer) return;
      peers.current.delete(id);
      peer.stopMeter?.();
      peer.pc.close();
      if (peer.audio) {
        peer.audio.srcObject = null;
      }
      setSpeakingFor(id, false);
    },
    [setSpeakingFor],
  );

  const send = (to: string, data: Signal) => socket.emit('voice-signal', { to, data });

  // The "perfect negotiation" pattern: both sides may offer at once; the polite one backs down.
  const createPeer = useCallback(
    (id: string): Peer => {
      const existing = peers.current.get(id);
      if (existing) return existing;
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const peer: Peer = { pc, audio: null, makingOffer: false, ignoreOffer: false, stopMeter: null };
      peers.current.set(id, peer);

      for (const track of local.current?.getTracks() ?? []) pc.addTrack(track, local.current!);

      pc.onicecandidate = ({ candidate }) => {
        if (candidate) send(id, { candidate: candidate.toJSON() });
      };
      pc.onnegotiationneeded = async () => {
        try {
          peer.makingOffer = true;
          await pc.setLocalDescription();
          send(id, { sdp: pc.localDescription! });
        } catch {
          /* the next negotiation will retry */
        } finally {
          peer.makingOffer = false;
        }
      };
      pc.ontrack = ({ streams }) => {
        const stream = streams[0];
        if (!stream || peer.audio) return;
        const audio = new Audio();
        audio.srcObject = stream;
        audio.autoplay = true;
        void audio.play().catch(() => {});
        peer.audio = audio;
        peer.stopMeter = meter(stream, (loud) => setSpeakingFor(id, loud));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') closePeer(id);
      };
      return peer;
    },
    [closePeer, setSpeakingFor],
  );

  const onSignal = useCallback(
    async ({ from, data }: { from: string; data: Signal }) => {
      if (!joinedRef.current) return;
      const peer = createPeer(from);
      const { pc } = peer;
      try {
        if (data.sdp) {
          const polite = meId.current > from;
          const collision = data.sdp.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
          peer.ignoreOffer = !polite && collision;
          if (peer.ignoreOffer) return;
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') {
            await pc.setLocalDescription();
            send(from, { sdp: pc.localDescription! });
          }
        } else if (data.candidate) {
          try {
            await pc.addIceCandidate(data.candidate);
          } catch (err) {
            if (!peer.ignoreOffer) throw err;
          }
        }
      } catch {
        /* a bad or stale message; the connection will renegotiate if it matters */
      }
    },
    [createPeer],
  );

  const teardown = useCallback(() => {
    for (const id of [...peers.current.keys()]) closePeer(id);
    stopLocalMeter.current?.();
    stopLocalMeter.current = null;
    local.current?.getTracks().forEach((t) => t.stop());
    local.current = null;
    joinedRef.current = false;
    setJoined(false);
    setMuted(false);
    setSpeaking({});
  }, [closePeer]);

  const leave = useCallback(() => {
    if (joinedRef.current) socket.emit('voice-leave');
    teardown();
  }, [teardown]);

  const join = useCallback(async () => {
    if (joinedRef.current || connecting) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      toast({ title: 'Voice chat is not supported in this browser.', variant: 'destructive' });
      return;
    }
    setConnecting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      local.current = stream;
      joinedRef.current = true;
      setJoined(true);
      stopLocalMeter.current = meter(stream, (loud) => setSpeakingFor(meId.current, loud && !stream.getAudioTracks().every((t) => !t.enabled)));
      socket.emit('voice-join');
      // Call everyone who is already in voice. Anyone who joins later calls us.
      for (const p of latestPlayers.current) if (p.inVoice && p.id !== meId.current) createPeer(p.id);
    } catch {
      toast({
        title: 'Could not use your microphone.',
        description: 'Allow microphone access for this site and try again.',
        variant: 'destructive',
      });
    } finally {
      setConnecting(false);
    }
  }, [connecting, createPeer, setSpeakingFor, toast]);

  const toggleMute = useCallback(() => {
    const next = !muted;
    local.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  }, [muted]);

  useEffect(() => {
    socket.on('voice-signal', onSignal);
    return () => {
      socket.off('voice-signal', onSignal);
    };
  }, [onSignal]);

  // Drop the connection to anyone who left voice, and everything if we left the room or lost the server.
  useEffect(() => {
    if (!state) return teardown();
    if (!joinedRef.current) return;
    const inVoice = new Set(state.players.filter((p) => p.inVoice).map((p) => p.id));
    for (const id of [...peers.current.keys()]) if (!inVoice.has(id)) closePeer(id);
  }, [state, closePeer, teardown]);

  useEffect(() => {
    const onDisconnect = () => teardown();
    socket.on('disconnect', onDisconnect);
    return () => {
      socket.off('disconnect', onDisconnect);
    };
  }, [teardown]);

  useEffect(() => teardown, [teardown]);

  return (
    <VoiceContext.Provider value={{ joined, muted, connecting, speaking, join, leave, toggleMute }}>
      {children}
    </VoiceContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useVoice = (): VoiceContextType => {
  const ctx = useContext(VoiceContext);
  if (!ctx) throw new Error('useVoice must be used within VoiceProvider');
  return ctx;
};
