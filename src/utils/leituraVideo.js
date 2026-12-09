/**
 * Cadastro por vídeo (pedido do dono em 09/12/2026): o servidor baixa o vídeo (link do YouTube) ou recebe o arquivo
 * (galeria do celular ou do computador), corta em quadros, transcreve o áudio com os tempos e a IA junta tudo para
 * entender o motor e cadastrá-lo, com a foto tirada do próprio vídeo.
 *
 * Aqui ficam só as instruções da IA e as contas puras (tempos, quadros, etapas, o que a IA respondeu): nada chama
 * a IA, o banco nem programas, então dá para testar sem nada ligado.
 */
import { CAMPOS_PARA_IA, CAMPOS_LIDOS, motorDaLeitura } from './leituraMotor.js';

/* ---------- instruções da IA ---------- */

export const INSTRUCAO_TRANSCRICAO = `Você transcreve o áudio de vídeos em que rebobinadores de motores elétricos no Brasil explicam um motor.
Transcreva TUDO o que é falado, do começo ao fim, em português, palavra por palavra, sem resumir e sem pular trechos.
Divida em trechos curtos (uma ou duas frases), cada um com o tempo de início e de fim em segundos, contados do começo do áudio.
Responda SÓ com um objeto JSON: { "transcricao": [ { "inicio": 0, "fim": 4.5, "texto": "..." } ] }.
Se não houver fala: { "transcricao": [] }.`;

export const TEXTO_TRANSCRICAO = 'Transcreva este áudio inteiro, com os tempos.';

const REGRAS_E_SAIDA = `Regras:
- Use só o que aparece nas imagens, é falado ou está escrito no título e na descrição. Não invente valores.
- Tempos sempre em segundos (número), contados do começo do vídeo.
- Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois.

O objeto tem:
- "titulo": do que o vídeo trata, em uma frase curta.
__TRANSCRICAO__- "textosNaTela": legendas e textos escritos que aparecem na imagem: [{ "tempo": 12, "texto": "..." }].
- "cenas": o que a imagem mostra de importante (placa, anotação, bobina, medida, ligação): [{ "tempo": 30, "descricao": "..." }].
- "motor": os dados do motor, com os campos abaixo.
- "evidencias": para cada campo de "motor" que você preencheu, onde achou: [{ "campo": "potencia", "tempo": 45, "fonte": "fala" ou "tela" ou "imagem", "trecho": "o que foi dito, o que estava escrito ou o que se vê" }].
__FOTOS__- "duvidas": nomes dos campos de "motor" com dúvida (áudio ruim, imagem borrada, valores diferentes em momentos diferentes).
- "maisDeUmMotor": true quando o vídeo traz dados de mais de um motor (preencha só o principal).
- Se o vídeo não trouxer dados de motor elétrico: { "naoEMotor": true, "titulo": "..." }.

Campos de "motor":
${CAMPOS_PARA_IA}`;

// As fotos do motor (pedido do dono, 09/12/2026): no máximo 3, a capa (a miniatura do YouTube, quando há), o motor em
// si e o selo colado do lado de fora da carcaça, se ele aparece no vídeo.
const FOTOS_DOS_QUADROS = `- "fotosMotor": até 3 tempos (segundos) dos melhores momentos para fotografar o motor em si: ele aparece inteiro, parado, nítido e bem iluminado. O melhor primeiro; de ângulos diferentes quando houver. [] se o motor não aparece.
- "fotosPlaca": até 3 tempos (segundos) em que o selo do motor (a plaqueta ou etiqueta de identificação colada do lado de fora da carcaça, com marca, potência, rotação, tensão e corrente) aparece nítido e legível, de perto e sem reflexo. O mais legível primeiro. [] se o selo não aparece no vídeo.
`;
const FOTOS_DO_LINK = `- "imagensDoYoutube": para cada imagem do YouTube que você recebeu (elas vêm numeradas), o que ela mostra: [{ "numero": 1, "mostra": "motor" }]. "motor": o motor em si aparece inteiro ou quase, nítido. "selo": o selo colado do lado de fora da carcaça (plaqueta ou etiqueta com marca, potência, rotação, tensão e corrente) aparece nítido e legível. "outro": nenhum dos dois. [] se não recebeu imagens.
`;

/** O servidor baixou o vídeo, cortou em quadros e transcreveu: a IA recebe a transcrição e os quadros. */
export const INSTRUCAO_VIDEO = `Você entende vídeos em que rebobinadores de motores elétricos no Brasil mostram e explicam os dados de rebobinagem de um motor, e devolve tudo em JSON.
Você recebe o título e a descrição do vídeo (quando houver), a transcrição completa do que é falado (com os tempos em segundos) e os quadros do vídeo, cada um com o tempo em segundos em que aparece.
Olhe cada quadro com atenção (placa do motor, anotações, bobinas, medidas, legendas e textos na tela) e leia a transcrição inteira.
${REGRAS_E_SAIDA.replace('__TRANSCRICAO__', '').replace('__FOTOS__', FOTOS_DOS_QUADROS)}`;

/** O YouTube não deixou o servidor baixar: a IA do Google assiste pelo link e transcreve ela mesma. */
export const INSTRUCAO_VIDEO_PELO_LINK = `Você assiste vídeos do YouTube em que rebobinadores de motores elétricos no Brasil mostram e explicam os dados de rebobinagem de um motor, e devolve tudo em JSON.
Assista o vídeo inteiro: olhe as imagens (placa do motor, anotações, bobinas, medidas, legendas e textos na tela) e escute tudo o que é falado.
${REGRAS_E_SAIDA.replace(
  '__TRANSCRICAO__',
  '- "transcricao": tudo o que é falado, do começo ao fim, palavra por palavra, em trechos de uma ou duas frases: [{ "inicio": 0, "fim": 4.5, "texto": "..." }].\n',
).replace('__FOTOS__', FOTOS_DO_LINK)}`;

export const TEXTO_VIDEO = 'Entenda o motor deste vídeo e devolva o JSON.';

/* ---------- link do YouTube ---------- */

const ID_YOUTUBE = /^[A-Za-z0-9_-]{11}$/;

/** Id do vídeo (11 letras) de um link do YouTube: youtu.be/ID, watch?v=ID, shorts/ID, live/ID, embed/ID. Senão null. */
export function idDoYoutube(texto) {
  let t = String(texto ?? '').trim();
  if (!t || t.length > 500) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t)) t = `https://${t.replace(/^\/+/, '')}`;
  let u;
  try {
    u = new URL(t);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  let id = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1];
  else if (/^((www|m|music)\.)?youtube\.com$/.test(host)) {
    const partes = u.pathname.split('/').filter(Boolean);
    if (partes[0] === 'watch') id = u.searchParams.get('v');
    else if (['shorts', 'live', 'embed', 'v'].includes(partes[0])) id = partes[1];
  }
  return id && ID_YOUTUBE.test(id) ? id : null;
}

export const linkDoVideo = (id) => `https://www.youtube.com/watch?v=${id}`;
export const linkNoTempo = (id, segundos) => `${linkDoVideo(id)}&t=${Math.max(0, Math.floor(segundos || 0))}s`;

/* ---------- tempos ---------- */

/** Tempo em segundos: número, "75", "75s", "1:15", "01:01:15" ou "1:15.5". Senão undefined. */
export function segundos(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : undefined;
  if (typeof v !== 'string') return undefined;
  const s = v.trim().replace(',', '.');
  if (/^\d+(\.\d+)?\s*s?$/i.test(s)) return segundos(Number(s.replace(/\s*s$/i, '')));
  const m = s.match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/);
  if (!m) return undefined;
  return segundos(Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]));
}

/** "m:ss" ou "h:mm:ss". */
export function tempoNaTela(s) {
  const t = Math.max(0, Math.floor(Number(s) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const ss = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

const limpo = (v, max) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');
const dentro = (t, duracao) => (duracao ? Math.min(t, duracao) : t);

/** Transcrição em ordem, com início e fim em segundos e texto limpo. Trecho sem tempo ou sem texto fica de fora. */
export function transcricaoDe(lista, duracao) {
  if (!Array.isArray(lista)) return [];
  const saida = [];
  for (const it of lista.slice(0, 4000)) {
    if (!it || typeof it !== 'object') continue;
    const texto = limpo(it.texto ?? it.text, 1000);
    const inicio = segundos(it.inicio ?? it.start);
    if (!texto || inicio === undefined) continue;
    let fim = segundos(it.fim ?? it.end);
    if (fim === undefined || fim < inicio) fim = inicio;
    saida.push({ inicio: dentro(inicio, duracao), fim: dentro(fim, duracao), texto });
  }
  return saida.sort((a, b) => a.inicio - b.inicio);
}

/** Lista de { tempo, <campo> } em ordem (textos na tela, cenas). */
export function marcasDe(lista, campo, duracao, max = 400) {
  if (!Array.isArray(lista)) return [];
  const saida = [];
  for (const it of lista.slice(0, 2000)) {
    if (!it || typeof it !== 'object') continue;
    const valor = limpo(it[campo] ?? it.texto ?? it.descricao, 500);
    const tempo = segundos(it.tempo);
    if (!valor || tempo === undefined) continue;
    saida.push({ tempo: dentro(tempo, duracao), [campo]: valor });
  }
  return saida.sort((a, b) => a.tempo - b.tempo).slice(0, max);
}

const FONTES = ['fala', 'tela', 'imagem'];

/** Onde a IA achou cada campo do motor (só os campos que entraram no motor). */
export function evidenciasDe(lista, motor, duracao) {
  if (!Array.isArray(lista)) return [];
  const saida = [];
  for (const it of lista.slice(0, 200)) {
    if (!it || typeof it !== 'object') continue;
    const campo = limpo(it.campo, 60).split('.')[0];
    if (!CAMPOS_LIDOS.includes(campo) || motor[campo] === undefined) continue;
    const tempo = segundos(it.tempo);
    saida.push({
      campo,
      tempo: tempo === undefined ? 0 : dentro(tempo, duracao),
      fonte: FONTES.includes(it.fonte) ? it.fonte : 'imagem',
      trecho: limpo(it.trecho, 300),
    });
  }
  return saida.sort((a, b) => a.tempo - b.tempo);
}

/**
 * Resposta da IA (pelos quadros ou pelo link) virando a leitura: os campos do motor (com a mesma regra da foto), a
 * transcrição quando veio junto, os textos na tela, as cenas, as evidências e os tempos das fotos.
 */
export function leituraDoVideo(obj, { duracao } = {}) {
  const o = obj && typeof obj === 'object' ? obj : {};
  const base = {
    titulo: limpo(o.titulo, 200),
    transcricao: transcricaoDe(o.transcricao, duracao),
    textosNaTela: marcasDe(o.textosNaTela, 'texto', duracao),
    cenas: marcasDe(o.cenas, 'descricao', duracao),
  };
  if (o.naoEMotor === true) return { ...base, naoEMotor: true, motor: {}, evidencias: [], duvidas: [], maisDeUmMotor: false };
  const lidos = motorDaLeitura({ ...(o.motor && typeof o.motor === 'object' ? o.motor : {}), duvidas: o.duvidas, maisDeUmMotor: o.maisDeUmMotor });
  const motor = lidos.motor ?? {};
  // Até 3 tempos dentro do vídeo, sem dois quase iguais (1,5 s de distância). Aceita também o campo antigo de um só.
  const temposDasFotos = (lista, um) => {
    const brutos = Array.isArray(lista) ? lista : um !== undefined && um !== null ? [um] : [];
    const saida = [];
    for (const v of brutos.slice(0, 10)) {
      const t = segundos(v);
      if (t === undefined || (duracao && t > duracao + 1) || saida.some((x) => Math.abs(x - t) < 1.5)) continue;
      saida.push(duracao ? Math.min(t, duracao) : t);
      if (saida.length === 3) break;
    }
    return saida;
  };
  return {
    ...base,
    motor,
    evidencias: evidenciasDe(o.evidencias, motor, duracao),
    duvidas: lidos.duvidas ?? [],
    maisDeUmMotor: lidos.maisDeUmMotor === true,
    fotosMotor: temposDasFotos(o.fotosMotor, o.fotoMotor),
    fotosPlaca: temposDasFotos(o.fotosPlaca, o.fotoPlaca),
    // Pelo link: o que cada imagem do YouTube mostra (só as do motor e as do selo servem de foto).
    imagensDoYoutube: imagensDe(o.imagensDoYoutube),
  };
}

/** As imagens do YouTube que a IA disse mostrar o motor ou o selo: [{ numero, mostra: 'motor' | 'selo' }]. */
function imagensDe(lista) {
  if (!Array.isArray(lista)) return [];
  const saida = [];
  for (const i of lista.slice(0, 10)) {
    const numero = Number.parseInt(i?.numero, 10);
    const m = String(i?.mostra ?? '').toLowerCase();
    const mostra = m === 'motor' ? 'motor' : ['selo', 'placa', 'etiqueta'].includes(m) ? 'selo' : null;
    if (!mostra || !(numero >= 1 && numero <= 10) || saida.some((x) => x.numero === numero)) continue;
    saida.push({ numero, mostra });
  }
  return saida;
}

/**
 * As fotos que vão para o motor, no máximo 3 e nesta ordem: a capa (a miniatura do YouTube, quando há), o motor em si e
 * o selo colado do lado de fora da carcaça; sobrando lugar, outra do motor e depois outra do selo. Cada uma vem de um
 * quadro do vídeo (`tempo`), de uma imagem do YouTube (`numero`) ou da miniatura. Dois quadros a menos de 1 s um do
 * outro contam como a mesma foto. Array.prototype.sort é estável: dentro do mesmo tipo fica a ordem da IA.
 */
export function escolherFotos({ comMiniatura = false, fotosMotor = [], fotosPlaca = [], imagens = [] } = {}) {
  const motores = [
    ...fotosMotor.map((tempo) => ({ de: 'quadro', tempo, tipo: 'motor' })),
    ...imagens.filter((i) => i.mostra === 'motor').map((i) => ({ de: 'youtube', numero: i.numero, tipo: 'motor' })),
  ];
  const selos = [
    ...fotosPlaca.map((tempo) => ({ de: 'quadro', tempo, tipo: 'placa' })),
    ...imagens.filter((i) => i.mostra === 'selo').map((i) => ({ de: 'youtube', numero: i.numero, tipo: 'placa' })),
  ];
  const escolhidas = comMiniatura ? [{ de: 'miniatura', tipo: 'miniatura' }] : [];
  const repetida = (f) => escolhidas.some((e) => e.de === f.de && (f.de === 'quadro' ? Math.abs(e.tempo - f.tempo) < 1 : f.de === 'youtube' && e.numero === f.numero));
  const pegar = (lista) => {
    while (lista.length) {
      const f = lista.shift();
      if (repetida(f)) continue;
      escolhidas.push(f);
      return true;
    }
    return false;
  };
  // O selo nítido é o mais importante: ele escolhe primeiro (um quadro do motor colado nele fica de fora).
  pegar(selos);
  pegar(motores);
  while (escolhidas.length < 3 && (motores.length || selos.length)) if (!pegar(motores)) pegar(selos);
  // Na ordem da ficha: a capa, as do motor e por último as do selo.
  const ordem = { miniatura: 0, motor: 1, placa: 2 };
  return escolhidas.slice(0, 3).sort((x, y) => ordem[x.tipo] - ordem[y.tipo]);
}

/* ---------- quadros ---------- */

/** Tempos (segundos) de cada quadro gravado, na ordem, tirados do que o filtro showinfo do ffmpeg escreve. */
export function temposDoShowinfo(texto) {
  const tempos = [];
  for (const m of String(texto ?? '').matchAll(/\bn:\s*\d+\s+pts:\s*-?\d+\s+pts_time:\s*(-?[\d.]+)/g)) tempos.push(Math.max(0, Number(m[1]) || 0));
  return tempos;
}

/** No máximo `max` quadros, espalhados pelo vídeo todo (sempre o primeiro e o último). */
export function amostrarQuadros(quadros, max) {
  const lista = [...(quadros ?? [])].sort((a, b) => a.tempo - b.tempo);
  if (lista.length <= max) return lista;
  if (max <= 1) return lista.slice(0, Math.max(0, max));
  const passo = (lista.length - 1) / (max - 1);
  const escolhidos = new Set();
  for (let i = 0; i < max; i++) escolhidos.add(Math.round(i * passo));
  return [...escolhidos].sort((a, b) => a - b).map((i) => lista[i]);
}

/** Transcrição em texto, uma linha por trecho com os segundos, para a IA ler junto dos quadros. */
export function transcricaoEmTexto(transcricao) {
  if (!transcricao?.length) return '(sem fala no vídeo)';
  return transcricao.map((t) => `[${t.inicio}–${t.fim}] ${t.texto}`).join('\n');
}

/* ---------- etapas e textos para a tela ---------- */

export const ESTADOS_ATIVOS = ['na-fila', 'baixando', 'cortando', 'transcrevendo', 'entendendo', 'cadastrando'];
export const ESTADOS = [...ESTADOS_ATIVOS, 'pronto', 'erro'];

const ORDEM = ['baixando', 'cortando', 'transcrevendo', 'entendendo', 'cadastrando'];

const TEXTO_DO_ESTADO = {
  'na-fila': 'Na fila: já vai começar',
  baixando: 'Baixando o vídeo',
  cortando: 'Separando as imagens do vídeo',
  transcrevendo: 'Ouvindo o que é falado',
  entendendo: 'Analisando o vídeo',
  cadastrando: 'Cadastrando o motor',
  pronto: 'Motor cadastrado',
};

/** Texto da etapa de agora (no erro, a mensagem do erro). */
export function textoDaEtapa(l) {
  if (l.estado === 'erro') return l.erro?.mensagem || 'Não deu certo ler o vídeo.';
  if (l.estado === 'baixando' && l.origem === 'arquivo') return 'Recebendo o vídeo';
  return TEXTO_DO_ESTADO[l.estado] ?? '';
}

/** As cinco etapas, cada uma feita, agora, falta, pulada ou com erro. */
export function etapasDaLeitura(l) {
  const titulos = {
    baixando: l.origem === 'arquivo' ? 'Receber o vídeo' : 'Baixar o vídeo',
    cortando: 'Separar as imagens',
    transcrevendo: 'Ouvir o que é falado',
    entendendo: 'Analisar o vídeo',
    cadastrando: 'Cadastrar o motor',
  };
  const puladas = new Set(l.puladas ?? []);
  const atual = l.estado === 'erro' ? (l.etapaDoErro ?? 'na-fila') : l.estado;
  const posAtual = l.estado === 'pronto' ? ORDEM.length : ORDEM.indexOf(atual);
  return ORDEM.map((chave, i) => {
    let estado;
    if (puladas.has(chave)) estado = 'pulado';
    else if (i < posAtual) estado = 'feito';
    else if (i === posAtual) estado = l.estado === 'erro' ? 'erro' : 'agora';
    else estado = 'falta';
    return { chave, titulo: titulos[chave], estado };
  });
}

/* ---------- porcentagem e quanto falta (pedido do dono em 09/12/2026) ---------- */

// Até saber a duração do vídeo (o download do YouTube ainda não terminou), conta como um vídeo de 5 min.
const DURACAO_PADRAO = 300;

/**
 * Quanto cada etapa costuma levar (segundos), pela duração do vídeo, no servidor de produção (2 núcleos): baixar é
 * rápido, cortar em quadros passa o vídeo inteiro, e a IA depende do tamanho do áudio e dos quadros.
 */
export function estimativaDasEtapas({ origem, via, duracao } = {}) {
  const d = duracao > 0 ? duracao : DURACAO_PADRAO;
  const peloLink = via === 'link';
  return {
    baixando: origem === 'arquivo' || peloLink ? 0 : 10 + d * 0.05,
    cortando: peloLink ? 0 : 5 + d * 0.2,
    transcrevendo: peloLink ? 0 : 15 + d * 0.06,
    entendendo: peloLink ? 30 + d * 0.1 : 30 + d * 0.03,
    // Tirar até 6 fotos na resolução do vídeo e gravar o motor.
    cadastrando: peloLink ? 3 : 15,
  };
}

/**
 * Porcentagem (0 a 100) e segundos que faltam, para a barra das telas. A etapa de agora usa o andamento de verdade
 * quando o servidor sabe (`fracao`: download e corte em quadros) e, nas etapas da IA, o tempo que já passou contra o
 * previsto (nunca passa de 95% da etapa enquanto ela não termina). Pronto: 100. Erro: onde parou, sem o que falta.
 */
export function progressoDaLeitura(l, agora = Date.now()) {
  if (l.estado === 'pronto') return { progresso: 100, faltaSegundos: 0 };
  const est = estimativaDasEtapas(l);
  const puladas = new Set(l.puladas ?? []);
  const conta = (k) => (puladas.has(k) ? 0 : est[k]);
  const total = ORDEM.reduce((s, k) => s + conta(k), 0) || 1;
  const atual = l.estado === 'erro' ? l.etapaDoErro : l.estado;
  const pos = ORDEM.indexOf(atual);
  let feito = 0;
  for (let i = 0; i < pos; i++) feito += conta(ORDEM[i]);
  let restaAtual = 0;
  if (pos >= 0 && conta(atual) > 0) {
    const e = conta(atual);
    const passou = l.etapaDesde ? Math.max(0, (agora - new Date(l.etapaDesde).getTime()) / 1000) : 0;
    const real = typeof l.fracao === 'number' && l.fracao > 0 ? Math.min(1, l.fracao) : null;
    const fracao = Math.min(0.95, real ?? passou / e);
    // Com o andamento de verdade, o que falta sai do ritmo medido; sem ele, do previsto (um pouco, se já passou).
    restaAtual = real !== null && real >= 0.05 && passou > 0 ? (passou * (1 - real)) / real : Math.max(e - passou, e * 0.05);
    feito += e * fracao;
  }
  const depois = pos < 0 ? total : ORDEM.slice(pos + 1).reduce((s, k) => s + conta(k), 0);
  const progresso = Math.max(0, Math.min(99, Math.floor((100 * feito) / total)));
  if (l.estado === 'erro') return { progresso };
  return { progresso, faltaSegundos: Math.max(1, Math.round(depois + (pos < 0 ? 0 : restaAtual))) };
}

const ROTULOS = {
  marca: 'marca',
  modelo: 'modelo',
  potencia: 'potência',
  rotacao: 'rotação',
  voltagem: 'tensão',
  frequencia: 'frequência',
  fase: 'fase',
  amperagem: 'corrente',
  ip: 'IP',
  pacote: 'pacote',
  diametro: 'diâmetro interno',
  canal: 'ranhuras',
  area: 'área da ranhura',
  condutorPorRanhura: 'condutores por ranhura',
  gruposPorFase: 'grupos por fase',
  bobinasPorGrupo: 'bobinas por grupo',
  passe: 'passo',
  espiras: 'espiras',
  bitolaFio: 'fio',
  ligacao: 'ligação',
  possuiAuxiliar: 'bobina auxiliar',
  auxiliar: 'bobina auxiliar',
  bobinagem: 'enrolamento',
  observacoes: 'observações',
};

/** Nota que vai nas observações do motor: de onde veio e o que conferir. */
export function observacaoDoVideo({ titulo, nomeArquivo, duvidas = [], quando = new Date() }) {
  const data = quando.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const deOnde = titulo ? ` "${titulo}"` : nomeArquivo ? ` (${nomeArquivo})` : '';
  const nomes = [...new Set(duvidas.map((d) => ROTULOS[d] ?? d))];
  return `Cadastrado automaticamente a partir do vídeo${deOnde} em ${data}. Confira os dados.${nomes.length ? ` Ficamos em dúvida em: ${nomes.join(', ')}.` : ''}`;
}
