import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { EUROPE } from '../../engine/config';
import { EURO_BY_ID, EURO_COMPS, euroFixtures, euroTies, leaguePhaseTable, STAGE_LABEL, teamEuroComp } from '../../engine/europe/europe';
import { topScorers } from '../../engine/league/stats';
import type { EuroStage, PlayoffRecord } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { Bracket } from '../components/Bracket';
import { FixtureRow } from '../components/FixtureRow';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Tabs } from '../components/Page';
import { StandingsTable } from '../components/StandingsTable';
import { money, seasonLabel } from '../format';

const ROUND_LABEL = (r: number): string => {
  if (r <= 8) return `Fase campionato · giornata ${r}`;
  const stages: [number, EuroStage][] = [
    [9, 'po'],
    [11, 'r16'],
    [13, 'qf'],
    [15, 'sf'],
  ];
  for (const [first, st] of stages) if (r === first || r === first + 1) return `${STAGE_LABEL[st]} · ${r === first ? 'andata' : 'ritorno'}`;
  return STAGE_LABEL.f;
};

const zones = (pos: number) => (pos <= 8 ? 'promotion' : pos <= 24 ? 'playoff' : 'relegation') as 'promotion' | 'playoff' | 'relegation';
const zoneLabels = { promotion: 'Agli ottavi di finale', playoff: 'Agli spareggi', relegation: 'Eliminata' };

export function EuropePage() {
  const game = useGame();
  const season = game.meta.season;
  const userComp = teamEuroComp(game, game.meta.userTeamId);
  const [comp, setComp] = useState<string>(() => userComp ?? 'ucl');
  const pastSeasons = [...new Set(game.europe.filter((e) => e.compId === comp).map((e) => e.season))].sort((a, b) => b - a);
  const running = game.competitions.some((c) => c.season === season && c.id === comp);
  const [viewSeason, setViewSeason] = useState<number | null>(null);
  const shownSeason = viewSeason ?? (running ? season : (pastSeasons[0] ?? season));
  const live = shownSeason === season && running;
  const archive = game.europe.find((e) => e.compId === comp && e.season === shownSeason);
  const table = live ? leaguePhaseTable(game, comp) : (archive?.table ?? []);
  const ties = live ? euroTies(game, comp) : (archive?.ties ?? []);
  const fixtures = live ? euroFixtures(game, comp) : [];
  const rounds = [...new Set(fixtures.map((f) => f.round))].sort((a, b) => a - b);
  const nextR = fixtures.filter((f) => !f.result).reduce((m, f) => Math.min(m, f.round), 99);
  const [round, setRound] = useState<number | null>(null);
  const shownRound = round ?? (rounds.includes(nextR) ? nextR : (rounds.at(-1) ?? 1));
  const def = EURO_BY_ID[comp];
  const prizes = EUROPE.prizes[comp];
  const scorers = live ? topScorers(game, season, comp, 10) : [];
  const record: PlayoffRecord = { name: def.name, leagueId: '', ties, winnerId: archive?.winnerId ?? -1, outcome: '' };
  const honours = game.europe.filter((e) => e.compId === comp).sort((a, b) => b.season - a.season);

  const pickComp = (id: string) => {
    setComp(id);
    setViewSeason(null);
    setRound(null);
  };

  return (
    <>
      <PageHead eyebrow={`Coppe europee · ${seasonLabel(shownSeason)}`} title={def.name}>
        <div className="toolbar" style={{ margin: 0 }}>
          {(pastSeasons.length > 0 || running) && (
            <select value={shownSeason} onChange={(e) => setViewSeason(Number(e.target.value))} aria-label="Stagione">
              {running && <option value={season}>{seasonLabel(season)} (in corso)</option>}
              {pastSeasons
                .filter((s) => s !== season || !running)
                .map((s) => (
                  <option key={s} value={s}>
                    {seasonLabel(s)}
                  </option>
                ))}
            </select>
          )}
        </div>
      </PageHead>
      <Tabs value={comp} options={EURO_COMPS.map((c) => ({ id: c.id, label: c.short + (c.id === userComp ? ' ★' : '') }))} onChange={pickComp} />

      {userComp === null && game.meta.phase !== 'offseason' && (
        <div className="card empty small">La tua squadra non partecipa a coppe europee in questa stagione: si qualificano i primi club di ogni campionato maggiore.</div>
      )}

      {!live && !archive ? (
        <div className="card empty">
          {game.meta.phase === 'offseason'
            ? 'Le coppe europee inizieranno con la nuova stagione: partecipano i club meglio piazzati nei campionati maggiori.'
            : 'Questa coppa non si gioca in questa stagione.'}
        </div>
      ) : (
        <div className="grid grid-2">
          <Card title="Fase campionato" flush>
            <p className="small muted" style={{ padding: '0 16px' }}>
              36 squadre, 8 partite contro avversari diversi. 1ª-8ª agli ottavi, 9ª-24ª agli spareggi, 25ª-36ª eliminate.
            </p>
            <StandingsTable game={game} table={table} zones={zones} zoneLabels={zoneLabels} />
          </Card>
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
            <Card title="Fase a eliminazione diretta">
              {ties.length === 0 ? <p className="muted small">Gli spareggi inizieranno al termine della fase campionato.</p> : <Bracket game={game} record={record} />}
            </Card>
            {live && fixtures.length > 0 && (
              <Card
                title="Partite"
                flush
                action={
                  <div className="row" style={{ gap: 4 }}>
                    <button className="icon-btn" disabled={shownRound <= rounds[0]} onClick={() => setRound(rounds[Math.max(0, rounds.indexOf(shownRound) - 1)])} aria-label="Turno precedente">
                      <ChevronLeft size={16} />
                    </button>
                    <select value={shownRound} onChange={(e) => setRound(Number(e.target.value))} aria-label="Turno">
                      {rounds.map((r) => (
                        <option key={r} value={r}>
                          {ROUND_LABEL(r)}
                        </option>
                      ))}
                    </select>
                    <button className="icon-btn" disabled={shownRound >= (rounds.at(-1) ?? 1)} onClick={() => setRound(rounds[Math.min(rounds.length - 1, rounds.indexOf(shownRound) + 1)])} aria-label="Turno successivo">
                      <ChevronRight size={16} />
                    </button>
                  </div>
                }
              >
                <div className="table-wrap">
                  <table data-testid="euro-fixtures">
                    <tbody>
                      {fixtures
                        .filter((f) => f.round === shownRound)
                        .map((f) => (
                          <FixtureRow key={f.id} game={game} fixture={f} />
                        ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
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
            <Card title="Premi UEFA (per club)">
              <dl className="kv">
                <dt>Partecipazione</dt>
                <dd>{money(prizes.start)}</dd>
                <dt>Vittoria / pareggio (fase campionato)</dt>
                <dd>
                  {money(prizes.win)} / {money(prizes.draw)}
                </dd>
                <dt>Spareggi · Ottavi · Quarti</dt>
                <dd>
                  {money(prizes.po)} · {money(prizes.r16)} · {money(prizes.qf)}
                </dd>
                <dt>Semifinale · Finale · Vittoria</dt>
                <dd>
                  {money(prizes.sf)} · {money(prizes.f)} · {money(prizes.champion)}
                </dd>
                <dt>Quota ranking (divisa per posizione)</dt>
                <dd>{money(prizes.rankPool)}</dd>
              </dl>
              <p className="small muted" style={{ marginTop: 8 }}>
                Le partite europee in casa portano incassi extra (biglietti a prezzo maggiorato, abbonamenti esclusi).
              </p>
            </Card>
          </div>
        </div>
      )}

      {honours.length > 0 && (
        <Card title="Albo d'oro" flush>
          <div className="table-wrap">
            <table>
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
                  <tr key={e.season} className={e.winnerId === game.meta.userTeamId ? 'user-row' : undefined}>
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
