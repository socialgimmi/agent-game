import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { CUP } from '../../engine/config';
import { cupCountries, cupFixtures, cupId, cupName, cupRoundName, cupRounds, cupRun, cupTies, teamCup } from '../../engine/cup/cup';
import { LEAGUE_BY_ID, LEAGUES } from '../../engine/leagues/leagues';
import { leagueEcon } from '../../engine/leagues/economy';
import { topScorers } from '../../engine/league/stats';
import type { PlayoffRecord } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { Bracket } from '../components/Bracket';
import { Flag } from '../components/Flag';
import { FixtureRow } from '../components/FixtureRow';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { money, regionName, seasonLabel } from '../format';

/** National cups: draw, rounds, results and roll of honour of each country. */
export function CupsPage() {
  const game = useGame();
  const season = game.meta.season;
  const userId = game.meta.userTeamId;
  const countries = cupCountries(game);
  const userCountry = LEAGUE_BY_ID[game.teams[userId].leagueId]?.country ?? countries[0];
  const [country, setCountry] = useState(userCountry);
  const id = cupId(country);
  const comp = game.competitions.find((c) => c.id === id && c.season === season) ?? null;
  const pastSeasons = (game.cups ?? []).filter((c) => c.compId === id).map((c) => c.season).sort((a, b) => b - a);
  const [viewSeason, setViewSeason] = useState<number | null>(null);
  const shownSeason = viewSeason ?? (comp ? season : (pastSeasons[0] ?? season));
  const live = comp !== null && shownSeason === season;
  const archive = (game.cups ?? []).find((c) => c.compId === id && c.season === shownSeason);
  const ties = live ? cupTies(game, comp) : (archive?.ties ?? []);
  const rounds = live ? cupRounds(comp) : 0;
  const fixtures = live ? cupFixtures(game, id, season) : [];
  const roundIds = [...new Set(fixtures.map((f) => f.cupRound ?? 0))].sort((a, b) => a - b);
  const nextR = fixtures.filter((f) => !f.result).reduce((m, f) => Math.min(m, f.cupRound ?? 0), 99);
  const [round, setRound] = useState<number | null>(null);
  const shownRound = round !== null && roundIds.includes(round) ? round : roundIds.includes(nextR) ? nextR : (roundIds.at(-1) ?? 0);
  // The bracket shows the last four rounds (round of 16 onwards); earlier rounds are in the match list.
  const lateRounds = new Set(live ? Array.from({ length: Math.min(4, rounds) }, (_, i) => cupRoundName(rounds, rounds - 1 - i)) : ['Ottavi di finale', 'Quarti di finale', 'Semifinali', 'Finale']);
  const record: PlayoffRecord = { name: cupName(country), leagueId: '', ties: ties.filter((t) => lateRounds.has(t.round)), winnerId: archive?.winnerId ?? -1, outcome: '' };
  const honours = (game.cups ?? []).filter((c) => c.compId === id).sort((a, b) => b.season - a.season);
  const scorers = live ? topScorers(game, season, id, 8) : [];
  const userCup = teamCup(game, userId);
  const userRun = userCup ? cupRun(game, userId) : null;
  const econ = leagueEcon(LEAGUES.find((l) => l.country === country && l.level === 1)?.id);

  const pick = (c: string) => {
    setCountry(c);
    setViewSeason(null);
    setRound(null);
  };

  return (
    <>
      <PageHead eyebrow={`Coppe nazionali · ${seasonLabel(shownSeason)}`} title={cupName(country)}>
        <div className="toolbar" style={{ margin: 0 }}>
          <select value={country} onChange={(e) => pick(e.target.value)} aria-label="Paese" data-testid="cup-country">
            {countries.map((c) => (
              <option key={c} value={c}>
                {cupName(c)} ({regionName(c)})
              </option>
            ))}
          </select>
          {(pastSeasons.length > 0 || comp) && (
            <select value={shownSeason} onChange={(e) => setViewSeason(Number(e.target.value))} aria-label="Stagione">
              {comp && <option value={season}>{seasonLabel(season)} (in corso)</option>}
              {pastSeasons
                .filter((s) => s !== season || !comp)
                .map((s) => (
                  <option key={s} value={s}>
                    {seasonLabel(s)}
                  </option>
                ))}
            </select>
          )}
        </div>
      </PageHead>
      {userCup && userCup.id === id && userRun && (
        <div className="notice" data-testid="user-cup-run">
          <Flag regionId={country} size={18} /> La tua squadra nella {userCup.name}: <b>{userRun}</b>
        </div>
      )}
      {!live && !archive ? (
        <div className="card empty">
          {game.meta.phase === 'offseason'
            ? 'Il sorteggio della coppa si farà all’inizio della nuova stagione.'
            : 'La coppa partirà dalla prossima stagione.'}
        </div>
      ) : (
        <div className="grid grid-2">
          <div className="stack">
            {archive && (
              <Card title="Vincitrice">
                <div className="row" style={{ gap: 12 }}>
                  <TeamLink team={game.teams[archive.winnerId]} size={36} />
                  <span className="muted small">in finale contro</span>
                  <TeamLink team={game.teams[archive.runnerUpId]} size={22} />
                </div>
                {archive.topScorer && game.players[archive.topScorer.playerId] && (
                  <p className="small" style={{ marginTop: 8 }}>
                    Capocannoniere: <PlayerLink player={game.players[archive.topScorer.playerId]} /> ({archive.topScorer.goals} gol)
                  </p>
                )}
              </Card>
            )}
            <Card title="Tabellone (dagli ottavi)">
              {record.ties.length === 0 ? <p className="muted small">Il tabellone si completa man mano che si giocano i primi turni.</p> : <Bracket game={game} record={record} />}
            </Card>
            {live && fixtures.length > 0 && (
              <Card
                title="Partite"
                flush
                action={
                  <div className="row" style={{ gap: 4 }}>
                    <button className="icon-btn" disabled={shownRound <= roundIds[0]} onClick={() => setRound(roundIds[Math.max(0, roundIds.indexOf(shownRound) - 1)])} aria-label="Turno precedente">
                      <ChevronLeft size={16} />
                    </button>
                    <select value={shownRound} onChange={(e) => setRound(Number(e.target.value))} aria-label="Turno">
                      {roundIds.map((r) => (
                        <option key={r} value={r}>
                          {cupRoundName(rounds, r)}
                        </option>
                      ))}
                    </select>
                    <button className="icon-btn" disabled={shownRound >= (roundIds.at(-1) ?? 0)} onClick={() => setRound(roundIds[Math.min(roundIds.length - 1, roundIds.indexOf(shownRound) + 1)])} aria-label="Turno successivo">
                      <ChevronRight size={16} />
                    </button>
                  </div>
                }
              >
                <div className="table-wrap">
                  <table data-testid="cup-fixtures">
                    <tbody>
                      {fixtures
                        .filter((f) => (f.cupRound ?? 0) === shownRound)
                        .sort((a, b) => a.day - b.day || (a.tie ?? 0) - (b.tie ?? 0))
                        .map((f) => (
                          <FixtureRow key={f.id} game={game} fixture={f} />
                        ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
          <div className="stack">
            <Card title="Formula">
              <p className="small" style={{ marginTop: 0 }}>
                {comp ? `${comp.teamIds.length} squadre` : 'Le squadre dei campionati del paese'}: le più forti entrano nei turni successivi. Partite secche
                (rigori in caso di parità){CUP.twoLeggedSemis.includes(country) ? ', semifinali di andata e ritorno' : ''}, finale in campo neutro.
                {CUP.lowerHosts.includes(country) ? ' Nelle partite secche gioca in casa la squadra di categoria inferiore.' : ''} La vincitrice si qualifica
                alla Coppa Europa.
              </p>
              <dl className="kv">
                <dt>Premio per turno superato</dt>
                <dd>
                  da {money((CUP.prizes.at(-1) ?? 0) * econ)} a {money(CUP.prizes[0] * econ)}
                </dd>
                <dt>Premio alla vincitrice</dt>
                <dd>{money(CUP.winnerPrize * econ)}</dd>
              </dl>
            </Card>
            {scorers.length > 0 && (
              <Card title="Marcatori" flush>
                <div className="table-wrap">
                  <table className="compact">
                    <tbody>
                      {scorers.map((r) => (
                        <tr key={r.player.id}>
                          <td>
                            <PlayerLink player={r.player} />
                          </td>
                          <td>
                            <TeamLink team={game.teams[r.teamId]} size={16} />
                          </td>
                          <td className="num">
                            <b>{r.totals.goals}</b>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </div>
      )}
      {honours.length > 0 && (
        <Card title="Albo d'oro" flush>
          <div className="table-wrap">
            <table data-testid="cup-honours">
              <thead>
                <tr>
                  <th>Stagione</th>
                  <th>Vincitrice</th>
                  <th>Finalista</th>
                  <th>Capocannoniere</th>
                </tr>
              </thead>
              <tbody>
                {honours.map((e) => (
                  <tr key={e.season} className={e.winnerId === userId ? 'user-row' : undefined}>
                    <td>{seasonLabel(e.season)}</td>
                    <td>
                      <TeamLink team={game.teams[e.winnerId]} size={18} />
                    </td>
                    <td>
                      <TeamLink team={game.teams[e.runnerUpId]} size={18} />
                    </td>
                    <td>
                      {e.topScorer && game.players[e.topScorer.playerId] ? (
                        <>
                          <PlayerLink player={game.players[e.topScorer.playerId]} /> ({e.topScorer.goals})
                        </>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
