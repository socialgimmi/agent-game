import { ArrowLeftRight, Banknote, ClipboardList, FileSignature, Handshake, Info, Sprout, TrendingUp, Trophy, UserMinus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { NewsKind } from '../../engine/types';
import { useGame } from '../../store/gameStore';
import { Crest } from '../components/Crest';
import { Face } from '../components/Face';
import { PlayerLink, TeamLink } from '../components/Links';
import { Card, PageHead } from '../components/Page';
import { seasonLabel } from '../format';

const ICON: Record<NewsKind, ReactNode> = {
  award: <Trophy size={16} />,
  retirement: <UserMinus size={16} />,
  transfer: <ArrowLeftRight size={16} />,
  contract: <FileSignature size={16} />,
  youth: <Sprout size={16} />,
  progression: <TrendingUp size={16} />,
  info: <Info size={16} />,
  finance: <Banknote size={16} />,
  offer: <Handshake size={16} />,
  coach: <ClipboardList size={16} />,
};

export function NewsPage() {
  const game = useGame();
  const userId = game.meta.userTeamId;
  const seasons = [...new Set(game.news.map((n) => n.season))].sort((a, b) => b - a);
  const [season, setSeason] = useState(seasons[0] ?? game.meta.season);
  const [mineOnly, setMineOnly] = useState(false);
  const last = game.history.at(-1);
  const items = game.news.filter((n) => n.season === season && (!mineOnly || n.teamIds?.includes(userId) || n.kind === 'award')).reverse();

  return (
    <>
      <PageHead eyebrow="Club" title="Notizie">
        <div className="toolbar" style={{ margin: 0 }}>
          <select value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Stagione">
            {(seasons.length ? seasons : [game.meta.season]).map((s) => (
              <option key={s} value={s}>
                {seasonLabel(s)}
              </option>
            ))}
          </select>
          <label className="row small">
            <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> Solo la mia squadra
          </label>
        </div>
      </PageHead>
      {last && (
        <div className="hero" data-testid="awards" style={{ ['--h1' as string]: game.teams[last.awards.championId].colors[0], ['--h2' as string]: '#0b1220' }}>
          <Crest team={game.teams[last.awards.championId]} size={80} stars={1} />
          <div>
            <div className="tiny" style={{ letterSpacing: '0.12em', textTransform: 'uppercase', opacity: 0.8, fontWeight: 700 }}>
              Campione {seasonLabel(last.season)}
            </div>
            <h1>{game.teams[last.awards.championId].name}</h1>
            <div className="hero-sub">La tua squadra: {last.table.findIndex((r) => r.teamId === last.userTeamId) + 1}° posto</div>
          </div>
          <div className="hero-stats">
            {last.awards.topScorer && (
              <div className="row" style={{ gap: 10 }}>
                <Face player={game.players[last.awards.topScorer.playerId]} season={game.meta.season} colors={game.teams[last.awards.topScorer.teamId].colors} size={54} />
                <div className="stat">
                  <span className="label">Capocannoniere</span>
                  <span style={{ fontWeight: 700 }}>
                    <PlayerLink player={game.players[last.awards.topScorer.playerId]} />
                  </span>
                  <span className="delta" style={{ color: 'rgba(255,255,255,.8)' }}>{last.awards.topScorer.goals} gol</span>
                </div>
              </div>
            )}
            {last.awards.bestPlayer && (
              <div className="row" style={{ gap: 10 }}>
                <Face player={game.players[last.awards.bestPlayer.playerId]} season={game.meta.season} colors={game.teams[last.awards.bestPlayer.teamId].colors} size={54} />
                <div className="stat">
                  <span className="label">Miglior giocatore</span>
                  <span style={{ fontWeight: 700 }}>
                    <PlayerLink player={game.players[last.awards.bestPlayer.playerId]} />
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      <Card flush>
        {items.length === 0 ? (
          <div className="empty">Nessuna notizia.</div>
        ) : (
          <ul className="news-list" data-testid="news">
            {items.map((n, i) => {
              const p = n.playerIds?.[0] !== undefined ? game.players[n.playerIds[0]] : undefined;
              const team = n.teamIds?.[0] !== undefined ? game.teams[n.teamIds[0]] : undefined;
              return (
                <li key={i} className={n.teamIds?.includes(userId) ? 'mine' : undefined}>
                  <span className="n-icon">{ICON[n.kind]}</span>
                  {p ? <Face player={p} season={game.meta.season} colors={p.teamId !== null ? game.teams[p.teamId].colors : undefined} size={30} /> : team ? <Crest team={team} size={22} /> : null}
                  <span style={{ flex: 1 }}>{n.text}</span>
                  {p && (
                    <span className="small">
                      <PlayerLink player={p} short />
                    </span>
                  )}
                  {!p && team && <TeamLink team={team} short size={16} />}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
