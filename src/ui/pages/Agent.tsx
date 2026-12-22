import { Check } from 'lucide-react';
import { AGENT, SKILLS } from '../../engine/config';
import { courseCost, courseObstacle, takeCourse } from '../../engine/agent/agency';
import { agentLevel, agentName, clientCapacity, levelIndex, practiceNeeded, reputationIn } from '../../engine/agent/agent';
import { setTutorialHidden, tutorialStep } from '../../engine/agent/tutorial';
import { AGENT_SKILLS, type AgentSkillKey } from '../../engine/types';
import { useGame, useGameStore } from '../../store/gameStore';
import { act } from '../components/act';
import { AgentAvatar } from '../components/AgentAvatar';
import { Flag } from '../components/Flag';
import { Milestones, SeasonGoals } from '../components/Goals';
import { Card, Stat } from '../components/Page';
import { BACKGROUND_LABEL, euro, LEVEL_LABEL, ratingClass, regionName, SKILL_LABEL } from '../format';

const SKILL_HELP: Record<AgentSkillKey, string> = {
  negotiation: 'I club arrivano a cifre più alte e hanno più pazienza.',
  scouting: 'Le stime sui giocatori sono più precise.',
  charisma: 'I giocatori accettano e rinnovano il mandato più volentieri.',
  legal: 'Convince le famiglie dei minorenni e aiuta agli esami per la licenza.',
  marketing: 'Attira sponsor migliori, rende gli assistiti più popolari e riescono meglio le interviste.',
  network: 'Più club rispondono quando proponi un assistito.',
};

export function SkillBars({ skills, practice }: { skills: Record<AgentSkillKey, number>; practice?: Partial<Record<AgentSkillKey, number>> }) {
  return (
    <table className="compact" data-testid="skills">
      <tbody>
        {AGENT_SKILLS.map((k) => (
          <tr key={k}>
            <td>
              <b>{SKILL_LABEL[k]}</b>
              <div className="tiny muted" style={{ whiteSpace: 'normal' }}>{SKILL_HELP[k]}</div>
            </td>
            <td className="num" style={{ width: 62 }}>
              <b>{skills[k]}</b>
              {practice && skills[k] < 100 && <div className="tiny muted" title="Verso il prossimo punto">{Math.floor(((practice[k] ?? 0) / practiceNeeded(skills[k])) * 100)}%</div>}
            </td>
            <td style={{ width: '32%' }}>
              <span className="bar">
                <span className={ratingClass(skills[k] + 20)} style={{ width: `${skills[k]}%` }} />
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function AgentPage() {
  const game = useGame();
  const { mutate } = useGameStore.getState();
  const a = game.agent;
  const season = game.meta.season;
  const current = levelIndex(a);
  const countries = Object.entries(a.countryReputation).filter(([, v]) => v >= 0.5).sort((x, y) => y[1] - x[1]);
  return (
    <>
      <div className="hero" style={{ ['--h1' as string]: '#0b8f63', ['--h2' as string]: '#0b1220' }}>
        <AgentAvatar agent={a} season={season} size={110} />
        <div>
          <div className="tiny" style={{ letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.85, fontWeight: 700 }}>
            {LEVEL_LABEL[agentLevel(a).id]}
          </div>
          <h1>{agentName(a)}</h1>
          <div className="hero-sub">
            <Flag regionId={a.regionId} size={20} /> {regionName(a.regionId)} · {season - a.birthYear} anni · {a.city} · {BACKGROUND_LABEL[a.background]}
          </div>
        </div>
        <div className="hero-stats">
          <Stat label="Reputazione" value={Math.round(a.reputation)} />
          <Stat label="Contratti firmati" value={a.signed} />
          <Stat label="Conto" value={euro(a.cash)} />
        </div>
      </div>
      <div className="grid grid-2">
        <Card title="Abilità">
          <SkillBars skills={a.skills} practice={a.practice} />
          <p className="muted small">
            Le abilità crescono usandole: trattando, incontrando giocatori, osservando partite. Un corso dà {SKILLS.course.points} punti in {SKILLS.course.days} giorni, uno ogni {SKILLS.course.cooldownWeeks} settimane.
          </p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {AGENT_SKILLS.map((k) => {
              const obstacle = courseObstacle(game, k);
              return (
                <button key={k} className="btn-sm" disabled={!!obstacle} title={obstacle ?? 'Segui il corso'} onClick={() => void act((g) => takeCourse(g, k))} data-testid={`course-${k}`}>
                  {SKILL_LABEL[k]} · {euro(courseCost(a, k))}
                </button>
              );
            })}
          </div>
        </Card>
        <div className="stack">
          <Card title="Obiettivi della stagione">
            <SeasonGoals />
          </Card>
          <Card title="Traguardi di carriera">
            <Milestones />
          </Card>
          <Card title="Carriera" flush>
            <div className="table-wrap">
              <table className="compact" data-testid="levels">
                <thead>
                  <tr>
                    <th>Livello</th>
                    <th className="num">Reputazione</th>
                    <th className="num" title="Senza contare sede e collaboratori">Assistiti</th>
                    <th>Paesi</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {AGENT.levels.map((l, i) => (
                    <tr key={l.id} className={i === current ? 'user-row' : undefined}>
                      <td>
                        <b>{LEVEL_LABEL[l.id]}</b>
                        <div className="tiny muted">giocatori fino a livello {l.maxOvr}</div>
                      </td>
                      <td className="num">{l.reputation}</td>
                      <td className="num">{l.clients}</td>
                      <td style={{ whiteSpace: 'normal' }}>{l.abroad ? 'tutti, con licenza internazionale' : regionName(a.country)}</td>
                      <td>{i <= current && <Check size={16} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Guida">
            <p className="muted small">La guida delle prime settimane compare in cima a ogni pagina.</p>
            <button className="btn-sm" onClick={() => void mutate((g) => setTutorialHidden(g, tutorialStep(g) !== null))} data-testid="guide-toggle">
              {tutorialStep(game) ? 'Nascondi la guida' : 'Mostra la guida'}
            </button>
          </Card>
          <Card title="Reputazione per paese">
            <dl className="kv">
              {countries.map(([c]) => (
                <span key={c} style={{ display: 'contents' }}>
                  <dt>
                    <Flag regionId={c} size={16} /> {regionName(c)}
                  </dt>
                  <dd>{Math.round(reputationIn(a, c))}</dd>
                </span>
              ))}
            </dl>
            <p className="muted small">All’estero conta la reputazione che ti sei fatto lì: decide quali giocatori e club ti ascoltano. Cresce firmando contratti, di più se il club è importante. Ora puoi seguire {clientCapacity(a)} assistiti.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
