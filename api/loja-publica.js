/**
 * Endpoint Público de Consulta de Loja e Catálogo Ativo
 * GET /api/loja-publica?slug=...
 * NUNCA consulta nem expõe a tabela integracoes
 */

const { supabaseRequest, getLojaPorSlug, getEnvConfig } = require('./_supabase');

const DEFAULT_FALLBACK_CONFIG = {
  nomeLoja: 'Mimi Ofertas',
  slogan: 'Os melhores achadinhos da Shopee selecionados para você',
  logoUrl: '',
  cores: {
    primaria: '#ee4d2d',
    secundaria: '#ff7337',
    fundo: '#f8fafc',
    texto: '#0f172a',
    botaoTexto: '#ffffff'
  }
};

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const { supabaseUrl, serviceRoleKey } = getEnvConfig();

  const slugParam = (req.query?.slug || req.query?.loja || '').trim();

  // Fallback caso variáveis do Supabase não estejam preenchidas
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(200).json({
      ok: true,
      loja: {
        id: null,
        slug: slugParam || 'mimi-ofertas'
      },
      config: DEFAULT_FALLBACK_CONFIG,
      produtos: [],
      aviso: 'Supabase não configurado. Exibindo configuração padrão local.'
    });
  }

  try {
    const loja = await getLojaPorSlug(slugParam);

    // Consulta apenas os produtos ativos da loja
    const produtosRaw = await supabaseRequest(
      `/rest/v1/produtos?loja_id=eq.${encodeURIComponent(loja.id)}&ativo=eq.true&order=criado_em.desc&select=id,external_id,titulo,preco,preco_original,desconto,nota,vendas,categoria,imagem,link_afiliado,criado_em`
    );

    const produtos = (produtosRaw || []).map(p => ({
      id: String(p.external_id || p.id),
      db_id: p.id,
      titulo: p.titulo || 'Achadinho Shopee',
      preco: parseFloat(p.preco || 0),
      preco_original: parseFloat(p.preco_original || p.preco || 0),
      desconto: parseInt(p.desconto || 0, 10),
      nota: parseFloat(p.nota || 4.8),
      vendas: parseInt(p.vendas || 0, 10),
      categoria: (p.categoria || 'casa').toLowerCase(),
      imagem: p.imagem || '',
      link_afiliado: p.link_afiliado || '',
      criado_em: p.criado_em
    }));

    const config = {
      nomeLoja: loja.nome_loja || DEFAULT_FALLBACK_CONFIG.nomeLoja,
      slogan: loja.slogan || DEFAULT_FALLBACK_CONFIG.slogan,
      logoUrl: loja.logo_url || '',
      cores: {
        ...DEFAULT_FALLBACK_CONFIG.cores,
        ...(loja.cores || {})
      }
    };

    return res.status(200).json({
      ok: true,
      loja: {
        id: loja.id,
        slug: loja.slug
      },
      config,
      produtos
    });
  } catch (err) {
    console.error('Erro em loja-publica:', err.message);
    return res.status(500).json({
      ok: false,
      error: `Erro ao consultar loja pública: ${err.message}`
    });
  }
};
