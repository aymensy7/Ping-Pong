import {randomUUID} from 'node:crypto';
import {Room} from './room.js';
import {send} from './protocol.js';
import {Friends} from './friends.js';
import {RoomCodes} from './room-codes.js';

export class Lobby {
  constructor(options, db) {
    this.options = options;
    this.players = new Map();
    this.queue = [];
    this.rooms = new Map();
    this.friends = new Friends(db, this);
    this.roomCodes = new RoomCodes(this);
  }

  connect(user, ws, sid) {
    let player = this.players.get(user.id);
    if (player) {
      player.ws = ws;
      player.sid = sid;
      player.room?.reconnect(player);
    } else {
      player = {user, ws, sid, room: null};
      this.players.set(user.id, player);
    }
    this.friends.sync(player);
    this.friends.presenceChanged(player);
    return player;
  }

  isOnline(player) {
    return player?.ws?.readyState === 1 && this.players.get(player.user.id) === player;
  }

  canStartMatch(player) {
    return this.isOnline(player) && !player.room && !player.waitingRoom;
  }

  startMatch(left, right) {
    if (left === right || !this.canStartMatch(left) || !this.canStartMatch(right)) return;
    this.dequeue(left);
    this.dequeue(right);

    const room = new Room(randomUUID(), left, right, this.options);
    this.rooms.set(room.id, room);
    for (const player of [left, right]) {
      this.friends.cancelInvitations(player);
      this.friends.presenceChanged(player);
    }
    return room;
  }

  join(player) {
    if (!this.canStartMatch(player) || this.queue.includes(player)) return;
    this.queue = this.queue.filter(candidate => this.canStartMatch(candidate));
    this.queue.push(player);
    send(player.ws, 'queued', {position: this.queue.length});

    const [left, right] = this.queue;
    if (right) this.startMatch(left, right);
  }

  dequeue(player) {
    this.queue = this.queue.filter(candidate => candidate !== player);
  }

  leave(player, reason = 'leave') {
    this.dequeue(player);
    this.roomCodes.cancel(player);
    if (player.room) {
      const room = player.room;
      room.forfeit(player.side, reason);
      room.votes.clear();
      player.room = null;
      if (!Object.values(room.players).some(member => member.room === room)) {
        this.rooms.delete(room.id);
      }
    }
    send(player.ws, 'lobby');
    if (this.isOnline(player)) this.friends.presenceChanged(player);
  }

  disconnect(player, permanent = false) {
    this.dequeue(player);
    this.roomCodes.cancel(player);
    player.ws = null;
    this.friends.cancelInvitations(player);
    if (permanent) {
      this.leave(player, 'logout');
      this.players.delete(player.user.id);
    } else if (player.room && player.room.game.status !== 'finished') {
      player.room.disconnect(player);
    } else {
      if (player.room) this.leave(player, 'disconnect');
      this.players.delete(player.user.id);
    }
    this.friends.presenceChanged(player);
  }

  update(dt) {
    for (const room of this.rooms.values()) room.update(dt);
    for (const [id, player] of this.players) {
      if (!player.ws && (!player.room || player.room.game.status === 'finished')) {
        if (player.room) this.leave(player, 'disconnect');
        this.players.delete(id);
      }
    }
  }

  broadcast() {
    for (const room of this.rooms.values()) room.snapshot();
  }
}
