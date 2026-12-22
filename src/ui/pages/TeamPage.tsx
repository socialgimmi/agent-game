import { useState } from 'react';
import { href } from '../router';
import { clubPayroll } from '../../engine/finance/finance';
import { STYLE_LABEL, teamCoach } from '../../engine/coach/coach';
import { squadOf, youthOf } from '../../engine/league/game';
import { seasonFixtures } from '../../engine/league/round';
import { computeStandings } from '../../engine/league/standings';
import { windowStatus } from '../../engine/market/window';
import { playerOvr } from '../../engine/ratings';
import type { Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { FormChips, LevelDots } from '../components/Badges';
import { BidModal } from '../components/BidModal';
import { Crest } from '../components/Crest';
import { FixtureRow } from '../components/FixtureRow';
import { Card, Stat, Tabs } from '../components/Page';
import { RosterTable } from '../components/RosterTable';
import { money, seasonLabel } from '../format';
import { competitionName } from '../leagues';
import { teamCompetition } from '../../engine/league/game';

type Tab = 'rosa' | 'vivaio' | 'partite' | 'storia';

export function TeamPage({ teamId }: { teamId: number }) {
  const game = useGame();
  const [tab, setTab] = useState<Tab>('rosa');
  const [bidFor, setBidFor] = useState<Player | null>(null);
  const team = game.teams.find((t) => t.id === teamId);
  if (!team) return <p>Squadra non trovata.</p>;
  const isUser = team.id === game.meta.userTeamId;
  const coach = teamCoach(game, team.id);
  const comp = teamCompetition(team);
  const table = computeStandings(game.teams, game.fixtures, comp, game.meta.season);
  const pos = table.findIndex((r) => r.teamId === team.id);
  const row = table[pos];
  const squad = squadOf(game, team.id);
  const fixtures = seasonFixtures(game, comp).filter((f) => f.homeId === team.id || f.awayId === team.id);
  const titles = game.history.filter((h) => h.awards.championId === team.id).length;
  const best = [...squad].sort((a, b) => playerOvr(b) - playerOvr(a)).slice(0, 11);
  const avg = best.length ? Math.round(best.reduce((s, p) => s + playerOvr(p), 0) / best.length) : 0;
  const window = windowStatus(game);
  const history = game.history
    .map((h) => ({ season: h.season, comp: h.competitionId, pos: h.table.findIndex((r) => r.teamId === team.id) + 1, row: h.table.find((r) => r.teamId === team.id), up: h.promoted.includes(team.id), down: h.relegated.includes(team.id) }))
    .filter((h) => h.row)
    .reverse();

  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: team.colors[0], ['--h2' as string]: '#0b1220' }}>
        <Crest team={team} size={96} stars={titles} />
        <div>
          <div className="tiny" style={{ letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.8, fontWeight: 700 }}>
            {team.city} · {competitionName(comp)} {isUser ? '· La tua squadra' : ''}
          </div>
          <h1>{team.name}</h1>
          <div className="hero-sub">
            {coach && (
              <>
                Allenatore <a href={href(`/allenatore/${coach.id}`)} style={{ color: '#fff', fontWeight: 700 }}>{coach.firstName} {coach.lastName}</a>
                {coach.interim ? ' (traghettatore)' : ''} ·{' '}
              </>
            )}
            Modulo {team.tactics.formation}
            {team.tactics.style ? ` · ${STYLE_LABEL[team.tactics.style]}` : ''} · Stadio da {team.finances.stadiumCapacity.toLocaleString('it-IT')} posti
            {row && row.form.length > 0 && <FormChips form={row.form} />}
          </div>
        </div>
        <div className="hero-stats">
          <Stat label="Posizione" value={row && row.played ? `${pos + 1}°` : '–'} delta={row ? `${row.points} pt` : undefined} />
          <Stat label="Forza XI" value={avg} />
          <Stat label="Reputazione" value={team.reputation} />
          <Stat label="Titoli" value={titles} />
        </div>
      </div>
      <div className="toolbar">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { id: 'rosa', label: `Rosa (${squad.length})` },
            { id: 'vivaio', label: `Vivaio (${youthOf(game, team.id).length})` },
            { id: 'partite', label: 'Partite' },
            { id: 'storia', label: 'Storia e conti' },
          ]}
        />
      </div>
      {tab === 'rosa' && (
        <RosterTable
          game={game}
          players={squad}
          actions={
            isUser
              ? undefined
              : (p) => (
                  <button className="btn-sm btn-primary" disabled={!window.open || !!p.loan} onClick={() => setBidFor(p)}>
                    Offerta
                  </button>
                )
          }
        />
      )}
      {tab === 'vivaio' && (
        <>
          <p className="row muted small">
            Centro giovanile <LevelDots level={team.finances.youthLevel} />
          </p>
          <RosterTable game={game} players={youthOf(game, team.id)} testId="team-academy" />
        </>
      )}
      {tab === 'partite' && (
        <div className="card flush">
          <div className="table-wrap">
            <table>
              <tbody>
                {fixtures.map((f) => (
                  <FixtureRow key={f.id} game={game} fixture={f} showRound />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {tab === 'storia' && (
        <div className="grid grid-2">
          <Card title="Conti del club">
            <dl className="kv">
              <dt>Cassa</dt>
              <dd>{money(team.finances.cash)}</dd>
              <dt>Monte ingaggi</dt>
              <dd>
                {money(clubPayroll(game, team.id))} / {money(team.finances.wageBudget)}
              </dd>
              <dt>Tifosi</dt>
              <dd>{team.finances.fans.toLocaleString('it-IT')}</dd>
              <dt>Merchandising</dt>
              <dd>
                <LevelDots level={team.finances.merchLevel} />
              </dd>
            </dl>
          </Card>
          <Card title="Stagioni precedenti" flush>
            {history.length === 0 ? (
              <div className="empty">Nessuna stagione conclusa.</div>
            ) : (
              <table className="compact">
                <thead>
                  <tr>
                    <th>Stagione</th>
                    <th>Campionato</th>
                    <th className="num">Pos.</th>
                    <th className="num">Pt</th>
                    <th className="num">GF</th>
                    <th className="num">GS</th>
                  </tr>
                </thead>
                <tbody>
                  {history.map((h) => (
                    <tr key={h.season}>
                      <td>{seasonLabel(h.season)}</td>
                      <td>
                        {competitionName(h.comp)} {h.up && <span className="badge green">Promossa</span>} {h.down && <span className="badge injury">Retrocessa</span>}
                      </td>
                      <td className="num">{h.pos}°</td>
                      <td className="num">{h.row!.points}</td>
                      <td className="num">{h.row!.goalsFor}</td>
                      <td className="num">{h.row!.goalsAgainst}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </div>
      )}
      {bidFor && <BidModal player={bidFor} onClose={() => setBidFor(null)} />}
    </>
  );
}
