import { Handshake } from 'lucide-react';
import { useState } from 'react';
import { RIVALS } from '../../engine/config';
import { closeRivals, hasPact, otherMandateEnding, pactChance, pactObstacle, proposePact, rivalById, rivalClients } from '../../engine/agent/rivals';
import { formatShare, isWithinReach } from '../../engine/agent/recruit';
import { ageOf } from '../../engine/ratings';
import type { Rival, RivalStyle } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { ApproachButton } from '../components/AgentActions';
import { LevelCell, levelOf, PosBadge, PotentialCell, potentialOf } from '../components/Badges';
import { Flag } from '../components/Flag';
import { PlayerCell, RivalLink, TeamLink } from '../components/Links';
import { Card, PageHead, Tabs } from '../components/Page';
import { positionOrder } from '../components/PositionFilter';
import { SortableTable } from '../components/SortableTable';
import { fullName, money, regionName, seasonLabel } from '../format';
import { href } from '../router';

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

function Relation({ rival }: { rival: Rival }) {
  const game = useGame();
  return hasPact(game, rival) ? <span className="chip green">tregua</span> : <span className={`chip ${relation(rival).cls}`}>{relation(rival).text}</span>;
}

function Country({ rival }: { rival: Rival }) {
  return <span className="nowrap">{rival.country ? <><Flag regionId={rival.country} size={14} /> {regionName(rival.country)}</> : 'Tutto il mondo'}</span>;
}

/** Profile of an agent: who he is, and every player he represents. */
export function RivalPage({ id }: { id: number }) {
  const game = useGame();
  const [query, setQuery] = useState('');
  const [reach, setReach] = useState(false);
  const rival = rivalById(game, id);
  if (!rival) return <p>Procuratore non trovato.</p>;
  const season = game.meta.season;
  const clients = rivalClients(game, id);
  const q = query.trim().toLowerCase();
  const rows = clients.filter((p) => (!q || fullName(p).toLowerCase().includes(q)) && (!reach || isWithinReach(game, p)));
  const obstacle = pactObstacle(game, rival);
  const style = STYLE[rival.style];
  const rank = game.agent.rivals.filter((r) => r.reputation > rival.reputation).length + 1;
  const total = clients.reduce((n, p) => n + p.value, 0);
  const age = clients.length === 0 ? 0 : clients.reduce((n, p) => n + ageOf(p, season), 0) / clients.length;
  const ending = clients.filter((p) => otherMandateEnding(game, p)).length;
  return (
    <>
      <PageHead eyebrow={<a href={href('/rivali')}>Procuratori</a>} title={rival.name} />
      <div className="grid grid-2" style={{ marginBottom: 16 }}>
        <Card title={rival.agency}>
          <dl className="kv" data-testid="rival-profile">
            <dt>Lavora in</dt>
            <dd>
              <Country rival={rival} />
            </dd>
            <dt>Reputazione</dt>
            <dd>
              {rival.reputation} ({rank}º su {game.agent.rivals.length})
            </dd>
            <dt>Clienti</dt>
            <dd>{clients.length}</dd>
            <dt>Valore dei clienti</dt>
            <dd>{money(total)}</dd>
            <dt>Età media</dt>
            <dd>{clients.length === 0 ? '–' : age.toFixed(1).replace('.', ',')}</dd>
            <dt>Mandati in scadenza</dt>
            <dd>{ending}</dd>
            <dt>Commissione abituale</dt>
            <dd>{formatShare(RIVALS.styles[rival.style].commission)}</dd>
          </dl>
        </Card>
        <Card title={`Stile: ${style.name.toLowerCase()}`}>
          <div className="stack" style={{ gap: 10 }}>
            <p style={{ margin: 0 }}>{style.help}</p>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <Relation rival={rival} />
              {closeRivals(game).includes(rival) && <span className="chip gold">concorrente diretto</span>}
            </div>
            <span className="small">
              Clienti che ti ha preso: <b>{rival.taken}</b> · che gli hai preso: <b>{rival.lost}</b>
            </span>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <button disabled={!!obstacle} onClick={() => void act((g) => proposePact(g, rival.id))} data-testid="pact">
                <Handshake size={14} /> Proponi una tregua
              </button>
              <span className="muted small">
                {obstacle ?? `Per un anno nessuno dei due cerca i clienti dell’altro. Accetta circa ${Math.round(pactChance(game, rival) * 20) * 5} volte su 100.`}
              </span>
            </div>
          </div>
        </Card>
      </div>
      <div className="toolbar">
        <input className="search" placeholder="Cerca tra i suoi clienti" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cerca" />
        <label className="row small">
          <input type="checkbox" checked={reach} onChange={(e) => setReach(e.target.checked)} /> Solo alla mia portata
        </label>
        <span className="muted small">{rows.length} giocatori</span>
      </div>
      <Card title="Giocatori rappresentati" flush>
        {rows.length === 0 ? (
          <div className="empty">{clients.length === 0 ? 'In questo momento non rappresenta nessuno.' : 'Nessun giocatore con questi filtri.'}</div>
        ) : (
          <SortableTable
            rows={rows}
            rowKey={(p) => p.id}
            testId="rival-clients"
            defaultSort={{ key: 'ovr', desc: true }}
            columns={[
              { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} /> },
              { key: 'age', label: 'Età', numeric: true, sort: (p) => ageOf(p, season), render: (p) => ageOf(p, season) },
              { key: 'role', label: 'Ruolo', sort: (p) => positionOrder(p), render: (p) => <PosBadge pos={p.position} /> },
              { key: 'ovr', label: 'Livello', title: 'Stima: più scouting, più precisione', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
              { key: 'pot', label: 'Potenziale', title: 'Stima: più scouting, più precisione', numeric: true, sort: (p) => potentialOf(game, p), render: (p) => <PotentialCell game={game} p={p} /> },
              { key: 'team', label: 'Squadra', sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name), render: (p) => (p.teamId === null ? <span className="badge">Senza squadra</span> : <TeamLink team={game.teams[p.teamId]} size={18} />) },
              { key: 'value', label: 'Valore', numeric: true, sort: (p) => p.value, render: (p) => money(p.value) },
              { key: 'exp', label: 'Contratto', sort: (p) => (p.teamId === null ? 0 : p.contract.expiresSeason), render: (p) => (p.teamId === null ? '–' : seasonLabel(p.contract.expiresSeason)) },
              { key: 'mandate', label: 'Mandato', sort: (p) => Number(otherMandateEnding(game, p)), render: (p) => <span className={`small nowrap ${otherMandateEnding(game, p) ? 't-good' : 'muted'}`}>{otherMandateEnding(game, p) ? 'in scadenza' : 'in corso'}</span> },
              { key: 'act', label: '', render: (p) => (isWithinReach(game, p) ? <ApproachButton player={p} small /> : <span className="muted small nowrap">fuori portata</span>) },
            ]}
          />
        )}
      </Card>
    </>
  );
}

type View = 'vicini' | 'tutti';

export function RivalsPage() {
  const game = useGame();
  const a = game.agent;
  const [view, setView] = useState<View>('vicini');
  const [country, setCountry] = useState('');
  const [style, setStyle] = useState('');
  const [query, setQuery] = useState('');
  const clients = new Map<number, { n: number; value: number }>();
  for (const p of Object.values(game.players)) {
    if (p.agentId == null || p.agentId <= 0 || p.retired) continue;
    const c = clients.get(p.agentId) ?? { n: 0, value: 0 };
    clients.set(p.agentId, { n: c.n + 1, value: c.value + p.value });
  }
  const close = closeRivals(game);
  const q = query.trim().toLowerCase();
  const rows = view === 'vicini' ? close : a.rivals.filter((r) => (!country || (country === 'mondo' ? r.country === null : r.country === country)) && (!style || r.style === style) && (!q || `${r.name} ${r.agency}`.toLowerCase().includes(q)));
  const countries = [...new Set(a.rivals.map((r) => r.country).filter((c): c is string => c !== null))].sort((x, y) => regionName(x).localeCompare(regionName(y)));
  const rank = a.rivals.filter((r) => r.reputation > a.reputation).length + 1;
  return (
    <>
      <PageHead eyebrow="Agenzia" title="Procuratori" />
      <p className="muted small">
        Con reputazione {Math.round(a.reputation)} sei {rank}º su {a.rivals.length + 1}. I <b>concorrenti diretti</b> hanno una reputazione vicina alla tua o ce l’hanno con te: sono loro a cercare i tuoi assistiti, quando si fidano poco. Puoi fare lo stesso con i clienti di tutti: se il mandato è in scadenza è permesso, altrimenti rischi una sanzione e paghi un indennizzo.
      </p>
      <div className="toolbar">
        <Tabs<View>
          value={view}
          onChange={setView}
          options={[
            { id: 'vicini', label: `Concorrenti diretti (${close.length})` },
            { id: 'tutti', label: `Tutti (${a.rivals.length})` },
          ]}
        />
      </div>
      {view === 'tutti' && (
        <div className="toolbar">
          <select value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Paese">
            <option value="">Tutti i paesi</option>
            <option value="mondo">Lavorano ovunque</option>
            {countries.map((c) => (
              <option key={c} value={c}>
                {regionName(c)}
              </option>
            ))}
          </select>
          <select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Stile">
            <option value="">Tutti gli stili</option>
            {(Object.keys(STYLE) as RivalStyle[]).map((k) => (
              <option key={k} value={k}>
                {STYLE[k].name}
              </option>
            ))}
          </select>
          <input className="search" placeholder="Cerca procuratore o agenzia" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cerca" />
          <span className="muted small">{rows.length} procuratori</span>
        </div>
      )}
      <div className="card flush">
        {rows.length === 0 ? (
          <div className="empty">Nessun procuratore con questi filtri.</div>
        ) : (
          <SortableTable
            rows={rows}
            rowKey={(r) => r.id}
            testId="rivals"
            defaultSort={{ key: 'rep', desc: true }}
            columns={[
              { key: 'name', label: 'Procuratore', sort: (r) => r.name.slice(r.name.indexOf(' ') + 1), render: (r) => <RivalLink rival={r} /> },
              { key: 'country', label: 'Lavora in', sort: (r) => (r.country ? regionName(r.country) : ''), render: (r) => <Country rival={r} /> },
              { key: 'style', label: 'Stile', sort: (r) => STYLE[r.style].name, render: (r) => <span title={STYLE[r.style].help}>{STYLE[r.style].name}</span> },
              { key: 'rep', label: 'Reputazione', numeric: true, sort: (r) => r.reputation, render: (r) => r.reputation },
              { key: 'n', label: 'Clienti', numeric: true, sort: (r) => clients.get(r.id)?.n ?? 0, render: (r) => clients.get(r.id)?.n ?? 0 },
              { key: 'value', label: 'Valore clienti', numeric: true, sort: (r) => clients.get(r.id)?.value ?? 0, render: (r) => money(clients.get(r.id)?.value ?? 0) },
              { key: 'taken', label: 'Presi / persi', title: 'Clienti che ti ha preso / che gli hai preso', numeric: true, sort: (r) => r.taken + r.lost, render: (r) => `${r.taken} / ${r.lost}` },
              { key: 'rel', label: 'Rapporto', sort: (r) => r.relation, render: (r) => <Relation rival={r} /> },
            ]}
          />
        )}
      </div>
    </>
  );
}
