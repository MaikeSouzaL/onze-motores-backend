/**
 * Funções do app 2.0 que o admin pode tornar pagas, com acessos por dia para quem não paga (tudo que o app
 * faz, menos conta, plano, ajuda e ajustes, que a pessoa precisa para assinar).
 * Quem paga (ou está no teste grátis) e o admin usam tudo sem limite.
 *
 *  - porDia: aceita "N vezes por dia" (o app pede licença em POST /api/v2/uso/:recurso antes de usar).
 *    Desde 04/12/2026 todas aceitam: o admin marca a função como paga e escolhe quantas vezes por dia
 *    quem não paga ainda pode usar (0 = só quem assina, gravado como "pago").
 *  - legado: campo do freeTier que o app antigo lê. Fica espelhado: pago => false; livre ou por dia => true.
 *  - padrao: como fica enquanto o admin não escolheu (igual ao que o app já fazia).
 *  - segue: enquanto o admin não escolheu, vale o mesmo modo desta outra função. Antes da lista completa,
 *    excluir e fotos andavam com "editar", duplicar com "cadastrar", os desenhos com a aba de ligações e a
 *    ficha digitada com o cálculo: assim nada fica livre ou travado sem o admin querer.
 *
 * O app tem a mesma lista em src/core/permissoes/recursos.ts (títulos e textos ficam lá).
 */
export const MODOS_RECURSO = ["livre", "pago", "limite"];
export const POR_DIA_MIN = 1;
export const POR_DIA_MAX = 1000;

// Uma legado por campo do freeTier: duas funções no mesmo campo brigariam no espelho.
// "esquemas" é a aba Ligação (o "Esquema de ligação" do app 1.x).
export const RECURSOS = {
  abrirMotor: { porDia: true, legado: null, padrao: "livre" },
  cadastrarMotores: { porDia: true, legado: "canRegisterMotors", padrao: "livre" },
  editarMotores: { porDia: true, legado: "canEditMotors", padrao: "livre" },
  excluirMotores: { porDia: true, legado: null, padrao: "livre", segue: "editarMotores" },
  duplicarMotor: { porDia: true, legado: null, padrao: "livre", segue: "cadastrarMotores" },
  // Cadastrar motor pela foto da anotação (IA do opencode.ai ou do DeepSeek, 06/12/2026). Começa só para quem assina: cada leitura custa.
  motorPorFoto: { porDia: true, legado: null, padrao: "pago" },
  // Cadastro por vídeo (09/12/2026): o servidor baixa, corta em quadros, transcreve e a IA cadastra o motor. Começa pago: cada leitura custa.
  motorPorVideo: { porDia: true, legado: null, padrao: "pago" },
  // Cadastro por PDF (09/12/2026): a IA lê o PDF (tabela de fabricante, fichas) e cadastra todos os motores. Começa pago.
  motorPorPdf: { porDia: true, legado: null, padrao: "pago" },
  fotosMotor: { porDia: true, legado: null, padrao: "livre", segue: "editarMotores" },
  historicoMotor: { porDia: true, legado: null, padrao: "livre" },
  favoritos: { porDia: true, legado: null, padrao: "livre" },
  exportar: { porDia: true, legado: null, padrao: "livre" },
  abrirFicha: { porDia: true, legado: null, padrao: "livre" },
  adaptarFicha: { porDia: true, legado: null, padrao: "livre" },
  esquemasParecidos: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  pedirFicha: { porDia: true, legado: null, padrao: "livre" },
  desenhoPlanificado: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  desenhoCircular: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  esquemaEletrico: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  placaBornes: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  vista3d: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  esquemas: { porDia: true, legado: "canAccessEsquemas", padrao: "livre" },
  telaCheia: { porDia: true, legado: null, padrao: "livre", segue: "esquemas" },
  verPdf: { porDia: true, legado: null, padrao: "livre" },
  gerarPdf: { porDia: true, legado: "canGeneratePDF", padrao: "pago" },
  orcamento: { porDia: true, legado: "canGenerateOrcamento", padrao: "pago" },
  laudo: { porDia: true, legado: "canGenerateLaudo", padrao: "pago" },
  recibo: { porDia: true, legado: "canGenerateRecibo", padrao: "pago" },
  garantia: { porDia: true, legado: "canGenerateGarantia", padrao: "pago" },
  assinatura: { porDia: true, legado: null, padrao: "livre" },
  receberMotor: { porDia: true, legado: null, padrao: "livre" },
  registrarRetirada: { porDia: true, legado: null, padrao: "livre" },
  clientes: { porDia: true, legado: null, padrao: "livre" },
  itensFrequentes: { porDia: true, legado: null, padrao: "livre" },
  funcionarios: { porDia: true, legado: null, padrao: "livre" },
  calcular: { porDia: true, legado: null, padrao: "livre" },
  fichaAvulsa: { porDia: true, legado: null, padrao: "livre", segue: "calcular" },
  induzido: { porDia: true, legado: null, padrao: "livre" },
  trocarTensao: { porDia: true, legado: null, padrao: "livre" },
  fios: { porDia: true, legado: null, padrao: "livre" },
  tabelaAwg: { porDia: true, legado: null, padrao: "livre" },
  ajusteBancada: { porDia: true, legado: null, padrao: "livre" },
  guiaMedidas: { porDia: true, legado: null, padrao: "livre" },
};

export const CHAVES_RECURSO = Object.keys(RECURSOS);

/** Lê um item salvo (o subdocumento pode vir como Map, documento ou objeto simples). */
function salvoDe(salvos, chave) {
  if (!salvos) return null;
  const v = typeof salvos.get === "function" ? salvos.get(chave) : salvos[chave];
  if (!v) return null;
  return typeof v.toObject === "function" ? v.toObject() : v;
}

/**
 * Modo de cada função no plano gratuito, como o servidor aplica.
 * `freeTier` já normalizado (com padrões). O campo legado manda quando discorda do salvo,
 * para o admin do app antigo continuar valendo: false é sempre "pago"; true com "pago" salvo vira "livre".
 */
export function modosDoPlanoGratis(freeTier, freeFeatures) {
  const out = {};
  const seguindo = [];
  for (const [chave, def] of Object.entries(RECURSOS)) {
    const s = salvoDe(freeFeatures, chave);
    let modo = s && MODOS_RECURSO.includes(s.mode) && (s.mode !== "limite" || def.porDia) ? s.mode : null;
    let porDia = modo === "limite" ? Number(s.perDay) : undefined;
    if (modo === "limite" && !(porDia >= POR_DIA_MIN && porDia <= POR_DIA_MAX)) modo = null;
    if (def.legado) {
      const liberado = freeTier?.[def.legado] !== false;
      if (!liberado) modo = "pago";
      else if (!modo || modo === "pago") modo = "livre";
    }
    if (!modo && def.segue) {
      seguindo.push(chave);
      continue;
    }
    if (!modo) modo = def.padrao;
    out[chave] = modo === "limite" ? { modo, porDia } : { modo };
  }
  // Sem escolha salva: a mesma regra da função que ela acompanhava (as seguidas não seguem outra).
  for (const chave of seguindo) out[chave] = { ...(out[RECURSOS[chave].segue] ?? { modo: RECURSOS[chave].padrao }) };
  return out;
}

/**
 * Valida o que o admin mandou (POST /api/config, bloco freeFeatures).
 * Devolve { salvar: { chave: { mode, perDay? } }, legado: { campoDoFreeTier: boolean } } ou { erro }.
 */
export function normalizarRecursosGratis(entrada) {
  if (!entrada || typeof entrada !== "object" || Array.isArray(entrada)) return { erro: "freeFeatures deve ser um objeto." };
  const salvar = {};
  const legado = {};
  for (const [chave, valor] of Object.entries(entrada)) {
    const def = RECURSOS[chave];
    if (!def) return { erro: `Função desconhecida: ${String(chave).slice(0, 40)}.` };
    const mode = valor && typeof valor === "object" ? valor.mode : undefined;
    if (!MODOS_RECURSO.includes(mode)) return { erro: `Modo inválido em ${chave}.` };
    if (mode === "limite") {
      if (!def.porDia) return { erro: `${chave} não aceita limite por dia.` };
      const perDay = Number(valor.perDay);
      if (!Number.isInteger(perDay) || perDay < POR_DIA_MIN || perDay > POR_DIA_MAX) {
        return { erro: `Vezes por dia de ${chave} deve ser um número inteiro de ${POR_DIA_MIN} a ${POR_DIA_MAX}.` };
      }
      salvar[chave] = { mode, perDay };
    } else {
      salvar[chave] = { mode };
    }
    if (def.legado) legado[def.legado] = mode !== "pago";
  }
  return { salvar, legado };
}

/** Dia corrente no horário de Brasília, "AAAA-MM-DD" (o limite por dia vira à meia-noite daqui). */
export function diaDeHoje(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}
