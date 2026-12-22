/** The agency as a business: courses, licence, office, staff, taxes, loans, bankruptcy. MUTATES the state. */

import { AGENT, CALENDAR, EXAM, LICENCES, MONEY, OFFICES, SKILLS, STAFF } from '../config';
import { generateName, REGION_BY_ID } from '../generator/regions';
import { Rng } from '../rng';
import type { AgentSkillKey, AgentState, GameState, StaffMember, StaffRole } from '../types';
import { STAFF_ROLES } from '../types';
import { book, clientsOf, levelIndex, mandateOf, practise, practiceNeeded, seasonAccounts, sendMessage, skillOf, spendDays, worksIn } from './agent';
import { changeMorale } from './people';
import type { Outcome } from './recruit';
import { absoluteWeek } from './time';

const euro = (x: number) => `${Math.round(x).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`;
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const round10 = (x: number) => Math.round(x / 10) * 10;

// --- Courses --------------------------------------------------------------------

export function courseCost(a: Pick<AgentState, 'skills'>, key: AgentSkillKey): number {
  return round10(SKILLS.course.cost * Math.exp(SKILLS.course.growth * Math.max(0, a.skills[key] - AGENT.baseSkill)));
}

export function courseObstacle(state: GameState, key: AgentSkillKey): string | null {
  const a = state.agent;
  const now = absoluteWeek(state);
  if (a.skills[key] >= 100) return 'Non hai più nulla da imparare.';
  if (now < a.courseFrom) return `Il prossimo corso è tra ${a.courseFrom - now} settimane.`;
  if (a.time < SKILLS.course.days) return `Servono ${SKILLS.course.days} giorni.`;
  if (a.cash < courseCost(a, key)) return 'Non hai abbastanza soldi.';
  return null;
}

export function takeCourse(state: GameState, key: AgentSkillKey): Outcome {
  const obstacle = courseObstacle(state, key);
  if (obstacle) return { ok: false, reason: obstacle };
  const a = state.agent;
  spendDays(state, SKILLS.course.days);
  book(state, 'training', -courseCost(a, key), 'Corso di formazione');
  a.courseFrom = absoluteWeek(state) + SKILLS.course.cooldownWeeks;
  const before = a.skills[key];
  for (let i = 0; i < SKILLS.course.points; i++) practise(state, key, practiceNeeded(a.skills[key]));
  return { ok: true, message: `Il corso è servito: +${a.skills[key] - before}.` };
}

// --- Licence ---------------------------------------------------------------------

export function examChance(a: AgentState): number {
  return clamp(EXAM.base + skillOf(a, 'legal') * EXAM.perLegal - a.licence * EXAM.harder, EXAM.min, EXAM.max);
}

export function examObstacle(state: GameState): string | null {
  const a = state.agent;
  const next = LICENCES[a.licence + 1];
  const now = absoluteWeek(state);
  if (!next) return 'Hai già la licenza più alta.';
  if (a.reputation < next.reputation) return `Serve una reputazione di ${next.reputation}.`;
  if (now < a.examFrom) return `Puoi ripetere l’esame tra ${a.examFrom - now} settimane.`;
  if (a.time < EXAM.days) return `Servono ${EXAM.days} giorni.`;
  if (a.cash < next.cost) return 'Non hai abbastanza soldi per la tassa d’esame.';
  return null;
}

export function takeExam(state: GameState): Outcome {
  const obstacle = examObstacle(state);
  if (obstacle) return { ok: false, reason: obstacle };
  const a = state.agent;
  const chance = examChance(a);
  const now = absoluteWeek(state);
  spendDays(state, EXAM.days);
  book(state, 'licence', -LICENCES[a.licence + 1].cost, `Esame per la licenza ${LICENCES[a.licence + 1].id}`);
  practise(state, 'legal', SKILLS.practice.exam);
  if (!Rng.fromSeed(`${state.meta.seed}:esame:${now}`).chance(chance)) {
    a.examFrom = now + EXAM.cooldownWeeks;
    return { ok: false, reason: `Esame non superato: potrai riprovare tra ${EXAM.cooldownWeeks} settimane.` };
  }
  a.licence++;
  sendMessage(state, { kind: 'info', title: `Licenza ${LICENCES[a.licence].id}`, text: LICENCES[a.licence].abroad ? 'Ora puoi lavorare in tutti i paesi, se la tua reputazione lo permette.' : 'Ora puoi salire di livello e trattare con i club più importanti del tuo paese.' });
  return { ok: true, message: `Esame superato: hai la licenza ${LICENCES[a.licence].id}.` };
}

// --- Office ------------------------------------------------------------------------

export function officeObstacle(state: GameState, index: number): string | null {
  const a = state.agent;
  if (!OFFICES[index]) return 'Sede non disponibile.';
  if (index === a.office) return 'È la tua sede attuale.';
  if (a.staff.length > OFFICES[index].staff) return 'Hai troppi collaboratori per questa sede.';
  if (index > a.office && a.cash < OFFICES[index].setup) return 'Non hai abbastanza soldi.';
  return null;
}

/** Moves the agency: a bigger office has a setup cost, a smaller one does not. */
export function moveOffice(state: GameState, index: number): Outcome {
  const obstacle = officeObstacle(state, index);
  if (obstacle) return { ok: false, reason: obstacle };
  const a = state.agent;
  if (index > a.office) book(state, 'office', -OFFICES[index].setup, 'Allestimento della nuova sede');
  a.office = index;
  return { ok: true, message: index === 0 ? 'Torni a lavorare da casa.' : 'La nuova sede è pronta.' };
}

// --- Staff ---------------------------------------------------------------------------

export function staffSalary(skill: number): number {
  return round10(STAFF.salaryBase * Math.exp(STAFF.salaryGrowth * skill));
}

/** Who is looking for a job these weeks (from the seed: nothing to store). */
export function staffCandidates(state: GameState): StaffMember[] {
  const a = state.agent;
  const period = Math.floor(absoluteWeek(state) / STAFF.candidateWeeks);
  const S = STAFF.candidateSkill;
  const out: StaffMember[] = [];
  for (const role of STAFF_ROLES) {
    for (let i = 0; i < STAFF.candidates; i++) {
      const id = `${role}-${period}-${i}`;
      if (a.staff.some((s) => s.id === id)) continue;
      const rng = Rng.fromSeed(`${state.meta.seed}:personale:${id}`);
      const { firstName, lastName } = generateName(rng, REGION_BY_ID[a.country] ?? REGION_BY_ID.it);
      const skill = clamp(Math.round(S.base + a.reputation * S.perReputation + rng.normal(0, S.spread)), 5, 95);
      out.push({ id, role, name: `${firstName} ${lastName}`, skill, salary: staffSalary(skill), ...(role === 'scout' ? { country: a.country } : {}) });
    }
  }
  return out;
}

export function hireObstacle(state: GameState, role: StaffRole): string | null {
  const a = state.agent;
  if (a.staff.length >= OFFICES[a.office].staff) return a.office === 0 ? 'Ti serve un ufficio.' : 'Non c’è più posto in ufficio.';
  const same = a.staff.filter((s) => s.role === role).length;
  if (same >= (role === 'scout' ? STAFF.maxScouts : 1)) return 'Hai già qualcuno in questo ruolo.';
  if (a.cash < 0) return 'Il conto è in rosso.';
  return null;
}

export function hire(state: GameState, candidateId: string): Outcome {
  const c = staffCandidates(state).find((x) => x.id === candidateId);
  if (!c) return { ok: false, reason: 'Non è più disponibile.' };
  const obstacle = hireObstacle(state, c.role);
  if (obstacle) return { ok: false, reason: obstacle };
  state.agent.staff.push(c);
  return { ok: true, message: `${c.name} lavora con te: ${euro(c.salary)} a settimana.` };
}

export function dismiss(state: GameState, staffId: string): Outcome {
  const a = state.agent;
  const s = a.staff.find((x) => x.id === staffId);
  if (!s) return { ok: false, reason: 'Non lavora più con te.' };
  a.staff = a.staff.filter((x) => x !== s);
  book(state, 'staff', -s.salary * STAFF.severanceWeeks, `Liquidazione di ${s.name}`);
  return { ok: true, message: `${s.name} lascia l’agenzia.` };
}

export function assignScout(state: GameState, staffId: string, country: string): Outcome {
  const s = state.agent.staff.find((x) => x.id === staffId && x.role === 'scout');
  if (!s) return { ok: false, reason: 'Osservatore non trovato.' };
  if (!worksIn(state.agent, country)) return { ok: false, reason: 'Non puoi ancora lavorare in questo paese.' };
  s.country = country;
  return { ok: true, message: `${s.name} cambia paese dalla prossima settimana.` };
}

/** Skill of the person in a role (0 = nobody). */
export function staffSkill(a: Pick<AgentState, 'staff'>, role: StaffRole): number {
  return a.staff.find((s) => s.role === role)?.skill ?? 0;
}

/** Weekly cost of looking after the clients whose contracts the agent has negotiated. */
function assistance(a: AgentState): number {
  const yearly = a.deals.reduce((n, d) => n + (a.mandates.some((m) => m.playerId === d.playerId) ? d.salary * d.commission : 0), 0);
  return Math.round((yearly * MONEY.assistance) / CALENDAR.weeksPerYear);
}

/** Regular costs of a week. */
export function weeklyCosts(a: AgentState): { living: number; support: number; office: number; staff: number; loan: number; total: number } {
  const c = { living: AGENT.livingPerWeek, support: assistance(a), office: OFFICES[a.office].rent as number, staff: a.staff.reduce((n, s) => n + s.salary, 0), loan: a.loan ? Math.min(a.loan.left, a.loan.weekly) : 0 };
  return { ...c, total: c.living + c.support + c.office + c.staff + c.loan };
}

/** What the fitness coach and the mental coach do for the clients. */
export function staffWeek(state: GameState, rng: Rng): void {
  const a = state.agent;
  const fitness = staffSkill(a, 'preparatore');
  const mental = staffSkill(a, 'mental');
  for (const p of clientsOf(state)) {
    if (fitness > 0 && p.injury && p.injury.matchesRemaining > 1 && rng.chance(fitness * STAFF.injuryChance)) p.injury.matchesRemaining--;
    if (mental > 0) changeMorale(mandateOf(state, p.id)!, mental * STAFF.morale);
  }
}

// --- Taxes -----------------------------------------------------------------------------

/** Taxes on the profit of a season (loans do not count, taxes are not deducted). */
export function taxesFor(state: Pick<GameState, 'agent'>, season: number): { profit: number; tax: number } {
  const acc = seasonAccounts(state, season);
  const profit = Math.max(0, acc.income - acc.expenses - (acc.byCategory.tax ?? 0));
  let tax = 0;
  let from = 0;
  for (const b of MONEY.taxBrackets) {
    if (profit > from) tax += (Math.min(profit, b.upTo) - from) * b.rate;
    from = b.upTo;
  }
  return { profit, tax: Math.round(tax * (1 - staffSkill(state.agent, 'commercialista') * STAFF.taxSaving)) };
}

/** July: taxes on the past season and the yearly fee of the licence. */
export function yearlyDuties(state: GameState): void {
  const a = state.agent;
  const { profit, tax } = taxesFor(state, state.meta.season - 1);
  const fee = LICENCES[a.licence].fee;
  book(state, 'tax', -tax, 'Tasse sulla stagione passata');
  book(state, 'licence', -fee, `Iscrizione annuale all’albo (licenza ${LICENCES[a.licence].id})`);
  sendMessage(state, { kind: 'money', title: 'Tasse e iscrizione all’albo', text: `${tax > 0 ? `Su un utile di ${euro(profit)} hai pagato ${euro(tax)} di tasse. ` : 'Nessun utile, nessuna tassa. '}L’iscrizione all’albo costa ${euro(fee)}.` });
}

// --- Bank ------------------------------------------------------------------------------

export function maxLoan(a: AgentState): number {
  return MONEY.loanMax[levelIndex(a)];
}

export function weeklyInstalment(amount: number, weeks: number): number {
  return Math.ceil((amount * (1 + (MONEY.loanRate * weeks) / 52)) / weeks);
}

export function takeBankLoan(state: GameState, amount: number, weeks: number): Outcome {
  const a = state.agent;
  if (a.loan) return { ok: false, reason: 'Hai già un prestito da restituire.' };
  if (!(amount > 0) || amount > maxLoan(a) || !MONEY.loanWeeks.includes(weeks)) return { ok: false, reason: `La banca presta al massimo ${euro(maxLoan(a))}.` };
  const weekly = weeklyInstalment(amount, weeks);
  a.loan = { left: weekly * weeks, weekly };
  book(state, 'loan', amount, 'Prestito della banca');
  return { ok: true, message: `Ricevi ${euro(amount)}: restituirai ${euro(weekly)} a settimana.` };
}

export function repayBankLoan(state: GameState): Outcome {
  const a = state.agent;
  if (!a.loan) return { ok: false, reason: 'Non hai prestiti.' };
  if (a.cash < a.loan.left) return { ok: false, reason: 'Non hai abbastanza soldi per estinguerlo.' };
  book(state, 'loan', -a.loan.left, 'Prestito estinto');
  a.loan = null;
  return { ok: true, message: 'Prestito estinto.' };
}

/** Weekly payments: living, assistance, rent, wages, bank. */
export function payWeek(state: GameState): void {
  const a = state.agent;
  const c = weeklyCosts(a);
  book(state, 'living', -c.living, 'Spese quotidiane');
  book(state, 'support', -c.support, 'Assistenza agli assistiti');
  book(state, 'office', -c.office, 'Affitto della sede');
  book(state, 'staff', -c.staff, 'Stipendi dei collaboratori');
  if (a.loan) {
    book(state, 'loan', -c.loan, 'Rata del prestito');
    a.loan.left -= c.loan;
    if (a.loan.left <= 0) a.loan = null;
  }
}

/** Too many weeks in the red close the agency. */
export function checkBankruptcy(state: GameState): void {
  const a = state.agent;
  if (a.cash >= 0) {
    a.redWeeks = 0;
    return;
  }
  a.redWeeks++;
  if (a.redWeeks >= MONEY.redWeeks) {
    a.over = { season: state.meta.season, week: state.meta.week };
    sendMessage(state, { kind: 'money', title: 'Fallimento', text: 'La banca chiude il conto e la federazione ritira la licenza. La tua carriera finisce qui.' });
  } else if (MONEY.redWarnings.includes(a.redWeeks)) {
    const left = MONEY.redWeeks - a.redWeeks;
    sendMessage(state, { kind: 'money', title: 'Conto in rosso', text: `Hai ${left} ${left === 1 ? 'settimana' : 'settimane'} per tornare in positivo, poi l’agenzia fallisce. Firma un contratto, taglia le spese o chiedi un prestito in Finanze.` });
  }
}
