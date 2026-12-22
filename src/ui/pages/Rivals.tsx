import { Handshake } from 'lucide-react';
import { useState } from 'react';
import { agentName } from '../../engine/agent/agent';
import { hasPact, otherMandateEnding, pactChance, pactObstacle, proposePact, rivalClients } from '../../engine/agent/rivals';
import { isWithinReach } from '../../engine/agent/recruit';
import { ageOf } from '../../engine/ratings';
import type { Rival, RivalStyle } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { ApproachButton } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge } from '../components/Badges';
import { Flag } from '../components/Flag';
import { PlayerCell, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { regionName } from '../format';

const STYLE: Record<RivalStyle, { name: string; help: string }> = {
  squalo: { name: 'Squalo', help: 'Cerca di continuo i clienti degli altri.' },
  paterno: { name: 'Paterno', help: 'I suoi clienti gli sono molto legati. Raramente cerca i tuoi.' },
  affarista: { name: 'Affarista', help: 'Conquista i giocatori con commissioni basse.' },
  mediatico: { name: 'Mediatico', help: 'Promette fama e sponsor.' },
  talenti: { name: 'Cacciatore di talenti', help: 'Punta solo sui giovani.' },
};

function relation(r: Rival): { text: string; cls: string } {
  if (r.relation >= 15) return { text: 'buoni rapporti', cls: 'green' };
  if (r.relation > -15) return { text: 'indifferente', cls: 'dim' };
  if (r.relation > -45) return { text: 'ti è ostile', cls: 'gold' };
  return { text: 'in guerra con te', cls: 'red' };
}

function RivalDetail({ rival }: { rival: Rival }) {
  const game = useGame();
  const clients = rivalClients(game, rival.id).sort((a, b) => Number(isWithinReach(game, b)) - Number(isWithinReach(game, a)) || levelOf(game, b) - levelOf(game, a));
  const obstacle = pactObstacle(game, rival);
  return (
    <Card title={rival.name} flush>
      <div className="stack" style={{ gap: 10, padding: '0 18px 14px' }} data-testid="rival-detail">
        <span>
          <b>{STYLE[rival.style].name}.</b> {STYLE[rival.style].help}
        </span>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <button disabled={!!obstacle} title={obstacle ?? 'Un giorno per incontrarlo'} onClick={() => void act((g) => proposePact(g, rival.id))} data-testid="pact">
            <Handshake size={14} /> Proponi una tregua
          </button>
          <span className="muted small">
            {obstacle ?? `Per un anno nessuno dei due cerca i clienti dell’altro. Accetta circa ${Math.round(pactChance(game, rival) * 20) * 5} volte su 100.`}
          </span>
        </div>
      </div>
      <div className="table-wrap" style={{ maxHeight: 460, overflowY: 'auto' }}>
        <table className="compact">
          <tbody>
            {clients.map((p) => (
              <tr key={p.id}>
                <td>
                  <PlayerCell game={game} player={p} sub={<span>{ageOf(p, game.meta.season)} anni</span>} />
                </td>
                <td>
                  <PosBadge pos={p.position} />
                </td>
                <td>
                  <LevelCell game={game} p={p} />
                </td>
                <td>{p.teamId === null ? <span className="badge">Senza squadra</span> : <TeamLink team={game.teams[p.teamId]} size={16} />}</td>
                <td className={`small ${otherMandateEnding(game, p) ? 't-good' : 'muted'}`}>{otherMandateEnding(game, p) ? 'mandato in scadenza' : 'mandato in corso'}</td>
                <td className="num">{isWithinReach(game, p) ? <ApproachButton player={p} small /> : <span className="muted small">fuori portata</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function RivalsPage() {
  const game = useGame();
  const a = game.agent;
  const [open, setOpen] = useState<number | null>(null);
  const counts = new Map<number, number>();
  for (const p of Object.values(game.players)) if (p.agentId != null && p.agentId > 0 && !p.retired) counts.set(p.agentId, (counts.get(p.agentId) ?? 0) + 1);
  const rows: ({ me: true; reputation: number } | (Rival & { me?: false }))[] = [{ me: true as const, reputation: a.reputation }, ...a.rivals].sort((x, y) => y.reputation - x.reputation);
  const selected = a.rivals.find((r) => r.id === open);
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Procuratori rivali" />
      <p className="muted small">
        Cercano i tuoi assistiti quando si fidano poco di te, soprattutto nell’ultima stagione di mandato. Puoi fare lo stesso con i loro: quando il mandato è in scadenza è permesso, altrimenti rischi una sanzione e paghi un indennizzo.
      </p>
      <Card title="Classifica per reputazione" flush>
        <div className="table-wrap">
          <table className="compact" data-testid="rivals">
            <thead>
              <tr>
                <th className="num">#</th>
                <th>Procuratore</th>
                <th>Lavora in</th>
                <th>Stile</th>
                <th className="num">Reputazione</th>
                <th className="num">Clienti</th>
                <th className="num" title="Clienti che ti ha preso / che gli hai preso">
                  Presi / persi
                </th>
                <th>Rapporto</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) =>
                r.me ? (
                  <tr key="me" className="user-row">
                    <td className="num">{i + 1}</td>
                    <td>
                      <b>{agentName(a)}</b>
                    </td>
                    <td>
                      <Flag regionId={a.country} size={14} /> {regionName(a.country)}
                    </td>
                    <td />
                    <td className="num">{Math.round(r.reputation)}</td>
                    <td className="num">{a.mandates.length}</td>
                    <td />
                    <td />
                    <td />
                  </tr>
                ) : (
                  <tr key={r.id}>
                    <td className="num">{i + 1}</td>
                    <td>
                      <b>{r.name}</b>
                    </td>
                    <td className="nowrap">{r.country ? <><Flag regionId={r.country} size={14} /> {regionName(r.country)}</> : 'tutto il mondo'}</td>
                    <td title={STYLE[r.style].help}>{STYLE[r.style].name}</td>
                    <td className="num">{r.reputation}</td>
                    <td className="num">{counts.get(r.id) ?? 0}</td>
                    <td className="num">
                      {r.taken} / {r.lost}
                    </td>
                    <td>{hasPact(game, r) ? <span className="chip green">tregua</span> : <span className={`chip ${relation(r).cls}`}>{relation(r).text}</span>}</td>
                    <td className="num">
                      <button className="btn-sm" onClick={() => setOpen(open === r.id ? null : r.id)} data-testid="rival-open">
                        {open === r.id ? 'Chiudi' : 'Vedi i clienti'}
                      </button>
                    </td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {selected && (
        <div style={{ marginTop: 16 }}>
          <RivalDetail rival={selected} />
        </div>
      )}
    </>
  );
}
