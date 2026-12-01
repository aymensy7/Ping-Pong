import {C,clamp} from '../shared/constants.js';
export class SnapshotBuffer {
 constructor(){this.clear();}clear(){this.states=[];}
 push(state){const last=this.states.at(-1);if(last&&(last.s.status!==state.status||last.s.score.left!==state.score.left||last.s.score.right!==state.score.right||state.tick<last.s.tick))this.clear();this.states.push({time:performance.now(),s:state});if(this.states.length>30)this.states.shift();}
 sample(now){if(!this.states.length)return null;const target=now-C.interpolationMs;while(this.states.length>2&&this.states[1].time<=target)this.states.shift();const a=this.states[0],b=this.states[1];if(!b||target<a.time)return structuredClone(a.s);const f=clamp((target-a.time)/(b.time-a.time),0,1),s=structuredClone(b.s);s.ball.x=a.s.ball.x+(b.s.ball.x-a.s.ball.x)*f;s.ball.y=a.s.ball.y+(b.s.ball.y-a.s.ball.y)*f;for(const side of ['left','right'])s.paddles[side].y=a.s.paddles[side].y+(b.s.paddles[side].y-a.s.paddles[side].y)*f;return s;}
}
// Local paddle integrates immediately; authoritative snapshots reconcile it using RTT and pending input history.
export class Prediction {
 constructor(){this.reset();}reset(){this.y=185;this.dir=0;this.seq=0;this.pending=[];this.correction=0;}
 input(dir){this.dir=dir;const m={seq:++this.seq,dir,time:performance.now()};this.pending.push(m);return {seq:m.seq,dir};}
 reconcile(s,side,rtt){const p=s.paddles[side],ack=s.ackSeq?.[side]??p.seq;this.pending=this.pending.filter(i=>i.seq>ack);const now=performance.now();let time=now-Math.min(rtt/2,100),dir=p.dir,y=p.y;for(const i of this.pending){const next=clamp(i.time,time,now);y=clamp(y+dir*C.paddleSpeed*(next-time)/1000,0,370);dir=i.dir;time=next;}y=clamp(y+dir*C.paddleSpeed*(now-time)/1000,0,370);if(s.status!=='playing'){this.y=p.y;this.correction=0;return;}this.correction=y-this.y;}
 frame(dt,playing){if(!playing)return;this.y=clamp(this.y+this.dir*C.paddleSpeed*dt,0,370);const part=this.correction*Math.min(1,dt*18);this.y=clamp(this.y+part,0,370);this.correction-=part;}
}
