import { useEffect, useState } from 'react';
import { lastSaveId, useGameStore } from '../store/gameStore';
import { Layout } from './components/Layout';
import { AccountsPage } from './pages/Accounts';
import { AgencyPage } from './pages/Agency';
import { AgentPage } from './pages/Agent';
import { CareerOverPage } from './pages/CareerOver';
import { ClientsPage } from './pages/Clients';
import { InboxPage } from './pages/Inbox';
import { OffersPage } from './pages/Offers';
import { ProspectsPage } from './pages/Prospects';
import { RelationsPage } from './pages/Relations';
import { RivalPage, RivalsPage } from './pages/Rivals';
import { SponsorsPage } from './pages/Sponsors';
import { ScoutingPage } from './pages/Scouting';
import { CoachesPage } from './pages/Coaches';
import { CoachPage } from './pages/CoachPage';
import { CupsPage } from './pages/Cups';
import { SeasonReviewPage } from './pages/SeasonReview';
import { Dashboard } from './pages/Dashboard';
import { EuropePage } from './pages/Europe';
import { NationsPage } from './pages/Nations';
import { HistoryPage } from './pages/History';
import { Home } from './pages/Home';
import { MatchView } from './pages/MatchView';
import { NewsPage } from './pages/News';
import { PlayerPage } from './pages/PlayerPage';
import { Schedule } from './pages/Schedule';
import { Standings } from './pages/Standings';
import { StatsPage } from './pages/Stats';
import { TeamPage } from './pages/TeamPage';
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

/** Pages that make no sense once the career is over. */
const AGENCY_PAGES = ['posta', 'assistiti', 'talenti', 'scouting', 'trattative', 'finanze', 'agenzia', 'sponsor', 'rivali', 'rapporti', 'profilo'];

function Routes() {
  const [page, a, b] = useRoute();
  const over = useGameStore((s) => s.game?.agent.over);
  if (over && (page === undefined || AGENCY_PAGES.includes(page))) return <CareerOverPage />;
  switch (page) {
    case undefined:
      return <Dashboard />;
    case 'posta':
      return <InboxPage />;
    case 'assistiti':
      return <ClientsPage />;
    case 'talenti':
      return <ProspectsPage />;
    case 'scouting':
      return <ScoutingPage />;
    case 'sponsor':
      return <SponsorsPage />;
    case 'rivali':
      return a ? <RivalPage key={a} id={Number(a)} /> : <RivalsPage />;
    case 'rapporti':
      return <RelationsPage />;
    case 'agenzia':
      return <AgencyPage />;
    case 'trattative':
      return <OffersPage />;
    case 'finanze':
      return <AccountsPage />;
    case 'profilo':
      return <AgentPage />;
    case 'classifica':
      return <Standings />;
    case 'calendario':
      return <Schedule />;
    case 'statistiche':
      return <StatsPage />;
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
