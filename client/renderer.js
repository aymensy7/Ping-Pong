import {C} from '../shared/constants.js';

export class Renderer {
  constructor(canvas) { this.canvas=canvas;this.ctx=canvas.getContext('2d');this.trail=[];this.lastScore=''; }
  draw(s,side,predicted) {
    const {canvas,ctx:c}=this,dpr=Math.min(devicePixelRatio||1,3),w=canvas.clientWidth||450,h=w*C.width/C.height;
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
    c.setTransform(canvas.width/450,0,0,canvas.height/800,0,0);
    // Rotate the wide game world into portrait; each player's own paddle stays at the bottom.
    if(side==='right'){c.translate(450,0);c.rotate(Math.PI/2);}else{c.translate(0,800);c.rotate(-Math.PI/2);}
    c.fillStyle='#10121e';c.fillRect(0,0,800,450);
    const glow=c.createRadialGradient(400,220,10,400,220,420);glow.addColorStop(0,'#24203955');glow.addColorStop(1,'#10121e00');c.fillStyle=glow;c.fillRect(0,0,800,450);
    c.lineWidth=.6;c.strokeStyle='#a3a0d00b';
    c.beginPath();for(let x=40;x<800;x+=40){c.moveTo(x,0);c.lineTo(x,450);}for(let y=25;y<450;y+=40){c.moveTo(0,y);c.lineTo(800,y);}c.stroke();
    c.strokeStyle='#76739620';c.lineWidth=1;c.strokeRect(15,15,770,420);
    c.setLineDash([4,10]);c.strokeStyle='#8d86ba2e';c.beginPath();c.moveTo(400,15);c.lineTo(400,435);c.stroke();c.setLineDash([]);
    c.strokeStyle='#8d86ba12';c.beginPath();c.arc(400,225,66,0,Math.PI*2);c.stroke();
    c.fillStyle='#b4a6e008';c.font='800 80px Arial';c.textAlign='center';c.fillText('RALLY',400,253);
    // Colored goal rails remain subtle so the ball and paddles carry the focus.
    for(const [x,color] of [[0,'#a499ff'],[796,'#c4f75b']]){const rail=c.createLinearGradient(0,0,0,450);rail.addColorStop(0,color+'00');rail.addColorStop(.5,color+'55');rail.addColorStop(1,color+'00');c.fillStyle=rail;c.fillRect(x,0,4,450);}
    const state=s||{paddles:{left:{y:135},right:{y:238}},ball:{x:510,y:180,vx:0,vy:0}};
    const score=s?`${s.score.left}:${s.score.right}`:'';
    if(!s||s.status!=='playing'||score!==this.lastScore)this.trail=[];
    this.lastScore=score;
    if(s?.status==='playing'){
      const last=this.trail.at(-1);if(!last||Math.hypot(last.x-state.ball.x,last.y-state.ball.y)>2)this.trail.push({x:state.ball.x,y:state.ball.y});
      if(this.trail.length>7)this.trail.shift();
      this.trail.forEach((p,i)=>{c.fillStyle=`rgba(226,222,255,${(i+1)/this.trail.length*.12})`;c.beginPath();c.arc(p.x,p.y,2+i*.55,0,Math.PI*2);c.fill();});
    }
    for(const key of ['left','right']){
      const own=key===(side||'left'),y=own&&s?.status==='playing'?predicted:state.paddles[key].y,x=key==='left'?20:768,color=own?'#a499ff':'#c4f75b';
      c.fillStyle=color;c.shadowColor=color;c.shadowBlur=own?23:14;
      c.beginPath();c.roundRect(x,y,12,80,5);c.fill();c.shadowBlur=0;
      c.fillStyle='#ffffff60';c.fillRect(x+3,y+6,2,68);
    }
    c.shadowColor='#ded7ff';c.shadowBlur=20;c.fillStyle='#f7f6ff';c.beginPath();c.arc(state.ball.x,state.ball.y,8,0,Math.PI*2);c.fill();c.shadowBlur=0;
  }
}
