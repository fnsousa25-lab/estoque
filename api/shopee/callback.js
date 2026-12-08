const S = require('../_lib/shopee');
module.exports = async (req, res) => {
  try {
    const { code, shop_id } = req.query || {};
    if (!code || !shop_id) return res.status(400).send('Faltam code/shop_id na volta da Shopee.');
    await S.exchangeCode(S.getDb(), code, shop_id);
    res.writeHead(302, { Location: '/?shopee=conectado' }); res.end();
  } catch (e) { res.status(500).send('Não foi possível concluir a conexão: ' + e.message); }
};
