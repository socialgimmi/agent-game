import { ArrowRight, Info } from 'lucide-react';
import { AGENT, SCOUTING } from '../../engine/config';
import { agentLevel, agentName, clientCapacity, clientsOf, levelIndex, mandateOf, reputationLevel, seasonAccounts } from '../../engine/agent/agent';
import { weeklyCosts } from '../../engine/agent/agency';
import { suspensionObstacle } from '../../engine/agent/federation';
import { pendingOffers, renewalKind } from '../../engine/agent/offers';
import { absoluteWeek } from '../../engine/agent/time';
import { nextDay } from '../../engine/league/round';
import { windowStatus } from '../../engine/market/window';
import { useGame } from '../../store/gameStore';
import { AgentAvatar } from '../components/AgentAvatar';
import { LevelCell } from '../components/Badges';
import { EventCard } from '../components/People';
import { SeasonGoals } from '../components/Goals';
import { FixtureRow } from '../components/FixtureRow';
import { PlayerCell } from '../components/Links';
import { Card, Stat } from '../components/Page';
import { euro, fullName, LEVEL_LABEL, money, seasonLabel, signedMoney } from '../format';
import { clientTeams } from '../leagues';
import { href } from '../router';
import { MessageList } from './Inbox';

export function Dashboard() {
  const game = useGame();
  const a = game.agent;
  const { season, week } = game.meta;
  const clients = clientsOf(game);
  const offers = pendingOffers(game);
  const window = windowStatus(game);
  const accounts = seasonAccounts(game, season);
  const next = AGENT.levels[levelIndex(a) + 1];
  const clubs = clientTeams(game);
  const matches = game.fixtures.filter((f) => f.season === season && (clubs.has(f.homeId) || clubs.has(f.awayId)));
  const played = matches.filter((f) => f.result).sort((x, y) => y.day - x.day).slice(0, 6);
  const day = nextDay(game);
  const coming = matches.filter((f) => !f.result && day !== null && Math.floor(f.day) === Math.floor(day)).slice(0, 8);

  const suspended = suspensionObstacle(game);
  const heldBack = reputationLevel(a.reputation) > levelIndex(a);

  // What needs the agent's attention, most urgent first.
  const todo: { key: string; text: string; to: string }[] = [];
  if (offers.length) todo.push({ key: 'offers', text: offers.length === 1 ? 'Un’offerta aspetta la tua risposta' : `${offers.length} offerte aspettano la tua risposta`, to: '/trattative' });
  if (a.sponsorOffers.length) todo.push({ key: 'sponsor', text: a.sponsorOffers.length === 1 ? 'Uno sponsor aspetta una risposta' : `${a.sponsorOffers.length} sponsor aspettano una risposta`, to: '/sponsor' });
  for (const p of clients) {
    if (p.teamId === null) todo.push({ key: `free${p.id}`, text: `${fullName(p)} è senza squadra: proponilo ai club`, to: `/giocatore/${p.id}` });
    else if (renewalKind(game, p) && !offers.some((o) => o.playerId === p.id)) todo.push({ key: `contract${p.id}`, text: `Il contratto di ${fullName(p)} scade a giugno`, to: `/giocatore/${p.id}` });
    if (mandateOf(game, p.id)!.expiresSeason <= season && week > 26) todo.push({ key: `mandate${p.id}`, text: `Il tuo mandato con ${fullName(p)} scade a giugno`, to: `/giocatore/${p.id}` });
  }
  if (a.cash < 0) todo.unshift({ key: 'red', text: 'Il conto è in rosso: rischi il fallimento', to: '/finanze' });
  if (suspended) todo.unshift({ key: 'ban', text: suspended, to: '/agenzia' });
  if (heldBack) todo.push({ key: 'licence', text: 'Per salire di livello ti serve una licenza più alta', to: '/agenzia' });
  if (SCOUTING.tournament.weeks.includes(week) && a.lastTournament !== absoluteWeek(game)) todo.push({ key: 'cup', text: 'Questa settimana c’è un torneo giovanile', to: '/scouting' });
  if (clients.length < clientCapacity(a)) todo.push({ key: 'recruit', text: clients.length === 0 ? 'Trova il tuo primo assistito' : `Puoi seguire altri ${clientCapacity(a) - clients.length} giocatori`, to: '/talenti' });

  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: '#0b8f63', ['--h2' as string]: '#0b1220' }}>
        <AgentAvatar agent={a} season={season} size={86} />
        <div>
          <div className="tiny" style={{ letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.8, fontWeight: 700 }}>
            {LEVEL_LABEL[agentLevel(a).id]} · {seasonLabel(season)}
          </div>
          <h1>{agentName(a)}</h1>
          <div className="hero-sub">
            {heldBack ? `Reputazione ${Math.round(a.reputation)}: ti serve una licenza più alta per salire di livello` : next ? `Reputazione ${Math.round(a.reputation)}: a ${next.reputation} diventi ${LEVEL_LABEL[next.id].toLowerCase()}` : `Reputazione ${Math.round(a.reputation)}: sei al livello più alto`}
          </div>
        </div>
        <div className="hero-stats">
          <Stat label="Conto" value={money(a.cash)} />
          <Stat label="Assistiti" value={`${clients.length}/${clientCapacity(a)}`} />
          <Stat label="Giorni liberi" value={`${a.time}/${AGENT.daysPerWeek}`} />
        </div>
      </div>

      {clients.length === 0 && (
        <div className="notice" data-testid="first-steps">
          <Info size={18} />
          <span>
            Per iniziare: in <a href={href('/talenti')}>Cerca talenti</a> proponiti a un giocatore <b>senza squadra</b> o <b>in scadenza</b>. Quando firma il mandato, usa <b>Cerca club</b> o <b>Chiedi contratto</b> e avanza di una settimana: guadagni una commissione su ogni contratto che tratti tu.
          </span>
        </div>
      )}

      {a.events.length > 0 && (
        <div className="grid grid-2" style={{ marginBottom: 16 }}>
          {a.events.map((e) => (
            <EventCard key={e.id} event={e} />
          ))}
        </div>
      )}

      <div className="grid grid-3">
        <Card title="Da fare">
          <div className="stack" style={{ gap: 10 }} data-testid="todo">
            <span className={`chip ${window.open ? 'green' : 'dim'}`} style={{ alignSelf: 'flex-start' }}>
              {window.open ? 'Mercato aperto' : 'Mercato chiuso'} · {window.info.toLowerCase()}
            </span>
            {todo.slice(0, 7).map((t) => (
              <a key={t.key} href={href(t.to)} className="small">
                {t.text} <ArrowRight size={13} style={{ verticalAlign: -2 }} />
              </a>
            ))}
            {todo.length > 7 && <span className="muted small">e altre {todo.length - 7} cose</span>}
          </div>
        </Card>
        <Card title="I miei assistiti" action={<a href={href('/assistiti')}>Tutti</a>}>
          {clients.length === 0 ? (
            <p className="muted small">Ancora nessuno.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {clients.slice(0, 6).map((p) => (
                <div key={p.id} className="row">
                  <PlayerCell game={game} player={p} size={30} sub={<span>{p.teamId === null ? 'Senza squadra' : game.teams[p.teamId].name}</span>} />
                  <span className="spacer" />
                  <LevelCell game={game} p={p} />
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Conti della stagione" action={<a href={href('/finanze')}>Dettagli</a>}>
          <dl className="kv">
            <dt>Spese fisse a settimana</dt>
            <dd>{euro(weeklyCosts(a).total)}</dd>
            <dt>Entrate</dt>
            <dd>{euro(accounts.income)}</dd>
            <dt>Uscite</dt>
            <dd>{euro(accounts.expenses)}</dd>
            <dt>Risultato</dt>
            <dd className={accounts.income >= accounts.expenses ? 't-good' : 't-bad'}>{signedMoney(accounts.income - accounts.expenses)}</dd>
          </dl>
          <h2 style={{ margin: '14px 0 8px' }}>Obiettivi della stagione</h2>
          <SeasonGoals />
        </Card>
      </div>
      <div className="grid grid-2" style={{ marginTop: 16 }}>
        <Card title="Ultimi messaggi" action={<a href={href('/posta')}>Posta</a>} flush>
          {a.messages.length === 0 ? <div className="empty">Nessun messaggio.</div> : <MessageList messages={a.messages.slice(-5).reverse()} />}
        </Card>
        <Card title="Le partite dei tuoi assistiti" action={<a href={href('/calendario')}>Calendario</a>} flush>
          {played.length + coming.length === 0 ? (
            <div className="empty">{clubs.size === 0 ? 'Nessun assistito ha una squadra.' : 'Il campionato non è ancora iniziato.'}</div>
          ) : (
            <div className="table-wrap">
              <table className="compact">
                <tbody>
                  {[...coming, ...played].map((f) => (
                    <FixtureRow key={f.id} game={game} fixture={f} showRound />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
