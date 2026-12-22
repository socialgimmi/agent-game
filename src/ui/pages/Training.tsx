import { Dumbbell } from 'lucide-react';
import { FINANCE, TEAM_TRAINING } from '../../engine/config';
import { FORMATION_IDS } from '../../engine/formations';
import { squadOf } from '../../engine/league/game';
import { ageOf, playerOvr } from '../../engine/ratings';
import { familiarity, setTeamTraining, teamTraining } from '../../engine/training/training';
import { TEAM_TRAINING_FOCUSES, TRAINING_INTENSITIES, type TeamTrainingFocus, type TrainingIntensity } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { FitnessBar, Ovr, PosBadge, StatusBadges } from '../components/Badges';
import { PlayerCell } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { ATTRIBUTE_LABEL } from '../format';

const INTENSITY_LABEL: Record<TrainingIntensity, string> = { bassa: 'Bassa', normale: 'Normale', alta: 'Alta' };
const INTENSITY_INFO: Record<TrainingIntensity, string> = {
  bassa: 'Più recupero tra le partite e meno infortuni, ma i giovani crescono più lentamente.',
  normale: 'Equilibrio tra crescita, condizione fisica e rischio infortuni.',
  alta: 'I giovani crescono più in fretta, ma la squadra recupera meno e si infortuna di più.',
};
const FOCUS_LABEL: Record<TeamTrainingFocus, string> = {
  bilanciato: 'Bilanciato',
  attacco: 'Fase offensiva',
  difesa: 'Fase difensiva',
  possesso: 'Possesso palla',
  fisico: 'Preparazione atletica',
  tattica: 'Tattica',
};
const FOCUS_INFO: Record<TeamTrainingFocus, string> = {
  bilanciato: 'Nessun effetto particolare.',
  attacco: 'Attacco più pericoloso, difesa un po’ meno attenta.',
  difesa: 'Reparto difensivo più solido, attacco un po’ meno incisivo.',
  possesso: 'Centrocampo più forte nel controllo del gioco.',
  fisico: 'I giocatori si stancano meno durante le partite.',
  tattica: 'L’affiatamento con il modulo cresce il doppio più in fretta.',
};

const pct = (x: number) => `${x >= 1 ? '+' : ''}${Math.round((x - 1) * 1000) / 10}%`;

export function TrainingPage() {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const userId = game.meta.userTeamId;
  const team = game.teams[userId];
  const plan = teamTraining(team);
  const focusFx = TEAM_TRAINING.focus[plan.focus];
  const squad = squadOf(game, userId).sort((a, b) => a.fitness - b.fitness);
  const young = squad.filter((p) => ageOf(p, game.meta.season) <= TEAM_TRAINING.growthMaxAge).length;
  const fams = FORMATION_IDS.map((f) => ({ f, v: familiarity(team, f) }))
    .filter((x) => x.v > TEAM_TRAINING.familiarityDefault || x.f === team.tactics.formation)
    .sort((a, b) => b.v - a.v);

  const save = async (t: { intensity?: TrainingIntensity; focus?: TeamTrainingFocus }) => {
    await mutate((g) => setTeamTraining(g, userId, t));
    notify('Programma di allenamento aggiornato.');
  };

  return (
    <>
      <PageHead eyebrow={team.name} title="Allenamento" />
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title={<span className="row"><Dumbbell size={18} /> Programma della prima squadra</span>}>
          <div className="stack" style={{ gap: 12 }}>
            <label className="field">
              Intensità
              <select value={plan.intensity} onChange={(e) => void save({ intensity: e.target.value as TrainingIntensity })} data-testid="training-intensity">
                {TRAINING_INTENSITIES.map((i) => (
                  <option key={i} value={i}>
                    {INTENSITY_LABEL[i]}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small">{INTENSITY_INFO[plan.intensity]}</span>
            <label className="field">
              Obiettivo
              <select value={plan.focus} onChange={(e) => void save({ focus: e.target.value as TeamTrainingFocus })} data-testid="training-focus">
                {TEAM_TRAINING_FOCUSES.map((f) => (
                  <option key={f} value={f}>
                    {FOCUS_LABEL[f]}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small">{FOCUS_INFO[plan.focus]}</span>
            <dl className="kv">
              <dt>Recupero a giornata</dt>
              <dd>
                {TEAM_TRAINING.recovery[plan.intensity] >= 0 ? '+' : ''}
                {TEAM_TRAINING.recovery[plan.intensity]} condizione (centro sportivo: +{Math.round(FINANCE.trainingRecoveryBonus * (team.finances.trainingLevel - 1) * 10) / 10})
              </dd>
              <dt>Rischio infortuni</dt>
              <dd>{pct(TEAM_TRAINING.injury[plan.intensity])}</dd>
              <dt>Crescita dei giovani (≤{TEAM_TRAINING.growthMaxAge} anni, {young} in rosa)</dt>
              <dd>{pct(1 + TEAM_TRAINING.growth[plan.intensity])}</dd>
              <dt>Attacco · centrocampo · difesa</dt>
              <dd>
                {pct(focusFx.attack)} · {pct(focusFx.midfield)} · {pct(focusFx.defense)}
              </dd>
              {TEAM_TRAINING.attrs[plan.focus].length > 0 && (
                <>
                  <dt>Attributi allenati</dt>
                  <dd>{TEAM_TRAINING.attrs[plan.focus].map((k) => ATTRIBUTE_LABEL[k]).join(', ')}</dd>
                </>
              )}
            </dl>
          </div>
        </Card>
        <Card title="Affiatamento con i moduli">
          <p className="muted small">
            Cresce partita dopo partita con il modulo usato e cala lentamente per gli altri. Un modulo poco provato rende la squadra fino al {Math.round(TEAM_TRAINING.familiarityPenalty * 100)}% meno efficace.
          </p>
          <div className="stack" style={{ gap: 8, marginTop: 8 }} data-testid="familiarity">
            {fams.map(({ f, v }) => (
              <div key={f} className="row" style={{ gap: 10 }}>
                <b style={{ width: 70 }}>{f}</b>
                <span className="fitness" style={{ flex: 1, maxWidth: 260 }} title={`${Math.round(v)}%`}>
                  <span style={{ width: `${v}%` }} className={v >= 85 ? 'ok' : v >= 70 ? 'mid' : 'low'} />
                </span>
                <span className="small">{Math.round(v)}%</span>
                {f === team.tactics.formation && <span className="badge green">In uso</span>}
              </div>
            ))}
          </div>
        </Card>
      </div>
      <Card title="Condizione della rosa" flush>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Giocatore</th>
                <th>Ruolo</th>
                <th className="num">OVR</th>
                <th className="num">Età</th>
                <th>Condizione</th>
                <th>Stato</th>
              </tr>
            </thead>
            <tbody>
              {squad.map((p) => (
                <tr key={p.id}>
                  <td>
                    <PlayerCell game={game} player={p} size={28} />
                  </td>
                  <td>
                    <PosBadge pos={p.position} />
                  </td>
                  <td className="num">
                    <Ovr value={playerOvr(p)} />
                  </td>
                  <td className="num">{ageOf(p, game.meta.season)}</td>
                  <td>
                    <FitnessBar value={p.fitness} />
                  </td>
                  <td>
                    <StatusBadges p={p} />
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
