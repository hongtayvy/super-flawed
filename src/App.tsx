import { BrowserRouter, Routes, Route } from 'react-router-dom';
import HomePage from './pages/HomePage';
import GameRoom from './pages/GameRoom';
import Lobby from './pages/Lobby';
import Rules from './pages/Rules';
import { GameProvider } from './contexts/GameContext';
import { VoiceProvider } from './contexts/VoiceContext';
import VoiceDock from './components/game/VoiceDock';
import Header from './components/layout/Header';
import { Toaster } from './components/ui/Toaster';

function App() {
  return (
    <BrowserRouter>
      <GameProvider>
        <VoiceProvider>
          <div className="min-h-screen bg-ice text-ink flex flex-col">
            <Header />
            <main className="flex-grow">
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/rules" element={<Rules />} />
                <Route path="/lobby" element={<Lobby />} />
                <Route path="/game/:gameId" element={<GameRoom />} />
              </Routes>
            </main>
            <footer className="py-3 text-center text-[11px] font-black uppercase tracking-widest text-muted">
              A Pongu Games production
            </footer>
            <VoiceDock />
            <Toaster />
          </div>
        </VoiceProvider>
      </GameProvider>
    </BrowserRouter>
  );
}

export default App;