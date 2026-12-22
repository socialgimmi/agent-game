import { Check, Pencil } from 'lucide-react';
import { useState } from 'react';
import { AGENT, FEDERATION, LICENCES, OFFICES, STAFF } from '../../engine/config';
import { clientCapacity, clientsOf, renameAgency, worksIn } from '../../engine/agent/agent';
import { assignScout, dismiss, examChance, examObstacle, hire, hireObstacle, moveOffice, officeObstacle, staffCandidates, takeExam, weeklyCosts } from '../../engine/agent/agency';
import { appeal, appealChance, appealObstacle, suspensionObstacle } from '../../engine/agent/federation';
import { hasOtherAgent } from '../../engine/agent/rivals';
import { ageOf } from '../../engine/ratings';
import { activeLeagues } from '../../engine/league/game';
import { STAFF_ROLES, type Player, type StaffRole } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { act } from '../components/act';
import { LevelCell, levelOf, PotentialCell, potentialOf } from '../components/Badges';
import { PlayerCell, PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { SortableTable } from '../components/SortableTable';
import { euro, LEVEL_LABEL, money, percent, ratingClass, regionName, weekLabel } from '../format';

const OFFICE: Record<(typeof OFFICES)[number]['id'], string> = { casa: 'Casa tua', condiviso: 'Scrivania condivisa', ufficio: 'Ufficio', sede: 'Sede in centro', palazzo: 'Palazzo dell’agenzia' };
const LICENCE: Record<(typeof LICENCES)[number]['id'], string> = { provvisoria: 'Provvisoria', nazionale: 'Nazionale', internazionale: 'Internazionale' };
const ROLE: Record<StaffRole, { name: string; help: string }> = {
  scout: { name: 'Osservatore', help: 'Ogni settimana osserva giocatori senza procuratore nel paese che scegli e ti segnala i migliori.' },
  avvocato: { name: 'Avvocato', help: 'Rafforza la tua competenza legale e un po’ le trattative.' },
  stampa: { name: 'Addetto stampa', help: 'Allarga la tua rete di contatti e aiuta quando scoppia uno scandalo.' },
  preparatore: { name: 'Preparatore', help: 'Accorcia gli infortuni e fa crescere di più i giovani.' },
  mental: { name: 'Mental coach', help: 'Tiene alto il morale e riduce i problemi personali.' },
  commercialista: { name: 'Commercialista', help: `Riduce le tasse: ${percent(STAFF.taxSaving * 10)} ogni 10 punti.` },
};

function SkillBadge({ value }: { value: number }) {
  return <span className={`ovr ${ratingClass(value + 20)}`}>{value}</span>;
}

function LicenceCard() {
  const game = useGame();
  const a = game.agent;
  const next = LICENCES[a.licence + 1];
  const obstacle = examObstacle(game);
  return (
    <Card title="Licenza della federazione">
      <div className="table-wrap">
        <table className="compact" data-testid="licences">
          <thead>
            <tr>
              <th>Licenza</th>
              <th>Fino al livello</th>
              <th>Dove</th>
              <th className="num">Minorenni</th>
              <th className="num">Costo annuo</th>
            </tr>
          </thead>
          <tbody>
            {LICENCES.map((l, i) => (
              <tr key={l.id} className={i === a.licence ? 'user-row' : undefined}>
                <td>
                  <b>{LICENCE[l.id]}</b> {i <= a.licence && <Check size={14} />}
                </td>
                <td>{LEVEL_LABEL[AGENT.levels[l.maxLevel].id]}</td>
                <td>{l.abroad ? 'ovunque' : regionName(a.country)}</td>
                <td className="num">{l.minors >= 99 ? 'senza limite' : l.minors}</td>
                <td className="num">{euro(l.fee)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {next && (
        <div className="row" style={{ flexWrap: 'wrap', marginTop: 12 }}>
          <button className="btn-primary" disabled={!!obstacle} onClick={() => void act(takeExam)} data-testid="exam">
            Esame per la licenza {next.id}
          </button>
          <span className="muted small">
            {obstacle ?? `Costa ${euro(next.cost)}.`} Probabilità di superarlo: circa {Math.round(examChance(a) * 20) * 5}% (conta la competenza legale)
          </span>
        </div>
      )}
    </Card>
  );
}

function DisciplineCard() {
  const game = useGame();
  const d = game.agent.discipline;
  const suspended = suspensionObstacle(game);
  const obstacle = appealObstacle(game);
  const F = FEDERATION;
  return (
    <Card title={`Disciplina: ${d.points} punti di penalità`}>
      <div className="stack" style={{ gap: 10 }} data-testid="discipline">
        {suspended && (
          <div className="notice warn">
            <span>
              {suspended} Non puoi proporti a nuovi giocatori, cercare club o sponsor. Le offerte già arrivate restano valide.
            </span>
          </div>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          Dà punti contattare un giocatore con un mandato in corso ({F.contact.points}) o farsi pagare anche dal club senza dichiararlo ({F.conflict.points}), se vieni scoperto. Da {F.fine.from} punti arriva la multa, da {F.suspension.from} la sospensione, da {F.downgrade} perdi un grado di licenza. Ogni estate se ne cancellano {F.yearly}.
        </p>
        {suspended && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <button disabled={!!obstacle} title={obstacle ?? ''} onClick={() => void act(appeal)} data-testid="appeal">
              Fai ricorso ({euro(F.appeal.cost)})
            </button>
            <span className="muted small">{obstacle ?? `Se è accolto (circa ${Math.round(appealChance(game) * 20) * 5}%), dimezza la sospensione.`}</span>
          </div>
        )}
        {d.log.length > 0 && (
          <ul className="stack small" style={{ gap: 4, margin: 0, paddingLeft: 18 }}>
            {[...d.log].reverse().slice(0, 6).map((x, i) => (
              <li key={i}>
                {x.text} <b>+{x.points}</b> <span className="muted">{weekLabel(x.season, x.week)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function OfficeCard() {
  const game = useGame();
  const a = game.agent;
  return (
    <Card title="Sede">
      <div className="table-wrap">
        <table className="compact" data-testid="offices">
          <thead>
            <tr>
              <th>Sede</th>
              <th className="num">Allestimento</th>
              <th className="num">Affitto a settimana</th>
              <th className="num">Collaboratori</th>
              <th className="num">Assistiti in più</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {OFFICES.map((o, i) => {
              const obstacle = officeObstacle(game, i);
              return (
                <tr key={o.id} className={i === a.office ? 'user-row' : undefined}>
                  <td>
                    <b>{OFFICE[o.id]}</b>
                  </td>
                  <td className="num">{o.setup ? euro(o.setup) : '–'}</td>
                  <td className="num">{o.rent ? euro(o.rent) : '–'}</td>
                  <td className="num">{o.staff}</td>
                  <td className="num">+{o.clients}</td>
                  <td className="num">
                    {i !== a.office && (
                      <button className="btn-sm" disabled={!!obstacle} title={obstacle ?? (i > a.office ? 'Paghi subito l’allestimento' : 'Risparmi sull’affitto, ma l’allestimento non viene rimborsato')} onClick={() => void act((g) => moveOffice(g, i))} data-testid={`office-${o.id}`}>
                        Trasferisciti
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function StaffCard() {
  const game = useGame();
  const a = game.agent;
  const countries = [...new Set(activeLeagues(game).map((l) => l.country))].filter((c) => worksIn(a, c));
  const candidates = staffCandidates(game);
  const move = (id: string, country: string) => void act((g) => assignScout(g, id, country));
  return (
    <Card title={`Collaboratori (${a.staff.length} di ${OFFICES[a.office].staff})`}>
      {a.staff.length > 0 && (
        <div className="table-wrap" style={{ marginBottom: 14 }}>
          <table className="compact" data-testid="staff">
            <tbody>
              {a.staff.map((s) => (
                <tr key={s.id} className="user-row">
                  <td>
                    <b>{s.name}</b>
                    <div className="tiny muted">{ROLE[s.role].name}</div>
                  </td>
                  <td>
                    <SkillBadge value={s.skill} />
                  </td>
                  <td className="num">{euro(s.salary)} a settimana</td>
                  <td>
                    {s.role === 'scout' && countries.length > 1 && (
                      <select value={s.country ?? a.country} onChange={(e) => move(s.id, e.target.value)} aria-label="Paese dell’osservatore">
                        {countries.map((c) => (
                          <option key={c} value={c}>
                            {regionName(c)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  <td className="num">
                    <button className="btn-sm btn-danger" onClick={() => confirm(`Licenziare ${s.name}? Gli spettano ${euro(s.salary * STAFF.severanceWeeks)} di liquidazione.`) && void act((g) => dismiss(g, s.id))}>
                      Licenzia
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        Ogni persona assunta ti permette di seguire {STAFF.clientsPerPerson === 1 ? 'un assistito' : `${STAFF.clientsPerPerson} assistiti`} in più. I candidati cambiano ogni {STAFF.candidateWeeks} settimane; più sei conosciuto, più sono bravi.
      </p>
      <div className="table-wrap">
        <table className="compact" data-testid="candidates">
          <tbody>
            {STAFF_ROLES.map((role) => {
              const obstacle = hireObstacle(game, role);
              return candidates
                .filter((c) => c.role === role)
                .map((c, i) => (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: 'normal' }}>
                      {i === 0 && (
                        <>
                          <b>{ROLE[role].name}</b>
                          <div className="tiny muted">{ROLE[role].help}</div>
                        </>
                      )}
                    </td>
                    <td>{c.name}</td>
                    <td>
                      <SkillBadge value={c.skill} />
                    </td>
                    <td className="num nowrap">{euro(c.salary)}/sett.</td>
                    <td className="num">
                      <button className="btn-sm" disabled={!!obstacle} title={obstacle ?? ''} onClick={() => void act((g) => hire(g, c.id))} data-testid="hire">
                        Assumi
                      </button>
                    </td>
                  </tr>
                ));
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function NameEditor() {
  const { agency } = useGame().agent;
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return (
      <button onClick={() => setDraft(agency)} data-testid="rename">
        <Pencil size={14} /> Cambia nome
      </button>
    );
  }
  const save = async () => {
    await act((g) => renameAgency(g, draft));
    setDraft(null);
  };
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) void save(); }}>
      <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={AGENT.agencyNameMax} aria-label="Nome dell’agenzia" data-testid="rename-input" />
      <button type="submit" className="btn-primary" disabled={!draft.trim()} data-testid="rename-save">Salva</button>
      <button type="button" onClick={() => setDraft(null)}>Annulla</button>
    </form>
  );
}

/** What the clients are worth, one by one, and what they bring to the agency. */
function ValueCard() {
  const game = useGame();
  const a = game.agent;
  const season = game.meta.season;
  const clients = clientsOf(game);
  const total = clients.reduce((n, p) => n + p.value, 0);
  const best = [...clients].sort((x, y) => y.value - x.value)[0];
  const others = new Map<number, number>();
  for (const p of Object.values(game.players)) if (!p.retired && hasOtherAgent(p)) others.set(p.agentId!, (others.get(p.agentId!) ?? 0) + p.value);
  const rank = [...others.values()].filter((v) => v > total).length + 1;
  const share = (p: Player) => a.sellOns.filter((x) => x.playerId === p.id).reduce((n, x) => n + x.share, 0);
  const yearly = (p: Player) => a.deals.filter((d) => d.playerId === p.id).reduce((n, d) => n + d.salary * d.commission, 0);
  const former = a.sellOns.filter((x) => !clients.some((p) => p.id === x.playerId) && game.players[x.playerId]);
  return (
    <Card title="Valore degli assistiti" flush>
      <div className="grid grid-4" style={{ padding: '0 18px 14px' }} data-testid="agency-value">
        <Stat label="Valore totale" value={money(total)} />
        <Stat label="Valore medio" value={clients.length === 0 ? '–' : money(total / clients.length)} />
        <Stat label="Il più prezioso" value={best ? `${best.lastName} · ${money(best.value)}` : '–'} />
        <Stat label="Tra le agenzie, per valore" value={`${rank}º su ${a.rivals.length + 1}`} />
      </div>
      {clients.length === 0 ? (
        <div className="empty">Non rappresenti ancora nessuno.</div>
      ) : (
        <SortableTable
          rows={clients}
          rowKey={(p) => p.id}
          testId="client-values"
          defaultSort={{ key: 'value', desc: true }}
          columns={[
            { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} /> },
            { key: 'team', label: 'Squadra', sort: (p) => (p.teamId === null ? '' : game.teams[p.teamId].name), render: (p) => (p.teamId === null ? <span className="badge">Senza squadra</span> : <TeamLink team={game.teams[p.teamId]} size={18} />) },
            { key: 'ovr', label: 'Livello', numeric: true, sort: (p) => levelOf(game, p), render: (p) => <LevelCell game={game} p={p} /> },
            { key: 'pot', label: 'Potenziale', title: 'Stima', numeric: true, sort: (p) => potentialOf(game, p), render: (p) => <PotentialCell game={game} p={p} /> },
            { key: 'value', label: 'Valore', numeric: true, sort: (p) => p.value, render: (p) => <b>{money(p.value)}</b> },
            { key: 'part', label: 'Sul totale', numeric: true, sort: (p) => p.value, render: (p) => (total > 0 ? `${Math.round((p.value / total) * 100)}%` : '–') },
            { key: 'salary', label: 'Stipendio', title: 'All’anno', numeric: true, sort: (p) => (p.teamId === null ? 0 : p.contract.salary), render: (p) => (p.teamId === null ? '–' : money(p.contract.salary)) },
            { key: 'yearly', label: 'Per te all’anno', title: 'Commissione sul contratto trattato da te', numeric: true, sort: yearly, render: (p) => (yearly(p) > 0 ? euro(yearly(p)) : '–') },
            { key: 'resale', label: 'Quota rivendita', title: 'Quanto incassi, al valore attuale, se il club lo vende', numeric: true, sort: (p) => share(p) * p.value, render: (p) => (share(p) > 0 ? <span className="nowrap">{percent(share(p))}<div className="tiny muted">≈ {euro(share(p) * p.value)}</div></span> : '–') },
          ]}
        />
      )}
      {former.length > 0 && (
        <p className="muted small" style={{ padding: '10px 18px 0' }}>
          Hai ancora una quota sulla rivendita di ex assistiti:{' '}
          {former.map((x, i) => (
            <span key={`${x.playerId}-${x.clubId}`}>
              {i > 0 && ', '}
              <PlayerLink player={game.players[x.playerId]} /> ({percent(x.share)})
            </span>
          ))}
          .
        </p>
      )}
    </Card>
  );
}

export function AgencyPage() {
  const game = useGame();
  const a = game.agent;
  const costs = weeklyCosts(a);
  return (
    <>
      <PageHead eyebrow="La tua agenzia" title={a.agency}>
        <NameEditor />
      </PageHead>
      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <Stat label="Sede" value={OFFICE[OFFICES[a.office].id]} />
        <Stat label="Collaboratori" value={a.staff.length} />
        <Stat label="Assistiti" value={`${a.mandates.length} di ${clientCapacity(a)}`} />
        <Stat label="Spese a settimana" value={euro(costs.total)} />
      </div>
      <div className="stack" style={{ gap: 16 }}>
        <ValueCard />
        <LicenceCard />
        <DisciplineCard />
        <OfficeCard />
        <StaffCard />
      </div>
    </>
  );
}
