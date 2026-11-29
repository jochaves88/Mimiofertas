/**
 * Mimi Ofertas - Motor de Tema Dinâmico e White-Label
 * Suporte a anti-FOUC, carregamento em paralelo, variáveis CSS e sincronização com DOM
 */

(function () {
  const STORAGE_KEY = 'mimi_site_config';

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

  function hexToRgb(hex) {
    if (!hex || typeof hex !== 'string') return { r: 238, g: 77, b: 45 };
    let clean = hex.replace('#', '').trim();
    if (clean.length === 3) {
      clean = clean.split('').map(c => c + c).join('');
    }
    const num = parseInt(clean, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255
    };
  }

  function calcularLuminancia(hex) {
    const { r, g, b } = hexToRgb(hex);
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  }

  function getContrasteTexto(hexFundo) {
    return calcularLuminancia(hexFundo) > 0.6 ? '#0f172a' : '#ffffff';
  }

  let activeConfig = { ...DEFAULT_CONFIG };

  function aplicarVariaveisCSS(config) {
    if (!config || !config.cores) return;
    const cores = config.cores;
    const primariaRgb = hexToRgb(cores.primaria);
    const secundariaRgb = hexToRgb(cores.secundaria);
    const botaoTexto = cores.botaoTexto || getContrasteTexto(cores.primaria);

    let styleEl = document.getElementById('mimi-theme-dynamic-styles');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'mimi-theme-dynamic-styles';
      document.head.appendChild(styleEl);
    }

    styleEl.innerHTML = `
      :root {
        --cor-primaria: ${cores.primaria};
        --cor-secundaria: ${cores.secundaria};
        --cor-fundo: ${cores.fundo};
        --cor-texto: ${cores.texto};
        --cor-botao-texto: ${botaoTexto};
        --cor-primaria-rgb: ${primariaRgb.r}, ${primariaRgb.g}, ${primariaRgb.b};
        --cor-secundaria-rgb: ${secundariaRgb.r}, ${secundariaRgb.g}, ${secundariaRgb.b};
      }

      /* Fundo e textos das páginas públicas */
      body:not(.painel-page) {
        background-color: var(--cor-fundo);
        color: var(--cor-texto);
      }

      /* Gradientes do Hero e Top Banner */
      .bg-gradient-to-br.from-orange-600.via-orange-500.to-amber-500,
      .bg-gradient-to-r.from-orange-600.via-amber-500.to-orange-500,
      .bg-gradient-to-r.from-orange-600.to-amber-500,
      .bg-gradient-to-tr.from-orange-600.to-amber-400,
      .bg-gradient-to-tr.from-orange-500.to-amber-400 {
        background: linear-gradient(135deg, var(--cor-primaria) 0%, var(--cor-secundaria) 100%) !important;
      }

      /* Cores de texto primárias */
      .text-orange-600,
      .text-orange-500,
      .text-orange-700 {
        color: var(--cor-primaria) !important;
      }
      .hover\\:text-orange-600:hover,
      .hover\\:text-orange-500:hover,
      .hover\\:text-orange-400:hover {
        color: var(--cor-primaria) !important;
      }

      /* Backgrounds primários */
      .bg-orange-600,
      .bg-orange-500 {
        background-color: var(--cor-primaria) !important;
        color: var(--cor-botao-texto) !important;
      }
      .hover\\:bg-orange-700:hover,
      .hover\\:bg-orange-600:hover {
        filter: brightness(0.92);
      }

      /* Tons claros de destaque */
      .bg-orange-50 {
        background-color: rgba(var(--cor-primaria-rgb), 0.08) !important;
      }
      .bg-orange-100 {
        background-color: rgba(var(--cor-primaria-rgb), 0.16) !important;
      }

      /* Bordas */
      .border-orange-500,
      .border-orange-600 {
        border-color: var(--cor-primaria) !important;
      }
      .border-orange-100,
      .border-orange-200 {
        border-color: rgba(var(--cor-primaria-rgb), 0.22) !important;
      }

      /* Foco e Sombras */
      .focus\\:ring-orange-500:focus {
        --tw-ring-color: var(--cor-primaria) !important;
      }
      .shadow-orange-500\\/20,
      .shadow-orange-500\\/25,
      .shadow-orange-500\\/30,
      .shadow-orange-600\\/30 {
        --tw-shadow-color: rgba(var(--cor-primaria-rgb), 0.25) !important;
      }

      /* Classes utilitárias temáticas diretas */
      .theme-btn-primario {
        background-color: var(--cor-primaria) !important;
        color: var(--cor-botao-texto) !important;
      }
      .theme-texto-primario {
        color: var(--cor-primaria) !important;
      }
      .theme-texto-secundario {
        color: var(--cor-secundaria) !important;
      }
    `;
  }

  function atualizarFavicon(logoUrl, corPrimaria) {
    let favicon = document.querySelector("link[rel*='icon']");
    if (!favicon) {
      favicon = document.createElement('link');
      favicon.rel = 'icon';
      document.head.appendChild(favicon);
    }

    if (logoUrl) {
      favicon.href = logoUrl;
      favicon.type = 'image/png';
    } else {
      const corHex = encodeURIComponent(corPrimaria || '#ee4d2d');
      favicon.href = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='${corHex}'><path d='M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z'/></svg>`;
      favicon.type = 'image/svg+xml';
    }
  }

  function atualizarTitulo(nomeLoja) {
    if (!nomeLoja) return;
    const currentTitle = document.title;
    if (currentTitle.includes('Mimi Ofertas')) {
      document.title = currentTitle.replace(/Mimi Ofertas/g, nomeLoja);
    }
  }

  function atualizarDOM(config = activeConfig) {
    if (!config) return;

    // Atualiza elementos de texto do nome da loja
    const nameElements = document.querySelectorAll('[data-brand-name]');
    nameElements.forEach(el => {
      el.textContent = config.nomeLoja || DEFAULT_CONFIG.nomeLoja;
    });

    // Atualiza elementos de slogan
    const sloganElements = document.querySelectorAll('[data-brand-slogan]');
    sloganElements.forEach(el => {
      el.textContent = config.slogan || DEFAULT_CONFIG.slogan;
    });

    // Atualiza logotipo
    const logoContainers = document.querySelectorAll('[data-brand-logo]');
    logoContainers.forEach(container => {
      if (config.logoUrl) {
        container.innerHTML = `
          <img 
            src="${config.logoUrl}" 
            alt="${config.nomeLoja || 'Logo'}" 
            class="h-8 sm:h-10 max-w-[130px] sm:max-w-[180px] object-contain rounded-md"
            loading="eager"
          />
        `;
      } else {
        // Fallback limpo com badge e ícone original
        container.innerHTML = `
          <div class="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-orange-600 to-amber-400 flex items-center justify-center text-white shadow-md shadow-orange-500/20 group-hover:scale-105 transition-transform duration-200">
            <svg class="w-4 h-4 sm:w-5 sm:h-5" fill="currentColor" viewBox="0 0 24 24">
              <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
            </svg>
          </div>
        `;
      }
    });

    atualizarTitulo(config.nomeLoja);
    atualizarFavicon(config.logoUrl, config.cores?.primaria);
  }

  function aplicarTema(config, salvarLocal = true) {
    if (!config) return;
    activeConfig = {
      ...DEFAULT_CONFIG,
      ...config,
      cores: {
        ...DEFAULT_CONFIG.cores,
        ...(config.cores || {})
      }
    };

    aplicarVariaveisCSS(activeConfig);
    atualizarDOM(activeConfig);

    if (salvarLocal) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(activeConfig));
      } catch (e) {
        // Ignora erro de cota no localStorage
      }
    }
  }

  // Anti-FOUC Imediato: ler localStorage
  try {
    const salvo = localStorage.getItem(STORAGE_KEY);
    if (salvo) {
      const parsed = JSON.parse(salvo);
      aplicarTema(parsed, false);
    } else {
      aplicarVariaveisCSS(DEFAULT_CONFIG);
    }
  } catch (e) {
    aplicarVariaveisCSS(DEFAULT_CONFIG);
  }

  // Busca em paralelo /api/loja-publica para sincronizar atualizações em tempo real
  async function carregarConfigRemota() {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const slug = urlParams.get('loja') || urlParams.get('slug') || '';
      const qs = slug ? `?slug=${encodeURIComponent(slug)}&t=${Date.now()}` : `?t=${Date.now()}`;
      const url = `/api/loja-publica${qs}`;

      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        const remoteConfig = data.config || (data.cores ? data : null);
        if (remoteConfig && remoteConfig.cores) {
          aplicarTema(remoteConfig, true);
        }
      }
    } catch (e) {
      // Falha silenciosa de rede em modo offline ou deploy preliminar
    }
  }

  // Execução na carga do documento
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      atualizarDOM();
      carregarConfigRemota();
    });
  } else {
    atualizarDOM();
    carregarConfigRemota();
  }

  // Expõe API para ser chamada por components.js e painel.js
  window.MimiTema = {
    DEFAULT_CONFIG,
    getConfig: () => ({ ...activeConfig }),
    aplicarTema,
    atualizarDOM,
    hexToRgb,
    calcularLuminancia,
    getContrasteTexto,
    carregarConfigRemota
  };
})();
