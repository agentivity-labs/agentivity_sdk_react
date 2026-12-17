import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AgentivityClient } from '../src/client/agentivity-client.js';
import { EntitiesApi } from '../src/client/api/entities-api.js';
import { faceAvatarResolver, findFace, type AgentivityFaces } from '../src/client/domain/face-models.js';
import { AgentivityHttpCore } from '../src/client/http-core.js';
import { AgentivityProvider } from '../src/react/AgentivityProvider.js';
import { useFaces } from '../src/react/useFaces.js';

const jsonResponse = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const answer = {
  agents: 5,
  faces: [
    { agentId: 'a1', name: 'Head Coach', line: 'Plans your week', lead: true, portrait: '/api/v1/portraits/a1/f00d' },
    { agentId: 'a2', name: 'Nutritionist', line: null, lead: false, portrait: null },
  ],
};

describe('EntitiesApi.fetchFaces', () => {
  it('reads who works in a team, a portrait made absolute on the workspace', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse(answer));
    const faces = await new EntitiesApi(new AgentivityHttpCore({ baseUrl: 'https://ws.example.com/', fetchImpl })).fetchFaces('team-1');

    expect(String(fetchImpl.mock.calls[0]![0])).toBe('https://ws.example.com/api/v1/faces/team-1');
    expect(faces.agents).toBe(5);
    expect(faces.faces[0]).toEqual({ agentId: 'a1', name: 'Head Coach', line: 'Plans your week', lead: true, portraitUrl: 'https://ws.example.com/api/v1/portraits/a1/f00d' });
    expect(faces.faces[1]).toEqual({ agentId: 'a2', name: 'Nutritionist', line: undefined, lead: false, portraitUrl: undefined });
  });

  it('says a refusal as an error', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('', { status: 404 }));
    await expect(new EntitiesApi(new AgentivityHttpCore({ baseUrl: 'https://ws.example.com', fetchImpl })).fetchFaces('team-1')).rejects.toBeTruthy();
  });
});

describe('faceAvatarResolver', () => {
  const faces: AgentivityFaces = { agents: 2, faces: [{ agentId: 'a1', name: 'Head Coach', lead: true, portraitUrl: 'https://ws/p/a1' }, { agentId: 'a2', name: 'Nutritionist', lead: false }] };

  it('gives the portrait of a member found by id, else by name whatever its case', () => {
    const resolve = faceAvatarResolver(faces);
    expect(resolve({ memberEntityId: 'a1' })).toEqual({ imageUrl: 'https://ws/p/a1' });
    expect(resolve({ memberEntityId: 'other', displayName: 'head coach' })).toEqual({ imageUrl: 'https://ws/p/a1' });
  });

  it('keeps the initials (or what the app gives) for one without a portrait or unknown', () => {
    expect(faceAvatarResolver(faces)({ memberEntityId: 'a2', displayName: 'Nutritionist' })).toBeUndefined();
    expect(faceAvatarResolver(undefined)({ displayName: 'Head Coach' })).toBeUndefined();
    const own = faceAvatarResolver(faces, () => ({ color: '#123456' }));
    expect(own({ displayName: 'Nobody' })).toEqual({ color: '#123456' });
    expect(own({ displayName: 'Head Coach' })).toEqual({ color: '#123456', imageUrl: 'https://ws/p/a1' });
  });

  it('finds a face by id first, then by name', () => {
    expect(findFace(faces, { agentId: 'a2', name: 'Head Coach' })?.agentId).toBe('a2');
    expect(findFace(faces.faces, { name: ' NUTRITIONIST ' })?.agentId).toBe('a2');
    expect(findFace(faces, {})).toBeUndefined();
  });
});

function Names({ entityId }: { entityId?: string }) {
  const faces = useFaces(entityId);
  return <p>{faces ? faces.faces.map((f) => f.name).join(', ') : 'none'}</p>;
}

describe('useFaces', () => {
  it('reads the faces of the entity from the workspace', async () => {
    const client = new AgentivityClient({ baseUrl: 'https://ws.example.com' });
    const fetchFaces = vi.spyOn(client.entities, 'fetchFaces').mockResolvedValue({ agents: 1, faces: [{ agentId: 'a1', name: 'Head Coach', lead: true }] });
    render(
      <AgentivityProvider client={client} waitNotice={false}>
        <Names entityId="team-1" />
      </AgentivityProvider>,
    );
    await waitFor(() => expect(screen.getByText('Head Coach')).toBeTruthy());
    expect(fetchFaces).toHaveBeenCalledWith('team-1');
  });

  it('stays undefined without a provider, without an id, or when the workspace cannot answer', async () => {
    render(<Names entityId="team-1" />);
    expect(screen.getByText('none')).toBeTruthy();

    const client = new AgentivityClient({ baseUrl: 'https://ws.example.com' });
    const fetchFaces = vi.spyOn(client.entities, 'fetchFaces').mockRejectedValue(new Error('unreachable'));
    render(
      <AgentivityProvider client={client} waitNotice={false}>
        <Names entityId="team-2" />
        <Names />
      </AgentivityProvider>,
    );
    await waitFor(() => expect(fetchFaces).toHaveBeenCalledTimes(1));
    expect(screen.getAllByText('none')).toHaveLength(3);
  });
});
