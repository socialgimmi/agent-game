import { useState } from 'react';
import { coachAge, coachOvr, STYLE_LABEL } from '../../engine/coach/coach';
import { coachTerms, hireCoach } from '../../engine/coach/market';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import { useGame, useGameStore } from '../../store/gameStore';
import { CoachAttributes, coachFaceOf, coachFullName } from '../components/CoachBits';
import { Face } from '../components/Face';
import { Flag } from '../components/Flag';
import { TeamLink } from '../components/Links';
import { Ovr } from '../components/Badges';
import { href } from '../router';
import { Card } from '../components/Page';
import { money, regionName, seasonLabel } from '../format';

export function CoachPage({ id }: { id: number }) {
  const game = useGame();
  const coach = game.coaches?.[id];
  const [years, setYears] = useState(2);
  if (!coach) return <div className="notice">Allenatore non trovato.</div>;
  const season = game.meta.season;
  const userId = game.meta.userTeamId;
  const team = coach.teamId !== null ? game.teams[coach.teamId] : null;
  const terms = coach.teamId !== userId && !coach.retired ? coachTerms(game, coach.id, userId) : null;
  const hire = async () => {
    const { mutate, notify } = useGameStore.getState();
    try {
      await mutate((g) => hireCoach(g, coach.id, userId, years));
      notify(`${coachFullName(coach)} è il nuovo allenatore.`);
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e), 'err');
    }
  };
  const career = [...coach.career].reverse();
  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: team ? team.colors[0] : '#334155', ['--h2' as string]: '#0b1220' }}>
        <Face player={coachFaceOf(coach)} season={season} colors={team?.colors} size={120} />
        <div>
          <div className="row tiny" style={{ letterSpacing: '0.1em', textTransform: 'uppercase', fontWeight: 700, opacity: 0.85 }}>
            {coach.interim ? 'Traghettatore' : 'Allenatore'} · {STYLE_LABEL[coach.style]}
          </div>
          <h1>{coachFullName(coach)}</h1>
          <div className="hero-sub">
            <Flag regionId={coach.regionId} size={20} /> {regionName(coach.regionId)} · {coachAge(coach, season)} anni ·{' '}
            {coach.retired ? 'Ritirato' : team ? <a href={href(`/squadra/${team.id}`)} style={{ color: '#fff', fontWeight: 700 }}>{team.name}</a> : 'Svincolato'}
          </div>
        </div>
        <div className="hero-stats">
          <div className="stat">
            <span className="label">Valutazione</span>
            <Ovr value={coachOvr(coach)} size="lg" />
          </div>
          <div className="stat">
            <span className="label">Reputazione</span>
            <span className="value">{coach.reputation}</span>
          </div>
          <div className="stat">
            <span className="label">Trofei</span>
            <span className="value">{coach.trophies.length}</span>
          </div>
        </div>
      </div>
      {terms && (
        <div className="toolbar">
          {terms.willing ? (
            <>
              <select value={years} onChange={(e) => setYears(Number(e.target.value))} aria-label="Durata del contratto">
                {[1, 2, 3].map((y) => (
                  <option key={y} value={y}>
                    {y} {y === 1 ? 'stagione' : 'stagioni'}
                  </option>
                ))}
              </select>
              <button
                className="btn-primary"
                onClick={() =>
                  confirm(
                    `Ingaggiare ${coachFullName(coach)} a ${money(terms.salary)} l'anno?` +
                      (terms.compensation ? ` Indennizzo: ${money(terms.compensation)}.` : '') +
                      (terms.severance ? ` Buonuscita all'allenatore attuale: ${money(terms.severance)}.` : ''),
                  ) && void hire()
                }
              >
                Ingaggia ({money(terms.salary)} / anno)
              </button>
            </>
          ) : (
            <span className="muted">{terms.reason}</span>
          )}
        </div>
      )}
      <div className="grid grid-3">
        <Card title="Attributi">
          <CoachAttributes coach={coach} />
        </Card>
        <Card title="Idee di gioco">
          <dl className="kv">
            <dt>Stile</dt>
            <dd>{STYLE_LABEL[coach.style]}</dd>
            <dt>Moduli preferiti</dt>
            <dd>{coach.formations.join(', ')}</dd>
            <dt>Contratto</dt>
            <dd>{coach.teamId !== null ? `${money(coach.contract.salary)} / anno fino al ${seasonLabel(coach.contract.expiresSeason)}` : '—'}</dd>
          </dl>
        </Card>
        <Card title="Trofei">
          {coach.trophies.length === 0 ? (
            <p className="muted">Nessun trofeo.</p>
          ) : (
            <ul style={{ paddingLeft: 18, margin: 0 }}>
              {[...coach.trophies].reverse().map((t, i) => (
                <li key={i}>
                  {t.name} {seasonLabel(t.season)} · {game.teams[t.teamId]?.name}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <Card title="Carriera" flush>
        <div className="table-wrap">
          <table data-testid="coach-career">
            <thead>
              <tr>
                <th>Stagione</th>
                <th>Club</th>
                <th>Campionato</th>
                <th className="num">Partite</th>
                <th className="num">Punti/partita</th>
                <th className="num">Posizione</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {career.map((s, i) => (
                <tr key={i}>
                  <td>{seasonLabel(s.season)}</td>
                  <td>{game.teams[s.teamId] && <TeamLink team={game.teams[s.teamId]} size={18} />}</td>
                  <td>{LEAGUE_BY_ID[s.leagueId]?.name ?? s.leagueId}</td>
                  <td className="num">{s.played}</td>
                  <td className="num">{s.played ? (s.points / s.played).toFixed(2).replace('.', ',') : '—'}</td>
                  <td className="num">{s.position ? `${s.position}°/${s.size}` : '—'}</td>
                  <td className="small muted">
                    {s.midSeason ? 'Subentrato · ' : ''}
                    {s.left === 'esonerato' ? 'Esonerato' : s.left === 'dimesso' ? 'Passato a un altro club' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
