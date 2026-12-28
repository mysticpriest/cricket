'use strict';

// Maintenance mode must branch before any database or provider initialization.
if (process.env.CRICKET_MAINTENANCE_MODE === '1') { require('./maintenance').start(); return; }

/* Cricket QC development server. Not approved for handling PHI. */
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { openDatabase } = require('./database');
const {createRuntime}=require('./runtime-health');
const {isBrowserAsset,applyResponseSafety,decorateInterface}=require('./response-safety');
const customers=require('./customers');
const { workbookXlsx } = require('./xlsx');
const lists=require('./lists');
const cloud=require('./cloud');
const teams=require('./teams');
const access=require('./access');
const identity=require('./identity');
const shiftPolicy=require('./crm-staff-shifts');
const retention=require('./resource-retention');
const todo=require('./todo');
const calendar=require('./calendar');
const communities=require('./communities');
const { analyticsAgents, analyticsQc } = require('./analytics');
const insights=require('./analytics-insights');
const quality=require('./quality');
const {setup:setupPersonalWorkspace,route:personalWorkspaceRoute} = require('./personal-workspace');
const {setup:setupOpsSuite,route:opsSuiteRoute,notify:opsNotify} = require('./operations-suite');
const modules=require('./modules');
const suites=require('./suites');
const crm=require('./clover-crm');
const staffProfiles=require('./staff-login-profiles');
const quo=require('./crm-quo');
const quoHooks=require('./crm-quo-webhooks');
const connect=require('./connect');
const {migrateOffices,hash:officeHash,generateKey,validKey,validateRoutes,safeOffice,
  readOfficeSelection,findOfficeByKey,brandForRow,BRAND_DEFAULTS,DEMO_ROUTES,
  OFFICE_COOKIE,OFFICE_SELECTION_MS} = require('./offices');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.CRICKET_DATA_DIR || path.join(ROOT, 'data'));
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || 3000);
const SECURE = process.env.NODE_ENV === 'production';
// Render supplies its HTTPS URL. Explicit PUBLIC_ORIGIN overrides it for a custom app domain.
const PUBLIC_ORIGIN=process.env.PUBLIC_ORIGIN||process.env.RENDER_EXTERNAL_URL||'';
const POSTGRES=Boolean(process.env.DATABASE_URL);
if(process.env.RENDER==='true'&&!POSTGRES)throw Error('Render requires DATABASE_URL; refusing ephemeral SQLite storage');
const TLS_PFX = process.env.CRICKET_TLS_PFX || '';
const TLS_ENABLED = Boolean(TLS_PFX);
const COOKIE_SECURE = SECURE || TLS_ENABLED;
const COOKIE = 'cricket_session';
const SESSION_AGE_MS = 8 * 60 * 60 * 1000;
const EMPLOYEE_SESSION_MS = 24 * 60 * 60 * 1000;
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 20 * 60 * 1000;
const PRESENCE_FRESH_MS = 50 * 1000;
const ROLES = new Set(['agent', 'qc', 'admin']);
const THEME_COLORS = ['ocean','violet','emerald','rose','amber','teal','indigo','coral'];
const THEME_COLOR_SET = new Set(THEME_COLORS);
const THEME_MODES = new Set(['personal','legacy']);
const UI_DENSITIES = new Set(['comfortable','compact']);
const TEXT_SIZES = new Set(['standard','large','extra-large']);
function randomThemeColor() { return THEME_COLORS[crypto.randomInt(THEME_COLORS.length)]; }
const OUTCOMES = new Set(['resolved', 'pending']);
const REVIEWS = new Set(['approved', 'coaching', 'flagged']);
const FILE_TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const loginAttempts = new Map();
const officeAttempts = new Map();
const loginNetworkAttempts = new Map();
const PLATFORM_OFFICE_KEY=process.env.CRICKET_PLATFORM_OFFICE_KEY||'';
if(PLATFORM_OFFICE_KEY&&!validKey(PLATFORM_OFFICE_KEY))
  throw Error('CRICKET_PLATFORM_OFFICE_KEY must be a high-entropy key of at least 16 characters');

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) throw Error('Invalid PORT');
if (SECURE && (!PUBLIC_ORIGIN || !PUBLIC_ORIGIN.startsWith('https://'))) {
  throw Error('Production requires PUBLIC_ORIGIN with an HTTPS URL');
}
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const db = openDatabase(path.join(DATA, 'cricket.db'));
// Serialize additive schema initialization and first-account provisioning in PostgreSQL.
if(POSTGRES)db.exec('BEGIN IMMEDIATE');
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK(role IN ('agent','qc','admin')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id TEXT UNIQUE,
  agent_id INTEGER NOT NULL REFERENCES users(id),
  request_id TEXT UNIQUE,
  department TEXT NOT NULL,
  inquiry TEXT NOT NULL,
  route TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK(outcome IN ('resolved','pending')),
  note TEXT NOT NULL,
  events_json TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'pending_review',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER NOT NULL REFERENCES cases(id),
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  decision TEXT NOT NULL CHECK(decision IN ('approved','coaching','flagged')),
  criteria_json TEXT NOT NULL,
  score INTEGER NOT NULL CHECK(score BETWEEN 0 AND 100),
  feedback TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  case_id INTEGER REFERENCES cases(id),
  actor_id INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  details TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cases_created ON cases(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_status ON cases(review_status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_agent ON cases(agent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reviews_case ON reviews(case_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_case ON audit_events(case_id, id);
`);

// Additive migrations preserve existing employees, local sessions, and case history.
for (const [table, column, definition] of [
  ['users', 'display_name', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'theme_color', "TEXT NOT NULL DEFAULT ''"],
  ['users', 'theme_mode', "TEXT NOT NULL DEFAULT 'personal'"],
  ['users', 'ui_density', "TEXT NOT NULL DEFAULT 'comfortable'"],
  ['users', 'text_size', "TEXT NOT NULL DEFAULT 'standard'"],
  ['users', 'reduce_motion', "INTEGER NOT NULL DEFAULT 0"],
  ['users', 'sound_enabled', "INTEGER NOT NULL DEFAULT 1"],
  ['users', 'sound_volume', "INTEGER NOT NULL DEFAULT 25"],
  ['cases', 'call_phone', "TEXT"],
  ['cases', 'call_started_at', "TEXT"],
  ['cases', 'deleted_at', 'TEXT'],
  ['cases', 'deleted_by', 'INTEGER'],
  ['sessions', 'last_active_at', 'INTEGER NOT NULL DEFAULT 0'],
  ['sessions', 'remembered', 'INTEGER NOT NULL DEFAULT 0']
]) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some(entry => entry.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
// Each existing account receives a random, persistent color exactly once.
for (const person of db.prepare("SELECT id FROM users WHERE theme_color IS NULL OR theme_color=''").all()) {
  db.prepare('UPDATE users SET theme_color=? WHERE id=?').run(randomThemeColor(),person.id);
}
db.exec('CREATE INDEX IF NOT EXISTS idx_cases_phone ON cases(call_phone);');
db.exec(`
CREATE TABLE IF NOT EXISTS live_presence (
  token_hash TEXT PRIMARY KEY REFERENCES sessions(token_hash) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id),
  division TEXT NOT NULL,
  route TEXT NOT NULL DEFAULT '',
  step TEXT NOT NULL DEFAULT '',
  stage TEXT NOT NULL,
  route_started_at INTEGER,
  last_seen_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_presence_seen ON live_presence(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_actor_time ON audit_events(actor_id,created_at DESC);
`);

db.exec(`
CREATE TABLE IF NOT EXISTS qc_saved_cases (
  reviewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  case_id INTEGER NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  PRIMARY KEY(reviewer_id, case_id)
);
CREATE INDEX IF NOT EXISTS idx_qc_saved_reviewer ON qc_saved_cases(reviewer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cases_deleted ON cases(deleted_at, id);
`);

const NEUTRAUMA_OFFICE=migrateOffices(db);
modules.install(db); // Additive: existing offices keep all currently implemented tools enabled.
// Additive workspace storage; the employee's office controls all reads and writes.
setupPersonalWorkspace(db);
setupOpsSuite(db);
lists.setup(db);
cloud.setup(db);
teams.setup(db);
todo.setup(db);
require('./automate').setup(db);
calendar.setup(db);
communities.setup(db);
require('./knowledge').setup(db);
require('./docs').setup(db);
require('./forms').setup(db);
quality.setup(db);
require('./coaching').setup(db);
require('./analytics-targets').setup(db);
crm.setup(db);
staffProfiles.setup(db);
connect.setup(db);
db.exec(`
CREATE TABLE IF NOT EXISTS platform_admins(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_sessions(
  token_hash TEXT PRIMARY KEY,
  admin_id INTEGER NOT NULL REFERENCES platform_admins(id),
  expires_at INTEGER NOT NULL,
  last_active_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS platform_audit(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL REFERENCES platform_admins(id),
  action TEXT NOT NULL,
  office_id INTEGER REFERENCES offices(id),
  created_at TEXT NOT NULL
);
`);
customers.setup(db);
const gumroad=require('./gumroad-billing');gumroad.setup(db);
const onboarding=require('./onboarding');onboarding.setup(db);
const emailOutbox=require('./email-outbox');emailOutbox.setup(db);
identity.setup(db);
retention.setup(db);
require('./workspace-home').setup(db);
require('./manual-billing').setup(db);
const PLATFORM_COOKIE='cricket_platform_session';
function now() { return new Date().toISOString(); }
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt:${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}
function verifyPassword(password, stored) {
  const parts = (stored || '').split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const expected = Buffer.from(parts[2], 'hex');
  if (expected.length !== 64) return false;
  const computed = crypto.scryptSync(password, parts[1], expected.length);
  return crypto.timingSafeEqual(computed, expected);
}
function validatePassword(p) { return typeof p === 'string' && p.length >= 12 && p.length <= 128; }
function validateEmail(v) { return typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) && v.length <= 254; }
function clean(v, max) { return typeof v === 'string' ? v.trim().slice(0, max) : ''; }
function employeeName(v) {
  if (typeof v !== 'string' || v.trim().length > 80) return null;
  const name = v.trim().replace(/\s+/g, ' ');
  return name.length >= 2 && /^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u.test(name) ? name : null;
}
function safePreferences(row) {
  const color=row.theme_color ?? row.themeColor;
  const mode=row.theme_mode ?? row.themeMode;
  const density=row.ui_density ?? row.uiDensity;
  const textSize=row.text_size ?? row.textSize;
  const reduceMotion=row.reduce_motion ?? row.reduceMotion;
  return {
    color: THEME_COLOR_SET.has(color) ? color : 'ocean',
    mode: THEME_MODES.has(mode) ? mode : 'personal',
    density: UI_DENSITIES.has(density) ? density : 'comfortable',
    textSize: TEXT_SIZES.has(textSize) ? textSize : 'standard',
    reduceMotion: reduceMotion===true || reduceMotion===1
  };
}
function publicUser(row) {
  return {
    id:row.id,email:row.email,loginEmail:row.login_email||row.email,sharedLogin:Boolean(row.login_email),role:row.role,
    displayName:row.displayName ?? row.display_name ?? '',
    preferences:safePreferences(row),remembered:Number(row.legacySessions)===1&&Number(row.remembered)===1,
    office:row.office_id ? {
      id:row.office_id,name:row.officeName||'Office',
      workflowTemplate:row.workflowTemplate||'starter',idleMs:Number(row.legacySessions)===1?EMPLOYEE_SESSION_MS:SESSION_IDLE_MS
    } : null
  };
}
function normalizeCallPhone(input) {
  if (typeof input !== 'string' || input.length > 40) return null;
  const raw = input.trim();
  if (!/^\+?[\d\s().-]+$/.test(raw)) return null;
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return (raw.startsWith('+') ? '+' : '') + digits;
}
function err(status, message) { const error = new Error(message); error.status = status; throw error; }
function send(res, status, data, extra = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra });
  res.end(JSON.stringify(data));
}
function readBody(req,limit=32768) {
  return new Promise((resolve, reject) => {
    let size = 0, rejected=false; const chunks = [];
    req.on('data', chunk => {
      if(rejected)return;
      size += chunk.length;
      if (size > limit) { rejected=true;chunks.length=0; reject(Object.assign(new Error('Request too large'), { status: 413 })); return; }
      chunks.push(chunk);
    });
    req.on('aborted',()=>reject(Object.assign(new Error('Request aborted'),{status:400})));
    req.on('end', () => {
      if(rejected)return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (_) { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}
function platformCookie(req) {
  const cookie=String(req.headers.cookie||'').split(';').map(x=>x.trim())
    .find(x=>x.startsWith(PLATFORM_COOKIE+'='));
  return cookie?cookie.slice(PLATFORM_COOKIE.length+1):null;
}
function setPlatformCookie(token){
  return `${PLATFORM_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${COOKIE_SECURE?'; Secure':''}`;
}
function clearPlatformCookie(){
  return `${PLATFORM_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${COOKIE_SECURE?'; Secure':''}`;
}
function parseCookie(req) {
  const entry = String(req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='));
  return entry ? entry.slice(COOKIE.length + 1) : null;
}
function sessionToken() { return crypto.randomBytes(32).toString('base64url'); }
function tokenHash(raw) { return crypto.createHash('sha256').update(raw).digest('hex'); }
function setCookie(token,remember=false) {
  return `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${COOKIE_SECURE ? '; Secure' : ''}${remember?'; Max-Age='+Math.floor(REMEMBER_MS/1000):''}`;
}
function clearCookie() { return `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${COOKIE_SECURE ? '; Secure' : ''}`; }
function currentUser(req, touch = true) {
  const token = parseCookie(req);
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const timestamp = Date.now();
  const hash = tokenHash(token);
  const row = db.prepare(`SELECT u.id, u.email, u.role, u.office_id,
      u.display_name AS displayName,u.theme_color,u.theme_mode,u.ui_density,u.text_size,u.reduce_motion,p.login_email,
      o.name AS officeName,o.slug AS officeSlug,o.workflow_template AS workflowTemplate,s.remembered,s.last_active_at,COALESCE(w.legacy_sessions,0) AS legacySessions
    FROM sessions s JOIN users u ON u.id=s.user_id
    LEFT JOIN staff_login_profiles p ON p.user_id=u.id AND p.office_id=u.office_id
    LEFT JOIN offices o ON o.id=u.office_id
    LEFT JOIN crm_staff_policies w ON w.office_id=o.id
    WHERE s.token_hash=? AND s.expires_at>? AND ((COALESCE(w.legacy_sessions,0)=1 AND s.remembered=1) OR s.last_active_at>CASE WHEN COALESCE(w.legacy_sessions,0)=1 THEN CAST(? AS BIGINT) ELSE CAST(? AS BIGINT) END)
      AND (p.user_id IS NULL OR (p.enabled=1 AND u.role='agent')) AND (u.role='platform_admin' OR (o.id IS NOT NULL AND o.active=1))`)
    .get(hash, timestamp, timestamp - EMPLOYEE_SESSION_MS,timestamp - SESSION_IDLE_MS);
  if (row && touch && timestamp-Number(row.last_active_at)>=30000) db.prepare('UPDATE sessions SET last_active_at=? WHERE token_hash=? AND last_active_at<?').run(timestamp, hash,timestamp-29999);
  if(!row||!gumroad.entitlement(db,row.office_id))return null;const u=publicUser(row);if(Number(row.legacySessions)===1)Object.defineProperty(u,'sessionKey',{value:hash,enumerable:false});return u;
}
function currentPlatform(req,touch=true){
  const token=platformCookie(req);
  if(!token||!/^[A-Za-z0-9_-]{43}$/.test(token))return null;
  const row=db.prepare(`SELECT a.id,a.email,a.display_name AS displayName,s.last_active_at FROM platform_sessions s
    JOIN platform_admins a ON a.id=s.admin_id
    WHERE s.token_hash=? AND s.expires_at>? AND s.last_active_at>?`)
    .get(tokenHash(token),Date.now(),Date.now()-SESSION_IDLE_MS);
  if(!row)return null;
  if(touch&&Date.now()-Number(row.last_active_at)>=30000)db.prepare('UPDATE platform_sessions SET last_active_at=? WHERE token_hash=? AND last_active_at<?').run(Date.now(),tokenHash(token),Date.now()-29999);
  return {id:row.id,email:row.email,displayName:row.displayName,role:'platform_admin',office:null};
}
function requireRole(user, ...allowed) {
  if (!user) err(401, 'Sign in required');
  if (!allowed.includes(user.role)) err(403, 'Insufficient permission');
}
function requireOrigin(req) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) return;
  const expected = PUBLIC_ORIGIN ||
    `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`;
  const origin = req.headers.origin;
  if (origin && origin !== expected) err(403, 'Invalid request origin');
  if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) err(403, 'Cross-site request denied');
}
function audit(caseId, actorId, action, details = '') {
  db.prepare(`INSERT INTO audit_events(case_id,actor_id,action,details,created_at,office_id)
    SELECT ?,id,?,?,?,office_id FROM users WHERE id=?`)
    .run(caseId,action,details,now(),actorId);
}
function requireOffice(user){
  if(!user)err(401,'Sign in required');
  if(!user.office)err(403,'This action requires an office employee account');
  return user.office.id;
}
function requireNeutrauma(user){
  requireOffice(user);
  if(user.office.workflowTemplate!=='neutrauma')err(403,'This office uses a different workflow');
}
function selectedOffice(req){
  const token=String(req.headers.cookie||'').split(';').map(x=>x.trim())
    .find(x=>x.startsWith(OFFICE_COOKIE+'='));
  return readOfficeSelection(db,token?token.slice(OFFICE_COOKIE.length+1):null);
}
function setOfficeCookie(token){
  return `${OFFICE_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=900${COOKIE_SECURE?'; Secure':''}`;
}
function clearOfficeCookie(){
  return `${OFFICE_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${COOKIE_SECURE?'; Secure':''}`;
}
function pruneAttempts(map,time){if(map.size<10000)return;for(const [key,value] of map)if(time-value.start>15*60000)map.delete(key);if(map.size>=10000)err(429,'Too many authentication attempts. Try again later.');}
function rateOffice(req){
  const ip=req.socket.remoteAddress||'unknown';
  const nowMs=Date.now();
  if(!officeAttempts.has(ip))pruneAttempts(officeAttempts,nowMs);
  const entry=officeAttempts.get(ip)||{count:0,start:nowMs};
  if(nowMs-entry.start>15*60*1000){entry.count=0;entry.start=nowMs;}
  if(entry.count>=30)err(429,'Too many office key attempts. Try again later.');
  entry.count++;officeAttempts.set(ip,entry);
}
function rateLoginNetwork(req){
  const ip=req.socket.remoteAddress||'unknown',time=Date.now();
  // Do not trust arbitrary forwarded IP headers. Limit the direct peer conservatively.
  if(!loginNetworkAttempts.has(ip))pruneAttempts(loginNetworkAttempts,time);
  let entry=loginNetworkAttempts.get(ip)||{n:0,start:time};
  if(time-entry.start>15*60000)entry={n:0,start:time};
  // Shared reverse proxies can represent many legitimate users.
  const max=process.env.RENDER==='true'?600:120;
  if(entry.n>=max)err(429,'Too many login attempts. Try again later.');
  entry.n++;loginNetworkAttempts.set(ip,entry);
}
function rateCheck(email) {
  const key = email.toLowerCase(); const time = Date.now();
  if(!loginAttempts.has(key))pruneAttempts(loginAttempts,time);
  const existing = loginAttempts.get(key) || { n: 0, start: time };
  if (time - existing.start > 15 * 60000) { existing.n = 0; existing.start = time; }
  if (existing.n >= 8) err(429, 'Too many attempts. Try again later.');
  existing.n++;
  loginAttempts.set(key, existing);
}
function mapCase(row) {
  return {
    caseId: row.case_id, department: row.department, inquiry: row.inquiry, route: row.route,
    outcome: row.outcome, note: row.note, events: JSON.parse(row.events_json),
    callPhone: row.call_phone || null, callStartedAt: row.call_started_at || null,
    reviewStatus: row.review_status, createdAt: row.created_at, deletedAt: row.deleted_at || null,
    agent: row.agent_email, agentName: row.agent_name || null
  };
}
function listQuery(url, user, maxLimit = 100) {
  const search = clean(url.searchParams.get('search'), 100);
  const status = clean(url.searchParams.get('status'), 32);
  const limit = Math.min(maxLimit, Math.max(1, Number(url.searchParams.get('limit')) || 30));
  const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
  const savedOnly = url.searchParams.get('saved') === '1';
  const deletedOnly = url.searchParams.get('deleted') === '1' && user.role === 'admin';
  if (savedOnly && !['qc','admin'].includes(user.role)) err(403, 'Insufficient permission');
  let query = `FROM cases c JOIN users u ON u.id=c.agent_id WHERE c.office_id=? AND c.deleted_at IS ${deletedOnly ? 'NOT NULL' : 'NULL'}`;
  const params = [requireOffice(user)];
  if (savedOnly) {
    query += ' AND EXISTS (SELECT 1 FROM qc_saved_cases sc WHERE sc.case_id=c.id AND sc.reviewer_id=?)';
    params.push(user.id);
  }
  // Case records are never exposed to Agent accounts; QC and Admin only.
  if (status && ['pending_review','approved','coaching','flagged'].includes(status)) { query += ' AND c.review_status=?'; params.push(status); }
  if (search) {
    const phoneSearch = normalizeCallPhone(search);
    query += ' AND (c.case_id LIKE ? OR c.inquiry LIKE ? OR u.email LIKE ? OR u.display_name LIKE ?';
    params.push(...Array(4).fill('%' + search + '%'));
    if (phoneSearch) {
      query += ' OR c.call_phone LIKE ?';
      params.push('%' + phoneSearch.replace(/\D/g, '') + '%');
    }
    query += ')';
  }
  const total = db.prepare('SELECT count(*) AS n ' + query).get(...params).n;
  const rows = db.prepare(`SELECT c.*, u.email AS agent_email, u.display_name AS agent_name ${query} ORDER BY c.id DESC LIMIT ? OFFSET ?`).all(...params, limit, offset);
  return { total, cases: rows.map(mapCase) };
}
function sendXlsx(res, filename, sheets) {
  const buffer = workbookXlsx(sheets);
  res.writeHead(200, {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': 'attachment; filename="' + filename + '"',
    'Content-Length': buffer.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  res.end(buffer);
}

async function processAPI(req, res, url) {
  if(url.pathname==='/api/public/careers/clover-sdr')return require('./career-applications').route({req,res,send,readBody});
  requireOrigin(req);
  const p = url.pathname;
  if (p === '/api/health' && req.method === 'GET') return send(res,200,{ok:true,mode:SECURE?'production':'development'});
  if (p === '/api/ready' && req.method === 'GET'){const ready=runtime.readiness();return send(res,ready.ok?200:503,{ok:ready.ok});}
  // Polling/monitoring endpoints are read-only and must not extend idle sessions.
  const touch=req.method !== 'GET'&&p!=='/api/presence';
  const user = currentUser(req,touch)||currentPlatform(req,touch);
  // Only real authenticated activity drives housekeeping; no periodic DB wakeup.
  if(user&&p==='/api/auth/activity'&&req.method==='POST'){try{retention.maybeRun(db);}catch{process.stderr.write('Resource retention deferred after database error.\n');}}
  if(p==='/api/platform/resource-retention'){requireRole(user,'platform_admin');if(req.method==='GET')return send(res,200,retention.preview(db));if(req.method==='PUT'){const body=await readBody(req);const config=retention.save(db,body);db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)').run(user.id,'resource_retention_settings_updated',null,now());return send(res,200,{config});}err(405,'Method unavailable');}
  if (p === '/api/platform/diagnostics' && req.method === 'GET'){requireRole(user,'platform_admin');const diagnostics=runtime.diagnostics();try{diagnostics.storage=require('./resource-usage').read(db);}catch{diagnostics.storage=null;}return send(res,200,diagnostics);}
  if (p === '/api/auth/me' && req.method === 'GET') return send(res, 200, { user });
  if(p.startsWith('/api/identity/')){
    requireRole(user,'agent','qc','admin','platform_admin');
    const platform=user.role==='platform_admin',raw=platform?platformCookie(req):parseCookie(req);
    const revalidate=()=>platform?currentPlatform(req,false):currentUser(req,false);
    return identity.route({p,req,res,user,db,send,readBody,audit,current:tokenHash(raw),revalidate,policy:{idleMs:platform?SESSION_IDLE_MS:user.office.idleMs,rememberAllowed:!platform&&user.office.idleMs===EMPLOYEE_SESSION_MS},clearCookies:[clearCookie(),clearPlatformCookie(),clearOfficeCookie()]});
  }
  if(p==='/api/register/gumroad/config'&&req.method==='GET'){const hasToken=Boolean(String(process.env.GUMROAD_ACCESS_TOKEN||'').trim());const enabled=hasToken&&Boolean(gumroad.config());return send(res,200,{enabled,plan:'standard',priceUsd:10,maxSeats:100,reason:enabled?null:!hasToken?'missing_configuration':'invalid_product_configuration'});}
  if(p==='/api/register/gumroad/checkout'&&req.method==='POST'){rateLoginNetwork(req);const b=await readBody(req);if(!process.env.GUMROAD_ACCESS_TOKEN)err(503,'Checkout is unavailable');return send(res,200,{url:gumroad.checkout(b?.seats)});}
  if(p==='/api/register/gumroad/activate'&&req.method==='POST'){
    rateLoginNetwork(req);const b=await readBody(req);const name=clean(b?.company,80),adminName=employeeName(b?.contact),email=clean(b?.email,254).toLowerCase(),password=b?.password;
    if(!Number.isSafeInteger(b?.seats)||b.seats<1||b.seats>100||name.length<3||!adminName||!validateEmail(email)||!validatePassword(password)||b?.privacy_ack!=='2026-12-11'||b?.terms_ack!=='2026-12-11')err(400,'Complete the office details, password and agreements');
    rateCheck(email);const purchase=await gumroad.verify({license:b?.license,email,seats:b?.seats});
    const key=generateKey(),timestamp=now(),brand=BRAND_DEFAULTS.generic,slug=(name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40)||'cricket')+'-'+crypto.randomBytes(6).toString('hex');
    const passwordHash=hashPassword(password);db.exec('BEGIN IMMEDIATE');try{
      if(db.prepare('SELECT office_id FROM gumroad_offices WHERE subscription_id=? OR sale_id=? OR license_hash=?').get(purchase.subscription_id,purchase.sale_id,purchase.license_hash))err(409,'This subscription already belongs to a Cricket office. Contact support for recovery.');
      if(db.prepare('SELECT id FROM users WHERE email=?').get(email))err(409,'An account with this email already exists. Contact support before creating another office.');
      const result=db.prepare("INSERT INTO offices(name,slug,office_key_hash,workflow_template,routes_json,active,created_at,brand_tagline,brand_color,brand_logo_url,brand_welcome) VALUES(?,?,?,'starter',?,1,?,?,?,?,?)").run(name,slug,officeHash(key),'[]',timestamp,brand.tagline,brand.color,brand.logoUrl||'',brand.welcome);
      const officeId=Number(result.lastInsertRowid);modules.ensureOffice(db,officeId);
      db.prepare('UPDATE office_subscription_settings SET seat_limit=?,updated_at=? WHERE office_id=?').run(purchase.quantity,timestamp,officeId);
      db.prepare("UPDATE office_modules SET enabled=1,updated_at=? WHERE office_id=? AND module_key='clover_crm'").run(timestamp,officeId);
      customers.assignPlan(db,officeId,'standard','manual_active');
      const account=db.prepare('INSERT INTO users(email,display_name,role,password_hash,created_at,theme_color,office_id) VALUES(?,?,?,?,?,?,?)').run(email,adminName,'admin',passwordHash,timestamp,randomThemeColor(),officeId);
      gumroad.attach(db,officeId,purchase,b.license,email);audit(null,Number(account.lastInsertRowid),'gumroad_office_activated','Verified Gumroad Standard subscription; '+purchase.quantity+' seats');audit(null,Number(account.lastInsertRowid),'paid_office_legal_ack','Terms of Service 2026-12-11; Privacy Policy 2026-12-11');emailOutbox.queueWelcome(db,officeId,email);db.exec('COMMIT');
      loginAttempts.delete(email);return send(res,201,{office:{id:officeId,name,slug},officeKey:key,seats:purchase.quantity});
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  if(p==='/api/platform/gumroad-summary'&&req.method==='GET'){requireRole(user,'platform_admin');const rows=db.prepare('SELECT o.id,o.name,g.state,g.seats,g.verified_at,(SELECT COUNT(*) FROM users u WHERE u.office_id=o.id) AS used FROM gumroad_offices g JOIN offices o ON o.id=g.office_id ORDER BY o.name').all();const offices=rows.map(r=>({id:r.id,name:r.name,seats:Number(r.seats),used:Number(r.used),verifiedAt:Number(r.verified_at),state:r.state==='active'&&Number(r.verified_at)>Date.now()-48*3600000?'active':'restricted'}));const active=offices.filter(o=>o.state==='active');return send(res,200,{active:active.length,restricted:offices.length-active.length,seats:active.reduce((sum,o)=>sum+o.seats,0),offices,email:emailOutbox.summary(db)});}
  if(p==='/api/subscription/gumroad'&&req.method==='GET'){requireRole(user,'admin');const r=db.prepare('SELECT seats,verified_at,state FROM gumroad_offices WHERE office_id=?').get(user.office.id);return send(res,200,{provider:r?'gumroad':null,subscription:r?{seats:r.seats,verifiedAt:new Date(Number(r.verified_at)).toISOString(),state:r.state}:null});}
  if(p==='/api/subscription/suites'||/^\/api\/platform\/offices\/\d+\/suites$/.test(p))return suites.route({p,req,res,user,db,send,readBody,onAccessChange:officeId=>connect.disconnectOffice(officeId)});
  // Paid seat quantities are authoritative; manual platform edits cannot override them.
  const paidSeatEdit=p.match(/^\/api\/platform\/offices\/(\d+)\/seats$/);if(paidSeatEdit&&req.method==='PATCH'){requireRole(user,'platform_admin');if(db.prepare('SELECT office_id FROM gumroad_offices WHERE office_id=?').get(Number(paidSeatEdit[1])))err(409,'Gumroad controls the seat limit for this subscription');}
  // Tenant entitlements are enforced before any module API is invoked.
  if(p==='/api/modules/me'||p==='/api/platform/modules'||
      /^\/api\/platform\/offices\/\d+\/(modules(?:\/[a-z_]+)?|seats)$/.test(p))
    return modules.route({p,req,res,user,db,send,readBody,
      onModuleChange:(officeId,key,enabled)=>{
        if(key==='communications'&&!enabled)connect.disconnectOffice(officeId);
      }});
  if(p==='/api/platform/billing'||p.startsWith('/api/platform/billing/')||p==='/api/subscription/billing'||p.startsWith('/api/subscription/billing/'))return require('./manual-billing').route({p,req,res,user,db,send,readBody});
  if(p.startsWith('/api/client/')||p==='/api/register/request'||p==='/api/privacy/request'||p.startsWith('/api/platform/privacy-requests')||p.startsWith('/api/platform/registration-requests')||p==='/api/subscription/plan'||/^\/api\/platform\/offices\/\d+\/plan$/.test(p))return customers.route({p,req,res,url,user,db,send,readBody,secure:COOKIE_SECURE,audit});
  const requiredModule=modules.moduleForApi(p);
  if(requiredModule)modules.requireModule(db,user,requiredModule);
  if(p.startsWith('/api/forms/'))return require('./forms').route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/docs/'))return require('./docs').route({p,req,res,user,db,send,readBody,audit});
  if(p.startsWith('/api/knowledge/'))return require('./knowledge').route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/communities/'))return communities.route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/calendar/'))return calendar.route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/todo/'))return todo.route({p,req,res,user,db,send,readBody,audit});
  if(p.startsWith('/api/ops/team/spaces')||p.startsWith('/api/ops/team/channels/'))return teams.route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/cloud/'))return cloud.route({p,req,res,user,db,send,readBody,audit});
  if(p.startsWith('/api/lists/'))return lists.route({p,req,res,user,db,send,readBody,sendXlsx});
  if(p==='/api/platform/quo')return quo.platformRoute({req,res,user,db,send,readBody});
  if(p.startsWith('/api/crm/client-access'))return customers.route({p,req,res,url,user,db,send,readBody,secure:COOKIE_SECURE,audit});
  if(p.startsWith('/api/crm/')&&!isCricketDesktop(req)&&desktopCallingRoute(p,req.method))return send(res,403,{error:'Calling is available in Cricket Desktop only. Open the desktop application.'});
  if(p.startsWith('/api/crm/'))return crm.route({p,req,res,url,user,db,send,readBody,audit});
  if(p.startsWith('/api/connect/'))
    return connect.route({p,req,res,user,db,send,readBody,
      hasAccess:officeId=>{const active=currentUser(req,false);return active?.office?.id===officeId&&modules.hasForUser(db,active,'communications');}});
  if (p.startsWith('/api/ops/')) {
    return opsSuiteRoute({p,req,res,url,user,db,readBody,send,audit});
  }
  // Persistent employee layout, private notes/reminders and server-authoritative
  // shift clock; administrators can read only their own office's staff clocks.
  if(p==='/api/workspace/navigation'&&req.method==='GET')return send(res,200,require('./workspace-home').navigation(db,user));
  if(['/api/workspace/spotlight','/api/workspace/inbox','/api/workspace/inbox/read'].includes(p))return require('./workspace-hub').route({p,req,res,user,db,url,send,readBody});
  if(['/api/workspace/studio-layout','/api/workspace/branding'].includes(p))return require('./workspace-studio').route({p,req,res,user,db,send,readBody,audit,getApps:require('./workspace-home').available});
  if(p.startsWith('/api/automate/'))return require('./automate').route({p,req,res,user,db,send,readBody,audit});
  if(p==='/api/workspace/onboarding')return onboarding.route({db,user,req,res,send,readBody,audit});
  if(p==='/api/workspace/home')return require('./workspace-home').route({req,res,user,db,send,readBody});
  if (p.startsWith('/api/workspace/') || p==='/api/admin/shifts') {
    return personalWorkspaceRoute({p,req,res,user,db,readBody,send,audit});
  }
  if (p === '/api/office/selection' && req.method === 'GET') {
    const selected=selectedOffice(req);
    if(!selected)err(401,'Select your office first');
    const office=selected.office_id?db.prepare('SELECT * FROM offices WHERE id=?').get(selected.office_id):null;
    return send(res,200,{scope:selected.scope,office:office?{
      name:office.name,slug:office.slug,workflowTemplate:office.workflow_template,rememberAllowed:Number(shiftPolicy.policy(db,office.id).legacy_sessions)===1,
      branding:brandForRow(office)
    }:null});
  }
  if (p === '/api/office/resolve' && req.method === 'POST') {
    rateOffice(req);
    return readBody(req).then(data=>{
      const key=data?.officeKey;
      const office=findOfficeByKey(db,key);
      const platform=validKey(key)&&PLATFORM_OFFICE_KEY&&
        crypto.timingSafeEqual(Buffer.from(officeHash(key)),Buffer.from(officeHash(PLATFORM_OFFICE_KEY)));
      if(!office&&!platform)err(401,'Invalid or inactive office key');
      const token=sessionToken(),scope=platform?'platform':'office';
      db.prepare('DELETE FROM office_selections WHERE expires_at<?').run(Date.now());
      db.prepare('INSERT INTO office_selections(token_hash,office_id,scope,expires_at) VALUES(?,?,?,?)')
        .run(tokenHash(token),office?.id||null,scope,Date.now()+OFFICE_SELECTION_MS);
      return send(res,200,{ok:true,scope,office:office?{
        name:office.name,slug:office.slug,workflowTemplate:office.workflow_template,rememberAllowed:Number(shiftPolicy.policy(db,office.id).legacy_sessions)===1,
        branding:brandForRow(office)
      }:null},
        {'Set-Cookie':setOfficeCookie(token)});
    });
  }
  if (p === '/api/office/clear' && req.method === 'POST') {
    const selection=selectedOffice(req);
    const token=String(req.headers.cookie||'').split(';').map(x=>x.trim())
      .find(x=>x.startsWith(OFFICE_COOKIE+'='));
    if(token)db.prepare('DELETE FROM office_selections WHERE token_hash=?').run(tokenHash(token.slice(OFFICE_COOKIE.length+1)));
    return send(res,200,{ok:true},{'Set-Cookie':clearOfficeCookie()});
  }
  if (p === '/api/office/workflow' && req.method === 'GET') {
    requireRole(user,'agent','qc','admin');
    const office=db.prepare('SELECT * FROM offices WHERE id=? AND active=1').get(requireOffice(user));
    if(!office)err(403,'Office inactive');
    return send(res,200,{office:safeOffice(office)});
  }
  if (p === '/api/presence' && req.method === 'POST') {
    requireRole(user,'agent','qc','admin');
    return readBody(req).then(data=>{
      const divisions = new Set(['overview','inbound','outbound','cases','qc','staff','operations','analytics']);
      const stages = new Set(['idle','intake','selecting','working','verification','documentation','completed']);
      const routes = new Set(['','appointment','clinic','scheduling']);
      const division = data.division;
      if(user.office.workflowTemplate!=='neutrauma' && division==='inbound')
        err(403,'NeuTrauma routes are not available to this office');
      const stage = data.stage;
      const route = typeof data.route === 'string' ? data.route : '';
      const step = typeof data.step === 'string' ? data.step : '';
      if(!divisions.has(division) || !stages.has(stage) ||
         (division==='inbound' && user.role==='qc') ||
         (['qc','operations','staff'].includes(division) && user.role==='agent') ||
         (['operations','staff'].includes(division) && user.role!=='admin') ||
         !routes.has(route) || (route && division !== 'inbound') ||
         !/^[a-zA-Z0-9_-]{0,64}$/.test(step) ||
         (division !== 'inbound' && (stage !== 'idle' || step))) {
        err(400,'Invalid presence state');
      }
      if(!access.policy(db,user).division(division))err(403,'Workspace module unavailable');
      // Server derives user identity from the session; no impersonation fields.
      const token = parseCookie(req);
      const hash = tokenHash(token);
      const previous=db.prepare('SELECT * FROM live_presence WHERE token_hash=?').get(hash);
      const time=Date.now();
      const routeStarted = route ? (previous && previous.route===route && previous.route_started_at
        ? previous.route_started_at : time) : null;
      db.prepare(`INSERT INTO live_presence(token_hash,user_id,division,route,step,stage,route_started_at,last_seen_at,office_id)
        VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(token_hash) DO UPDATE SET user_id=excluded.user_id,division=excluded.division,
        route=excluded.route,step=excluded.step,stage=excluded.stage,
        route_started_at=excluded.route_started_at,last_seen_at=excluded.last_seen_at,
        office_id=excluded.office_id`)
        .run(hash,user.id,division,route,step,stage,routeStarted,time,user.office.id);
      // Never log callers, phone numbers, patient details, or freeform inputs.
      if (!previous || previous.division !== division) {
        audit(null,user.id,'workspace_opened',division);
      }
      if (route && (!previous || previous.route !== route)) {
        audit(null,user.id,'route_started',route);
      } else if (previous && previous.route && !route) {
        audit(null,user.id,'route_left',previous.route);
      }
      if (route && previous && previous.route===route && (previous.step!==step || previous.stage!==stage)) {
        audit(null,user.id,'route_progress',route+' / '+stage+' / '+(step||'—'));
      }
      return send(res,200,{ok:true,serverTime:time,routeStartedAt:routeStarted});
    });
  }
  if (p === '/api/active-agents' && req.method === 'GET') {
    requireRole(user,'agent','qc','admin');
    const timestamp=Date.now();
    const rows=db.prepare(`
      SELECT u.id,u.email,u.display_name AS displayName,p.division,p.route,p.step,p.stage,
        MIN(p.route_started_at) AS routeStartedAt,MAX(p.last_seen_at) AS lastSeenAt
      FROM live_presence p
      JOIN users u ON u.id=p.user_id
      JOIN sessions s ON s.token_hash=p.token_hash
      WHERE u.role='agent' AND u.office_id=? AND p.office_id=? AND p.last_seen_at>? AND s.expires_at>? AND s.last_active_at>?
      GROUP BY u.id,p.division,p.route,p.step,p.stage
      ORDER BY lastSeenAt DESC LIMIT 100`)
      .all(user.office.id,user.office.id,timestamp-PRESENCE_FRESH_MS,timestamp,timestamp-SESSION_IDLE_MS);
    const permissions=access.policy(db,user);
    const agents = [];
    const unique=new Set();
    for(const row of rows){
      if(unique.has(row.id)) continue;
      unique.add(row.id);
      agents.push({id:row.id,displayName:row.displayName||'Agent',division:row.division,
        route:row.route,step:row.step,stage:row.stage,
        routeStartedAt:row.routeStartedAt,lastSeenAt:row.lastSeenAt});
    }
    return send(res,200,{agents:agents.map(row=>access.redactPresence(row,permissions)),total:agents.length,serverTime:timestamp,refreshSeconds:5});
  }
  if (p === '/api/admin/operations' && req.method === 'GET') {
    requireRole(user,'admin');
    const timestamp=Date.now();
    const rows=db.prepare(`
      SELECT u.id,u.display_name AS displayName,u.email,u.role,p.division,p.route,p.step,
        p.stage,p.route_started_at AS routeStartedAt,p.last_seen_at AS lastSeenAt,
        s.last_active_at AS lastActiveAt
      FROM live_presence p JOIN users u ON u.id=p.user_id
      JOIN sessions s ON s.token_hash=p.token_hash
      WHERE u.office_id=? AND p.office_id=? AND p.last_seen_at>? AND s.expires_at>? AND s.last_active_at>?
      ORDER BY p.last_seen_at DESC LIMIT 200`)
      .all(user.office.id,user.office.id,timestamp-PRESENCE_FRESH_MS,timestamp,timestamp-SESSION_IDLE_MS);
    const seen=new Set();
    const people=rows.filter(row=>{if(seen.has(row.id))return false;seen.add(row.id);return true;});
    const permissions=access.policy(db,user);
    return send(res,200,{people:people.map(row=>access.redactPresence(row,permissions)),total:people.length,serverTime:timestamp});
  }
  if (p === '/api/admin/audit' && req.method === 'GET') {
    requireRole(user,'admin');
    const actorRaw=url.searchParams.get('actorId')||'';
    const actorId=actorRaw && /^\d+$/.test(actorRaw) ? Number(actorRaw) : null;
    if (actorRaw && (!actorId || !Number.isSafeInteger(actorId))) err(400,'Invalid employee filter');
    const scope=url.searchParams.get('scope')||'day';
    if(!['shift','day','week','all'].includes(scope))err(400,'Invalid date filter');
    if(scope==='shift' && !actorId)err(400,'Select an employee for shift history');
    const conditions=[];const args=[];
    conditions.push('a.office_id=?');args.push(user.office.id);
    if(actorId){conditions.push('a.actor_id=?');args.push(actorId);}
    let since=null;
    if(scope==='day') since=new Date(Date.now()-24*60*60*1000).toISOString();
    if(scope==='week') since=new Date(Date.now()-7*24*60*60*1000).toISOString();
    if(scope==='shift'){
      const last=db.prepare("SELECT created_at FROM audit_events WHERE actor_id=? AND office_id=? AND action='signed_in' ORDER BY id DESC LIMIT 1").get(actorId,user.office.id);
      since=last ? last.created_at : new Date(Date.now()-12*60*60*1000).toISOString();
    }
    if(since){conditions.push('a.created_at>=?');args.push(since);}
    const where=conditions.length?'WHERE '+conditions.join(' AND '):'';
    const limit=Math.min(100,Math.max(1,parseInt(url.searchParams.get('limit'),10)||50));
    const offset=Math.min(10000,Math.max(0,parseInt(url.searchParams.get('offset'),10)||0));
    const total=db.prepare(`SELECT count(*) AS n FROM audit_events a ${where}`).get(...args).n;
    const events=db.prepare(`
      SELECT a.id,a.action,a.details,a.created_at AS createdAt,
        c.case_id AS caseId,u.id AS actorId,u.email AS actorEmail,
        u.display_name AS actorName,u.role AS actorRole
      FROM audit_events a JOIN users u ON u.id=a.actor_id
      LEFT JOIN cases c ON c.id=a.case_id
      ${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`)
      .all(...args,limit,offset);
    return send(res,200,{events,total,limit,offset,serverTime:Date.now(),scope,actorId});
  }

  if(p==='/api/analytics/targets')return require('./analytics-targets').route({req,res,user,db,url,send,readBody,audit});
  if(p==='/api/analytics/insights'&&req.method==='GET'){
    requireRole(user,'agent','qc','admin');
    return send(res,200,insights.report(db,user,url.searchParams,key=>modules.hasForUser(db,user,key)));
  }
  // Agent analytics are company-wide and available to all authenticated employees.
  // QC analytics are a separate, server-enforced QC/admin-only reporting scope.
  if (p === '/api/analytics/agents' && req.method === 'GET') {
    requireRole(user, 'agent', 'qc', 'admin');
    modules.requireModule(db,user,'case_management');
    return send(res, 200, analyticsAgents(db, url.searchParams,user.office.id));
  }
  if (p === '/api/analytics/qc' && req.method === 'GET') {
    requireRole(user, 'qc', 'admin');
    modules.requireModule(db,user,'case_management');modules.requireModule(db,user,'quality_control');
    return send(res, 200, analyticsQc(db, url.searchParams,user.office.id));
  }
  if (p === '/api/dashboard' && req.method === 'GET') {
    requireRole(user, 'agent', 'qc', 'admin');
    if(!access.policy(db,user).has('case_management'))return send(res,200,{available:false,total:null,pending:null,approved:null,resolved:null,scope:null});
    const where = user.role === 'agent' ? 'WHERE office_id=? AND agent_id=?' : 'WHERE office_id=?';
    const args = user.role === 'agent' ? [user.office.id,user.id] : [user.office.id];
    const metrics = db.prepare(`SELECT COUNT(*) AS total,
      SUM(CASE WHEN review_status='pending_review' THEN 1 ELSE 0 END) AS pending,
      SUM(CASE WHEN review_status='approved' THEN 1 ELSE 0 END) AS approved,
      SUM(CASE WHEN outcome='resolved' THEN 1 ELSE 0 END) AS resolved
      FROM cases ${where ? where + ' AND deleted_at IS NULL' : 'WHERE deleted_at IS NULL'}`).get(...args);
    return send(res, 200, {
      available:true,total: metrics.total || 0,
      pending: metrics.pending || 0,
      approved: metrics.approved || 0,
      resolved: metrics.resolved || 0,
      scope: user.role === 'agent' ? 'my_cases' : 'all_cases'
    });
  }
  if (p === '/api/auth/login' && req.method === 'POST') return readBody(req).then(data => {
    const email=clean(data.email,254).toLowerCase(),password=data.password;
    rateLoginNetwork(req);
    rateCheck(email);
    const selection=selectedOffice(req);
    const explicit=findOfficeByKey(db,data.officeKey);
    const explicitPlatform=validKey(data.officeKey)&&!!PLATFORM_OFFICE_KEY&&
      crypto.timingSafeEqual(Buffer.from(officeHash(data.officeKey)),Buffer.from(officeHash(PLATFORM_OFFICE_KEY)));
    const scope=selection?.scope||(explicitPlatform?'platform':explicit?'office':null);
    const officeId=selection?.office_id||explicit?.id||null;
    if(!scope)err(401,'Enter your Office Key before signing in');
    if(scope==='platform'){
      const account=db.prepare('SELECT * FROM platform_admins WHERE email=?').get(email);
      if(!account||typeof password!=='string'||password.length>128||!verifyPassword(password,account.password_hash))
        err(401,'Incorrect office or employee credentials');
      db.prepare('DELETE FROM platform_sessions WHERE expires_at<? OR last_active_at<?')
        .run(Date.now(),Date.now()-SESSION_IDLE_MS);
      const token=sessionToken();
      db.prepare('INSERT INTO platform_sessions(token_hash,admin_id,expires_at,last_active_at) VALUES(?,?,?,?)')
        .run(tokenHash(token),account.id,Date.now()+SESSION_AGE_MS,Date.now());
      loginAttempts.delete(email);
      const old=selectedOffice(req);
      if(old){
        const selectionCookie=String(req.headers.cookie||'').split(';').map(x=>x.trim())
          .find(x=>x.startsWith(OFFICE_COOKIE+'='));
        if(selectionCookie)db.prepare('DELETE FROM office_selections WHERE token_hash=?')
          .run(tokenHash(selectionCookie.slice(OFFICE_COOKIE.length+1)));
      }
      db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
        .run(account.id,'signed_in',null,now());
      return send(res,200,{user:{id:account.id,email:account.email,
        displayName:account.display_name,role:'platform_admin',office:null}},
        {'Set-Cookie':[setPlatformCookie(token),clearOfficeCookie(),clearCookie()]});
    }
    const office=db.prepare('SELECT * FROM offices WHERE id=? AND active=1').get(officeId);
    if(!office||!gumroad.entitlement(db,office.id))err(401,'Invalid or inactive office key or subscription');
    const auth=staffProfiles.authenticate(db,office.id,email,password,data.profileId,verifyPassword);
    if(auth.profiles){loginAttempts.delete(email);return send(res,200,{profileRequired:true,profiles:auth.profiles});}
    const found=auth.found;if(!found)err(401,'Incorrect office or employee credentials');
    loginAttempts.delete(email);
    db.prepare("DELETE FROM sessions WHERE expires_at<? OR (last_active_at<? AND user_id IN (SELECT u.id FROM users u JOIN offices o ON o.id=u.office_id LEFT JOIN crm_staff_policies w ON w.office_id=o.id WHERE COALESCE(w.legacy_sessions,0)=0))")
      .run(Date.now(),Date.now()-SESSION_IDLE_MS);
    const token=sessionToken(),legacySessions=Number(shiftPolicy.policy(db,office.id).legacy_sessions);
    const remember=data.rememberMe===true&&legacySessions===1&&(COOKIE_SECURE||(/^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host||'')&&req.socket.remoteAddress==='127.0.0.1'));
    const oldToken=parseCookie(req);if(oldToken&&/^[A-Za-z0-9_-]{43}$/.test(oldToken)){require('./crm-staff-shifts').closeSession(db,tokenHash(oldToken));db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(oldToken));}
    const issued=Date.now();db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at,last_active_at,remembered) VALUES(?,?,?,?,?)')
      .run(tokenHash(token),found.id,issued+(remember?REMEMBER_MS:legacySessions===1?EMPLOYEE_SESSION_MS:SESSION_AGE_MS),issued,Number(remember));
    audit(null,found.id,'signed_in','Employee began an office session');
    const selectedToken=String(req.headers.cookie||'').split(';').map(x=>x.trim())
      .find(x=>x.startsWith(OFFICE_COOKIE+'='));
    if(selectedToken)db.prepare('DELETE FROM office_selections WHERE token_hash=?')
      .run(tokenHash(selectedToken.slice(OFFICE_COOKIE.length+1)));
    return send(res,200,{user:publicUser({...found,officeName:office.name,officeSlug:office.slug,workflowTemplate:office.workflow_template,legacySessions,remembered:Number(remember)})},
      {'Set-Cookie':[setCookie(token,remember),clearOfficeCookie(),clearPlatformCookie()]});
  });
  if (p === '/api/auth/activity' && req.method === 'POST') {
    requireRole(user,'agent','qc','admin','platform_admin');
    return send(res,200,{ok:true});
  }
  if (p === '/api/auth/logout' && req.method === 'POST') {
    if (user?.role==='platform_admin'){
      db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
        .run(user.id,'signed_out',null,now());
    } else if(user) audit(null,user.id,'signed_out','Employee ended their session');
    const token=parseCookie(req),platform=platformCookie(req);
    if(token){require('./crm-staff-shifts').closeSession(db,tokenHash(token));db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(token));}
    if(platform)db.prepare('DELETE FROM platform_sessions WHERE token_hash=?').run(tokenHash(platform));
    return send(res,200,{ok:true},{'Set-Cookie':[clearCookie(),clearPlatformCookie(),clearOfficeCookie()]});
  }

  // Platform administration is separate from all office data permissions.
  if (p === '/api/platform/offices' && req.method === 'GET') {
    requireRole(user,'platform_admin');
    const offices=db.prepare(`SELECT o.id,o.name,o.slug,o.workflow_template AS workflowTemplate,
      o.routes_json AS routesJson,o.active,o.created_at AS createdAt,
      o.brand_tagline,o.brand_color,o.brand_logo_url,o.brand_welcome,
      (SELECT COUNT(*) FROM users u WHERE u.office_id=o.id) AS employees,
      (SELECT COUNT(*) FROM cases c WHERE c.office_id=o.id) AS cases
      FROM offices o ORDER BY o.id`).all().map(o=>({
      id:o.id,name:o.name,slug:o.slug,workflowTemplate:o.workflowTemplate,
      routes:JSON.parse(o.routesJson),active:!!o.active,branding:brandForRow(o),
      createdAt:o.createdAt,employees:o.employees,cases:o.cases
    }));
    return send(res,200,{offices});
  }
  if (p === '/api/platform/offices' && req.method === 'POST') {
    requireRole(user,'platform_admin');
    return readBody(req).then(data=>{
      const name=clean(data.name,80);
      const slug=name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,55);
      const adminName=employeeName(data.adminName);
      const adminEmail=clean(data.adminEmail,254).toLowerCase();
      const password=data.adminPassword;
      const routes=validateRoutes(data.routes||[]);
      if(name.length<3||!slug||!adminName||!validateEmail(adminEmail)||!validatePassword(password))
        err(400,'Enter an office name, initial administrator and valid email/password (12+ characters)');
      const key=generateKey(),timestamp=now();
      const brand=slug==='northstar-support'?BRAND_DEFAULTS.northstar:BRAND_DEFAULTS.generic;
      db.exec('BEGIN IMMEDIATE');
      try{
        const registration=data.registrationId?customers.requestForOffice(db,data.registrationId,adminEmail):null;
        const result=db.prepare(`INSERT INTO offices(
          name,slug,office_key_hash,workflow_template,routes_json,active,created_at,
          brand_tagline,brand_color,brand_logo_url,brand_welcome
        ) VALUES(?,?,?,'starter',?,1,?,?,?,?,?)`)
          .run(name,slug,officeHash(key),JSON.stringify(routes),timestamp,
            brand.tagline,brand.color,brand.logoUrl||'',brand.welcome);
        const officeId=Number(result.lastInsertRowid);
        modules.ensureOffice(db,officeId);
        if(registration){customers.assignPlan(db,officeId,registration.plan,'preview');customers.finishRequest(db,registration.id,officeId);}
        db.prepare(`INSERT INTO users(email,display_name,role,password_hash,created_at,theme_color,office_id)
          VALUES(?,?,?,?,?,?,?)`).run(adminEmail,adminName,'admin',hashPassword(password),timestamp,randomThemeColor(),officeId);
        db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
          .run(user.id,'office_created',officeId,timestamp);
        db.exec('COMMIT');
        return send(res,201,{office:{id:officeId,name,slug,workflowTemplate:'starter',active:true,routes,
          branding:{...brand}},officeKey:key});
      }catch(error){
        db.exec('ROLLBACK');
        if(error.code==='ERR_SQLITE_ERROR'||error.code==='23505')err(409,'Office slug or employee email already exists');
        throw error;
      }
    });
  }
  const officeAction=p.match(/^\/api\/platform\/offices\/(\d+)\/(key|routes|status|branding)$/);
  if(officeAction){
    requireRole(user,'platform_admin');
    const officeId=Number(officeAction[1]),action=officeAction[2];
    const office=db.prepare('SELECT * FROM offices WHERE id=?').get(officeId);
    if(!office)err(404,'Office not found');
    if(action==='key'&&req.method==='POST'){
      const key=generateKey();
      db.prepare('UPDATE offices SET office_key_hash=? WHERE id=?').run(officeHash(key),officeId);
      db.prepare('DELETE FROM office_selections WHERE office_id=?').run(officeId);
      db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
        .run(user.id,'office_key_rotated',officeId,now());
      return send(res,200,{officeId,officeKey:key});
    }
    if(action==='branding'&&req.method==='PATCH'){
      return readBody(req).then(data=>{
        const tagline=typeof data.tagline==='string'?data.tagline.trim():'';
        const color=typeof data.color==='string'?data.color.trim().toLowerCase():'';
        const welcome=typeof data.welcome==='string'?data.welcome.trim():'';
        if(tagline.length<2||tagline.length>70||
           !/^#[0-9a-f]{6}$/.test(color)||welcome.length<5||welcome.length>180)
          err(400,'Provide a tagline (2–70 characters), hex color, and welcome message (5–180 characters)');
        db.prepare('UPDATE offices SET brand_tagline=?,brand_color=?,brand_welcome=? WHERE id=?')
          .run(tagline,color,welcome,officeId);
        db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
          .run(user.id,'office_branding_updated',officeId,now());
        const updated=db.prepare('SELECT * FROM offices WHERE id=?').get(officeId);
        return send(res,200,{officeId,branding:brandForRow(updated)});
      });
    }
    if(action==='routes'&&req.method==='PATCH'){
      if(office.workflow_template!=='starter')err(400,'NeuTrauma workflows are managed in their dedicated application');
      return readBody(req).then(data=>{
        const routes=validateRoutes(data.routes);
        db.prepare('UPDATE offices SET routes_json=? WHERE id=?').run(JSON.stringify(routes),officeId);
        db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
          .run(user.id,'office_routes_updated',officeId,now());
        return send(res,200,{officeId,routes});
      });
    }
    if(action==='status'&&req.method==='PATCH'){
      return readBody(req).then(data=>{
        if(typeof data.active!=='boolean')err(400,'Active status must be a boolean');
        db.prepare('UPDATE offices SET active=? WHERE id=?').run(data.active?1:0,officeId);
        db.prepare('INSERT INTO platform_audit(admin_id,action,office_id,created_at) VALUES(?,?,?,?)')
          .run(user.id,data.active?'office_activated':'office_deactivated',officeId,now());
        return send(res,200,{officeId,active:data.active});
      });
    }
  }
  // Sound is an independent employee preference: the legacy display-settings
  // endpoint retains its exact payload and remains backward compatible.
  if (p === '/api/sound/preferences' && req.method === 'GET') {
    requireRole(user,'agent','qc','admin');
    const row=db.prepare('SELECT sound_enabled,sound_volume FROM users WHERE id=? AND office_id=?')
      .get(user.id,user.office.id);
    if(!row)err(404,'Employee account not found');
    return send(res,200,{preferences:{
      enabled:row.sound_enabled===1,volume:row.sound_volume
    }});
  }
  if (p === '/api/sound/preferences' && req.method === 'PATCH') {
    requireRole(user,'agent','qc','admin');
    return readBody(req).then(data=>{
      if(!data||typeof data!=='object'||Array.isArray(data)||
        Object.keys(data).length!==2||
        typeof data.enabled!=='boolean'||!Number.isInteger(data.volume)||
        data.volume<0||data.volume>100)
        err(400,'Choose a sound setting and volume from 0 to 100');
      const row=db.prepare('SELECT sound_enabled,sound_volume FROM users WHERE id=? AND office_id=?')
        .get(user.id,user.office.id);
      if(!row)err(404,'Employee account not found');
      db.prepare('UPDATE users SET sound_enabled=?,sound_volume=? WHERE id=? AND office_id=?')
        .run(data.enabled?1:0,data.volume,user.id,user.office.id);
      return send(res,200,{preferences:{enabled:data.enabled,volume:data.volume}});
    });
  }
  if (p === '/api/preferences' && req.method === 'GET') {
    requireRole(user,'agent','qc','admin');
    return send(res,200,{preferences:user.preferences});
  }
  if (p === '/api/preferences' && req.method === 'PATCH') {
    requireRole(user,'agent','qc','admin');
    return readBody(req).then(data => {
      if(!data || typeof data!=='object' || Array.isArray(data))err(400,'Invalid settings');
      const keys=['color','mode','density','textSize','reduceMotion'];
      if(Object.keys(data).length!==keys.length ||
         !keys.every(key=>Object.hasOwn(data,key)) ||
         !THEME_COLOR_SET.has(data.color) ||
         !THEME_MODES.has(data.mode) ||
         !UI_DENSITIES.has(data.density) ||
         !TEXT_SIZES.has(data.textSize) ||
         typeof data.reduceMotion!=='boolean') {
        err(400,'Invalid theme or display settings');
      }
      const previous=user.preferences;
      const updated={color:data.color,mode:data.mode,density:data.density,textSize:data.textSize,reduceMotion:data.reduceMotion};
      db.prepare(`UPDATE users SET theme_color=?, theme_mode=?, ui_density=?, text_size=?, reduce_motion=? WHERE id=?`)
        .run(updated.color,updated.mode,updated.density,updated.textSize,updated.reduceMotion?1:0,user.id);
      if(JSON.stringify(previous)!==JSON.stringify(updated))
        audit(null,user.id,'display_preferences_updated','Updated personal theme/display settings');
      return send(res,200,{preferences:updated});
    });
  }
  if (p === '/api/users' && req.method === 'GET') {
    requireRole(user, 'admin');
    return send(res,200,{users:db.prepare(
      'SELECT u.id,u.email,COALESCE(p.login_email,u.email) AS loginEmail,p.enabled AS sharedEnabled,u.display_name AS displayName,u.role,u.theme_color AS themeColor,u.created_at FROM users u LEFT JOIN staff_login_profiles p ON p.user_id=u.id AND p.office_id=u.office_id WHERE u.office_id=? ORDER BY u.id')
      .all(user.office.id)});
  }
  if (p === '/api/users' && req.method === 'POST') {
    requireRole(user, 'admin');
    return readBody(req).then(data => {
      const email = clean(data.email, 254).toLowerCase();
      const password = data.password;
      const role = data.role;
      const displayName = employeeName(data.displayName);
      if (!validateEmail(email) || !validatePassword(password) || !ROLES.has(role) || !displayName) {
        err(400, 'Enter an employee name, valid email, role, and password of at least 12 characters');
      }
      try {
        const created=staffProfiles.create(db,{office:user.office.id,actor:user.id,email,name:displayName,password,role,shared:data.sharedLogin===true,hashPassword,verifyPassword,color:randomThemeColor(),stamp:now(),requireSeat:()=>modules.requireSeat(db,user.office.id)});audit(null,user.id,'staff_created',`Account #${created.id} · role=${role} · shared login=${created.sharedLogin}`);return send(res,201,{user:created});
      }
      catch (e) { if (e.code === 'ERR_SQLITE_ERROR'||e.code==='23505') err(409, 'Account already exists'); throw e; }
    });
  }
  const profileMatch=p.match(/^\/api\/users\/(\d+)\/shared-login$/);if(profileMatch&&req.method==='PATCH'){requireRole(user,'admin');return readBody(req).then(data=>{if(typeof data.enabled!=='boolean')err(400,'Choose enabled or disabled');const id=Number(profileMatch[1]),office=user.office.id;db.exec('BEGIN IMMEDIATE');try{const result=db.prepare('UPDATE staff_login_profiles SET enabled=? WHERE user_id=? AND office_id=?').run(Number(data.enabled),id,office);if(!result.changes)err(404,'Shared profile not found');if(!data.enabled)db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}audit(null,user.id,'staff_shared_login_status',`Account #${id} · enabled=${data.enabled}`);return send(res,200,{ok:true});});}
  const employeeMatch = p.match(/^\/api\/users\/(\d+)$/);
  if (employeeMatch && req.method === 'PATCH') {
    requireRole(user, 'admin');
    return readBody(req).then(data => {
      const displayName = employeeName(data.displayName);
      if (!displayName) err(400, 'Enter a valid employee name (2–80 characters)');
      const targetId = Number(employeeMatch[1]);
      const result = db.prepare('UPDATE users SET display_name=? WHERE id=? AND office_id=?').run(displayName,targetId,user.office.id);
      if (!result.changes) err(404, 'Employee not found');
      audit(null,user.id,'staff_name_updated',`Updated display name on account #${targetId}`);
      return send(res, 200, { user: { id: targetId, displayName } });
    });
  }
  if(p==='/api/qc/coaching'||p.startsWith('/api/qc/coaching/'))return require('./coaching').route({p,req,res,user,db,url,send,readBody,audit});
  if(p==='/api/qc/scorecard')return quality.route({req,res,user,db,send,readBody,audit});
  if (p === '/api/qc/work-later' && req.method === 'GET') {
    requireRole(user, 'qc', 'admin');
    const rows = db.prepare(`
      SELECT c.case_id FROM qc_saved_cases s JOIN cases c ON c.id=s.case_id
      WHERE s.reviewer_id=? AND c.office_id=? AND c.deleted_at IS NULL ORDER BY s.created_at DESC
    `).all(user.id,user.office.id);
    return send(res, 200, { caseIds: rows.map(row => row.case_id), total: rows.length });
  }
  if (p === '/api/qc/work-later' && req.method === 'POST') {
    requireRole(user, 'qc', 'admin');
    return readBody(req).then(data => {
      const id = typeof data.caseId === 'string' ? data.caseId : '';
      const found = db.prepare('SELECT id FROM cases WHERE case_id=? AND office_id=? AND deleted_at IS NULL').get(id,user.office.id);
      if (!found) err(404, 'Case not found');
      const inserted=db.prepare('INSERT OR IGNORE INTO qc_saved_cases(reviewer_id,case_id,created_at) VALUES(?,?,?)').run(user.id, found.id, now());
      if(inserted.changes) audit(found.id,user.id,'work_later_saved','Saved case to personal work folder');
      return send(res, 200, { ok: true, caseId: id, saved: true });
    });
  }
  const savedMatch = p.match(/^\/api\/qc\/work-later\/(CR-\d{8}-\d{6,})$/);
  if (savedMatch && req.method === 'DELETE') {
    requireRole(user, 'qc', 'admin');
    const found=db.prepare('SELECT id FROM cases WHERE case_id=? AND office_id=?').get(savedMatch[1],user.office.id);
    if(found) {
      const result=db.prepare('DELETE FROM qc_saved_cases WHERE reviewer_id=? AND case_id=?').run(user.id,found.id);
      if(result.changes) audit(found.id,user.id,'work_later_removed','Removed from personal work folder');
    }
    return send(res, 200, { ok: true, caseId: savedMatch[1], saved: false });
  }
  if (p === '/api/cases' && req.method === 'POST') {
    requireRole(user, 'agent', 'admin');
    requireNeutrauma(user);
    return readBody(req).then(data => {
      const department = clean(data.department, 60);
      const inquiry = clean(data.inquiry, 150);
      const route = clean(data.route, 100);
      const note = clean(data.note, 4000);
      const outcome = data.outcome;
      const events = data.events;
      const requestId = clean(data.requestId, 64);
      const callPhone = normalizeCallPhone(data.callPhone);
      if (!callPhone) err(400, 'Enter a valid call phone number before submitting a case');
      const rawStarted = data.callStartedAt;
      const callStartedAt = typeof rawStarted === 'string' && rawStarted.length <= 40 && !Number.isNaN(Date.parse(rawStarted))
        ? new Date(rawStarted).toISOString()
        : now();
      if (requestId && !/^[a-f0-9-]{36}$/i.test(requestId)) err(400, 'Invalid submission request ID');
      if (!department || !inquiry || !route || note.length < 15 || !OUTCOMES.has(outcome) || !Array.isArray(events) || events.length > 50 || !events.every(x => typeof x === 'string' && x.length <= 250)) err(400, 'Invalid case data');
      const created = now();
      if (requestId) {
        const existing = db.prepare('SELECT case_id FROM cases WHERE request_id=? AND agent_id=? AND office_id=?').get(requestId,user.id,user.office.id);
        if (existing) return send(res, 200, user.role==='agent' ? { saved:true, duplicate:true } : { caseId: existing.case_id, reviewStatus:'pending_review', duplicate:true });
      }
      // SQLite autoincrement ID guarantees uniqueness across concurrent requests.
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db.prepare('INSERT INTO cases(agent_id,request_id,department,inquiry,route,outcome,note,events_json,call_phone,call_started_at,created_at,office_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(user.id,requestId||null,department,inquiry,route,outcome,note,JSON.stringify(events),callPhone,callStartedAt,created,user.office.id);
        const id = Number(result.lastInsertRowid);
        const caseId = `CR-${created.slice(0, 10).replaceAll('-', '')}-${String(id).padStart(6, '0')}`;
        db.prepare('UPDATE cases SET case_id=? WHERE id=?').run(caseId, id);
        audit(id, user.id, 'case_created', `outcome=${outcome}`);
        db.exec('COMMIT');
        return send(res, 201, user.role==='agent' ? { saved:true, createdAt:created } : { caseId, reviewStatus:'pending_review', createdAt: created });
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    });
  }
  if (p === '/api/cases' && req.method === 'GET') {
    requireRole(user, 'qc', 'admin');
    return send(res, 200, listQuery(url, user));
  }
  const match = p.match(/^\/api\/cases\/(CR-\d{8}-\d{6,})$/);
  if (match && req.method === 'GET') {
    requireRole(user, 'qc', 'admin');
    const row = db.prepare('SELECT c.*, u.email AS agent_email, u.display_name AS agent_name FROM cases c JOIN users u ON u.id=c.agent_id WHERE c.case_id=? AND c.office_id=?').get(match[1],user.office.id);
    if (!row || (row.deleted_at && user.role !== 'admin')) err(404, 'Case not found');
    // Case detail records, including IDs, are QC/Admin-only.
    const reviews = db.prepare('SELECT r.id,r.decision,r.criteria_json,r.score,r.feedback,r.created_at,u.email AS reviewer FROM reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.case_id=? AND r.office_id=? ORDER BY r.id DESC').all(row.id,user.office.id).map(x => ({ ...x, criteria: JSON.parse(x.criteria_json), criteria_json: undefined, scorecard:quality.snapshot(db,user.office.id,x.id) }));
    const history = db.prepare('SELECT a.action,a.details,a.created_at,u.email AS actor FROM audit_events a JOIN users u ON u.id=a.actor_id WHERE a.case_id=? AND a.office_id=? ORDER BY a.id ASC').all(row.id,user.office.id);
    return send(res, 200, { case: mapCase(row), reviews, history, ...(modules.hasForUser(db,user,'quality_control')?{scorecard:quality.read(db,user.office.id)}:{}) });
  }
  const caseAction = p.match(/^\/api\/cases\/(CR-\d{8}-\d{6,})\/(export|restore)$/);
  if (caseAction && req.method === 'GET' && caseAction[2] === 'export') {
    requireRole(user, 'qc', 'admin');
    const row = db.prepare('SELECT c.*, u.email AS agent_email, u.display_name AS agent_name FROM cases c JOIN users u ON u.id=c.agent_id WHERE c.case_id=? AND c.office_id=? AND c.deleted_at IS NULL').get(caseAction[1],user.office.id);
    if (!row) err(404, 'Case not found');
    const caseData = mapCase(row);
    const reviews = db.prepare('SELECT r.*, u.email AS reviewer_email FROM reviews r JOIN users u ON u.id=r.reviewer_id WHERE case_id=? AND r.office_id=? ORDER BY r.id DESC').all(row.id,user.office.id);
    const info = [
      ['Field','Value'], ['Case ID',caseData.caseId], ['Agent',caseData.agentName || caseData.agent],
      ['Agent email',caseData.agent], ['Caller number',caseData.callPhone || 'Not captured'],
      ['Call started',caseData.callStartedAt || 'Not captured'], ['Created',caseData.createdAt],
      ['Department',caseData.department], ['Inquiry',caseData.inquiry], ['Route',caseData.route],
      ['Outcome',caseData.outcome], ['QC status',caseData.reviewStatus], ['Documentation',caseData.note]
    ];
    const sheets = [
      { name:'Case details', rows:info },
      { name:'Workflow actions', rows:[['Step','Confirmed action'], ...caseData.events.map((event, i) => [i+1,event])] },
      { name:'QC reviews', rows:[['Reviewed at','Reviewer','Decision','Score','Feedback'],...reviews.map(review=>[review.created_at,review.reviewer_email,review.decision,review.score,review.feedback])] }
    ];
    audit(row.id,user.id,'case_exported','Exported Excel workbook');
    return sendXlsx(res, 'Cricket-' + caseData.caseId + '.xlsx', sheets);
  }
  if (p === '/api/qc/export' && req.method === 'GET') {
    requireRole(user, 'qc', 'admin');
    const opts = new URL(url);
    opts.searchParams.set('limit','1000');
    opts.searchParams.set('offset','0');
    if (opts.searchParams.get('deleted') === '1') err(400,'Removed cases cannot be exported');
    const result = listQuery(opts,user,1000);
    const head = ['Case ID','Agent name','Agent email','Caller phone','Call started','Department','Inquiry','Route','Outcome','Review status','Created','Documentation','Workflow events'];
    const rows = result.cases.map(item=>[item.caseId,item.agentName || '',item.agent,item.callPhone || '',item.callStartedAt || '',item.department,item.inquiry,item.route,item.outcome,item.reviewStatus,item.createdAt,item.note,item.events.join(' | ')]);
    audit(null,user.id,'cases_exported','Exported '+rows.length+' case(s)');
    return sendXlsx(res,'Cricket-QC-cases-'+new Date().toISOString().slice(0,10)+'.xlsx',[{name:'QC cases',rows:[head,...rows]}]);
  }
  if (caseAction && caseAction[2] === 'restore' && req.method === 'POST') {
    requireRole(user, 'admin');
    const found=db.prepare('SELECT id FROM cases WHERE case_id=? AND office_id=? AND deleted_at IS NOT NULL').get(caseAction[1],user.office.id);
    if (!found) err(404,'Removed case not found');
    db.prepare('UPDATE cases SET deleted_at=NULL, deleted_by=NULL WHERE id=? AND office_id=?').run(found.id,user.office.id);
    audit(found.id,user.id,'case_restored','Restored to QC queue');
    return send(res, 200, {ok:true,caseId:caseAction[1]});
  }
  const caseDelete = p.match(/^\/api\/cases\/(CR-\d{8}-\d{6,})$/);
  if (caseDelete && req.method === 'DELETE') {
    requireRole(user,'qc','admin');
    return readBody(req).then(data=>{
      if (data.confirmCaseId !== caseDelete[1]) err(400,'Type the exact Case ID to confirm removal');
      const found=db.prepare('SELECT id FROM cases WHERE case_id=? AND office_id=? AND deleted_at IS NULL').get(caseDelete[1],user.office.id);
      if (!found) err(404,'Case not found');
      db.exec('BEGIN IMMEDIATE');
      try{
        db.prepare('UPDATE cases SET deleted_at=?,deleted_by=? WHERE id=? AND office_id=?').run(now(),user.id,found.id,user.office.id);
        audit(found.id,user.id,'case_removed','Soft-deleted from active QC queue');
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      return send(res,200,{ok:true,caseId:caseDelete[1],removed:true});
    });
  }

  const reviewMatch = p.match(/^\/api\/cases\/(CR-\d{8}-\d{6,})\/reviews$/);
  if (reviewMatch && req.method === 'POST') {
    requireRole(user, 'qc', 'admin');
    return readBody(req).then(data => {
      if(!data||typeof data!=='object'||Array.isArray(data))err(400,'Invalid review');
      const decision=data.decision,criteria=data.criteria,feedback=clean(data.feedback,2000),created=now();
      if(!REVIEWS.has(decision))err(400,'Invalid review decision');
      if(decision!=='approved'&&feedback.length<5)err(400,'Feedback is required for coaching or flagged reviews');
      let score;
      db.exec('BEGIN IMMEDIATE');
      try{
        const found=db.prepare('SELECT id FROM cases WHERE case_id=? AND office_id=? AND deleted_at IS NULL').get(reviewMatch[1],user.office.id);
        if(!found)err(404,'Case not found');
        const evaluated=quality.evaluate(db,user.office.id,data);score=evaluated.result.score;
        const inserted=db.prepare('INSERT INTO reviews(case_id,reviewer_id,decision,criteria_json,score,feedback,created_at,office_id) VALUES(?,?,?,?,?,?,?,?)')
          .run(found.id,user.id,decision,JSON.stringify(criteria),score,feedback,created,user.office.id);
        quality.retain(db,user.office.id,Number(inserted.lastInsertRowid),evaluated.card,evaluated.result);
        db.prepare('UPDATE cases SET review_status=? WHERE id=? AND office_id=?').run(decision,found.id,user.office.id);
        audit(found.id, user.id, 'review_submitted', `decision=${decision};score=${score}`);
        // Inform the original agent privately, in the same office only.
        const owner=db.prepare('SELECT agent_id FROM cases WHERE id=? AND office_id=?')
          .get(found.id,user.office.id);
        if(owner)opsNotify(db,user.office.id,owner.agent_id,'qc',
          'QC review: '+decision,feedback||('Review scored '+score+'%'),
          'index.html','qc-review:'+found.id+':'+created);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      return send(res, 201, { ok: true, decision, score, createdAt: created });
    });
  }
  err(404, 'API endpoint not found');
}

/* Authenticated workspace files are protected on the server.
   Frontend role cards are only visual hints; this is the access boundary. */
const {decorate:decorateLoading}=require('../landing/loading');
const PUBLIC_FILES = new Set(['/cricket-design.css','/cricket-interface.css','/cricket-interface.js','/cricket-motion.css','/cricket-motion.js','/landing/loading.css','/landing/loading.js','/login.html','/login.js','/login.css','/workspace.css','/fluent.css',
  '/office.html','/office.js','/office.css','/assets/neutrauma-logo.webp',
  '/assets/cricket-support.webp','/client.html','/client.js','/customer.css','/register.html','/activate.html','/register.js','/legal.html','/terms.html','/privacy.html','/refund.html','/cookies.html','/accessibility.html','/business.html','/trust.css','/privacy-ui.css','/privacy-request.html','/privacy-request.js','/support.html']);
const PAGE_ROLES = new Map([
  ...['forms.html','forms.js','forms.css','forms-logic.js'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['docs.html','docs.js','docs.css','docs-format.js'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['knowledge.html','knowledge.js','knowledge.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['automate.html','automate.js','automate.css'].map(x=>['/'+x,['admin']]),
  ...['onboarding.html','onboarding.js'].map(x=>['/'+x,['admin']]),
  ...['organization-studio.html','organization-studio.js','organization-studio.css'].map(x=>['/'+x,['admin']]),
  ...['spotlight.html','notifications.html','workspace-tools.js','workspace-tools.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['workspace.html','workspace-home.js','workspace-home.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['coaching.html','coaching.js','coaching.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['diagnostics.html','diagnostics.js','diagnostics.css'].map(x=>['/'+x,['platform_admin']]),
  ...['identity.html','identity.js','identity.css'].map(x=>['/'+x,['agent','qc','admin','platform_admin']]),
  ...['communities.html','communities.js','communities.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['calendar.html','calendar.js','calendar.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['todo.html','todo.js','todo.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['cloud.html','cloud.js','cloud.css'].map(x=>['/'+x,['agent','qc','admin']]),
  ...['lists.html','lists.js','lists.css','lists-engine.js','lists-import.js','lists-analysis.js'].map(x=>['/'+x,['agent','qc','admin']]),
  ['/billing-admin.html',['platform_admin']],['/billing-admin.js',['platform_admin']],['/billing.html',['admin']],['/billing.js',['admin']],
  ['/privacy-admin.html',['platform_admin']],['/privacy-admin.js',['platform_admin']],
  ['/customer-admin.html',['platform_admin']],['/customer-admin.js',['platform_admin']],['/client-access.html',['admin']],['/client-access.js',['admin']],
  ['/integrations.html',['admin','platform_admin']],['/integrations.js',['admin','platform_admin']],['/integrations.css',['admin','platform_admin']],
  ['/platform.html',['platform_admin']],['/platform.js',['platform_admin']],['/platform-subscriptions.js',['platform_admin']],['/platform.css',['platform_admin']],
  ['/subscription.html',['admin']],['/subscription.js',['admin']],['/subscription.css',['admin']],
  ['/connect.html',['agent','qc','admin']],['/connect.js',['agent','qc','admin']],['/connect.css',['agent','qc','admin']],
  ['/connect-alerts.js',['agent','qc','admin']],['/connect-alerts.css',['agent','qc','admin']],
  ['/office-workflow.html',['agent','admin']],['/office-workflow.js',['agent','admin']],['/office-workflow.css',['agent','admin']],
  ['/inbound.html', ['agent', 'admin']],
  ['/inbound.css', ['agent', 'admin']],
  ['/inbound.js', ['agent', 'admin']],
  ['/qc-bridge.js', ['agent', 'admin']],
  ['/outbound.html', ['agent', 'admin']],
  ['/cases.html', ['admin']],
  ['/cases.js', ['admin']],
  ['/qc-insights.js', ['qc', 'admin']],
  ['/quality-scorecard.js',['qc','admin']],
  ['/quality-studio.js',['qc','admin']],
  ['/quality-studio.css',['qc','admin']],
  ['/qc.html', ['qc', 'admin']],
  ['/qc.js', ['qc', 'admin']],
  ['/staff.html', ['admin']],
  ['/staff.js', ['admin']],
  ['/operations.html', ['admin']],
  ['/operations.js', ['admin']],
  ['/operations.css', ['admin']],
  ['/shift-operations.js', ['admin']],
  ['/shift-operations.css', ['admin']],
  ['/workspace-personal.js', ['agent','qc','admin']],
  ['/workspace-personal.css', ['agent','qc','admin']],
  ['/shift-tracker.html',['agent','admin']],['/shift-tracker.js',['agent','admin']],
  ['/call-assist.js',['agent','admin']],['/call-safety.js',['agent','admin']],
  ['/call-operations.html',['admin']],['/call-operations.js',['admin']],
  ['/flow.html',['agent','admin']],['/flow.js',['agent','admin']],['/flow.css',['agent','admin']],
  ['/crm.html', ['agent','admin']],
  ['/crm.js', ['agent','admin']],
  ['/crm-import.js', ['agent','admin']],
  ['/crm.css', ['agent','admin']],
  ['/analytics.html', ['agent', 'qc', 'admin']],
  ['/analytics.js', ['agent', 'qc', 'admin']],
  ['/analytics.css', ['agent', 'qc', 'admin']],
  ['/analytics-insights.js', ['agent','qc','admin']],
  ['/analytics-insights.css', ['agent','qc','admin']],
  ['/workflow-builder.html', ['admin']],
  ['/workflow-runner.html', ['agent','admin']],
  ['/team-hub.html', ['agent','qc','admin']],
  ['/teams.js',['agent','qc','admin']],
  ['/teams.css',['agent','qc','admin']],
  ['/workforce.html', ['agent','qc','admin']],
  ['/ops-pages.js', ['agent','qc','admin']],
  ['/ops-pages.css', ['agent','qc','admin']],
  ['/universal-tools.js', ['agent','qc','admin']],
  ['/sound-engine.js', ['agent','qc','admin']],
  ['/captions.js', ['agent','admin']],
  ['/captions.css', ['agent','admin']],
  ['/universal-tools.css', ['agent','qc','admin']]
]);

// Compatibility gate for existing Electron clients; not device attestation. Existing auth, roles and office permissions still apply.
function isCricketDesktop(req){return /\bElectron\/\d/i.test(String(req.headers['user-agent']||''));}
function desktopCallingRoute(p,method){return (p==='/api/crm/operations/presence'&&method==='POST')||(p==='/api/crm/flow'||p.startsWith('/api/crm/flow/leads/'))||(p.startsWith('/api/crm/quo/')&&!/^\/api\/crm\/quo\/(?:status|settings(?:\/test)?|webhooks(?:\/test)?|pool\/(?:settings|discover))$/.test(p))||(method!=='GET'&&/^\/api\/crm\/leads\/[a-f0-9-]+\/activity$/i.test(p));}
function denyWorkspaceAccess(req, res, decoded) {
  if (PUBLIC_FILES.has(decoded)) return false;
  const user = currentUser(req)||currentPlatform(req);
  const isPage = decoded.endsWith('.html');
  if (!user) {
    if (isPage) {
      const next = encodeURIComponent(decoded.slice(1));
      res.writeHead(302, { Location: '/login.html?next=' + next, 'Cache-Control': 'no-store' });
      res.end();
    } else send(res, 401, { error: 'Sign in required' });
    return true;
  }
  if(!isCricketDesktop(req)&&['/flow.html','/flow.js'].includes(decoded)){if(isPage){res.writeHead(302,{Location:'/crm.html?launch=1','Cache-Control':'no-store'});res.end();}else send(res,403,{error:'Cricket Desktop required'});return true;}
  const roles = PAGE_ROLES.get(decoded);
  if (['/inbound.html','/inbound.js','/inbound.css','/qc-bridge.js','/outbound.html'].includes(decoded) &&
      user.office?.workflowTemplate!=='neutrauma') {
    if(isPage){res.writeHead(302,{Location:'/office-workflow.html','Cache-Control':'no-store'});res.end();}
    else send(res,403,{error:'This office does not use NeuTrauma workflows'});
    return true;
  }
  if (['/office-workflow.html','/office-workflow.js'].includes(decoded) &&
      user.office?.workflowTemplate!=='starter') {
    if(isPage){res.writeHead(302,{Location:'/index.html','Cache-Control':'no-store'});res.end();}
    else send(res,403,{error:'Not a starter-workflow office'});
    return true;
  }
  if (roles && !roles.includes(user.role)) {
    if (isPage) {
      res.writeHead(403, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') res.end();
      else {
        const platformPage=decoded==='/platform.html';
        const subscriptionPage=decoded==='/subscription.html';
        const title=platformPage?'Platform Administrator account required':
          subscriptionPage?'Office Administrator account required':'This workspace is restricted';
        const detail=platformPage?
          'You are signed in to a regular office account. To manage all clients and their module subscriptions, switch accounts using your separate Platform Office Key and Platform Administrator credentials.':
          subscriptionPage?
          'Only an Office Administrator can view their company\'s enabled modules and staff-seat allocation. Platform Administrators manage those settings from the Platform Console.':
          'Your account does not have the required role for this division.';
        const link=platformPage?'/office.html':subscriptionPage&&user.role==='platform_admin'?'/platform.html':'/index.html';
        const linkText=platformPage?'Switch to Platform Administrator login':
          subscriptionPage&&user.role==='platform_admin'?'Open Platform Console':'Return to dashboard';
        res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Access restricted · Cricket</title><body style="font:16px/1.6 system-ui;padding:10vh 8vw;background:#f7f9fc;color:#14223d;max-width:760px"><p style="color:#2563eb;font-weight:700">CRICKET · ACCESS CONTROL</p><h1>'+title+'</h1><p>'+detail+'</p><p><a style="color:#1762a0;font-weight:700" href="'+link+'">'+linkText+'</a></p></body></html>');
      }
    } else send(res, 403, { error: 'Insufficient permission' });
    return true;
  }
  // Hiding a nav link is not an authorization boundary: protect HTML and
  // per-module browser scripts on the server as well.
  const assetModule=modules.moduleForAsset(decoded);
  if(assetModule && user.office?.id && !modules.hasForUser(db,user,assetModule)){
    if(isPage){
      res.writeHead(403,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      if(req.method==='HEAD')res.end();
      else res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Module unavailable · Cricket</title><body style="font:16px system-ui;padding:10vh 8vw"><h1>Module not enabled</h1><p>Ask your office administrator about access to this Cricket module.</p><a href="/index.html">Return to your dashboard</a></body></html>');
    }else send(res,403,{error:'Module not enabled for this office'});
    return true;
  }
  return false;
}

function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch (_) { return send(res, 400, { error: 'Invalid path' }); }
  if (decoded === '/') decoded = '/index.html';
  if (decoded.includes('\\') || decoded.includes('\0') || decoded !== path.posix.normalize(decoded) || decoded.split('/').includes('..')) return send(res, 403, { error: 'Forbidden' });
  if (!isBrowserAsset(decoded)) return send(res,404,{error:'Not found'});
  const filename = path.resolve(ROOT, '.' + decoded);
  if (!filename.startsWith(ROOT + path.sep) || filename.startsWith(path.join(ROOT, 'server') + path.sep) || filename.startsWith(path.join(ROOT, 'tests') + path.sep) || filename.startsWith(path.join(ROOT, 'data') + path.sep) || filename.startsWith(path.join(ROOT, 'node_modules') + path.sep) || filename.startsWith(path.join(ROOT, 'deploy') + path.sep) || path.basename(filename).startsWith('.')) return send(res, 404, { error: 'Not found' });
  const type = FILE_TYPES[path.extname(filename)];
  if (!type) return send(res, 404, { error: 'Not found' });
  if (denyWorkspaceAccess(req, res, decoded)) return;
  fs.readFile(filename, (error, content) => {
    if (error) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', 'Referrer-Policy':'no-referrer','Content-Security-Policy': "default-src 'self'; img-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; connect-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
    res.end(req.method === 'HEAD' ? undefined : (type.startsWith('text/html')&&/^\/(?:landing\/)?[a-z0-9-]+\.html$/i.test(decoded)?(decoded.startsWith('/landing/')?decorateLoading(content.toString('utf8'),'/landing/'):decorateInterface(decorateLoading(content.toString('utf8'),'/landing/'))):content));
  });
}

const initialCount = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
if (!initialCount) {
  const email = String(process.env.CRICKET_ADMIN_EMAIL || '').trim().toLowerCase();
  const password = process.env.CRICKET_ADMIN_PASSWORD;
  const adminName = employeeName(process.env.CRICKET_ADMIN_NAME) || 'Administrator';
  if (!validateEmail(email) || !validatePassword(password)) throw Error('First run requires CRICKET_ADMIN_EMAIL and CRICKET_ADMIN_PASSWORD (12+ characters). See README.md.');
  db.prepare('INSERT INTO users(email,display_name,role,password_hash,created_at,theme_color,office_id) VALUES(?,?,?,?,?,?,?)')
    .run(email,adminName,'admin',hashPassword(password),now(),randomThemeColor(),NEUTRAUMA_OFFICE.id);
  process.stdout.write('Cricket QC administrator initialized.\n');
}

const platformConfig=[
  process.env.CRICKET_PLATFORM_ADMIN_EMAIL,
  process.env.CRICKET_PLATFORM_ADMIN_PASSWORD,
  process.env.CRICKET_PLATFORM_OFFICE_KEY
];
if(platformConfig.some(Boolean)){
  if(!platformConfig.every(Boolean) ||
    !validateEmail(String(platformConfig[0]).toLowerCase()) ||
    !validatePassword(platformConfig[1]) || !validKey(platformConfig[2]))
    throw Error('Provide CRICKET_PLATFORM_ADMIN_EMAIL, CRICKET_PLATFORM_ADMIN_PASSWORD (12+), and CRICKET_PLATFORM_OFFICE_KEY (16+) together.');
  const platformEmail=platformConfig[0].trim().toLowerCase();
  if(!db.prepare('SELECT id FROM platform_admins WHERE email=?').get(platformEmail)){
    db.prepare('INSERT INTO platform_admins(email,display_name,password_hash,created_at) VALUES(?,?,?,?)')
      .run(platformEmail,'Cricket Platform Administrator',hashPassword(platformConfig[1]),now());
    process.stdout.write('Cricket platform administrator initialized.\n');
  }
}
if(POSTGRES)db.exec('COMMIT');
// Opt-in, development-only client fixture. No shared or hardcoded login secrets.
// The key and temporary password are generated randomly and shown ONCE at creation.
if(process.env.CRICKET_SEED_DEMO_OFFICE==='1'){
  if(SECURE)throw Error('CRICKET_SEED_DEMO_OFFICE cannot run in production');
  if(!db.prepare("SELECT id FROM offices WHERE slug='northstar-support'").get()){
    const key=generateKey(),password=crypto.randomBytes(24).toString('base64url');
    const brand=BRAND_DEFAULTS.northstar,created=now();
    const routes=validateRoutes(DEMO_ROUTES);
    db.exec('BEGIN IMMEDIATE');
    try{
      const office=db.prepare(`INSERT INTO offices(
        name,slug,office_key_hash,workflow_template,routes_json,active,created_at,
        brand_tagline,brand_color,brand_logo_url,brand_welcome
      ) VALUES(?,?,?,'starter',?,1,?,?,?,?,?)`)
        .run('Northstar Support','northstar-support',officeHash(key),JSON.stringify(routes),created,
          brand.tagline,brand.color,brand.logoUrl||'',brand.welcome);
      modules.ensureOffice(db,Number(office.lastInsertRowid));
      db.prepare(`INSERT INTO users(email,display_name,role,password_hash,created_at,theme_color,office_id)
        VALUES(?,?,?,?,?,?,?)`)
        .run('northstar-demo@cricket.example.test','Northstar Demo Admin','admin',
          hashPassword(password),created,randomThemeColor(),Number(office.lastInsertRowid));
      db.exec('COMMIT');
      process.stdout.write(
        '\\nNORTHSTAR DEMO OFFICE (SAVE THESE ONE-TIME CREDENTIALS)\\n'+
        'Office Key: '+key+'\\n'+
        'Email: northstar-demo@cricket.example.test\\n'+
        'Password: '+password+'\\n\\n'
      );
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
}
const runtime=createRuntime({probeTtlMs:15000,probe:()=>db.prepare('SELECT 1 AS ok').get()?.ok===1,databaseStats:()=>db.diagnostics?.()||{engine:'sqlite',adapter:'local_sync'}});
let activeHandlers=0,serverClosed=false,shutdownTimer=null,finishedShutdown=false;
const requestHandler = async (req, res) => {
  applyResponseSafety(res,SECURE);
  const requestId=crypto.randomUUID();res.setHeader('X-Request-ID',requestId);runtime.observe(res);
  if(runtime.isDraining()){res.setHeader('Connection','close');return send(res,503,{error:'Service restarting; reconnect shortly',requestId});}
  activeHandlers++;
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const webhookPath=url.pathname.match(/^\/api\/webhooks\/quo\/([a-f0-9]{48})$/);
    if(webhookPath)await quoHooks.receive({req,res,db,send,callback:webhookPath[1]});
    else if (url.pathname.startsWith('/api/')) await processAPI(req, res, url);
    else serveStatic(req, res, url.pathname);
  } catch (error) {
    const capacityUnavailable=error.code==='53000';
    const status=capacityUnavailable?503:Number.isInteger(error.status)&&error.status>=400&&error.status<=599?error.status:500;
    const dialFailure=/^\/api\/crm\/quo(?:\/|$)/.test(req.url||'')?require('./crm-dial-diagnostics').fromError(error):null;
    if (!res.headersSent && !res.destroyed) send(res,status,{error:capacityUnavailable?'Cricket database capacity is temporarily unavailable. Please try again later.':status<500?error.message:'Internal server error',requestId,...(dialFailure?{dialDiagnostic:dialFailure}:{})});
    else if(!res.writableEnded&&!res.destroyed)res.destroy();
    if(status>=500)console.error(JSON.stringify({event:'request_failed',requestId,status,...(dialFailure?{dialCode:dialFailure.code}:{}),code:/^[A-Z0-9_]{1,40}$/.test(error.code||'')?error.code:'INTERNAL'}));
  }finally{activeHandlers--;finishShutdown();}
};
const tlsOptions = TLS_ENABLED ? {
  pfx: fs.readFileSync(path.resolve(TLS_PFX)),
  passphrase: process.env.CRICKET_TLS_PFX_PASSWORD || ''
} : null;
const server = TLS_ENABLED
  ? https.createServer(tlsOptions, requestHandler)
  : http.createServer(requestHandler);
// Bound incomplete requests and idle sockets; long-lived SSE responses are unaffected.
server.headersTimeout=15000;
server.requestTimeout=120000;
server.keepAliveTimeout=5000;
server.listen(PORT, HOST, () => process.stdout.write(
  `Cricket QC available at ${TLS_ENABLED ? 'https' : 'http'}://${HOST}:${PORT}\n`));
quo.probe();
quoHooks.bootstrap(db);
const emailTimer=setInterval(()=>{if(!runtime.isDraining())void emailOutbox.drain(db).catch(()=>console.error('Transactional email delivery failed'));},60000);emailTimer.unref();
const gumroadTimer=setInterval(()=>{if(!runtime.isDraining())void gumroad.refresh(db).catch(()=>console.error('Gumroad subscription refresh failed'));},30*60000);gumroadTimer.unref();void gumroad.refresh(db).catch(()=>console.error('Gumroad subscription refresh failed'));
function finishShutdown(){if(!runtime.isDraining()||!serverClosed||activeHandlers||finishedShutdown)return;finishedShutdown=true;clearTimeout(shutdownTimer);try{db.close();process.exit(0);}catch{console.error('Database close failed during shutdown');process.exit(1);}}
function shutdown(){if(runtime.isDraining())return;clearInterval(gumroadTimer);clearInterval(emailTimer);runtime.beginShutdown();console.info('Cricket draining connections');
  shutdownTimer=setTimeout(()=>{console.error('Shutdown deadline exceeded; terminating without retry');server.closeAllConnections?.();process.exit(1);},15000);
  connect.closeAll();server.close(()=>{serverClosed=true;finishShutdown();});server.closeIdleConnections?.();
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);



