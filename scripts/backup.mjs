// Run against the same local SQLite database; VACUUM INTO creates a consistent snapshot.
import {DatabaseSync} from 'node:sqlite';
import {existsSync,mkdirSync,chmodSync} from 'node:fs';
import path from 'node:path';
const file=process.env.DATABASE_PATH||'./data/wickcentral.db';
const target=process.argv[2];
if(!target)throw new Error('Usage: node --env-file-if-exists=.env scripts/backup.mjs /secure/location/backup.db');
if(!existsSync(file))throw new Error('Source database does not exist');
if(existsSync(target))throw new Error('Backup destination already exists');
mkdirSync(path.dirname(path.resolve(target)),{recursive:true,mode:0o700});
const db=new DatabaseSync(file);db.prepare('VACUUM INTO ?').run(path.resolve(target));db.close();chmodSync(target,0o600);
console.log('Database backed up. Store TOKEN_ENCRYPTION_KEY separately and apply a short backup retention policy.');
