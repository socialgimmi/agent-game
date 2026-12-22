import { useEffect, useState } from 'react';
import { lastSaveId, useGameStore } from '../store/gameStore';
import { Layout } from './components/Layout';
import { CoachesPage } from './pages/Coaches';
import { CoachPage } from './pages/CoachPage';
import { ContractsPage } from './pages/Contracts';
import { CupsPage } from './pages/Cups';
import { SeasonReviewPage } from './pages/SeasonReview';
import { Dashboard } from './pages/Dashboard';
import { EuropePage } from './pages/Europe';
import { FinancesPage } from './pages/Finances';
import { NationsPage } from './pages/Nations';
import { TrainingPage } from './pages/Training';
import { HistoryPage } from './pages/History';
import { Home } from './pages/Home';
import { MarketPage } from './pages/Market';
import { MatchView } from './pages/MatchView';
import { NegotiationsPage } from './pages/Negotiations';
import { NewsPage } from './pages/News';
import { PlayerPage } from './pages/PlayerPage';
import { RosterPage } from './pages/Roster';
import { Schedule } from './pages/Schedule';
import { Standings } from './pages/Standings';
import { StatsPage } from './pages/Stats';
import { TacticsPage } from './pages/Tactics';
import { TeamPage } from './pages/TeamPage';
import { YouthPage } from './pages/Youth';
import { useRoute } from './router';
import { useTheme } from './theme';

export function App() {
  const game = useGameStore((s) => s.game);
  const [restoring, setRestoring] = useState(() => lastSaveId() !== null);
  useTheme(); // applies the saved theme on every screen

  // Reopen the last game played in this browser.
  useEffect(() => {
    const id = lastSaveId();
    if (!id) return;
    void useGameStore
      .getState()
      .loadGame(id)
      .finally(() => setRestoring(false));
  }, []);

  if (restoring) return <main className="content">Caricamento della partita salvata…</main>;
  if (!game) return <Home />;
  return (
    <Layout>
      <Routes />
    </Layout>
  );
}

function Routes() {
  const [page, a, b] = useRoute();
  switch (page) {
    case undefined:
      return <Dashboard />;
    case 'classifica':
      return <Standings />;
    case 'calendario':
      return <Schedule />;
    case 'rosa':
      return <RosterPage />;
    case 'formazione':
      return <TacticsPage />;
    case 'statistiche':
      return <StatsPage />;
    case 'mercato':
      return <MarketPage />;
    case 'contratti':
      return <ContractsPage />;
    case 'trattative':
      return <NegotiationsPage />;
    case 'vivaio':
      return <YouthPage />;
    case 'finanze':
      return <FinancesPage />;
    case 'europa':
      return <EuropePage />;
    case 'nazionali':
      return <NationsPage />;
    case 'allenatori':
      return <CoachesPage />;
    case 'allenatore':
      return <CoachPage id={Number(a)} />;
    case 'coppe':
      return <CupsPage />;
    case 'riepilogo':
      return <SeasonReviewPage />;
    case 'allenamento':
      return <TrainingPage />;
    case 'notizie':
      return <NewsPage />;
    case 'storico':
      return <HistoryPage />;
    case 'squadra':
      return <TeamPage teamId={Number(a)} />;
    case 'giocatore':
      return <PlayerPage playerId={Number(a)} />;
    case 'partita':
      return <MatchView key={`${a}-${b}`} fixtureId={Number(a)} live={b === 'live'} />;
    default:
      return <p>Pagina non trovata.</p>;
  }
}
