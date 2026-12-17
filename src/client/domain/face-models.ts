import type { AgUiChatMember, AgUiMemberAvatar } from '../../chat/components/member-avatar.js';

/** One agent who works in an agent or a team, as the workspace shows them to people — from `GET /api/v1/faces/{entityId}`. */
export interface AgentivityFace {
  agentId: string;
  /** Its name in the team (the agent's own name for an agent alone). */
  name: string;
  /** One line on what it does, for people, if it has one. */
  line?: string;
  /** The manager of the team. */
  lead: boolean;
  /**
   * The address of its portrait, absolute (on the workspace itself, public: a plain `<img src>` works, and it never changes —
   * a new portrait has a new address). Absent when the agent has no portrait: draw its initials.
   */
  portraitUrl?: string;
}

/** Who works in an agent or a team: how many agents (nested teams included) and the faces of the first of them, the lead first. */
export interface AgentivityFaces {
  agents: number;
  faces: AgentivityFace[];
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined;
}

/** Reads the faces the workspace answers; a portrait's path is made absolute on `baseUrl`. */
export function parseFaces(json: Record<string, unknown>, baseUrl: string): AgentivityFaces {
  const faces = (Array.isArray(json['faces']) ? json['faces'] : [])
    .filter((f): f is Record<string, unknown> => !!f && typeof f === 'object')
    .map((f): AgentivityFace => {
      const portrait = text(f['portrait']);
      return {
        agentId: text(f['agentId']) ?? '',
        name: text(f['name']) ?? '',
        line: text(f['line']),
        lead: f['lead'] === true,
        portraitUrl: portrait ? new URL(portrait.replace(/^\//, ''), baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`).toString() : undefined,
      };
    })
    .filter((f) => f.agentId !== '' || f.name !== '');
  const agents = typeof json['agents'] === 'number' ? json['agents'] : faces.length;
  return { agents, faces };
}

/** The face of an agent: by its id, else by its name (case and spaces aside). */
export function findFace(faces: AgentivityFaces | readonly AgentivityFace[] | undefined, who: { agentId?: string; name?: string }): AgentivityFace | undefined {
  const list = !faces ? [] : Array.isArray(faces) ? faces : (faces as AgentivityFaces).faces;
  const id = who.agentId?.trim();
  if (id) {
    const byId = list.find((f) => f.agentId === id);
    if (byId) return byId;
  }
  const name = who.name?.trim().toLowerCase();
  return name ? list.find((f) => f.name.trim().toLowerCase() === name) : undefined;
}

/**
 * A `resolveMemberAvatar` for `ChatDiscussion` (and `ChatTeamProgress`, `TeamGraph`, `TeamRoster`) from the faces of the workspace:
 * a member is matched by its `memberEntityId` (the agent's id), else by its name; one with a portrait shows it, any other keeps
 * what `fallback` gives (an app's own colour or initials), or the SDK's initials.
 */
export function faceAvatarResolver(
  faces: AgentivityFaces | readonly AgentivityFace[] | undefined,
  fallback?: (member: AgUiChatMember) => AgUiMemberAvatar | undefined,
): (member: AgUiChatMember) => AgUiMemberAvatar | undefined {
  return (member) => {
    const face = findFace(faces, { agentId: member.memberEntityId, name: member.displayName });
    const own = fallback?.(member);
    return face?.portraitUrl ? { ...own, imageUrl: face.portraitUrl } : own;
  };
}
