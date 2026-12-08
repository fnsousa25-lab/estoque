// Diagnóstico sem expor segredos: só tamanhos e os 4 primeiros caracteres da chave
module.exports = async (req, res) => {
  const raw = k => String(process.env[k] || '');
  const pk = raw('SHOPEE_PARTNER_KEY');
  res.status(200).json({
    partnerId: raw('SHOPEE_PARTNER_ID').trim(),
    host: raw('SHOPEE_HOST').trim(),
    partnerKey: { length: pk.length, lengthTrimmed: pk.trim().length, prefix: pk.trim().slice(0, 4), hasSpaceOrNewline: /\s/.test(pk), lengthSemEspacos: pk.replace(/\s+/g, '').length, formatoPadraoShpk64: /^shpk[0-9a-f]{64}$/i.test(pk.replace(/\s+/g, '')), hasQuotes: /["']/.test(pk) },
    tokenKeyLength: raw('SHOPEE_TOKEN_KEY').length,
    firebaseServiceAccount: { present: !!raw('FIREBASE_SERVICE_ACCOUNT'), looksLikeJson: raw('FIREBASE_SERVICE_ACCOUNT').trim().startsWith('{') }
  });
};
