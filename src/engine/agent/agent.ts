/** The agent: creation, career level, accounts, messages. These functions MUTATE the state. */

import { AGENT, FOREIGN_REPUTATION, LICENCES, LIMITS, OFFICES, SKILLS, STAFF } from '../config';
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
  /** Name of the agency (empty: made from the surname). */
  agency?: string;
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

export function defaultAgencyName(lastName: string): string {
  return `Agenzia ${lastName}`.slice(0, AGENT.agencyNameMax);
}

function cleanAgencyName(name: string | undefined): string {
  return (name ?? '').replace(/\s+/g, ' ').trim().slice(0, AGENT.agencyNameMax).trim();
}

/** Changes the name of the agency. */
export function renameAgency(state: GameState, name: string): { ok: true; message: string } | { ok: false; reason: string } {
  const clean = cleanAgencyName(name);
  if (!clean) return { ok: false, reason: 'Scrivi un nome per l’agenzia.' };
  state.agent.agency = clean;
  return { ok: true, message: `La tua agenzia ora si chiama ${clean}.` };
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
    agency: cleanAgencyName(opts.agency) || defaultAgencyName(opts.lastName.trim() || DEFAULT_AGENT.lastName),
    background: opts.background,
    skills: start.skills,
    reputation: start.reputation,
    countryReputation: { [country]: start.reputation },
    cash: start.cash,
    done: {},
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
    coachRelations: {},
    talks: [],
    contacts: {},
    favours: [],
    refusals: {},
    signed: 0,
    ...freshAgency(),
    ...freshMarket(),
    tutorial: { read: [], hidden: false },
    messages: [],
    ledger: [],
    cashHistory: [{ season, week: 1, cash: start.cash }],
    nextId: 1,
  };
}

/** Everything about scouting, office, staff, licence, goals and debts, as at the start of a career. */
export function freshAgency(): Pick<AgentState, 'practice' | 'courseFrom' | 'examFrom' | 'seen' | 'watching' | 'observed' | 'licence' | 'office' | 'staff' | 'goals' | 'milestones' | 'loan' | 'redWeeks'> {
  return { practice: {}, courseFrom: 0, examFrom: 0, seen: {}, watching: [], observed: 0, licence: 0, office: 0, staff: [], goals: [], milestones: [], loan: null, redWeeks: 0 };
}

/** Sponsors, rivals and discipline, as at the start of a career (the rivals are created with the world). */
export function freshMarket(): Pick<AgentState, 'sponsorOffers' | 'sponsors' | 'sponsored' | 'sponsorSearches' | 'rivals' | 'discipline'> {
  return { sponsorOffers: [], sponsors: [], sponsored: 0, sponsorSearches: [], rivals: [], discipline: { points: 0, suspendedUntil: 0, log: [] } };
}

export function agentName(a: Pick<AgentState, 'firstName' | 'lastName'>): string {
  return `${a.firstName} ${a.lastName}`;
}

type Standing = Pick<AgentState, 'reputation'> & Partial<Pick<AgentState, 'licence'>>;

/** Career level by reputation alone (index of AGENT.levels). */
export function reputationLevel(reputation: number): number {
  let i = 0;
  while (i + 1 < AGENT.levels.length && reputation >= AGENT.levels[i + 1].reputation) i++;
  return i;
}

/** Index of the current career level in AGENT.levels: the licence can hold it back. */
export function levelIndex(a: Standing): number {
  return Math.min(reputationLevel(a.reputation), a.licence === undefined ? AGENT.levels.length : LICENCES[a.licence].maxLevel);
}

export function agentLevel(a: Standing) {
  return AGENT.levels[levelIndex(a)];
}

/** Clients the agency can follow: career level, office and staff. */
export function clientCapacity(a: AgentState): number {
  return agentLevel(a).clients + OFFICES[a.office].clients + a.staff.length * STAFF.clientsPerPerson;
}

/** Reputation the agent enjoys in a country: abroad he has to make a name for himself. */
export function reputationIn(a: AgentState, country: string): number {
  return country === a.country ? a.reputation : Math.max(a.countryReputation[country] ?? 0, a.reputation * FOREIGN_REPUTATION);
}

/** Career level that counts in a country. */
export function levelIn(a: AgentState, country: string) {
  return country === a.country ? agentLevel(a) : agentLevel({ reputation: reputationIn(a, country), licence: a.licence });
}

/** A skill of the agency: the agent's own plus the help of his staff. */
export function skillOf(a: AgentState, key: AgentSkillKey): number {
  let s = a.skills[key];
  for (const m of a.staff) s += m.skill * (STAFF.skillShare[m.role]?.[key] ?? 0);
  return Math.min(100, s);
}

/** Practice needed to gain the next point of a skill. */
export function practiceNeeded(skill: number): number {
  return SKILLS.need.base + SKILLS.need.perPoint * skill;
}

/** Doing things makes the agent better at them. */
export function practise(state: Pick<GameState, 'agent'>, key: AgentSkillKey, amount: number): void {
  const a = state.agent;
  let p = (a.practice[key] ?? 0) + amount;
  while (a.skills[key] < 100 && p >= practiceNeeded(a.skills[key])) {
    p -= practiceNeeded(a.skills[key]);
    a.skills[key]++;
  }
  a.practice[key] = Math.round(p * 100) / 100;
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
  return country === a.country || (agentLevel(a).abroad && LICENCES[a.licence].abroad);
}

export function changeTrust(m: Mandate, delta: number): void {
  m.trust = clamp(m.trust + delta, 0, 100);
}

export function gainReputation(state: GameState, amount: number, country: string): void {
  const a = state.agent;
  const F = AGENT.reputationFade;
  // Losses are felt in full.
  const fade = (from: number) => (amount > 0 ? F.scale * Math.max(0, 1 - from / F.full) : 1);
  const known = a.countryReputation[country] ?? 0;
  a.countryReputation[country] = clamp(known + amount * AGENT.reputationGain.country * fade(known), 0, 100);
  a.reputation = clamp(a.reputation + amount * fade(a.reputation), 0, 100);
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
    out.byCategory[e.category] = (out.byCategory[e.category] ?? 0) + e.amount;
    // Borrowed money is neither income nor an expense.
    if (e.category === 'loan') continue;
    if (e.amount > 0) out.income += e.amount;
    else out.expenses -= e.amount;
  }
  return out;
}

export function recordCash(state: GameState): void {
  const a = state.agent;
  a.cashHistory.push({ season: state.meta.season, week: state.meta.week, cash: a.cash });
  if (a.cashHistory.length > AGENT.historyWeeks) a.cashHistory = a.cashHistory.slice(-AGENT.historyWeeks);
}

export type LimitedAction = keyof typeof LIMITS;

const LIMIT_REACHED: Record<LimitedAction, string> = {
  meeting: `Hai già fatto ${LIMITS.meeting} incontri questa settimana.`,
  visit: `Hai già osservato ${LIMITS.visit} giocatori questa settimana.`,
  match: `Hai già scelto ${LIMITS.match} partite questa settimana.`,
  proposal: `Hai già fatto ${LIMITS.proposal} proposte ai club questa settimana.`,
  contact: `Hai già contattato ${LIMITS.contact} persone questa settimana.`,
  pact: 'Hai già proposto una tregua questa settimana.',
  request: `Hai già fatto ${LIMITS.request} richieste in questa trattativa: riprendila la prossima settimana.`,
};

const doneKey = (action: LimitedAction, target?: number) => (target === undefined ? action : `${action}:${target}`);

/** Times an action can still be done this week (`target`: the negotiation, for the requests). */
export function actionsLeft(state: Pick<GameState, 'agent'>, action: LimitedAction, target?: number): number {
  return Math.max(0, LIMITS[action] - (state.agent.done[doneKey(action, target)] ?? 0));
}

/** Why an action cannot be repeated this week (null = it can). */
export function limitObstacle(state: Pick<GameState, 'agent'>, action: LimitedAction, target?: number): string | null {
  return actionsLeft(state, action, target) > 0 ? null : LIMIT_REACHED[action];
}

export function countAction(state: GameState, action: LimitedAction, target?: number): void {
  const key = doneKey(action, target);
  state.agent.done[key] = (state.agent.done[key] ?? 0) + 1;
}

