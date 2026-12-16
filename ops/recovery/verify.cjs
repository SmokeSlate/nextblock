'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {createHash} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');

async function verify(root) {
  const read = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  const manifest = read('manifest.json');
  const runtime = read('runtime.json');
  const pkg = read('application/package.json');
  const digest = createHash('sha256').update(fs.readFileSync(path.join(root,'wickcentral.db'))).digest('hex');
  if (manifest.database_sha256 !== digest || pkg.name !== 'next-block') throw Error('Bundle mismatch');
  for (const file of ['server/index.mjs','public/index.html','package-lock.json','Dockerfile']) {
    fs.accessSync(path.join(root, 'application', file));
  }
  const config = Object.fromEntries(runtime.Config.Env.map(entry => {
    const i = entry.indexOf('=');
    return [entry.slice(0,i),entry.slice(i+1)];
  }));
  const load = name => import(pathToFileURL(path.join(root,'application/server',name)));
  const {environment} = await load('config.mjs');
  const {openDatabase} = await load('db.mjs');
  const file = path.join(root,'wickcentral.db');
  const env = environment({...config, DATABASE_PATH:file, BACKGROUND_SYNC:'false', AI_BACKGROUND_SYNC:'false'});
  if (!env.nextBlock || env.demo || env.origin !== 'https://nextblock.fyi') throw Error('Unexpected runtime');
  function check(db) {
    try {
      for (const table of ['users','settings']) db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get();
      if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
          db.prepare('PRAGMA foreign_key_check').get()) throw Error('Database checks failed');
    } finally { db.close(); }
  }
  check(new DatabaseSync(file,{readOnly:true}));
  check(openDatabase(file));
  return {...manifest,application_version:pkg.version,verified_at:new Date().toISOString()};
}

if (require.main === module) verify(process.argv[2]).then(result => console.log(JSON.stringify(result)))
  .catch(()=>{console.error('Offline restore failed'); process.exitCode=1;});
