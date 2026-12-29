'use strict';
// A worker removes exactly one office prospect, never a campaign or phone-number group.
// Preserve dependencies needed by verified-call recovery and historical reports.
const queue=require('./crm-phone-queue');
const {pruneInvalid}=require('./resource-cache');
const fail=(status,message)=>{throw Object.assign(Error(message),{status});};
function remove({db,office,id,user,body,audit}){
 if(!user||Number(user.office?.id)!==Number(office)||!['agent','admin'].includes(user.role))fail(403,'Office staff access required');
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)||body?.confirmation!=='DELETE'||typeof body.expected_updated_at!=='string'||body.expected_updated_at.length>40)fail(400,'Confirm the current prospect before deleting.');
 let result;
 db.exec('BEGIN IMMEDIATE');try{
  const lead=db.prepare('SELECT id,phone,updated_at,stage,do_not_contact,flow_removed_at FROM clover_crm_leads WHERE office_id=? AND id=?').get(office,id);
  if(!lead)fail(404,'Prospect is no longer available. Refresh the queue.');
  if(lead.flow_removed_at){db.exec('COMMIT');return {ok:true,deleted_id:id,history_retained:true,already_deleted:true};}
  if(lead.updated_at!==body.expected_updated_at)fail(409,'Prospect changed. Refresh the queue before deleting.');
  if(['Won','Meeting booked'].includes(lead.stage)||db.prepare('SELECT id FROM clover_crm_appointments WHERE office_id=? AND lead_id=? LIMIT 1').get(office,id))fail(409,'This prospect has a booking or won deal. Ask an administrator to review it instead.');
  if(db.prepare("SELECT id FROM crm_quo_attempts WHERE office_id=? AND lead_id=? AND (state IN ('ringing','connected') OR (state='prepared' AND created_at>=?)) LIMIT 1").get(office,id,new Date(Date.now()-queue.RESERVATION).toISOString()))fail(409,'A call or preparation is still active. Finish the call in Quo, save it or reset the unused reservation before deleting.');
  // Uncertain/late attempts and past activities must remain available for call verification.
  const keepHistory=['crm_quo_attempts','crm_quo_calls','clover_crm_activity'].some(table=>Boolean(db.prepare('SELECT 1 AS present FROM '+table+' WHERE office_id=? AND lead_id=? LIMIT 1').get(office,id)));
  const now=new Date().toISOString();
  if(lead.do_not_contact)queue.suppress(db,office,lead.phone,now);
  // Keep a nonidentifying import-row marker so reattempting an interrupted import won't resurrect this row.
  db.prepare("UPDATE crm_sales_list_rows SET lead_id=NULL,source_disposition='',result='removed' WHERE office_id=? AND lead_id=?").run(office,id);
  if(keepHistory)db.prepare("UPDATE clover_crm_leads SET flow_removed_at=?,follow_up='',updated_at=? WHERE office_id=? AND id=?").run(now,now,office,id);
  else if(Number(db.prepare('DELETE FROM clover_crm_leads WHERE office_id=? AND id=?').run(office,id).changes)!==1)fail(409,'Prospect changed. Refresh and retry.');
  audit(null,user.id,'crm_flow_prospect_deleted','CRM record '+id+(keepHistory?' / retained call history':''));
  result={ok:true,deleted_id:id,history_retained:keepHistory};
  db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 pruneInvalid(db);return result;
}
module.exports={remove};
