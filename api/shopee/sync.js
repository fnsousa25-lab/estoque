const S = require('../_lib/shopee');
// Pode ser chamado pelo botão do sistema, por um agendador externo ou pelo aviso (push) da Shopee. É seguro repetir.
module.exports = async (req, res) => {
  const db = S.getDb();
  try {
    const days = Number((req.query || {}).days) || 3;
    res.status(200).json({ ok: true, ...(await S.syncOrders(db, { days })) });
  } catch (e) {
    console.error('[shopee/sync]', e.message);
    try { await S.col(db, 'shopee_config').doc('sync').set({ at: Date.now(), ok: false, error: String(e.message).slice(0, 300) }, { merge: true }); } catch (_) {}
    res.status(500).json({ ok: false, error: e.message });
  }
};
