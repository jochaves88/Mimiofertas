/**
 * Helper Leve do Supabase para Serverless Functions da Vercel
 * Utiliza fetch nativo do Node.js (sem SDKs pesados)
 */

function getEnvConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const defaultSlug = process.env.DEFAULT_STORE_SLUG || 'mimi-ofertas';

  return { supabaseUrl, serviceRoleKey, defaultSlug };
}

async function supabaseRequest(endpointPath, options = {}) {
  const { supabaseUrl, serviceRoleKey } = getEnvConfig();

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY precisam estar configuradas nas variáveis de ambiente da Vercel.');
  }

  const cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  const fullUrl = `${supabaseUrl}${cleanPath}`;

  const headers = {
    'apikey': serviceRoleKey,
    'Authorization': `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  const fetchOptions = {
    ...options,
    headers
  };

  const res = await fetch(fullUrl, fetchOptions);

  if (!res.ok) {
    const errorBody = await res.text();
    let parsedMessage = errorBody;
    try {
      const errJson = JSON.parse(errorBody);
      parsedMessage = errJson.message || errJson.error || errJson.details || errorBody;
    } catch (_) {}
    throw new Error(`Erro Supabase [${res.status} ${res.statusText}]: ${parsedMessage}`);
  }

  // Tratamento de respostas sem conteúdo (ex: 204 No Content ou DELETE)
  if (res.status === 204) {
    return null;
  }

  const contentLength = res.headers.get('content-length');
  if (contentLength === '0') {
    return null;
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    return await res.json();
  }

  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function getLojaPorSlug(slug) {
  const { defaultSlug } = getEnvConfig();
  const targetSlug = (slug || defaultSlug).trim().toLowerCase();

  const data = await supabaseRequest(
    `/rest/v1/lojas?slug=eq.${encodeURIComponent(targetSlug)}&select=*&limit=1`
  );

  const loja = Array.isArray(data) ? data[0] : data;
  if (!loja) {
    throw new Error(`Loja com slug "${targetSlug}" não encontrada no Supabase.`);
  }

  return loja;
}

module.exports = {
  supabaseRequest,
  getLojaPorSlug,
  getEnvConfig
};
