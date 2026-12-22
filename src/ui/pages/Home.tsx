import { Download, Monitor, Moon, Play, RefreshCw, Sun, Trash2, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import { DEFAULT_AGENT, defaultAgencyName, startingProfile, type NewAgentOptions } from '../../engine/agent/agent';
import { AGENT } from '../../engine/config';
import { REGION_BY_ID, REGIONS } from '../../engine/generator/regions';
import { LEAGUES } from '../../engine/leagues/leagues';
import { randomSeed } from '../../engine/rng';
import { AGENT_BACKGROUNDS, type AgentBackground } from '../../engine/types';
import { countOldSaves } from '../../store/db';
import { useGameStore } from '../../store/gameStore';
import { Card } from '../components/Page';
import { downloadSave, readSaveFile } from '../download';
import { BACKGROUND_LABEL, euro, LEVEL_LABEL, seasonLabel } from '../format';
import { navigate } from '../router';
import { useTheme } from '../theme';
import { SkillBars } from './Agent';

const BACKGROUND_HELP: Record<AgentBackground, string> = {
  exCalciatore: 'Riconosce i giocatori a occhio e sa parlare con loro. Conosce poco le leggi.',
  avvocato: 'Esperto di contratti: tratta bene e rassicura le famiglie. Capisce meno di campo.',
  commerciale: 'Sa vendere e trattare, e tornerà utile con gli sponsor. Valuta male i giocatori.',
  giornalista: 'Conosce tutti: più club rispondono alle sue chiamate. Tratta peggio.',
};

export function Home() {
  const saves = useGameStore((s) => s.saves);
  const { refreshSaves, loadGame, deleteSave, startNewGame, exportSave, importSave } = useGameStore.getState();
  const [theme, setTheme] = useTheme();
  const [form, setForm] = useState<NewAgentOptions>({ ...DEFAULT_AGENT, firstName: '', lastName: '' });
  const [seed, setSeed] = useState(() => randomSeed());
  const [oldSaves, setOldSaves] = useState(0);
  const [starting, setStarting] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);

  useEffect(() => {
    void refreshSaves();
    void countOldSaves().then(setOldSaves);
  }, [refreshSaves]);

  const change = (patch: Partial<NewAgentOptions>) => setForm((f) => ({ ...f, ...patch }));
  const ready = form.firstName.trim() !== '' && form.lastName.trim() !== '';
  const profile = startingProfile(form.background);

  const start = async () => {
    if (!ready) return;
    setStarting(true);
    // Let the button show its state before the world is generated.
    await new Promise((r) => setTimeout(r, 0));
    // Before the save ends: the user may already have opened another page.
    navigate('/');
    await startNewGame({ seed: seed.trim() || randomSeed(), agent: form });
  };
  const doExport = async (saveId: string) => {
    const out = await exportSave(saveId);
    if (out) await downloadSave(out.name, out.json);
  };
  const doImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      await importSave(await readSaveFile(file));
      setImportMsg(`Importato "${file.name}".`);
    } catch (e) {
      setImportMsg(`Importazione non riuscita: ${(e as Error).message}`);
    }
  };

  return (
    <div className="landing">
      <div className="landing-hero">
        <div style={{ flex: 1, minWidth: 280 }}>
          <span className="chip green" style={{ marginBottom: 14 }}>
            Carriera da procuratore · {LEAGUES.length} campionati in {new Set(LEAGUES.map((l) => l.country)).size} paesi
          </span>
          <h1>
            CALCIO<span>AGENT</span>
          </h1>
          <p>Parti senza soldi e senza nome: trova giocatori nelle serie minori, ottieni la loro fiducia, tratta i loro contratti e fai crescere la tua agenzia.</p>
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
        {oldSaves > 0 && (
          <div className="notice warn" data-testid="old-saves">
            In questo browser {oldSaves === 1 ? 'c’è un salvataggio' : `ci sono ${oldSaves} salvataggi`} del vecchio gioco da direttore sportivo. Non {oldSaves === 1 ? 'può essere aperto' : 'possono essere aperti'} in Calcio Agent; non {oldSaves === 1 ? 'è stato cancellato' : 'sono stati cancellati'}.
          </div>
        )}
        <Card
          title="Partite salvate"
          action={
            <label className="row" style={{ cursor: 'pointer', fontWeight: 600, fontSize: 14 }}>
              <Upload size={15} /> Importa
              <input
                type="file"
                accept="application/json,application/gzip,.json,.gz"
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
                        <div className="muted small">{LEVEL_LABEL[s.level]} · {s.clients} assistiti</div>
                      </td>
                      <td>
                        Stagione {seasonLabel(s.season)} · settimana {s.week}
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
                          <button className="btn-sm" onClick={() => void doExport(s.saveId)} title="Esporta in un file">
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
          <div className="form-row" style={{ marginBottom: 18 }}>
            <label className="field">
              Nome
              <input value={form.firstName} onChange={(e) => change({ firstName: e.target.value })} maxLength={20} data-testid="first-name" />
            </label>
            <label className="field">
              Cognome
              <input value={form.lastName} onChange={(e) => change({ lastName: e.target.value })} maxLength={24} data-testid="last-name" />
            </label>
            <label className="field">
              Nome dell’agenzia
              <input value={form.agency ?? ''} placeholder={defaultAgencyName(form.lastName.trim() || 'Rossi')} onChange={(e) => change({ agency: e.target.value })} maxLength={AGENT.agencyNameMax} data-testid="agency-name" />
            </label>
            <label className="field">
              Età: {form.age} anni
              <input type="range" min={AGENT.ageMin} max={AGENT.ageMax} value={form.age} onChange={(e) => change({ age: Number(e.target.value) })} aria-label="Età" />
            </label>
            <label className="field">
              Nazionalità
              <select value={form.regionId} onChange={(e) => change({ regionId: e.target.value })}>
                {[...REGIONS]
                  .sort((a, b) => a.name.localeCompare(b.name))
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            </label>
            <label className="field">
              Città di partenza
              <select
                value={`${form.country}:${form.city}`}
                onChange={(e) => {
                  const [country, city] = e.target.value.split(':');
                  change({ country, city });
                }}
                data-testid="city"
              >
                {Object.entries(AGENT.cities).map(([c, cities]) => (
                  <optgroup key={c} label={REGION_BY_ID[c]?.name}>
                    {cities.map(([city]) => (
                      <option key={city} value={`${c}:${city}`}>
                        {city}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          </div>
          <p className="muted small">All’inizio lavori solo nel paese della tua città; i giocatori e i club vicini sono più facili da convincere.</p>
          <div className="grid grid-2">
            <div className="stack" style={{ gap: 10 }} data-testid="backgrounds">
              <b>Il tuo passato</b>
              {AGENT_BACKGROUNDS.map((b) => (
                <button key={b} className={`club-option ${form.background === b ? 'selected' : ''}`} aria-pressed={form.background === b} onClick={() => change({ background: b })}>
                  <span style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span className="co-name">{BACKGROUND_LABEL[b]}</span>
                    <span className="co-sub">{BACKGROUND_HELP[b]}</span>
                  </span>
                </button>
              ))}
            </div>
            <div>
              <b>Le tue abilità</b>
              <SkillBars skills={profile.skills} />
              <p className="small">
                Parti con <b>{euro(profile.cash)}</b> e reputazione <b>{profile.reputation}</b> su 100.
              </p>
            </div>
          </div>
          <div className="form-row" style={{ marginTop: 18, alignItems: 'flex-end' }}>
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
            {!ready && <span className="muted small">Scrivi nome e cognome per iniziare.</span>}
            <button className="btn-primary btn-lg" disabled={!ready || starting} onClick={() => void start()} data-testid="start">
              {starting ? 'Creazione…' : 'Inizia la carriera'}
            </button>
          </div>
        </Card>
      </div>
    </div>
  );
}
