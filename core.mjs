export const BRANCH='infra/produccion-bvi';
const ROOT='https://api.github.com/repos/javier-efrain/biblia-visual-interactiva';
const fail=m=>{throw new Error(m)};
export const validId=s=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)&&s.length<=80;
export const roles=n=>['banner','contexto','exegesis','ensenanza','devocional',...Array.from({length:n},(_,i)=>'rve-'+String(i+1).padStart(2,'0'))];
export const hash=async a=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',a)),v=>v.toString(16).padStart(2,'0')).join('');
const crcTable=Uint32Array.from({length:256},(_,i)=>{for(let j=0;j<8;j++)i=(i>>>1)^((i&1)?0xedb88320:0);return i>>>0});
export function crc32(a){let c=0xffffffff;for(const b of a)c=(c>>>8)^crcTable[(c^b)&255];return (c^0xffffffff)>>>0}
export function png(a){
 const d=new DataView(a.buffer,a.byteOffset,a.byteLength);
 if(a.length<45||d.getUint32(0)!==0x89504e47||d.getUint32(4)!==0x0d0a1a0a||d.getUint32(8)!==13||d.getUint32(12)!==0x49484452)fail('PNG inválido');
 const w=d.getUint32(16),h=d.getUint32(20);if(!w||!h||w*h>50000000)fail('Dimensiones inválidas');
 let p=8, idat=false,end=false;
 while(p+12<=a.length){const n=d.getUint32(p),t=d.getUint32(p+4);if(n>a.length-p-12)fail('PNG truncado');if(crc32(a.subarray(p+4,p+8+n))!==d.getUint32(p+8+n))fail('CRC PNG incorrecto');if(t===0x49444154)idat=true;p+=12+n;if(t===0x49454e44){end=n===0&&p===a.length;break}}
 if(!idat||!end)fail('PNG incompleto');return {w,h};
}
export function webp(a){
 const d=new DataView(a.buffer,a.byteOffset,a.byteLength),tag=p=>String.fromCharCode(...a.subarray(p,p+4));
 if(a.length<30||tag(0)!=='RIFF'||tag(8)!=='WEBP'||d.getUint32(4,true)!==a.length-8)fail('WebP inválido');
 let p=12,w=0,h=0,frame=false;
 while(p+8<=a.length){const t=tag(p),n=d.getUint32(p+4,true),s=p+8;if(n>a.length-s||s+n+(n%2)>a.length)fail('WebP truncado');
 if(t==='ANIM'||t==='ANMF')fail('WebP animado no admitido');
 if(t==='VP8X'){if(n!==10||a[s]&2)fail('WebP extendido inválido');w=1+a[s+4]+256*a[s+5]+65536*a[s+6];h=1+a[s+7]+256*a[s+8]+65536*a[s+9]}
 if(t==='VP8 '){if(n<10||a[s+3]!==157||a[s+4]!==1||a[s+5]!==42)fail('VP8 inválido');const x=d.getUint16(s+6,true)&16383,y=d.getUint16(s+8,true)&16383;if(w&&(w!==x||h!==y))fail('Dimensiones WebP inconsistentes');w=x;h=y;frame=true}
 if(t==='VP8L'){if(n<5||a[s]!==47)fail('VP8L inválido');const b=d.getUint32(s+1,true),x=1+(b&16383),y=1+((b>>>14)&16383);if(w&&(w!==x||h!==y))fail('Dimensiones WebP inconsistentes');w=x;h=y;frame=true}
 p=s+n+(n%2)}
 if(p!==a.length||!frame||!w||!h||w*h>50000000)fail('WebP incompleto');return {w,h};
}
export function imageInfo(a,name){if(/\.png$/i.test(name))return {...png(a),ext:'png'};if(/\.webp$/i.test(name))return {...webp(a),ext:'webp'};fail('Formato no admitido')}
export async function retryNetwork(fn,report=()=>{},wait=ms=>new Promise(r=>setTimeout(r,ms))){for(let i=0;;i++){try{return await fn()}catch(e){if(i>=3||!e.retryable)throw e;report('Reintento de red '+(i+1)+' de 3');await wait(500*2**i)}}}
export async function unzip(a){
 if(a.length>100*1024*1024||a.length<22)fail('ZIP fuera de límites');
 const d=new DataView(a.buffer,a.byteOffset,a.byteLength),u=p=>d.getUint16(p,true),v=p=>d.getUint32(p,true);
 let e=a.length-22;while(e>=Math.max(0,a.length-65557)&&v(e)!==0x06054b50)e--;if(e<0||e<Math.max(0,a.length-65557)||e+22+u(e+20)!==a.length||u(e+4)||u(e+6)||u(e+8)!==u(e+10))fail('ZIP no compatible');
 const count=u(e+10),out=[],seen=new Set();let p=v(e+16),total=0; if(count>100||p+v(e+12)!==e)fail('Directorio ZIP inválido');
 for(let i=0;i<count;i++){
 if(p+46>e||v(p)!==0x02014b50)fail('Directorio ZIP dañado');
 const crc=v(p+16),flags=u(p+8),method=u(p+10),compressed=v(p+20),size=v(p+24),nl=u(p+28),extra=u(p+30),comment=u(p+32),offset=v(p+42);
 if(p+46+nl+extra+comment>e)fail('Nombre ZIP inválido');
 const name=new TextDecoder('utf-8',{fatal:true}).decode(a.subarray(p+46,p+46+nl));p+=46+nl+extra+comment;
 if(name.includes('\\')||name.startsWith('/')||name.split('/').includes('..')||name.includes('\0'))fail('Ruta ZIP insegura');
 if(name.endsWith('/')||name.startsWith('__MACOSX/')||name.endsWith('/.DS_Store'))continue;
 if(seen.has(name))fail('Entrada ZIP duplicada');seen.add(name);
 if(!/\.(png|webp)$/i.test(name))fail('Archivo no PNG/WebP: '+name);
 total+=size;if(flags&1||![0,8].includes(method)||size>20*1024*1024||total>100*1024*1024||offset+30>e||v(offset)!==0x04034b50)fail('Entrada ZIP no compatible');
 const start=offset+30+u(offset+26)+u(offset+28);if(start+compressed>e)fail('ZIP truncado');
 let bytes=a.slice(start,start+compressed);
 if(method===8){const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const chunks=[];let length=0;try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>size)fail('Expansión ZIP excesiva');chunks.push(value)}}finally{await reader.cancel()}bytes=new Uint8Array(length);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}}
 if(crc32(bytes)!==crc)fail('CRC ZIP incorrecto');if(bytes.length!==size)fail('Tamaño ZIP incorrecto');const dimensions=imageInfo(bytes,name);out.push({name,bytes,...dimensions,sha256:await hash(bytes)});
 }if(p!==e)fail('Directorio ZIP inconsistente');return out;
}
export function validate(id,n,files,partial=false){
 if(partial){const names=files.map(f=>f.role);if(!validId(id)||!names.length||names.length>45||new Set(names).size!==names.length||names.some(k=>!roles(40).includes(k))||files.some(f=>f.ext!=='webp'||! /\.webp$/i.test(f.name)))fail('Entrega parcial inválida');return;}
 if(!validId(id)||!Number.isInteger(n)||n<1||n>40)fail('Identificador o cantidad RVE inválidos');
 const expected=roles(n),names=files.map(f=>f.role);if(names.length!==expected.length||new Set(names).size!==names.length||expected.some(k=>!names.includes(k)))fail('Asignación incompleta o duplicada');
}
const b64=a=>{let s='';for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s)};
const un64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
export async function upload({id,n,files,token,partial=false,report=()=>{},request=fetch}){
 validate(id,n,files,partial);if(!token.trim())fail('Token requerido');
 const api=async(path,method='GET',body)=>{const operation=async()=>{let res;try{res=await request(ROOT+path,{method,redirect:'error',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});}catch(e){throw Object.assign(new Error('Error de red en '+path),{retryable:true})}if(!res.ok)throw Object.assign(new Error('GitHub HTTP '+res.status+' en '+path),{retryable:[408,429,500,502,503,504].includes(res.status)});try{return await res.json()}catch(e){throw Object.assign(new Error('Respuesta incompleta en '+path),{retryable:true})}};return method==='GET'||(method==='POST'&&path==='/git/blobs')?retryNetwork(operation,report):operation()};
 const ref='/git/ref/heads/'+BRANCH,head=(await api(ref)).object.sha,base=(await api('/git/commits/'+head)).tree.sha;
 const prefix='docs/pruebas-transferencia/cargador/'+id+'/';
 const existing=await api('/git/trees/'+base+'?recursive=1');if(existing.truncated)fail('Árbol truncado: no se puede comprobar destino');if(existing.tree.some(x=>x.path===prefix.slice(0,-1)||x.path.startsWith(prefix)))fail('El destino ya existe; no se sobrescribe');
 const tree=[],manifest=[];
 let completed=0;for(const f of files){report('Procesando '+(completed+1)+'/'+files.length+': '+f.role);const digest=await hash(f.bytes);if(digest!==f.sha256)fail('Archivo alterado: '+f.name);const {ext}=imageInfo(f.bytes,f.name);if(partial&&ext!=='webp')fail('Entrega parcial requiere WebP');const path=prefix+f.role+'.'+ext;const blob=await api('/git/blobs','POST',{content:b64(f.bytes),encoding:'base64'});const copy=await api('/git/blobs/'+blob.sha);if(copy.encoding!=='base64')fail('Respuesta binaria inválida');const bytes=un64(copy.content);if(bytes.length!==f.bytes.length||await hash(bytes)!==digest)fail('Integridad remota incorrecta');tree.push({path,mode:'100644',type:'blob',sha:blob.sha});manifest.push({path,original:f.name,bytes:bytes.length,sha256:digest});completed++;report('Verificado: '+f.role+' ('+completed+'/'+files.length+')')}
 const manifestPath=prefix+'imagenes.json';if(existing.tree.some(x=>x.path===manifestPath))fail('Manifiesto existente');
 tree.push({path:manifestPath,mode:'100644',type:'blob',content:JSON.stringify({id,files:manifest},null,2)+'\n'});
 const t=await api('/git/trees','POST',{base_tree:base,tree});const checked=await api('/git/trees/'+t.sha+'?recursive=1');if(checked.truncated||tree.filter(x=>x.sha).some(x=>!checked.tree.some(y=>y.path===x.path&&y.sha===x.sha)))fail('Árbol candidato incorrecto');const c=await api('/git/commits','POST',{message:'BVI: imágenes aprobadas '+id,tree:t.sha,parents:[head]});
 if((await api(ref)).object.sha!==head)fail('Rama modificada durante la carga; repetir');
 await api('/git/refs/heads/'+BRANCH,'PATCH',{sha:c.sha,force:false});
 if((await api(ref)).object.sha!==c.sha)fail('No se pudo confirmar la punta de rama');
 const committed=await api('/git/trees/'+t.sha+'?recursive=1');if(committed.truncated||tree.filter(x=>x.sha).some(x=>!committed.tree.some(y=>y.path===x.path&&y.sha===x.sha)))fail('Commit creado; verificación de rutas pendiente');
 return {commit:c.sha,manifest};
}
