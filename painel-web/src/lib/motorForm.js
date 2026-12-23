/**
 * Formulário de motor do painel, portado do cadastro do app (src/features/motores/cadastro/formulario.ts).
 * Grava os mesmos campos: o subdocumento `bobinagem` e os textos antigos, para o app antigo continuar lendo.
 * O painel não calcula o desenho (o app calcula ao abrir a ficha), então `gruposPorFase`/`bobinasPorGrupo`
 * só ficam quando o enrolamento não mudou.
 */

export const CAMADAS = [
  { valor: 'auto', texto: 'Automático' },
  { valor: 'imb', texto: 'Imbricado' },
  { valor: 'imbc', texto: 'Imbricado com polos' },
  { valor: 'polos', texto: 'Por polos' },
  { valor: 'conc', texto: 'Concêntrico' },
  { valor: 'dupla', texto: 'Dupla camada' },
];

export const NOME_PARTIDA = {
  cp: { titulo: 'Capacitor de partida', texto: 'Capacitor só na partida; sai do circuito pela chave centrífuga.' },
  fd: { titulo: 'Fase dividida', texto: 'Sem capacitor. O auxiliar liga pela chave centrífuga.' },
  psc: { titulo: 'Capacitor permanente', texto: 'Capacitor de trabalho sempre ligado ao auxiliar.' },
  c2: { titulo: 'Dois capacitores', texto: 'Capacitor de partida e de trabalho.' },
  rev: { titulo: 'Reversível', texto: 'Dois enrolamentos iguais; o sentido muda trocando a ligação.' },
};

export const POLOS = [2, 4, 6, 8, 10, 12];

/**
 * Partida do trifásico (igual ao app): direta, estrela-triângulo, série-paralelo, enrolamento parcial (part winding),
 * soft-starter e inversor de frequência. Os nomes ficam na biblioteca (`geometria.NOME_PARTIDA_TRI`).
 */
export const PARTIDAS_TRI = ['dir', 'yd', 'sp', 'pw', 'soft', 'inv'];
/**
 * Tipos especiais (igual ao app): Dahlander de conjugado constante (dc) ou variável (dv), dois enrolamentos (2e),
 * trifásico em rede monofásica com capacitor (st, Steinmetz) e monofásico de polo sombreado (ps).
 */
export const ESPECIAIS = ['dc', 'dv', '2e', 'st', 'ps'];
export const PONTAS = ['3', '6', '9', '12'];
export const RAMOS = ['1', '2', '3', '4'];

/**
 * Como os grupos de cada fase são ligados (igual ao app, pedido do dono em 10/12/2026): série = 6 cabos na caixa,
 * paralelo = 12 cabos. Qualquer outra combinação (3 ou 9 cabos, ramos em paralelo com 6 cabos) é "outro" e
 * continua com as escolhas de pontas e ramos.
 */
export function modoDosGrupos(pontas, ramos) {
  const p = Math.round(numeroDe(pontas)) || 6;
  const r = Math.round(numeroDe(ramos)) || 1;
  if (p === 6 && r === 1) return 'serie';
  if (p === 12 && r <= 2) return 'paralelo';
  return 'outro';
}

/** Os cabos e ramos de cada escolha. */
export const CABOS_DOS_GRUPOS = { serie: { pontas: '6', ramos: '1' }, paralelo: { pontas: '12', ramos: '1' } };
export const MAX_FOTOS_MOTOR = 6;
export const MAX_ETIQUETAS = 30;
export const MAX_LETRAS_ETIQUETA = 40;

/** Campos que o painel muda num motor antigo (sem `bobinagem`): o enrolamento dele só existe em texto. */
export const CAMPOS_DA_PLACA = [
  'marca',
  'modelo',
  'potencia',
  'rotacao',
  'voltagem',
  'frequencia',
  'amperagem',
  'observacoes',
  'videoUrl',
  'tags',
  'fotoPlacaUrl',
  'fotosMotorUrls',
  'pdfMotorUrl',
  'pdfMotorName',
  'pdfMotorId',
];

/** Como limpar um campo que sumiu do formulário (a API não aceita null fora de `bobinagem`). */
const VAZIO = { area: '', auxiliar: { passe: '', espiras: '', fio: '', capacitor: '' }, pdfMotorUrl: '', pdfMotorName: '', pdfMotorId: '' };

export function numeroDe(t) {
  const v = parseFloat(String(t ?? '').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
}

/**
 * Link do vídeo do motor no YouTube (pedido do dono em 09/12/2026). Vazio: ''. Aceita sem "https://" (como se copia
 * da barra do navegador); outro site ou texto solto: null. A API aceita só youtube.com, m., music. e youtu.be.
 */
export function linkDoYoutube(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return '';
  const url = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t.replace(/^\/+/, '')}`;
  const m = /^https?:\/\/((?:www|m|music)\.)?(youtube\.com|youtu\.be)(\/[^\s<>"']+)$/i.exec(url);
  if (!m || url.length > 500) return null;
  return `https://${(m[1] ?? '').toLowerCase()}${m[2].toLowerCase()}${m[3]}`;
}

export const apenasNumero = (t, decimal = false) => String(t ?? '').replace(decimal ? /[^0-9.,]/g : /[^0-9]/g, '');

export function semUnidadeNoFim(x, unidade) {
  return String(x ?? '')
    .trim()
    .replace(new RegExp(`\\s*${unidade}\\.?$`, 'i'), '')
    .trim();
}

export function rotacaoParaCampo(x) {
  return String(x ?? '')
    .replace(/(\d)\.(\d{3})(?!\d)/g, '$1$2')
    .split('/')
    .map((g) => (g.match(/\d+/) ?? [''])[0])
    .filter(Boolean)
    .slice(0, 3)
    .join('/');
}

/** Potência digitada ("5", "1,5", "1/3") em cv. */
export function potenciaEmCv(t) {
  const fr = String(t ?? '').match(/(\d+)\s*\/\s*(\d+)/);
  if (fr && +fr[2] > 0) return +fr[1] / +fr[2];
  return numeroDe(t);
}

/** Polos sugeridos pela rotação e pela frequência (2 × piso(60·f ÷ rpm)). */
export function polosDaRotacao(rotacao, frequencia) {
  const rpm = numeroDe(rotacao);
  const f = numeroDe(frequencia) || 60;
  return rpm > 0 ? Math.max(2, 2 * Math.floor((60 * f) / rpm)) : 0;
}

/**
 * Os polos do cadastro contra a rotação da placa (igual ao app, pedido do dono em 10/12/2026: o motor Nova de 3535 rpm
 * foi salvo com 6 polos e o desenho saiu com 6 grupos de 1 bobina por fase). Devolve os polos certos e o aviso, ou null
 * quando batem, quando falta a rotação ou quando o motor tem duas velocidades. Sem frequência, aceita 60 e 50 Hz.
 */
export function conferirPolos(polos, rotacao, frequencia, especial) {
  const p = Math.round(numeroDe(polos));
  if (!(p >= 2)) return null;
  if (especial && ['dc', 'dv', '2e'].includes(especial)) return null;
  if (/\d\s*\/\s*\d/.test(String(rotacao ?? ''))) return null;
  const rpm = Math.round(numeroDe(rotacao));
  if (!(rpm > 0)) return null;
  const freqs = numeroDe(frequencia) > 0 ? [numeroDe(frequencia)] : [60, 50];
  const possiveis = freqs.map((f) => polosDaRotacao(rpm, f));
  if (possiveis.includes(p)) return null;
  const certos = possiveis[0];
  return {
    certos,
    rpm,
    texto: `Pela rotação da placa (${rpm} rpm), o motor tem ${certos} polos, mas o cadastro está com ${p}. Com os polos errados os passos não cabem e o desenho sai com outros grupos. Troque os polos para ${certos}.`,
  };
}

export function limparEtiquetas(lista) {
  const vistas = new Set();
  const saida = [];
  for (const item of lista) {
    const bruto = typeof item === 'string' ? item : item && typeof item === 'object' && typeof item.label === 'string' ? item.label : '';
    const e = bruto.replace(/\s+/g, ' ').trim().slice(0, MAX_LETRAS_ETIQUETA);
    const chave = e.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (!e || vistas.has(chave)) continue;
    vistas.add(chave);
    saida.push(e);
    if (saida.length >= MAX_ETIQUETAS) break;
  }
  return saida;
}

export function codificarExtras(e) {
  const partes = [];
  if (e.lig) partes.push(`lig=${e.lig}`);
  if (e.ramos) partes.push(`ramos=${e.ramos}`);
  if (e.pontas) partes.push(`pontas=${e.pontas}`);
  if (e.partida) partes.push(`partida=${e.partida}`);
  if (e.rede) partes.push(`rede=${e.rede}`);
  if (e.saida) partes.push(`saida=${e.saida}`);
  if (e.bivolt) partes.push('bivolt=1');
  // Grupos opostos (de frente) nos ramos em paralelo ou nas metades do bivolt; vizinhos é o padrão (igual ao app).
  if (e.dist === 'opostos') partes.push('g=o');
  // Partida do trifásico (direta não ocupa espaço), tipo especial e polos da outra velocidade: cabe em 60 caracteres.
  if (e.pt && e.pt !== 'dir') partes.push(`pt=${e.pt}`);
  if (e.t) partes.push(`t=${e.t}`);
  if (e.t === '2e' && e.p2) partes.push(`p2=${e.p2}`);
  // Fio de alumínio (sem: cobre).
  if (e.al) partes.push('al=1');
  return partes.join(';').slice(0, 60);
}

export function lerExtras(s) {
  const out = {};
  for (const par of String(s ?? '').split(';')) {
    const [k, v] = par.split('=');
    if (!k || v === undefined) continue;
    const n = Number(v);
    if (k === 'lig' && (v === 'D' || v === 'Y')) out.lig = v;
    else if (k === 'ramos' && n > 0) out.ramos = n;
    else if (k === 'pontas' && n > 0) out.pontas = n;
    else if (k === 'partida' && v in NOME_PARTIDA) out.partida = v;
    else if (k === 'rede' && (v === 'fn' || v === 'ff')) out.rede = v;
    else if (k === 'saida' && n > 0) out.saida = n;
    else if (k === 'bivolt') out.bivolt = v === '1';
    else if (k === 'g') out.dist = v === 'o' ? 'opostos' : 'vizinhos';
    else if (k === 'pt' && PARTIDAS_TRI.includes(v)) out.pt = v;
    else if (k === 't' && ESPECIAIS.includes(v)) out.t = v;
    else if (k === 'p2' && n >= 2 && n % 2 === 0) out.p2 = n;
    else if (k === 'al') out.al = v === '1';
  }
  return out;
}

export function formVazio() {
  return {
    marca: '',
    modelo: '',
    potencia: '',
    rotacao: '',
    voltagem: '',
    frequencia: '60',
    fase: 'tri',
    amperagem: '',
    polos: '',
    ranhuras: '',
    diametro: '',
    pacote: '',
    sb: '',
    st: '',
    sh: '',
    camada: 'auto',
    passosTri: [''],
    espirasTri: '',
    espirasTriLista: [''],
    fioTri: { k: '1', awg: '' },
    ligacao: 'D',
    ramos: '1',
    pontas: '6',
    principal: [{ x: '', e: '' }],
    aux: [{ x: '', e: '' }],
    fioPrincipal: { k: '1', awg: '' },
    fioAux: { k: '1', awg: '' },
    partida: 'cp',
    capacitor: '',
    rede: 'fn',
    saida: '6',
    bivolt: false,
    distribuicao: 'vizinhos',
    partidaTri: 'dir',
    especial: '',
    polos2: '',
    aluminio: false,
    ligacaoMono: '',
    observacoes: '',
    video: '',
    etiquetas: [],
    etiquetaNova: '',
    fotoPlaca: null,
    fotos: [],
    pdfUrl: null,
    pdfNome: null,
    pdfId: null,
    acervoId: '',
  };
}

const textoNum = (n) => (n === null || n === undefined || n === '' ? '' : String(n));

/** Fio guardado → campos do formulário. Fio só em mm (cadastro antigo) fica guardado e volta igual. */
function fioDoMotor(f) {
  if (!f) return { k: '1', awg: '' };
  return { k: String(Math.max(1, Math.round(f.quantidade || 1))), awg: f.awg > 0 ? String(Math.round(f.awg)) : '', mm: !(f.awg > 0) && f.mm > 0 ? f.mm : undefined };
}

/** "Ranhura: fundo 3,2 · boca 2 · altura 12 mm" → { sb, st, sh }. */
export function lerArea(area) {
  const m = String(area ?? '').match(/fundo\s*([^·]*?)\s*·\s*boca\s*([^·]*?)\s*·\s*altura\s*([^·]*?)\s*mm/i);
  if (!m) return { sb: '', st: '', sh: '' };
  const limpo = (x) => (x === '—' ? '' : x.trim());
  return { sb: limpo(m[1]), st: limpo(m[2]), sh: limpo(m[3]) };
}

/** Motor guardado (documento cru do banco) → formulário. */
export function formDeMotor(m) {
  const f = formVazio();
  const b = m.bobinagem && typeof m.bobinagem === 'object' ? m.bobinagem : null;
  const freq = String(m.frequencia ?? '');
  Object.assign(f, {
    marca: m.marca ?? '',
    modelo: m.modelo ?? '',
    potencia: semUnidadeNoFim(m.potencia, 'cv'),
    rotacao: rotacaoParaCampo(m.rotacao),
    voltagem: semUnidadeNoFim(m.voltagem, 'v'),
    frequencia: /50/.test(freq) ? '50' : '60',
    amperagem: semUnidadeNoFim(m.amperagem, 'a'),
    diametro: semUnidadeNoFim(m.diametro, 'mm'),
    pacote: semUnidadeNoFim(m.pacote, 'mm'),
    ...lerArea(m.area),
    observacoes: m.observacoes ?? '',
    video: m.videoUrl ?? '',
    etiquetas: limparEtiquetas(Array.isArray(m.tags) ? m.tags : []),
    fotoPlaca: m.fotoPlacaUrl || null,
    fotos: Array.isArray(m.fotosMotorUrls) ? m.fotosMotorUrls.filter(Boolean) : [],
    pdfUrl: m.pdfMotorUrl || null,
    pdfNome: m.pdfMotorName || null,
    pdfId: m.pdfMotorId || null,
    // "3x20 alumínio" no texto antigo do fio também marca o alumínio (igual ao app).
    aluminio: /alum/i.test(String(m.bitolaFio ?? '')),
  });
  if (!b) {
    f.fase = /^\s*(1|mono)/i.test(String(m.fase ?? '')) ? 'mono' : 'tri';
    return f;
  }
  const mono = b.fases === 1;
  const ex = lerExtras(b.ligacao);
  f.fase = mono ? 'mono' : 'tri';
  f.distribuicao = ex.dist === 'opostos' ? 'opostos' : 'vizinhos';
  f.especial = ex.t ?? '';
  f.polos2 = ex.p2 ? String(ex.p2) : '';
  if (ex.al) f.aluminio = true;
  f.partidaTri = !mono && ex.pt ? ex.pt : 'dir';
  f.polos = textoNum(b.polos);
  f.ranhuras = textoNum(b.ranhuras ?? (numeroDe(m.canal) || ''));
  f.camada = CAMADAS.some((c) => c.valor === b.tipoEnrolamento) ? b.tipoEnrolamento : b.camadas === 'dupla' ? 'dupla' : 'auto';
  f.acervoId = b.acervoId ?? '';
  if (mono) {
    const linhas = (passos, espiras) => (passos?.length ? passos.map((x, i) => ({ x: textoNum(x), e: textoNum(espiras?.[i]) })) : [{ x: '', e: '' }]);
    f.principal = linhas(b.passos, b.espiras);
    f.aux = linhas(b.auxiliar?.passos, b.auxiliar?.espiras);
    f.fioPrincipal = fioDoMotor(b.fios?.[0]);
    f.fioAux = fioDoMotor(b.auxiliar?.fios?.[0]);
    f.capacitor = b.auxiliar?.capacitor ?? m.auxiliar?.capacitor ?? '';
    f.partida = ex.partida ?? 'cp';
    f.rede = ex.rede ?? 'fn';
    f.saida = String(ex.saida ?? 6);
    f.bivolt = !!ex.bivolt;
    f.ligacaoMono = String(m.ligacao ?? '').trim();
  } else {
    f.passosTri = b.passos?.length ? b.passos.map(textoNum) : [''];
    f.espirasTri = b.espiras?.[0] > 0 ? String(Math.round(b.espiras[0])) : '';
    // Uma espira por passo quando cada bobina tem as suas (igual ao app); senão só a primeira linha.
    const porPasso = b.passos?.length > 1 && b.espiras?.length === b.passos.length;
    f.espirasTriLista = f.passosTri.map((_, i) => (porPasso ? textoNum(b.espiras[i]) : i === 0 ? f.espirasTri : ''));
    f.fioTri = fioDoMotor(b.fios?.[0]);
    f.ligacao = ex.lig ?? 'D';
    f.ramos = String(ex.ramos ?? 1);
    f.pontas = String(ex.pontas ?? 6);
  }
  return f;
}

/** Cópia para "Duplicar": tudo menos as fotos, o PDF e a origem no acervo. */
export function formParaDuplicar(f) {
  return { ...f, modelo: f.modelo ? `${f.modelo} (cópia)`.slice(0, 200) : '', fotoPlaca: null, fotos: [], pdfUrl: null, pdfNome: null, pdfId: null, acervoId: '' };
}

/* ---------- validação (o erro diz o que fazer) ---------- */

export function validar(f) {
  const e = {};
  if (!f.marca.trim() && !f.modelo.trim()) e.marca = 'Informe a marca ou o modelo para achar o motor depois.';
  if (f.potencia.trim() && !(potenciaEmCv(f.potencia) > 0)) e.potencia = 'Use só números, por exemplo 1,5 ou 1/3.';
  const p = numeroDe(f.polos);
  if (f.polos.trim() && (p < 2 || p > 48 || p % 2 !== 0)) e.polos = 'Os polos são um número par, a partir de 2.';
  const z = numeroDe(f.ranhuras);
  if (f.ranhuras.trim() && (z < 6 || z > 400 || Math.floor(z) !== z)) e.ranhuras = 'Informe o número inteiro de ranhuras (canal), por exemplo 36.';
  if (!e.ranhuras && p && z && f.fase === 'tri' && z % 3 !== 0) e.ranhuras = 'No trifásico as ranhuras dividem por 3. Confira a contagem no estator.';
  const lista = f.fase === 'tri' ? f.passosTri.map((x) => ({ x })) : f.principal;
  lista.forEach((q, i) => {
    if (q.x.trim() && numeroDe(q.x) < 2) e[`passo${i}`] = 'O passo é o número depois do “1:”, e tem que ser 2 ou mais.';
  });
  if (f.fase === 'mono')
    f.aux.forEach((q, i) => {
      if (q.x.trim() && numeroDe(q.x) < 2) e[`aux${i}`] = 'O passo é o número depois do “1:”, e tem que ser 2 ou mais.';
    });
  if (linkDoYoutube(f.video) === null) e.video = 'Cole o link do vídeo no YouTube, por exemplo https://youtu.be/…';
  return e;
}

/* ---------- formulário → corpo da API ---------- */

const inteiros = (l) => l.map((x) => Math.round(numeroDe(x))).filter((x) => x > 0);

function fioPayload(fio) {
  const quantidade = Math.max(1, Math.min(50, Math.round(numeroDe(fio.k) || 1)));
  if (numeroDe(fio.awg) > 0) return [{ quantidade, awg: Math.round(numeroDe(fio.awg)) }];
  if (fio.mm > 0) return [{ quantidade, mm: fio.mm }];
  return undefined;
}

const fioTexto = (fio) => (numeroDe(fio.awg) > 0 ? `${Math.round(numeroDe(fio.k) || 1)}×${Math.round(numeroDe(fio.awg))} AWG` : '');

/** Tira as chaves undefined (o JSON também tira), para comparar antes e depois. */
const limpo = (o) => JSON.parse(JSON.stringify(o));

export function bobinagemDeForm(f, original) {
  const mono = f.fase === 'mono';
  const polos = Math.round(numeroDe(f.polos));
  const ranhuras = Math.round(numeroDe(f.ranhuras));
  const b = {
    fases: mono ? 1 : 3,
    polos: polos >= 2 && polos <= 48 ? polos : undefined,
    ranhuras: ranhuras >= 1 && ranhuras <= 400 ? ranhuras : undefined,
    camadas: !mono && f.camada === 'dupla' ? 'dupla' : 'unica',
    tipoEnrolamento: f.camada,
    origem: f.acervoId ? 'acervo' : 'manual',
  };
  if (f.acervoId) b.acervoId = f.acervoId.slice(0, 60);
  if (mono) {
    const p = f.principal.filter((x) => numeroDe(x.x) > 1);
    const a = f.aux.filter((x) => numeroDe(x.x) > 1);
    if (p.length) {
      b.passos = inteiros(p.map((x) => x.x));
      b.espiras = inteiros(p.map((x) => x.e));
    }
    b.fios = fioPayload(f.fioPrincipal);
    b.ligacao = codificarExtras({
      partida: f.partida,
      rede: f.rede,
      saida: Math.round(numeroDe(f.saida)) || 6,
      bivolt: f.bivolt,
      dist: f.bivolt ? f.distribuicao : 'vizinhos',
      t: especialDoForm(f),
      al: f.aluminio,
    });
    b.auxiliar = {
      passos: a.length ? inteiros(a.map((x) => x.x)) : undefined,
      espiras: a.length ? inteiros(a.map((x) => x.e)) : undefined,
      fios: fioPayload(f.fioAux),
      capacitor: f.capacitor.trim().slice(0, 60),
    };
  } else {
    const linhas = linhasTri(f);
    const ps = inteiros(linhas.map((l) => l.x));
    if (ps.length) b.passos = ps;
    // Uma espira por passo quando as bobinas variam; senão a mesma para todas (igual ao app).
    if (espirasVariam(linhas)) b.espiras = inteiros(linhas.map((l) => l.e));
    else if (numeroDe(f.espirasTri) > 0) b.espiras = [Math.round(numeroDe(f.espirasTri))];
    b.fios = fioPayload(f.fioTri);
    b.ligacao = codificarExtras({
      lig: f.ligacao,
      ramos: Math.round(numeroDe(f.ramos)) || 1,
      pontas: Math.round(numeroDe(f.pontas)) || 6,
      dist: f.distribuicao,
      pt: extrasDeForm(f).xPartidaTri || undefined,
      t: especialDoForm(f),
      p2: polos2DoForm(f),
      al: f.aluminio,
    });
  }
  // Grupos e bobinas por grupo vêm do cálculo do app: só continuam valendo se o núcleo e os passos não mudaram.
  if (original) {
    const mesmo = ['fases', 'polos', 'ranhuras', 'camadas', 'passos'].every((k) => JSON.stringify(original[k] ?? null) === JSON.stringify(b[k] ?? null));
    if (mesmo) {
      if (Number.isInteger(original.gruposPorFase)) b.gruposPorFase = original.gruposPorFase;
      if (Number.isInteger(original.bobinasPorGrupo)) b.bobinasPorGrupo = original.bobinasPorGrupo;
    }
  }
  return limpo(b);
}

/** Formulário → corpo completo, como o app grava (`original` = bobinagem já guardada, ao editar). */
export function payloadDeForm(f, original = null) {
  const mono = f.fase === 'mono';
  const rpm = f.rotacao.trim();
  const pot = f.potencia.trim();
  const p = {
    marca: f.marca.trim(),
    modelo: f.modelo.trim(),
    potencia: pot ? (/[a-z]/i.test(pot) ? pot : `${pot} cv`) : '',
    rotacao: rpm ? `${rpm} rpm` : '',
    voltagem: f.voltagem.trim(),
    frequencia: f.frequencia,
    fase: mono ? '1' : '3',
    amperagem: f.amperagem.trim(),
    canal: f.ranhuras.trim(),
    diametro: f.diametro.trim() ? `${f.diametro.trim()}mm` : '',
    pacote: f.pacote.trim() ? `${f.pacote.trim()}mm` : '',
    passe: (mono ? f.principal.map((x) => x.x) : f.passosTri).filter((x) => x.trim()).join('-'),
    espiras: mono
      ? f.principal
          .map((x) => x.e)
          .filter((x) => x.trim())
          .join('-')
      : espirasVariam(linhasTri(f))
        ? linhasTri(f)
            .map((l) => l.e)
            .join('-')
        : f.espirasTri.trim(),
    // O texto antigo leva "alumínio" no fim (o app antigo e o PDF leem só este campo).
    bitolaFio: [mono ? fioTexto(f.fioPrincipal) : fioTexto(f.fioTri), f.aluminio ? 'alumínio' : ''].filter(Boolean).join(' '),
    ligacao: mono
      ? f.ligacaoMono.trim().slice(0, 120)
      : [
          f.ligacao === 'Y' ? 'Estrela' : 'Triângulo',
          `${f.pontas} pontas`,
          // "grupos em série / em paralelo", como o dono fala (igual ao app); o app antigo lê "paral" como 2 ramos.
          modoDosGrupos(f.pontas, f.ramos) === 'serie' ? 'grupos em série' : modoDosGrupos(f.pontas, f.ramos) === 'paralelo' || numeroDe(f.ramos) > 1 ? 'grupos em paralelo' : '',
          // A partida e o tipo especial também no texto antigo (igual ao app).
          extrasDeForm(f).xPartidaTri ? `partida ${NOME_CURTO_PARTIDA_TRI[f.partidaTri]}` : '',
          especialDoForm(f) ? NOME_CURTO_ESPECIAL[especialDoForm(f)] : '',
        ]
          .filter(Boolean)
          .join(', ')
          .slice(0, 120),
    // O polo sombreado não tem auxiliar (só se a pessoa anotou um; igual ao app).
    possuiAuxiliar: mono && (especialDoForm(f) !== 'ps' || f.aux.some((x) => !!String(x.x ?? '').trim())),
    observacoes: f.observacoes.trim(),
    videoUrl: linkDoYoutube(f.video) ?? '',
    tags: limparEtiquetas([...f.etiquetas, ...String(f.etiquetaNova ?? '').split(',')]),
    bobinagem: bobinagemDeForm(f, original),
  };
  if (f.sb.trim() || f.st.trim() || f.sh.trim()) p.area = `Ranhura: fundo ${f.sb || '—'} · boca ${f.st || '—'} · altura ${f.sh || '—'} mm`;
  if (mono) {
    p.auxiliar = {
      passe: f.aux
        .map((x) => x.x)
        .filter((x) => x.trim())
        .join('-'),
      espiras: f.aux
        .map((x) => x.e)
        .filter((x) => x.trim())
        .join('-'),
      fio: fioTexto(f.fioAux),
      capacitor: f.capacitor.trim(),
    };
  }
  p.fotoPlacaUrl = f.fotoPlaca ?? '';
  p.fotosMotorUrls = f.fotos;
  if (f.pdfUrl) {
    p.pdfMotorUrl = f.pdfUrl;
    p.pdfMotorName = f.pdfNome ?? '';
    if (f.pdfId) p.pdfMotorId = f.pdfId;
  }
  return p;
}

/**
 * Só o que mudou entre o formulário de quando abriu e o de agora (o PUT do motor é parcial).
 * `soPlaca`: motor antigo, sem `bobinagem`; o enrolamento dele não sai daqui.
 */
export function mudancasDoMotor(inicial, atual, { original = null, soPlaca = false } = {}) {
  const antes = payloadDeForm(inicial, original);
  const depois = payloadDeForm(atual, original);
  const corpo = {};
  for (const k of new Set([...Object.keys(antes), ...Object.keys(depois)])) {
    if (soPlaca && !CAMPOS_DA_PLACA.includes(k)) continue;
    if (JSON.stringify(antes[k]) === JSON.stringify(depois[k])) continue;
    corpo[k] = depois[k] !== undefined ? depois[k] : VAZIO[k];
  }
  return corpo;
}

const NOME_CURTO_PARTIDA_TRI = { yd: 'estrela-triângulo', sp: 'série-paralelo', pw: 'enrolamento parcial', soft: 'soft-starter', inv: 'inversor' };
const NOME_CURTO_ESPECIAL = { dc: 'Dahlander Δ/YY', dv: 'Dahlander Y/YY', '2e': 'Dois enrolamentos', st: 'Steinmetz', ps: 'Polo sombreado' };

/** Partidas que fecham com os cabos (igual ao app): estrela-triângulo com 6 ou 12; série-paralelo e parcial com 9 ou 12. */
export function partidasDoForm(f) {
  const p = Math.round(numeroDe(f.pontas)) || 6;
  return ['dir', ...(p === 6 || p === 12 ? ['yd'] : []), ...(p === 9 || p === 12 ? ['sp', 'pw'] : []), 'soft', 'inv'];
}

/** O tipo especial que vale (polo sombreado só no monofásico; os outros só no trifásico). */
export function especialDoForm(f) {
  if (!f.especial || !ESPECIAIS.includes(f.especial)) return undefined;
  return (f.fase === 'mono') === (f.especial === 'ps') ? f.especial : undefined;
}

/** Polos da outra velocidade do motor de dois enrolamentos (par, de 2 a 48). */
export function polos2DoForm(f) {
  if (especialDoForm(f) !== '2e') return undefined;
  const n = Math.round(numeroDe(f.polos2));
  return n >= 2 && n <= 48 && n % 2 === 0 ? n : undefined;
}

/** Os campos da ficha em texto da partida do trifásico, do tipo especial e do fio de alumínio. */
export function extrasDeForm(f) {
  const pt = f.fase !== 'mono' && f.partidaTri && f.partidaTri !== 'dir' && partidasDoForm(f).includes(f.partidaTri) ? f.partidaTri : '';
  const p2 = polos2DoForm(f);
  return { xPartidaTri: pt, xEspecial: especialDoForm(f) ?? '', xPolos2: p2 ? String(p2) : '', xAl: f.aluminio ? '1' : '' };
}

/** Linhas de passo do trifásico que valem (passo 2 ou mais), cada uma com as suas espiras (vazia: as da primeira). */
export function linhasTri(f) {
  const lista = f.espirasTriLista ?? [];
  const primeira = String(lista[0] ?? '').trim() || String(f.espirasTri ?? '').trim();
  return f.passosTri.map((x, i) => ({ x, e: String(lista[i] ?? '').trim() || primeira })).filter((l) => numeroDe(l.x) > 1);
}

/** As bobinas do grupo têm espiras diferentes? */
export function espirasVariam(l) {
  return l.length > 1 && l.every((x) => numeroDe(x.e) > 0) && l.some((x) => numeroDe(x.e) !== numeroDe(l[0].e));
}

/** Texto curto do enrolamento: "1:8 · 1:10 · 1:12 · 42 esp." */
export function resumoEnrolamento(f) {
  if (f.fase === 'tri') {
    const ps = f.passosTri.filter((x) => x.trim()).map((x) => `1:${x}`);
    const l = linhasTri(f);
    const esp = espirasVariam(l) ? l.map((x) => x.e).join('/') : f.espirasTri;
    return [ps.join(' · '), esp ? `${esp} esp.` : ''].filter(Boolean).join(' · ') || '';
  }
  const ps = f.principal.filter((x) => x.x.trim()).map((x) => `1:${x.x}`);
  return ps.length ? `${ps.join(' · ')} (principal)` : '';
}
