'use strict';
const engine=require('../quality-scorecard');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function setup(db){
 db.exec("CREATE TABLE IF NOT EXISTS qc_scorecards (office_id INTEGER PRIMARY KEY REFERENCES offices(id),revision INTEGER NOT NULL CHECK(revision>=1),definition_json TEXT NOT NULL,updated_at TEXT NOT NULL)");
 db.exec("CREATE TABLE IF NOT EXISTS qc_review_scorecards (review_id INTEGER PRIMARY KEY REFERENCES reviews(id),office_id INTEGER NOT NULL REFERENCES offices(id),revision INTEGER NOT NULL,definition_json TEXT NOT NULL,result_json TEXT NOT NULL)");
}
function read(db,office){const row=db.prepare('SELECT revision,definition_json,updated_at AS updatedAt FROM qc_scorecards WHERE office_id=?').get(office);return row?{revision:row.revision,...engine.normalize(JSON.parse(row.definition_json)),updatedAt:row.updatedAt}:{revision:0,...engine.normalize(engine.DEFAULT),updatedAt:null};}
function snapshot(db,office,review){const row=db.prepare('SELECT revision,definition_json,result_json FROM qc_review_scorecards WHERE office_id=? AND review_id=?').get(office,review);return row?{revision:row.revision,...JSON.parse(row.definition_json),result:JSON.parse(row.result_json)}:null;}
function save(db,office,actor,b,audit){
 if(!Number.isSafeInteger(b?.revision)||b.revision<0)fail(400,'Scorecard revision required');
 const definition=engine.normalize(b),stamp=new Date().toISOString();
 db.exec('BEGIN IMMEDIATE');try{const prior=read(db,office);if(prior.revision!==b.revision)fail(409,'Scorecard changed. Reload before saving.');
 if(!prior.revision)db.prepare('INSERT INTO qc_scorecards(office_id,revision,definition_json,updated_at) VALUES(?,?,?,?)').run(office,1,JSON.stringify(definition),stamp);
 else {const r=db.prepare('UPDATE qc_scorecards SET revision=?,definition_json=?,updated_at=? WHERE office_id=? AND revision=?').run(prior.revision+1,JSON.stringify(definition),stamp,office,prior.revision);if(!r.changes)fail(409,'Scorecard changed. Reload before saving.');}
 audit(null,actor,'qc_scorecard_updated','Scorecard revision '+(prior.revision+1));db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}return read(db,office);
}
function evaluate(db,office,data){const card=read(db,office);
 if((card.revision!==0||data.scorecardRevision!==undefined)&&data.scorecardRevision!==card.revision)fail(409,'Scorecard changed. Reload the case and evaluate again.');
 const result=engine.evaluate(card,data.criteria);
 if(!engine.decisionAllowed(result,data.decision))fail(400,result.minimumDecision==='flagged'?'Critical failure requires a flagged review':'Score below approval threshold requires coaching or flagged review');
 return {card,result};
}
function retain(db,office,review,card,result){db.prepare('INSERT INTO qc_review_scorecards(review_id,office_id,revision,definition_json,result_json) VALUES(?,?,?,?,?)').run(review,office,card.revision,JSON.stringify(engine.normalize(card)),JSON.stringify(result));}
async function route({req,res,user,db,send,readBody,audit}){if(!user?.office?.id||!['qc','admin'].includes(user.role))fail(403,'Quality reviewer or office administrator required');const office=user.office.id;
 if(req.method==='GET')return send(res,200,{scorecard:read(db,office),canManage:user.role==='admin'});
 if(req.method!=='PUT')fail(405,'Method not allowed');if(user.role!=='admin')fail(403,'Office administrator required');return send(res,200,{scorecard:save(db,office,user.id,await readBody(req),audit),canManage:true});}
module.exports={setup,read,snapshot,save,evaluate,retain,route};
