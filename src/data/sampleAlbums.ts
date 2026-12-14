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
      kicker: 'Álbum de Apresentação',
      title: 'Atelier Nord — Arquitetura & Design de Produto',
      subtitle: 'Do pavilhão residencial ao hardware acústico de estúdio.',
      body: 'Síntese editorial gerada automaticamente a partir da estrutura, imagens e narrativa do site.',
      bullets: [
        'Projetos residenciais e culturais de baixa pegada ambiental',
        'Linha própria de dispositivos de áudio em alumínio escovado',
        'Documentação técnica completa para clientes e parceiros',
      ],
      imageUrl: '/src/assets/images/showcase_architecture_site_1797263263891.jpg',
      imageCaption: 'Pavilhão Mirante — concreto aparente e espelho d’água',
    },
    {
      id: 'sample-2',
      pageNumber: 2,
      layout: 'overview',
      kicker: 'Visão Geral',
      title: 'Espaços silenciosos construídos com precisão industrial',
      subtitle: 'Como o estúdio integra arquitetura, luz natural e engenharia de materiais.',
      body: 'O Atelier Nord atua na interseção entre arquitetura contemporânea e design industrial. Cada entrega combina estudo solar rigoroso, materiais duráveis sem revestimentos artificiais e integração acústica nativa.',
      bullets: [
        'Levantamento topográfico e modelagem térmica antes do anteprojeto',
        'Especificação direta com fornecedores de concreto, vidro e madeira certificada',
        'Acompanhamento de obra até a entrega final das chaves',
      ],
      imageUrl: '/src/assets/images/album_spread_hero_1797263263997.jpg',
      imageCaption: 'Cadernos técnicos e pranchas executivas',
    },
    {
      id: 'sample-3',
      pageNumber: 3,
      layout: 'highlights',
      kicker: 'Pilares do Estúdio',
      title: 'Quatro frentes que definem cada entrega',
      subtitle: 'Estrutura clara para apresentar serviços e diferenciais em reuniões.',
      body: 'Cada bloco abaixo resume os principais argumentos extraídos da página inicial e das seções de portfólio.',
      bullets: [
        'Clareza construtiva desde o primeiro estudo',
        'Integração entre ambiente físico e acústica',
      ],
      highlights: [
        {
          title: 'Arquitetura Modular',
          description: 'Estruturas pré-dimensionadas que reduzem o tempo de canteiro e desperdício de material.',
        },
        {
          title: 'Engenharia Acústica',
          description: 'Tratamento sonoro invisível incorporado diretamente às superfícies e mobiliário fixo.',
        },
        {
          title: 'Design de Hardware',
          description: 'Sistemas de áudio em alumínio usinado e cerâmica fosca projetados para longa vida útil.',
        },
        {
          title: 'Eficiência Passiva',
          description: 'Ventilação cruzada e sombreamento calculados para conforto térmico o ano inteiro.',
        },
      ],
    },
    {
      id: 'sample-4',
      pageNumber: 4,
      layout: 'gallery',
      kicker: 'Vitrine Visual',
      title: 'Objetos e superfícies em escala real',
      subtitle: 'Seleção visual capturada diretamente do portfólio digital.',
      body: 'Além das edificações, a divisão industrial desenvolve amplificadores e controladores táteis pensados para dialogar com ambientes minimalistas.',
      bullets: [
        'Chassi em alumínio escovado com controle rotativo de alta precisão',
        'Módulo sem fio em cerâmica mineral fosca com tela OLED monocromática',
        'Documentação pronta para catálogos e apresentações comerciais',
      ],
      imageUrl: '/src/assets/images/showcase_product_studio_1797263264035.jpg',
      imageCaption: 'Linha Audionica Model One sobre pedra natural',
    },
    {
      id: 'sample-5',
      pageNumber: 5,
      layout: 'metrics',
      kicker: 'Especificações',
      title: 'Panorama operacional e alcance',
      subtitle: 'Indicadores objetivos extraídos da estrutura do website.',
      body: 'Ideal para encerrar a leitura executiva com dados concretos de atuação, prazos médios e formatos de entrega.',
      bullets: [
        'Atendimento presencial e remoto em projetos internacionais',
        'Entregáveis digitais compatíveis com BIM e fabricação CNC',
      ],
      metrics: [
        {
          value: '18 anos',
          label: 'Prática contínua',
          detail: 'Projetos residenciais, culturais e objetos industriais.',
        },
        {
          value: '42 obras',
          label: 'Espaços entregues',
          detail: 'Execução integral com acompanhamento técnico.',
        },
        {
          value: '100%',
          label: 'Documentação BIM',
          detail: 'Pranchas executivas e memoriais descritivos unificados.',
        },
        {
          value: '6 semanas',
          label: 'Estudo preliminar',
          detail: 'Do briefing inicial ao caderno conceitual aprovado.',
        },
      ],
    },
    {
      id: 'sample-6',
      pageNumber: 6,
      layout: 'cta',
      kicker: 'Próximos Passos',
      title: 'Pronto para apresentar ou baixar em qualquer formato',
      subtitle: 'Cole o link do seu site acima para substituir este modelo pelo seu álbum real.',
      body: 'Todos os textos desta visualização podem ser editados antes do download em PDF widescreen, pacote de imagens PNG ou álbum HTML interativo.',
      bullets: [
        'PDF em alta definição 16:9 pronto para envio por e-mail ou WhatsApp',
        'Pacote ZIP com todas as páginas em PNG 1920×1080',
        'Arquivo HTML único para apresentação offline em qualquer navegador',
      ],
    },
  ],
};

export const QUICK_EXAMPLE_URLS = [
  { label: 'Stripe', url: 'https://stripe.com' },
  { label: 'Linear', url: 'https://linear.app' },
  { label: 'Notion', url: 'https://www.notion.so' },
];
