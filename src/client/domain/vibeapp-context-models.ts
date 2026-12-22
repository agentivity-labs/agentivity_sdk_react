/**
 * The VibeApp Context of an agent, a team or a workflow — from `GET /api/v1/vibeapp-context/{entityId}`: the fields the application
 * that runs it gives it, beside its messages and never in them (a client id, a dossier number). A field is one because a step, a
 * prompt or a tool of it, or of what it calls, reads it as `{{vibeapp.<field>}}`; its setting « VibeApp Context » says its type,
 * whether it is needed and what it is.
 */
export interface VibeAppContext {
  /** The fields it reads, each once. */
  fields: VibeAppContextField[];
  /** What its setting says of fields read nowhere (given, they are refused). */
  unused: VibeAppContextField[];
}

/** A field of a VibeApp Context. */
export interface VibeAppContextField {
  name: string;
  /** Its type, as the types of the values are written (`text`, `number`, `boolean`, `imageRef`…). */
  type: string;
  /** Whether what reads it stops without it (the default) or reads it as nothing. */
  required: boolean;
  description?: string;
  /** The value given when it is tried without its application (a template tried in the Studio, in the Desk). */
  demo?: unknown;
  /** The agents, teams and workflows that read it. */
  readBy: VibeAppReader[];
}

/** An agent, a team or a workflow that reads a field. */
export interface VibeAppReader {
  id: string;
  name: string;
  /** `agent`, `team` or `workflow`. */
  kind: string;
}

function records(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.filter((e): e is Record<string, unknown> => !!e && typeof e === 'object') : [];
}

function parseField(json: Record<string, unknown>): VibeAppContextField {
  return {
    name: String(json['name'] ?? ''),
    type: typeof json['type'] === 'string' && json['type'] ? json['type'] : 'text',
    required: json['required'] !== false,
    description: typeof json['description'] === 'string' ? json['description'] : undefined,
    demo: json['demo'] ?? undefined,
    readBy: records(json['readBy']).map((r) => ({ id: String(r['id'] ?? ''), name: String(r['name'] ?? ''), kind: String(r['kind'] ?? '') })),
  };
}

/** Reads the VibeApp Context the workspace answers. */
export function parseVibeAppContext(json: Record<string, unknown>): VibeAppContext {
  return { fields: records(json['fields']).map(parseField), unused: records(json['unused']).map(parseField) };
}
