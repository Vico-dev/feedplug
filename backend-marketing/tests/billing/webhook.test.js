'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const Stripe=require('stripe');
const {registerStripeWebhook}=require('../../routes/onboarding-billing');
const secret='whsec_local_test_only';
function handlerFor(prisma,ready=true){
 const previousKey=process.env.STRIPE_SECRET_KEY,previousSecret=process.env.STRIPE_WEBHOOK_SECRET;
 let handler;
 try{
  process.env.STRIPE_SECRET_KEY='sk_test_local_no_network';process.env.STRIPE_WEBHOOK_SECRET=secret;
  registerStripeWebhook({post:(_path,...handlers)=>{handler=handlers.at(-1);}},{getPrisma:()=>prisma,getPrismaReady:()=>ready});
 }finally{
  if(previousKey===undefined)delete process.env.STRIPE_SECRET_KEY;else process.env.STRIPE_SECRET_KEY=previousKey;
  if(previousSecret===undefined)delete process.env.STRIPE_WEBHOOK_SECRET;else process.env.STRIPE_WEBHOOK_SECRET=previousSecret;
 }
 return async(event,valid=true)=>{
  const payload=JSON.stringify(event);const signature=Stripe.webhooks.generateTestHeaderString({payload,secret:valid?secret:'wrong-secret'});
  const res={statusCode:200,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;},send(body){this.body=body;return this;}};
  await handler({body:Buffer.from(payload),headers:{'stripe-signature':signature}},res);return res;
 };
}
const canceled={id:'evt_cancel',type:'customer.subscription.deleted',data:{object:{id:'sub_test',status:'canceled',metadata:{accountId:'test-account',plan:'TIER_1000'}}}};
test('rejects forged webhook signatures before touching account state',async()=>{
 let writes=0;const run=handlerFor({$executeRawUnsafe:async()=>{writes++;return 1;}});
 assert.equal((await run(canceled,false)).statusCode,400);assert.equal(writes,0);
});
test('duplicate signed events do not apply account changes twice',async()=>{
 const seen=new Set();let updates=0;
 const run=handlerFor({$executeRawUnsafe:async(sql,id)=>{
  if(sql.includes('INSERT INTO stripe_webhook_events')){if(seen.has(id))return 0;seen.add(id);return 1;}
  if(sql.includes('UPDATE "Account"'))updates++;return 1;
 }});
 assert.equal((await run(canceled)).statusCode,200);
 assert.equal((await run(canceled)).body.duplicate,true);assert.equal(updates,1);
});
test('failed processing releases the event so Stripe can retry it',async()=>{
 let released=false;
 const run=handlerFor({$executeRawUnsafe:async(sql)=>{
  if(sql.includes('INSERT INTO stripe_webhook_events'))return 1;
  if(sql.includes('DELETE FROM stripe_webhook_events')){released=true;return 1;}
  throw new Error('test database unavailable');
 }});
 assert.equal((await run(canceled)).statusCode,500);assert.equal(released,true);
});
test('database unavailability returns a retryable response rather than acknowledging a subscription change',async()=>{
 assert.equal((await handlerFor(null,false)(canceled)).statusCode,500);
});
