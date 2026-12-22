import type { GameState } from '../../engine/types';
import { ArrowDown, ArrowUp, GraduationCap, Plane, Search, Sprout, UserMinus } from 'lucide-react';
import { useState } from 'react';
import { FINANCE, TRAINING, YOUTH } from '../../engine/config';
import { scoutingCost, upgradeYouth, youthUpgradeCost } from '../../engine/finance/finance';
import { REGIONS } from '../../engine/generator/regions';
import { loanedOut, squadOf, youthOf } from '../../engine/league/game';
import { ageOf, playerOvr } from '../../engine/ratings';
import { POSITIONS, ROLES, TRAINING_FOCUSES, type Player, type TrainingFocus, type YouthScouting } from '../../engine/types';
import { demoteToAcademy, loanYouth, promoteToFirstTeam, releaseYouth, setScouting, setTrainingFocus, youthLoanTarget } from '../../engine/youth/academy';
import { useGame, useGameStore } from '../../store/gameStore';
import { LevelDots, Ovr, PosBadge } from '../components/Badges';
import { Crest } from '../components/Crest';
import { PlayerCell, TeamLink } from '../components/Links';
import { Card, PageHead, Stat } from '../components/Page';
import { PotentialCell } from '../components/RosterTable';
import { SortableTable, type Column } from '../components/SortableTable';
import { FOCUS_LABEL, money, ROLE_LABEL } from '../format';

export function YouthPage() {
  const game = useGame();
  const { mutate, notify } = useGameStore.getState();
  const userId = game.meta.userTeamId;
  const [teamId, setTeamId] = useState(userId);
  const team = game.teams[teamId];
  const mine = teamId === userId;
  const season = game.meta.season;
  const academy = youthOf(game, teamId);
  const level = team.finances.youthLevel;
  const upgradeCost = level < 5 ? youthUpgradeCost(team) : 0;
  const youngSeniors = mine ? squadOf(game, userId).filter((p) => ageOf(p, season) < YOUTH.graduationAge && !p.loan) : [];
  const onLoan = mine ? loanedOut(game, userId).filter((p) => p.loan?.youth) : [];
  const scouting = team.scouting ?? { regionId: 'any', role: 'any' as const };
  const countries = [...REGIONS].sort((a, b) => a.name.localeCompare(b.name));
  const saveScouting = (s: YouthScouting) => void mutate((g) => setScouting(g, userId, s));

  const act = async (fn: (g: GameState) => { ok: boolean; reason?: string }, okText: string) => {
    const r = await mutate((g) => fn(g));
    notify(r.ok ? okText : (r.reason ?? 'Operazione non riuscita.'), r.ok ? 'ok' : 'err');
  };

  const columns: Column<Player>[] = [
    { key: 'name', label: 'Giocatore', sort: (p) => p.lastName, render: (p) => <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} /> },
    { key: 'role', label: 'Ruolo', sort: (p) => POSITIONS.indexOf(p.position), render: (p) => <PosBadge pos={p.position} alt={p.altPositions} /> },
    { key: 'ovr', label: 'OVR', numeric: true, sort: playerOvr, render: (p) => <Ovr value={playerOvr(p)} /> },
    { key: 'pot', label: 'Potenziale stimato', sort: (p) => p.potential, render: (p) => <PotentialCell game={game} p={p} /> },
  ];
  if (mine) {
    columns.push(
      {
        key: 'focus',
        label: 'Allenamento',
        render: (p) => (
          <select
            value={p.trainingFocus ?? (p.role === 'POR' ? 'portiere' : 'bilanciato')}
            onChange={(e) => void mutate((g) => setTrainingFocus(g, p.id, e.target.value as TrainingFocus))}
            aria-label={`Allenamento di ${p.lastName}`}
          >
            {TRAINING_FOCUSES.map((f) => (
              <option key={f} value={f}>
                {FOCUS_LABEL[f]}
              </option>
            ))}
          </select>
        ),
      },
      {
        key: 'act',
        label: '',
        render: (p) => (
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button className="btn-sm btn-primary" onClick={() => void act((g) => promoteToFirstTeam(g, p.id), `${p.lastName} promosso in prima squadra.`)}>
              <ArrowUp size={13} /> Promuovi
            </button>
            {ageOf(p, season) >= YOUTH.loanMinAge && (
              <button
                className="btn-sm"
                title="Prestito di una stagione a un club dove possa giocare"
                onClick={() => {
                  const target = youthLoanTarget(game, p);
                  if (target === null) return notify('Nessun club disponibile per il prestito.', 'err');
                  if (confirm(`Mandare ${p.firstName} ${p.lastName} in prestito al ${game.teams[target].name} fino a fine stagione?`)) void act((g) => loanYouth(g, p.id), `${p.lastName} va in prestito.`);
                }}
              >
                <Plane size={13} /> Prestito
              </button>
            )}
            <button className="btn-sm btn-danger" onClick={() => confirm(`Svincolare ${p.firstName} ${p.lastName}?`) && void act((g) => releaseYouth(g, p.id), `${p.lastName} svincolato.`)}>
              <UserMinus size={13} />
            </button>
          </div>
        ),
      },
    );
  }

  return (
    <>
      <PageHead eyebrow="Settore giovanile" title={mine ? 'Il tuo vivaio' : `Vivaio · ${team.name}`}>
        <select value={teamId} onChange={(e) => setTeamId(Number(e.target.value))} aria-label="Squadra" data-testid="youth-team">
          {game.teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id === userId ? `${t.name} (tu)` : t.name}
            </option>
          ))}
        </select>
      </PageHead>

      <div className="grid grid-3" style={{ marginBottom: 16 }}>
        <Card>
          <div className="row" style={{ gap: 14 }}>
            <Crest team={team} size={48} />
            <Stat label="Centro giovanile" value={<LevelDots level={level} />} delta={`Livello ${level} di 5`} />
          </div>
        </Card>
        <Card>
          <Stat label="Giovani in rosa" value={`${academy.length}/${YOUTH.squadMax}`} delta={`Escono dal vivaio a ${YOUTH.graduationAge} anni`} />
        </Card>
        <Card>
          <Stat label="Crescita in allenamento" value={`×${TRAINING.levelGrowth[level].toFixed(2)}`} delta={`Costo annuo ${money(FINANCE.youthCost[level])}`} />
        </Card>
      </div>

      {mine && (
        <div className="notice ok">
          <Sprout size={18} />
          <span>
            I giovani si allenano ogni {TRAINING.everyRounds} giornate. Un centro migliore li fa crescere più in fretta, porta talenti migliori ogni estate e rende più
            precise le stime degli osservatori. L'indirizzo di allenamento concentra la crescita su alcuni attributi: se combacia con il ruolo, l'OVR sale di più.
            {level < 5 && (
              <>
                {' '}
                <button
                  className="btn-sm btn-primary"
                  style={{ marginLeft: 6 }}
                  disabled={game.teams[userId].finances.cash < upgradeCost}
                  onClick={() => void act((g) => upgradeYouth(g, userId), `Centro giovanile al livello ${level + 1}.`)}
                  data-testid="upgrade-youth"
                >
                  <GraduationCap size={13} /> Potenzia a livello {level + 1} ({money(upgradeCost)})
                </button>
              </>
            )}
          </span>
        </div>
      )}

      {mine && (
        <Card title={<span className="row"><Search size={18} /> Osservatori</span>}>
          <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
            <label className="field">
              Paese da osservare
              <select value={scouting.regionId} onChange={(e) => saveScouting({ ...scouting, regionId: e.target.value })} data-testid="scout-region">
                <option value="any">Ovunque (soprattutto in patria)</option>
                {countries.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Ruolo cercato
              <select value={scouting.role} onChange={(e) => saveScouting({ ...scouting, role: e.target.value as YouthScouting['role'] })} data-testid="scout-role">
                <option value="any">Tutti i ruoli</option>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            <span className="muted small" style={{ flex: 1, minWidth: 220 }}>
              Ogni estate arrivano nuovi talenti: con gli osservatori puoi orientarli per nazionalità e ruolo. Una rete all'estero costa di più ma trova prospetti con un po' più di potenziale. Costo
              attuale: {money(scoutingCost(team))} / anno.
            </span>
          </div>
        </Card>
      )}

      <div className="card flush" style={{ marginTop: mine ? 16 : 0 }}>
        {academy.length === 0 ? (
          <div className="empty">Nessun giovane nel vivaio. Ne arrivano di nuovi ogni estate.</div>
        ) : (
          <SortableTable rows={academy} columns={columns} rowKey={(p) => p.id} defaultSort={{ key: 'ovr', desc: true }} testId="academy" />
        )}
      </div>

      {mine && onLoan.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Card title="Giovani in prestito">
            <p className="muted small">Giocano in prima squadra in un altro club: a fine stagione crescono di più se hanno giocato con continuità e tornano nel vivaio.</p>
            <div className="stack" style={{ gap: 8 }}>
              {onLoan.map((p) => {
                const apps = p.stats.filter((x) => x.season === season).reduce((a, x) => a + x.appearances, 0);
                return (
                  <div key={p.id} className="row">
                    <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni · {apps} presenze</span>} />
                    <Ovr value={playerOvr(p)} />
                    <span className="spacer" />
                    {p.teamId !== null && <TeamLink team={game.teams[p.teamId]} size={18} />}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      )}

      {mine && youngSeniors.length > 0 && (
        <div style={{ marginTop: 16 }}>
          <Card title="Giovani in prima squadra">
            <p className="muted small">I giocatori sotto i {YOUTH.graduationAge} anni possono tornare nel vivaio per allenarsi con la Primavera.</p>
            <div className="stack" style={{ gap: 8 }}>
              {youngSeniors.map((p) => (
                <div key={p.id} className="row">
                  <PlayerCell game={game} player={p} sub={<span>{ageOf(p, season)} anni</span>} />
                  <Ovr value={playerOvr(p)} />
                  <span className="spacer" />
                  <button className="btn-sm" onClick={() => void act((g) => demoteToAcademy(g, p.id), `${p.lastName} torna nel vivaio.`)}>
                    <ArrowDown size={13} /> Al vivaio
                  </button>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </>
  );
}
