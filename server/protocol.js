export function parse(raw,isBinary=false){
 if(isBinary||raw.length>1024)throw Error('Message must be JSON text, at most 1 KB.');
 const m=JSON.parse(raw.toString());if(!m||typeof m!=='object'||Array.isArray(m)||!['join','input','ready','rematch','leave','ping','friend_add','friend_invite','friend_answer','room_create','room_join'].includes(m.t))throw Error('Unknown message type.');
 if(m.t==='input'&&(!Number.isSafeInteger(m.seq)||m.seq<1||![-1,0,1].includes(m.dir)))throw Error('Invalid input.');
 if(m.t==='ping'&&(!Number.isFinite(m.ts)||m.ts<0))throw Error('Invalid timestamp.');
 if(['friend_add','friend_invite'].includes(m.t)&&(typeof m.username!=='string'||!/^[A-Za-z0-9_]{3,20}$/.test(m.username)))throw Error('Invalid username.');
 if(m.t==='friend_answer'&&(typeof m.id!=='string'||!/^[0-9a-f-]{36}$/.test(m.id)||typeof m.accept!=='boolean'))throw Error('Invalid invitation answer.');
 if(m.t==='room_join'&&(typeof m.code!=='string'||!m.code.match(/^[A-HJ-NP-Z2-9]{8}$/i)))throw Error('Invalid room code.');
 return m;
}
export function send(ws,t,data={}){if(ws?.readyState===1){if(ws.bufferedAmount>65536){ws.close(1013,'Slow connection');return;}ws.send(JSON.stringify({t,...data}));}}
