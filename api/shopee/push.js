const S = require('../_lib/shopee');
// Aviso (push) da Shopee: não confiamos no conteúdo, só usamos como gatilho para buscar os pedidos direto na Shopee
module.exports = async (req, res) => {
  try { await S.syncOrders(S.getDb(), { days: 1 }); } catch (e) { /* responder 200 para a Shopee não ficar repetindo */ }
  res.status(200).json({ ok: true });
};
