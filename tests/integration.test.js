import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';import WebSocket from 'ws';import {createApp} from '../server/index.js';import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const password='A long test password 123!';
async function setup(t,options={}){const r=await createApp({port:0,dbPath:':memory:',origins:['http://test.local'],secret:'test-secret-that-is-long-enough-for-sessions',graceMs:150,random:()=>.5,...options});await r.listen();t.after(()=>r.close());const url=`http://127.0.0.1:${r.server.address().port}`;return{r,url};}
class Client{
 constructor(url){this.url=url;this.cookie='';this.csrf='';this.messages=[];}
 async api(path,body,headers={}){const r=await fetch(this.url+'/api/auth/'+path,{method:body===undefined?'GET':'POST',headers:{Cookie:this.cookie,Origin:'http://test.local','Content-Type':'application/json','X-CSRF-Token':this.csrf,...headers},body:body===undefined?undefined:JSON.stringify(body)});const cookie=r.headers.get('set-cookie');if(cookie)this.cookie=cookie.split(';')[0];const data=r.status===204?{}:await r.json();if(data.csrf)this.csrf=data.csrf;return{status:r.status,data};}
 async register(name){await this.api('csrf');assert.equal((await this.api('register',{username:name,password})).status,201);return this;}
 async connect(){this.messages=[];this.ws=new WebSocket(this.url.replace('http','ws')+'/ws',{origin:'http://test.local',headers:{Cookie:this.cookie}});this.ws.on('message',b=>this.messages.push(JSON.parse(b)));this.ws.on('error',()=>{});await once(this.ws,'open');await this.wait('welcome');return this;}
 send(t,p={}){this.ws.send(JSON.stringify({t,...p}));}
 async wait(type,predicate=()=>true,timeout=6000){const end=Date.now()+timeout;while(Date.now()<end){const i=this.messages.findIndex(m=>m.t===type&&predicate(m));if(i>=0)return this.messages.splice(i,1)[0];await new Promise(r=>setTimeout(r,10));}throw Error('Timed out waiting for '+type);}
}
async function rejected(url,cookie,origin,expected){await new Promise((resolve,reject)=>{const ws=new WebSocket(url.replace('http','ws')+'/ws',{headers:{Cookie:cookie},origin});ws.on('unexpected-response',(_,res)=>{try{assert.equal(res.statusCode,expected);res.resume();resolve();}catch(e){reject(e);}});ws.on('error',()=>{});ws.on('open',()=>{ws.terminate();reject(Error('Unexpected open'));});});}
test('registration, Argon2id storage, CSRF, case normalization, rotation and logout',async t=>{const{r,url}=await setup(t);const a=new Client(url);assert.equal((await a.api('me')).status,401);await a.api('csrf');assert.equal((await a.api('register',{username:'player',password},{'X-CSRF-Token':'bad'})).status,403);await a.register('Player_One');assert.match(r.db.prepare('SELECT password_hash FROM users').get().password_hash,/^\$argon2id\$/);const b=new Client(url);await b.api('csrf');assert.equal((await b.api('register',{username:'player_ONE',password})).status,409);assert.equal((await b.api('login',{username:'Player_One',password:'incorrect long password'})).status,401);const before=b.cookie;assert.equal((await b.api('login',{username:'PLAYER_ONE',password})).status,200);assert.notEqual(before,b.cookie);const old=b.cookie;await b.connect();const closed=once(b.ws,'close');assert.equal((await b.api('logout',{})).status,204);assert.equal((await closed)[0],4001);await rejected(url,old,'http://test.local',401);assert.equal((await b.api('me')).status,401);});
test('unauthenticated, wrong Origin, duplicate sockets and malformed messages',async t=>{const{url}=await setup(t);await rejected(url,'','http://test.local',401);const a=await new Client(url).register('Alice');await rejected(url,a.cookie,'http://evil.test',403);await a.connect();await rejected(url,a.cookie,'http://test.local',409);a.ws.send('{broken');assert.equal((await a.wait('error')).code,'PROTOCOL');a.send('input',{seq:1,dir:999});assert.equal((await a.wait('error')).code,'PROTOCOL');a.send('made_up');await a.wait('error');a.send('ping',{ts:123});assert.equal((await a.wait('pong')).ts,123);a.ws.send('x'.repeat(1500));assert.equal((await once(a.ws,'close'))[0],1009);});
test('two accounts match; inputs affect their own paddle; reconnect resumes; timeout forfeits',async t=>{const{url}=await setup(t,{graceMs:500});const a=await new Client(url).register('Alice'),b=await new Client(url).register('Bob');await a.connect();await b.connect();a.send('join',{username:'Bob'});b.send('join');const ma=await a.wait('matched'),mb=await b.wait('matched');assert.notEqual(ma.side,mb.side);assert.equal(ma.opponentName,'Bob');await a.wait('state',s=>s.status==='playing');a.send('input',{seq:1,dir:-1,side:mb.side});const changed=await a.wait('state',s=>s.paddles[ma.side].y<175);assert.equal(changed.paddles[mb.side].y,185);b.ws.close();await a.wait('state',s=>s.status==='paused');await b.connect();await b.wait('matched');await a.wait('resumed');await a.wait('state',s=>s.status==='playing');b.ws.close();const result=await a.wait('gameover');assert.equal(result.winner,ma.side);assert.equal(result.reason,'reconnect_timeout');a.send('leave');await a.wait('lobby');});
test('two clients complete a match, rematch, and isolate stale-room broadcasts',async t=>{const{url,r}=await setup(t,{winScore:1});const a=await new Client(url).register('Alice'),b=await new Client(url).register('Bob');await a.connect();await b.connect();a.send('join');b.send('join');await a.wait('matched');await b.wait('matched');const state=await a.wait('state',s=>s.status==='playing');a.send('input',{seq:1,dir:-1});b.send('input',{seq:1,dir:-1});const [ra,rb]=await Promise.all([a.wait('gameover',()=>true,15000),b.wait('gameover',()=>true,15000)]);assert.deepEqual(ra,rb);assert.equal(ra.score[ra.winner],1);a.send('rematch');b.send('rematch');await a.wait('state',s=>s.status==='countdown'&&s.score.left===0&&s.score.right===0);assert.ok(state.tick>0);const oldRoom=[...r.lobby.rooms.values()][0];a.send('leave');await a.wait('lobby');a.send('join');await a.wait('queued');oldRoom.broadcast('error',{code:'STALE_ROOM'});a.send('ping',{ts:999});await a.wait('pong',m=>m.ts===999);assert.equal(a.messages.some(m=>m.code==='STALE_ROOM'),false);await b.wait('error',m=>m.code==='STALE_ROOM');b.send('leave');await b.wait('lobby');assert.equal(r.lobby.rooms.has(oldRoom.id),false);});
test('absolute session expiry closes socket and rejects old cookie',async t=>{const{url}=await setup(t,{ttl:600});const a=await new Client(url).register('Alice');await a.connect();assert.equal((await once(a.ws,'close'))[0],4001);assert.equal((await a.api('me')).status,401);await rejected(url,a.cookie,'http://test.local',401);});
test('persisted users and sessions survive restart when secret and DB path are stable',async t=>{const dir=await mkdtemp(join(tmpdir(),'rally-test-')),path=join(dir,'test.sqlite');t.after(()=>rm(dir,{recursive:true,force:true}));const opts={port:0,dbPath:path,origins:['http://test.local'],secret:'persistent-secret-with-at-least-32-characters'};let r=await createApp(opts);await r.listen();const a=await new Client(`http://127.0.0.1:${r.server.address().port}`).register('Alice');await r.close();r=await createApp(opts);await r.listen();t.after(()=>r.close());a.url=`http://127.0.0.1:${r.server.address().port}`;assert.equal((await a.api('me')).data.user.username,'Alice');});

test('four accounts play in two independent rooms at the same time', async t => {
  const {url, r} = await setup(t, {winScore: 1});
  const players = [];
  for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) {
    players.push(await (await new Client(url).register(name)).connect());
  }
  const [a, b, c, d] = players;
  for (const player of [a, b]) player.send('join');
  const [matchA, matchB] = await Promise.all([a.wait('matched'), b.wait('matched')]);
  for (const player of [c, d]) player.send('join');
  const [matchC, matchD] = await Promise.all([c.wait('matched'), d.wait('matched')]);
  assert.equal(matchA.roomId, matchB.roomId);
  assert.equal(matchC.roomId, matchD.roomId);
  assert.notEqual(matchA.roomId, matchC.roomId);

  await Promise.all(players.map(player => player.wait('state', state => state.status === 'playing')));
  const first = r.lobby.rooms.get(matchA.roomId);
  const second = r.lobby.rooms.get(matchC.roomId);
  second.game.ball = {x: 400, y: 225, vx: 0, vy: 0};
  a.send('input', {seq: 1, dir: -1});
  await a.wait('state', state => state.paddles[matchA.side].y < 175);
  assert.equal(second.game.paddles[matchC.side].y, 185);

  first.game.ball = {x: 807, y: 20, vx: 300, vy: 0};
  await Promise.all([a.wait('gameover'), b.wait('gameover')]);
  const tick = second.game.tick;
  await c.wait('state', state => state.tick > tick && state.status === 'playing');
  assert.deepEqual(second.game.score, {left: 0, right: 0});
  assert.equal(c.messages.some(message => message.t === 'gameover'), false);
  assert.equal(d.messages.some(message => message.t === 'gameover'), false);
});

test('saved friends report presence and a match starts only with the recipient’s acceptance', async t => {
  const {url, r} = await setup(t);
  const a = await (await new Client(url).register('Alice')).connect();
  const b = await new Client(url).register('Bob');
  const c = await (await new Client(url).register('Charlie')).connect();

  a.send('friend_add', {username: 'bOB'});
  const saved = await a.wait('friend_list', message => message.friends.length === 1);
  assert.deepEqual(saved.friends, [{username: 'Bob', presence: 'offline'}]);
  a.send('friend_add', {username: 'Bob'});
  await a.wait('friend_feedback', message => message.message.startsWith('Bob saved'));
  assert.equal(r.db.prepare('SELECT count(*) AS total FROM friends').get().total, 1);

  await b.connect();
  await a.wait('friend_presence', message => message.username === 'Bob' && message.presence === 'online');
  a.send('friend_invite', {username: 'Bob'});
  const first = await b.wait('friend_invite_received');
  c.send('friend_answer', {id: first.id, accept: true});
  await c.wait('friend_feedback');
  assert.equal(r.lobby.rooms.size, 0);
  b.send('friend_answer', {id: first.id, accept: false});
  await a.wait('friend_feedback', message => message.message.includes('declined'));
  assert.equal(r.lobby.rooms.size, 0);

  a.send('friend_invite', {username: 'Bob'});
  const second = await b.wait('friend_invite_received');
  b.send('friend_answer', {id: second.id, accept: true});
  const [ma, mb] = await Promise.all([a.wait('matched'), b.wait('matched')]);
  assert.equal(ma.roomId, mb.roomId);
  await a.wait('friend_presence', message => message.presence === 'busy');
  assert.equal(c.messages.some(message => message.t === 'matched'), false);

  b.ws.close();
  await a.wait('friend_presence', message => message.presence === 'offline');
  const closed = once(a.ws, 'close');
  a.ws.close();
  await closed;
  await a.connect();
  assert.deepEqual((await a.wait('friend_list')).friends, [{username: 'Bob', presence: 'offline'}]);
});

test('room codes are case-insensitive, single-use, cancellable, and independent of public matches', async t => {
  const {url, r} = await setup(t);
  const players = [];
  for (const name of ['Host', 'Guest', 'Alpha', 'Bravo']) {
    players.push(await (await new Client(url).register(name)).connect());
  }
  const [host, guest, a, b] = players;

  host.send('room_create');
  const {code} = await host.wait('room_waiting');
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  host.send('room_create');
  assert.equal((await host.wait('room_waiting')).code, code);
  host.send('room_join', {code});
  await host.wait('error', message => message.code === 'ROOM_CODE');
  assert.equal(r.lobby.rooms.size, 0);

  a.send('join');
  b.send('join');
  const [ma, mb] = await Promise.all([a.wait('matched'), b.wait('matched')]);
  assert.equal(ma.roomId, mb.roomId);

  guest.send('room_join', {code: code.toLowerCase()});
  const [mh, mg] = await Promise.all([host.wait('matched'), guest.wait('matched')]);
  assert.equal(mh.roomId, mg.roomId);
  assert.notEqual(mh.roomId, ma.roomId);
  assert.equal(r.lobby.rooms.size, 2);
  assert.equal(r.lobby.roomCodes.waiting.has(code), false);

  host.send('leave');
  guest.send('leave');
  await Promise.all([host.wait('lobby'), guest.wait('lobby')]);
  guest.send('room_join', {code});
  assert.match((await guest.wait('error')).message, /invalid or expired/);

  host.send('room_create');
  const canceled = await host.wait('room_waiting');
  host.send('leave');
  await host.wait('lobby');
  guest.send('room_join', {code: canceled.code});
  assert.match((await guest.wait('error')).message, /invalid or expired/);

  host.send('room_create');
  const expired = await host.wait('room_waiting');
  r.lobby.roomCodes.waiting.get(expired.code).expiresAt = Date.now() - 1;
  guest.send('room_join', {code: expired.code});
  await host.wait('lobby');
  assert.match((await host.wait('error')).message, /expired/);
  assert.match((await guest.wait('error')).message, /invalid or expired/);
  assert.deepEqual([...r.lobby.rooms.keys()], [ma.roomId]);
});
