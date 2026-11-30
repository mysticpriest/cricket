'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{translate}=require('../server/postgres-sql');
test('PostgreSQL SQL translation preserves literal placeholders and case-sensitive API aliases',()=>{
 assert.equal(translate("SELECT display_name AS displayName FROM users WHERE email=? AND name LIKE '?' ORDER BY display_name COLLATE NOCASE").sql,"SELECT display_name AS \"displayName\" FROM users WHERE email=$1 AND name ILIKE '?' ORDER BY LOWER(display_name)");
});
test('SQL translation handles SQLite migration primitives and generated IDs',()=>{
 assert.equal(translate('CREATE TABLE t(id INTEGER PRIMARY KEY AUTOINCREMENT, expires_at INTEGER)').sql,'CREATE TABLE t(id BIGSERIAL PRIMARY KEY, expires_at BIGINT)');
 assert.equal(translate('INSERT INTO users(email) VALUES(?)','run').sql,'INSERT INTO users(email) VALUES($1) RETURNING id');
 assert.equal(translate('INSERT OR IGNORE INTO office_modules(office_id) VALUES(?)','run').sql,'INSERT INTO office_modules(office_id) VALUES($1) ON CONFLICT DO NOTHING');
 assert.equal(translate('PRAGMA table_info(users)').values[0],'users');
 assert.equal(translate('BEGIN IMMEDIATE').sql,'BEGIN; SELECT pg_advisory_xact_lock(71208419)');
});
