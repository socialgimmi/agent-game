/** The agent: creation, career level, accounts, messages. These functions MUTATE the state. */

import { AGENT } from '../config';
import { LEAGUE_BY_ID } from '../leagues/leagues';
import {
  AGENT_SKILLS,
  USER_AGENT,
  type AgentBackground,
  type AgentMessage,
  type AgentSkillKey,
  type AgentState,
  type FinanceCategory,
  type GameState,
  type Mandate,
  type Player,
  type Team,
} from '../types';

export interface NewAgentOptions {
  firstName: string;
  lastName: string;
  age: number;
  regionId: string;
  country: string;
  city: string;
  background: AgentBackground;
}

export const DEFAULT_AGENT: NewAgentOptions = {
  firstName: 'Alex',
  lastName: 'Rossi',
  age: 30,
  regionId: 'it',
  country: 'it',
  city: 'Milano',
  background: 'exCalciatore',
};

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** Skills, cash and reputation a background starts with. */
export function startingProfile(background: AgentBackground): { skills: Record<AgentSkillKey, number>; cash: number; reputation: number } {
  const b = AGENT.backgrounds[background];
  const skills = Object.fromEntries(AGENT_SKILLS.map((k) => [k, clamp(AGENT.baseSkill + (b.skills[k] ?? 0), 1, 100)])) as Record<AgentSkillKey, number>;
  return { skills, cash: AGENT.baseCash + b.cash, reputation: AGENT.baseReputation + b.reputation };
}

export function createAgent(opts: NewAgentOptions, season: number): AgentState {
  const country = AGENT.cities[opts.country] ? opts.country : 'it';
  const cities = AGENT.cities[country].map(([name]) => name);
  const start = startingProfile(opts.background);
  return {
    firstName: opts.firstName.trim() || DEFAULT_AGENT.firstName,
    lastName: opts.lastName.trim() || DEFAULT_AGENT.lastName,
    birthYear: season - clamp(Math.round(opts.age) || DEFAULT_AGENT.age, AGENT.ageMin, AGENT.ageMax),
    regionId: opts.regionId,
    country,
    city: cities.includes(opts.city) ? opts.city : cities[0],
    background: opts.background,
    skills: start.skills,
    reputation: start.reputation,
    countryReputation: { [country]: start.reputation },
    cash: start.cash,
    time: AGENT.daysPerWeek,
    mandates: [],
    deals: [],
    offers: [],
    searches: [],
    loanSearches: [],
    buzz: [],
    events: [],
    relations: {},
    directorChanges: {},
    sellOns: [],
    refusals: {},
    signed: 0,
    messages: [],
    ledger: [],
    cashHistory: [{ season, week: 1, cash: start.cash }],
    nextId: 1,
  };
}

export function agentName(a: Pick<AgentState, 'firstName' | 'lastName'>): string {
  return `${a.firstName} ${a.lastName}`;
}

/** Index of the current career level in AGENT.levels. */
export function levelIndex(a: Pick<AgentState, 'reputation'>): number {
  let i = 0;
  while (i + 1 < AGENT.levels.length && a.reputation >= AGENT.levels[i + 1].reputation) i++;
  return i;
}

export function agentLevel(a: Pick<AgentState, 'reputation'>) {
  return AGENT.levels[levelIndex(a)];
}

export function clientCapacity(a: Pick<AgentState, 'reputation'>): number {
  return agentLevel(a).clients;
}

export function isClient(p: Pick<Player, 'agentId'>): boolean {
  return p.agentId === USER_AGENT;
}

export function mandateOf(state: Pick<GameState, 'agent'>, playerId: number): Mandate | undefined {
  return state.agent.mandates.find((m) => m.playerId === playerId);
}

export function clientsOf(state: Pick<GameState, 'agent' | 'players'>): Player[] {
  return state.agent.mandates.map((m) => state.players[m.playerId]).filter((p): p is Player => !!p);
}

export function teamCountryOf(team: Pick<Team, 'leagueId'>): string {
  return LEAGUE_BY_ID[team.leagueId]?.country ?? 'it';
}

/** Zone of the agent's city (Italy only). */
export function agentZone(a: Pick<AgentState, 'country' | 'city'>): 'N' | 'C' | 'S' | undefined {
  return AGENT.cities[a.country]?.find(([name]) => name === a.city)?.[1];
}

/** Clubs around the agent's home town (for foreign cities, the whole country counts as home). */
export function isLocalClub(a: AgentState, team: Team): boolean {
  if (teamCountryOf(team) !== a.country) return false;
  const zone = agentZone(a);
  return zone === undefined || team.zone === undefined || team.zone === zone;
}

/** Whether the agent can work in a country at his career level. */
export function worksIn(a: AgentState, country: string): boolean {
  return country === a.country || agentLevel(a).abroad;
}

export function changeTrust(m: Mandate, delta: number): void {
  m.trust = clamp(m.trust + delta, 0, 100);
}

export function gainReputation(state: GameState, amount: number, country: string): void {
  const a = state.agent;
  a.reputation = clamp(a.reputation + amount, 0, 100);
  a.countryReputation[country] = clamp((a.countryReputation[country] ?? 0) + amount * AGENT.reputationGain.country, 0, 100);
}

/** Records money coming in (positive) or going out (negative). */
export function book(state: GameState, category: FinanceCategory, amount: number, text: string, playerId?: number): void {
  const rounded = Math.round(amount);
  if (rounded === 0) return;
  state.agent.cash += rounded;
  state.agent.ledger.push({ season: state.meta.season, week: state.meta.week, category, amount: rounded, text, ...(playerId !== undefined ? { playerId } : {}) });
}

export type MessageInput = Omit<AgentMessage, 'id' | 'season' | 'week' | 'read'>;

export function sendMessage(state: GameState, msg: MessageInput): void {
  const a = state.agent;
  a.messages.push({ ...msg, id: a.nextId++, season: state.meta.season, week: state.meta.week, read: false });
  if (a.messages.length > AGENT.messagesKept) a.messages = a.messages.slice(-AGENT.messagesKept);
}

export function markRead(state: GameState, id?: number): void {
  for (const m of state.agent.messages) if (id === undefined || m.id === id) m.read = true;
}

/** Income and expenses of a season by category. */
export function seasonAccounts(state: Pick<GameState, 'agent'>, season: number): { income: number; expenses: number; byCategory: Partial<Record<FinanceCategory, number>> } {
  const out = { income: 0, expenses: 0, byCategory: {} as Partial<Record<FinanceCategory, number>> };
  for (const e of state.agent.ledger) {
    if (e.season !== season) continue;
    if (e.amount > 0) out.income += e.amount;
    else out.expenses -= e.amount;
    out.byCategory[e.category] = (out.byCategory[e.category] ?? 0) + e.amount;
  }
  return out;
}

export function recordCash(state: GameState): void {
  const a = state.agent;
  a.cashHistory.push({ season: state.meta.season, week: state.meta.week, cash: a.cash });
  if (a.cashHistory.length > AGENT.historyWeeks) a.cashHistory = a.cashHistory.slice(-AGENT.historyWeeks);
}

/** Uses working days of the week. False if there are not enough left. */
export function spendDays(state: GameState, days: number): boolean {
  if (state.agent.time < days) return false;
  state.agent.time -= days;
  return true;
}

