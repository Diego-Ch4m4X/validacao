'use strict';
// R0110: laboratory helper only. No browser API replacement; no product code.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const assert = require('node:assert/strict');
const HASH_SUMS = 'bcee687f87617fc6d14d23ef505337f7118ac147d9bb559db942f17c254a1964';
const BASE_MANIFEST = '0ae0d3e95a6ce3725980d4731cac9c7b132309baf199f5fae6fd74e9181c7473';
const QA_MANIFEST = 'cbbc3503f52b39aedb5b3fada2fcd5800d431675c26cded1d319b25ce212350b';
const EPOCH = new Date('2025-01-01T00:00:00.000Z');
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const safeRel = p => typeof p==='string' && /^[A-Za-z0-9_.\/-]+$/.test(p) && p.split('/').every(s => s && s!=='.' && s!=='..');
function checked(root, rel, directory=false) {
  assert(safeRel(rel), 'Caminho relativo invalido');
  let p=root; const parts=rel.split('/');
  for (const [i,s] of parts.entries()) {
    p=path.join(p,s);const stat=fs.lstatSync(p);
    assert(!stat.isSymbolicLink() && ((i<parts.length-1||directory)?stat.isDirectory():stat.isFile()),'Tipo de arquivo inesperado: '+rel);
  } return p;
}
function rootDir(p) {const a=path.resolve(p);const st=fs.lstatSync(a);assert(st.isDirectory()&&!st.isSymbolicLink(),'Diretorio real exigido');return fs.realpathSync(a);}
function read(root, rel) {return fs.readFileSync(checked(root,rel));}
function auth(root, rel, expected) {const b=read(root,rel);assert.equal(hash(b),expected,'SHA-256 divergente: '+rel);return b;}
function parseManifest(b) {const m=JSON.parse(b);assert.equal(m.files.length,73);const out=new Map();for(const {path:p,sha256:h} of m.files){assert(safeRel(p)&&/^[0-9a-f]{64}$/.test(h)&&!out.has(p),'Manifesto invalido');out.set(p,h);}assert.equal(out.get('index.html'),m.candidate_sha256);return out;}
function walk(root, sub='') {const results=[];for(const e of fs.readdirSync(path.join(root,sub),{withFileTypes:true})){const rel=sub?sub+'/'+e.name:e.name;assert(safeRel(rel),'Nome inesperado');assert(!e.isSymbolicLink(),'Link recusado: '+rel);if(e.isDirectory())results.push(...walk(root,rel));else {assert(e.isFile(),'Entrada nao regular');results.push(rel);}}return results.sort();}
function verifyTree(root,manifest){assert.deepEqual(walk(root),[...manifest.keys()].sort(),'Inventario divergente');for(const [p,h] of manifest)auth(root,p,h);return manifest.size;}
function writeNew(root,rel,b){assert(safeRel(rel));const p=path.join(root,rel);fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,b,{flag:'wx'});}
function kitInfo(kit){const b=auth(kit,'SHA256SUMS.txt',HASH_SUMS);const sums=new Map();for(const line of b.toString('utf8').trim().split(/\r?\n/)){const m=/^([0-9a-f]{64})  (.+)$/.exec(line);assert(m&&safeRel(m[2])&&!sums.has(m[2]),'Somas do kit invalidas');sums.set(m[2],m[1]);}assert.equal(sums.size,18);for(const [p,h] of sums)auth(kit,p,h);assert.deepEqual(walk(kit),[...sums.keys(),'SHA256SUMS.txt'].sort(),'Kit contem entradas inesperadas');return {sums,base:parseManifest(auth(kit,'manifestos/site-R0045.json',BASE_MANIFEST)),qa:parseManifest(auth(kit,'manifestos/site-R0096.json',QA_MANIFEST))};}
function inside(a,b){const r=path.relative(a,b);return r===''||(!r.startsWith('..'+path.sep)&&r!=='..'&&!path.isAbsolute(r));}
function evidence(lab,label,data){assert(/^[a-zA-Z0-9_-]{1,60}$/.test(label),'Rotulo invalido');const dir=checked(lab,'evidencias',true);const name=label+'-'+Date.now()+'-'+crypto.randomBytes(4).toString('hex')+'.json';writeNew(dir,name,JSON.stringify(data,null,2)+'\n');console.log('Evidencia: evidencias/'+name);}
function prepare(kitArg,sourceArg,labArg,indexArg){const kit=rootDir(kitArg),source=rootDir(sourceArg);const {sums,base,qa}=kitInfo(kit);const target=path.resolve(labArg);const parent=rootDir(path.dirname(target));const lab=path.join(parent,path.basename(target));assert(!inside(kit,lab)&&!inside(source,lab),'Laboratorio dentro de origem');assert(!fs.existsSync(lab),'Laboratorio deve ser novo');
  // source is either exact R0045 site, or extracted active libs with external R0045 HTML.
  let idx;if(indexArg){const p=path.resolve(indexArg);const st=fs.lstatSync(p);assert(st.isFile()&&!st.isSymbolicLink());idx=fs.readFileSync(p);assert.equal(hash(idx),base.get('index.html'));const libs=new Map([...base].filter(([p])=>p.startsWith('libs/')).map(([p,h])=>[p.slice(5),h]));verifyTree(source,libs);}else verifyTree(source,base);
  fs.mkdirSync(lab);fs.mkdirSync(path.join(lab,'evidencias'));fs.mkdirSync(path.join(lab,'SITE_QA'));
  const site=checked(lab,'SITE_QA',true);
  for(const [p,h] of qa){let b;if(p==='index.html')b=auth(kit,'delta/index-candidato.html',h);else if(p==='libs/mermaid.min.js')b=auth(kit,'delta/mermaid-F021.js',h);else {assert.equal(h,base.get(p));b=auth(source,indexArg?p.slice(5):p,h);}writeNew(site,p,b);}
  for(const [p,h] of sums){if(p.startsWith('fixtures/'))writeNew(lab,p,auth(kit,p,h));}
  const p=checked(lab,'fixtures/A/QA_RAIZ/metadados.txt');fs.utimesSync(p,EPOCH,EPOCH);
  writeNew(lab,'manifesto.json',auth(kit,'manifestos/site-R0096.json',QA_MANIFEST));writeNew(lab,'kit-sums.txt',auth(kit,'SHA256SUMS.txt',HASH_SUMS));
  assert.equal(verifyTree(site,qa),73);const rows=physical(lab);const initial={status:'PASS_IDENTITY_ONLY',site:73,fixtureCount:rows.length,initial:rows,platform:process.platform,node:process.version};assert.equal(rows.length,10);writeNew(lab,'initial.json',JSON.stringify(initial,null,2)+'\n');evidence(lab,'P00',initial);console.log('P00 identidade: 73/73. Testes de navegador: NOT_RUN.');}
function manifest(lab){return parseManifest(auth(lab,'manifesto.json',QA_MANIFEST));}
function physical(lab){const rows=[];for(const side of ['A','B']){const dir=checked(lab,`fixtures/${side}/QA_RAIZ`,true);for(const rel of walk(dir)){const p=checked(dir,rel);const st=fs.statSync(p,{bigint:true});rows.push({path:`${side}/QA_RAIZ/${rel}`,sha256:hash(fs.readFileSync(p)),size:st.size.toString(),mtimeNs:st.mtimeNs.toString()});}}return rows;}
function snapshot(lab,label){const count=verifyTree(checked(lab,'SITE_QA',true),manifest(lab));const rows=physical(lab);const entries=auth(lab,'kit-sums.txt',HASH_SUMS).toString('utf8').trim().split(/\r?\n/).map(l=>l.split('  ')).filter(([,p])=>p.startsWith('fixtures/')).map(([sha256,p])=>({sha256,path:p.slice(9)}));const protectedRows=entries.filter(r=>r.path.startsWith('B/')||/\/qa\.md$|\/sentinela\.bin$/.test(r.path));const protectedOK=rows.length===entries.length&&entries.every(r=>rows.some(s=>s.path===r.path))&&protectedRows.every(r=>rows.some(s=>s.path===r.path&&s.sha256===r.sha256));evidence(lab,label,{status:'OBSERVED',identity:count,protectedOK,physical:rows});assert(protectedOK,'Fixture protegido alterado; preservar evidencia e parar');}
function external(lab,kind){verifyTree(checked(lab,'SITE_QA',true),manifest(lab));const config={P02A:['conflito.txt','BASE-00000','EXTERNO-01'],P02B:['conflito.txt','EXTERNO-01','EXTERNO-02'],P03:['metadados.txt','BASE-001','EXTR-002']}[kind];assert(config,'Comando externo desconhecido');const [name,beforeText,afterText]=config;const p=checked(lab,'fixtures/A/QA_RAIZ/'+name);const b=fs.readFileSync(p);assert(b.equals(Buffer.from(beforeText,'ascii')),'Fixture fora da pre-condicao; nao escrever');const before=fs.statSync(p,{bigint:true});assert.equal(before.nlink,1n,'Hardlink recusado');fs.writeFileSync(p,Buffer.from(afterText,'ascii'));if(kind==='P03'){const priorMs=Number(before.mtimeNs/1000000n);fs.utimesSync(p,new Date(Number(before.atimeNs/1000000n)),new Date(priorMs));}
  const after=fs.statSync(p,{bigint:true}),hb=hash(b),ha=hash(fs.readFileSync(p));const sameSize=before.size===after.size,sameMtime=before.mtimeNs===after.mtimeNs;const ok=hb!==ha&&ha===hash(Buffer.from(afterText,'ascii'))&&(kind!=='P03'||sameSize&&sameMtime);evidence(lab,kind,{status:ok?'PASS_PRECONDITION_ONLY':'BLOCKED_PRECONDITION',before:{hash:hb,size:String(before.size),mtimeNs:String(before.mtimeNs)},after:{hash:ha,size:String(after.size),mtimeNs:String(after.mtimeNs)},sameSize,sameMtime,appResult:'NOT_RUN'});assert(ok,'Pre-condicao nao comprovada; preservar evidencia e parar');}
function serve(lab,portArg){const site=checked(lab,'SITE_QA',true),m=manifest(lab);verifyTree(site,m);const port=portArg===undefined?8765:Number(portArg);assert(Number.isInteger(port)&&port>=1024&&port<=65535,'Porta invalida');const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf'};
  const server=http.createServer((req,res)=>{try{if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}if(req.headers.host!==`127.0.0.1:${port}`){res.writeHead(400);return res.end();}const p=req.url.split('?')[0].slice(1);if(!m.has(p)){res.writeHead(404);return res.end();}const b=auth(site,p,m.get(p));res.writeHead(200,{'Content-Type':types[path.extname(p)]||'application/octet-stream','Content-Length':b.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(req.method==='HEAD'?undefined:b);}catch(e){console.error('BLOCKED HTTP:',e.message);res.writeHead(500);res.end();}});
  server.on('error',e=>{console.error('BLOCKED:',e.message);process.exitCode=1;});server.listen(port,'127.0.0.1',()=>console.log(`QA somente local: http://127.0.0.1:${port}/index.html`));}
try{const [cmd,...a]=process.argv.slice(2);if(cmd==='preparar'&&(a.length===3||a.length===4))prepare(...a);else if(cmd==='servir'&&(a.length===1||a.length===2))serve(rootDir(a[0]),a[1]);else if(cmd==='snapshot'&&a.length===2)snapshot(rootDir(a[0]),a[1]);else if(cmd==='externo'&&a.length===2)external(rootDir(a[0]),a[1]);else throw Error('Uso: preparar KIT SITE LAB [INDEX_R0045 se SITE=libs extraidas] | servir LAB [porta] | snapshot LAB ROTULO | externo LAB P02A|P02B|P03');}catch(e){console.error('BLOCKED:',e.message);process.exitCode=1;}
