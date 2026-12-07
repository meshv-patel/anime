import { lazy, Suspense, useEffect } from 'react';
import { Route, Routes } from 'react-router-dom';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NightBackdrop } from './components/NightBackdrop';
import { RouteFallback } from './components/RouteFallback';
import { initGlobalButtonSound } from './lib/furinAudio';

const Landing = lazy(() => import('./pages/Landing'));
const Lobby = lazy(() => import('./pages/Lobby'));
const RoomPage = lazy(() => import('./pages/RoomPage'));

export default function App() {
  useEffect(() => {
    return initGlobalButtonSound();
  }, []);

  return (
    <ErrorBoundary>
      <NightBackdrop />
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/start" element={<Lobby />} />
          <Route path="/room/:roomId" element={<RoomPage />} />
          <Route path="*" element={<Landing />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
