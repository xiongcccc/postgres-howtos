import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parse, elements, attribute, textContent, serialize} from './html-tools.mjs';

const input=process.argv[2];
if(!input)throw new Error('Usage: node maintenance/121-figures.mjs <original-page.html>');
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const original=parse(fs.readFileSync(input,'utf8'));
const figures=elements(original,n=>n.tagName==='figure'&&attribute(n,'class')==='diagram');
if(figures.length!==2)throw new Error('Expected two source diagrams');
const names=['connection-layers','connection-scope'];
const labels=new Map([
  ['App workers','应用工作线程'],['threads, handlers','线程、请求处理器'],['held: whole request','占用：整个请求'],
  ['Client pool','客户端连接池'],['pool max size','连接池最大容量'],['held: until returned','占用：借出至归还'],
  ['PgBouncer','PgBouncer'],['default_pool_size','default_pool_size'],['held: a transaction','占用：一个事务'],
  ['Postgres','PostgreSQL'],['max_connections','max_connections'],['held: while busy','占用：后端忙碌期间'],
  ['CPU cores','CPU 核心'],['cores','核心数'],['held: CPU time','占用：CPU 执行时间'],
  ['many','多'],['few','少'],['The profile fans in: fewer slots, held for less time','逐层收敛：槽位更少，占用时间更短'],
  ['Each layer holds its slot inside the scope of the layer above','每层资源的占用，嵌套在上一层的处理范围内'],
  ['Application workers','应用工作线程'],['Slots: threads, processes or concurrent handlers','槽位：线程、进程或并发请求处理器'],['Held for: the whole request','占用时间：整个请求'],
  ['Client-side pool (HikariCP, SQLAlchemy, pgx)','客户端连接池（HikariCP、SQLAlchemy、pgx）'],['Slots: the pool\'s max size','槽位：连接池最大容量'],['Held for: from checkout to return','占用时间：从借出到归还'],
  ['PgBouncer (transaction mode)','PgBouncer（事务池模式）'],['Slots: default_pool_size per database/user pair','槽位：每个数据库 / 用户组合的 default_pool_size'],['Held for: each transaction','占用时间：一个事务'],
  ['Slots: max_connections','槽位：max_connections'],['Held for: while the backend is busy','占用时间：后端忙碌期间'],
  ['Database server','数据库服务器'],['Slots: CPU cores','槽位：CPU 核心'],['Held for: CPU time per query','占用时间：查询消耗的 CPU 时间']
]);
const palettes={
  light:{ink:'#252b33',secondary:'#616b78',line:'#7c8794',accent:'#267583',paper:'#edf3f4',background:'#ffffff'},
  dark:{ink:'#e5e9ee',secondary:'#aeb7c3',line:'#8793a2',accent:'#8ccbd2',paper:'#263338',background:'#181c21'}
};
const set=(n,name,value)=>{const a=n.attrs.find(a=>a.name===name);if(a)a.value=value;else n.attrs.push({name,value});};
const out=path.join(root,'images/articles/121');
fs.mkdirSync(out,{recursive:true});
for(let i=0;i<figures.length;i++)for(const [theme,p]of Object.entries(palettes)) {
  const copy=parse(fs.readFileSync(input,'utf8'));
  const source=elements(copy,n=>n.tagName==='figure'&&attribute(n,'class')==='diagram')[i];
  const svg=elements(source,n=>n.tagName==='svg')[0];
  const texts=elements(svg,n=>n.tagName==='text');
  for(const n of texts) {
    const originalText=textContent(n);
    if(!labels.has(originalText))throw new Error('Untranslated label: '+originalText);
    n.childNodes=[{nodeName:'#text',value:labels.get(originalText),parentNode:n}];
  }
  set(svg,'xmlns','http://www.w3.org/2000/svg');
  set(svg,'font-family',"-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', Arial, sans-serif");
  set(svg,'aria-label',i===0?'从应用到 CPU 的分层并发与占用时间':'各层资源占用范围的嵌套关系');
  set(svg,'width','760');set(svg,'height',i===0?'326':'418');
  set(svg,'style',`color:${p.ink};background:${p.background};--ink:${p.ink};--ink-2:${p.secondary};--ink-3:${p.line};--copper:${p.accent};--paper-2:${p.paper}`);
  const fragment={nodeName:'#document-fragment',childNodes:[svg]};
  const file=path.join(out,names[i]+(theme==='dark'?'-dark':'')+'.svg');
  fs.writeFileSync(file,'<!-- Adapted from Scott Mead / PgCraftsman, with permission. Labels translated by xiongcc. -->\n'+serialize(fragment)+'\n');
  console.log(path.relative(root,file)+': '+texts.length+' translated labels');
}
