const S = require('../_lib/shopee');
module.exports = async (req, res) => {
  try {
    const proto = req.headers['x-forwarded-proto'] || 'https', host = req.headers['x-forwarded-host'] || req.headers.host;
    res.writeHead(302, { Location: S.authUrl(`${proto}://${host}/api/shopee/callback`) });
    res.end();
  } catch (e) { console.error('[shopee/connect]', e.message); res.status(500).send('Erro: ' + e.message); }
};
