import { Icon, iconGlyph } from '../../icons/Icon.js';
import { PixelPicture } from './pixel-picture.js';
import type { IconRef } from '../../icons/icon-ref.js';

/** Identity of a team member/agent whose turn is being rendered (active-member indicator or a message's speaker label). */
export interface AgUiChatMember {
  memberEntityId?: string;
  displayName?: string;
}

/**
 * What to render for a member's avatar. All fields optional — an app can supply
 * whichever it has (`imageUrl` wins if present, then `emoji`, then a catalog `icon`, then the picture drawn from `seed`, then initials).
 * `color` styles the background when no `imageUrl` is given.
 */
export interface AgUiMemberAvatar {
  imageUrl?: string;
  emoji?: string;
  /** An icon of the platform's catalog (`{ type: 'material', value: 'E297' }` — see {@link Icon}). One this SDK does not draw is ignored, and the avatar falls back to the picture drawn from `seed`. */
  icon?: IconRef;
  color?: string;
  initials?: string;
  /** What the picture drawn for it is made from when it has no image, emoji or icon: the id of its agent, team or workflow. */
  seed?: string;
}

const DEFAULT_PALETTE = ['#E3A94F', '#F1633B', '#4F8C82', '#8B6B9C', '#3B7CF1', '#C9506B'];

function hashString(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

/**
 * Resolves the avatar for `member`: consults `resolver` first (an app-supplied mapping
 * from member identity to image/emoji/color), falling back to a deterministic
 * initials+color avatar derived from the member's id/name so a caller that configures
 * nothing still gets a stable, distinct-looking avatar per member.
 */
export function resolveMemberAvatar(member: AgUiChatMember, resolver?: (member: AgUiChatMember) => AgUiMemberAvatar | undefined): AgUiMemberAvatar {
  const resolved = resolver?.(member);
  const key = member.memberEntityId ?? member.displayName ?? '';
  const fallbackColor = DEFAULT_PALETTE[hashString(key) % DEFAULT_PALETTE.length];
  const fallbackInitials = initialsFrom(member.displayName ?? member.memberEntityId ?? '?');
  return {
    imageUrl: resolved?.imageUrl,
    emoji: resolved?.emoji,
    icon: resolved?.icon,
    color: resolved?.color ?? fallbackColor,
    initials: resolved?.initials ?? fallbackInitials,
    seed: resolved?.seed ?? member.memberEntityId,
  };
}

/** Renders a small round avatar for `member` — image, then emoji, then icon, then the picture drawn from its id, then initials on a colored circle. */
export function MemberAvatar({ member, resolver, className }: { member: AgUiChatMember; resolver?: (member: AgUiChatMember) => AgUiMemberAvatar | undefined; className?: string }) {
  const avatar = resolveMemberAvatar(member, resolver);
  if (avatar.imageUrl) {
    return <img src={avatar.imageUrl} alt={member.displayName ?? ''} className={cx('ag-chat-member-avatar', className)} />;
  }
  if (!avatar.emoji && iconGlyph(avatar.icon) === undefined && avatar.seed) {
    return (
      <span className={cx('ag-chat-member-avatar', className)} style={{ background: 'transparent' }}>
        <PixelPicture seed={avatar.seed} size={24} shape="circle" />
      </span>
    );
  }
  return (
    <span className={cx('ag-chat-member-avatar', className)} style={{ background: avatar.color }}>
      {!avatar.emoji && avatar.icon ? <Icon icon={avatar.icon} fallback={avatar.initials} /> : (avatar.emoji ?? avatar.initials)}
    </span>
  );
}

function cx(...parts: (string | undefined | false)[]): string {
  return parts.filter(Boolean).join(' ');
}
