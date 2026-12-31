const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const root = path.resolve(__dirname,'..');
const catalog = require('../data/articles.json');
const index = require('../data/search-index.json');
const search = require('../scripts/search-core.js').search;
const bodies = Object.fromEntries(index.articles.map(a=>[a.id,a.text]));
const find = (q,filter={}) => search(catalog,q,filter,bodies).map(r=>r.article.id);

test('generated files match the catalog and all numbered documents',()=>{
  execFileSync(process.execPath,[path.join(__dirname,'build-catalog.mjs'),'--check']);
});
test('Chinese, English, aliases, article numbers and normalized spelling',()=>{
  assert.equal(find('WAL暴涨')[0],31);
  assert.equal(find('100')[0],100);
  assert.ok(find('pg stat statements').includes(5));
  assert.ok(find('索引清理').includes(75));
  assert.ok(find('EXPLAIN ANALYZE').includes(1));
  assert.ok(find('锁等待').includes(100));
  assert.ok(find('复制延迟').includes(93));
});
test('full text, empty input, no result and filters',()=>{
  assert.ok(find('PreCommit_Notify').includes(100));
  assert.equal(find('').length,catalog.articles.length);
  assert.deepEqual(find('does-not-exist-xyz987654321'),[]);
  assert.deepEqual(find('',{type:'conference'}),[99,100,101,102,103,104,105,106,110,111,112]);
  assert.ok(find('',{topic:'performance'}).includes(96));
  assert.deepEqual(find('WAL暴涨',{type:'conference'}),[]);
  assert.deepEqual(find('<script>alert(1)</script>'),[]);
});
test('series and source are independent and preserve old routes',()=>{
  assert.deepEqual(find('',{series:'interpretation'}),[101,102,103,104,105,106,107,108,109,110,111,112]);
  assert.deepEqual(find('',{series:'interpretation',topic:'ops'}),[102,103,108,109,110,112]);
  assert.deepEqual(find('',{series:'interpretation',type:'conference',topic:'performance'}),[101,104,106,110,111]);
  assert.deepEqual(find('',{series:'interpretation',type:'translation'}),[]);
  assert.deepEqual(find('',{series:'guide',type:'conference'}),[99]);
  assert.deepEqual(find('',{series:'practice',type:'conference'}),[100]);
  assert.equal(find('Stop Guessing')[0],101);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/101(?:\.md|")/);
  }
  assert.match(fs.readFileSync(path.join(root,'docs/series.md'),'utf8'),/\/docs\/find\.md\?series=interpretation/);
  assert.equal(catalog.articles.find(a=>a.id===101).validation.status,'tested');
  const article=fs.readFileSync(path.join(root,'docs/101.md'),'utf8');
  assert.ok(article.includes('## 参考资料'));
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉/);
});
test('autovacuum interpretation is discoverable and has verification evidence',()=>{
  assert.equal(find('清理不掉')[0],102);
  assert.equal(find('Autovacuum Blocked')[0],102);
  const entry=catalog.articles.find(a=>a.id===102);
  assert.equal(entry.validation.status,'tested');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/102.md'),'utf8');
  assert.match(article,/5,000/);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/102(?:\.md|")/);
  }
});
test('collation interpretation is discoverable and has verification evidence',()=>{
  assert.equal(find('排序版本不匹配')[0],103);
  assert.equal(find('Everything you need to know about collations')[0],103);
  assert.deepEqual(find('',{series:'interpretation',topic:'sql'}),[103]);
  const entry=catalog.articles.find(a=>a.id===103);
  assert.equal(entry.validation.status,'tested');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/103.md'),'utf8');
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/103(?:\.md|")/);
  }
});
test('generated internal article links exist and titles come from metadata',()=>{
  const files=['README.md','docs/home.md','_sidebar.md','docs/topics.md','docs/paths.md','docs/conferences.md','docs/series.md',
    ...catalog.articles.filter(a=>a.id>=101).map(a=>'docs/'+a.id+'.md')];
  const map=new Map(catalog.articles.map(a=>[a.id,a]));
  for(const file of files){
    const text=fs.readFileSync(path.join(root,file),'utf8');
    for(const match of text.matchAll(/(?:\/docs\/)(\d+)(?:\.md|["?])/g)) assert.ok(map.has(Number(match[1])),file+': '+match[0]);
    assert.ok(!text.includes('](./docs/'),file+': relative routes');
  }
  const sidebar=fs.readFileSync(path.join(root,'_sidebar.md'),'utf8');
  for(const a of catalog.articles) assert.equal(sidebar.split('](/docs/'+a.id+'.md)').length,2);
});
test('OLTP lock interpretation is discoverable and has verification evidence',()=>{
  assert.equal(find('热点账户')[0],104);
  assert.equal(find('Hey, I\'m using that')[0],104);
  assert.deepEqual(find('',{series:'interpretation',topic:'locks'}),[104,107]);
  const entry=catalog.articles.find(a=>a.id===104);
  assert.equal(entry.validation.status,'tested');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/104.md'),'utf8');
  assert.equal([...article.matchAll(/```sql\n/g)].length,8);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/104(?:\.md|")/);
  }
});
test('logical replication interpretation is discoverable and has verification evidence',()=>{
  assert.equal(find('逻辑复制开发')[0],105);
  assert.equal(find('How to Hack on Logical Replication')[0],105);
  assert.deepEqual(find('',{series:'interpretation',topic:'replication'}),[105,106,109]);
  const entry=catalog.articles.find(a=>a.id===105);
  assert.equal(entry.validation.status,'tested');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/105.md'),'utf8');
  assert.equal([...article.matchAll(/```sql\n/g)].length,3);
  assert.equal([...article.matchAll(/```bash\n/g)].length,1);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/105(?:\.md|")/);
  }
});
test('PG19 preview is discoverable and distinguishes documentation checks from experiments',()=>{
  assert.equal(find('PG19')[0],106);
  assert.equal(find('What to Expect from the Upcoming Release')[0],106);
  const entry=catalog.articles.find(a=>a.id===106);
  assert.equal(entry.series,'interpretation');
  assert.equal(entry.addedOn,'2026-09-30');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅实测 plan advice/);
  assert.ok(fs.existsSync(path.join(root,'maintenance/106-verify.py')));
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.match(entry.versionNote,/Beta 4/);
  const article=fs.readFileSync(path.join(root,'docs/106.md'),'utf8');
  assert.equal([...article.matchAll(/```sql\n/g)].length,6);
  assert.match(article,/SEQ_SCAN\(d\) \/\* matched \*\//);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.match(article,/REPACK \(CONCURRENTLY\)/);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/106(?:\.md|")/);
  }
});
test('technical blog interpretation has its own source filter and verification evidence',()=>{
  assert.equal(find('multixact_offset_buffers')[0],107);
  assert.equal(find('外键写入')[0],107);
  assert.deepEqual(find('',{type:'blog'}),[107,108,109,113,114,115,116,117,118,119,120,121,122]);
  assert.deepEqual(find('',{series:'interpretation',type:'blog',topic:'locks'}),[107]);
  assert.deepEqual(find('',{series:'guide',type:'blog'}),[]);
  const entry=catalog.articles.find(a=>a.id===107);
  assert.equal(entry.source.url,'https://thebuild.com/blog/all-your-gucs-in-a-row-multixact_member_buffers-and-multixact_offset_buffers/');
  assert.equal(entry.source.date,'2026-10-04');
  assert.equal(entry.addedOn,'2026-10-09');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/未进行吞吐压测/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/107-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/107.md'),'utf8');
  const steps=[...article.matchAll(/<!-- verify:([a-z-]+) -->\s*```sql\n/g)].map(m=>m[1]);
  assert.deepEqual(steps,['setup','a','observe-a','b','observe-ab','b-commit','c','observe-ac','finish','final','cleanup','slru','activity']);
  assert.equal([...article.matchAll(/```sql\n/g)].length,steps.length);
  assert.equal([...article.matchAll(/<!-- result:([a-z-]+) -->\s*```text\n/g)].length,8);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  for(const file of ['docs/series.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/107(?:\.md|")/);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/107(?:\.md|")/);
});
test('query memory interpretation includes bounded experiments and accurate failure scope',()=>{
  assert.equal(find('递归去重')[0],108);
  assert.equal(find('Can your Postgres survive a bad query')[0],108);
  assert.deepEqual(find('',{series:'interpretation',type:'blog',topic:'ops'}),[108,109]);
  const entry=catalog.articles.find(a=>a.id===108);
  assert.equal(entry.source.url,'https://clickhouse.com/blog/can-your-postgres-survive-a-bad-query');
  assert.equal(entry.source.date,'2026-09-28');
  assert.equal(entry.addedOn,'2026-10-09');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/未制造 OOM/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/108-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/108.md'),'utf8');
  const steps=[...article.matchAll(/<!-- verify:([a-z-]+) -->\s*```sql\n/g)].map(m=>m[1]);
  assert.deepEqual(steps,['setup','sample','sort-low','sort-high','probe','recursive',
    'after-recursive','temp-limit','after-temp-limit','timeout','after-timeout','cleanup']);
  assert.equal([...article.matchAll(/```sql\n/g)].length,13);
  assert.equal([...article.matchAll(/<!-- result:([a-z-]+) -->\s*```text\n/g)].length,9);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.match(article,/100000 \|\s+4\.00/);
  assert.match(article,/显式.*BEGIN.*ROLLBACK/s);
  assert.match(article,/53200/);
  assert.match(article,/53400/);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/series.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/108(?:\.md|")/);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/108(?:\.md|")/);
});
test('standby recovery interpretation includes reproducible physical replication experiments',()=>{
  assert.equal(find('备库查询取消')[0],109);
  assert.equal(find('All Your GUCs in a Row max_standby_archive_delay')[0],109);
  assert.deepEqual(find('',{type:'blog',topic:'replication'}),[109,119,120]);
  const entry=catalog.articles.find(a=>a.id===109);
  assert.equal(entry.series,'interpretation');
  assert.equal(entry.source.date,'2026-09-26');
  assert.equal(entry.addedOn,'2026-10-09');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/归档路径按文档和源码核对/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/109-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/109.md'),'utf8');
  const steps=[...article.matchAll(/<!-- verify:([a-z-]+) -->\s*```sql\n/g)].map(m=>m[1]);
  assert.deepEqual(steps,['configure','setup','hold-a','clean-a','observe','clean-c','hold-b',
    'conflicts','feedback-config','feedback-setup','feedback-hold','feedback-check',
    'feedback-delete','feedback-clean','truncate-setup','truncate-clean','truncate-hold',
    'truncate-vacuum','replication-status','cleanup']);
  assert.equal([...article.matchAll(/```sql\n/g)].length,20);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.equal([...article.matchAll(/<!-- result:([a-z-]+) -->\s*```text\n/g)].length,7);
  assert.match(article,/10000 are dead but not yet removable/);
  assert.match(article,/backend_xmin.*不一定变成 NULL/);
  assert.match(article,/remote_apply/);
  assert.match(article,/预算.*硬上限|参数.*硬上限/);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/series.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/109(?:\.md|")/);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/109(?:\.md|")/);
});
test('optimizer hints interpretation retains useful comparisons without lab boilerplate',()=>{
  assert.equal(find('计划突变')[0],110);
  assert.equal(find('Optimizer Hints in PostgreSQL')[0],110);
  const entry=catalog.articles.find(a=>a.id===110);
  assert.equal(entry.series,'interpretation');
  assert.equal(entry.type,'conference');
  assert.equal(entry.source.event,'PGDay Lowlands 2026');
  assert.equal(entry.source.date,'2026-09-10');
  assert.equal(entry.addedOn,'2026-10-26');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.versionNote,/19rc1/);
  assert.match(entry.validation.note,/正常重启恢复/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/110-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/110.md'),'utf8');
  const steps=[...article.matchAll(/<!-- verify:([a-z-]+) -->\s*```sql\n/g)].map(m=>m[1]);
  assert.deepEqual(steps,['setup','baseline','planner-switch','hint-scan','hint-table-set',
    'hint-table-priority','advice-generate','advice-scan','advice-invalid','stash-set']);
  assert.equal([...article.matchAll(/```sql\n/g)].length,10);
  assert.equal([...article.matchAll(/<!-- result:([a-z-]+) -->\s*```text\n/g)].length,6);
  assert.match(article,/Rows Removed by Filter: 19999/);
  assert.match(article,/matched, inapplicable, failed/);
  assert.match(article,/VALUES \(:query_id, 'howto110', 'SeqScan\(i\)'\)/);
  assert.doesNotMatch(article,/先确认数据|实验完成后|DROP (?:EXTENSION|SCHEMA)|不能把它们的语法|不表示 PG19 默认识别/);
  const verifier=fs.readFileSync(path.join(root,'maintenance/110-verify.py'),'utf8');
  assert.match(verifier,/Query Identifier/);
  assert.match(verifier,/stash-restart/);
  assert.match(verifier,/DROP SCHEMA hint_demo CASCADE/);
  assert.doesNotMatch(article.split('## 参考资料')[0],/https:\/\/www\.postgresql\.org/);
  assert.doesNotMatch(article,/先把.+说具体|材料没有提供可供复现|反人类|反直觉|讲者/);
  for(const file of ['docs/series.md','docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/110(?:\.md|")/);
  }
});
test('B-tree interpretation connects order, NULL placement and skip scan',()=>{
  assert.equal(find('复合索引列顺序')[0],111);
  assert.equal(find('Into the Woods')[0],111);
  const entry=catalog.articles.find(a=>a.id===111);
  assert.equal(entry.series,'interpretation');
  assert.equal(entry.type,'conference');
  assert.equal(entry.topics[0],'indexes');
  assert.equal(entry.source.date,'2026-04-22');
  assert.equal(entry.validation.status,'tested');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/111-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/111.md'),'utf8');
  assert.deepEqual([...article.matchAll(/<!-- verify:([a-z-]+) -->/g)].map(m=>m[1]),
    ['setup','nulls-last','nulls-first','backward','prefix','skip']);
  assert.equal([...article.matchAll(/<!-- result:([a-z-]+) -->/g)].length,3);
  assert.equal([...article.matchAll(/```mermaid\n/g)].length,1);
  assert.match(article,/Index Searches: 12/);
  assert.match(article,/PG17\.9/);
  assert.match(article,/可见性映射/);
  assert.match(article,/近似最近邻/);
  assert.doesNotMatch(article,/实验完成后|先确认数据|DROP TABLE|免责|先把.+说具体|反直觉|讲者/);
  for(const file of ['docs/series.md','docs/conferences.md','docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/111(?:\.md|")/);
  }
});
test('translations retain author, source and translator credits without authorization notices',()=>{
  for(const entry of catalog.articles.filter(a=>a.series==='translation'||a.type==='translation')){
    const article=fs.readFileSync(path.join(root,'docs',entry.id+'.md'),'utf8');
    assert.match(article,/原作者：/,String(entry.id));
    assert.ok(article.includes(entry.source.url),'original link: '+entry.id);
    const credit='中文翻译与校订：xiongcc';
    assert.equal(article.split(credit).length-1,1,'translator credit: '+entry.id);
    assert.doesNotMatch(article,/以下为(?:经.{0,12}授权的)?原文翻译|经(?:原作者|作者)?授权(?:的原文)?翻译|文中的“(?:我|我们)”.{0,40}原作者/,String(entry.id));
    if(entry.series==='translation'){
      const paragraphs=article.split(/\r?\n\s*\r?\n/);
      assert.equal(paragraphs[2],credit+'。','standalone credit: '+entry.id);
    }
  }
});
test('technical translations are discoverable independently of source and interpretations',()=>{
  assert.equal(catalog.series.translation.title,'技术译文');
  assert.deepEqual(find('连接意外关闭',{series:'translation',type:'blog'}),[113]);
  assert.equal(find('COMMIT结果不确定',{series:'translation'})[0],113);
  assert.ok(!find('',{series:'interpretation'}).includes(113));
  assert.ok(!find('',{type:'translation'}).includes(113));
  const entry=catalog.articles.find(a=>a.id===113);
  assert.equal(entry.source.date,'2026-11-02');
  assert.equal(entry.validation.status,'not-recorded');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
});
test('recent picks and translation previews rotate without dropping older topics',()=>{
  const read=file=>fs.readFileSync(path.join(root,'docs',file+'.md'),'utf8');
  const translations=catalog.articles.filter(a=>a.series==='translation')
    .sort((a,b)=>b.addedOn.localeCompare(a.addedOn)||a.id-b.id);
  const preview=read('series').split('## '+catalog.series.translation.title)[1].split('\n## ')[0];
  assert.deepEqual([...preview.matchAll(/\/docs\/(\d+)\.md/g)].map(m=>Number(m[1])),translations.slice(0,6).map(a=>a.id));
  assert.ok(preview.includes('/docs/find.md?series=translation'));
  const recent=read('home').split('<ul class="recent-articles">')[1].split('</ul>')[0];
  const picks=catalog.articles.filter(a=>catalog.featured.includes(a.id))
    .sort((a,b)=>b.addedOn.localeCompare(a.addedOn)||b.id-a.id);
  assert.deepEqual([...recent.matchAll(/#\/docs\/(\d+)"/g)].map(m=>Number(m[1])),picks.map(a=>a.id));
  const topics=read('topics');
  for(const article of translations){
    assert.ok(topics.includes('/docs/'+article.id+'.md'));
  }
});
test('numeric translation preserves attribution and records technical corrections',()=>{
  assert.deepEqual(find('Andrei Lepikhov',{series:'translation',type:'blog'}),[114]);
  assert.equal(find('NumericSumAccum',{series:'translation'})[0],114);
  const entry=catalog.articles.find(a=>a.id===114);
  assert.equal(entry.source.date,'2026-10-08');
  assert.equal(entry.series,'translation');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅实测/);
  assert.ok(!find('',{type:'translation'}).includes(114));
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/114-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/114.md'),'utf8');
  assert.match(article,/译注：.*cmp_var_common/);
  assert.match(article,/NumericShort/);
  assert.match(article,/4512\.880 ms/);
  assert.match(article,/1620\.060 ms/);
  assert.match(article,/Overflow in multiplication of DECIMAL\(18\)/);
  assert.ok(find('',{series:'translation'}).includes(114));
  for(const file of ['docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/114(?:\.md|")/);
  }
});
test('query plan rewriting translation has complete SQL and bounded technical review',()=>{
  assert.deepEqual(find('Phil Eaton',{series:'translation',type:'blog'}),[115]);
  assert.equal(find('查询计划重写',{series:'translation'})[0],115);
  const entry=catalog.articles.find(a=>a.id===115);
  assert.equal(entry.source.date,'2026-09-13');
  assert.equal(entry.series,'translation');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/38 个 SQL/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/115-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/115.md'),'utf8');
  assert.equal([...article.matchAll(/<!-- verify:[a-z-]+ -->\s*```sql\n/g)].length,38);
  assert.equal([...article.matchAll(/^EXPLAIN \(COSTS OFF\)/gm)].length,31);
  assert.match(article,/正式的 rewrite 阶段/);
  assert.match(article,/默认是 `VOLATILE`/);
  assert.match(article,/loose index scan/);
  assert.match(article,/hashed SubPlan/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后/);
  assert.ok(find('',{series:'translation'}).includes(115));
  for(const file of ['docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/115(?:\.md|")/);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/115(?:\.md|")/);
});
test('TOAST translation keeps the technical figure and bounded verification',async()=>{
  assert.deepEqual(find('Shaun Thomas',{series:'translation',type:'blog'}),[116]);
  assert.ok(find('垂直拆表',{series:'translation'}).includes(116));
  const entry=catalog.articles.find(a=>a.id===116);
  assert.equal(entry.source.date,'2026-10-30');
  assert.equal(entry.series,'translation');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅在.*小规模/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/116-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/116.md'),'utf8');
  assert.equal([...article.matchAll(/<!-- verify:[a-z0-9-]+ -->\s*```sql\n/g)].length,22);
  const {parseFragment,elements,attribute}=await import('./html-tools.mjs');
  const images=elements(parseFragment(article),node=>node.tagName==='img');
  assert.equal(images.length,1);
  assert.equal(attribute(images[0],'src'),'/images/articles/116/toast-storage-flowchart.png');
  assert.match(attribute(images[0],'alt'),/TOAST 存储流程/);
  assert.ok(fs.existsSync(path.join(root,attribute(images[0],'src'))));
  assert.match(article,/整个元组/);
  assert.match(article,/不会推进新表的 identity 序列/);
  assert.match(article,/29\.4 倍/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后/);
  assert.ok(find('',{series:'translation'}).includes(116));
  for(const file of ['docs/topics.md']) {
    assert.match(fs.readFileSync(path.join(root,file),'utf8'),/\/docs\/116(?:\.md|")/);
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/116(?:\.md|")/);
});
test('wait events translation preserves tables, themed figures and experiment attribution',async()=>{
  assert.deepEqual(find('Dmitry Fomin',{series:'translation',type:'blog'}),[117]);
  assert.ok(find('慢请求归因',{series:'translation'}).includes(117));
  const entry=catalog.articles.find(a=>a.id===117);
  assert.equal(entry.source.date,'2026-11-03');
  assert.equal(entry.addedOn,'2026-11-12');
  assert.equal(entry.topics[0],'performance');
  assert.equal(entry.series,'translation');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅在.*未复现/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/117-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/117.md'),'utf8');
  assert.match(article,/下面的负载用于复现作者反复遇到的一类问题/);
  assert.match(article,/20devel/);
  assert.match(article,/固定周期采样/);
  assert.match(article,/分母不同/);
  assert.match(article,/分批提交/);
  assert.match(article,/107533/);
  assert.match(article,/125 对 0、300 对 24、334 对 245/);
  assert.match(article,/\| 基线 \| 不作改变 \| 1\.51 ms \| 3\.08 ms \| 10\.98 ms \| 26\.7 ms \| 972 \|/);
  assert.match(article,/\| 方案 C \| 后台任务每批处理 5 行 \| 1\.52 ms \| 2\.92 ms \| 5\.78 ms \| 10\.0 ms \| 388 \|/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后|aiContext/);
  const {parseFragment,elements,attribute}=await import('./html-tools.mjs');
  const figures=elements(parseFragment(article),n=>n.tagName==='figure');
  assert.equal(figures.length,4);
  const names=['sampling','latency-tail','profile-vs-tail','one-slow-request'];
  for(const [i,figure] of figures.entries()) {
    const images=elements(figure,n=>n.tagName==='img');
    assert.equal(images.length,2);
    assert.ok(elements(figure,n=>n.tagName==='figcaption').length);
    for(const [j,image] of images.entries()) {
      const suffix=i===2?'.svg':'.gif';
      const src='/images/articles/117/'+names[i]+(j?'-dark':'')+suffix;
      assert.equal(attribute(image,'src'),src);
      assert.equal(attribute(image,'class'),j?'figure-dark':'figure-light');
      assert.match(attribute(image,'alt'),/[\u4e00-\u9fff]/);
      assert.ok(fs.statSync(path.join(root,src)).size>1000);
    }
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/117(?:\.md|")/);
});
test('json translation retains all tables, the storage chart and bounded verification',async()=>{
  assert.deepEqual(find('JSONB 存储大小',{series:'translation',type:'blog'}),[118]);
  assert.ok(find('Chris van Eijk',{series:'translation'}).includes(118));
  const entry=catalog.articles.find(a=>a.id===118);
  assert.equal(entry.source.date,'2026-11-09');
  assert.equal(entry.addedOn,'2026-11-12');
  assert.equal(entry.topics[0],'sql');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅在.*未复现/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/118-verify.py')));
  const article=fs.readFileSync(path.join(root,'docs/118.md'),'utf8');
  assert.match(article,/17\.11 和 18\.6/);
  assert.match(article,/\+40\.9%/);
  assert.match(article,/54,701\.6 字节/);
  assert.match(article,/7,947 字节 WAL/);
  assert.match(article,/没有内置的 `min\(jsonb\)`/);
  assert.match(article,/json-vs-jsonb-benchmark\/setup\.sql/);
  assert.match(article,/json-vs-jsonb-benchmark\/run\.sh/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后|aiContext/);
  const {parseFragment,elements,attribute}=await import('./html-tools.mjs');
  const dom=parseFragment(article);
  const chart=elements(dom,n=>n.tagName==='figure'&&attribute(n,'class')==='json-storage-chart')[0];
  assert.ok(chart);
  assert.equal(elements(chart,n=>n.tagName==='tr').length,7);
  assert.equal(elements(chart,n=>attribute(n,'class')==='storage-bar').length,6);
  assert.equal(elements(dom,n=>n.tagName==='img').length,0);
  assert.ok(elements(chart,n=>n.tagName==='figcaption').length);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/118(?:\.md|")/);
});
test('database branching translation preserves code and explains backup consistency',()=>{
  assert.deepEqual(find('pg-branch-recipes',{series:'translation',type:'blog'}),[119]);
  assert.deepEqual(find('Radim Marek',{series:'translation'}),[119]);
  const entry=catalog.articles.find(a=>a.id===119);
  assert.equal(entry.source.date,'2026-12-06');
  assert.equal(entry.addedOn,'2026-12-10');
  assert.equal(entry.topics[0],'engineering');
  assert.equal(entry.validation.status,'tested');
  assert.match(entry.validation.note,/仅在.*未复现/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.ok(fs.existsSync(path.join(root,'maintenance/119-verify.py')));
  assert.ok(fs.existsSync(path.join(root,'maintenance/119-code-LICENSE.txt')));
  const article=fs.readFileSync(path.join(root,'docs/119.md'),'utf8');
  assert.match(article,/原作者/);
  assert.match(article,/复制前、复制后各做一次检查点/);
  assert.match(article,/仅暂停回放，并不足以保证这种在线逐文件复制可靠/);
  assert.match(article,/启动分支前/);
  assert.match(article,/414 KiB/);
  assert.match(article,/1,025 MB/);
  assert.match(article,/pr42=2000000 pr43=4000000 source=4000000/);
  assert.match(article,/没有提供针对行数据的 `git merge`/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后|aiContext/);
  const {marked}=require('../vendor/marked.cjs');
  const blocks=marked.lexer(article).filter(t=>t.type==='code');
  assert.equal(blocks.length,13);
  assert.match(blocks[8].text,/pg_get_wal_replay_pause_state/);
  assert.match(blocks[8].text,/--reflink=always/);
  assert.match(blocks[12].text,/recovery\.signal/);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/119(?:\.md|")/);
});
test('ColdFront translation preserves source SQL and bounds cross-store guarantees',()=>{
  assert.deepEqual(find('Jimmy Angelakos',{series:'translation',type:'blog'}),[120]);
  assert.ok(find('可写冷层',{series:'translation',topic:'storage'}).includes(120));
  const entry=catalog.articles.find(a=>a.id===120);
  assert.equal(entry.source.date,'2026-12-08');
  assert.equal(entry.addedOn,'2026-12-10');
  assert.equal(entry.topics[0],'storage');
  assert.equal(entry.validation.status,'not-recorded');
  assert.match(entry.validation.note,/未独立部署/);
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/120.md'),'utf8');
  assert.match(article,/`UNION ALL`，不会额外执行去重/);
  assert.match(article,/一条 SQL 不会自动清除这些历史副本/);
  assert.match(article,/`PRE_COMMIT`/);
  assert.match(article,/两套存储并没有因此获得崩溃时的统一原子提交/);
  assert.match(article,/不扩展为任意网络分区下都无冲突/);
  assert.match(article,/1000 万行、1024 维/);
  assert.match(article,/94%/);
  assert.match(article,/38 倍/);
  assert.match(article,/全部 99 条查询/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后|aiContext|!\[/);
  const {marked}=require('../vendor/marked.cjs');
  const {createHash}=require('node:crypto');
  const blocks=marked.lexer(article).filter(t=>t.type==='code');
  assert.equal(blocks.length,3);
  assert.ok(blocks.every(b=>b.lang==='sql'));
  assert.deepEqual(blocks.map(b=>createHash('sha256').update(b.text).digest('hex')),[
    '7277fd868558777d39c3a6225db088802ba53c0598b1b8b8a5cf723f87e784aa',
    '88727a3284dfe1ec2a7263e0ecf1b8bdfc44b01c78fc9684a56f792d0ed3c6e2',
    '245ade597a38f02e705cdc86278f02d61d40b001f64e2f8d658ec158dc26c1bb'
  ]);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/120(?:\.md|")/);
});
test('ClientWrite translation keeps distinct timeouts, both figures and the two result tables',()=>{
  assert.deepEqual(find('Shridhar Khanal',{series:'translation',type:'blog'}),[122]);
  assert.equal(find('ClientWrite',{topic:'ops'})[0],122);
  const entry=catalog.articles.find(a=>a.id===122);
  assert.equal(entry.source.date,'2026-12-28');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  const article=fs.readFileSync(path.join(root,'docs/122.md'),'utf8');
  assert.match(article,/TransactionTimeoutPending/);
  assert.match(article,/ProcDiePending/);
  assert.match(article,/Unix 域套接字/);
  const {marked}=require('../vendor/marked.cjs');
  assert.deepEqual(marked.lexer(article).filter(t=>t.type==='table').map(t=>t.rows.length),[3,4]);
  for(const file of ['clientwrite.jpg','clientwrite-mobile.jpg']){
    const src='/images/articles/122/'+file;
    assert.ok(article.includes(src)&&fs.statSync(path.join(root,src)).size>0);
  }
});

test('connection strategy translation keeps diagrams, figures and consistent queueing boundaries',async()=>{
  assert.deepEqual(find('Scott Mead',{series:'translation',type:'blog'}),[121]);
  assert.equal(find('Little 定律',{topic:'performance'})[0],121);
  const entry=catalog.articles.find(a=>a.id===121);
  assert.equal(entry.source.date,'2026-12-08');
  assert.equal(entry.addedOn,'2026-12-10');
  assert.equal(entry.topics[0],'performance');
  assert.equal(entry.validation.status,'not-recorded');
  assert.ok(fs.existsSync(path.join(root,entry.validation.record)));
  assert.match(entry.validation.note,/未独立复现/);
  const article=fs.readFileSync(path.join(root,'docs/121.md'),'utf8');
  assert.match(article,/17\.10/);assert.match(article,/1\.26/);
  assert.match(article,/同一层、同一统计口径/);
  assert.match(article,/不是 p95 并发量/);
  assert.match(article,/包括空闲连接/);
  assert.match(article,/不是.*20 个正在执行查询的后端|不能直接等同于.*20 个正在执行查询的后端/);
  assert.match(article,/是否减少网络往返，取决于/);
  assert.match(article,/66\.7ms/);
  assert.doesNotMatch(article,/先把.+说具体|反直觉|反人类|讲者|实验完成后|aiContext/);
  const {marked}=require('../vendor/marked.cjs');
  const {createHash}=require('node:crypto');
  const tokens=marked.lexer(article),blocks=tokens.filter(t=>t.type==='code');
  assert.deepEqual(blocks.map(b=>createHash('sha256').update(b.text).digest('hex')),[
    '383b7cae58935e46a7571a62b756a5a558f4108ba3d5770c036c432549be6ab6',
    '86286372baa0d72b9a581e3c20ee96415bd9c561e322c3ebd6b02b48a98e6e66',
    '1f22f447949bf6eca763b75346cf311f75eabfa315360fca93a51a36d5d50536',
    'b839d9e1decdb236258c3b9c55044438b010f0f71e74241e572054ca661899f9',
    '12109a9a2e98396b75443e7bc6ee756212c737cf631452e64812b7a43593b42c'
  ]);
  const tables=tokens.filter(t=>t.type==='table');
  assert.equal(tables.length,2);
  assert.deepEqual(tables[0].rows.map(r=>r.slice(1).map(c=>c.text)),[
    ['215,538','0.093','20.0'],['163,009','0.123','20.0'],['1,415','14.133','20.0'],['31,524','0.634','20.0']
  ]);
  for(const row of tables[0].rows){
    const tps=Number(row[1].text.replaceAll(',','')),seconds=Number(row[2].text)/1000;
    assert.ok(Math.abs(tps*seconds-20)<0.06,'source precision must still give approximately 20 clients');
  }
  assert.equal(3000*0.212,636);assert.equal(3000*0.03,90);assert.equal(3000*0.001,3);
  assert.ok(Math.abs(200/3000-0.0666666666667)<1e-10);
  const {parseFragment,elements,attribute,textContent}=await import('./html-tools.mjs');
  const dom=parseFragment(article),figures=elements(dom,n=>n.tagName==='figure');
  assert.equal(figures.length,2);
  for(const figure of figures){
    const images=elements(figure,n=>n.tagName==='img');assert.equal(images.length,2);
    assert.match(textContent(figure),/Scott Mead/);
    for(const img of images){
      const src=attribute(img,'src');assert.ok(fs.existsSync(path.join(root,src)));
      const svg=fs.readFileSync(path.join(root,src),'utf8');
      assert.match(svg,/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      assert.match(svg,/应用工作线程/);assert.match(svg,/占用/);
      assert.doesNotMatch(svg,/<script|<foreignObject|https?:\/\/(?!www\.w3\.org)/);
    }
  }
  assert.doesNotMatch(fs.readFileSync(path.join(root,'docs/conferences.md'),'utf8'),/\/docs\/121(?:\.md|")/);
});
test('root opens the searchable homepage and local assets exist',()=>{
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.ok(html.includes('coverpage: false'));
  assert.ok(html.includes("homepage: 'docs/home.md'"));
  assert.ok(html.includes("'/README"));
  assert.ok(!html.includes('clientSecret'));
  assert.ok(!html.includes('lib/plugins/search.min.js'));
  for(const m of html.matchAll(/(?:src|href)="\.\/([^"?]+)(?:\?[^" ]*)?"/g)) assert.ok(fs.existsSync(path.join(root,m[1])),m[1]);
  for(const css of ['custom.css','reading.css']){
    const source=fs.readFileSync(path.join(root,'styles',css),'utf8');
    for(const [,file] of source.matchAll(/url\(\s*["']?([^"'?#)\s]+)/g)){
      if(/^(data:|https?:|\/\/)/.test(file))continue;
      const asset=file.startsWith('/')?path.join(root,file):path.resolve(root,'styles',file);
      assert.ok(fs.statSync(asset).size>0,css+': '+file);
    }
  }
});
test('catalog totals distinguish technical articles, editorial records and topic memberships',()=>{
  const vm=require('node:vm');const context={window:{}};
  vm.runInNewContext(fs.readFileSync(path.join(root,'scripts/catalog-data.js'),'utf8'),context);
  const stats=context.window.HowtoCatalog.statistics;
  assert.equal(stats.total,catalog.articles.length);
  assert.equal(stats.technical,catalog.articles.filter(a=>a.type!=='editorial').length);
  assert.equal(stats.editorial,catalog.articles.filter(a=>a.type==='editorial').length);
  assert.equal(stats.topics,catalog.topics.length);
  assert.equal(stats.technical+stats.editorial,stats.total);
  const home=fs.readFileSync(path.join(root,'docs/home.md'),'utf8');
  assert.equal([...home.matchAll(/class="topic-card"/g)].length,catalog.topics.length);
  assert.equal([...home.matchAll(/class="path-copy"/g)].length,catalog.paths.length);
  assert.equal(stats.paths,catalog.paths.length);
  assert.match(home,new RegExp('<strong>'+catalog.paths.length+'</strong> 条学习路径'));
  assert.match(home,new RegExp('<strong>'+stats.technical+'</strong> 篇技术文章'));
  for(const p of catalog.paths){assert.ok(p.id&&p.goal);assert.ok(p.articles.every(id=>catalog.articles.some(a=>a.id===id)));}
  assert.doesNotMatch(fs.readFileSync(path.join(root,'sitemap.xml'),'utf8'),/#/);
});
test('normalized excerpts and highlights use the same matching semantics',()=>{
  const api=require('../scripts/search-core.js');
  const text='排序内存：ＷＯＲＫ＿ＭＥＭ / work_mem / Work-Mem';
  const ranges=api.ranges(text,'work mem');
  assert.ok(ranges.length>=3);
  assert.ok(api.snippet('无关内容'.repeat(80)+' pg_stat_statements 查询样例','pg stat statements').includes('pg_stat_statements'));
  assert.equal(api.normalize('ＰＧ_ＳＴＡＴ-Statements'),'pgstatstatements');
  assert.deepEqual(api.ranges('abc',''),[]);
  assert.equal(api.snippet('', 'x'),'');
  assert.ok(api.snippet('<script>alert(1)</script>','<script>').includes('<script>'));
});
test('all static articles have initial content and canonical metadata without fragment URLs',()=>{
  const view=require('../scripts/article-view.js');
  const sitemap=fs.readFileSync(path.join(root,'sitemap.xml'),'utf8');
  const locations=[...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]);
  assert.equal(locations.length,catalog.articles.length+4);
  assert.equal(new Set(locations).size,locations.length);
  for(const a of catalog.articles){
    const html=fs.readFileSync(path.join(root,'articles',String(a.id),'index.html'),'utf8');
    assert.ok(locations.includes(view.canonical(a.id)));
    assert.ok(html.includes('<link rel="canonical" href="'+view.canonical(a.id)+'">'));
    assert.match(html,/<article id="main"[^>]*>[\s\S]+<\/article>/);
    assert.ok(html.includes(view.escape(a.title)));
    assert.equal([...html.matchAll(/<h1(?:\s[^>]*)?>/g)].length,1);
    const schema=JSON.parse(html.match(/<script id="article-schema" type="application\/ld\+json">([^]*?)<\/script>/)[1]);
    assert.equal(schema.headline,a.title);assert.equal(schema.citation,a.source.url);
    assert.equal(schema.url,view.canonical(a.id));
    for(const m of html.matchAll(/href="\/articles\/(\d+)\//g))assert.ok(catalog.articles.some(a=>a.id===Number(m[1])));
    for(const m of html.matchAll(/href="\/articles\/(\d+)\/#([^"]+)"/g)){
      const target=fs.readFileSync(path.join(root,'articles',m[1],'index.html'),'utf8');
      assert.ok(target.includes('id="'+view.escape(decodeURIComponent(m[2]))+'"'),a.id+': cross-article anchor '+m[0]);
    }
    assert.doesNotMatch(html,/<script[^>]+src="[^">]*docsify/);
    assert.doesNotMatch(html,/href="\/docs\/\d+\.md/);
  }
});
test('static directory discovers every document and README is separate from the website homepage',()=>{
  const directory=fs.readFileSync(path.join(root,'articles/index.html'),'utf8');
  for(const a of catalog.articles)assert.ok(directory.includes('href="/articles/'+a.id+'/"'));
  const readme=fs.readFileSync(path.join(root,'README.md'),'utf8');
  assert.ok(readme.length<6000);assert.doesNotMatch(readme,/class="home-/);
  assert.match(readme,/来源与致谢/);assert.match(readme,/贡献与反馈/);
  const html=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.ok(html.includes('href="/articles/"'));
  assert.doesNotMatch(html,/<link rel="canonical"/,'Hash views must not inherit a hardcoded homepage canonical');
});
test('search quality matrix and topic count semantics are derived from actual metadata',()=>{
  for(const [query,id] of [['work_mem',92],['pg_stat_statements',5],['EXPLAIN BUFFERS',1],['autovacuum',102],['xmin',45],['replication lag',93],['锁等待',42],['索引膨胀',46],['WAL',31],['vacuum freeze',44]])assert.ok(find(query).includes(id),query);
  const topics=fs.readFileSync(path.join(root,'docs/topics.md'),'utf8');
  for(const t of catalog.topics){
    const all=catalog.articles.filter(a=>a.topics.includes(t.id)).length,primary=catalog.articles.filter(a=>a.topics[0]===t.id).length;
    assert.match(topics,new RegExp('收录 '+all+' 篇 · 主归属 '+primary+' 篇'));
    assert.equal(find('',{topic:t.id}).length,all);
  }
  for(const p of catalog.paths)assert.equal(new Set(p.articles).size,p.articles.length);
});
test('code language aliases and execution plans preserve their display semantics',()=>{
  const view=require('../scripts/article-view.js');
  assert.equal(view.codeInfo('SQL','select 1').language,'sql');
  assert.equal(view.codeInfo('shell','echo hello').language,'bash');
  assert.equal(view.codeInfo('conf','shared_buffers=128MB').language,'ini');
  assert.equal(view.codeInfo('sql','QUERY PLAN\nSeq Scan (cost=0.00..5.00)').kind,'plan');
  assert.equal(view.codeInfo('sql','test=# select 1;').kind,'terminal');
});
test('vendored browser libraries are pinned and match recorded checksums',()=>{
  const crypto=require('node:crypto');
  const manifest=JSON.parse(fs.readFileSync(path.join(root,'vendor/manifest.json'),'utf8'));
  assert.ok(manifest.length>=10);
  for(const entry of manifest){
    const data=fs.readFileSync(path.join(root,'vendor',entry.file));
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'),entry.sha256,entry.file);
    assert.ok(!entry.source.includes('@latest'));
  }
});
test('text and interactive colors retain AA contrast in both themes',()=>{
  const css=fs.readFileSync(path.join(root,'styles/custom.css'),'utf8');
  const blocks=[...css.matchAll(/:root(?:\[data-theme="dark"\])?\s*\{([^}]+)\}/g)].slice(0,2);
  const luminance=hex=>{const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4);return rgb[0]*0.2126+rgb[1]*0.7152+rgb[2]*0.0722;};
  for(const block of blocks){
    const tokens=Object.fromEntries([...block[1].matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/g)].map(m=>[m[1],m[2]]));
    for(const [text,bg] of [['ink','page'],['muted','page'],['brand','page'],['accent','page'],['code-ink','code']]){
      const values=[luminance(tokens[text]),luminance(tokens[bg])].sort((a,b)=>b-a);
      assert.ok((values[0]+.05)/(values[1]+.05)>=4.5,text+' on '+bg);
    }
  }
});
test('brand SVGs and raster exports share one original symbol',()=>{
  const crypto=require('node:crypto');
  const directory=path.join(root,'images/brand');
  const symbol=fs.readFileSync(path.join(directory,'symbol.svg'),'utf8').match(/<path[^>]* d="([^"]+)"/)[1];
  for(const name of ['symbol.svg','symbol-dark.svg','favicon.svg','logo.svg','logo-dark.svg','social.svg']){
    const svg=fs.readFileSync(path.join(directory,name),'utf8');
    assert.match(svg,/viewBox="0 0 \d+ \d+"/);
    assert.ok(svg.includes('d="'+symbol+'"'),name+' must use the same core geometry');
    assert.doesNotMatch(svg,/<image|data:image|@font-face|https?:\/\/(?!www\.w3\.org)/);
  }
  const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
  for(const item of JSON.parse(fs.readFileSync(path.join(directory,'raster-manifest.json'),'utf8')).assets){
    const bytes=fs.readFileSync(path.join(directory,item.output));
    assert.equal(hash(bytes),item.sha256,item.output);
    assert.equal(hash(fs.readFileSync(path.join(directory,item.source))),item.sourceSha256,item.source);
    for(const [file,digest] of Object.entries(item.dependencies||{})){
      assert.equal(hash(fs.readFileSync(path.join(directory,file))),digest,'Re-export '+item.output+' after changing '+file);
    }
    assert.equal(bytes.readUInt32BE(16),item.width);assert.equal(bytes.readUInt32BE(20),item.height);
  }
});
test('ordinary homepage links are quiet, while real navigation states remain explicit',()=>{
  const home=fs.readFileSync(path.join(root,'docs/home.md'),'utf8');
  assert.doesNotMatch(home,/icon-arrow|[→↗]|class="(?:section-eyebrow|topic-index|path-number)"/);
  const index=fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.doesNotMatch(index,/images\/(?:favicon|logo)\.png|icon-arrow-up-right/);
  assert.match(index,/images\/brand\/favicon\.svg\?v=[a-f0-9]+/);
  for(const file of ['index.html','articles/1/index.html','articles/index.html']){
    const html=fs.readFileSync(path.join(root,file),'utf8');
    assert.match(html,/class="brand-light"/);assert.match(html,/class="brand-dark"/);
    assert.match(html,/og:image:width" content="1200"/);
  }
  const footer=require('../scripts/article-view.js').footer(catalog,catalog.articles.find(a=>a.id===5),id=>'#/docs/'+id);
  assert.match(footer,/rel="prev"/);assert.match(footer,/rel="next"/);
  assert.match(footer,/icon-arrow-left/);assert.match(footer,/icon-arrow-right/);
});
