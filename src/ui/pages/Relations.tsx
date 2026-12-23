import { useState } from 'react';
import { actionsLeft, clientsOf, levelIn, teamCountryOf, worksIn } from '../../engine/agent/agent';
import { contactScore } from '../../engine/agent/contacts';
import { coachRelationOf, directorOf, relationOf } from '../../engine/agent/directors';
import { teamCoach } from '../../engine/coach/coach';
import { CONTACTS, DIRECTORS, LIMITS } from '../../engine/config';
import { LEAGUE_BY_ID } from '../../engine/leagues/leagues';
import type { ContactKind, Team } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { CoachLink, coachFullName } from '../components/CoachBits';
import { ContactButton, RelationChip } from '../components/Contacts';
import { TeamLink } from '../components/Links';
import { PageHead, Tabs } from '../components/Page';
import { DIRECTOR_STYLE } from '../components/People';
import { SortableTable, type Column } from '../components/SortableTable';
import { plain, weekLabel } from '../format';
import { LeagueBadge } from '../leagues';

type View = 'miei' | 'tutti';
/** One person: the director of a club or a coach. */
interface Row {
  id: number;
  name: string;
  team: Team | null;
}

const MAX_ROWS = 60;

export function RelationsPage() {
  const game = useGame();
  const agent = game.agent;
  const [kind, setKind] = useState<ContactKind>('ds');
  const [view, setView] = useState<View>('miei');
  const [league, setLeague] = useState('');
  const [query, setQuery] = useState('');

  const clubsOfClients = new Set(clientsOf(game).map((p) => p.teamId));
  const reachable = game.teams.filter((t) => worksIn(agent, teamCountryOf(t)) && t.reputation <= levelIn(agent, teamCountryOf(t)).maxClubReputation);
  const all: Row[] =
    kind === 'ds'
      ? (view === 'miei' ? game.teams.filter((t) => clubsOfClients.has(t.id) || agent.relations[t.id]) : reachable).map((t) => ({ id: t.id, name: directorOf(game, t.id).name, team: t }))
      : view === 'miei'
        ? Object.values(game.coaches)
            .filter((c) => !c.retired && (agent.coachRelations[c.id] || (c.teamId !== null && clubsOfClients.has(c.teamId))))
            .map((c) => ({ id: c.id, name: coachFullName(c), team: c.teamId === null ? null : game.teams[c.teamId] }))
        : reachable.flatMap((t) => {
            const c = teamCoach(game, t.id);
            return c ? [{ id: c.id, name: coachFullName(c), team: t }] : [];
          });
  const q = plain(query);
  const rows = all.filter((r) => (!league || r.team?.leagueId === league) && (!q || plain(`${r.name} ${r.team?.name ?? ''}`).includes(q)));
  const leagues = [...new Set(all.map((r) => r.team?.leagueId).filter((x): x is string => !!x))].sort();
  const last = (r: Row) => (kind === 'ds' ? relationOf(game, r.id) : coachRelationOf(game, r.id)).notes.at(-1);
  const clients = (r: Row) => (r.team ? clientsOf(game).filter((p) => p.teamId === r.team!.id) : []);

  const columns: Column<Row>[] = [
    {
      key: 'name',
      label: kind === 'ds' ? 'Direttore sportivo' : 'Allenatore',
      sort: (r) => r.name,
      render: (r) => (
        <span>
          {kind === 'ds' ? <b>{r.name}</b> : <CoachLink coach={game.coaches[r.id]} />}
          {kind === 'ds' && <div className="tiny muted">{DIRECTOR_STYLE[directorOf(game, r.id).style]}</div>}
        </span>
      ),
    },
    {
      key: 'team',
      label: 'Club',
      sort: (r) => r.team?.name ?? '',
      render: (r) =>
        r.team ? (
          <span className="row" style={{ gap: 6 }}>
            <TeamLink team={r.team} size={18} />
            <LeagueBadge team={r.team} />
          </span>
        ) : (
          <span className="muted">Senza squadra</span>
        ),
    },
    { key: 'score', label: 'Rapporto', numeric: true, sort: (r) => contactScore(game, kind, r.id), render: (r) => <RelationChip score={contactScore(game, kind, r.id)} /> },
    { key: 'clients', label: 'Tuoi assistiti', numeric: true, sort: (r) => clients(r).length, render: (r) => <span title={clients(r).map((p) => p.lastName).join(', ')}>{clients(r).length || '–'}</span> },
    {
      key: 'last',
      label: 'Ultimo ricordo',
      render: (r) => {
        const n = last(r);
        return n ? (
          <span className="small" style={{ whiteSpace: 'normal' }}>
            {n.text} <span className="muted">{weekLabel(n.season, n.week)}</span>
          </span>
        ) : (
          <span className="muted">–</span>
        );
      },
    },
    { key: 'act', label: '', render: (r) => <ContactButton kind={kind} id={r.id} small /> },
  ];

  return (
    <>
      <PageHead eyebrow="Agenzia" title="Rapporti">
        <span className="chip" data-testid="contacts-left">
          Contatti questa settimana: {actionsLeft(game, 'contact')} su {LIMITS.contact}
        </span>
      </PageHead>
      <div className="toolbar">
        <Tabs<ContactKind>
          value={kind}
          onChange={(k) => {
            setKind(k);
            setLeague('');
          }}
          options={[
            { id: 'ds', label: 'Direttori sportivi' },
            { id: 'mister', label: 'Allenatori' },
          ]}
        />
        <Tabs<View>
          value={view}
          onChange={setView}
          options={[
            { id: 'miei', label: 'Chi conosco' },
            { id: 'tutti', label: 'Tutti quelli raggiungibili' },
          ]}
        />
      </div>
      <div className="toolbar">
        <input className="search" placeholder="Cerca persona o club" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Cerca" />
        <select value={league} onChange={(e) => setLeague(e.target.value)} aria-label="Campionato">
          <option value="">Tutti i campionati</option>
          {leagues.map((l) => (
            <option key={l} value={l}>
              {LEAGUE_BY_ID[l]?.name ?? l}
            </option>
          ))}
        </select>
        <span className="muted small">{rows.length > MAX_ROWS ? `primi ${MAX_ROWS} di ${rows.length}` : `${rows.length} persone`}</span>
      </div>
      <p className="muted small">
        {kind === 'ds'
          ? `Con un buon rapporto il club risponde più spesso alle tue proposte e arriva a cifre un po’ più alte; sotto ${DIRECTORS.closedBelow} non tratta più con te. Se il direttore cambia, si riparte da zero.`
          : 'Con un buon rapporto l’allenatore spinge il suo club verso i tuoi assistiti, ti segnala i suoi giovani e può dare più spazio a chi rappresenti. Se cambia squadra, il rapporto lo segue.'}{' '}
        I rapporti si raffreddano se non li coltivi: puoi sentire la stessa persona ogni {CONTACTS.courtesyWeeks} settimane.
      </p>
      <div className="card flush">
        {rows.length === 0 ? (
          <div className="empty">{view === 'miei' && !q && !league ? 'Non conosci ancora nessuno: guarda chi puoi raggiungere e fai la prima telefonata.' : 'Nessuna persona con questi filtri.'}</div>
        ) : (
          <SortableTable key={kind} rows={rows} columns={columns} rowKey={(r) => r.id} maxRows={MAX_ROWS} defaultSort={{ key: 'score', desc: true }} testId="relations" />
        )}
      </div>
    </>
  );
}
