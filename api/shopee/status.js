const S = require('../_lib/shopee');
module.exports = async (req, res) => {
  try {
    const db = S.getDb();
    const [t, s] = await Promise.all([S.col(db, 'shopee_config').doc('tokens').get(), S.col(db, 'shopee_config').doc('sync').get()]);
    const td = t.exists ? t.data() : null, sd = s.exists ? s.data() : {};
    res.status(200).json({ connected: !!td, shopId: td ? td.shop_id : null, refreshExpiresAt: td ? td.refresh_expire_at : null, lastSync: sd.at || null, ok: sd.ok !== false, count: sd.count || 0, error: sd.error || '' });
  } catch (e) { console.error('[shopee/status]', e.message); res.status(200).json({ connected: false, error: e.message, setup: true }); }
};
