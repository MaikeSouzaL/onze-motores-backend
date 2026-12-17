/**
 * Edição de uma ficha do acervo pelo painel admin: confere cada campo enviado e devolve o que gravar.
 * Só os campos técnicos da ficha e o link do vídeo no YouTube mudam; a chave, a origem (arquivo, página, OCR), a foto
 * e a versão do seed nunca.
 * Campo vazio (null ou "") apaga o valor. Campo desconhecido é recusado.
 */
import { textoDeBuscaAcervo } from "./acervoNormalizacao.js";
import { idDoYoutube, linkDoVideo } from "./leituraVideo.js";

const TEXTOS = { marca: 60, aplicacao: 120, tensao: 40, carcaca: 40, capacitor: 60, potenciaCvTexto: 80 };
/** Limites de cada número. Sem `min`, o valor só precisa ser maior que zero. */
const NUMEROS = {
  potenciaCv: { max: 5000 },
  potenciaKw: { max: 4000 },
  polos: { max: 48, inteiro: true, min: 2 },
  frequencia: { max: 400, inteiro: true, min: 10 },
  ranhuras: { max: 400, inteiro: true, min: 1 },
  diametroInterno: { max: 5000 },
  diametroExterno: { max: 5000 },
  diametroRotor: { max: 5000 },
  comprimento: { max: 5000 },
  correnteNominal: { max: 10000 },
  correnteVazio: { max: 10000 },
  rpm: { max: 100000, inteiro: true, min: 1 },
};
const NOMES = {
  marca: "Marca",
  aplicacao: "Aplicação",
  tensao: "Tensão",
  carcaca: "Carcaça",
  capacitor: "Capacitor",
  potenciaCvTexto: "Texto da potência",
  potenciaCv: "Potência (cv)",
  potenciaKw: "Potência (kW)",
  polos: "Polos",
  frequencia: "Frequência",
  ranhuras: "Ranhuras",
  diametroInterno: "Diâmetro interno",
  diametroExterno: "Diâmetro externo",
  diametroRotor: "Diâmetro do rotor",
  comprimento: "Comprimento",
  correnteNominal: "Corrente nominal",
  correnteVazio: "Corrente a vazio",
  rpm: "Rotação",
  fase: "Fase",
  cabos: "Cabos",
  enrolamentos: "Enrolamentos",
  video: "Vídeo no YouTube",
};

const numeroFinito = (v) => typeof v === "number" && Number.isFinite(v);
const vazio = (v) => v === null || v === "";

function listaDeNumeros(v, { max = 40, teto = 100000, inteiro = false } = {}) {
  return Array.isArray(v) && v.length <= max && v.every((x) => numeroFinito(x) && x >= 0 && x <= teto && (!inteiro || Number.isInteger(x)));
}

/** Um enrolamento no formato curto do acervo ({ n, f, es, ps, … }); null quando está certo, senão o motivo. */
export function erroDoEnrolamento(e) {
  if (!e || typeof e !== "object" || Array.isArray(e)) return "cada enrolamento precisa ser um objeto";
  const permitidas = new Set(["n", "f", "es", "ps", "pt", "pg", "eg", "cm", "lg", "bg", "gf", "r"]);
  const sobra = Object.keys(e).find((k) => !permitidas.has(k));
  if (sobra) return `campo desconhecido no enrolamento: ${sobra}`;
  if (e.n !== undefined && !(typeof e.n === "string" && e.n.length >= 1 && e.n.length <= 12)) return "tipo do enrolamento inválido";
  if (e.f !== undefined) {
    const ok =
      Array.isArray(e.f) &&
      e.f.length <= 6 &&
      e.f.every(
        (x) =>
          Array.isArray(x) &&
          x.length >= 2 &&
          x.length <= 4 &&
          x.every((y) => numeroFinito(y) && y >= 0) &&
          Number.isInteger(x[0]) &&
          x[0] >= 1 &&
          x[0] <= 48 &&
          x[1] <= 50 &&
          (x[2] === undefined || x[2] <= 20) &&
          (x[3] === undefined || x[3] <= 10) &&
          (x[1] > 0 || (x[2] ?? 0) > 0)
      );
    if (!ok) return "fios inválidos: use quantidade e bitola, por exemplo 1x18";
  }
  if (e.es !== undefined && !listaDeNumeros(e.es)) return "espiras inválidas";
  if (e.ps !== undefined && !listaDeNumeros(e.ps, { teto: 400, inteiro: true })) return "passos inválidos";
  for (const k of ["pg", "eg"]) if (e[k] !== undefined && !(Array.isArray(e[k]) && e[k].length <= 40 && e[k].every((l) => listaDeNumeros(l)))) return `grupos inválidos (${k})`;
  for (const [k, max] of [["pt", 80], ["cm", 160], ["lg", 160]]) if (e[k] !== undefined && !(typeof e[k] === "string" && e[k].length <= max)) return `texto longo demais (${k})`;
  for (const [k, max] of [["bg", 1000], ["gf", 1000], ["r", 1000000]]) if (e[k] !== undefined && !(numeroFinito(e[k]) && e[k] >= 0 && e[k] <= max)) return `número inválido (${k})`;
  return null;
}

/**
 * Confere a edição e monta a gravação.
 * @param {Record<string, unknown>} corpo  só os campos que mudaram
 * @param {Record<string, unknown>} atual  o documento como está no banco
 * @returns {{ erros: Record<string,string> } | { set: Record<string, unknown>, unset: Record<string, ''>, busca: string }}
 */
export function validarEdicaoAcervo(corpo, atual) {
  const erros = {};
  const set = {};
  const unset = {};
  if (!corpo || typeof corpo !== "object" || Array.isArray(corpo)) return { erros: { geral: "Envie os campos da ficha." } };
  for (const [campo, valor] of Object.entries(corpo)) {
    const nome = NOMES[campo];
    if (!nome) {
      erros[campo] = "Este campo não pode ser mudado pelo painel.";
      continue;
    }
    if (campo in TEXTOS) {
      if (vazio(valor)) unset[campo] = "";
      else if (typeof valor !== "string" || !valor.trim() || valor.trim().length > TEXTOS[campo]) erros[campo] = `${nome}: texto de até ${TEXTOS[campo]} letras.`;
      else set[campo] = valor.trim();
    } else if (campo in NUMEROS) {
      const r = NUMEROS[campo];
      if (vazio(valor)) unset[campo] = "";
      else if (!numeroFinito(valor) || valor > r.max || (r.inteiro && !Number.isInteger(valor)) || (r.min !== undefined ? valor < r.min : valor <= 0))
        erros[campo] = `${nome}: número entre ${r.min ?? "0"} e ${r.max}${r.inteiro ? ", sem vírgula" : ""}.`;
      else if (campo === "polos" && valor % 2 !== 0) erros[campo] = "Polos: número par (2, 4, 6…).";
      else set[campo] = valor;
    } else if (campo === "fase") {
      // Fase e tipo andam juntos, como no seed: 1 = "m", 3 = "t", sem fase = "?".
      if (vazio(valor)) {
        unset.fase = "";
        set.tipo = "?";
      } else if (valor === 1 || valor === 3) {
        set.fase = valor;
        set.tipo = valor === 1 ? "m" : "t";
      } else erros.fase = "Fase: 1 (monofásico) ou 3 (trifásico).";
    } else if (campo === "cabos") {
      if (vazio(valor)) unset.cabos = "";
      else if (
        typeof valor !== "object" ||
        Array.isArray(valor) ||
        Object.keys(valor).length > 30 ||
        Object.entries(valor).some(([k, v]) => !k.trim() || k.length > 20 || typeof v !== "string" || !v.trim() || v.length > 40)
      )
        erros.cabos = "Cabos: até 30 linhas de terminal e cor (por exemplo T1/U1: AZ).";
      else set.cabos = Object.fromEntries(Object.entries(valor).map(([k, v]) => [k.trim(), v.trim()]));
    } else if (campo === "video") {
      // Como o "Vídeo no YouTube" do motor (pedido do dono, 17/12/2026): o app mostra o botão "Assistir ao vídeo".
      const id = vazio(valor) ? null : typeof valor === "string" ? idDoYoutube(valor) : null;
      if (vazio(valor)) unset.video = "";
      else if (!id) erros.video = "Vídeo no YouTube: cole o link do vídeo, por exemplo https://youtu.be/...";
      else set.video = linkDoVideo(id);
    } else if (campo === "enrolamentos") {
      if (!Array.isArray(valor) || valor.length > 4) erros.enrolamentos = "Enrolamentos: até 4.";
      else {
        const motivo = valor.map(erroDoEnrolamento).find(Boolean);
        if (motivo) erros.enrolamentos = `Enrolamentos: ${motivo}.`;
        else set.enrolamentos = valor;
      }
    }
  }
  if (Object.keys(erros).length) return { erros };
  const final = { ...atual, ...set };
  for (const k of Object.keys(unset)) delete final[k];
  return { set, unset, busca: textoDeBuscaAcervo(final) };
}
