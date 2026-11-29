/**
 * API de Salvamento de Configuração White-Label
 * Migrado para PostgreSQL via Supabase REST API nativa
 */

const fs = require('fs');
const path = require('path');
const { supabaseRequest, getLojaPorSlug, getEnvConfig } = require('./_supabase');

function checkAuth(req) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const providedPassword = req.headers['x-admin-password'] || req.headers['X-Admin-Password'];
  if (!adminPassword || providedPassword !== adminPassword) {
    return false;
  }
  return true;
}

const DEFAULT_CONFIG = {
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

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

function sanitizeText(str, maxLength = 100) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLength);
}

function sanitizeHexColor(color, fallback) {
  if (typeof color === 'string') {
    const trimmed = color.trim().toLowerCase();
    if (HEX_COLOR_REGEX.test(trimmed)) {
      return trimmed;
    }
  }
  return fallback;
}

async function uploadToImgBB(base64Image, apiKey) {
  const cleanBase64 = base64Image.replace(/^data:image\/[a-zA-Z+]+;base64,/, '');
  const formData = new URLSearchParams();
  formData.append('image', cleanBase64);

  const res = await fetch(`https://api.imgbb.com/1/upload?key=${apiKey}`, {
    method: 'POST',
    body: formData
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Falha no upload para o ImgBB (${res.status}): ${errText}`);
  }

  const data = await res.json();
  if (data?.data?.url) {
    return data.data.url;
  }
  throw new Error('ImgBB não retornou uma URL válida para a imagem.');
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
  const slugParam = (req.query?.slug || req.query?.loja || '').trim();

  // GET: Consultar configuração atual
  if (req.method === 'GET') {
    if (!supabaseUrl || !serviceRoleKey) {
      return res.status(200).json({ ok: true, config: DEFAULT_CONFIG });
    }

    try {
      const loja = await getLojaPorSlug(slugParam);
      const config = {
        nomeLoja: loja.nome_loja || DEFAULT_CONFIG.nomeLoja,
        slogan: loja.slogan || DEFAULT_CONFIG.slogan,
        logoUrl: loja.logo_url || '',
        cores: {
          ...DEFAULT_CONFIG.cores,
          ...(loja.cores || {})
        }
      };
      return res.status(200).json({ ok: true, config });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao buscar config da loja: ${err.message}` });
    }
  }

  // POST: Atualizar configuração no Supabase
  if (req.method === 'POST') {
    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

      const nomeLoja = sanitizeText(body.nomeLoja || DEFAULT_CONFIG.nomeLoja, 50);
      const slogan = sanitizeText(body.slogan || DEFAULT_CONFIG.slogan, 120);

      let finalLogoUrl = '';
      if (typeof body.logoUrl === 'string' && (body.logoUrl.startsWith('http://') || body.logoUrl.startsWith('https://'))) {
        finalLogoUrl = body.logoUrl.trim();
      }

      // Processamento de upload de logo (logoBase64)
      if (body.logoBase64 && typeof body.logoBase64 === 'string') {
        const imgbbKey = process.env.IMGBB_API_KEY;
        if (imgbbKey) {
          try {
            finalLogoUrl = await uploadToImgBB(body.logoBase64, imgbbKey);
          } catch (uploadErr) {
            console.warn('Aviso: Falha no ImgBB, aplicando fallback:', uploadErr.message);
            if (body.logoBase64.length <= 300000) {
              finalLogoUrl = body.logoBase64;
            }
          }
        } else {
          // Sem IMGBB_API_KEY: armazena imagem otimizada em base64 (limite ~200KB / 300.000 chars)
          if (body.logoBase64.length <= 300000) {
            finalLogoUrl = body.logoBase64;
          } else {
            return res.status(400).json({
              error: 'Imagem da logo excede 200KB. Reduza as dimensões da imagem ou utilize uma URL pública.'
            });
          }
        }
      } else if (body.removerLogo === true || body.logoUrl === '') {
        finalLogoUrl = '';
      }

      const inputCores = body.cores || {};
      const cores = {
        primaria: sanitizeHexColor(inputCores.primaria, DEFAULT_CONFIG.cores.primaria),
        secundaria: sanitizeHexColor(inputCores.secundaria, DEFAULT_CONFIG.cores.secundaria),
        fundo: sanitizeHexColor(inputCores.fundo, DEFAULT_CONFIG.cores.fundo),
        texto: sanitizeHexColor(inputCores.texto, DEFAULT_CONFIG.cores.texto),
        botaoTexto: sanitizeHexColor(inputCores.botaoTexto, DEFAULT_CONFIG.cores.botaoTexto)
      };

      const novaConfig = {
        nomeLoja,
        slogan,
        logoUrl: finalLogoUrl,
        cores
      };

      // Atualiza arquivo local data/config.json se disponível
      try {
        const localPath = path.join(process.cwd(), 'data', 'config.json');
        if (fs.existsSync(localPath)) {
          fs.writeFileSync(localPath, JSON.stringify(novaConfig, null, 2), 'utf-8');
        }
      } catch (_) {}

      // Gravação no Supabase
      if (!supabaseUrl || !serviceRoleKey) {
        return res.status(200).json({
          ok: true,
          config: novaConfig,
          aviso: 'Salvo localmente. Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para persistência em nuvem.'
        });
      }

      const loja = await getLojaPorSlug(slugParam);

      await supabaseRequest(
        `/rest/v1/lojas?id=eq.${encodeURIComponent(loja.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Prefer': 'return=representation'
          },
          body: JSON.stringify({
            nome_loja: nomeLoja,
            slogan: slogan,
            logo_url: finalLogoUrl,
            cores: cores,
            atualizado_em: new Date().toISOString()
          })
        }
      );

      return res.status(200).json({
        ok: true,
        config: novaConfig,
        message: 'Personalização atualizada com sucesso no banco Supabase em tempo real!'
      });
    } catch (err) {
      console.error('Erro em salvar-config:', err.message);
      return res.status(500).json({
        error: `Erro ao salvar configuração no Supabase: ${err.message}`
      });
    }
  }

  return res.status(405).json({ error: 'Método não permitido.' });
};
