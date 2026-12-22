import { parseTypedValues, type TypedValues } from './typed-value';

/** Who started an execution: a person of the workspace, a key, or a user of a key (`appUser`, then `keyId` and `userId` say which). */
export type ExecutionStarterKind = 'person' | 'key' | 'appUser';

/** One execution of a list (`GET /api/v1/executions`): what runs, its state, who started it, and what it waits on. */
export interface ExecutionListItem {
  executionId: string;
  entityId?: string;
  /** The name of what runs, as it is now; absent once it is deleted. */
  entityName?: string;
  entityKind?: string;
  state: string;
  createdAt?: string;
  updatedAt?: string;
  spaceId?: string;
  /** What started it when no one did (a schedule: `schedule:<id>`). */
  origin?: string;
  /** The name of who started it. */
  startedBy?: string;
  startedById?: string;
  startedByKind?: ExecutionStarterKind;
  /** The key a user of a key started it through. */
  keyId?: string;
  /** The id in the app of the user of a key who started it, as the app gave it to `keys.userToken()`. */
  userId?: string;
  /** `started` (the caller's), `reply` or `read` (shared with them); absent when seen with the right to see others'. */
  participation?: string;
  /** Its run now. */
  runId?: string;
  /** Its conversations, by channel (`chat` → its thread id): where a message is posted into it. */
  channels: Record<string, string>;
  /** What it is about, from what started it. */
  subject?: string;
  /** The latest question it waits on, and how many it waits on. */
  question?: string;
  questions: number;
  /** Why it failed. */
  error?: string;
  /**
   * The fields its application gave it (its VibeApp Context, see `startExecution({ vibeApp })`), with their types: what it works on
   * (a client), found back without writing it in a message.
   */
  vibeApp?: TypedValues;
}

/** A page of executions, newest first: `total` counts all those the filters keep. */
export interface ExecutionPage {
  executions: ExecutionListItem[];
  total: number;
  skip: number;
  take?: number;
}

/** What executions to list: each filter given narrows it. */
export interface ExecutionListQuery {
  /** In one of these states (`active`, `paused`, `completed`, `failed`, `cancelled`…). */
  states?: string[];
  /** Of this agent, team or workflow. */
  entityId?: string;
  /** Started by this user of a key (their id in the app). */
  userId?: string;
  /** Started through this key. */
  keyId?: string;
  /** Started from (included) / before (excluded) these instants: a `Date` or an ISO 8601 text. */
  from?: Date | string;
  to?: Date | string;
  /** A page: how many to pass, how many to give (all when absent). */
  skip?: number;
  take?: number;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

export function parseExecutionListItem(json: Record<string, unknown>): ExecutionListItem {
  const channels: Record<string, string> = {};
  const raw = json['channels'];
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'string') channels[k] = v;
  }
  const kind = text(json['startedByKind']);
  return {
    executionId: String(json['executionId'] ?? '').trim(),
    entityId: text(json['entityId']),
    entityName: text(json['entityName']),
    entityKind: text(json['entityKind']),
    state: String(json['state'] ?? '').trim(),
    createdAt: text(json['createdAt']),
    updatedAt: text(json['updatedAt']),
    spaceId: text(json['spaceId']),
    origin: text(json['origin']),
    startedBy: text(json['startedBy']),
    startedById: text(json['startedById']),
    startedByKind: kind === 'person' || kind === 'key' || kind === 'appUser' ? kind : undefined,
    keyId: text(json['keyId']),
    userId: text(json['userId']),
    participation: text(json['participation']),
    runId: text(json['runId']),
    channels,
    subject: text(json['subject']),
    question: text(json['question']),
    questions: typeof json['questions'] === 'number' ? json['questions'] : 0,
    error: text(json['error']),
    vibeApp: vibeAppOf(json['vibeApp']),
  };
}

// The fields given, when they read as named values; none otherwise.
function vibeAppOf(json: unknown): TypedValues | undefined {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return undefined;
  try {
    return parseTypedValues(json);
  } catch {
    return undefined;
  }
}

export function parseExecutionPage(json: Record<string, unknown>): ExecutionPage {
  const items = Array.isArray(json['executions']) ? (json['executions'] as unknown[]) : [];
  const executions = items.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e)).map(parseExecutionListItem);
  return {
    executions,
    total: typeof json['total'] === 'number' ? json['total'] : executions.length,
    skip: typeof json['skip'] === 'number' ? json['skip'] : 0,
    take: typeof json['take'] === 'number' ? json['take'] : undefined,
  };
}
