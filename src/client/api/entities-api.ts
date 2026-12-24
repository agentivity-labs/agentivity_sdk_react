import { AgentivityHttpCore } from '../http-core.js';
import { type EntityUnit, parseEntityUnit } from '../domain/entity-models.js';
import { parseAgentSummary, parseAgenticBrowseCurrent, parseAgenticFolder, parseCatalogBrowseItem, type AgentSummary, type AgenticBrowseLevel } from '../domain/agent-models.js';
import { parseTeam, type Team } from '../domain/team-folder-models.js';
import { parseTeamStructure, type TeamStructure } from '../domain/team-definition-models.js';
import { parseWorkflowEntity, type WorkflowEntity } from '../domain/workflow-models.js';
import { parseWorkflowGraph, type WorkflowGraphStructure } from '../domain/workflow-graph-models.js';
import { parseFaces, type AgentivityFaces } from '../domain/face-models.js';
import { parseVibeAppContext, type VibeAppContext } from '../domain/vibeapp-context-models.js';

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecords(value: unknown): Record<string, unknown>[] {
  return asArray(value).filter((e): e is Record<string, unknown> => !!e && typeof e === 'object');
}

/**
 * Discovery endpoints for agents, teams, and workflows — no write operations.
 */
export class EntitiesApi {
  private readonly c: AgentivityHttpCore;

  constructor(c: AgentivityHttpCore) {
    this.c = c;
  }

  // ---------------------------------------------------------------------------
  // Entity catalog
  // GET /api/v1/entities?kind=agent|team|workflow
  // ---------------------------------------------------------------------------

  /**
   * @param options.tags Filter to entities carrying at least one (or all, with `tagMode: 'all'`)
   *   of these tags — e.g. `{ tags: ['Solution'] }` for a white-label portal's catalog.
   */
  async fetchEntities(options?: { kind?: string; tags?: string[]; tagMode?: 'any' | 'all' }): Promise<EntityUnit[]> {
    const tags = options?.tags?.map((t) => t.trim()).filter(Boolean);
    const data = await this.c.get<unknown[]>(AgentivityHttpCore.v1('/entities'), {
      query: {
        kind: options?.kind?.trim() || undefined,
        tag: tags && tags.length > 0 ? tags : undefined,
        tagMode: options?.tagMode,
      },
    });
    return asRecords(data).map(parseEntityUnit);
  }

  // ---------------------------------------------------------------------------
  // Agentic browse (read-only discovery)
  // GET /api/v1/agentic/browse
  // ---------------------------------------------------------------------------

  async fetchAgenticBrowseLevel(options?: { folderId?: string }): Promise<AgenticBrowseLevel> {
    const normalizedFolderId = this.c.normalizeNullableId(options?.folderId);
    const payload = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1('/agentic/browse'), {
      query: normalizedFolderId ? { folderId: normalizedFolderId } : undefined,
    });
    const currentPayload = payload?.['current'];
    const current = currentPayload && typeof currentPayload === 'object' ? parseAgenticBrowseCurrent(currentPayload as Record<string, unknown>) : { folderId: undefined, name: undefined, isRoot: true };
    const folders = asRecords(payload?.['folders']).map(parseAgenticFolder);
    const items = asRecords(payload?.['items']).map(parseCatalogBrowseItem);
    return { current, folders, items };
  }

  // ---------------------------------------------------------------------------
  // Direct listing endpoints
  // ---------------------------------------------------------------------------

  async fetchAgentsList(options?: { folderId?: string }): Promise<AgentSummary[]> {
    const data = await this.c.get<unknown>(AgentivityHttpCore.v1('/agentic/agents'), {
      query: options?.folderId?.trim() ? { folderId: options.folderId.trim() } : undefined,
    });
    const items = Array.isArray(data) ? data : data && typeof data === 'object' ? (data as Record<string, unknown>)['items'] : undefined;
    return asRecords(items).map(parseAgentSummary);
  }

  async fetchTeamsList(options?: { folderId?: string }): Promise<Team[]> {
    const data = await this.c.get<unknown>(AgentivityHttpCore.v1('/agentic/teams'), {
      query: options?.folderId?.trim() ? { folderId: options.folderId.trim() } : undefined,
    });
    const items = Array.isArray(data) ? data : data && typeof data === 'object' ? (data as Record<string, unknown>)['items'] : undefined;
    return asRecords(items).map(parseTeam);
  }

  /**
   * A team's saved definition — members (with the icon and group set in the team editor), connections and manager.
   * GET /api/v1/agentic/teams/{teamId}
   */
  async fetchTeam(teamId: string): Promise<TeamStructure> {
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/agentic/teams/${teamId.trim()}`));
    return parseTeamStructure(data ?? {}, this.c.instanceUrl);
  }

  /**
   * Who works in an agent or a team, as the workspace shows them to people: how many agents (nested teams included) and,
   * for the first of them (the lead first, then those with a portrait), each one's name in the team, its line and its portrait.
   * Served by the workspace itself, on any installation. A portrait's address is absolute and public (a plain `<img src>`).
   * Refused (404) when the caller's app may not see that entity.
   * GET /api/v1/faces/{entityId}
   */
  async fetchFaces(entityId: string): Promise<AgentivityFaces> {
    const normalized = this.c.requireNormalizedId(entityId, 'Entity id');
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/faces/${encodeURIComponent(normalized)}`), { dataBody: true });
    return parseFaces(data ?? {}, this.c.instanceUrl);
  }

  /**
   * The VibeApp Context of an agent, a team or a workflow (`entityId`): the fields its application gives it, beside its messages
   * (see {@link VibeAppContext}). `GET /api/v1/vibeapp-context/{entityId}`.
   */
  async fetchVibeAppContext(entityId: string): Promise<VibeAppContext> {
    const normalized = this.c.requireNormalizedId(entityId, 'Entity id');
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/vibeapp-context/${encodeURIComponent(normalized)}`), { dataBody: true });
    return parseVibeAppContext(data ?? {});
  }

  /** Note: returns identification/listing fields only — see {@link WorkflowEntity}. */
  async fetchWorkflows(): Promise<WorkflowEntity[]> {
    const data = await this.c.get<unknown[]>(AgentivityHttpCore.v1('/workflows'));
    return asRecords(data).map((json) => parseWorkflowEntity(json));
  }

  /** Note: returns identification/listing fields only — see {@link WorkflowEntity}. */
  async fetchWorkflow(id: string): Promise<WorkflowEntity> {
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/workflows/${id}`));
    return parseWorkflowEntity(data ?? {}, id);
  }

  /**
   * The same workflow definition as {@link fetchWorkflow}, narrowed instead to a flow diagram's
   * worth of structure (nodes + the execution-flow edges between them) — see
   * {@link WorkflowGraphStructure}. Powers `WorkflowGraph`.
   */
  async fetchWorkflowGraph(id: string): Promise<WorkflowGraphStructure> {
    const data = await this.c.get<Record<string, unknown>>(AgentivityHttpCore.v1(`/workflows/${id}`));
    return parseWorkflowGraph(data ?? {});
  }
}
