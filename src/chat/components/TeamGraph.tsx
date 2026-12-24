import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import type { ChatController, TeamMemberStatus } from '../chat-controller.js';
import { resolveMemberAvatar as resolveAvatar, type AgUiChatMember, type AgUiMemberAvatar } from './member-avatar.js';
import { Icon, iconGlyph } from '../../icons/Icon.js';
import { PixelCells } from './pixel-picture.js';
import { materialIcon } from '../../icons/icon-ref.js';
import { groupColorOverrides, orderByGroup, teamGroupColors, teamGroupKey } from './team-groups.js';
import { memberAvatarFor, teamMemberShortName, teamMemberStatusText, type AgUiTeamMember, type AgUiTeamTopology } from './team-member.js';
import { usePick } from './use-pick.js';
import { groupsFor, hubBadgeCenter, memberObstacles, pillWidth, sceneFor, shorten, zoneShape, type SceneEdge, type SceneGroup, type TeamScene, type ZoneShape } from './team-layouts.js';

export interface TeamGraphProps {
  /**
   * The chat whose run the graph follows. Optional: without one the graph is a still picture of the team (draw it from `statuses`,
   * or leave it at rest) — what a catalog or a preview needs, where no run exists.
   */
  controller?: ChatController;
  /** Every member of the Team. */
  members: AgUiTeamMember[];
  /** The coordinating member (a manager), drawn in the middle and linked to every group. Omit to draw the groups around a neutral center. */
  hubMemberId?: string;
  /**
   * How the team is organized, so each kind is drawn the way it works: a hub for a manager-led team, a numbered chain for a
   * sequential one, parallel lanes for a concurrent one, a ring of linked peers for a handoff, a shared table for a group chat.
   * Omit it and the graph reads it from the members (`teamMembersFromStructure` sets it), falling back to the hub-and-groups
   * constellation.
   */
  topology?: AgUiTeamTopology;
  /** Maps a member's identity to an avatar (image/emoji/color). Falls back to initials+color when omitted. */
  resolveMemberAvatar?: (member: AgUiChatMember) => AgUiMemberAvatar | undefined;
  /** Show the members in their group colors while nothing is running (a still picture of the team). By default they are switched off and light up as the run needs them. */
  restingColors?: boolean;
  /**
   * Status of each member, keyed by `memberEntityId` — from `useExecutionStatuses(executionId).members` (the execution's own
   * inspector: right on a fresh run, after a reconnect and when reopening an old execution). When omitted it falls back to
   * what the controller has seen on the stream (`controller.memberStatuses`), which is empty for anything that happened
   * before this page was open.
   */
  statuses?: ReadonlyMap<string, TeamMemberStatus>;
  /**
   * Whether the visitor can drag, zoom (wheel, pinch) and fit the graph. Default true. Turn it off for a graph on a page that scrolls
   * (a catalog, a documentation page): the wheel then scrolls the page instead of zooming the drawing.
   */
  interactive?: boolean;
  /**
   * How the zone behind a group is drawn. `organic` (the default): the free areas between neighbours, a disc on each member
   * and the bands that tie them, all melted into one soft shape with rounded hollows. `bands`: plain discs and straight
   * bands, cheaper to draw. Either way a zone never passes over what is not its own.
   */
  zoneLook?: 'bands' | 'organic';
  /**
   * Called when a member is clicked, tapped, or chosen with the keyboard. With it, members show a pointer and can be selected;
   * without it the graph is a picture. Dragging the graph is not a selection.
   */
  onMemberSelect?: (member: AgUiTeamMember) => void;
  /** The `memberEntityId` of the member shown as selected (a ring and its name in the accent color). The app owns the selection. */
  selectedMemberId?: string;
  className?: string;
}

/** The size the graph is designed at; a bigger or differently shaped box scales it up and spreads the ring to fill it. */
const DESIGN = { width: 400, height: 380 };
const MAX_SPAN = 1200;
/** How far beyond the ring a group's badge sits, past its members. */
const BADGE_BEYOND = 50;
/** How wide a name may be, in design units: two names closer side by side would touch. */
const NAME_ROOM = 80;
const NODE_RADIUS = 13;
const HUB_RADIUS = 21;
const LABEL_MAX = 16;

const truncate = (text: string) => (text.length > LABEL_MAX ? `${text.slice(0, LABEL_MAX - 1)}…` : text);

/** Vertices of a hexagon with a vertex at the top and bottom (the shape Team Studio draws), circumradius `r`. */
const hexPoints = (r: number) =>
  [0, 1, 2, 3, 4, 5]
    .map((i) => {
      const angle = (Math.PI / 180) * (60 * i - 90);
      return `${(r * Math.cos(angle)).toFixed(1)},${(r * Math.sin(angle)).toFixed(1)}`;
    })
    .join(' ');

interface Point {
  x: number;
  y: number;
}
interface Placed {
  member: AgUiTeamMember;
  at: Point;
  /** Its direction from the center, in radians. */
  angle: number;
  /** Its name above it rather than below. */
  labelAbove: boolean;
}
interface Branch {
  key?: string;
  /** The group's name as written by the team editor. */
  name?: string;
  /** Where the group's badge is set: outside the ring, past its members. */
  badge?: Point;
  /** Direction of the middle of the group from the center, in radians. */
  angle: number;
  members: Placed[];
}

/** The drawing space of the graph: its size in SVG units, its center and the radii of the ring the members sit on. */
interface Frame {
  width: number;
  height: number;
  center: Point;
  ring: Point;
}

const frameOf = (width: number, height: number): Frame => ({
  width,
  height,
  center: { x: width / 2, y: height / 2 },
  // A true circle, as large as the box allows: a team is never drawn as an oval.
  ring: (() => {
    const r = Math.min(Math.max(width / 2 - 48, 100), Math.max(height / 2 - 58, 85));
    return { x: r, y: r };
  })(),
});

const DEFAULT_FRAME = frameOf(DESIGN.width, DESIGN.height);

/** A box taller than this many times its width is a side panel: the graph is scaled to its width rather than shrunk to fit its height. */
const TALL_BOX = 1.4;
/** The width, in design units, a tall narrow box is laid out in — three captions side by side, one design unit per pixel. */
const NARROW_WIDTH = 280;

/**
 * The frame that fills a box of `w` × `h` pixels: elements keep the size they have at the design size (scaled by the
 * tighter of the two dimensions) and the ring stretches to the rest of the space. A tall, narrow box (a side panel) would
 * make everything tiny that way, so there the scale follows the width — down to `NARROW_WIDTH` units across — and the
 * extra height is left to the layout.
 */
function frameFor(box: { w: number; h: number } | null): Frame {
  if (!box || box.w < 40 || box.h < 40) return DEFAULT_FRAME;
  const fitted = Math.min(box.w / DESIGN.width, box.h / DESIGN.height);
  const scale = box.h > box.w * TALL_BOX ? Math.max(fitted, Math.min(1, box.w / NARROW_WIDTH)) : fitted;
  return frameOf(Math.min(box.w / scale, MAX_SPAN), Math.min(box.h / scale, MAX_SPAN));
}

const onRing = (frame: Frame, angle: number, scale = 1): Point => ({
  x: frame.center.x + frame.ring.x * scale * Math.cos(angle),
  y: frame.center.y + frame.ring.y * scale * Math.sin(angle),
});

/** A curve from `a` to `b`, bent sideways by `bend` × its length. */
function curveParts(a: Point, b: Point, bend: number): { d: string; control: Point } {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  const control = { x: mx - (b.y - a.y) * bend, y: my + (b.x - a.x) * bend };
  return { d: `M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${control.x.toFixed(1)} ${control.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`, control };
}

const HEAD_SIZE = 6.5;

/** A small triangle at `tip`, pointing the way the curve arrives there (from its control point). */
function arrowHead(tip: Point, control: Point): string {
  const dx = tip.x - control.x;
  const dy = tip.y - control.y;
  const length = Math.hypot(dx, dy) || 1;
  const ux = dx / length;
  const uy = dy / length;
  const bx = tip.x - ux * HEAD_SIZE;
  const by = tip.y - uy * HEAD_SIZE;
  const wx = -uy * HEAD_SIZE * 0.55;
  const wy = ux * HEAD_SIZE * 0.55;
  return `M${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L${(bx + wx).toFixed(1)} ${(by + wy).toFixed(1)} L${(bx - wx).toFixed(1)} ${(by - wy).toFixed(1)} Z`;
}

/**
 * The links of a group from the hub to its members, around the group's way: one trunk from the hub, one arc around the hub
 * inside the members, joined to the trunk by a rounded corner on each side that has members, then from the arc a branch with a
 * rounded corner to each member. The trunk and the arc (`shared`, null when there is none) are drawn once; `branches` has one
 * path per member, in their order. A member alone is linked straight.
 */
function groupLinks(center: Point, members: { at: Point; angle: number }[], groupAngle: number): { shared: string | null; branches: string[] } {
  const f = (p: Point) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  if (members.length === 1) return { shared: null, branches: [`M${f(center)} L${f(members[0]!.at)}`] };
  const turnOf = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
  const ring = members.reduce((sum, m) => sum + Math.hypot(m.at.x - center.x, m.at.y - center.y), 0) / members.length;
  const arc = ring * 0.58;
  const onTrunk = ((ring * 0.09) / arc) * 0.5;
  const turns = members.map((m) => turnOf(m.angle - groupAngle));
  const lowest = Math.min(...turns);
  const highest = Math.max(...turns);
  const mid = groupAngle + (lowest + highest) / 2;
  // A corner takes at most half the way to the nearest member off the trunk, so the trunk's corner and the member's meet.
  const offTrunk = turns.map((t) => Math.abs(t - (lowest + highest) / 2)).filter((d) => d >= onTrunk);
  const cornerTurn = Math.min(onTrunk * 2, offTrunk.length === 0 ? onTrunk * 2 : Math.min(...offTrunk) / 2);
  const corner = cornerTurn * arc;
  const on = (radius: number, angle: number): Point => ({ x: center.x + Math.cos(angle) * radius, y: center.y + Math.sin(angle) * radius });
  const trunkEnd = on(arc - corner, mid);
  let shared = `M${f(center)} L${f(trunkEnd)}`;
  for (const side of [-1, 1]) {
    const far = (side < 0 ? lowest : highest) - (lowest + highest) / 2;
    if (side * far < onTrunk) continue;
    let sweep = far - 2 * side * cornerTurn;
    if (side * sweep < 0) sweep = 0;
    const leaves = mid + side * cornerTurn;
    shared += ` M${f(trunkEnd)} Q${f(on(arc, mid))} ${f(on(arc, leaves))} A${arc.toFixed(1)} ${arc.toFixed(1)} 0 0 ${side > 0 ? 1 : 0} ${f(on(arc, leaves + sweep))}`;
  }
  const branches = members.map((m, i) => {
    const angle = groupAngle + turns[i]!;
    const offMid = angle - mid;
    if (Math.abs(offMid) < onTrunk) return `M${f(trunkEnd)} L${f(m.at)}`;
    const side = Math.sign(offMid);
    return `M${f(on(arc, angle - side * cornerTurn))} Q${f(on(arc, angle))} ${f(on(arc + corner, angle))} L${f(m.at)}`;
  });
  return { shared, branches };
}

/**
 * Lays the members out as a constellation: each group gets an angular sector of the ring in proportion to its size and its
 * members spread across the sector, every one on the ring. A name goes outside the ring (above a member of the upper half, below
 * one of the lower half), and to the other side of its member when it would touch its neighbour's: the names move, never the
 * members. A group's badge sits outside the ring, past its members.
 */
function layout(others: AgUiTeamMember[], frame: Frame): Branch[] {
  const units: AgUiTeamMember[][] = [];
  for (const member of others) {
    const key = teamGroupKey(member.group);
    const last = units[units.length - 1];
    if (key && last && teamGroupKey(last[0]!.group) === key) last.push(member);
    else units.push([member]);
  }
  const total = Math.max(others.length, 1);
  let cursor = -Math.PI / 2;
  const branches: Branch[] = units.map((unit) => {
    const grouped = !!teamGroupKey(unit[0]!.group);
    const sector = (2 * Math.PI * unit.length) / total;
    const middle = cursor + sector / 2;
    const ring = onRing(frame, middle);
    const badge = grouped ? { x: ring.x + Math.cos(middle) * BADGE_BEYOND, y: ring.y + Math.sin(middle) * BADGE_BEYOND } : undefined;
    const members = unit.map((member, i) => {
      const angle = cursor + (sector * (i + 0.5)) / unit.length;
      return { member, at: onRing(frame, angle), angle, labelAbove: Math.sin(angle) < 0 };
    });
    cursor += sector;
    return { key: grouped ? teamGroupKey(unit[0]!.group) : undefined, name: grouped ? unit[0]!.group?.trim() : undefined, badge, angle: middle, members };
  });
  // A name that would touch its neighbour's goes to the other side of its member.
  const all = branches.flatMap((b) => b.members);
  for (let i = 1; i < all.length; i++) {
    const a = all[i]!, before = all[i - 1]!;
    if (a.labelAbove === before.labelAbove && Math.abs(a.at.x - before.at.x) < NAME_ROOM && Math.abs(a.at.y - before.at.y) < NODE_RADIUS * 2) a.labelAbove = !a.labelAbove;
  }
  return branches;
}

const noSubscribe = () => () => {};
const NO_MEMBER_STATUSES: ReadonlyMap<string, TeamMemberStatus> = new Map();

/**
 * The whole Team as a constellation: an optional hub in the middle, one branch per group (named, in its color) and every
 * member a small hexagon with its icon and its name underneath. Each member is lit by its live status — working now
 * (animated link), waiting on the user, done (the path already taken is drawn in full), or not needed yet (a faint dotted
 * link). Driven by {@link ChatController.memberStatuses}; optional and independent of `ChatDiscussion`. Structural markup
 * with `ag-team-graph*` classes (default look in `styles.css`).
 */
export function TeamGraph({ controller, members, hubMemberId, topology: topologyProp, resolveMemberAvatar, restingColors, statuses: statusesProp, interactive = true, zoneLook = 'organic', onMemberSelect, selectedMemberId, className }: TeamGraphProps) {
  const meltId = `ag-zone-melt-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const melt = zoneLook === 'organic' ? meltId : undefined;
  const pick = usePick(onMemberSelect ? (id) => {
    const member = members.find((m) => m.memberEntityId === id);
    if (member) onMemberSelect(member);
  } : undefined);
  const streamStatuses = useSyncExternalStore(controller?.subscribe ?? noSubscribe, () => controller?.memberStatuses ?? NO_MEMBER_STATUSES);
  const statuses = statusesProp ?? streamStatuses;
  // The graph fills the box it is given: it measures it and lays the ring out to fit.
  const fit = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = fit.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry!.contentRect;
      setBox((prev) => (prev && Math.abs(prev.w - width) < 1 && Math.abs(prev.h - height) < 1 ? prev : { w: width, h: height }));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const frame = useMemo(() => frameFor(box), [box]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, fitView] = usePanZoom(svgRef, interactive);

  const groupColors = useMemo(() => teamGroupColors(members.map((m) => m.group), groupColorOverrides(members)), [members]);

  const { hub, branches } = useMemo(() => {
    const hubMember = hubMemberId ? members.find((m) => m.memberEntityId === hubMemberId) : undefined;
    const others = orderByGroup(
      members.filter((m) => m !== hubMember),
      (m) => m.group,
    );
    return { hub: hubMember, branches: layout(others, frame) };
  }, [members, hubMemberId, frame]);

  const hubGroupKey = hub ? teamGroupKey(hub.group) : undefined;
  const colorOf = (member: AgUiTeamMember) => groupColors.get(teamGroupKey(member.group) ?? '');

  // Every topology but the manager-led one has its own layout; the manager-led one (and a team of unknown shape) keeps the constellation.
  const topology = topologyProp ?? members.find((m) => m.topology)?.topology;
  const memberById = useMemo(() => new Map(members.map((m) => [m.memberEntityId, m])), [members]);
  const scene = useMemo<TeamScene | undefined>(() => {
    if (!topology || topology.kind === 'manager-led') return undefined;
    // A chain keeps the order of the team; every other layout draws a group as one arc / one block, so its members sit together.
    const ordered = topology.kind === 'sequential' ? members : orderByGroup(members, (m) => m.group);
    return sceneFor(topology.kind, ordered.map((m) => m.memberEntityId), topology.links, frame, (id) => teamGroupKey(members.find((m) => m.memberEntityId === id)?.group));
  }, [members, topology, frame]);
  // In a chain the order is the team's, so a group split by another is drawn once per run of consecutive members (key `group#run`).
  const chainRuns = useMemo(() => {
    const runs = new Map<string, string>();
    if (topology?.kind !== 'sequential') return runs;
    let previous: string | undefined;
    let run = 0;
    for (const m of members) {
      const key = teamGroupKey(m.group);
      if (key !== previous) run++;
      previous = key;
      if (key) runs.set(m.memberEntityId, `${key}#${run}`);
    }
    return runs;
  }, [members, topology]);
  const sceneGroups = useMemo<SceneGroup[]>(
    () =>
      scene
        ? groupsFor(
            scene,
            (id) => {
              const member = memberById.get(id);
              const key = teamGroupKey(member?.group);
              return key ? { key: chainRuns.get(id) ?? key, name: member!.group!.trim() } : undefined;
            },
            frame,
          )
        : [],
    [scene, memberById, chainRuns, frame],
  );

  const node = (member: AgUiTeamMember, at: Point, radius: number, order?: number, labelAbove?: boolean) => {
    const status = statuses.get(member.memberEntityId);
    const avatar = resolveAvatar(member, memberAvatarFor(member, colorOf(member), resolveMemberAvatar));
    // A member wears its group's color (or the app's own) on the hexagon's border and on its icon.
    const accent = avatar.color;
    // A status (or the selection) takes over the border itself — one line around the member, never two.
    const border = accent && status === undefined && selectedMemberId !== member.memberEntityId ? { stroke: accent } : undefined;
    const hexRadius = radius * 1.15;
    const glyphSize = radius * 1.05;
    const colorStyle = accent ? { color: accent } : undefined;
    const glyphText = (value: string | undefined) => (
      <text className="ag-team-graph__glyph" textAnchor="middle" dominantBaseline="central" fontSize={radius * 0.8} style={colorStyle}>
        {value}
      </text>
    );
    const initials = glyphText(avatar.initials);
    const clipId = `ag-team-clip-${member.memberEntityId}`;
    return (
      <g key={member.memberEntityId} transform={`translate(${at.x} ${at.y})`}>
        {/* Solid backing: the node dims as a whole once a run starts, but the links running under it must never show through. */}
        <polygon className="ag-team-graph__backing" points={hexPoints(hexRadius)} />
        <g className="ag-team-graph__node" data-status={status ?? 'idle'} data-selectable={onMemberSelect ? 'true' : undefined} data-selected={selectedMemberId === member.memberEntityId ? 'true' : undefined} aria-pressed={onMemberSelect ? selectedMemberId === member.memberEntityId : undefined} {...pick.target(member.memberEntityId)}>
        <title>{`${member.displayName} — ${teamMemberStatusText(status)}`}</title>
        {avatar.imageUrl ? (
          <>
            <clipPath id={clipId}>
              <polygon points={hexPoints(hexRadius)} />
            </clipPath>
            <image href={avatar.imageUrl} x={-hexRadius} y={-hexRadius} width={hexRadius * 2} height={hexRadius * 2} clipPath={`url(#${clipId})`} preserveAspectRatio="xMidYMid slice" />
            <polygon className="ag-team-graph__hex ag-team-graph__hex--outline" points={hexPoints(hexRadius)} style={border} />
          </>
        ) : (
          <>
            <polygon className="ag-team-graph__hex" points={hexPoints(hexRadius)} style={border} />
            {!avatar.emoji && iconGlyph(avatar.icon) === undefined && avatar.seed ? (
              <PixelCells seed={avatar.seed} size={radius * 0.95} x={-radius * 0.475} y={-radius * 0.475} />
            ) : !avatar.emoji && avatar.icon ? (
              <Icon icon={avatar.icon} x={-glyphSize / 2} y={-glyphSize / 2} size={glyphSize} className="ag-team-graph__glyph" style={colorStyle} fallback={initials} />
            ) : (
              <>{avatar.emoji ? glyphText(avatar.emoji) : initials}</>
            )}
          </>
        )}
        {/* The member at work breathes: a ring around it grows and fades, and comes back (as in Team Studio). */}
        <polygon className="ag-team-graph__ring" points={hexPoints(hexRadius + 5)} fill="none" style={{ ['--ag-ring-grow' as string]: ((hexRadius + 9) / (hexRadius + 5)).toFixed(3) }} />
        {order !== undefined && (
          <g className="ag-team-graph__order" transform={`translate(${(-hexRadius * 0.9).toFixed(1)} ${(-hexRadius * 0.95).toFixed(1)})`} style={colorStyle}>
            <circle r={6.2} />
            <text textAnchor="middle" dominantBaseline="central" fontSize={7.5}>
              {order}
            </text>
          </g>
        )}
        <text className="ag-team-graph__label" y={labelAbove ? -(hexRadius + 6) : hexRadius + 12} textAnchor="middle">
          {truncate(member.label ?? teamMemberShortName(member.displayName))}
        </text>
        </g>
      </g>
    );
  };

  const anyStatus = (...ids: string[]) => {
    const all = ids.map((id) => statuses.get(id));
    return all.includes('working') ? 'working' : all.includes('waiting') ? 'waiting' : all.includes('done') ? 'done' : 'idle';
  };

  const sceneEdge = (e: SceneEdge) => {
    const a = shorten(e.from, e.to, e.fromInset);
    const b = shorten(e.to, e.from, e.toInset);
    const { d, control } = curveParts(a, b, e.bend);
    const everyone = members.map((m) => m.memberEntityId);
    // A link that stands for the whole team: lit once anyone is in the run (`any`), or once everyone is done (`all`).
    const status = e.lit === 'any' ? (anyStatus(...everyone) === 'idle' ? 'idle' : 'done') : e.lit === 'all' ? (everyone.length > 0 && everyone.every((id) => statuses.get(id) === 'done') ? 'done' : 'idle') : (statuses.get(e.lit) ?? 'idle');
    const lit = memberById.get(e.lit);
    const color = lit ? colorOf(lit) : e.lit === 'any' || e.lit === 'all' ? 'var(--ag-team-done, #10b981)' : undefined;
    return (
      <g key={e.key} className="ag-team-graph__link" style={color ? { color } : undefined}>
        <path className="ag-team-graph__edge" data-status={status} d={d} />
        {e.arrow && <path className="ag-team-graph__head" data-status={status} d={arrowHead(b, control)} />}
      </g>
    );
  };

  // Every group is drawn as in the constellation: a soft zone behind its members, in the group's color, and a badge with its name.
  const groupZones = sceneGroups.map((group) => (
    <g key={`zone-${group.key}`} style={{ color: groupColors.get(baseKey(group.key)) }}>
      <GroupZone zone={group.zone} organic={melt} />
    </g>
  ));
  const groupBadges = sceneGroups.map((group) => (
    <g key={`badge-${group.key}`} style={{ color: groupColors.get(baseKey(group.key)) }}>
      <GroupPill name={group.name} count={group.ids.length} center={group.label} />
    </g>
  ));

  const sceneBody = (current: TeamScene) => (
    <>
      {groupZones}
      {current.band && <rect className="ag-team-graph__band" x={current.band.x} y={current.band.y} width={current.band.width} height={current.band.height} rx={18} />}
      {current.edges.map(sceneEdge)}
      {groupBadges}
      {current.dots.map((dot) => {
        const status = dot.key === 'center' ? anyStatus(...members.map((m) => m.memberEntityId)) : dot.key === 'start' ? (statuses.size > 0 ? 'done' : 'idle') : anyStatus(...members.map((m) => m.memberEntityId)) === 'done' && members.every((m) => statuses.get(m.memberEntityId) === 'done') ? 'done' : 'idle';
        return dot.key === 'center' ? (
          <g key={dot.key} className="ag-team-graph__center" data-status={status} transform={`translate(${dot.at.x.toFixed(1)} ${dot.at.y.toFixed(1)})`}>
            <title>Shared conversation</title>
            <circle className="ag-team-graph__center-bubble" r={11} />
            <circle className="ag-team-graph__center-dot" cx={-4.5} r={1.5} />
            <circle className="ag-team-graph__center-dot" r={1.5} />
            <circle className="ag-team-graph__center-dot" cx={4.5} r={1.5} />
          </g>
        ) : (
          <circle key={dot.key} className="ag-team-graph__dot" data-status={status} cx={dot.at.x} cy={dot.at.y} r={dot.key === 'start' ? 4.5 : 5.5}>
            <title>{dot.key === 'start' ? 'Start' : 'All done'}</title>
          </circle>
        );
      })}
      {current.members.map((placed) => {
        const member = memberById.get(placed.id);
        return member ? node(member, placed.at, NODE_RADIUS, placed.order, placed.labelAbove) : null;
      })}
    </>
  );

  return (
    <div ref={fit} className="ag-team-graph-fit">
    <svg ref={svgRef} className={cx('ag-team-graph', className)} data-interactive={interactive ? undefined : 'false'} data-topology={scene ? topology?.kind : 'constellation'} data-run={statuses.size > 0 ? 'active' : 'none'} data-resting={restingColors ? 'true' : undefined} viewBox={`0 0 ${frame.width.toFixed(1)} ${frame.height.toFixed(1)}`} role={onMemberSelect ? 'group' : 'img'} aria-label="Team" {...pick.root}>
      {melt && <ZoneMelt id={melt} frame={frame} />}
      <g className="ag-team-graph__viewport" transform={`translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`}>
      {scene ? sceneBody(scene) : <>
      {/* The hub belongs to a group like anyone else. Alone in it, it gets its own zone and badge; otherwise it joins the branch of that group. */}
      {hub && hubGroupKey && !branches.some((b) => b.key === hubGroupKey) && (
        <g className="ag-team-graph__branch" style={{ color: groupColors.get(hubGroupKey) }}>
          <GroupZone zone={{ ...zoneShape([frame.center], []), radius: HUB_RADIUS + 13 }} organic={melt} />
          <GroupPill name={hub.group!.trim()} count={1} center={hubBadgeCenter(frame.center, HUB_RADIUS, pillWidth(hub.group!.trim()), branches.map((b) => b.angle))} />
        </g>
      )}
      {branches.map((branch, b) => {
        const color = branch.key ? groupColors.get(branch.key) : undefined;
        const withHub = !!hub && branch.key === hubGroupKey;
        return (
          <g key={`branch-${b}`} className="ag-team-graph__branch" style={color ? { color } : undefined}>
            {branch.key && (
              <GroupZone
                organic={melt}
                zone={zoneShape(
                  // A hub of this group is one of its points.
                  withHub ? [frame.center, ...branch.members.map((p) => p.at)] : branch.members.map((p) => p.at),
                  // Everything that is not this group: the members of the other branches, and the hub with its name.
                  [...branches.filter((other) => other !== branch).flatMap((other) => other.members.flatMap((p) => memberObstacles(p.at))), ...(hub && !withHub ? memberObstacles(frame.center, false, HUB_RADIUS) : [])],
                )}
              />
            )}
            {hub &&
              (() => {
                const links = groupLinks(frame.center, branch.members, branch.angle);
                return (
                  <>
                    {links.shared && <path className="ag-team-graph__trunk" data-status={anyStatus(...branch.members.map((p) => p.member.memberEntityId))} d={links.shared} />}
                    {branch.members.map(({ member }, i) => (
                      <path key={`edge-${member.memberEntityId}`} className="ag-team-graph__edge" data-status={statuses.get(member.memberEntityId) ?? 'idle'} d={links.branches[i]} />
                    ))}
                  </>
                );
              })()}
            {branch.badge && branch.name && <GroupLabel branch={branch} count={branch.members.length + (withHub ? 1 : 0)} frame={frame} />}
          </g>
        );
      })}
      {branches.flatMap((branch) => branch.members.map(({ member, at, labelAbove }) => node(member, at, NODE_RADIUS, undefined, labelAbove)))}
      {hub && node(hub, frame.center, HUB_RADIUS)}
      </>}
      </g>
    </svg>
    {interactive && (
      <button type="button" className="ag-team-graph__fit" onClick={fitView} title="Fit to view" aria-label="Fit to view">
        <Icon icon={materialIcon('E28C')} />
      </button>
    )}
    </div>
  );
}

interface View {
  /** Zoom, 1 = fitted. */
  k: number;
  /** Pan, in SVG units. */
  x: number;
  y: number;
}

const FITTED: View = { k: 1, x: 0, y: 0 };
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 6;

const zoomAt = (view: View, at: Point, factor: number): View => {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor));
  const ratio = k / view.k;
  return { k, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
};

/**
 * Pan and zoom of the graph: drag (mouse or one finger) to move, wheel or pinch to zoom around the pointer/fingers.
 * Returns the current view and a way back to the fitted one.
 */
function usePanZoom(svgRef: RefObject<SVGSVGElement | null>, enabled: boolean): [View, () => void] {
  const [view, setView] = useState<View>(FITTED);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !enabled) return;
    const pointers = new Map<number, Point>();
    let pinch: { dist: number; mid: Point } | null = null;

    // Pixels → SVG units, and a pixel position → a point of the SVG's own space.
    const scale = () => {
      const r = svg.getBoundingClientRect();
      const [, , w = DESIGN.width, h = DESIGN.height] = (svg.getAttribute('viewBox') ?? '').split(/\s+/).map(Number);
      return { r, s: Math.max(w / (r.width || 1), h / (r.height || 1)) };
    };
    const local = (x: number, y: number): Point => {
      const { r, s } = scale();
      return { x: (x - r.left) * s, y: (y - r.top) * s };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const at = local(e.clientX, e.clientY);
      setView((v) => zoomAt(v, at, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))));
    };
    const onDown = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      svg.setPointerCapture?.(e.pointerId);
      pinch = null;
    };
    const onMove = (e: PointerEvent) => {
      const before = pointers.get(e.pointerId);
      if (!before) return;
      const now = { x: e.clientX, y: e.clientY };
      pointers.set(e.pointerId, now);
      const { s } = scale();
      if (pointers.size === 1) {
        setView((v) => ({ ...v, x: v.x + (now.x - before.x) * s, y: v.y + (now.y - before.y) * s }));
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [Point, Point];
        const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        if (pinch) {
          const prev = pinch;
          const at = local(mid.x, mid.y);
          setView((v) => {
            const zoomed = zoomAt(v, at, dist / prev.dist);
            return { ...zoomed, x: zoomed.x + (mid.x - prev.mid.x) * s, y: zoomed.y + (mid.y - prev.mid.y) * s };
          });
        }
        pinch = { dist, mid };
      }
    };
    const onUp = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      pinch = null;
    };

    // The wheel handler must be non-passive to keep the page from scrolling while the graph zooms.
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('pointerdown', onDown);
    svg.addEventListener('pointermove', onMove);
    svg.addEventListener('pointerup', onUp);
    svg.addEventListener('pointercancel', onUp);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('pointerdown', onDown);
      svg.removeEventListener('pointermove', onMove);
      svg.removeEventListener('pointerup', onUp);
      svg.removeEventListener('pointercancel', onUp);
    };
  }, [svgRef, enabled]);

  return [view, () => setView(FITTED)];
}

/**
 * The soft zone behind a group, in the group's color: a disc on each member, a band along each link, and the area between
 * the members when it is free. One shape, faded as a whole (the group's opacity): bands that cross do not darken each other.
 */
export function GroupZone({ zone, organic }: { zone: ZoneShape; organic?: string }) {
  const at = (p: Point) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
  return (
    <g className="ag-team-graph__zone" data-filled={zone.filled ? 'true' : 'false'} data-look={organic ? 'organic' : undefined} filter={organic ? `url(#${organic})` : undefined} aria-hidden="true">
      {organic ? (
        <>
          {/* An organic zone fills what is free between neighbours, ties its members with the shortest clear bands, and lets the melt round it all. */}
          {zone.areas?.map((area, i) => <polygon key={`a${i}`} points={area.map(at).join(' ')} />)}
          {zone.points.map((p, i) => (
            <line key={`p${i}`} x1={p.x} y1={p.y} x2={p.x + 0.01} y2={p.y} style={zone.radius ? { strokeWidth: zone.radius * 2 } : undefined} />
          ))}
          {(zone.ties ?? zone.links).map(([a, b], i) => (
            <line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          ))}
        </>
      ) : zone.filled ? (
        <polygon points={zone.points.map(at).join(' ')} />
      ) : (
        <>
          {/* A line of no length with round caps is a disc. */}
          {zone.points.map((p, i) => (
            <line key={`p${i}`} x1={p.x} y1={p.y} x2={p.x + 0.01} y2={p.y} style={zone.radius ? { strokeWidth: zone.radius * 2 } : undefined} />
          ))}
          {zone.links.map(([a, b], i) => (
            <line key={`l${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
          ))}
        </>
      )}
    </g>
  );
}

/**
 * Melts the parts of a zone into one soft shape: blurred, then cut back to a clean edge, so corners round off and the hollow
 * between two bands fills in like a drop. The region is the whole drawing, because a zone can be a single line (no height).
 */
function ZoneMelt({ id, frame }: { id: string; frame: Frame }) {
  return (
    <defs>
      <filter id={id} filterUnits="userSpaceOnUse" x={-200} y={-200} width={frame.width + 400} height={frame.height + 400} colorInterpolationFilters="sRGB">
        <feGaussianBlur in="SourceGraphic" stdDeviation="9" result="soft" />
        <feColorMatrix in="soft" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 22 -10" />
      </filter>
    </defs>
  );
}

/** The group's badge — a pill with its color, its name in capitals and its size — outside the ring past its members, kept inside the drawing. */
function GroupLabel({ branch, count, frame }: { branch: Branch; count: number; frame: Frame }) {
  const half = pillWidth(branch.name!) / 2 + 2;
  const at = branch.badge!;
  const center = { x: Math.min(Math.max(at.x, half), frame.width - half), y: Math.min(Math.max(at.y, 10), frame.height - 10) };
  return <GroupPill name={branch.name!} count={count} center={center} />;
}

/** A group's name badge — a pill in the group's color: a dot, the name in capitals and the member count — centered on `center`. */
function GroupPill({ name, count, center }: { name: string; count: number; center: Point }) {
  const label = name.toUpperCase();
  const width = pillWidth(name);
  const height = 15;
  const left = center.x - width / 2;
  return (
    <g className="ag-team-graph__badge">
      <rect className="ag-team-graph__pill" x={left} y={center.y - height / 2} width={width} height={height} rx={height / 2} />
      <circle className="ag-team-graph__pill-dot" cx={left + 9} cy={center.y} r={2.4} />
      <text className="ag-team-graph__group" x={left + 16} y={center.y + 3}>
        {label}
      </text>
      <text className="ag-team-graph__count" x={left + width - 8} y={center.y + 3} textAnchor="end">
        {count}
      </text>
    </g>
  );
}

/** The group a chain key stands for: `group#run` → `group`. */
const baseKey = (key: string) => key.replace(/#\d+$/, '');

function cx(...parts: (string | undefined | false)[]): string {
  return parts.filter(Boolean).join(' ');
}
