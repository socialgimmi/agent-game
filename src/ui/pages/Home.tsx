import { Download, Monitor, Moon, Play, RefreshCw, Sun, Trash2, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { autoTactics } from '../../engine/ai/lineup';
import { LEAGUES } from '../../engine/leagues/leagues';
import { REGION_BY_ID } from '../../engine/generator/regions';
import { Flag } from '../components/Flag';
import { generateWorld } from '../../engine/generator/world';
import { playerOvr } from '../../engine/ratings';
import { randomSeed } from '../../engine/rng';
import type { Player } from '../../engine/types';
import { useGameStore } from '../../store/gameStore';
import { Crest } from '../components/Crest';
import { Face } from '../components/Face';
import { Card } from '../components/Page';
import { downloadText, saveFileName } from '../download';
import { money, seasonLabel } from '../format';
import { navigate } from '../router';
import { useTheme } from '../theme';

const TIER_LABEL: Record<number, string> = { 1: 'Big', 2: 'Ambiziosa', 3: 'Media', 4: 'Provinciale' };

function stars(x: number): string {
  const n = Math.max(1, Math.min(5, Math.round(x)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

export function Home() {
  const saves = useGameStore((s) => s.saves);
  const { refreshSaves, loadGame, deleteSave, startNewGame, exportSave, importSave } = useGameStore.getState();
  const [theme, setTheme] = useTheme();
  const [manager, setManager] = useState('');
  const [seed, setSeed] = useState(() => randomSeed());
  const [teamId, setTeamId] = useState<number | null>(null);
  const [leagueId, setLeagueId] = useState('it1');
  const [starting, setStarting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  useEffect(() => {
    void refreshSaves();
  }, [refreshSaves]);

  // The world depends only on the seed: preview it to choose a team.
  const preview = useMemo(() => {
    const world = generateWorld(seed.trim() || 'vuoto');
    const rows = world.teams.filter((t) => t.leagueId === leagueId).map((t) => {
      const squad = Object.values(world.players).filter((p) => p.teamId === t.id && p.squad === 'senior');
      const xi = autoTactics(squad, '4-4-2', true)
        .lineup.map((id) => world.players[id!])
        .filter((p): p is Player => !!p);
      const ovr = xi.reduce((s, p) => s + playerOvr(p), 0) / xi.length;
      const star = [...squad].sort((a, b) => playerOvr(b) - playerOvr(a))[0];
      return { team: t, ovr, star };
    });
    // Stars compare clubs across all leagues: 5 = the best top-flight clubs.
    const [lo, hi] = [52, 82];
    return { season: world.season, rows: rows.map((r) => ({ ...r, stars: Math.max(0.5, Math.min(5, (5 * (r.ovr - lo)) / (hi - lo))) })) };
  }, [seed, leagueId]);

  const start = async () => {
    if (teamId === null) return;
    setStarting(true);
    await startNewGame({ seed: seed.trim() || randomSeed(), managerName: manager, userTeamId: teamId });
    navigate('/');
  };
  const doExport = async (saveId: string) => {
    const out = await exportSave(saveId);
    if (out) downloadText(saveFileName(out.name), out.json);
  };
  const doImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      await importSave(await file.text());
      setImportMsg(`Importato "${file.name}".`);
    } catch (e) {
      setImportMsg(`Importazione non riuscita: ${(e as Error).message}`);
    }
  };
  const selected = preview.rows.find((r) => r.team.id === teamId);

  return (
    <div className="landing">
      <div className="landing-hero">
        <div style={{ flex: 1, minWidth: 280 }}>
          <span className="chip green" style={{ marginBottom: 14 }}>
            Manageriale di calcio · {LEAGUES.length} campionati in 10 paesi
          </span>
          <h1>
            CALCIO<span>GM</span>
          </h1>
          <p>Prendi le redini di un club: costruisci la rosa, scopri talenti nel vivaio, tratta sul mercato, fai crescere lo stadio e conquista lo scudetto, stagione dopo stagione.</p>
        </div>
        <div className="row" style={{ gap: 4 }}>
          {preview.rows.slice(0, 6).map((r) => (
            <Crest key={r.team.id} team={r.team} size={44} />
          ))}
        </div>
        <div className="theme-row tabs" role="group" aria-label="Tema">
          <button className={theme === 'light' ? 'active' : ''} onClick={() => setTheme('light')} aria-label="Tema chiaro">
            <Sun size={15} />
          </button>
          <button className={theme === 'system' ? 'active' : ''} onClick={() => setTheme('system')} aria-label="Tema di sistema">
            <Monitor size={15} />
          </button>
          <button className={theme === 'dark' ? 'active' : ''} onClick={() => setTheme('dark')} aria-label="Tema scuro">
            <Moon size={15} />
          </button>
        </div>
      </div>

      <div className="landing-body">
        <Card
          title="Partite salvate"
          action={
            <label className="row" style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
              <Upload size={15} /> Importa JSON
              <input
                type="file"
                accept="application/json,.json"
                data-testid="import"
                style={{ display: 'none' }}
                onChange={(e) => {
                  void doImport(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </label>
          }
          flush
        >
          {importMsg && <div className="notice" style={{ margin: '0 18px 12px' }}>{importMsg}</div>}
          {saves.length === 0 ? (
            <div className="empty">Nessun salvataggio in questo browser. Inizia una nuova carriera qui sotto.</div>
          ) : (
            <div className="table-wrap">
              <table data-testid="saves">
                <tbody>
                  {saves.map((s) => (
                    <tr key={s.saveId}>
                      <td>
                        <b>{s.saveName}</b>
                        <div className="muted small">{s.teamName}</div>
                      </td>
                      <td>
                        Stagione {seasonLabel(s.season)} · {s.nextRound === null ? 'pausa o fine campionato' : `giornata ${s.nextRound}`}
                      </td>
                      <td className="muted small">{new Date(s.updatedAt).toLocaleString('it-IT')}</td>
                      <td className="actions">
                        <div>
                          <button
                            className="btn-primary btn-sm"
                            onClick={async () => {
                              await loadGame(s.saveId);
                              navigate('/');
                            }}
                          >
                            <Play size={13} /> Carica
                          </button>
                          <button className="btn-sm" onClick={() => void doExport(s.saveId)} title="Esporta JSON">
                            <Download size={13} /> Esporta
                          </button>
                          <button
                            className="btn-sm btn-danger"
                            onClick={() => {
                              if (confirm(`Eliminare "${s.saveName}"?`)) void deleteSave(s.saveId);
                            }}
                            aria-label="Elimina"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Nuova carriera">
          <div className="form-row" style={{ marginBottom: 14 }}>
            <label className="field">
              Nome del direttore sportivo
              <input value={manager} onChange={(e) => setManager(e.target.value)} placeholder="Direttore sportivo" maxLength={40} />
            </label>
            <label className="field">
              Seed del mondo (facoltativo)
              <span className="row">
                <input value={seed} onChange={(e) => setSeed(e.target.value)} maxLength={40} data-testid="seed" />
                <button type="button" className="icon-btn" onClick={() => setSeed(randomSeed())} title="Nuovo seed casuale" aria-label="Nuovo seed casuale">
                  <RefreshCw size={16} />
                </button>
              </span>
            </label>
            <span className="spacer" />
            <div className="row" style={{ alignSelf: 'flex-end' }}>
              {selected && (
                <span className="row muted small">
                  <Face player={selected.star} season={preview.season} colors={selected.team.colors} size={34} /> Stella: {selected.star.firstName} {selected.star.lastName} ({playerOvr(selected.star)})
                </span>
              )}
              <button className="btn-primary btn-lg" disabled={teamId === null || starting} onClick={() => void start()} data-testid="start">
                {starting ? 'Creazione…' : 'Inizia la carriera'}
              </button>
            </div>
          </div>
          <p className="muted small">Lo stesso seed genera sempre gli stessi giocatori. Scegli il campionato e il tuo club:</p>
          <div className="league-choice" data-testid="league-choice">
            {[...new Set(LEAGUES.map((l) => l.country))].map((c) => (
              <div key={c} className="league-country">
                <span className="row small muted" style={{ gap: 6 }}>
                  <Flag regionId={c} size={18} /> {REGION_BY_ID[c]?.name}
                </span>
                <div className="row" style={{ gap: 4 }}>
                  {LEAGUES.filter((l) => l.country === c).map((l) => (
                    <button
                      key={l.id}
                      className={`btn-sm ${leagueId === l.id ? 'btn-primary' : ''}`}
                      onClick={() => {
                        setLeagueId(l.id);
                        setTeamId(null);
                      }}
                    >
                      {l.name}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="club-grid" data-testid="team-choice">
            {preview.rows.map(({ team, stars: st }) => (
              <button key={team.id} className={`club-option ${teamId === team.id ? 'selected' : ''}`} onClick={() => setTeamId(team.id)} aria-pressed={teamId === team.id}>
                <Crest team={team} size={42} />
                <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                  <span className="co-name">{team.name}</span>
                  <span className="stars" title={`Forza ${st.toFixed(1)} / 5`}>
                    {stars(st)}
                  </span>
                  <span className="co-sub">
                    {TIER_LABEL[team.tier]}
                    {team.group ? ` · Girone ${team.group}` : ''} · cassa {money(team.finances.cash)}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
