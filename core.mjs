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
 if(!/\.png$/i.test(name))fail('Archivo no PNG: '+name);
 total+=size;if(flags&1||![0,8].includes(method)||size>20*1024*1024||total>100*1024*1024||offset+30>e||v(offset)!==0x04034b50)fail('Entrada ZIP no compatible');
 const start=offset+30+u(offset+26)+u(offset+28);if(start+compressed>e)fail('ZIP truncado');
 let bytes=a.slice(start,start+compressed);
 if(method===8){const reader=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();const chunks=[];let length=0;try{while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>size)fail('Expansión ZIP excesiva');chunks.push(value)}}finally{await reader.cancel()}bytes=new Uint8Array(length);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length}}
 if(crc32(bytes)!==crc)fail('CRC ZIP incorrecto');if(bytes.length!==size)fail('Tamaño ZIP incorrecto');const dimensions=png(bytes);out.push({name,bytes,...dimensions,sha256:await hash(bytes)});
 }if(p!==e)fail('Directorio ZIP inconsistente');return out;
}
export function validate(id,n,files){
 if(!validId(id)||!Number.isInteger(n)||n<1||n>40)fail('Identificador o cantidad RVE inválidos');
 const expected=roles(n),names=files.map(f=>f.role);if(names.length!==expected.length||new Set(names).size!==names.length||expected.some(k=>!names.includes(k)))fail('Asignación incompleta o duplicada');
}
const b64=a=>{let s='';for(let i=0;i<a.length;i+=16384)s+=String.fromCharCode(...a.subarray(i,i+16384));return btoa(s)};
const un64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
export async function upload({id,n,files,token,report=()=>{},request=fetch}){
 validate(id,n,files);if(!token.trim())fail('Token requerido');
 const api=async(path,method='GET',body)=>{const res=await request(ROOT+path,{method,redirect:'error',cache:'no-store',credentials:'omit',headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!res.ok)fail('GitHub HTTP '+res.status+' en '+path);return res.json()};
 const ref='/git/ref/heads/'+BRANCH,head=(await api(ref)).object.sha,base=(await api('/git/commits/'+head)).tree.sha;
 const prefix='docs/pruebas-transferencia/cargador/'+id+'/';
 const existing=await api('/git/trees/'+base+'?recursive=1');if(existing.truncated)fail('Árbol truncado: no se puede comprobar destino');if(existing.tree.some(x=>x.path===prefix.slice(0,-1)||x.path.startsWith(prefix)))fail('El destino ya existe; no se sobrescribe');
 const tree=[],manifest=[];
 for(const f of files){const digest=await hash(f.bytes);if(digest!==f.sha256)fail('Archivo alterado: '+f.name);png(f.bytes);const path=prefix+f.role+'.png';const blob=await api('/git/blobs','POST',{content:b64(f.bytes),encoding:'base64'});const copy=await api('/git/blobs/'+blob.sha);if(copy.encoding!=='base64')fail('Respuesta binaria inválida');const bytes=un64(copy.content);if(bytes.length!==f.bytes.length||await hash(bytes)!==digest)fail('Integridad remota incorrecta');tree.push({path,mode:'100644',type:'blob',sha:blob.sha});manifest.push({path,original:f.name,bytes:bytes.length,sha256:digest});report('Verificado: '+f.role)}
 const manifestPath=prefix+'imagenes.json';if(existing.tree.some(x=>x.path===manifestPath))fail('Manifiesto existente');
 tree.push({path:manifestPath,mode:'100644',type:'blob',content:JSON.stringify({id,files:manifest},null,2)+'\n'});
 const t=await api('/git/trees','POST',{base_tree:base,tree});const checked=await api('/git/trees/'+t.sha+'?recursive=1');if(checked.truncated||tree.filter(x=>x.sha).some(x=>!checked.tree.some(y=>y.path===x.path&&y.sha===x.sha)))fail('Árbol candidato incorrecto');const c=await api('/git/commits','POST',{message:'BVI: imágenes aprobadas '+id,tree:t.sha,parents:[head]});
 if((await api(ref)).object.sha!==head)fail('Rama modificada durante la carga; repetir');
 await api('/git/refs/heads/'+BRANCH,'PATCH',{sha:c.sha,force:false});
 if((await api(ref)).object.sha!==c.sha)fail('No se pudo confirmar la punta de rama');
 const committed=await api('/git/trees/'+t.sha+'?recursive=1');if(committed.truncated||tree.filter(x=>x.sha).some(x=>!committed.tree.some(y=>y.path===x.path&&y.sha===x.sha)))fail('Commit creado; verificación de rutas pendiente');
 return {commit:c.sha,manifest};
}
