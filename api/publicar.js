/**
 * API de Publicação e Gestão de Produtos (Vercel Serverless Function)
 * Migrado para PostgreSQL via Supabase REST API nativa
 */

const { supabaseRequest, getLojaPorSlug, getEnvConfig } = require('./_supabase');

function checkAuth(req) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const providedPassword = req.headers['x-admin-password'] || req.headers['X-Admin-Password'];
  if (!adminPassword || providedPassword !== adminPassword) {
    return false;
  }
  return true;
}

function formatarProdutoParaFrontend(p) {
  return {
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
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-admin-password, X-Admin-Password');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ ok: true });
  }

  if (!checkAuth(req)) {
    return res.status(401).json({ error: 'Não autorizado. Senha inválida.' });
  }

  const { supabaseUrl, serviceRoleKey } = getEnvConfig();
  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      error: 'SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY não configuradas no ambiente da Vercel.'
    });
  }

  try {
    const slug = (req.query?.slug || req.query?.loja || '').trim();
    const loja = await getLojaPorSlug(slug);

    // GET: Retornar produtos atuais do Supabase
    if (req.method === 'GET') {
      const produtosRaw = await supabaseRequest(
        `/rest/v1/produtos?loja_id=eq.${encodeURIComponent(loja.id)}&ativo=eq.true&order=criado_em.desc`
      );

      const produtos = (produtosRaw || []).map(formatarProdutoParaFrontend);

      return res.status(200).json({
        success: true,
        totalProdutos: produtos.length,
        produtos
      });
    }

    // POST: Adicionar / Remover / Excluir em Lote / Limpar Tudo
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
      const action = body.action || 'adicionar';

      // 1. Remover item individual
      if (action === 'remover') {
        const idParaRemover = String(body.id || body.external_id || '').trim();
        if (!idParaRemover) {
          return res.status(400).json({ error: 'ID do produto é obrigatório para remoção.' });
        }

        await supabaseRequest(
          `/rest/v1/produtos?loja_id=eq.${encodeURIComponent(loja.id)}&or=(external_id.eq.${encodeURIComponent(idParaRemover)},id.eq.${encodeURIComponent(idParaRemover)})`,
          { method: 'DELETE' }
        );

        return res.status(200).json({
          success: true,
          message: `Produto ${idParaRemover} removido com sucesso em tempo real.`
        });
      }

      // 2. Remover em lote
      if (action === 'remover_lote') {
        const idsParaRemover = Array.isArray(body.ids) ? body.ids.map(String).filter(Boolean) : [];
        if (idsParaRemover.length === 0) {
          return res.status(400).json({ error: 'Array de IDs é obrigatório para remoção em lote.' });
        }

        const idsEncoded = idsParaRemover.map(encodeURIComponent).join(',');
        await supabaseRequest(
          `/rest/v1/produtos?loja_id=eq.${encodeURIComponent(loja.id)}&or=(external_id.in.(${idsEncoded}),id.in.(${idsEncoded}))`,
          { method: 'DELETE' }
        );

        return res.status(200).json({
          success: true,
          message: `${idsParaRemover.length} produtos removidos com sucesso em tempo real.`,
          removedCount: idsParaRemover.length
        });
      }

      // 3. Limpar todos os produtos da loja
      if (action === 'limpar_tudo') {
        await supabaseRequest(
          `/rest/v1/produtos?loja_id=eq.${encodeURIComponent(loja.id)}`,
          { method: 'DELETE' }
        );

        return res.status(200).json({
          success: true,
          message: 'Todos os produtos da vitrine foram removidos em tempo real.'
        });
      }

      // 4. Publicar / Adicionar / Atualizar (Upsert via merge-duplicates)
      const itensParaAdicionar = Array.isArray(body.produtos) ? body.produtos : [body.produto].filter(Boolean);
      if (itensParaAdicionar.length === 0) {
        return res.status(400).json({ error: 'Nenhum produto enviado para publicação.' });
      }

      const produtosParaSalvar = itensParaAdicionar.map(item => {
        const preco = parseFloat(item.preco ?? item.priceMin ?? 0);
        const precoOriginal = parseFloat(item.preco_original ?? (preco * 1.5).toFixed(2));
        const descontoCalculado = precoOriginal > preco
          ? Math.round(((precoOriginal - preco) / precoOriginal) * 100)
          : 30;

        const externalId = String(
          item.external_id || item.id || item.itemId || `shopee-${Date.now()}-${Math.floor(Math.random() * 1000)}`
        );

        return {
          loja_id: loja.id,
          external_id: externalId,
          titulo: item.titulo || item.productName || 'Achadinho Shopee',
          preco,
          preco_original: precoOriginal,
          desconto: parseInt(item.desconto ?? descontoCalculado, 10),
          nota: parseFloat(item.nota ?? item.ratingStar ?? 4.8),
          vendas: parseInt(item.vendas ?? item.sales ?? 100, 10),
          categoria: (item.categoria || 'casa').toLowerCase(),
          imagem: item.imagem || item.imageUrl || '',
          link_afiliado: item.link_afiliado || item.offerLink || item.productLink || '',
          ativo: true
        };
      });

      // Upsert no Supabase
      const upsertedRaw = await supabaseRequest(
        '/rest/v1/produtos?on_conflict=loja_id,external_id',
        {
          method: 'POST',
          headers: {
            'Prefer': 'resolution=merge-duplicates,return=representation'
          },
          body: JSON.stringify(produtosParaSalvar)
        }
      );

      const produtosSalvos = (upsertedRaw || []).map(formatarProdutoParaFrontend);

      return res.status(200).json({
        success: true,
        message: `${produtosParaSalvar.length} oferta(s) publicada(s) em tempo real!`,
        totalProdutos: produtosSalvos.length,
        produtos: produtosSalvos
      });
    }

    return res.status(405).json({ error: 'Método não suportado' });
  } catch (err) {
    console.error('Erro em api/publicar:', err.message);
    return res.status(500).json({
      error: `Erro ao processar produtos no Supabase: ${err.message}`
    });
  }
};
