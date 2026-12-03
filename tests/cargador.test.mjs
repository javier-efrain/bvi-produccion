import {test} from 'node:test';import assert from 'node:assert/strict';import {validId,roles,validate,png,hash,unzip,upload,crc32} from '../core.mjs';
test('validación de roles y rutas',()=>{assert.equal(validId('../x'),false);assert.equal(roles(4).length,9);assert.throws(()=>validate('x',1,[]));validate('x',1,roles(1).map(role=>({role})));assert.throws(()=>png(new Uint8Array(50)))});
test('hash y ZIP inválido',async()=>{assert.equal(await hash(new TextEncoder().encode('abc')),'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');await assert.rejects(unzip(new Uint8Array(22)))});
test('no sobrescribe destino existente',async()=>{let calls=0;const request=async()=>({ok:true,json:async()=>[++calls===1?{object:{sha:'head'}}:calls===2?{tree:{sha:'tree'}}:{tree:[{path:'docs/pruebas-transferencia/cargador/x/banner.png'}]}][0]});await assert.rejects(upload({id:'x',n:1,files:roles(1).map(role=>({role})),token:'fake',request}),/ya existe/);assert.equal(calls,3)});

import {deflateRawSync} from 'node:zlib';
const chunk=(type,data)=>{const t=Buffer.from(type),b=Buffer.alloc(data.length+12);b.writeUInt32BE(data.length);t.copy(b,4);Buffer.from(data).copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);return b};
const ih=Buffer.alloc(13);ih.writeUInt32BE(1);ih.writeUInt32BE(1,4);ih[8]=8;ih[9]=2;
import {deflateSync} from 'node:zlib';
const image=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',ih),chunk('IDAT',deflateSync(Buffer.from([0,255,0,0]))),chunk('IEND',Buffer.alloc(0))]);
function zip(name,bytes,method=8){const n=Buffer.from(name),z=method===8?deflateRawSync(bytes):bytes,l=Buffer.alloc(30),c=Buffer.alloc(46),e=Buffer.alloc(22);l.writeUInt32LE(0x04034b50);l.writeUInt16LE(20,4);l.writeUInt16LE(method,8);l.writeUInt32LE(crc32(bytes),14);l.writeUInt32LE(z.length,18);l.writeUInt32LE(bytes.length,22);l.writeUInt16LE(n.length,26);c.writeUInt32LE(0x02014b50);c.writeUInt16LE(20,6);c.writeUInt16LE(method,10);c.writeUInt32LE(crc32(bytes),16);c.writeUInt32LE(z.length,20);c.writeUInt32LE(bytes.length,24);c.writeUInt16LE(n.length,28);e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);e.writeUInt32LE(c.length+n.length,12);e.writeUInt32LE(l.length+n.length+z.length,16);return Buffer.concat([l,n,z,c,n,e])}
test('ZIP real almacenado y comprimido conserva bytes',async()=>{for(const m of [0,8]){const [f]=await unzip(zip('banner.png',image,m));assert.deepEqual(Buffer.from(f.bytes),image);assert.equal(f.sha256,await hash(image))}});
test('rechaza traversal y CRC alterado',async()=>{await assert.rejects(unzip(zip('../banner.png',image)),/insegura/);const b=Buffer.from(image);b[45]^=1;assert.throws(()=>png(b),/CRC/);const z=zip('banner.png',image,0);z[40]^=1;await assert.rejects(unzip(z),/CRC/)});
test('transferencia simulada completa y fallo sin actualizar rama',async()=>{for(const corrupt of [false,true]){const files=await Promise.all(roles(4).map(async role=>({role,name:role+'.png',bytes:image,sha256:await hash(image)})));let head='head',tree=[],patches=0,blobs=new Map();const request=async(url,opts)=>{const p=url.split('/repos/javier-efrain/biblia-visual-interactiva')[1],body=opts.body?JSON.parse(opts.body):null;let result;if(p==='/git/ref/heads/infra/produccion-bvi')result={object:{sha:head}};else if(p==='/git/commits/head')result={tree:{sha:'base'}};else if(p==='/git/trees/base?recursive=1')result={tree:[]};else if(p==='/git/blobs'&&opts.method==='POST'){const sha='blob'+blobs.size;blobs.set(sha,body.content);result={sha}}else if(p.startsWith('/git/blobs/'))result={encoding:'base64',content:corrupt?'AA==':blobs.get(p.split('/').pop())};else if(p==='/git/trees'){tree=body.tree;result={sha:'candidate'}}else if(p==='/git/trees/candidate?recursive=1')result={tree};else if(p==='/git/commits')result={sha:'commit'};else if(p==='/git/refs/heads/infra/produccion-bvi'){assert.equal(body.force,false);patches++;head=body.sha;result={}}else throw Error(p);return {ok:true,json:async()=>result}};if(corrupt){await assert.rejects(upload({id:'pilot',n:4,files,token:'fake',request}),/Integridad/);assert.equal(patches,0)}else{const result=await upload({id:'pilot',n:4,files,token:'fake',request});assert.equal(result.manifest.length,9);assert.equal(patches,1);assert.ok(tree.every(x=>x.path.startsWith('docs/pruebas-transferencia/cargador/pilot/')))}}});

import {webp,retryNetwork} from '../core.mjs';
test('WebP estático y ZIP conserva bytes',async()=>{const b=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==','base64');b.writeUInt32LE(b.length-8,4);const n=b.readUInt32LE(16);const a=b.subarray(0,20+n+(n%2));a.writeUInt32LE(a.length-8,4);assert.deepEqual(webp(a),{w:1,h:1});const [f]=await unzip(zip('banner.webp',a));assert.equal(f.ext,'webp');assert.equal(f.sha256,await hash(a));assert.throws(()=>webp(a.subarray(0,-1)))});
test('reintenta fallos transitorios y no permanentes',async()=>{let n=0;assert.equal(await retryNetwork(async()=>{if(++n<3)throw Object.assign(Error('red'),{retryable:true});return 42},()=>{},async()=>{}),42);assert.equal(n,3);n=0;await assert.rejects(retryNetwork(async()=>{n++;throw Error('permanente')},()=>{},async()=>{}));assert.equal(n,1)});

test('entrega parcial: ZIP WebP individual, roles discontinuos y rechazos',async()=>{
 const b=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/v89WAAAAA==','base64');
 const n=b.readUInt32LE(16),a=b.subarray(0,20+n+(n%2));a.writeUInt32LE(a.length-8,4);
 const [f]=await unzip(zip('rve-03.webp',a));f.role='rve-03';
 validate('lote-1',0,[f],true);
 validate('lote-2',0,[f,{...f,role:'banner',name:'banner.webp'}],true);
 assert.throws(()=>validate('lote-1',0,[],true));
 assert.throws(()=>validate('lote-1',0,[f,f],true));
 assert.throws(()=>validate('lote-1',0,[{...f,role:'rve-41'}],true));
 assert.throws(()=>validate('lote-1',0,[{...f,ext:'png',name:'rve-03.png'}],true));
 assert.throws(()=>validate('lote-1',3,[f]));
 let head='head',tree=[],blobs=new Map(),patches=0;
 const request=async(url,opts)=>{const p=url.split('/repos/javier-efrain/biblia-visual-interactiva')[1],body=opts.body?JSON.parse(opts.body):null;let result;
 if(p==='/git/ref/heads/infra/produccion-bvi')result={object:{sha:head}};
 else if(p==='/git/commits/head')result={tree:{sha:'base'}};
 else if(p==='/git/trees/base?recursive=1')result={tree:[]};
 else if(p==='/git/blobs'&&opts.method==='POST'){blobs.set('blob',body.content);result={sha:'blob'}}
 else if(p==='/git/blobs/blob')result={encoding:'base64',content:blobs.get('blob')};
 else if(p==='/git/trees'){tree=body.tree;result={sha:'candidate'}}
 else if(p==='/git/trees/candidate?recursive=1')result={tree};
 else if(p==='/git/commits')result={sha:'commit'};
 else if(p==='/git/refs/heads/infra/produccion-bvi'){assert.equal(body.force,false);patches++;head=body.sha;result={}}
 else throw Error(p);return {ok:true,json:async()=>result}};
 const result=await upload({id:'lote-1',n:0,files:[f],partial:true,token:'fake',request});
 assert.equal(patches,1);assert.equal(result.manifest.length,1);assert.equal(result.manifest[0].sha256,f.sha256);
 assert.equal(result.manifest[0].path,'docs/pruebas-transferencia/cargador/lote-1/rve-03.webp');
});
