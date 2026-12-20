import {randomUUID} from 'node:crypto';
import {send} from './protocol.js';

const INVITE_TTL = 60_000;

export class Friends {
  constructor(db, lobby) {
    this.lobby = lobby;
    this.invites = new Map();
    this.findUser = db.prepare('SELECT id, username FROM users WHERE username_normalized = ?');
    this.findFriends = db.prepare(
      'SELECT u.id, u.username FROM friends f JOIN users u ON u.id = f.friend_id WHERE f.owner_id = ? ORDER BY u.username_normalized',
    );
    this.findOwners = db.prepare('SELECT owner_id FROM friends WHERE friend_id = ?');
    this.findFriend = db.prepare('SELECT 1 FROM friends WHERE owner_id = ? AND friend_id = ?');
    this.insertFriend = db.prepare('INSERT OR IGNORE INTO friends (owner_id, friend_id) VALUES (?, ?)');
  }

  presence(player) {
    if (!this.lobby.isOnline(player)) return 'offline';
    return this.lobby.canStartMatch(player) ? 'online' : 'busy';
  }

  sync(player) {
    const friends = this.findFriends.all(player.user.id).map(({id, username}) => ({
      username,
      presence: this.presence(this.lobby.players.get(id)),
    }));
    send(player.ws, 'friend_list', {friends});
  }

  presenceChanged(player) {
    const presence = this.presence(player);
    for (const {owner_id: id} of this.findOwners.all(player.user.id)) {
      send(this.lobby.players.get(id)?.ws, 'friend_presence', {
        username: player.user.username, presence,
      });
    }
  }

  add(player, username) {
    const friend = this.findUser.get(username.toLowerCase());
    if (!friend) return this.feedback(player, 'Username not found.');
    if (friend.id === player.user.id) return this.feedback(player, 'Enter another player’s username.');
    this.insertFriend.run(player.user.id, friend.id);
    this.sync(player);
    this.feedback(player, friend.username + ' saved to your friends.');
  }

  invite(player, username) {
    const friend = this.findUser.get(username.toLowerCase());
    if (!friend || !this.findFriend.get(player.user.id, friend.id)) {
      return this.feedback(player, 'Add this username as a friend first.');
    }
    const recipient = this.lobby.players.get(friend.id);
    if (!this.lobby.canStartMatch(player) || !this.lobby.canStartMatch(recipient)) {
      return this.feedback(player, 'Both players must be available to play.');
    }
    if ([...this.invites.values()].some(invite => invite.sender === player)) {
      return this.feedback(player, 'You already have a pending invitation.');
    }

    const id = randomUUID();
    const timer = setTimeout(() => {
      this.finish(this.invites.get(id), 'Invitation expired.');
    }, INVITE_TTL);
    timer.unref();
    this.invites.set(id, {id, sender: player, recipient, timer, expiresAt: Date.now() + INVITE_TTL});
    send(recipient.ws, 'friend_invite_received', {id, username: player.user.username});
    this.feedback(player, 'Invitation sent to ' + friend.username + '.');
  }

  answer(player, id, accept) {
    const invite = this.invites.get(id);
    if (!invite || invite.recipient !== player) {
      return this.feedback(player, 'This invitation is no longer available.');
    }
    if (invite.expiresAt <= Date.now()) {
      this.finish(invite, 'Invitation expired.');
      return this.feedback(player, 'This invitation expired.');
    }
    if (!accept) {
      return this.finish(invite, player.user.username + ' declined your invitation.');
    }

    this.finish(invite);
    if (!this.lobby.startMatch(invite.sender, player)) {
      this.feedback(player, 'One of the players is no longer available.');
      this.feedback(invite.sender, 'One of the players is no longer available.');
    }
  }

  cancelInvitations(player) {
    for (const invite of this.invites.values()) {
      if (invite.sender === player || invite.recipient === player) {
        this.finish(invite, 'Invitation canceled.');
      }
    }
  }

  finish(invite, message) {
    if (!invite) return;
    this.invites.delete(invite.id);
    clearTimeout(invite.timer);
    send(invite.recipient.ws, 'friend_invite_closed', {id: invite.id});
    if (message) this.feedback(invite.sender, message);
  }

  feedback(player, message) {
    send(player.ws, 'friend_feedback', {message});
  }
}
