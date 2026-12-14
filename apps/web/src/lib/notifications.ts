import type { AppNotification } from '@chatit/shared';

export function notificationText(notification: AppNotification): string {
  const who = notification.actor?.username ?? 'Someone';
  switch (notification.type) {
    case 'friend_request':
      return `${who} sent you a friend request`;
    case 'friend_accepted':
      return `${who} accepted your friend request`;
    case 'room_invite':
      return `${who} invited you to ${notification.room ? `“${notification.room.topic}”` : 'a room'}`;
  }
}

export function notificationLink(notification: AppNotification): { to: string; label: string } | undefined {
  switch (notification.type) {
    case 'friend_request':
      return { to: '/friends', label: 'View' };
    case 'friend_accepted':
      return notification.actor ? { to: `/u/${notification.actor.username}`, label: 'Profile' } : undefined;
    case 'room_invite':
      return notification.room ? { to: `/r/${notification.room.id}`, label: 'Join' } : undefined;
  }
}
