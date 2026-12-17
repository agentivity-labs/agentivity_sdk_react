import { useEffect, useState } from 'react';
import type { AgentivityClient } from '../client/agentivity-client.js';
import type { AgentivityFaces } from '../client/domain/face-models.js';
import { useOptionalAgentivityClient } from './AgentivityProvider.js';

/**
 * Who works in an agent or a team (`entityId`), from the workspace: their names, lines and portraits, the lead first — see
 * {@link EntitiesApi.fetchFaces}. `undefined` until read, and when it cannot be (no provider, no id, a workspace that cannot be
 * reached or refuses): an app then draws its own faces (initials, colours). Read once per entity.
 */
export function useFaces(entityId: string | undefined): AgentivityFaces | undefined {
  return useFacesOf(useOptionalAgentivityClient(), entityId);
}

/** {@link useFaces} with a client given (or none: it stays `undefined`). */
export function useFacesOf(client: AgentivityClient | undefined, entityId: string | undefined): AgentivityFaces | undefined {
  const id = entityId?.trim() || undefined;
  const [read, setRead] = useState<{ key: string; faces: AgentivityFaces } | undefined>(undefined);

  useEffect(() => {
    if (!client || !id) return;
    let alive = true;
    client.entities.fetchFaces(id).then(
      (faces) => {
        if (alive) setRead({ key: `${client.baseUrl}|${id}`, faces });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [client, id]);

  return client && id && read?.key === `${client.baseUrl}|${id}` ? read.faces : undefined;
}
