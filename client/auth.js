let csrf='';
export async function request(path,body){const response=await fetch('/api/auth/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});const data=response.status===204?{}:await response.json();if(!response.ok){const e=Error(data.error?.message||'Request failed.');e.status=response.status;throw e;}if(data.csrf)csrf=data.csrf;return data;}
export const refreshCsrf=()=>request('csrf');
