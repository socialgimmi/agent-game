import { AlertTriangle, ArrowRight, Handshake, Info, Sprout } from 'lucide-react';
import { POSITION_LABEL } from '../../engine/positions';
import { clubPayroll, projectedRevenue } from '../../engine/finance/finance';
import { squadOf, youthOf } from '../../engine/league/game';
import { EURO_BY_ID, isEuroComp, STAGE_LABEL, teamEuroComp } from '../../engine/europe/europe';
import { teamCoach } from '../../engine/coach/coach';
import { cupRun, isCupComp, teamCup } from '../../engine/cup/cup';
import { nextRound, nextUserFixture, seasonFixtures } from '../../engine/league/round';
import { computeStandings } from '../../engine/league/standings';
import { seasonLeaders } from '../../engine/league/stats';
import { expiringPlayers } from '../../engine/market/contracts';
import { userInbox } from '../../engine/market/negotiation';
import { windowStatus } from '../../engine/market/window';
import { playerOvr } from '../../engine/ratings';
import { useGame } from '../../store/gameStore';
import { FormChips, Ovr } from '../components/Badges';
import { Crest } from '../components/Crest';
import { cupLabel, FixtureRow } from '../components/FixtureRow';
import { PlayerCell, TeamLink } from '../components/Links';
import { Card, Stat } from '../components/Page';
import { StandingsTable } from '../components/StandingsTable';
import { directorLabel, money, seasonLabel } from '../format';
import { competitionName, userCompetitionId } from '../leagues';
import { href } from '../router';

export function Dashboard() {
  const game = useGame();
  const user = game.meta.userTeamId;
  const team = game.teams[user];
  const season = game.meta.season;
  const comp = userCompetitionId(game);
  const table = computeStandings(game.teams, game.fixtures, comp, season);
  const pos = table.findIndex((r) => r.teamId === user);
  const row = table[pos];
  const mine = seasonFixtures(game).filter((f) => f.homeId === user || f.awayId === user);
  // Next match in any competition (league or European).
  const next = nextUserFixture(game);
  const last = mine.filter((f) => f.result !== null).slice(-5).reverse();
  const euroComp = teamEuroComp(game, user);
  const around = [pos - 2, pos - 1, pos, pos + 1, pos + 2].map((i) => Math.max(0, Math.min(table.length - 1, i))).filter((v, i, a) => a.indexOf(v) === i);
  const squad = squadOf(game, user);
  const unavailable = squad.filter((p) => p.injury || p.suspension > 0);
  const leaders = seasonLeaders(game, season, comp).filter((r) => r.teamId === user);
  const scorers = [...leaders].sort((a, b) => b.totals.goals - a.totals.goals).filter((r) => r.totals.goals > 0).slice(0, 5);
  const inbox = userInbox(game);
  const window = windowStatus(game);
  const expiring = expiringPlayers(game, user);
  const titles = game.history.filter((h) => h.awards.championId === user).length;
  const best = [...squad].sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 11);
  const avgOvr = best.length ? Math.round(best.reduce((s, p) => s + playerOvr(p), 0) / best.length) : 0;
  const academy = youthOf(game, user).sort((a, b) => b.potential - a.potential);
  const coach = teamCoach(game, user);
  const cupRunLabel = cupRun(game, user);
  const userCup = teamCup(game, user);

  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: team.colors[0], ['--h2' as string]: '#0b1220' }}>
        <Crest team={team} size={86} stars={titles} />
        <div>
          <div className="tiny" style={{ letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.8, fontWeight: 700 }}>
            {competitionName(comp)} · {seasonLabel(season)}
          </div>
          <h1>{team.name}</h1>
          <div className="hero-sub">
            {directorLabel(game.meta.managerName)}
            {coach && (
              <>
                {' '}· Allenatore <a href={href(`/allenatore/${coach.id}`)} style={{ color: '#fff', fontWeight: 700 }}>{coach.firstName} {coach.lastName}</a>
              </>
            )}
            {row && row.form.length > 0 && <FormChips form={row.form} />}
          </div>
        </div>
        <div className="hero-stats">
          <Stat label="Posizione" value={row && row.played > 0 ? `${pos + 1}°` : '–'} delta={row ? `${row.points} punti` : undefined} />
          <Stat label="Forza XI" value={avgOvr} />
          <Stat label="Cassa" value={money(team.finances.cash)} />
          {euroComp && <Stat label="Europa" value={<a href={href('/europa')}>{EURO_BY_ID[euroComp].short}</a>} />}
          {userCup && cupRunLabel && <Stat label={userCup.name} value={<a href={href('/coppe')} style={{ fontSize: 15 }}>{cupRunLabel}</a>} />}
        </div>
      </div>

      {game.meta.phase === 'seasonOver' && (
        <div className="notice ok" data-testid="phase-notice">
          <Info size={18} /> Il campionato è finito. Premi <b>Concludi la stagione</b> in alto per premi, crescita dei giocatori, vivaio e mercato estivo.
        </div>
      )}
      {game.meta.phase === 'offseason' && (
        <div className="notice" data-testid="phase-notice">
          <Info size={18} />
          <span>
            Pausa estiva: <a href={href('/contratti')}>{expiring.length} contratti da rinnovare</a> · <a href={href('/trattative')}>{inbox.length} offerte</a> ·{' '}
            <a href={href('/mercato')}>cerca giocatori</a> · <a href={href('/vivaio')}>vivaio</a>. Usa <b>Giorno di mercato</b> per far trattare le altre squadre, poi <b>Inizia</b> la stagione.
          </span>
        </div>
      )}
      {coach?.interim && (
        <div className="notice warn" data-testid="interim-notice">
          <AlertTriangle size={18} /> La squadra è affidata al traghettatore {coach.firstName} {coach.lastName}: <a href={href('/allenatori')}>scegli un nuovo allenatore</a>.
        </div>
      )}
      {coach && !coach.interim && coach.contract.expiresSeason < season && (
        <div className="notice warn">
          <AlertTriangle size={18} /> Il contratto dell’allenatore è scaduto: <a href={href('/allenatori')}>rinnovalo</a> prima dell’inizio della stagione.
        </div>
      )}

      <div className="grid grid-3">
        <Card title="Prossima partita">
          {next ? (
            <div className="stack" style={{ alignItems: 'center', gap: 10 }}>
              <span className="muted small">
                {isEuroComp(next.competitionId)
                  ? `${EURO_BY_ID[next.competitionId].name} · ${next.stage === 'lp' ? `giornata ${next.round}` : STAGE_LABEL[next.stage ?? 'lp']}${next.leg ? (next.leg === 1 ? ' (andata)' : ' (ritorno)') : ''}`
                  : isCupComp(next.competitionId)
                    ? cupLabel(game, next)
                    : `Giornata ${next.round}`}{' '}
                · {next.neutral ? 'campo neutro' : next.homeId === user ? 'in casa' : 'in trasferta'}
              </span>
              <div className="row" style={{ justifyContent: 'center', gap: 18 }}>
                <span className="stack" style={{ alignItems: 'center', gap: 6 }}>
                  <Crest team={game.teams[next.homeId]} size={52} />
                  <b className="small">{game.teams[next.homeId].abbrev}</b>
                </span>
                <span style={{ fontFamily: 'var(--display)', fontSize: 26, fontWeight: 700 }} className="muted">
                  VS
                </span>
                <span className="stack" style={{ alignItems: 'center', gap: 6 }}>
                  <Crest team={game.teams[next.awayId]} size={52} />
                  <b className="small">{game.teams[next.awayId].abbrev}</b>
                </span>
              </div>
              <a href={href('/formazione')} className="small">
                La formazione dell’allenatore <ArrowRight size={13} style={{ verticalAlign: -2 }} />
              </a>
            </div>
          ) : (
            <p className="muted">{nextRound(game) === null ? 'Nessuna partita in programma.' : ''}</p>
          )}
        </Card>
        <Card title="Classifica" action={<a href={href('/classifica')}>Completa</a>} flush>
          {table.length ? <StandingsTable game={game} table={table} only={around} compact competitionId={comp} /> : <p className="muted" style={{ padding: 16 }}>Il calendario sarà pronto all'inizio della stagione.</p>}
        </Card>
        <Card title="Mercato" action={<a href={href('/trattative')}>Trattative</a>}>
          <div className="stack" style={{ gap: 10 }}>
            <span className={`chip ${window.open ? 'green' : 'dim'}`} style={{ alignSelf: 'flex-start' }}>
              {window.open ? `Finestra ${window.name} aperta` : 'Finestra chiusa'} · {window.info}
            </span>
            {inbox.slice(0, 3).map((o) => {
              const p = game.players[o.playerId];
              if (!p) return null;
              return (
                <div key={o.id} className="row small">
                  <Handshake size={15} />
                  {o.proposal ? (
                    <span>
                      <b>{game.teams[o.sellerId].abbrev}</b> ti propone {p.lastName} per <b>{money(o.fee)}</b>
                    </span>
                  ) : (
                    <span>
                      <b>{game.teams[o.buyerId].abbrev}</b> offre <b>{money(o.fee)}</b> per {p.lastName}
                    </span>
                  )}
                </div>
              );
            })}
            {inbox.length === 0 && <span className="muted small">Nessuna offerta in attesa.</span>}
            {expiring.length > 0 && (
              <a href={href('/contratti')} className="small">
                {expiring.length} contratti in scadenza
              </a>
            )}
          </div>
        </Card>
        <Card title="Ultimi risultati" flush>
          {last.length === 0 ? (
            <p className="muted" style={{ padding: 16 }}>
              Ancora nessuna partita giocata.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="compact">
                <tbody>
                  {last.map((f) => (
                    <FixtureRow key={f.id} game={game} fixture={f} showRound />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
        <Card title="Marcatori">
          {scorers.length === 0 ? (
            <p className="muted small">Nessun gol ancora.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {scorers.map((r) => (
                <div key={r.player.id} className="row">
                  <PlayerCell game={game} player={r.player} size={30} sub={<span>{r.totals.appearances} presenze</span>} />
                  <span className="spacer" />
                  <b style={{ fontFamily: 'var(--display)', fontSize: 22 }}>{r.totals.goals}</b>
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Infermeria e squalifiche">
          {unavailable.length === 0 ? (
            <p className="muted small">Tutti disponibili.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {unavailable.map((p) => (
                <div key={p.id} className="row">
                  <PlayerCell game={game} player={p} size={30} sub={<span>{POSITION_LABEL[p.position]}</span>} />
                  <span className="spacer" />
                  {p.injury ? <span className="badge injury">{p.injury.type}, {p.injury.matchesRemaining}g</span> : <span className="badge susp">Squalificato {p.suspension}g</span>}
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Finanze" action={<a href={href('/finanze')}>Dettagli</a>}>
          <dl className="kv">
            <dt>Cassa</dt>
            <dd>{money(team.finances.cash)}</dd>
            <dt>Ricavi previsti / anno</dt>
            <dd>{money(projectedRevenue(team))}</dd>
            <dt>Monte ingaggi</dt>
            <dd>
              {money(clubPayroll(game, user))} / {money(team.finances.wageBudget)}
            </dd>
            <dt>Stadio</dt>
            <dd>{team.finances.stadiumCapacity.toLocaleString('it-IT')} posti</dd>
          </dl>
        </Card>
        <Card title="Gioielli del vivaio" action={<a href={href('/vivaio')}>Vivaio</a>}>
          {academy.length === 0 ? (
            <p className="muted small">Vivaio vuoto.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              {academy.slice(0, 4).map((p) => (
                <div key={p.id} className="row">
                  <PlayerCell game={game} player={p} size={30} sub={<span>{POSITION_LABEL[p.position]} · {season - p.birthYear} anni</span>} />
                  <span className="spacer" />
                  <Sprout size={14} className="muted" />
                  <Ovr value={playerOvr(p)} />
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card title="Il campionato">
          <div className="stack" style={{ gap: 8 }}>
            {table.slice(0, 3).map((r, i) => (
              <div key={r.teamId} className="row">
                <span className={`pos ${i === 0 ? 'top' : ''}`}>{i + 1}</span>
                <TeamLink team={game.teams[r.teamId]} />
                <span className="spacer" />
                <b>{r.points} pt</b>
              </div>
            ))}
            {(() => {
              const last = [...game.history].reverse().find((h) => h.competitionId === comp);
              return last ? <span className="muted small">Campione in carica: {game.teams[last.awards.championId].name}</span> : null;
            })()}
          </div>
        </Card>
      </div>
    </>
  );
}
