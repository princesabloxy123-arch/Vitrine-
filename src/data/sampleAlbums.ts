import type { PresentationAlbum } from '../types/album';

export const HERO_PREVIEW_IMAGE = '/src/assets/images/album_spread_hero_1797263263997.jpg';

export const SAMPLE_ALBUM: PresentationAlbum = {
  id: 'sample-atelier-nord',
  siteName: 'Atelier Nord',
  domain: 'ateliernord.exemplo.br',
  sourceUrl: 'https://ateliernord.exemplo.br',
  tagline: 'Arquitetura contemporânea, acústica de precisão e espaços de permanência.',
  style: 'editorial',
  accentColor: '#2563EB',
  coverImage: '/src/assets/images/showcase_architecture_site_1797263263891.jpg',
  extractedImages: [
    '/src/assets/images/showcase_architecture_site_1797263263891.jpg',
    '/src/assets/images/showcase_product_studio_1797263264035.jpg',
    '/src/assets/images/album_spread_hero_1797263263997.jpg',
  ],
  createdAt: '2026-12-14T10:00:00.000Z',
  slides: [
    {
      id: 'sample-1',
      pageNumber: 1,
      layout: 'cover',
      kicker: 'Capa do Álbum',
      title: 'Atelier Nord — Arquitetura & Design de Produto',
      subtitle: 'Esta imagem abre o álbum mostrando o pavilhão principal integrado ao espelho d’água.',
      body: 'O que nossa plataforma entrega de melhor começa pela integração entre arquitetura silenciosa, luz natural calculada e execução técnica sem excessos.',
      bullets: [
        'Projetos autorais com foco em eficiência térmica e iluminação natural',
        'Materiais aparentes de alta durabilidade e baixa manutenção',
        'Acompanhamento completo do estudo preliminar à entrega final',
      ],
      imageUrl: '/src/assets/images/showcase_architecture_site_1797263263891.jpg',
      imageCaption: 'Pavilhão Mirante: concreto aparente, vidro estrutural e espelho d’água ao entardecer.',
    },
    {
      id: 'sample-2',
      pageNumber: 2,
      layout: 'overview',
      kicker: 'Visão Geral',
      title: 'Documentação clara do papel ao modelo digital',
      subtitle: 'Na foto, o caderno técnico impresso lado a lado com a prancha interativa em tablet.',
      body: 'Nosso maior diferencial é transformar decisões complexas de engenharia em apresentações visuais diretas, permitindo que clientes e parceiros aprovem cada etapa com segurança.',
      bullets: [
        'Pranchas executivas compatíveis com BIM e leitura em campo',
        'Cronograma físico-financeiro transparente desde o primeiro encontro',
        'Comunicação unificada entre arquitetura, obra e fornecedores',
      ],
      imageUrl: '/src/assets/images/album_spread_hero_1797263263997.jpg',
      imageCaption: 'Cadernos técnicos abertos e visualização isométrica digital na mesa de estúdio.',
    },
    {
      id: 'sample-3',
      pageNumber: 3,
      layout: 'highlights',
      kicker: 'O Que Temos de Melhor',
      title: 'Precisão industrial aplicada ao som e ao tato',
      subtitle: 'A fotografia destaca nossa linha própria em alumínio escovado e cerâmica fosca.',
      body: 'Cada componente mostrado na foto nasce para unir acústica limpa e durabilidade, traduzindo os três pilares que diferenciam nossa plataforma no mercado.',
      bullets: [
        'Usinagem em alumínio maciço sem peças descartáveis',
        'Controles táteis intuitivos pensados para uso diário contínuo',
        'Integração direta com ambientes minimalistas',
      ],
      highlights: [
        {
          title: 'Arquitetura Modular',
          description: 'Estruturas pré-dimensionadas que reduzem prazo de obra e desperdício de materiais.',
        },
        {
          title: 'Engenharia Acústica',
          description: 'Tratamento sonoro nativo incorporado às superfícies e equipamentos do espaço.',
        },
        {
          title: 'Acabamento de Precisão',
          description: 'Metais escovados e pedras naturais selecionados para envelhecer com elegância.',
        },
      ],
      imageUrl: '/src/assets/images/showcase_product_studio_1797263264035.jpg',
      imageCaption: 'Amplificador e controlador sem fio em alumínio e cerâmica sobre pedra natural.',
    },
    {
      id: 'sample-4',
      pageNumber: 4,
      layout: 'gallery',
      kicker: 'Vitrine Visual',
      title: 'Luz natural, vidro e conforto em escala real',
      subtitle: 'Nesta foto, a fachada envidraçada reflete o entorno e amplia a sensação de amplitude.',
      body: 'Mais do que estética, o projeto mostrado na imagem garante ventilação cruzada constante e proteção solar calibrada, entregando o melhor do conforto passivo.',
      bullets: [
        'Vidros de controle térmico com transparência neutra',
        'Beiral em balanço calculado para sombreamento nos horários de pico',
        'Integração contínua entre sala interna, terraço e jardim',
      ],
      imageUrl: '/src/assets/images/showcase_architecture_site_1797263263891.jpg',
      imageCaption: 'Detalhe da fachada envidraçada e reflexo direto sobre a lâmina d’água.',
    },
    {
      id: 'sample-5',
      pageNumber: 5,
      layout: 'metrics',
      kicker: 'Dados e Qualidade',
      title: 'Resultados que sustentam cada entrega',
      subtitle: 'A imagem ilustra o rigor de especificação por trás dos nossos números de operação.',
      body: 'Cada projeto e equipamento documentado na plataforma segue métricas claras de prazo, entrega técnica e longevidade operacional.',
      bullets: [
        'Atendimento completo para projetos residenciais e corporativos',
        'Memoriais técnicos padronizados prontos para licenciamento',
      ],
      metrics: [
        {
          value: '18 anos',
          label: 'Prática contínua',
          detail: 'Experiência consolidada em arquitetura e objetos industriais.',
        },
        {
          value: '42 obras',
          label: 'Espaços entregues',
          detail: 'Execução integral com acompanhamento técnico em campo.',
        },
        {
          value: '100%',
          label: 'Documentação BIM',
          detail: 'Pranchas executivas e cadernos unificados em um só lugar.',
        },
      ],
      imageUrl: '/src/assets/images/album_spread_hero_1797263263997.jpg',
      imageCaption: 'Pranchas técnicas e plantas baixas utilizadas no controle de qualidade.',
    },
    {
      id: 'sample-6',
      pageNumber: 6,
      layout: 'cta',
      kicker: 'Encerramento',
      title: 'Tudo pronto para apresentar e baixar',
      subtitle: 'Esta imagem resume a união entre hardware de precisão e design funcional.',
      body: 'Cole o link de qualquer site acima para gerar um álbum como este com as fotos reais do site e textos explicando cada imagem e o que a plataforma oferece de melhor.',
      bullets: [
        'Álbum completo em PDF 16:9 pronto para enviar aos clientes',
        'Pacote de imagens PNG em alta definição e versão HTML interativa',
        'Edição livre de títulos e descrições antes do download',
      ],
      imageUrl: '/src/assets/images/showcase_product_studio_1797263264035.jpg',
      imageCaption: 'Equipamentos Audionica em exposição sobre base mineral.',
    },
  ],
};

export const QUICK_EXAMPLE_URLS = [
  { label: 'Stripe', url: 'https://stripe.com' },
  { label: 'Linear', url: 'https://linear.app' },
  { label: 'Notion', url: 'https://www.notion.so' },
];
