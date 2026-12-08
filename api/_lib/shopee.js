// Integração Shopee Open Platform v2 (somente servidor: a Partner Key nunca vai para o navegador)
const crypto = require('crypto');

const APP_ID = process.env.FIREBASE_APP_ID || 'e-stock-pro-1';
const BASE = ['artifacts', APP_ID, 'public', 'data'];

function cfg() {
  const clean = v => String(v || '').trim().replace(/^["']+|["']+$/g, '').trim();
  const partnerId = Number(clean(process.env.SHOPEE_PARTNER_ID) || 0);
  const partnerKey = clean(process.env.SHOPEE_PARTNER_KEY).replace(/\s+/g, ''); // a chave nunca tem espaço nem quebra de linha
  const host = (clean(process.env.SHOPEE_HOST) || 'https://openplatform.sandbox.test-stable.shopee.sg').replace(/\/+$/, '');
  if (!partnerId || !partnerKey) throw new Error('Faltam SHOPEE_PARTNER_ID / SHOPEE_PARTNER_KEY nas variáveis de ambiente.');
  return { partnerId, partnerKey, host };
}

function sign(partnerKey, base) { return crypto.createHmac('sha256', partnerKey).update(base).digest('hex'); }

// ---- Tokens guardados criptografados (AES-256-GCM): o navegador, mesmo lendo o Firestore, não consegue usá-los ----
function tokKey() {
  const k = process.env.SHOPEE_TOKEN_KEY || '';
  if (k.length < 16) throw new Error('Falta SHOPEE_TOKEN_KEY (texto aleatório longo) nas variáveis de ambiente.');
  return crypto.createHash('sha256').update(k).digest();
}
function encrypt(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', tokKey(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map(b => b.toString('base64')).join('.');
}
function decrypt(str) {
  const [iv, tag, enc] = String(str).split('.').map(s => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', tokKey(), iv); d.setAuthTag(tag);
  return JSON.parse(Buffer.concat([d.update(enc), d.final()]).toString('utf8'));
}

// ---- Firestore (Admin SDK: funciona no plano Spark) ----
let _db = null;
function getDb() {
  if (_db) return _db;
  const admin = require('firebase-admin');
  if (!admin.apps.length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!raw) throw new Error('Falta FIREBASE_SERVICE_ACCOUNT nas variáveis de ambiente.');
    let sa; try { sa = JSON.parse(raw); } catch (e) { throw new Error('FIREBASE_SERVICE_ACCOUNT não é um JSON válido.'); }
    if (sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');
    admin.initializeApp({ credential: admin.credential.cert(sa) });
  }
  _db = admin.firestore();
  return _db;
}
function setDb(db) { _db = db; }
const col = (db, name) => db.collection(BASE.concat([name]).join('/'));

// ---- Chamadas assinadas ----
function authUrl(redirect) {
  const { partnerId, partnerKey, host } = cfg();
  const path = '/api/v2/shop/auth_partner', ts = Math.floor(Date.now() / 1000);
  const s = sign(partnerKey, `${partnerId}${path}${ts}`);
  return `${host}${path}?partner_id=${partnerId}&timestamp=${ts}&sign=${s}&redirect=${encodeURIComponent(redirect)}`;
}

async function publicPost(path, body) {
  const { partnerId, partnerKey, host } = cfg();
  const ts = Math.floor(Date.now() / 1000);
  const s = sign(partnerKey, `${partnerId}${path}${ts}`);
  const r = await fetch(`${host}${path}?partner_id=${partnerId}&timestamp=${ts}&sign=${s}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, partner_id: partnerId }) });
  return r.json();
}

async function shopCall(method, path, tokens, params = {}, body) {
  const { partnerId, partnerKey, host } = cfg();
  const ts = Math.floor(Date.now() / 1000);
  const s = sign(partnerKey, `${partnerId}${path}${ts}${tokens.access_token}${tokens.shop_id}`);
  const q = new URLSearchParams({ partner_id: String(partnerId), timestamp: String(ts), access_token: tokens.access_token, shop_id: String(tokens.shop_id), sign: s });
  Object.entries(params).forEach(([k, v]) => q.set(k, String(v)));
  const r = await fetch(`${host}${path}?${q}`, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

// ---- Tokens ----
async function saveTokens(db, t) {
  const doc = { shop_id: t.shop_id, access_expire_at: Date.now() + (Number(t.expire_in) || 14400) * 1000 - 120000, refresh_expire_at: Date.now() + 29 * 864e5, blob: encrypt({ access_token: t.access_token, refresh_token: t.refresh_token, shop_id: t.shop_id }), updatedAt: Date.now() };
  await col(db, 'shopee_config').doc('tokens').set(doc);
  return doc;
}
async function exchangeCode(db, code, shopId) {
  const j = await publicPost('/api/v2/auth/token/get', { code, shop_id: Number(shopId) });
  if (j.error || !j.access_token) throw new Error('Shopee recusou a autorização: ' + (j.message || j.error || 'sem detalhe'));
  await saveTokens(db, { ...j, shop_id: Number(shopId) });
  return j;
}
async function getTokens(db) {
  const snap = await col(db, 'shopee_config').doc('tokens').get();
  if (!snap.exists) return null;
  const d = snap.data(); let t = decrypt(d.blob);
  if (Date.now() >= d.access_expire_at) {
    const j = await publicPost('/api/v2/auth/access_token/get', { refresh_token: t.refresh_token, shop_id: Number(t.shop_id) });
    if (j.error || !j.access_token) throw new Error('Não foi possível renovar o acesso à Shopee (' + (j.message || j.error) + '). Conecte a loja de novo.');
    await saveTokens(db, { ...j, shop_id: t.shop_id });
    t = { access_token: j.access_token, refresh_token: j.refresh_token, shop_id: t.shop_id };
  }
  return t;
}

// ---- Pedidos ----
function mapOrder(o) {
  const items = (o.item_list || []).map(i => ({
    name: i.item_name || '', model: i.model_name || '', sku: i.model_sku || i.item_sku || '',
    qty: Number(i.model_quantity_purchased || 0), image: (i.image_info && i.image_info.image_url) || ''
  }));
  return {
    orderSn: o.order_sn, shopeeStatus: o.order_status || '', buyer: o.buyer_username || '',
    messageToSeller: o.message_to_seller || '', note: o.note || '', items,
    total: Number(o.total_amount || 0), currency: o.currency || 'BRL',
    createTime: (Number(o.create_time) || 0) * 1000, updateTime: (Number(o.update_time) || 0) * 1000,
    shipBy: (Number(o.ship_by_date) || 0) * 1000, source: 'shopee', syncedAt: Date.now()
  };
}

async function listOrderSns(tokens, from, to) {
  const out = []; let cursor = '';
  for (let page = 0; page < 20; page++) {
    const j = await shopCall('GET', '/api/v2/order/get_order_list', tokens, { time_range_field: 'update_time', time_from: from, time_to: to, page_size: 100, ...(cursor ? { cursor } : {}) });
    if (j.error) throw new Error('get_order_list: ' + (j.message || j.error));
    const r = j.response || {};
    (r.order_list || []).forEach(o => out.push(o.order_sn));
    if (!r.more || !r.next_cursor) break;
    cursor = r.next_cursor;
  }
  return out;
}

async function fetchDetails(tokens, sns) {
  const out = [];
  for (let i = 0; i < sns.length; i += 50) {
    const j = await shopCall('GET', '/api/v2/order/get_order_detail', tokens, { order_sn_list: sns.slice(i, i + 50).join(','), response_optional_fields: 'buyer_username,item_list,message_to_seller,note,total_amount,ship_by_date,create_time,update_time,order_status' });
    if (j.error) throw new Error('get_order_detail: ' + (j.message || j.error));
    ((j.response || {}).order_list || []).forEach(o => out.push(o));
  }
  return out;
}

// Sincroniza e grava SÓ os campos que vêm da Shopee (merge): o andamento interno (novo/produção/pronto) é preservado
async function syncOrders(db, { days = 3 } = {}) {
  const cfgRef = col(db, 'shopee_config').doc('sync');
  const last = await cfgRef.get();
  if (last.exists && Date.now() - (last.data().at || 0) < 20000) return { skipped: true, reason: 'sincronizado há poucos segundos' };
  await cfgRef.set({ at: Date.now() }, { merge: true });
  const tokens = await getTokens(db);
  if (!tokens) throw new Error('Loja ainda não conectada.');
  const to = Math.floor(Date.now() / 1000);
  const from = to - Math.min(Math.max(days, 1), 14) * 86400;
  const sns = await listOrderSns(tokens, from, to);
  const details = await fetchDetails(tokens, sns);
  let n = 0;
  for (const o of details) {
    const m = mapOrder(o);
    const ref = col(db, 'shopee_orders').doc(String(m.orderSn));
    const cur = await ref.get();
    if (!cur.exists) m.appStatus = 'novo';
    await ref.set(m, { merge: true }); n++;
  }
  await cfgRef.set({ at: Date.now(), ok: true, count: n, error: '' }, { merge: true });
  return { count: n };
}

module.exports = { cfg, sign, authUrl, exchangeCode, getTokens, syncOrders, mapOrder, encrypt, decrypt, getDb, setDb, col, shopCall, publicPost };
