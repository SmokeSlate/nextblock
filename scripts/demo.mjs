// Local, fictional demo. Deliberately does not load .env or live Google credentials.
process.env.DEMO_MODE='true';
process.env.BACKGROUND_SYNC='false';
process.env.APPS_SCRIPT_WEB_APP_URL='';
process.env.APPS_SCRIPT_SHARED_SECRET='';
process.env.DATABASE_PATH ||= './data/demo.db';
process.env.APP_ORIGIN ||= `http://localhost:${process.env.PORT||3000}`;
await import('../server/index.mjs');
