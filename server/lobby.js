import {randomUUID} from 'node:crypto';
import {Room} from './room.js';
import {send} from './protocol.js';

export class Lobby {
  constructor(options = {}) {
    this.options = options;
    this.players = new Map();
    this.queue = [];
    this.rooms = new Map();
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
    return player;
  }

  isOnline(player) {
    return player?.ws?.readyState === 1 && this.players.get(player.user.id) === player;
  }

  canStartMatch(player) {
    return this.isOnline(player) && !player.room;
  }

  startMatch(left, right) {
    if (left === right || !this.canStartMatch(left) || !this.canStartMatch(right)) return;
    this.dequeue(left);
    this.dequeue(right);

    const room = new Room(randomUUID(), left, right, this.options);
    this.rooms.set(room.id, room);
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
  }

  disconnect(player, permanent = false) {
    this.dequeue(player);
    player.ws = null;
    if (permanent) {
      this.leave(player, 'logout');
      this.players.delete(player.user.id);
    } else if (player.room && player.room.game.status !== 'finished') {
      player.room.disconnect(player);
    } else {
      if (player.room) this.leave(player, 'disconnect');
      this.players.delete(player.user.id);
    }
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
