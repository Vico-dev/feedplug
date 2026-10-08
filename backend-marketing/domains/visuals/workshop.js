'use strict';
const sharp = require('sharp');
const { currentPeriod } = require('../../lib/ai-quota');
const { getAccountPlan } = require('../../lib/plan-limits');
const { getCap } = require('../../lib/ai-caps');
const { downloadImageAsBase64 } = require('../../optimization/lifestyle-image-generator');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function validateScene(input = {}) {
  const name = String(input.name || '').trim();
  const prompt = String(input.prompt || '').trim();
  const mode = input.mode;
  if (!name || name.length > 100) throw fail('Donnez un nom à la scène (100 caractères maximum).');
  if (!['ai', 'campaign'].includes(mode)) throw fail('Mode de création invalide.');
  if (mode === 'ai' && (!prompt || prompt.length > 2000)) throw fail('Décrivez votre scène (2 000 caractères maximum).');
  if (mode === 'campaign' && !input.asset) throw fail('Ajoutez votre fond de campagne.');
  const placement = input.placement || { x: 25, y: 25, width: 50, height: 65 };
  const { x, y, width, height } = placement;
  if (![x,y,width,height].every(Number.isFinite) || x < 0 || y < 0 || width < 5 || height < 5 || x + width > 100 || y + height > 100) throw fail('La zone produit doit rester à l’intérieur du visuel.');
  return { name, prompt, mode, asset: input.asset || null, placement: { x,y,width,height } };
}
function validateSelection(ids) {
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || ids.some(id => typeof id !== 'string' || id.length > 200)) throw fail('Sélectionnez entre 1 et 50 produits par lot.');
  return [...new Set(ids)];
}
async function imageBuffer(data) {
  if (typeof data !== 'string' || data.length > 8 * 1024 * 1024) throw fail('Image trop volumineuse (6 Mo maximum).');
  const buffer = Buffer.from(data, 'base64');
  const info = await sharp(buffer, { limitInputPixels: 25e6 }).metadata();
  if (!['png','jpeg','webp'].includes(info.format)) throw fail('Utilisez une image PNG, JPEG ou WebP.');
  return sharp(buffer, { limitInputPixels: 25e6 }).rotate().resize(1500,1500,{ fit:'inside', withoutEnlargement:true }).png().toBuffer();
}
async function compositeCampaign(background, productUrl, placement, loadProduct = downloadImageAsBase64) {
  const product = await loadProduct(productUrl);
  const buffer = Buffer.from(product.base64, 'base64');
  const image = sharp(buffer, { limitInputPixels:25e6 });
  const stats = await image.stats();
  if (stats.isOpaque) throw fail('Ce mode nécessite un produit détouré sur fond transparent. Utilisez une scène IA pour ce packshot.',422);
  const size = 1500;
  const overlay = await image.trim().resize(Math.round(size*placement.width/100), Math.round(size*placement.height/100), { fit:'contain', background:'#00000000' }).png().toBuffer();
  return sharp(background).resize(size,size,{fit:'contain', background:'#ffffff'}).composite([{input:overlay,left:Math.round(size*placement.x/100),top:Math.round(size*placement.y/100)}]).png().toBuffer();
}
async function quota(prisma, accountId) {
  const plan = await getAccountPlan(prisma, accountId);
  const cap = Math.min(100, getCap(plan,'image'));
  const period = currentPeriod();
  const rows = await prisma.$queryRawUnsafe('SELECT count FROM ai_usage WHERE accountid=$1 AND period=$2 AND kind=\'image\'',accountId,period);
  const used = Number(rows[0]?.count || 0);
  return { cap, used, remaining:Math.max(0,cap-used), period };
}
async function reserve(prisma, accountId) {
  const q = await quota(prisma, accountId);
  const rows = await prisma.$queryRawUnsafe(`INSERT INTO ai_usage(accountid,period,kind,count,updatedat)
    SELECT $1,$2,'image',1,NOW() WHERE $3::int > 0
    ON CONFLICT(accountid,period,kind) DO UPDATE SET count=ai_usage.count+1,updatedat=NOW()
    WHERE ai_usage.count < $3::int RETURNING count`,accountId,q.period,q.cap);
  if (!rows.length) throw fail('Quota d’images atteint pour ce mois. Aucun nouvel appel IA n’a été lancé.',429);
  return q.period;
}
async function refund(prisma, accountId, period) {
  await prisma.$executeRawUnsafe(`UPDATE ai_usage SET count=GREATEST(0,count-1),updatedat=NOW() WHERE accountid=$1 AND period=$2 AND kind='image'`,accountId,period);
}
module.exports = { fail, validateScene, validateSelection, imageBuffer, compositeCampaign, quota, reserve, refund };
