import type { TypedValues } from '../domain/typed-value.js';
import { AgentivityHttpCore } from '../http-core.js';
import { ApiException } from '../api-contract.js';
import {
  type ExecutionRecord,
  type HilPendingResponse,
  type HilRespondResult,
  type ImageAttachmentInput,
  type SessionStartedResponse,
  parseExecutionRecord,
  parseHilPendingResponse,
  parseHilRespondResult,
  parseSessionStartedResponse,
} from '../domain/entity-models.js';
import { parseExecutionStatuses, type ExecutionStatuses } from '../domain/execution-status-models.js';
import { parseExecutionPage, type ExecutionListQuery, type ExecutionPage } from '../domain/execution-list-models.js';

/** How long a message waits, in all, for the turn of its conversation to finish, and how often it asks again. */
const TURN_WAIT_MS = 30_000;
const TURN_RETRY_MS = 1_500;

/**
 * Execution lifecycle endpoints: start, questions to a person, and SSE streams.
 *
 * "Execution" is the user-facing, launched concept (`POST /api/v1/executions`);
 * a "run" is an internal engine-level detail — one execution can contain a tree
 * of runs (e.g. a team's per-member turns).
 */
export class RunsApi {
  private readonly c: AgentivityHttpCore;

  constructor(c: AgentivityHttpCore) {
    this.c = c;
  }

  // ---------------------------------------------------------------------------
  // Unified execution start — POST /api/v1/executions
  // ---------------------------------------------------------------------------

  async startExecution(args: {
    entityId: string;
    input: string;
    executionId?: string;
    enableHil?: boolean;
    maxAgentIterations?: number;
    /** Images attached to this turn (vision) — agent-kind executions only for now. */
    images?: ImageAttachmentInput[];
    /** How long a message in a conversation whose turn is still finishing waits for it, in all (30 s by default; 0 refuses at once). */
    waitForTurnMs?: number;
    /** Values sent with this turn, each with its type (a photo, a number…): an agent is given them as they are, every member of a team too. */
    values?: TypedValues;
    /**
     * The fields of its VibeApp Context (see `VibeAppContext`): what the application knows and it reads as `{{vibeapp.<field>}}` (a
     * client id), never written in the conversation. Given again, a field takes its new value. A field it does not read is refused
     * (`vibeapp_unknown_field`), one of another type too (`vibeapp_wrong_type`).
     */
    vibeApp?: TypedValues;
    /**
     * Tried without its application (a studio, a desk): each needed field of its VibeApp Context that is not given takes the demo value
     * its setting says. An application gives its own values and leaves this unset.
     */
    vibeAppDemo?: boolean;
  }): Promise<SessionStartedResponse> {
    const entityId = this.c.requireNormalizedId(args.entityId, 'Entity id');
    const body: Record<string, unknown> = {
      entityId,
      input: args.input,
      executionId: args.executionId?.trim() || undefined,
      enableHil: args.enableHil ?? false,
    };
    if (args.maxAgentIterations != null) body['maxAgentIterations'] = args.maxAgentIterations;
    if (args.images && args.images.length > 0) body['images'] = args.images;
    if (args.values && Object.keys(args.values).length > 0) body['values'] = args.values;
    if (args.vibeApp && Object.keys(args.vibeApp).length > 0) body['vibeApp'] = args.vibeApp;
    if (args.vibeAppDemo) body['vibeAppDemo'] = true;

    // A turn that has given its reply may still be finishing (a team writes down what was said): the message waits for it and is
    // sent again, since a refusal ran nothing. A turn that waits for an answer is refused at once, as one still at work after the wait.
    const startedAt = Date.now();
    for (;;) {
      try {
        const data = await this.c.post<Record<string, unknown>>(AgentivityHttpCore.v1('/executions'), body);
        return parseSessionStartedResponse(data ?? {});
      } catch (error) {
        const finishing = body['executionId'] && error instanceof ApiException && error.code === 'execution_busy' && error.context?.['waiting'] !== true;
        if (!finishing || Date.now() - startedAt + TURN_RETRY_MS > (args.waitForTurnMs ?? TURN_WAIT_MS)) throw error;
        await new Promise<void>((resolve) => setTimeout(resolve, TURN_RETRY_MS));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Execution lifecycle — POST /api/v1/executions/{executionId}/...
  // ---------------------------------------------------------------------------

  async cancelExecution(executionId: string): Promise<void> {
    await this.c.post<void>(AgentivityHttpCore.v1(`/executions/${executionId}/cancel`));
  }

  /** Closes a conversation, on purpose: from then on a message in it is refused (`execution_ended`). */
  async closeExecution(executionId: string): Promise<void> {
    await this.c.post<void>(AgentivityHttpCore.v1(`/executions/${executionId}/close`));
  }

  /**
   * Gives the execution `executionId` fields of its VibeApp Context, without a message (one known once it goes on: a client just
   * made). Given again, a field takes its new value. `PUT /api/v1/executions/{executionId}/vibeapp`.
   */
  async setVibeApp(executionId: string, fields: TypedValues): Promise<void> {
    const normalized = this.c.requireNormalizedId(executionId, 'Execution id');
    await this.c.put<void>(AgentivityHttpCore.v1(`/executions/${normalized}/vibeapp`), fields);
  }

  async pauseExecution(executionId: string): Promise<void> {
    await this.c.post<void>(AgentivityHttpCore.v1(`/executions/${executionId}/pause`));
  }

  async unpauseExecution(executionId: string): Promise<void> {
    await this.c.post<void>(AgentivityHttpCore.v1(`/executions/${executionId}/unpause`));
  }

  // ---------------------------------------------------------------------------
  // Questions of an execution — GET /api/v1/executions/{executionId}/hil/pending
  //                             POST /api/v1/executions/{executionId}/respond
  // ---------------------------------------------------------------------------

  async fetchPendingHil(executionId: string): Promise<HilPendingResponse> {
    const normalized = this.c.requireNormalizedId(executionId, 'Execution id');
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/executions/${normalized}/hil/pending`));
    return parseHilPendingResponse(data ?? {});
  }

  /**
   * Answers the question `requestId` of the execution `executionId`, whatever the channel it was asked through (chat,
   * form, widget…). Several questions can wait at once: the one answered is named, and the platform takes up again the
   * run that asked it. The answer is kept in the conversation the question was asked in; `source` is `'widget'` when a
   * widget gave it (the widget shows the answer itself, so the chat does not show it again).
   */
  async submitHilResponse(args: { executionId: string; requestId: string; response: string; source?: string; values?: TypedValues }): Promise<HilRespondResult> {
    const normalizedExecution = this.c.requireNormalizedId(args.executionId, 'Execution id');
    const normalizedRequest = this.c.requireNormalizedId(args.requestId, 'Request id');
    const body: Record<string, unknown> = { requestId: normalizedRequest };
    if (args.response.trim()) body['response'] = args.response;
    if (args.source) body['source'] = args.source;
    // The values of the answer, each with its type (a photo, a number…): the step that asked is given them as they are.
    if (args.values && Object.keys(args.values).length > 0) body['values'] = args.values;
    const data = await this.c.post<Record<string, unknown>>(AgentivityHttpCore.v1(`/executions/${normalizedExecution}/respond`), body);
    return parseHilRespondResult(data ?? {});
  }

  // ---------------------------------------------------------------------------
  // Executions, filtered — GET /api/v1/executions?state=&entity=&userId=&keyId=&from=&to=&skip=&take=
  // ---------------------------------------------------------------------------

  /**
   * The executions the caller may see, newest first, a page at a time: by state, by agent/team/workflow, by the user of a key who
   * started them (`userId`, with `keyId`), by when they were started. Each says who started it (`userId` and `keyId` for a user of a
   * key), the question it waits on and its conversations (`channels.chat`). A user of a key only ever sees their own.
   */
  async listExecutions(query: ExecutionListQuery = {}): Promise<ExecutionPage> {
    const instant = (v: Date | string | undefined) => (v instanceof Date ? v.toISOString() : v?.trim() || undefined);
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1('/executions'), {
      query: {
        state: query.states && query.states.length > 0 ? query.states : undefined,
        entity: query.entityId?.trim() || undefined,
        userId: query.userId?.trim() || undefined,
        keyId: query.keyId?.trim() || undefined,
        from: instant(query.from),
        to: instant(query.to),
        skip: query.skip,
        take: query.take,
      },
    });
    return parseExecutionPage(data ?? {});
  }

  // ---------------------------------------------------------------------------
  // Executions by entity — GET /api/v1/executions?entityId={id}
  // ---------------------------------------------------------------------------

  async fetchExecutionsByEntityId(entityId: string): Promise<ExecutionRecord[]> {
    const normalizedId = this.c.requireNormalizedId(entityId, 'Entity id');
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1('/executions'), {
      query: { entityId: normalizedId },
    });
    const items = Array.isArray(data?.['executions']) ? (data!['executions'] as unknown[]) : [];
    return items.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object').map(parseExecutionRecord);
  }

  // ---------------------------------------------------------------------------
  // Execution record — GET /api/v1/executions/{executionId}
  // Returns channels (channelType → threadId) and execution metadata.
  // ---------------------------------------------------------------------------

  async fetchExecution(executionId: string): Promise<ExecutionRecord | undefined> {
    const normalized = this.c.requireNormalizedId(executionId, 'Execution id');
    try {
      const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/executions/${normalized}`));
      return data ? parseExecutionRecord(data) : undefined;
    } catch {
      return undefined;
    }
  }

  // ---------------------------------------------------------------------------
  // Live step statuses — GET /api/v1/executions/{executionId}/progress
  // The authoritative per-step state (workflow nodes, team members) of any execution: valid on a fresh run,
  // after a reconnect and when reopening an old execution — unlike stream events, which are not replayed.
  // ---------------------------------------------------------------------------

  /** `undefined` when it cannot be read now; `null` when this key may not read it (a key for a web page): asking again is pointless. */
  async fetchExecutionStatuses(executionId: string): Promise<ExecutionStatuses | undefined | null> {
    const normalized = this.c.requireNormalizedId(executionId, 'Execution id');
    try {
      const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/executions/${normalized}/progress`), { dataBody: true });
      return data ? parseExecutionStatuses(data) : undefined;
    } catch (error) {
      return error instanceof ApiException && (error.httpStatus === 401 || error.httpStatus === 403) ? null : undefined;
    }
  }

  // ---------------------------------------------------------------------------
  // Unified cancel — POST /api/v1/runs/{runId}/cancel
  // ---------------------------------------------------------------------------

  async cancelRun(runId: string): Promise<void> {
    const normalizedRunId = this.c.requireNormalizedId(runId, 'Run id');
    await this.c.post<void>(AgentivityHttpCore.v1(`/runs/${normalizedRunId}/cancel`));
  }

  // ---------------------------------------------------------------------------
  // SSE stream — raw Response, feed into AgUiSseChannel via AgentivityHttpCore.openStream
  // ---------------------------------------------------------------------------

  openEventStream(path: string, options?: { lastEventId?: string; signal?: AbortSignal }): Promise<Response> {
    return this.c.openStream(path, options);
  }
}
