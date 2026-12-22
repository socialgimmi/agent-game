import {
  BarChart3,
  Banknote,
  Building2,
  CalendarDays,
  ClipboardList,
  Clock,
  Copy,
  Download,
  Eye,
  FastForward,
  Globe,
  Gauge,
  Handshake,
  History,
  Home,
  ListOrdered,
  LogOut,
  Mail,
  Medal,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  Swords,
  Trophy,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { agentLevel, agentName } from '../../engine/agent/agent';
import { pendingOffers } from '../../engine/agent/offers';
import type { WeekReport } from '../../engine/agent/week';
import { AGENT, CALENDAR } from '../../engine/config';
import { windowStatus } from '../../engine/market/window';
import { useGame, useGameStore } from '../../store/gameStore';
import { downloadSave } from '../download';
import { LEVEL_LABEL, money, weekLabel } from '../format';
import { href, navigate, useRoute } from '../router';
import { useTheme } from '../theme';
import { AgentAvatar } from './AgentAvatar';
import { Guide } from './Guide';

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
  const { playWeek, playToEvent, closeGame, saveCopy, exportSave, notify } = useGameStore.getState();
  const [theme, setTheme] = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const route = useRoute();
  // The start page may have been scrolled down.
  useEffect(() => {
    scrollTo(0, 0);
  }, []);
  const agent = game.agent;
  const { season, week } = game.meta;
  const window = windowStatus(game);
  const offers = pendingOffers(game).length;
  const unread = agent.messages.filter((m) => !m.read).length;

  const groups: { title: string; items: NavItem[] }[] = [
    {
      title: 'Agenzia',
      items: [
        { path: '', label: 'Panoramica', icon: <Home size={18} /> },
        { path: 'posta', label: 'Posta', icon: <Mail size={18} />, count: unread },
        { path: 'assistiti', label: 'I miei assistiti', icon: <Users size={18} /> },
        { path: 'talenti', label: 'Cerca talenti', icon: <Search size={18} /> },
        { path: 'scouting', label: 'Scouting', icon: <Eye size={18} /> },
        { path: 'trattative', label: 'Trattative', icon: <Handshake size={18} />, count: offers },
        { path: 'sponsor', label: 'Sponsor e immagine', icon: <Sparkles size={18} />, count: agent.sponsorOffers.length },
        { path: 'rivali', label: 'Rivali', icon: <Swords size={18} /> },
        { path: 'finanze', label: 'Finanze', icon: <Banknote size={18} /> },
        { path: 'agenzia', label: 'La tua agenzia', icon: <Building2 size={18} /> },
        { path: 'profilo', label: 'Il tuo profilo', icon: <UserRound size={18} /> },
      ],
    },
    {
      title: 'Mondo',
      items: [
        { path: 'classifica', label: 'Classifiche', icon: <ListOrdered size={18} /> },
        { path: 'calendario', label: 'Calendario', icon: <CalendarDays size={18} /> },
        { path: 'statistiche', label: 'Statistiche', icon: <BarChart3 size={18} /> },
        { path: 'coppe', label: 'Coppe nazionali', icon: <ShieldCheck size={18} /> },
        { path: 'europa', label: 'Coppe europee', icon: <Trophy size={18} /> },
        { path: 'nazionali', label: 'Nazionali', icon: <Globe size={18} /> },
        { path: 'allenatori', label: 'Allenatori', icon: <ClipboardList size={18} /> },
        { path: 'notizie', label: 'Notizie', icon: <Newspaper size={18} /> },
        { path: 'riepilogo', label: 'Riepilogo stagione', icon: <Medal size={18} /> },
        { path: 'storico', label: 'Albo d’oro', icon: <History size={18} /> },
      ],
    },
  ];

  const go = async (play: () => Promise<WeekReport | null>) => {
    const r = await play();
    if (!r) return;
    if (r.seasonEnded) navigate('/riepilogo');
    if (r.messages > 0) notify(r.messages === 1 ? 'Hai un nuovo messaggio.' : `Hai ${r.messages} nuovi messaggi.`);
  };
  const doExport = async () => {
    const out = await exportSave();
    if (out) await downloadSave(out.name, out.json);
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
            CALCIO<span>AGENT</span>
          </span>
        </a>
        <a className="club-card" href={href('/profilo')}>
          <AgentAvatar agent={agent} season={season} size={38} />
          <span>
            <span className="name">{agentName(agent)}</span>
            <br />
            <span className="sub">
              {LEVEL_LABEL[agentLevel(agent).id]} · {agent.city}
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
            <Download size={15} /> Esporta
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
          <span className="chip" title={`Settimana ${week} di ${CALENDAR.weeksPerYear}`} data-testid="week">
            <CalendarDays size={14} /> Sett. {week} · {weekLabel(season, week)}
          </span>
          <span className={`chip ${window.open ? 'green' : 'dim'}`} title={window.info}>
            {window.open ? `Mercato ${window.name === 'estiva' ? 'estivo' : 'invernale'} aperto` : 'Mercato chiuso'}
          </span>
          <a className="chip" href={href('/finanze')} title="Il tuo conto" data-testid="cash">
            <Banknote size={14} /> {money(agent.cash)}
          </a>
          <span className={`chip ${agent.time === 0 ? 'dim' : ''}`} title="Giorni di lavoro rimasti questa settimana" data-testid="days">
            <Clock size={14} /> {agent.time}/{AGENT.daysPerWeek} giorni
          </span>
          {offers > 0 && (
            <a className="chip gold" href={href('/trattative')}>
              <Handshake size={14} /> {offers} {offers === 1 ? 'offerta' : 'offerte'}
            </a>
          )}
          <span className="spacer" />
          <button disabled={!!busy || !!agent.over} onClick={() => void go(playToEvent)} title="Avanza finché arriva un messaggio, si apre il mercato o finisce la stagione" data-testid="to-event">
            <FastForward size={16} /> <span className="play-label">Fino a una novità</span>
          </button>
          <button className="btn-primary" disabled={!!busy || !!agent.over} onClick={() => void go(playWeek)} title="Avanza di una settimana" data-testid="next-week">
            <Play size={16} /> Settimana successiva
          </button>
        </header>
        {error && <div className="notice err" style={{ margin: '12px 24px 0' }}>{error}</div>}
        <main className="content">
          <Guide />
          {children}
        </main>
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
