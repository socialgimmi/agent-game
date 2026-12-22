import {
  BarChart3,
  Banknote,
  CalendarDays,
  ChevronsRight,
  ClipboardList,
  Copy,
  Download,
  Dumbbell,
  Eye,
  FastForward,
  Globe,
  Gauge,
  Handshake,
  History,
  Home,
  LayoutGrid,
  ListOrdered,
  LogOut,
  Medal,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  Play,
  ScrollText,
  ShieldCheck,
  ShoppingBag,
  Sprout,
  Sun,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { isCupComp } from '../../engine/cup/cup';
import { EURO_BY_ID, isEuroComp, teamEuroComp } from '../../engine/europe/europe';
import { CelebrationOverlay } from './Celebration';
import { nextDay, nextRound, nextUserFixture, totalRounds, userCompetition } from '../../engine/league/round';
import { expiringPlayers } from '../../engine/market/contracts';
import { userInbox } from '../../engine/market/negotiation';
import { windowStatus } from '../../engine/market/window';
import { advanceMarketDay, finishSeason, startSeason } from '../../engine/season/offseason';
import { useGame, useGameStore } from '../../store/gameStore';
import { downloadText, saveFileName } from '../download';
import { directorLabel, money, seasonLabel } from '../format';
import { href, navigate, useRoute } from '../router';
import { useTheme } from '../theme';
import { Crest } from './Crest';
import { Flag } from './Flag';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import { competitionName } from '../leagues';

interface NavItem {
  path: string;
  label: string;
  icon: ReactNode;
  count?: number;
}

export function Layout({ children }: { children: ReactNode }) {
  const game = useGame();
  const busy = useGameStore((s) => s.busy);
  const toast = useGameStore((s) => s.toast);
  const error = useGameStore((s) => s.error);
  const { playNextRound, playToEnd, playToMarket, closeGame, mutate, saveCopy, exportSave, notify } = useGameStore.getState();
  const [theme, setTheme] = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const route = useRoute();
  const team = game.teams[game.meta.userTeamId];
  const round = nextRound(game);
  const rounds = totalRounds(game);
  const day = nextDay(game);
  const upcoming = nextUserFixture(game);
  const euroComp = teamEuroComp(game, team.id);
  const playLabel = upcoming && (isEuroComp(upcoming.competitionId) || isCupComp(upcoming.competitionId)) ? 'Gioca coppa' : 'Gioca giornata';
  const phase = game.meta.phase;
  const window = windowStatus(game);
  const inbox = userInbox(game).length;
  const titles = game.history.filter((h) => h.awards.championId === team.id).length;

  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Squadra',
      items: [
        { path: '', label: 'Panoramica', icon: <Home size={18} /> },
        { path: 'rosa', label: 'Rosa', icon: <Users size={18} /> },
        { path: 'allenatori', label: 'Allenatore', icon: <ClipboardList size={18} /> },
        { path: 'formazione', label: 'Formazione', icon: <LayoutGrid size={18} /> },
        { path: 'allenamento', label: 'Allenamento', icon: <Dumbbell size={18} /> },
        { path: 'vivaio', label: 'Vivaio', icon: <Sprout size={18} /> },
      ],
    },
    {
      title: 'Campionato',
      items: [
        { path: 'classifica', label: 'Classifica', icon: <ListOrdered size={18} /> },
        { path: 'calendario', label: 'Calendario', icon: <CalendarDays size={18} /> },
        { path: 'statistiche', label: 'Statistiche', icon: <BarChart3 size={18} /> },
        { path: 'coppe', label: 'Coppe nazionali', icon: <ShieldCheck size={18} /> },
        { path: 'europa', label: 'Coppe europee', icon: <Trophy size={18} /> },
        { path: 'nazionali', label: 'Nazionali', icon: <Globe size={18} /> },
      ],
    },
    {
      title: 'Mercato',
      items: [
        { path: 'mercato', label: 'Cerca giocatori', icon: <ShoppingBag size={18} /> },
        { path: 'trattative', label: 'Trattative', icon: <Handshake size={18} />, count: inbox },
        { path: 'contratti', label: 'Contratti', icon: <ScrollText size={18} />, count: phase === 'offseason' ? expiringPlayers(game, team.id).length : 0 },
      ],
    },
    {
      title: 'Club',
      items: [
        { path: 'finanze', label: 'Finanze e stadio', icon: <Banknote size={18} /> },
        { path: 'notizie', label: 'Notizie', icon: <Newspaper size={18} /> },
        { path: 'riepilogo', label: 'Riepilogo stagione', icon: <Medal size={18} /> },
        { path: 'storico', label: 'Albo d’oro', icon: <History size={18} /> },
      ],
    },
  ];

  const watchMatch = async () => {
    // playNextRound returns the id of the user's match just played.
    const played = await playNextRound();
    if (played !== null) navigate(`/partita/${played}/live`);
  };
  const endSeason = async () => {
    await mutate((g) => finishSeason(g));
    navigate('/riepilogo');
  };
  const marketDay = async () => {
    const r = await mutate((g) => advanceMarketDay(g));
    notify(`Giorno di mercato: ${r.cpuDeals} affari tra le altre squadre, ${r.offersToUser} offerte per te, ${r.proposals} proposte.`);
  };
  const beginSeason = async () => {
    const leaving = expiringPlayers(game, team.id);
    if (leaving.length > 0 && !confirm(`${leaving.length} giocatori con il contratto scaduto lasceranno la squadra (vedi Contratti). Iniziare la stagione?`)) return;
    await mutate((g) => startSeason(g));
    navigate('/');
  };
  const doExport = async () => {
    const out = await exportSave();
    if (out) downloadText(saveFileName(out.name), out.json);
  };
  const copy = async () => {
    const name = prompt('Nome della copia del salvataggio:', `${game.meta.saveName} (copia)`);
    if (name) {
      await saveCopy(name);
      notify('Copia salvata in un nuovo slot.');
    }
  };
  const current = route[0] ?? '';

  return (
    <div className={`shell ${menuOpen ? 'menu-open' : ''}`} onClick={() => menuOpen && setMenuOpen(false)}>
      <aside className="sidebar" onClick={(e) => e.stopPropagation()}>
        <a className="brand" href={href('/')}>
          <span className="brand-mark">
            <Gauge size={20} color="#fff" />
          </span>
          <span className="brand-name">
            CALCIO<span>GM</span>
          </span>
        </a>
        <a className="club-card" href={href(`/squadra/${team.id}`)}>
          <Crest team={team} size={38} stars={titles} />
          <span>
            <span className="name">{team.name}</span>
            <br />
            <span className="sub">
              {directorLabel(game.meta.managerName)} · {seasonLabel(game.meta.season)}
            </span>
          </span>
        </a>
        {groups.map((g) => (
          <nav className="nav-group" key={g.title}>
            <span className="nav-title">{g.title}</span>
            {g.items.map((n) => (
              <a key={n.path} href={href(`/${n.path}`)} className={`nav-link ${current === n.path ? 'active' : ''}`} onClick={() => setMenuOpen(false)}>
                {n.icon}
                {n.label}
                {!!n.count && <span className="count">{n.count}</span>}
              </a>
            ))}
          </nav>
        ))}
        <div className="sidebar-foot">
          <div className="theme-row" role="group" aria-label="Tema">
            <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')} title="Tema chiaro" aria-label="Tema chiaro">
              <Sun size={15} />
            </button>
            <button className={theme === 'system' ? 'on' : ''} onClick={() => setTheme('system')} title="Tema di sistema" aria-label="Tema di sistema">
              <Monitor size={15} />
            </button>
            <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')} title="Tema scuro" aria-label="Tema scuro">
              <Moon size={15} />
            </button>
          </div>
          <button onClick={() => void copy()}>
            <Copy size={15} /> Salva copia
          </button>
          <button onClick={() => void doExport()}>
            <Download size={15} /> Esporta JSON
          </button>
          <button onClick={closeGame}>
            <LogOut size={15} /> Menu principale
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button className="menu-toggle icon-btn btn-ghost" onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }} aria-label="Menu">
            <Menu size={20} />
          </button>
          <span className="chip" title={competitionName(userCompetition(game))}>
            <Flag regionId={LEAGUE_BY_ID[team.leagueId]?.country ?? 'it'} size={16} /> {LEAGUE_BY_ID[team.leagueId]?.name}
            {team.group ? ` ${team.group}` : ''} · {phase === 'offseason' ? 'Pausa estiva' : round === null ? 'Campionato concluso' : `Giornata ${round}/${rounds}`}
          </span>
          {euroComp && phase !== 'offseason' && (
            <a className="chip" href={href('/europa')} title="Coppa europea della stagione">
              <Trophy size={14} /> {EURO_BY_ID[euroComp].short}
            </a>
          )}
          <span className={`chip ${window.open ? 'green' : 'dim'}`} title={window.info}>
            {window.open ? `Mercato ${window.name === 'estiva' ? 'estivo' : 'invernale'} aperto` : 'Mercato chiuso'}
          </span>
          <a className="chip" href={href('/finanze')} title="Cassa del club">
            <Banknote size={14} /> {money(team.finances.cash)}
          </a>
          {inbox > 0 && (
            <a className="chip gold" href={href('/trattative')}>
              <Handshake size={14} /> {inbox} {inbox === 1 ? 'offerta' : 'offerte'}
            </a>
          )}
          <span className="spacer" />
          {phase === 'regular' && (
            <>
              <button disabled={!!busy || upcoming === null} onClick={() => void watchMatch()} title="Gioca fino alla tua prossima partita e guardala">
                <Eye size={16} /> <span className="play-label">Guarda</span>
              </button>
              {!window.open && (
                <button disabled={!!busy || day === null} onClick={() => void playToMarket()} title="Simula fino all'apertura della prossima finestra di mercato" data-testid="to-market">
                  <FastForward size={16} /> <span className="play-label">Fino al mercato</span>
                </button>
              )}
              <button disabled={!!busy || day === null} onClick={() => void playToEnd()} title="Simula fino a fine stagione">
                <ChevronsRight size={16} /> <span className="play-label">Fine stagione</span>
              </button>
              <button className="btn-primary" disabled={!!busy || day === null} onClick={() => void playNextRound()} title="Gioca fino alla prossima partita della tua squadra (campionato o coppa)">
                <Play size={16} /> {playLabel}
              </button>
            </>
          )}
          {phase === 'seasonOver' && (
            <button className="btn-gold" disabled={!!busy} onClick={() => void endSeason()}>
              Concludi la stagione
            </button>
          )}
          {phase === 'offseason' && (
            <>
              <button disabled={!!busy} onClick={() => void marketDay()} title="Fa passare un giorno di mercato: le altre squadre trattano e arrivano nuove offerte">
                <ChevronsRight size={16} /> <span className="play-label">Giorno di mercato</span>
              </button>
              <button className="btn-primary" disabled={!!busy} onClick={() => void beginSeason()}>
                <Play size={16} /> Inizia {seasonLabel(game.meta.season)}
              </button>
            </>
          )}
        </header>
        {error && <div className="notice err" style={{ margin: '12px 24px 0' }}>{error}</div>}
        <main className="content">{children}</main>
      </div>
      {busy && (
        <div className="busy" role="status">
          {busy.label}
          {busy.progress !== undefined && (
            <div className="progress">
              <div style={{ width: `${Math.round(busy.progress * 100)}%` }} />
            </div>
          )}
        </div>
      )}
      <CelebrationOverlay />
      {toast && (
        <div className={`toast ${toast.kind === 'err' ? 'err' : ''}`} role="status" data-testid="toast">
          <span style={{ flex: 1 }}>{toast.text}</span>
          <button className="icon-btn btn-ghost" onClick={() => useGameStore.setState({ toast: null })} aria-label="Chiudi">
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
