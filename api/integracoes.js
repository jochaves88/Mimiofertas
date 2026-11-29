/**
 * Endpoint Administrativo de Gestão de Integrações e Credenciais Criptografadas
 * GET /api/integracoes (Retorna status seguro sem vazar secrets)
 * POST /api/integracoes (action: 'test' | 'save' | 'remove')
 */

const crypto = require('crypto');
const { supabaseRequest, getLojaPorSlug, getEnvConfig } = require('./_supabase');
const { encryptText, decryptText } = require('./_crypto');

function checkAuth(req) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const providedPassword = req.headers['x-admin-password'] || req.headers['X-Admin-Password'];
  if (!adminPassword || providedPassword !== adminPassword) {
    return false;
  }
  return true;
}

function generateShopeeSignature(appId, secret, timestamp, payloadStr) {
  const baseStr = `${appId}${timestamp}${payloadStr}${secret}`;
  return crypto.createHash('sha256').update(baseStr, 'utf8').digest('hex');
}

async function testarShopeeGraphQL(appId, secret) {
  const shopeeApiUrl = 'https://open-api.affiliate.shopee.com.br/graphql';
  const graphqlQuery = `
    query TestShopeeConnection {
      productOfferV2(limit: 1) {
        nodes {
          itemId
        }
      }
    }
  `;

  const payloadObj = { query: graphqlQuery };
  const payloadStr = JSON.stringify(payloadObj);
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = generateShopeeSignature(appId, secret, timestamp, payloadStr);
  const authHeader = `SHA256 Credential=${appId}, Timestamp=${timestamp}, Signature=${signature}`;

  const res = await fetch(shopeeApiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': authHeader
    },
    body: payloadStr
  });

  const resJson = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(`Shopee HTTP ${res.status}: ${res.statusText}`);
  }

  if (resJson?.errors && resJson.errors.length > 0) {
    const errorMsg = resJson.errors[0]?.message || 'Erro de autenticação retornado pela Shopee.';
    throw new Error(errorMsg);
  }

  return true;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password, X-Admin-Password');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  if (!checkAuth(req)) {
    return res.status(401).json({ error: 'Não autorizado. Senha de admin inválida.' });
  }

  const { supabaseUrl, serviceRoleKey } = getEnvConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      error: 'SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas no ambiente da Vercel.'
    });
  }

  const slugParam = (req.query?.slug || req.query?.loja || '').trim();

  try {
    const loja = await getLojaPorSlug(slugParam);

    // ================= GET: Retorna status da integração =================
    if (req.method === 'GET') {
      const rows = await supabaseRequest(
        `/rest/v1/integracoes?loja_id=eq.${encodeURIComponent(loja.id)}&select=shopee_app_id,shopee_secret_enc&limit=1`
      );

      const integracao = Array.isArray(rows) ? rows[0] : rows;
      const appId = (integracao?.shopee_app_id || '').trim();
      const hasSecret = Boolean(integracao?.shopee_secret_enc);
      const connected = Boolean(appId && hasSecret);

      return res.status(200).json({
        ok: true,
        shopee: {
          connected,
          appId: appId || '',
          hasSecret,
          source: connected ? 'loja' : 'padrao'
        }
      });
    }

    // ================= POST: Ações (testar, salvar, remover) =================
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const action = (body.action || '').trim().toLowerCase();

      // Busca dados existentes na tabela integracoes para reutilização de secret salvo
      const existingRows = await supabaseRequest(
        `/rest/v1/integracoes?loja_id=eq.${encodeURIComponent(loja.id)}&select=shopee_app_id,shopee_secret_enc&limit=1`
      );
      const existing = Array.isArray(existingRows) ? existingRows[0] : existingRows;

      // 1. AÇÃO: TESTAR CONEXÃO
      if (action === 'test') {
        const testAppId = (body.appId || existing?.shopee_app_id || '').trim();
        let testSecret = (body.secret || '').trim();

        // Se secret não veio no payload, tenta usar o secret salvo descriptografado
        if (!testSecret && existing?.shopee_secret_enc) {
          testSecret = decryptText(existing.shopee_secret_enc);
        }

        if (!testAppId) {
          return res.status(400).json({ ok: false, error: 'App ID é obrigatório para testar a conexão.' });
        }
        if (!testSecret) {
          return res.status(400).json({ ok: false, error: 'Secret é obrigatório para testar a conexão.' });
        }

        try {
          await testarShopeeGraphQL(testAppId, testSecret);
          return res.status(200).json({
            ok: true,
            message: 'Conexão validada com sucesso na Shopee Open API!'
          });
        } catch (err) {
          return res.status(400).json({
            ok: false,
            error: `Falha na conexão com a Shopee: ${err.message}`
          });
        }
      }

      // 2. AÇÃO: SALVAR CREDENCIAIS
      if (action === 'save') {
        const newAppId = (body.appId || '').trim();
        const rawSecret = (body.secret || '').trim();

        if (!newAppId) {
          return res.status(400).json({ ok: false, error: 'App ID da Shopee é obrigatório.' });
        }

        let finalSecretEnc = '';
        if (rawSecret) {
          finalSecretEnc = encryptText(rawSecret);
        } else if (existing?.shopee_secret_enc) {
          // Mantém o secret já salvo caso o usuário não tenha digitado um novo
          finalSecretEnc = existing.shopee_secret_enc;
        } else {
          return res.status(400).json({
            ok: false,
            error: 'Secret da Shopee é obrigatório para cadastrar a integração.'
          });
        }

        // Upsert em integracoes
        await supabaseRequest(
          '/rest/v1/integracoes?on_conflict=loja_id',
          {
            method: 'POST',
            headers: {
              'Prefer': 'resolution=merge-duplicates,return=minimal'
            },
            body: JSON.stringify({
              loja_id: loja.id,
              shopee_app_id: newAppId,
              shopee_secret_enc: finalSecretEnc,
              atualizado_em: new Date().toISOString()
            })
          }
        );

        return res.status(200).json({
          ok: true,
          message: 'Credenciais da Shopee salvas e criptografadas com sucesso em tempo real!'
        });
      }

      // 3. AÇÃO: DESCONECTAR / REMOVER
      if (action === 'remove') {
        await supabaseRequest(
          `/rest/v1/integracoes?loja_id=eq.${encodeURIComponent(loja.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Prefer': 'return=minimal'
            },
            body: JSON.stringify({
              shopee_app_id: null,
              shopee_secret_enc: null,
              atualizado_em: new Date().toISOString()
            })
          }
        );

        return res.status(200).json({
          ok: true,
          message: 'Integração própria desconectada. A loja agora utiliza a API padrão.'
        });
      }

      return res.status(400).json({ error: `Ação inválida: "${action}". Use test, save ou remove.` });
    }

    return res.status(405).json({ error: 'Método não permitido.' });
  } catch (err) {
    console.error('Erro em api/integracoes:', err.message);
    return res.status(500).json({ error: `Erro interno no servidor: ${err.message}` });
  }
};
