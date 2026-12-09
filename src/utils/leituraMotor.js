/**
 * Cadastro de motor pela foto da anotação (06/12/2026): o que a IA recebe de instrução e como a resposta dela vira
 * os campos do motor (os mesmos do POST /api/v2/motores). Nada aqui chama a IA nem o banco: dá para testar puro.
 */
import { validar, motorCriarSchema, bobinagemSchema } from "../validators/v2.validator.js";

/** Os campos do motor que a IA preenche, com o formato de cada um (a foto e o vídeo usam os mesmos). */
export const CAMPOS_PARA_IA = `Campos de texto (como está escrito, com a unidade quando houver):
- "marca": fabricante (ex.: WEG, Eberle, Kohlbach, Voges, Arno, Siemens).
- "modelo": modelo ou carcaça (ex.: "W22", "90L").
- "potencia": ex.: "1 cv", "0,75 kW", "1/2 hp".
- "rotacao": ex.: "1730 rpm".
- "voltagem": ex.: "220/380 V".
- "frequencia": ex.: "60 Hz".
- "fase": "Monofásico" ou "Trifásico".
- "amperagem": ex.: "3,2/1,8 A".
- "ip": grau de proteção, ex.: "IP55".
- "pacote": comprimento do pacote de chapas, ex.: "90 mm".
- "diametro": diâmetro interno do estator, ex.: "110 mm".
- "canal": número de ranhuras (canais), ex.: "36".
- "area": área da ranhura.
- "condutorPorRanhura", "gruposPorFase", "bobinasPorGrupo".
- "passe": passo das bobinas, ex.: "1-8-10" ou "1:8 1:10".
- "espiras": espiras por bobina, ex.: "40" ou "30-40-50".
- "bitolaFio": fio, ex.: "2x19 AWG" ou "1x0,80 mm".
- "ligacao": ex.: "Estrela", "Triângulo", "Série", "Paralelo", "YY".
- "possuiAuxiliar": true quando há bobina auxiliar (de partida).
- "auxiliar": { "passe", "espiras", "fio", "capacitor" } da bobina auxiliar.
- "observacoes": o que está escrito e não cabe nos campos acima (cliente, data, defeito, contas).

Se der para entender, preencha também "bobinagem" só com números:
{ "fases": 1 ou 3, "polos": 2, 4, 6..., "ranhuras": número, "camadas": "unica" ou "dupla" ou "mista",
  "passos": [o x de cada passo 1:x], "espiras": [espiras de cada bobina, na ordem dos passos],
  "fios": [{ "quantidade": fios em paralelo, "awg": número } ou { "quantidade": n, "mm": diâmetro }],
  "ligacao": texto, "gruposPorFase": número, "bobinasPorGrupo": número,
  "auxiliar": { "passos": [...], "espiras": [...], "fios": [...], "capacitor": texto } }
Os polos podem vir da rotação quando não estiverem escritos (cerca de 3600 rpm = 2, 1800 = 4, 1200 = 6, 900 = 8).`;

export const INSTRUCAO_SISTEMA = `Você lê fotos de anotações feitas à mão (caderno, papel, ficha) por rebobinadores de motores elétricos no Brasil e devolve os dados do motor em JSON.
Regras:
- Copie o que está escrito. Não invente valores que não estão na foto.
- Campo que não aparece na foto: deixe de fora.
- Responda SÓ com um objeto JSON, sem nenhum texto antes ou depois.

${CAMPOS_PARA_IA}

Também:
- "duvidas": lista com o nome dos campos que você leu com dúvida (letra difícil, borrada ou cortada).
- "maisDeUmMotor": true quando a foto tem anotações de mais de um motor (leia só o primeiro).
- Se a foto não tiver anotação de motor: { "naoEMotor": true }.`;

export const TEXTO_PEDIDO = "Leia esta anotação de motor e devolva o JSON.";

const TEXTOS = {
  marca: 200,
  modelo: 200,
  potencia: 60,
  rotacao: 60,
  voltagem: 60,
  frequencia: 40,
  fase: 40,
  amperagem: 60,
  ip: 20,
  pacote: 60,
  diametro: 60,
  canal: 40,
  area: 60,
  condutorPorRanhura: 60,
  gruposPorFase: 60,
  bobinasPorGrupo: 60,
  passe: 120,
  espiras: 120,
  bitolaFio: 120,
  ligacao: 120,
  observacoes: 5000,
};
const TEXTOS_AUXILIAR = { passe: 120, espiras: 120, fio: 120, capacitor: 60 };
export const CAMPOS_LIDOS = [...Object.keys(TEXTOS), "possuiAuxiliar", "auxiliar", "bobinagem"];

/** Texto limpo e cortado no tamanho do campo; vazio vira undefined. Número vira texto; lista vira "a, b". */
function texto(v, max) {
  let s;
  if (typeof v === "string") s = v;
  else if (typeof v === "number" && Number.isFinite(v)) s = String(v).replace(".", ",");
  else if (Array.isArray(v)) s = v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
  else return undefined;
  s = s.replace(/\s+/g, " ").trim().slice(0, max).trim();
  return s || undefined;
}

/** Número de dentro do texto ("36 ranhuras" -> 36, "0,80" -> 0.8). */
function numero(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const m = v.replace(",", ".").match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : undefined;
}

function inteiro(v, min, max) {
  const n = numero(v);
  if (n === undefined) return undefined;
  const i = Math.round(n);
  return i >= min && i <= max ? i : undefined;
}

function listaDeNumeros(v) {
  const lista = Array.isArray(v) ? v : typeof v === "string" ? v.split(/[\s,;/-]+/) : [];
  return lista
    .map(numero)
    .filter((n) => n !== undefined && n >= 0 && n <= 1000)
    .slice(0, 60);
}

function fios(v) {
  if (!Array.isArray(v)) return [];
  const saida = [];
  for (const f of v.slice(0, 10)) {
    if (!f || typeof f !== "object") continue;
    const quantidade = inteiro(f.quantidade ?? 1, 1, 50) ?? 1;
    const awg = numero(f.awg);
    const mm = numero(f.mm);
    const item = { quantidade };
    if (awg !== undefined && awg >= 0 && awg <= 60) item.awg = awg;
    if (mm !== undefined && mm > 0 && mm <= 20) item.mm = mm;
    if (item.awg !== undefined || item.mm !== undefined) saida.push(item);
  }
  return saida;
}

function faseDoTexto(s) {
  if (!s) return s;
  const t = s.toLowerCase();
  if (/mono|^1\b|1\s*f/.test(t)) return "Monofásico";
  if (/tri|^3\b|3\s*f/.test(t)) return "Trifásico";
  return s;
}

function bobinagemDe(b) {
  if (!b || typeof b !== "object") return undefined;
  const r = {};
  const fases = inteiro(b.fases, 1, 3);
  if (fases === 1 || fases === 3) r.fases = fases;
  const polos = inteiro(b.polos, 2, 48);
  if (polos !== undefined && polos % 2 === 0) r.polos = polos;
  const ranhuras = inteiro(b.ranhuras, 1, 400);
  if (ranhuras !== undefined) r.ranhuras = ranhuras;
  if (["unica", "dupla", "mista"].includes(b.camadas)) r.camadas = b.camadas;
  const passos = listaDeNumeros(b.passos);
  if (passos.length) r.passos = passos;
  const espiras = listaDeNumeros(b.espiras);
  if (espiras.length) r.espiras = espiras;
  const f = fios(b.fios);
  if (f.length) r.fios = f;
  const ligacao = texto(b.ligacao, 60);
  if (ligacao) r.ligacao = ligacao;
  const gpf = inteiro(b.gruposPorFase, 0, 100);
  if (gpf !== undefined) r.gruposPorFase = gpf;
  const bpg = inteiro(b.bobinasPorGrupo, 0, 100);
  if (bpg !== undefined) r.bobinasPorGrupo = bpg;
  if (b.auxiliar && typeof b.auxiliar === "object") {
    const a = {};
    const ap = listaDeNumeros(b.auxiliar.passos);
    if (ap.length) a.passos = ap;
    const ae = listaDeNumeros(b.auxiliar.espiras);
    if (ae.length) a.espiras = ae;
    const af = fios(b.auxiliar.fios);
    if (af.length) a.fios = af;
    const cap = texto(b.auxiliar.capacitor, 60);
    if (cap) a.capacitor = cap;
    if (Object.keys(a).length) r.auxiliar = a;
  }
  // Sem ranhuras, passos, espiras nem fios, o resto não desenha nada: fica de fora.
  if (!r.ranhuras && !r.passos && !r.espiras && !r.fios) return undefined;
  r.origem = "manual";
  return validar(bobinagemSchema, r).erro ? undefined : r;
}

/**
 * Converte a resposta da IA nos campos do motor. Devolve:
 *  { naoEMotor: true } quando a foto não tem anotação de motor;
 *  { motor, duvidas, maisDeUmMotor } com só os campos lidos (motor pode vir vazio: {}).
 */
export function motorDaLeitura(obj) {
  if (!obj || typeof obj !== "object") return { motor: {}, duvidas: [], maisDeUmMotor: false };
  if (obj.naoEMotor === true) return { naoEMotor: true };

  const motor = {};
  for (const [campo, max] of Object.entries(TEXTOS)) {
    const v = texto(obj[campo], max);
    if (v !== undefined) motor[campo] = v;
  }
  if (motor.fase) motor.fase = faseDoTexto(motor.fase);

  const aux = {};
  if (obj.auxiliar && typeof obj.auxiliar === "object") {
    for (const [campo, max] of Object.entries(TEXTOS_AUXILIAR)) {
      const v = texto(obj.auxiliar[campo], max);
      if (v !== undefined) aux[campo] = v;
    }
  }
  if (Object.keys(aux).length) motor.auxiliar = aux;
  if (obj.possuiAuxiliar === true || motor.auxiliar) motor.possuiAuxiliar = true;

  const bob = bobinagemDe(obj.bobinagem);
  if (bob) motor.bobinagem = bob;

  // Mesma validação do cadastro: o que não passar fica de fora (nunca trava a leitura inteira).
  let final = motor;
  if (Object.keys(final).length) {
    const r = validar(motorCriarSchema, final);
    if (r.erro) {
      const ruins = new Set(r.erro.map((e) => String(e.campo).split(".")[0]));
      final = Object.fromEntries(Object.entries(final).filter(([k]) => !ruins.has(k)));
    } else {
      final = r.valor;
    }
  }

  const duvidas = Array.isArray(obj.duvidas)
    ? [...new Set(obj.duvidas.filter((d) => typeof d === "string").map((d) => d.trim().split(".")[0]))].filter((d) => CAMPOS_LIDOS.includes(d) && final[d] !== undefined)
    : [];
  return { motor: final, duvidas, maisDeUmMotor: obj.maisDeUmMotor === true };
}
