'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{DatabaseSync}=require('node:sqlite');
const crm=require('../server/clover-crm'),shifts=require('../server/crm-staff-shifts'),exp=require('../server/crm-cloveros-export');
function fixture(){const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE offices(id INTEGER PRIMARY KEY,slug TEXT,active INTEGER);CREATE TABLE users(id INTEGER PRIMARY KEY,office_id INTEGER,display_name TEXT,role TEXT);INSERT INTO offices VALUES(1,'clover-official',1),(2,'other',1);INSERT INTO users VALUES(1,1,'Private login label','admin'),(2,2,'Other office login','admin'),(3,1,'Agent','agent');");crm.setup(db);const req=async(path,method='GET',body={},user={id:1,role:'admin',office:{id:1}})=>{const url=new URL('http://localhost/api/crm/'+path);return crm.route({p:url.pathname,url,req:{method},res:{},user,db,send:(_,status,data)=>data,readBody:async()=>body,audit:()=>{}});};return{db,req};}
const toDate=t=>new Date(t).toISOString().slice(0,10);
test('CloverOS exports full-office daily aggregates, including numeric archive and actual Work as identities, with no prospect detail',async()=>{
 const {db,req}=fixture();try{
 const today=toDate(Date.now()),path='exports/cloveros?from='+today+'&to='+today;
 const client=(await req('clients','POST',{name:'Example Client',email:'private-client@example.test',notes:'private client note'})).client;
 const campaign=(await req('campaigns','POST',{client_id:client.id,name:'Example Campaign',monthly_target:10})).campaign;
 const lead=(await req('leads','POST',{company:'SECRET PROSPECT NAME',contact:'PRIVATE PERSON',phone:'+12025550123',email:'private-prospect@example.test',stage:'New',campaign_id:campaign.id})).lead;
 const a='leads/'+lead.id+'/activity';shifts.start(db,1,1,'Leon');
 await req(a,'POST',{channel:'call',outcome:'Conversation',duration_seconds:30,notes:'private activity note'});await req(a,'POST',{channel:'call',outcome:'Meeting booked',duration_seconds:45});shifts.end(db,1,1);
 db.prepare('INSERT INTO crm_archive_activity VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(1,today+'T00:00:00.000Z',1,campaign.id,'Leon','call','outbound','No answer','quo',3,0,0);
 const other={id:2,role:'admin',office:{id:2}};const otherLead=(await req('leads','POST',{company:'OTHER TENANT SECRET',stage:'New'},other)).lead;await req('leads/'+otherLead.id+'/activity','POST',{outcome:'Conversation'},other);
 const before=db.prepare('SELECT count(*) AS n FROM clover_crm_activity').get().n;
 const data=await req(path),report=await req('report?from='+today+'&to='+today);
 assert.equal(data.schema,'cricket.cloveros.analytics');assert.equal(data.schema_version,1);assert.equal(data.source_office_id,'1');assert.equal(data.range.timezone,'UTC');assert.equal(data.coverage.employee_mode,'legacy');assert.equal(data.coverage.current_day_provisional,true);assert.equal(data.totals.outbound_calls,5);assert.equal(data.totals.call_meetings,1);assert.equal(data.totals.verified_outbound_calls,3);assert.equal(data.totals.call_seconds,75);
 for(const k of exp.METRICS){assert.equal(data.totals[k],data.activity_daily.reduce((sum,row)=>sum+row.metrics[k],0));if(k!=='verified_outbound_calls')assert.equal(data.totals[k],report.totals[k],k);}
 assert.equal(data.activity_daily.length,1);assert.equal(data.activity_daily[0].employee_id,'work-as:Leon');assert.equal(data.activity_daily[0].campaign_id,campaign.id);assert.deepEqual(data.clients,[{id:client.id,name:'Example Client'}]);assert.equal(data.campaigns[0].monthly_target,10);
 const file=JSON.stringify(data);for(const privateValue of ['SECRET PROSPECT NAME','PRIVATE PERSON','12025550123','private-prospect@example.test','private-client@example.test','private activity note','private client note','Private login label','OTHER TENANT SECRET'])assert.ok(!file.includes(privateValue),privateValue);
 assert.equal(db.prepare('SELECT count(*) AS n FROM clover_crm_activity').get().n,before);assert.equal((await req(path,'GET',{},other)).totals.outbound_calls,1);
 await assert.rejects(()=>req(path,'GET',{},{id:3,role:'agent',office:{id:1}}),e=>e.status===403);
 for(const query of ['from=2020-01-01&to=2020-02-01','from=2020-02-31&to=2020-03-01','from=2099-01-01&to=2099-01-01','from='+today+'&to='+today+'&worker=Leon','from='+today+'&from='+today+'&to='+today])await assert.rejects(()=>req('exports/cloveros?'+query),e=>e.status===400);
 }finally{db.close();}
});
test('closed shifts are split at midnight; active shifts are excluded; empty date ranges remain authoritative',()=>{
 const {db}=fixture();try{const now=Date.parse('2026-12-30T12:00:00Z');const shift=shifts.start(db,1,1,'Leon');shifts.end(db,1,1);db.prepare('UPDATE crm_staff_shifts SET started_at=?,ended_at=? WHERE id=?').run('2026-12-28T23:00:00.000Z','2026-12-29T01:00:00.000Z',shift.id);shifts.start(db,1,1,'Stefan');
 const data=exp.data(db,1,new URL('http://localhost/?from=2026-12-28&to=2026-12-29'),now);assert.deepEqual(data.shift_daily,[{day:'2026-12-28',employee_id:'work-as:Leon',closed_shifts_started:1,closed_shift_seconds:3600},{day:'2026-12-29',employee_id:'work-as:Leon',closed_shifts_started:0,closed_shift_seconds:3600}]);assert.equal(data.activity_daily.length,0);assert.ok(Object.values(data.totals).every(v=>v===0));assert.equal(data.coverage.current_day_provisional,false);
 const other=exp.data(db,2,new URL('http://localhost/?from=2026-12-28&to=2026-12-29'),now);assert.equal(other.coverage.shift_data_available,false);assert.equal(other.employees[0].id,'account:2');
 }finally{db.close();}
});
