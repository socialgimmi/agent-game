import { Check } from 'lucide-react';
import { GOALS } from '../../engine/config';
import { goalValue } from '../../engine/agent/goals';
import type { MilestoneId, SeasonGoal } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { euro } from '../format';

const GOAL: Record<SeasonGoal['kind'], (n: number) => string> = {
  contratti: (n) => `Firma ${n} contratti`,
  assistiti: (n) => `Rappresenta ${n} giocatori`,
  incassi: (n) => `Incassa ${euro(n)}`,
  osservati: (n) => `Osserva giocatori dal vivo ${n} volte`,
  sponsor: (n) => `Firma ${n} contratti di sponsor`,
  reputazione: (n) => `Guadagna ${n} punti di reputazione`,
};
const MILESTONE: Record<MilestoneId, string> = {
  primoContratto: 'Firma il primo contratto',
  cinqueAssistiti: 'Rappresenta cinque giocatori',
  primoSponsor: 'Firma il primo sponsor per un assistito',
  battiRivale: 'Strappa un cliente a un procuratore rivale',
  licenzaNazionale: 'Ottieni la licenza nazionale',
  primoUfficio: 'Lascia casa e apri una sede',
  conto100k: 'Metti da parte 100.000 €',
  massimaSerie: 'Porta un assistito in una massima serie',
  nazionale: 'Un tuo assistito gioca in nazionale',
  internazionale: 'Diventa procuratore internazionale',
  conto1m: 'Metti da parte un milione',
  superAgente: 'Diventa super-agente',
};

export function SeasonGoals() {
  const game = useGame();
  return (
    <div className="stack" style={{ gap: 10 }} data-testid="goals">
      {game.agent.goals.map((g) => {
        const value = Math.min(g.target, goalValue(game, g));
        const show = (n: number) => (g.kind === 'incassi' ? euro(n) : String(n).replace('.', ','));
        return (
          <div key={g.kind}>
            <div className="row small" style={{ marginBottom: 4 }}>
              <span>{GOAL[g.kind](g.target)}</span>
              <span className="spacer" />
              {g.done ? <Check size={15} className="t-good" /> : <span className="muted nowrap">{show(value)}</span>}
            </div>
            <span className="bar">
              <span className="r-good" style={{ width: `${g.done ? 100 : (value / g.target) * 100}%` }} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function Milestones() {
  const { milestones } = useGame().agent;
  return (
    <ul className="stack small" style={{ gap: 6, margin: 0, padding: 0, listStyle: 'none' }} data-testid="milestones">
      {GOALS.milestones.map((m) => {
        const done = milestones.includes(m.id);
        return (
          <li key={m.id} className={`row ${done ? '' : 'muted'}`}>
            <span style={{ width: 16 }}>{done && <Check size={15} />}</span> {MILESTONE[m.id]}
          </li>
        );
      })}
    </ul>
  );
}
