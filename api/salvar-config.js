const fs = require('fs');
const path = require('path');

function checkAuth(req) {
  const adminPassword = process.env.ADMIN_PASSWORD;
  const providedPassword = req.headers['x-admin-password'] || req.headers['X-Admin-Password'];
  if (!adminPassword || providedPassword !== adminPassword) {
    return false;
  }
  return true;
}

const GITHUB_REPO = process.env.GITHUB_REPO || 'jochaves88/Mimiofertas';
const GITHUB_BRANCH = process.env.GITHUB_BRANCH || 'main';
const FILE_PATH = 'data/config.json';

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

async function getFileFromGithub(token) {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${FILE_PATH}?ref=${GITHUB_BRANCH}`;
  const res = await fetch(url, {
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'User-Agent': 'MimiOfertas-VercelFunction'
    }
  });

  if (res.status === 404) {
    return { sha: null, config: DEFAULT_CONFIG };
  }

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Erro ao obter arquivo do GitHub (${res.status}): ${errorText}`);
  }

  const data = await res.json();
  const content = Buffer.from(data.content, 'base64').toString('utf-8');
  return {
    sha: data.sha,
    config: JSON.parse(content)
  };
}

async function updateFileOnGithub(token, sha, configData, commitMessage) {
  const url = `https://api.github.com/repos/${GITHUB_REPO}/contents/${FILE_PATH}`;
  const contentBase64 = Buffer.from(JSON.stringify(configData, null, 2), 'utf-8').toString('base64');

  const body = {
    message: commitMessage || 'chore: atualiza personalizacao white-label data/config.json via painel',
    content: contentBase64,
    branch: GITHUB_BRANCH
  };

  if (sha) {
    body.sha = sha;
  }

  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
      'User-Agent': 'MimiOfertas-VercelFunction'
    },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Erro ao comitar no GitHub (${res.status}): ${errorText}`);
  }

  return await res.json();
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

  // GET: Consultar configuração atual
  if (req.method === 'GET') {
    try {
      const token = process.env.GITHUB_TOKEN;
      if (token) {
        const { config } = await getFileFromGithub(token);
        return res.status(200).json({ ok: true, config });
      }

      // Fallback local caso sem token
      const localPath = path.join(process.cwd(), 'data', 'config.json');
      if (fs.existsSync(localPath)) {
        const content = fs.readFileSync(localPath, 'utf-8');
        return res.status(200).json({ ok: true, config: JSON.parse(content) });
      }

      return res.status(200).json({ ok: true, config: DEFAULT_CONFIG });
    } catch (err) {
      return res.status(500).json({ error: `Erro ao buscar config: ${err.message}` });
    }
  }

  // POST: Atualizar configuração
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
            // Fallback se upload falhar: salva base64 se pequeno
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

      // Atualiza arquivo localmente se possível (ex: desenvolvimento local)
      try {
        const localPath = path.join(process.cwd(), 'data', 'config.json');
        fs.writeFileSync(localPath, JSON.stringify(novaConfig, null, 2), 'utf-8');
      } catch (e) {
        // Ignora erro em ambiente serverless readonly
      }

      // Atualização no GitHub para persistência e deploy na Vercel
      const token = process.env.GITHUB_TOKEN;
      if (!token) {
        // Em dev local sem token, retorna ok com a gravação local
        return res.status(200).json({
          ok: true,
          config: novaConfig,
          aviso: 'Salvo localmente. Defina GITHUB_TOKEN na Vercel para deploy automático permanente.'
        });
      }

      const { sha } = await getFileFromGithub(token);
      await updateFileOnGithub(token, sha, novaConfig, `chore: atualiza personalizacao white-label data/config.json via painel`);

      return res.status(200).json({
        ok: true,
        config: novaConfig
      });
    } catch (err) {
      console.error('Erro em salvar-config:', err);
      return res.status(500).json({
        error: `Erro ao salvar configuração: ${err.message}`
      });
    }
  }

  return res.status(405).json({ error: 'Método não permitido.' });
};
