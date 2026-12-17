/**
 * Formulário da ficha do acervo no painel: a ficha vira texto nos campos, e os campos voltam a ser ficha.
 * `lerFormFicha` devolve o que mandar ao servidor (só o que mudou; null apaga), os erros de digitação e a ficha
 * como ficaria (para o desenho de prévia). O que o admin não mexeu vai igual ao que estava, inclusive os campos do
 * enrolamento que o formulário não mostra (pt, pg, eg, bg, gf, r).
 */
import type { EnrolamentoAcervo, FioAcervo } from '@/rebobinagem';
import { lerNumero } from '@/lib/util';
import { idDoVideoYoutube, type ItemAcervo } from './acervo';

export const CAMPOS_TEXTO = { marca: 60, aplicacao: 120, tensao: 40, carcaca: 40, capacitor: 60 } as const;
export const CAMPOS_NUMERO = {
  potenciaCv: { inteiro: false },
  potenciaKw: { inteiro: false },
  polos: { inteiro: true },
  rpm: { inteiro: true },
  frequencia: { inteiro: true },
  correnteNominal: { inteiro: false },
  correnteVazio: { inteiro: false },
  ranhuras: { inteiro: true },
  diametroInterno: { inteiro: false },
  diametroExterno: { inteiro: false },
  diametroRotor: { inteiro: false },
  comprimento: { inteiro: false },
} as const;
type CampoTexto = keyof typeof CAMPOS_TEXTO;
type CampoNumero = keyof typeof CAMPOS_NUMERO;

/** Os tipos de enrolamento que o app conhece. */
export const TIPOS_ENROLAMENTO = [
  { valor: 'trif', texto: 'Trifásico' },
  { valor: 'prin', texto: 'Principal' },
  { valor: 'auxi', texto: 'Auxiliar' },
  { valor: 'exci', texto: 'Excitação' },
  { valor: 'enro', texto: 'Enrolamento' },
];
export const MAX_ENROLAMENTOS = 4;

export type FormEnrolamento = { n: string; fios: string; passos: string; espiras: string; camada: string; ligacao: string; original: EnrolamentoAcervo | null };
export type FaseForm = '1' | '3' | 'sem';
export type FormFicha = Record<CampoTexto | CampoNumero, string> & { fase: FaseForm; cabos: string; enrolamentos: FormEnrolamento[]; video: string };

/* ---------- ficha → texto ---------- */

export const numeroTexto = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) ? String(n).replace('.', ',') : '');

/** [[1, 18], [1, 19, 0.9, 1]] → "1x18 + 1x19 (0,9 mm) Al". */
export function textoDosFios(f: FioAcervo[] | undefined): string {
  return (f ?? [])
    .map(([q, awg, mm, al]) => {
      const base = awg > 0 ? `${q}x${numeroTexto(awg)}${mm ? ` (${numeroTexto(mm)} mm)` : ''}` : `${q}x${numeroTexto(mm)} mm`;
      return al ? `${base} Al` : base;
    })
    .join(' + ');
}
export const textoDaLista = (l: number[] | undefined) => (l ?? []).map(numeroTexto).join(', ');
export const textoDosCabos = (c: Record<string, string> | null | undefined) =>
  Object.entries(c ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');

export function formDoEnrolamento(e: EnrolamentoAcervo | null): FormEnrolamento {
  return {
    // Enrolamento novo começa trifásico; o que veio sem tipo continua sem tipo até o admin escolher.
    n: e ? (e.n ?? '') : 'trif',
    fios: textoDosFios(e?.f),
    passos: textoDaLista(e?.ps),
    espiras: textoDaLista(e?.es),
    camada: e?.cm ?? '',
    ligacao: e?.lg ?? '',
    original: e,
  };
}

export function formDeFicha(i: ItemAcervo): FormFicha {
  const f = { fase: i.fase === 1 ? '1' : i.fase === 3 ? '3' : 'sem', cabos: textoDosCabos(i.cabos), enrolamentos: (i.enrolamentos ?? []).map(formDoEnrolamento), video: i.video ?? '' } as FormFicha;
  for (const c of Object.keys(CAMPOS_TEXTO) as CampoTexto[]) f[c] = i[c] ?? '';
  for (const c of Object.keys(CAMPOS_NUMERO) as CampoNumero[]) f[c] = numeroTexto(i[c]);
  return f;
}

/* ---------- texto → ficha ---------- */

const FIO = /^(\d+)\s*[x×*]\s*(\d+(?:[.,]\d+)?)\s*(mm)?\s*(?:\(\s*(\d+(?:[.,]\d+)?)\s*mm\s*\))?\s*(al)?$/i;

/** "1x18 + 2x19 (0,9 mm) Al" ou "1x0,9 mm"; um número sozinho é um fio daquela bitola. */
export function lerFios(texto: string): { f?: FioAcervo[]; erro?: string } {
  const partes = texto
    .split(/\s*[+;]\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!partes.length) return { f: [] };
  if (partes.length > 6) return { erro: 'No máximo 6 fios.' };
  const f: FioAcervo[] = [];
  for (const p of partes) {
    const so = /^\d+(?:[.,]\d+)?$/.test(p) ? `1x${p}` : p;
    const m = so.match(FIO);
    if (!m) return { erro: `Não entendi "${p}". Use quantidade x bitola, por exemplo 1x18 + 1x19.` };
    const q = Number(m[1]);
    const valor = lerNumero(m[2]) ?? 0;
    const emMm = !!m[3];
    const mm = emMm ? valor : m[4] ? (lerNumero(m[4]) ?? 0) : 0;
    const awg = emMm ? 0 : valor;
    if (q < 1 || q > 48) return { erro: 'Quantidade de fios de 1 a 48.' };
    if (awg > 50 || mm > 20 || (awg <= 0 && mm <= 0)) return { erro: 'Bitola até 50 AWG (ou diâmetro até 20 mm).' };
    const fio: number[] = [q, awg];
    if (mm || m[5]) fio.push(mm);
    if (m[5]) fio.push(1);
    f.push(fio as FioAcervo);
  }
  return { f };
}

/** "8, 10" ou "1:8 1:10" → [8, 10]. */
export function lerPassos(texto: string): { ps?: number[]; erro?: string } {
  const partes = texto.split(/[\s,;]+/).filter(Boolean);
  const ps: number[] = [];
  for (const p of partes) {
    const m = p.match(/^(?:1\s*[:\-–]\s*)?(\d+)$/);
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 400) return { erro: `Não entendi "${p}". Escreva os passos assim: 8, 10 (de 1:8 e 1:10).` };
    ps.push(Number(m[1]));
  }
  if (ps.length > 40) return { erro: 'No máximo 40 passos.' };
  return { ps };
}

/** "40, 32" → [40, 32]. */
export function lerEspiras(texto: string): { es?: number[]; erro?: string } {
  const partes = texto.split(/[\s;,/]+/).filter(Boolean);
  const es: number[] = [];
  for (const p of partes) {
    if (!/^\d+$/.test(p) || Number(p) > 100000) return { erro: `Não entendi "${p}". Escreva as espiras assim: 40, 32.` };
    es.push(Number(p));
  }
  if (es.length > 40) return { erro: 'No máximo 40 números.' };
  return { es };
}

/** Uma linha por terminal: "T1/U1: AZ". Vazio apaga os cabos. */
export function lerCabos(texto: string): { cabos?: Record<string, string> | null; erro?: string } {
  const linhas = texto
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!linhas.length) return { cabos: null };
  if (linhas.length > 30) return { erro: 'No máximo 30 linhas.' };
  const cabos: Record<string, string> = {};
  for (const l of linhas) {
    const m = l.match(/^([^:=]+?)\s*[:=]\s*(.+)$/);
    if (!m || m[1].length > 20 || m[2].length > 40) return { erro: `Não entendi "${l}". Uma linha por terminal, assim: T1/U1: AZ.` };
    cabos[m[1]] = m[2];
  }
  return { cabos };
}

/** Monta um enrolamento a partir dos campos, guardando do original tudo o que não mudou. */
export function enrolamentoDoForm(e: FormEnrolamento): { enrolamento: EnrolamentoAcervo; erros: Partial<Record<'fios' | 'passos' | 'espiras', string>> } {
  const o = e.original ?? {};
  const novo: EnrolamentoAcervo = { ...o };
  if (e.n !== (o.n ?? '')) {
    if (e.n) novo.n = e.n;
    else delete novo.n;
  }
  const erros: Partial<Record<'fios' | 'passos' | 'espiras', string>> = {};
  if (e.fios.trim() !== textoDosFios(o.f)) {
    const r = lerFios(e.fios);
    if (r.erro) erros.fios = r.erro;
    else if (r.f?.length) novo.f = r.f;
    else delete novo.f;
  }
  if (e.passos.trim() !== textoDaLista(o.ps)) {
    const r = lerPassos(e.passos);
    if (r.erro) erros.passos = r.erro;
    else {
      if (r.ps?.length) novo.ps = r.ps;
      else delete novo.ps;
      // O texto e os grupos dos passos vinham dos passos antigos: deixariam a ficha dizendo duas coisas.
      if (JSON.stringify(novo.ps ?? []) !== JSON.stringify(o.ps ?? [])) {
        delete novo.pt;
        delete novo.pg;
        delete novo.eg;
      }
    }
  }
  if (e.espiras.trim() !== textoDaLista(o.es)) {
    const r = lerEspiras(e.espiras);
    if (r.erro) erros.espiras = r.erro;
    else {
      if (r.es?.length) novo.es = r.es;
      else delete novo.es;
      if (JSON.stringify(novo.es ?? []) !== JSON.stringify(o.es ?? [])) delete novo.eg;
    }
  }
  for (const [campo, chave] of [
    ['camada', 'cm'],
    ['ligacao', 'lg'],
  ] as const) {
    const t = e[campo].trim();
    if (t === (o[chave] ?? '').trim()) continue;
    if (t) novo[chave] = t;
    else delete novo[chave];
  }
  return { enrolamento: novo, erros };
}

export type LeituraForm = {
  /** Só o que mudou, como o PUT espera (null apaga). */
  corpo: Record<string, unknown>;
  /** Por campo do formulário: marca, polos, cabos, enrolamento-0-fios… */
  erros: Record<string, string>;
  /** A ficha como ficaria, para a prévia do desenho (campos com erro ficam como estavam). */
  previa: ItemAcervo;
};

export function lerFormFicha(i: ItemAcervo, f: FormFicha): LeituraForm {
  const corpo: Record<string, unknown> = {};
  const erros: Record<string, string> = {};
  const previa: ItemAcervo = { ...i };
  for (const c of Object.keys(CAMPOS_TEXTO) as CampoTexto[]) {
    const t = f[c].trim();
    if (t === (i[c] ?? '').trim()) continue;
    corpo[c] = t || null;
    previa[c] = t || null;
  }
  for (const c of Object.keys(CAMPOS_NUMERO) as CampoNumero[]) {
    const t = f[c].trim();
    if (t === numeroTexto(i[c])) continue;
    if (!t) {
      corpo[c] = null;
      previa[c] = null;
      continue;
    }
    const n = lerNumero(t);
    if (n === null) erros[c] = 'Digite um número.';
    else if (CAMPOS_NUMERO[c].inteiro && !Number.isInteger(n)) erros[c] = 'Número inteiro, sem vírgula.';
    else if (n <= 0) erros[c] = 'Maior que zero.';
    else if (c === 'polos' && (n % 2 !== 0 || n > 48)) erros[c] = 'Número par, de 2 a 48.';
    else {
      corpo[c] = n;
      previa[c] = n;
    }
  }
  // O texto de potência lido da tabela vale mais que o número na tela e no cálculo: com a potência corrigida, sai.
  if ('potenciaCv' in corpo && i.potenciaCvTexto) {
    corpo.potenciaCvTexto = null;
    previa.potenciaCvTexto = null;
  }
  const faseAntes = i.fase === 1 ? '1' : i.fase === 3 ? '3' : 'sem';
  if (f.fase !== faseAntes) {
    const fase = f.fase === 'sem' ? null : f.fase === '1' ? 1 : 3;
    corpo.fase = fase;
    previa.fase = fase;
    previa.tipo = fase === 1 ? 'm' : fase === 3 ? 't' : '?';
  }
  if (f.cabos.trim() !== textoDosCabos(i.cabos)) {
    const r = lerCabos(f.cabos);
    if (r.erro) erros.cabos = r.erro;
    else {
      corpo.cabos = r.cabos;
      previa.cabos = r.cabos ?? null;
    }
  }
  // Link do vídeo do motor no YouTube ("Assistir ao vídeo" no app); vazio tira o vídeo da ficha
  const video = f.video.trim();
  if (video !== (i.video ?? '').trim()) {
    if (!video) {
      corpo.video = null;
      previa.video = null;
    } else if (!idDoVideoYoutube(video)) erros.video = 'Cole o link do vídeo do YouTube, por exemplo https://youtu.be/...';
    else {
      corpo.video = video;
      previa.video = video;
    }
  }
  const lidos = f.enrolamentos.map(enrolamentoDoForm);
  lidos.forEach((l, k) => {
    for (const [campo, msg] of Object.entries(l.erros)) erros[`enrolamento-${k}-${campo}`] = msg;
  });
  const enrolamentos = lidos.map((l) => l.enrolamento);
  if (JSON.stringify(enrolamentos) !== JSON.stringify(i.enrolamentos ?? [])) {
    previa.enrolamentos = enrolamentos;
    if (!lidos.some((l) => Object.keys(l.erros).length)) corpo.enrolamentos = enrolamentos;
  }
  return { corpo, erros, previa };
}

/** Os nomes que o servidor usa nos erros, no rótulo da tela. */
export const ROTULOS: Record<string, string> = {
  marca: 'Marca',
  aplicacao: 'Aplicação',
  tensao: 'Tensão',
  carcaca: 'Carcaça',
  capacitor: 'Capacitor',
  potenciaCv: 'Potência (cv)',
  potenciaKw: 'Potência (kW)',
  polos: 'Polos',
  rpm: 'Rotação',
  frequencia: 'Frequência',
  correnteNominal: 'Corrente nominal',
  correnteVazio: 'Corrente a vazio',
  ranhuras: 'Ranhuras',
  diametroInterno: 'Diâmetro interno',
  diametroExterno: 'Diâmetro externo',
  diametroRotor: 'Diâmetro do rotor',
  comprimento: 'Comprimento',
  fase: 'Fase',
  cabos: 'Cabos',
  enrolamentos: 'Enrolamentos',
  video: 'Vídeo no YouTube',
};
