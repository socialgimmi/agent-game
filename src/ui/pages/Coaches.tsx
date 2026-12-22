import { useMemo, useState } from 'react';
import { coachAge, coachOvr, freeCoaches, STYLE_LABEL, teamCoach } from '../../engine/coach/coach';
import { coachRenewalAsk, coachTerms, hireCoach, renewCoach, sackCoach, severanceOf } from '../../engine/coach/market';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import type { Coach } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { CoachAttributes, COACH_ATTRIBUTE_HELP, CoachCell, CoachOvr, coachFullName } from '../components/CoachBits';
import { TeamLink } from '../components/Links';
import { Card, Modal, PageHead, Tabs } from '../components/Page';
import { SortableTable, type Column } from '../components/SortableTable';
import { directorLabel, money, seasonLabel } from '../format';

type View = 'free' | 'employed';

async function act(fn: Parameters<ReturnType<typeof useGameStore.getState>['mutate']>[0], ok: string): Promise<boolean> {
  const { mutate, notify } = useGameStore.getState();
  try {
    await mutate(fn);
    notify(ok);
    return true;
  } catch (e) {
    notify(e instanceof Error ? e.message : String(e), 'err');
    return false;
  }
}

/** Hiring a coach: contract length, salary, compensation and severance. */
function HireModal({ coach, onClose }: { coach: Coach; onClose: () => void }) {
  const game = useGame();
  const userId = game.meta.userTeamId;
  const terms = coachTerms(game, coach.id, userId);
  const [years, setYears] = useState(2);
  const cost = terms.compensation + terms.severance;
  const cash = game.teams[userId].finances.cash;
  const hire = async () => {
    if (await act((g) => hireCoach(g, coach.id, userId, years), `${coachFullName(coach)} è il nuovo allenatore.`)) onClose();
  };
  return (
    <Modal title={`Ingaggia ${coachFullName(coach)}`} onClose={onClose}>
      {!terms.willing && <div className="notice warn">{terms.reason}</div>}
      <dl className="kv">
        <dt>Stipendio richiesto</dt>
        <dd>
          <b>{money(terms.salary)}</b> / anno
        </dd>
        {coach.teamId !== null && (
          <>
            <dt>Indennizzo a {game.teams[coach.teamId].name}</dt>
            <dd>{money(terms.compensation)}</dd>
          </>
        )}
        {terms.severance > 0 && (
          <>
            <dt>Buonuscita all’allenatore attuale</dt>
            <dd>{money(terms.severance)}</dd>
          </>
        )}
        <dt>Costo immediato</dt>
        <dd className={cost > cash ? 't-bad' : ''}>
          {money(cost)} (cassa {money(cash)})
        </dd>
        <dt>Durata</dt>
        <dd>
          <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Durata del contratto">
            {[1, 2, 3].map((y) => (
              <option key={y} value={y}>
                {y} {y === 1 ? 'stagione' : 'stagioni'}
              </option>
            ))}
          </select>
        </dd>
      </dl>
      <p className="muted small">
        Come nel calcio reale: gli svincolati si possono ingaggiare in ogni momento; un allenatore sotto contratto lascia il suo club solo per uno
        più importante (a stagione in corso, molto più importante) e il suo club va indennizzato. L’allenatore esonerato riceve una buonuscita.
      </p>
      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button onClick={onClose}>Annulla</button>
        <button className="btn-primary" disabled={!terms.willing || cost > cash} onClick={() => void hire()} data-testid="confirm-hire">
          Ingaggia
        </button>
      </div>
    </Modal>
  );
}

function CurrentCoach() {
  const game = useGame();
  const userId = game.meta.userTeamId;
  const coach = teamCoach(game, userId);
  const [years, setYears] = useState(2);
  if (!coach) return null;
  const season = game.meta.season;
  const ask = coachRenewalAsk(game, userId);
  const severance = severanceOf(game, coach);
  const expiring = coach.contract.expiresSeason <= season;
  const over = game.meta.phase === 'seasonOver';
  const spell = coach.career.at(-1);
  return (
    <div className="grid grid-2">
      <Card title="Il tuo allenatore" action={<CoachOvr coach={coach} />}>
        <CoachCell game={game} coach={coach} size={52} sub={<span>{coachAge(coach, season)} anni · reputazione {coach.reputation}</span>} />
        <dl className="kv" style={{ marginTop: 12 }}>
          <dt>Stile</dt>
          <dd>{STYLE_LABEL[coach.style]}</dd>
          <dt>Moduli preferiti</dt>
          <dd>{coach.formations.join(', ')}</dd>
          <dt>Contratto</dt>
          <dd>
            {coach.interim ? 'Traghettatore fino a fine stagione' : `${money(coach.contract.salary)} / anno fino al ${seasonLabel(coach.contract.expiresSeason)}`}
            {expiring && !coach.interim && <span className="chip red" style={{ marginLeft: 8 }}>In scadenza</span>}
          </dd>
          {spell && spell.season === season && spell.played > 0 && (
            <>
              <dt>Questa stagione</dt>
              <dd>
                {spell.played} partite di campionato, {(spell.points / spell.played).toFixed(2).replace('.', ',')} punti a partita
              </dd>
            </>
          )}
        </dl>
        <div className="row" style={{ marginTop: 12, flexWrap: 'wrap' }}>
          <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Anni di rinnovo">
            {[1, 2, 3].map((y) => (
              <option key={y} value={y}>
                {y} {y === 1 ? 'stagione' : 'stagioni'}
              </option>
            ))}
          </select>
          <button className="btn-primary" disabled={over} onClick={() => void act((g) => renewCoach(g, userId, years), coach.interim ? 'Traghettatore confermato.' : 'Contratto rinnovato.')} data-testid="renew-coach">
            {coach.interim ? 'Conferma' : 'Rinnova'} a {money(ask)} / anno
          </button>
          {!coach.interim && (
            <button
              className="btn-danger"
              disabled={over}
              data-testid="sack-coach"
              onClick={() => confirm(`Esonerare ${coachFullName(coach)}? Buonuscita: ${money(severance)}.`) && void act((g) => sackCoach(g, userId), 'Allenatore esonerato: la squadra passa al traghettatore.')}
            >
              Esonera ({money(severance)})
            </button>
          )}
        </div>
      </Card>
      <Card title="Attributi">
        <CoachAttributes coach={coach} />
        <ul className="muted small" style={{ paddingLeft: 18, marginBottom: 0 }}>
          {Object.entries(COACH_ATTRIBUTE_HELP).map(([k, v]) => (
            <li key={k}>{v}</li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

export function CoachesPage() {
  const game = useGame();
  const userId = game.meta.userTeamId;
  const [view, setView] = useState<View>('free');
  const [league, setLeague] = useState('all');
  const [hire, setHire] = useState<Coach | null>(null);
  const user = game.teams[userId];
  const rows = useMemo(() => {
    if (view === 'free') return freeCoaches(game);
    return Object.values(game.coaches).filter(
      (c) => !c.retired && !c.interim && c.teamId !== null && c.teamId !== userId && (league === 'all' || game.teams[c.teamId].leagueId === league),
    );
  }, [game, view, league, userId]);
  const leagues = [...new Set(game.teams.map((t) => t.leagueId))];
  const terms = useMemo(() => new Map(rows.map((c) => [c.id, coachTerms(game, c.id, userId)])), [rows, game, userId]);
  const columns: Column<Coach>[] = [
    {
      key: 'name',
      label: 'Allenatore',
      sort: (c) => c.lastName,
      render: (c) => <CoachCell game={game} coach={c} sub={<span>{coachAge(c, game.meta.season)} anni</span>} />,
    },
    { key: 'ovr', label: 'Val', title: 'Valutazione complessiva', numeric: true, sort: (c) => coachOvr(c), render: (c) => <CoachOvr coach={c} /> },
    { key: 'rep', label: 'Rep', title: 'Reputazione', numeric: true, sort: (c) => c.reputation, render: (c) => c.reputation },
    { key: 'style', label: 'Stile', sort: (c) => c.style, render: (c) => STYLE_LABEL[c.style] },
    { key: 'form', label: 'Moduli', render: (c) => <span className="small">{c.formations.join(', ')}</span> },
    { key: 'tac', label: 'TAT', title: 'Tattica', numeric: true, sort: (c) => c.attrs.tactics, render: (c) => c.attrs.tactics },
    { key: 'you', label: 'GIO', title: 'Sviluppo giovani', numeric: true, sort: (c) => c.attrs.youth, render: (c) => c.attrs.youth },
    ...(view === 'employed'
      ? [{ key: 'team', label: 'Club', sort: (c: Coach) => game.teams[c.teamId!].name, render: (c: Coach) => <TeamLink team={game.teams[c.teamId!]} size={18} /> }]
      : []),
    {
      key: 'ask',
      label: 'Richiesta',
      numeric: true,
      sort: (c) => terms.get(c.id)!.salary,
      render: (c) => {
        const t = terms.get(c.id)!;
        return (
          <span title={t.willing ? '' : t.reason}>
            {money(t.salary)}
            {t.compensation > 0 && <div className="tiny muted">+ {money(t.compensation)} indennizzo</div>}
          </span>
        );
      },
    },
    {
      key: 'act',
      label: '',
      render: (c) => {
        const t = terms.get(c.id)!;
        return (
          <button className="btn-sm" disabled={!t.willing} title={t.reason} onClick={() => setHire(c)}>
            {t.willing ? 'Ingaggia' : 'Non disponibile'}
          </button>
        );
      },
    },
  ];
  return (
    <>
      <PageHead eyebrow={`${user.name} · ${directorLabel(game.meta.managerName)}`} title="Allenatori" />
      <CurrentCoach />
      <Card
        title="Mercato allenatori"
        flush
        action={
          <div className="row">
            {view === 'employed' && (
              <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato">
                <option value="all">Tutti i campionati</option>
                {leagues.map((l) => (
                  <option key={l} value={l}>
                    {LEAGUE_BY_ID[l]?.name ?? l}
                  </option>
                ))}
              </select>
            )}
            <Tabs
              value={view}
              onChange={setView}
              options={[
                { id: 'free', label: 'Svincolati' },
                { id: 'employed', label: 'Sotto contratto' },
              ]}
            />
          </div>
        }
      >
        <div className="table-wrap">
          <SortableTable rows={rows} columns={columns} rowKey={(c) => c.id} defaultSort={{ key: 'ovr', desc: true }} testId="coach-market" />
        </div>
      </Card>
      {hire && <HireModal coach={hire} onClose={() => setHire(null)} />}
    </>
  );
}
