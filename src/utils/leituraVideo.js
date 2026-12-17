/**
 * Cadastro por vídeo (pedido do dono em 09/12/2026): o servidor baixa o vídeo (link do YouTube) ou recebe o arquivo
 * (galeria do celular ou do computador), corta em quadros, transcreve o áudio com os tempos e a IA junta tudo para
 * entender o motor e cadastrá-lo, com a foto tirada do próprio vídeo.
 *
 * Aqui ficam só as instruções da IA e as contas puras (tempos, quadros, etapas, o que a IA respondeu): nada chama
 * a IA, o banco nem programas, então dá para testar sem nada ligado.
 */
import { CAMPOS_PARA_IA, CAMPOS_LIDOS, motorDaLeitura } from './leituraMotor.js';
import { faseDeTexto, lerNumero, lerPotencia, polosDeRotacao, ranhurasDeCanal } from './motorNormalizacao.js';
import { mesmaPotencia } from './buscaPotencia.js';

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

// Onde procurar os dados (pedido do dono, 09/12/2026): o que está escrito nas imagens também serve para cadastrar.
const ONDE_HA_DADOS = `Os dados de rebobinagem podem aparecer em qualquer imagem do vídeo, e não só na fala. Procure com atenção em todas as imagens e use tudo o que der para ler:
- o selo ou a placa colada na carcaça: marca, modelo ou carcaça, potência, rotação, tensão, corrente, frequência e IP;
- anotações e fichas: papel, caderno, ficha de rebobinagem, quadro branco, etiqueta escrita à mão, a tela de um celular ou computador;
- o motor aberto: número de ranhuras, passos, grupos, fios em paralelo e a ligação;
- legendas e textos colocados no vídeo.
Quando o que está escrito na imagem e o que é falado trazem valores diferentes para o mesmo campo, use o que está escrito e ponha o campo em "duvidas".`;

// As fotos do motor (pedido do dono, 09/12/2026): no máximo 3, a capa (a miniatura do YouTube, quando há), o motor em
// si e o selo colado do lado de fora da carcaça, se ele aparece no vídeo.
const FOTOS_DOS_QUADROS = `- "fotosMotor": até 3 tempos (segundos) dos melhores momentos para fotografar o motor em si: ele aparece inteiro, parado, nítido e bem iluminado. O melhor primeiro; de ângulos diferentes quando houver. [] se o motor não aparece.
- "fotosPlaca": até 3 tempos (segundos) em que o selo do motor (a plaqueta ou etiqueta de identificação colada do lado de fora da carcaça, com marca, potência, rotação, tensão e corrente) aparece nítido e legível, de perto e sem reflexo. O mais legível primeiro. [] se o selo não aparece no vídeo.
- "quadrosComDados": até 4 tempos (segundos) em que aparecem dados de rebobinagem escritos (selo, ficha, caderno, papel, quadro, tela de celular ou computador) que valem ser lidos de novo, de perto e em alta resolução. O mais importante primeiro. [] se não aparecem.
`;
const FOTOS_DO_LINK = `- "imagensDoYoutube": para cada imagem do YouTube que você recebeu (elas vêm numeradas), o que ela mostra: [{ "numero": 1, "mostra": "motor" }]. "motor": o motor em si aparece inteiro ou quase, nítido. "selo": o selo colado do lado de fora da carcaça (plaqueta ou etiqueta com marca, potência, rotação, tensão e corrente) aparece nítido e legível. "outro": nenhum dos dois. [] se não recebeu imagens.
`;

/** O servidor baixou o vídeo, cortou em quadros e transcreveu: a IA recebe a transcrição e os quadros. */
export const INSTRUCAO_VIDEO = `Você entende vídeos em que rebobinadores de motores elétricos no Brasil mostram e explicam os dados de rebobinagem de um motor, e devolve tudo em JSON.
Você recebe o título e a descrição do vídeo (quando houver), a transcrição completa do que é falado (com os tempos em segundos) e os quadros do vídeo, cada um com o tempo em segundos em que aparece.
Olhe cada quadro com atenção (placa do motor, anotações, bobinas, medidas, legendas e textos na tela) e leia a transcrição inteira.
${ONDE_HA_DADOS}
${REGRAS_E_SAIDA.replace('__TRANSCRICAO__', '').replace('__FOTOS__', FOTOS_DOS_QUADROS)}`;

/** O YouTube não deixou o servidor baixar: a IA do Google assiste pelo link e transcreve ela mesma. */
export const INSTRUCAO_VIDEO_PELO_LINK = `Você assiste vídeos do YouTube em que rebobinadores de motores elétricos no Brasil mostram e explicam os dados de rebobinagem de um motor, e devolve tudo em JSON.
Assista o vídeo inteiro: olhe as imagens (placa do motor, anotações, bobinas, medidas, legendas e textos na tela) e escute tudo o que é falado.
${ONDE_HA_DADOS}
As imagens do YouTube que vierem numeradas são do próprio vídeo: leia os dados escritos nelas também.
${REGRAS_E_SAIDA.replace(
  '__TRANSCRICAO__',
  '- "transcricao": tudo o que é falado, do começo ao fim, palavra por palavra, em trechos de uma ou duas frases: [{ "inicio": 0, "fim": 4.5, "texto": "..." }].\n',
).replace('__FOTOS__', FOTOS_DO_LINK)}`;

export const TEXTO_VIDEO = 'Entenda o motor deste vídeo e devolva o JSON.';

/**
 * Garimpo do YouTube (pedido do dono, 16/12/2026): "basta no vídeo ele falar os dados do motor"; "deve olhar também as
 * transcrições das falas". A IA assiste pelo link, transcreve a fala e devolve TODOS os motores com dados no vídeo.
 * Vídeo longo vem em pedaços de até 25 min: `trecho` diz qual (os tempos contam do começo do vídeo inteiro).
 */
export const INSTRUCAO_GARIMPO = `Você assiste vídeos do YouTube de rebobinadores de motores elétricos no Brasil e tira deles os dados de cada motor (ou gerador, alternador, bomba, ventilador) que o vídeo mostra ou fala, e devolve tudo em JSON.
O título nem sempre diz que é rebobinagem: o que vale é o que aparece nas imagens e o que é falado.
Assista o trecho inteiro: olhe as imagens (placa do motor, anotações, fichas, bobinas, medidas, legendas e textos na tela) e escute tudo o que é falado.
Primeiro transcreva a fala; depois use a transcrição junto com as imagens para preencher os dados. Dados ditos em voz alta (espiras, fio, passo, ranhuras, potência, ligação) valem tanto quanto os escritos.
${ONDE_HA_DADOS}
As imagens numeradas que vierem junto são do próprio vídeo (a imagem 1 é a capa; as outras, quadros que o YouTube tirou dele): leia os dados escritos nelas também, e diga em cada motor quais delas mostram ele (servem de foto do motor na ficha).
Regras:
- Use só o que aparece nas imagens, é falado ou está escrito no título e na descrição. Não invente valores.
- Tempos sempre em segundos (número), contados do começo do vídeo inteiro.
- Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois.

O objeto tem:
- "transcricao": tudo o que é falado no trecho, do começo ao fim, palavra por palavra, em trechos de uma ou duas frases: [{ "inicio": 0, "fim": 4.5, "texto": "..." }]. [] se não há fala.
- "motores": um item para cada motor com dados no trecho, na ordem em que aparecem; o mesmo motor uma vez só, juntando tudo o que foi mostrado e falado dele. Cada item tem os campos abaixo, "duvidas": nomes dos campos com dúvida (áudio ruim, imagem borrada, valores diferentes em momentos diferentes), e "imagens": das imagens numeradas que vieram junto, as que mostram ESTE motor: [{ "numero": 2, "mostra": "motor" }]. "motor": o motor em si aparece inteiro ou quase, nítido (aberto, o estator ou o enrolamento também servem). "selo": o selo colado do lado de fora da carcaça dele (plaqueta ou etiqueta com marca, potência, rotação, tensão e corrente) aparece nítido e legível. Fora: imagem de outro motor, só papel, ficha, pessoa, logotipo ou letreiro, escura ou borrada. [] se nenhuma mostra este motor ou se não vieram imagens.
- "outros", em cada motor: TODO dado deste motor que foi falado ou aparece escrito e não cabe em nenhum dos campos abaixo, para nada ficar de fora (ex.: corrente a vazio, resistência das bobinas, peso do fio, comprimento da bobina, altura da cabeça de bobina, diâmetro externo do estator, diâmetro do rotor, classe de isolamento, fator de serviço, rolamentos, verniz, temperatura, defeito, aplicação): [{ "nome": "Resistência da bobina", "valor": "2,4", "unidade": "ohm" }], com o nome em português e a unidade quando houver. [] se não sobrou nada.
- Se o trecho não trouxer dados de nenhum motor: "motores": [].

Campos de cada motor:
${CAMPOS_PARA_IA}`;

export const textoDoGarimpo = ({ titulo, inicio = 0, fim, pedaco = 1, pedacos = 1 } = {}) =>
  `${titulo ? `Título do vídeo: ${String(titulo).slice(0, 300)}\n` : ''}${
    pedacos > 1 ? `Este é o pedaço ${pedaco} de ${pedacos} do vídeo: de ${Math.round(inicio)} s a ${Math.round(fim)} s.\n` : ''
  }Transcreva a fala, tire os dados de todos os motores e devolva o JSON.`;

/**
 * Resposta da IA do garimpo: a transcrição (com os tempos) e os motores [{ motor, duvidas }]. Aceita também a resposta
 * antiga, de um motor só ("motor").
 */
const textoDoOutro = (v, max) => {
  const s = typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v).replace('.', ',') : '';
  return s.replace(/\s+/g, ' ').trim().slice(0, max).trim();
};
/** O nome de um dado sem acento, caixa nem pontuação: "Corrente a vazio" e "corrente à vazio" são o mesmo dado. */
export const chaveDoOutro = (nome) =>
  String(nome ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/**
 * "outros": os dados do motor que a IA ouviu ou leu e não cabem num campo do cadastro (pedido do dono, 17/12: "sem
 * deixar nenhuma informação de fora"). [{ nome, valor, unidade? }], sem repetir, no máximo 40.
 */
export function outrosDe(lista) {
  if (!Array.isArray(lista)) return [];
  const saida = [];
  for (const o of lista) {
    if (!o || typeof o !== 'object') continue;
    const nome = textoDoOutro(o.nome, 60);
    const valor = textoDoOutro(o.valor, 200);
    const unidade = textoDoOutro(o.unidade, 20);
    if (!nome || !valor || !chaveDoOutro(nome)) continue;
    if (saida.some((x) => chaveDoOutro(x.nome) === chaveDoOutro(nome) && x.valor === valor)) continue;
    saida.push({ nome, valor, ...(unidade ? { unidade } : {}) });
    if (saida.length >= 40) break;
  }
  return saida;
}

export function leituraDoGarimpo(obj, { duracao } = {}) {
  const o = obj && typeof obj === 'object' ? obj : {};
  const transcricao = transcricaoDe(o.transcricao, duracao);
  if (o.naoEMotor === true) return { transcricao, motores: [] };
  const brutos = Array.isArray(o.motores) ? o.motores : o.motor && typeof o.motor === 'object' ? [{ ...o.motor, duvidas: o.duvidas }] : [];
  const motores = [];
  for (const m of brutos.slice(0, 10)) {
    if (!m || typeof m !== 'object' || m.naoEMotor === true) continue;
    const lidos = motorDaLeitura(m);
    // "outros": o que foi dito do motor e não tem campo; vai junto com o motor até a ficha ("Outros dados")
    const outros = outrosDe(m.outros);
    // "imagens": as imagens do vídeo que mostram este motor ou o selo dele (null = a IA não disse)
    if (lidos.motor && Object.keys(lidos.motor).length)
      motores.push({ motor: outros.length ? { ...lidos.motor, outros } : lidos.motor, duvidas: lidos.duvidas ?? [], imagens: Array.isArray(m.imagens) ? imagensDe(m.imagens) : null });
  }
  return { transcricao, motores };
}

/**
 * Ficha do garimpo que entrou no acervo antes de a leitura dizer as fotos: com as imagens do vídeo (a 1 é a capa), a IA
 * diz quais mostram o motor da ficha ou o selo dele.
 */
export const INSTRUCAO_FOTOS_DO_VIDEO = `Você escolhe as fotos de um motor elétrico a partir das imagens públicas de um vídeo do YouTube de um rebobinador no Brasil (a imagem 1 é a capa do vídeo; as outras, quadros que o YouTube tirou dele).
Para cada imagem numerada, diga o que ela mostra do motor descrito no pedido:
"motor": o motor em si aparece inteiro ou quase, nítido (aberto, o estator ou o enrolamento também servem).
"selo": o selo colado do lado de fora da carcaça dele (plaqueta ou etiqueta com marca, potência, rotação, tensão e corrente) aparece nítido e legível.
"outro": nenhum dos dois (outro motor, só papel, ficha, pessoa, logotipo ou letreiro, imagem escura ou borrada).
Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois: { "imagens": [{ "numero": 1, "mostra": "motor" }] }`;

export const textoDasFotosDoVideo = (resumo) => `O motor: ${String(resumo || 'o do vídeo').slice(0, 300)}. Diga o que cada imagem mostra e devolva o JSON.`;

/** Resposta da IA das fotos do vídeo: [{ numero, mostra: 'motor' | 'selo' }]. */
export const fotosDaResposta = (obj) => imagensDe(obj?.imagens);

/** Segunda olhada (vídeo baixado): as imagens do vídeo em que há dados escritos, de perto e em alta resolução. */
export const INSTRUCAO_DADOS_NAS_IMAGENS = `Você lê fotos tiradas de um vídeo em que um rebobinador de motores elétricos no Brasil mostra os dados de rebobinagem de um motor.
As fotos estão em alta resolução e mostram dados escritos: o selo ou a placa do motor, fichas, anotações em papel ou caderno, quadro branco ou a tela de um celular ou computador. Cada foto vem com o tempo, em segundos, em que aparece no vídeo.
Leia com cuidado tudo o que está escrito e devolva só o que dá para ler com segurança. Não invente valores.
Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois:
{ "motor": { os campos abaixo }, "evidencias": [{ "campo": "espiras", "tempo": 12, "trecho": "o que está escrito" }], "duvidas": ["campos com dúvida"] }
Se nenhuma foto tiver dados de motor: { "motor": {} }.

Campos de "motor":
${CAMPOS_PARA_IA}`;

export const TEXTO_DADOS_NAS_IMAGENS = 'Leia os dados do motor escritos nestas fotos e devolva o JSON.';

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
  const temposDasFotos = (lista, um, max = 3) => {
    const brutos = Array.isArray(lista) ? lista : um !== undefined && um !== null ? [um] : [];
    const saida = [];
    for (const v of brutos.slice(0, 10)) {
      const t = segundos(v);
      if (t === undefined || (duracao && t > duracao + 1) || saida.some((x) => Math.abs(x - t) < 1.5)) continue;
      saida.push(duracao ? Math.min(t, duracao) : t);
      if (saida.length === max) break;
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
    // Vídeo baixado: onde há dados escritos para ler de novo, de perto e em alta resolução.
    quadrosComDados: temposDasFotos(o.quadrosComDados, undefined, 4),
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
// escolher: a conta já tinha um motor parecido e a leitura espera a pessoa escolher (atualizar, cadastrar outro ou
// deixar como está); cancelado: ela escolheu deixar como está.
export const ESTADOS = [...ESTADOS_ATIVOS, 'escolher', 'pronto', 'cancelado', 'erro'];

const ORDEM = ['baixando', 'cortando', 'transcrevendo', 'entendendo', 'cadastrando'];

const TEXTO_DO_ESTADO = {
  'na-fila': 'Na fila: já vai começar',
  baixando: 'Baixando o vídeo',
  cortando: 'Separando as imagens do vídeo',
  transcrevendo: 'Ouvindo o que é falado',
  entendendo: 'Analisando o vídeo',
  cadastrando: 'Cadastrando o motor',
  escolher: 'Você já tem um motor parecido: escolha o que fazer',
  pronto: 'Motor cadastrado',
  cancelado: 'Você escolheu não cadastrar',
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
  const posAtual = l.estado === 'pronto' ? ORDEM.length : ['escolher', 'cancelado'].includes(l.estado) ? ORDEM.indexOf('cadastrando') : ORDEM.indexOf(atual);
  return ORDEM.map((chave, i) => {
    let estado;
    if (puladas.has(chave) || (l.estado === 'cancelado' && i === posAtual)) estado = 'pulado';
    else if (l.estado === 'escolher' && i === posAtual) estado = 'falta';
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
  if (l.estado === 'pronto' || l.estado === 'cancelado') return { progresso: 100, faltaSegundos: 0 };
  if (l.estado === 'escolher') return { progresso: 99 };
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

/** Nome do campo do motor para as telas ("canal" vira "ranhuras"). */
export const rotuloDoCampoDoMotor = (campo) => ROTULOS[campo] ?? campo;

/** Nota que vai nas observações do motor: de onde veio e o que conferir. `atualizado`: o vídeo atualizou um motor que já existia. */
export function observacaoDoVideo({ titulo, nomeArquivo, duvidas = [], quando = new Date(), atualizado = false }) {
  const data = quando.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
  const deOnde = titulo ? ` "${titulo}"` : nomeArquivo ? ` (${nomeArquivo})` : '';
  const nomes = [...new Set(duvidas.map((d) => ROTULOS[d] ?? d))];
  return `${atualizado ? 'Atualizado' : 'Cadastrado'} automaticamente a partir do vídeo${deOnde} em ${data}. Confira os dados.${nomes.length ? ` Ficamos em dúvida em: ${nomes.join(', ')}.` : ''}`;
}

/* ---------- o motor que a conta já tem (pedido do dono em 09/12/2026) ---------- */

// Os campos da ficha que o vídeo pode trazer, na ordem em que aparecem na tela.
const CAMPOS_DA_FICHA = [
  'marca',
  'modelo',
  'potencia',
  'rotacao',
  'voltagem',
  'frequencia',
  'fase',
  'amperagem',
  'ip',
  'pacote',
  'diametro',
  'canal',
  'area',
  'condutorPorRanhura',
  'gruposPorFase',
  'bobinasPorGrupo',
  'passe',
  'espiras',
  'bitolaFio',
  'ligacao',
  'possuiAuxiliar',
  'auxiliar',
  'bobinagem',
];

/** Texto para comparar: sem acento, minúsculo e sem espaços ("1 - 8 - 10" e "1-8-10" são iguais; "1,5" e "15" não). */
const paraComparar = (v) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, '');

const marcaParaComparar = (v) => paraComparar(v).replace(/[^a-z0-9]/g, '');

/** Fio da bobinagem em texto: "2x 20 AWG", "1x 0,8 mm". */
const textoDoFio = (f) => {
  const medida = f?.awg ? `${f.awg} AWG` : f?.mm ? `${String(f.mm).replace('.', ',')} mm` : '';
  return medida ? `${f.quantidade > 1 ? `${f.quantidade}x ` : ''}${medida}` : '';
};

/** O valor de um campo do motor em texto, para mostrar antes e depois (o enrolamento e a auxiliar viram um resumo). */
export function textoDoValor(campo, v) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (campo === 'auxiliar' && typeof v === 'object') {
    return [v.passe && `passo ${v.passe}`, v.espiras && `espiras ${v.espiras}`, v.fio && `fio ${v.fio}`, v.capacitor && `capacitor ${v.capacitor}`].filter(Boolean).join(', ');
  }
  if (campo === 'bobinagem' && typeof v === 'object') {
    const lista = (x) => (Array.isArray(x) ? x.filter((n) => n !== null && n !== undefined) : []);
    return [
      v.ranhuras && `${v.ranhuras} ranhuras`,
      v.polos && `${v.polos} polos`,
      lista(v.passos).length && `passo ${lista(v.passos).join('/')}`,
      lista(v.espiras).length && `espiras ${lista(v.espiras).join('/')}`,
      lista(v.fios).map(textoDoFio).filter(Boolean).join(' + ') && `fio ${lista(v.fios).map(textoDoFio).filter(Boolean).join(' + ')}`,
      v.ligacao,
    ]
      .filter(Boolean)
      .join(', ');
  }
  if (typeof v === 'object') return '';
  return String(v).trim();
}

/** Potência igual (com a folga de 2%), entre motores (cv) ou entre geradores (kVA). null quando falta um dos dois. */
function compararPotencia(a, b) {
  const x = lerPotencia(a);
  const y = lerPotencia(b);
  if (x.potenciaCv !== null && y.potenciaCv !== null) return mesmaPotencia(x.potenciaCv, y.potenciaCv);
  if (x.potenciaKva !== null && y.potenciaKva !== null) return mesmaPotencia(x.potenciaKva, y.potenciaKva);
  return x.potenciaCv === null && x.potenciaKva === null ? null : y.potenciaCv === null && y.potenciaKva === null ? null : false;
}

/** O mesmo valor no campo, do jeito que importa para cada um (potência com folga, rotação e ranhuras pelo número). */
export function mesmoValorNoCampo(campo, a, b) {
  if (campo === 'marca') {
    const x = marcaParaComparar(a);
    const y = marcaParaComparar(b);
    if (x.length >= 2 && y.length >= 2) return x === y || x.includes(y) || y.includes(x);
  }
  if (campo === 'potencia') {
    const r = compararPotencia(a, b);
    if (r !== null) return r;
  }
  if (campo === 'rotacao' || campo === 'canal') {
    const x = lerNumero(a);
    const y = lerNumero(b);
    if (x !== null && y !== null) return x === y;
  }
  if (campo === 'fase') {
    const x = faseDeTexto(a);
    const y = faseDeTexto(b);
    if (x !== null && y !== null) return x === y;
  }
  return paraComparar(textoDoValor(campo, a)) === paraComparar(textoDoValor(campo, b));
}

const ranhurasDoMotor = (m) => ranhurasDeCanal(m?.canal) ?? m?.bobinagem?.ranhuras ?? null;
const polosDoMotor = (m) => polosDeRotacao(m?.rotacao) ?? m?.bobinagem?.polos ?? null;
const faseDoMotor = (m) => faseDeTexto(m?.fase) ?? m?.bobinagem?.fases ?? null;
const igualOuNada = (x, y) => (x === null || x === undefined || y === null || y === undefined ? null : x === y);

// O que diz que é o mesmo motor: true (igual), false (diferente) ou null (falta em um dos dois).
const IDENTIDADE = [
  { campo: 'potencia', comparar: (a, b) => compararPotencia(a.potencia, b.potencia) },
  { campo: 'rotacao', comparar: (a, b) => igualOuNada(polosDoMotor(a), polosDoMotor(b)) },
  { campo: 'canal', comparar: (a, b) => igualOuNada(ranhurasDoMotor(a), ranhurasDoMotor(b)) },
  {
    campo: 'marca',
    comparar: (a, b) => {
      const x = marcaParaComparar(a.marca);
      const y = marcaParaComparar(b.marca);
      if (x.length < 2 || y.length < 2) return null;
      return x === y || x.includes(y) || y.includes(x);
    },
  },
  { campo: 'fase', comparar: (a, b) => igualOuNada(faseDoMotor(a), faseDoMotor(b)) },
];
// Os dados da bobinagem só desempatam: o mesmo motor pode ter sido rebobinado com outros valores.
const DESEMPATE = ['modelo', 'voltagem', 'passe', 'espiras', 'bitolaFio', 'ligacao'];

/**
 * É o mesmo motor? A potência precisa bater e mais duas destas: rotação (os polos), ranhuras ou marca; nenhuma delas
 * nem a fase pode ser diferente. Devolve { parecido, iguais, pontos }.
 */
export function compararMotores(novo, antigo) {
  const iguais = [];
  for (const c of IDENTIDADE) {
    const r = c.comparar(novo ?? {}, antigo ?? {});
    if (r === false) return { parecido: false, iguais: [], pontos: 0 };
    if (r === true) iguais.push(c.campo);
  }
  const fortes = iguais.filter((c) => ['rotacao', 'canal', 'marca'].includes(c)).length;
  const parecido = iguais.includes('potencia') && fortes >= 2;
  const extra = DESEMPATE.filter((c) => novo?.[c] && antigo?.[c] && mesmoValorNoCampo(c, novo[c], antigo[c])).length;
  return { parecido, iguais, pontos: iguais.length * 10 + extra };
}

/**
 * O motor da conta que parece o do vídeo (o que tem mais dados iguais; no empate, o primeiro da lista, que vem do
 * mais recente). O motor que já tem este mesmo vídeo do YouTube ganha sempre. Devolve { motor, mesmoVideo, iguais } ou null.
 */
export function motorParecido(novo, motores, { videoId } = {}) {
  let melhor = null;
  for (const m of motores ?? []) {
    const mesmoVideo = !!videoId && typeof m.videoUrl === 'string' && m.videoUrl.includes(videoId);
    const r = compararMotores(novo, m);
    if (!mesmoVideo && !r.parecido) continue;
    const pontos = (mesmoVideo ? 1000 : 0) + r.pontos;
    if (!melhor || pontos > melhor.pontos) melhor = { motor: m, mesmoVideo, iguais: r.iguais, pontos };
  }
  return melhor ? { motor: melhor.motor, mesmoVideo: melhor.mesmoVideo, iguais: melhor.iguais } : null;
}

/**
 * O que muda no motor que a conta já tem se for atualizado com o vídeo: só os campos que o vídeo trouxe e que estão
 * diferentes (o que o vídeo não trouxe fica como está). A bobina auxiliar junta o que já havia com o que veio.
 * [{ campo, antes, depois, valor }] (valor: o que vai ser gravado).
 */
export function mudancasDoMotor(antigo, novo) {
  const lista = [];
  for (const campo of CAMPOS_DA_FICHA) {
    let valor = novo?.[campo];
    if (valor === undefined || valor === null || valor === '' || (campo === 'possuiAuxiliar' && valor !== true)) continue;
    if (campo === 'auxiliar' && typeof valor === 'object') valor = { ...(antigo?.auxiliar ?? {}), ...valor };
    const depois = textoDoValor(campo, valor);
    if (!depois || mesmoValorNoCampo(campo, antigo?.[campo], valor)) continue;
    lista.push({ campo, antes: textoDoValor(campo, antigo?.[campo]), depois, valor });
  }
  return lista;
}

/**
 * Junta o que a segunda olhada leu nas imagens de perto: preenche o que faltava e, quando o valor lido de perto é
 * diferente do que a primeira leitura achou, fica com o da imagem e marca a dúvida. A evidência do campo que mudou
 * passa a ser a imagem. `tempos`: os tempos das imagens (para o campo que veio sem evidência).
 */
export function juntarDadosDasImagens(lido, obj, { duracao, tempos = [] } = {}) {
  const o = obj && typeof obj === 'object' ? obj : {};
  const r = motorDaLeitura({ ...(o.motor && typeof o.motor === 'object' ? o.motor : {}), duvidas: o.duvidas });
  const extra = r.motor ?? {};
  const motor = { ...lido.motor };
  const duvidas = new Set(lido.duvidas ?? []);
  const mudou = [];
  for (const [campo, valor] of Object.entries(extra)) {
    const antes = motor[campo];
    if (campo === 'observacoes') {
      if (!antes) motor.observacoes = valor;
      else if (!paraComparar(antes).includes(paraComparar(valor))) motor.observacoes = `${antes}\n${valor}`.slice(0, 5000);
      continue;
    }
    if (antes !== undefined && mesmoValorNoCampo(campo, antes, valor)) continue;
    if (antes !== undefined) duvidas.add(campo);
    motor[campo] = campo === 'auxiliar' && typeof antes === 'object' ? { ...antes, ...valor } : valor;
    mudou.push(campo);
  }
  for (const d of r.duvidas ?? []) if (motor[d] !== undefined) duvidas.add(d);
  if (!mudou.length) return { ...lido, motor, duvidas: [...duvidas] };
  const daImagem = evidenciasDe(
    (Array.isArray(o.evidencias) ? o.evidencias : []).map((e) => ({ ...e, fonte: 'imagem' })),
    motor,
    duracao,
  ).filter((e) => mudou.includes(e.campo));
  for (const campo of mudou) {
    if (!daImagem.some((e) => e.campo === campo)) daImagem.push({ campo, tempo: tempos[0] ?? 0, fonte: 'imagem', trecho: 'Lido de perto na imagem do vídeo' });
  }
  const evidencias = [...(lido.evidencias ?? []).filter((e) => !mudou.includes(e.campo)), ...daImagem].sort((a, b) => a.tempo - b.tempo);
  return { ...lido, motor, duvidas: [...duvidas], evidencias };
}
