import { Check } from 'lucide-react';
import { AGENT } from '../../engine/config';
import { agentLevel, agentName, levelIndex } from '../../engine/agent/agent';
import { AGENT_SKILLS, type AgentSkillKey } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { AgentAvatar } from '../components/AgentAvatar';
import { Flag } from '../components/Flag';
import { Card, Stat } from '../components/Page';
import { BACKGROUND_LABEL, euro, LEVEL_LABEL, ratingClass, regionName, SKILL_LABEL } from '../format';

const SKILL_HELP: Record<AgentSkillKey, string> = {
  negotiation: 'I club arrivano a cifre più alte e hanno più pazienza.',
  scouting: 'Le stime sui giocatori sono più precise.',
  charisma: 'I giocatori accettano e rinnovano il mandato più volentieri.',
  legal: 'Convince le famiglie dei minorenni.',
  marketing: 'Servirà con gli sponsor, non ancora presenti nel gioco.',
  network: 'Più club rispondono quando proponi un assistito.',
};

export function SkillBars({ skills }: { skills: Record<AgentSkillKey, number> }) {
  return (
    <table className="compact" data-testid="skills">
      <tbody>
        {AGENT_SKILLS.map((k) => (
          <tr key={k}>
            <td>
              <b>{SKILL_LABEL[k]}</b>
              <div className="tiny muted" style={{ whiteSpace: 'normal' }}>{SKILL_HELP[k]}</div>
            </td>
            <td className="num" style={{ width: 40 }}>
              <b>{skills[k]}</b>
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
          <SkillBars skills={a.skills} />
          <p className="muted small">Per ora le abilità restano quelle scelte all’inizio: la crescita arriverà in una prossima versione.</p>
        </Card>
        <div className="stack">
          <Card title="Carriera" flush>
            <div className="table-wrap">
              <table className="compact" data-testid="levels">
                <thead>
                  <tr>
                    <th>Livello</th>
                    <th className="num">Reputazione</th>
                    <th className="num">Assistiti</th>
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
                      <td>{l.abroad ? 'tutti' : regionName(a.country)}</td>
                      <td>{i <= current && <Check size={16} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <Card title="Reputazione per paese">
            <dl className="kv">
              {countries.map(([c, v]) => (
                <span key={c} style={{ display: 'contents' }}>
                  <dt>
                    <Flag regionId={c} size={16} /> {regionName(c)}
                  </dt>
                  <dd>{Math.round(v)}</dd>
                </span>
              ))}
            </dl>
            <p className="muted small">La reputazione cresce firmando contratti: conta di più se il club è importante rispetto al tuo livello.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
