import {randomBytes} from 'node:crypto';
import {send} from './protocol.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL = 5 * 60_000;

export class RoomCodes {
  constructor(lobby) {
    this.lobby = lobby;
    this.waiting = new Map();
  }

  create(player) {
    const existing = player.waitingRoom;
    if (existing && Date.now() < existing.expiresAt) {
      return send(player.ws, 'room_waiting', {code: existing.code});
    }
    if (existing) this.cancel(player);
    if (!this.lobby.canStartMatch(player)) return this.error(player, 'Return to the lobby first.');

    let code;
    do {
      code = Array.from(randomBytes(8), byte => ALPHABET[byte & 31]).join('');
    } while (this.waiting.has(code));

    const waiting = {code, host: player, expiresAt: Date.now() + ROOM_TTL};
    waiting.timer = setTimeout(() => this.expire(waiting), ROOM_TTL);
    waiting.timer.unref();
    this.waiting.set(code, waiting);
    player.waitingRoom = waiting;
    this.lobby.dequeue(player);
    this.lobby.friends.cancelInvitations(player);
    this.lobby.friends.presenceChanged(player);
    send(player.ws, 'room_waiting', {code});
  }

  join(player, code) {
    const waiting = this.waiting.get(code.toUpperCase());
    if (waiting && waiting.expiresAt <= Date.now()) this.expire(waiting);
    if (!waiting || this.waiting.get(waiting.code) !== waiting || !this.lobby.isOnline(waiting.host)) {
      return this.error(player, 'Room code is invalid or expired.');
    }
    if (waiting.host === player) return this.error(player, 'Share your code with another player.');
    if (!this.lobby.canStartMatch(player)) return this.error(player, 'Return to the lobby first.');

    this.cancel(waiting.host);
    this.lobby.startMatch(waiting.host, player);
  }

  cancel(player) {
    const waiting = player.waitingRoom;
    if (!waiting) return;
    clearTimeout(waiting.timer);
    this.waiting.delete(waiting.code);
    player.waitingRoom = null;
  }

  expire(waiting) {
    if (this.waiting.get(waiting.code) !== waiting) return;
    this.lobby.leave(waiting.host);
    this.error(waiting.host, 'Room code expired. Create a new room to try again.');
  }

  error(player, message) {
    send(player.ws, 'error', {code: 'ROOM_CODE', message});
  }
}
