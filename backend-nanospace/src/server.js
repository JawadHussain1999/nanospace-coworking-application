require('dotenv').config();
if(!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Copy .env.example to .env.');
if(!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be set and at least 32 characters long.');
const {Pool}=require('pg');
const app=require('./app');
const pool=require('./db/pool');
const {startRazorpayBookingCleanup}=require('./utils/razorpayBookingCleanup');
const {startDailyBackupScheduler}=require('./utils/dailyBackups');
const {start:startLiveChangeListener}=require('./utils/liveChanges');
const ensureBranchInventorySchema=require('./db/ensureBranchInventorySchema');
const ensureAgreementItemsSchema=require('./db/ensureAgreementItemsSchema');
const ensureOtherServiceContactUnlocksSchema=require('./db/ensureOtherServiceContactUnlocksSchema');
const ensureServiceCategoriesSchema=require('./db/ensureServiceCategoriesSchema');
const ensureVisitorLogsSchema=require('./db/ensureVisitorLogsSchema');
const ensureLeaveDurationSchema=require('./db/ensureLeaveDurationSchema');
const ensureInvoiceTaxSchema=require('./db/ensureInvoiceTaxSchema');
const usesPooledDatabaseUrl=/-pooler(?:\.|$)/i.test(new URL(process.env.DATABASE_URL).hostname);
const hasDirectDatabaseUrl=Boolean(process.env.DATABASE_URL_UNPOOLED);
const liveChangePool=hasDirectDatabaseUrl?new Pool({
 connectionString:process.env.DATABASE_URL_UNPOOLED,
 ssl:process.env.NODE_ENV==='production'?{rejectUnauthorized:false}:false,
 max:1,
 idleTimeoutMillis:30000,
 connectionTimeoutMillis:5000
}):pool;
const liveChangesAvailable=hasDirectDatabaseUrl||!usesPooledDatabaseUrl;
app.set('liveChangesAvailable',liveChangesAvailable);
if(!liveChangesAvailable)console.error('Cross-device live updates require DATABASE_URL_UNPOOLED when DATABASE_URL uses Neon pooling.');
const port=Number(process.env.PORT||5000);
let server;
let stopDailyBackupScheduler=()=>{};
let stopLiveChangeListener=()=>{};

async function start(){
 await ensureBranchInventorySchema(pool);
 await ensureAgreementItemsSchema(pool);
 await ensureOtherServiceContactUnlocksSchema(pool);
 await ensureServiceCategoriesSchema(pool);
 await ensureVisitorLogsSchema(pool);
 await ensureLeaveDurationSchema(pool);
 await ensureInvoiceTaxSchema(pool);
 server=app.listen(port,()=>console.log(`NanoSpace API listening on port ${port}`));
 startRazorpayBookingCleanup();
 stopDailyBackupScheduler=startDailyBackupScheduler(pool);
 stopLiveChangeListener=liveChangesAvailable?startLiveChangeListener(liveChangePool):()=>{};
}

async function shutdown(signal){
 console.log(`${signal} received; shutting down...`);
 stopDailyBackupScheduler();
 stopLiveChangeListener();
 if(!server){
  if(liveChangePool!==pool)await liveChangePool.end();
  await pool.end();
  process.exit(0);
 }
 server.close(async()=>{
  if(liveChangePool!==pool)await liveChangePool.end();
  await pool.end();
  process.exit(0);
 });
 setTimeout(()=>process.exit(1),10000).unref();
}
process.on('SIGTERM',()=>shutdown('SIGTERM'));
process.on('SIGINT',()=>shutdown('SIGINT'));
start().catch(async error=>{
 console.error('Database startup migration failed:',error);
 if(liveChangePool!==pool)await liveChangePool.end();
 await pool.end();
 process.exitCode=1;
});
