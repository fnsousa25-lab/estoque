// Diagnóstico sem expor segredos. Com ?probe=1 testa, direto na Shopee, quais formas de assinar são aceitas.
const crypto = require('crypto');
module.exports = async (req, res) => {
  const raw = k => String(process.env[k] || '');
  const clean = v => String(v || '').trim().replace(/^["']+|["']+$/g, '').replace(/\s+/g, '');
  const pk = clean(raw('SHOPEE_PARTNER_KEY'));
  const out = {
    partnerId: raw('SHOPEE_PARTNER_ID').trim(),
    host: raw('SHOPEE_HOST').trim(),
    partnerKey: { length: raw('SHOPEE_PARTNER_KEY').length, lengthSemEspacos: pk.length, prefix: pk.slice(0, 4), formatoPadraoShpk64: /^shpk[0-9a-f]{64}$/i.test(pk) },
    tokenKeyLength: raw('SHOPEE_TOKEN_KEY').length,
    firebaseServiceAccount: { present: !!raw('FIREBASE_SERVICE_ACCOUNT'), looksLikeJson: raw('FIREBASE_SERVICE_ACCOUNT').trim().startsWith('{') }
  };
  if ((req.query || {}).probe) {
    const pid = out.partnerId, path = '/api/v2/shop/auth_partner';
    const variants = { 'A_texto_inteiro': pk, 'B_hex_depois_do_shpk': /^shpk[0-9a-f]+$/i.test(pk) && pk.length % 2 === 0 ? Buffer.from(pk.slice(4), 'hex') : null, 'C_sem_prefixo_texto': pk.replace(/^shpk/i, '') };
    const hosts = [out.host, 'https://partner.test-stable.shopeemobile.com', 'https://openplatform.sandbox.test-stable.shopee.com.br', 'https://openplatform.test-stable.shopee.cn', 'https://partner.shopeemobile.com', 'https://openplatform.shopee.com.br'].filter((h, i, a) => h && a.indexOf(h) === i);
    out.hostsTestados = {};
    for (const h of hosts) {
      for (const [name, key] of Object.entries({ A: pk, B: variants.B_hex_depois_do_shpk })) {
        if (!key) continue;
        try {
          const ts = Math.floor(Date.now() / 1000);
          const sign = crypto.createHmac('sha256', key).update(`${pid}${path}${ts}`).digest('hex');
          const r = await fetch(`${h}${path}?partner_id=${pid}&timestamp=${ts}&sign=${sign}&redirect=${encodeURIComponent('https://estoqueshopee.vercel.app/api/shopee/callback')}`, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
          const body = await r.text(); const err = /"error"\s*:\s*"([^"]*)"/.exec(body);
          out.hostsTestados[h + ' [' + name + ']'] = { status: r.status, erro: err ? err[1] : null, aceita: !err };
        } catch (e) { out.hostsTestados[h + ' [' + name + ']'] = 'falha: ' + e.message; }
      }
    }
    out.probe = {};
    for (const [name, key] of Object.entries(variants)) {
      if (!key) { out.probe[name] = 'n/a'; continue; }
      try {
        const ts = Math.floor(Date.now() / 1000);
        const sign = crypto.createHmac('sha256', key).update(`${pid}${path}${ts}`).digest('hex');
        const r = await fetch(`${out.host}${path}?partner_id=${pid}&timestamp=${ts}&sign=${sign}&redirect=${encodeURIComponent('https://estoqueshopee.vercel.app/api/shopee/callback')}`, { redirect: 'manual' });
        const ct = r.headers.get('content-type') || '', body = await r.text();
        const err = /"error"\s*:\s*"([^"]*)"/.exec(body);
        out.probe[name] = { status: r.status, tipo: ct.split(';')[0], erro: err ? err[1] : null, aceita: !err };
      } catch (e) { out.probe[name] = 'falha: ' + e.message; }
    }
  }
  res.status(200).json(out);
};
