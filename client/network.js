export class Network {
 constructor(onMessage,onClose){this.onMessage=onMessage;this.onClose=onClose;this.rtt=0;this.generation=0;}
 connect(){this.stopped=false;const generation=++this.generation;return new Promise((resolve,reject)=>{const ws=new WebSocket(`${location.protocol==='https:'?'wss':'ws'}://${location.host}/ws`);this.ws=ws;ws.onmessage=e=>{if(generation!==this.generation)return;const m=JSON.parse(e.data);if(m.t==='pong')this.rtt=performance.now()-m.ts;this.onMessage(m);if(m.t==='welcome'){resolve();clearInterval(this.pinger);this.pinger=setInterval(()=>this.send('ping',{ts:performance.now()}),2000);}};ws.onerror=()=>reject(Error('Could not connect to the game server.'));ws.onclose=e=>{if(generation!==this.generation)return;clearInterval(this.pinger);reject(Error('Game connection closed.'));if(!this.stopped)this.onClose(e);};});}
 send(t,p={}){if(this.ws?.readyState===1)this.ws.send(JSON.stringify({t,...p}));}
 stop(){this.stopped=true;++this.generation;clearInterval(this.pinger);this.ws?.close();}
}
