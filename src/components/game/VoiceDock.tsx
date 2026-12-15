import { Mic, MicOff, PhoneOff } from 'lucide-react';
import { useGame } from '../../contexts/GameContext';
import { useVoice } from '../../contexts/VoiceContext';

// A small floating control, so voice is one tap away on a phone wherever you are in the room.
const VoiceDock = () => {
  const { state } = useGame();
  const { joined, muted, connecting, join, leave, toggleMute } = useVoice();
  if (!state) return null;

  const others = state.players.filter((p) => p.inVoice && p.id !== state.you).length;
  const pill = 'inline-flex items-center gap-1.5 rounded-full border-[3px] border-ink px-3 py-2 text-xs font-black uppercase shadow-pop-sm';

  return (
    <div className="fixed bottom-4 right-4 z-40 flex items-center gap-2" role="group" aria-label="Voice chat">
      {joined ? (
        <>
          <button onClick={toggleMute} className={`${pill} ${muted ? 'bg-coral' : 'bg-mint'}`} aria-pressed={muted}>
            {muted ? <MicOff size={16} /> : <Mic size={16} />}
            {muted ? 'Muted' : `Live · ${others + 1}`}
          </button>
          <button onClick={leave} className={`${pill} bg-white`} aria-label="Leave voice chat">
            <PhoneOff size={16} />
          </button>
        </>
      ) : (
        <button onClick={() => void join()} disabled={connecting} className={`${pill} bg-sun`}>
          <Mic size={16} />
          {connecting ? 'Connecting...' : others > 0 ? `Join voice · ${others}` : 'Join voice'}
        </button>
      )}
    </div>
  );
};

export default VoiceDock;
