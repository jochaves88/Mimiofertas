/**
 * Provedor de Credenciais da Shopee com Suporte a Criptografia no Supabase
 * Prioriza credenciais próprias da loja em public.integracoes;
 * Faz fallback transparente para variáveis de ambiente do servidor.
 */

const { supabaseRequest, getLojaPorSlug, getEnvConfig } = require('./_supabase');
const { decryptText } = require('./_crypto');

async function getShopeeCredentials(slug) {
  let loja = null;
  const { supabaseUrl, serviceRoleKey } = getEnvConfig();

  // Se Supabase estiver configurado, tenta buscar da loja
  if (supabaseUrl && serviceRoleKey) {
    try {
      loja = await getLojaPorSlug(slug);

      if (loja && loja.id) {
        const rows = await supabaseRequest(
          `/rest/v1/integracoes?loja_id=eq.${encodeURIComponent(loja.id)}&select=shopee_app_id,shopee_secret_enc&limit=1`
        );

        const integracao = Array.isArray(rows) ? rows[0] : rows;

        if (integracao && integracao.shopee_app_id && integracao.shopee_secret_enc) {
          const secret = decryptText(integracao.shopee_secret_enc);
          return {
            appId: integracao.shopee_app_id.trim(),
            secret: secret.trim(),
            source: 'loja',
            lojaId: loja.id
          };
        }
      }
    } catch (err) {
      console.warn('Aviso: Consulta de credenciais da loja no Supabase falhou, usando padrão:', err.message);
    }
  }

  // Fallback para variáveis de ambiente padrão do servidor
  return {
    appId: (process.env.SHOPEE_APP_ID || '').trim(),
    secret: (process.env.SHOPEE_SECRET || '').trim(),
    source: 'padrao',
    lojaId: loja ? loja.id : null
  };
}

module.exports = {
  getShopeeCredentials
};
