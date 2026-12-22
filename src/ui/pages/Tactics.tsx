import { AlertTriangle, ClipboardList } from 'lucide-react';
import { useMemo } from 'react';
import { isAvailable, positionRating, slotRating } from '../../engine/ai/lineup';
import { chooseStyle, coachPlan, STYLE_LABEL, styleFit, teamCoach } from '../../engine/coach/coach';
import { LINEUP } from '../../engine/config';
import { FORMATIONS } from '../../engine/formations';
import { squadOf } from '../../engine/league/game';
import { POSITION_LABEL, POSITION_NAME, positionFit } from '../../engine/positions';
import { computeOvr, playerOvr } from '../../engine/ratings';
import { familiarity } from '../../engine/training/training';
import { COACH_STYLES, type Player } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { FitnessBar, Ovr, PosBadge, StatusBadges } from '../components/Badges';
import { CoachCell, CoachOvr } from '../components/CoachBits';
import { Face } from '../components/Face';
import { PlayerCell } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { Pitch } from '../components/Pitch';
import { ratingClass, shortName } from '../format';
import { navigate } from '../router';

const TIRED = 75;

/**
 * The coach's team: formation, starting XI, bench and style for the next
 * match. The user (sporting director) cannot change them: only the coach.
 */
export function TacticsPage() {
  const game = useGame();
  const team = game.teams[game.meta.userTeamId];
  const coach = teamCoach(game, team.id);
  const tactics = useMemo(() => coachPlan(game, team.id), [game, team.id]);
  const squad = squadOf(game, team.id);
  const byId = new Map(squad.map((p) => [p.id, p]));
  const slots = FORMATIONS[tactics.formation];

  const lineupIds = new Set(tactics.lineup.filter((id): id is number => id !== null));
  const benchIds = tactics.bench.filter((id) => byId.has(id) && !lineupIds.has(id));
  const reserves = squad.filter((p) => !lineupIds.has(p.id) && !benchIds.includes(p.id)).sort((a, b) => playerOvr(b) - playerOvr(a));
  const starters = tactics.lineup.map((id) => (id === null ? undefined : byId.get(id)));
  const startersList = starters.filter((p): p is Player => !!p);
  const lineupRating = tactics.lineup.reduce<number>((s, id, i) => {
    const p = id === null ? undefined : byId.get(id);
    return s + (p ? slotRating(p, slots[i].pos) : 0);
  }, 0);
  const tired = startersList.filter((p) => isAvailable(p) && p.fitness < TIRED);
  const style = tactics.style ?? chooseStyle(coach, startersList);
  const adaptedStyle = !!coach && style !== coach.style;
  const adaptedFormation = !!coach && !coach.formations.includes(tactics.formation);

  const playerRow = (p: Player) => (
    <tr key={p.id} className={!isAvailable(p) ? 'unavailable' : ''}>
      <td>
        <PlayerCell game={game} player={p} size={28} short sub={<PosBadge pos={p.position} alt={p.altPositions} />} />
      </td>
      <td className="num">
        <Ovr value={playerOvr(p)} />
      </td>
      <td>
        <FitnessBar value={p.fitness} />
      </td>
      <td>
        <span className="row">
          <StatusBadges p={p} />
        </span>
      </td>
    </tr>
  );

  return (
    <>
      <PageHead eyebrow={team.name} title="Formazione">
        <button onClick={() => navigate('/allenatori')}>
          <ClipboardList size={15} /> Gestisci l’allenatore
        </button>
      </PageHead>
      <div className="notice" data-testid="coach-notice">
        Come direttore sportivo non scegli la formazione: modulo, titolari e stile di gioco li decide l’allenatore
        {coach ? ` ${coach.firstName} ${coach.lastName}` : ''} prima di ogni partita, in base ai suoi principi e alle caratteristiche della rosa.
      </div>
      <div className="toolbar">
        <span className="chip" data-testid="coach-formation">
          Modulo {tactics.formation}
        </span>
        <span className="chip">Stile: {STYLE_LABEL[style]}</span>
        <span className="chip">Affiatamento {Math.round(familiarity(team, tactics.formation))}%</span>
        <span className="chip">Forza titolari {Math.round(lineupRating / 11)}</span>
        {adaptedStyle && (
          <span className="chip gold" title="Il suo stile preferito non si adatta a questa rosa: ne usa un altro">
            Stile adattato alla rosa
          </span>
        )}
        {adaptedFormation && (
          <span className="chip gold" title="I suoi moduli preferiti non si adattano a questa rosa">
            Modulo adattato alla rosa
          </span>
        )}
      </div>
      {tired.length > 0 && (
        <div className="notice warn" data-testid="tired-warning">
          <AlertTriangle size={18} /> Titolari stanchi (sotto il {TIRED}%): {tired.map(shortName).join(', ')}.
        </div>
      )}
      <div className="tactics-layout">
        <Pitch
          formation={tactics.formation}
          renderSlot={(i) => {
            const p = starters[i];
            if (!p) return <span className="slot-empty">vuoto</span>;
            const pos = slots[i].pos;
            const fit = positionFit(p, pos);
            const off = fit < 1;
            const r = Math.round(slotRating(p, pos));
            const title = off
              ? `${POSITION_NAME[p.position]} schierato come ${POSITION_NAME[pos].toLowerCase()}: ${computeOvr(p.attrs, pos)} × ${fit.toFixed(2)} = ${Math.round(positionRating(p, pos))}`
              : `${POSITION_NAME[pos]}: ${r}`;
            return (
              <>
                <Face player={p} season={game.meta.season} colors={team.colors} size={36} />
                <span className="slot-name">{p.lastName}</span>
                <span className={`slot-rating ${fit < 0.9 ? 'off-role' : ''}`} title={title}>
                  {r}
                  {off ? ` · ${POSITION_LABEL[p.position]}` : ''}
                </span>
              </>
            );
          }}
        />
        <div className="stack">
          {coach && (
            <Card title="Allenatore" action={<CoachOvr coach={coach} />}>
              <CoachCell game={game} coach={coach} sub={coach.interim ? 'Traghettatore' : `Stile ${STYLE_LABEL[coach.style].toLowerCase()}`} />
              <dl className="kv" style={{ marginTop: 10 }}>
                <dt>Moduli preferiti</dt>
                <dd>{coach.formations.map((f) => `${f} (${Math.round(familiarity(team, f))}%)`).join(', ')}</dd>
                <dt>Adattabilità</dt>
                <dd>{coach.attrs.adaptability}</dd>
              </dl>
            </Card>
          )}
          <Card title="Lettura della rosa">
            <p className="muted small" style={{ marginTop: 0 }}>
              Quanto i titolari si adattano a ogni stile di gioco. Più la rosa è adatta, più lo stile rende; un allenatore adattabile cambia stile
              se il suo non funziona.
            </p>
            <table className="compact" data-testid="style-fit">
              <tbody>
                {COACH_STYLES.map((s) => {
                  const v = Math.round(styleFit(s, startersList) * 100);
                  return (
                    <tr key={s}>
                      <td className={s === style ? '' : 'muted'}>{s === style ? <b>{STYLE_LABEL[s]}</b> : STYLE_LABEL[s]}</td>
                      <td className="num" style={{ width: 40 }}>
                        {v}
                      </td>
                      <td style={{ width: '50%' }}>
                        <span className="bar">
                          <span className={ratingClass(v)} style={{ width: `${v}%` }} />
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          <Card title={`Panchina (${benchIds.length}/${LINEUP.benchSize})`} flush>
            <div className="table-wrap">
              <table className="compact" data-testid="bench">
                <tbody>{benchIds.map((id) => playerRow(byId.get(id)!))}</tbody>
              </table>
            </div>
          </Card>
          <Card title="Altri giocatori" flush>
            <div className="table-wrap">
              <table className="compact" data-testid="reserves">
                <tbody>{reserves.map(playerRow)}</tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
