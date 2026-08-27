import { DmlSession, DmlSessionStatus } from './types';

/**
 * Legal session state transitions. QUEUED → PARSING → PLANNING → RUNNING is
 * the happy path; HUMAN_GATE pauses RUNNING; terminal states have no exits.
 */
const TRANSITIONS: Record<DmlSessionStatus, DmlSessionStatus[]> = {
  QUEUED: ['PARSING', 'PLANNING', 'RUNNING', 'FAILED', 'ABORTED'],
  PARSING: ['PLANNING', 'FAILED', 'ABORTED'],
  PLANNING: ['RUNNING', 'FAILED', 'ABORTED'],
  RUNNING: ['HUMAN_GATE', 'WAITING_COOLDOWN', 'REPORTING', 'FAILED', 'ABORTED'],
  HUMAN_GATE: ['RUNNING', 'FAILED', 'ABORTED'],
  WAITING_COOLDOWN: ['RUNNING', 'FAILED', 'ABORTED'],
  REPORTING: ['COMPLETED', 'FAILED', 'ABORTED'],
  COMPLETED: [],
  FAILED: [],
  ABORTED: [],
};

export function canTransition(from: DmlSessionStatus, to: DmlSessionStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transition(session: DmlSession, to: DmlSessionStatus): void {
  if (!canTransition(session.status, to)) {
    throw new Error(`Illegal session transition: ${session.status} → ${to}`);
  }
  session.status = to;
  session.updatedAt = Date.now();
  if (to === 'COMPLETED' || to === 'FAILED' || to === 'ABORTED') {
    session.completedAt = Date.now();
  }
}

/**
 * Session store. In-memory for now: this deployment's firebase-admin instance
 * only verifies ID tokens (no service-account credentials), so server-side
 * Firestore writes are not available. The interface is persistence-shaped so a
 * Firestore adapter can replace it without touching the engine.
 */
export interface DmlSessionStore {
  save(session: DmlSession): Promise<void>;
  get(id: string): Promise<DmlSession | null>;
}

export class InMemorySessionStore implements DmlSessionStore {
  private sessions = new Map<string, DmlSession>();

  async save(session: DmlSession): Promise<void> {
    this.sessions.set(session.id, session);
  }

  async get(id: string): Promise<DmlSession | null> {
    return this.sessions.get(id) ?? null;
  }
}
