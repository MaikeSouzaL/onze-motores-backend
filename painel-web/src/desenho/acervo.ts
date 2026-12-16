/**
 * Fichas do acervo de fábrica (8.216 motores), como o app lê e desenha: `registroDoItem` e `potenciaCvConfiavel`
 * (core/acervo do app), `analisarAcervo` (features/motores/calculo.ts) e os textos da ficha (features/motores/formatos.ts).
 */
import { ehVentilador, lerRegistroAcervo, nf, type EnrolamentoAcervo, type RegistroAcervo } from '@/rebobinagem';
import { analisarLeitura, motivoSemDesenho, type AnaliseForm } from './ficha';

/** Ficha do acervo como a API devolve (GET /api/v2/acervo e /api/v2/acervo/:id). */
export interface ItemAcervo {
  id: string;
  origem?: 'acervo';
  marca: string | null;
  tipo: string | null;
  fase: 1 | 3 | null;
  aplicacao: string | null;
  potenciaCv: number | null;
  potenciaCvTexto: string | null;
  potenciaKw: number | null;
  polos: number | null;
  tensao: string | null;
  frequencia: number | null;
  carcaca: string | null;
  ranhuras: number | null;
  diametroInterno: number | null;
  diametroExterno: number | null;
  diametroRotor: number | null;
  comprimento: number | null;
  capacitor: string | null;
  codigo: string | null;
  esquemaCodigo: string | null;
  correnteNominal: number | null;
  correnteVazio: number | null;
  rpm: number | null;
  cabos: Record<string, string> | null;
  /** a ficha de fábrica, m conferir no motor, b conferir sempre, t enviado por técnico. */
  confiabilidade: string | null;
  estimados: string[];
  avisos: string[];
  arquivoOrigem: string | null;
  pagina: number | null;
  enrolamentos: EnrolamentoAcervo[];
  /** Id da foto deste modelo no servidor (16 hex); null = sem foto própria. */
  foto?: string | null;
  /** Ficha do garimpo do YouTube: o link do vídeo de onde os dados saíram. */
  video?: string | null;
  /** Ficha do garimpo do YouTube: as imagens do vídeo que mostram o motor e o selo (o motor primeiro). */
  fotos?: { id: string; tipo: 'motor' | 'selo' }[];
  /** Só na ficha aberta: o texto lido da tabela de origem. */
  textoOcr?: string | null;
}

const n = <T>(v: T | null | undefined): T | undefined => (v === null ? undefined : v);

/* ---------- potência (core/acervo/potencia.ts do app) ---------- */

const NUMERO_POT = /^\d+(?:[.,]\d+)?$|^\d+\/\d+$/;
const SO_LETRAS = /^[A-Za-zÀ-ÿ]{2,}$/;
const virgula = (t: string) => t.replace(/(\d)\.(\d)/g, '$1,$2');

/** O texto de potência veio do OCR das tabelas e às vezes traz marca ou carcaça coladas: separa só para exibir. */
export function partesDaPotencia(cvt: string | null | undefined): { potencia: string | null; marca: string | null; carcaca: string | null } {
  const s = (cvt ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return { potencia: null, marca: null, carcaca: null };
  if (!/[a-z]/i.test(s)) return { potencia: `${virgula(s)} cv`, marca: null, carcaca: null };
  if (/\b(hp|cv|kva|kw)\b/i.test(s)) return { potencia: virgula(s), marca: null, carcaca: null };
  const pedacos = s.split(' ');
  const numeros = pedacos.filter((p) => NUMERO_POT.test(p));
  const marcas = pedacos.filter((p) => SO_LETRAS.test(p));
  const outros = pedacos.filter((p) => !NUMERO_POT.test(p) && !SO_LETRAS.test(p));
  return {
    // Dois números soltos não dizem qual é a potência: melhor não mostrar do que mostrar errado.
    potencia: numeros.length === 1 ? `${virgula(numeros[0])} cv` : null,
    marca: marcas.length ? marcas.join(' ') : null,
    carcaca: outros.length ? outros.join(' ') : null,
  };
}

/** Potência em cv para calcular: o número da ficha às vezes é o da carcaça lido pelo OCR ("B112M4 6 EBERLE" chegou como 112 cv). */
export function potenciaCvConfiavel(cv: number | null | undefined, cvt: string | null | undefined): number | undefined {
  const valor = typeof cv === 'number' && Number.isFinite(cv) ? cv : undefined;
  const s = (cvt ?? '').replace(/\s+/g, ' ').trim();
  if (!s || !/[a-z]/i.test(s) || /\b(hp|cv|kva|kw)\b/i.test(s)) return valor;
  const numeros = s.split(' ').filter((p) => NUMERO_POT.test(p));
  if (numeros.length !== 1) return undefined;
  const fracao = numeros[0].match(/^(\d+)\/(\d+)$/);
  const lido = fracao ? +fracao[1] / +fracao[2] : parseFloat(numeros[0].replace(',', '.'));
  return Number.isFinite(lido) && lido > 0 ? lido : undefined;
}

/* ---------- leitura e desenho ---------- */

/** A ficha da API no formato curto que o núcleo de cálculo usa. */
export function registroDoItem(i: ItemAcervo): RegistroAcervo {
  return {
    m: n(i.marca),
    t: n(i.tipo),
    a: n(i.aplicacao),
    cv: potenciaCvConfiavel(i.potenciaCv, i.potenciaCvTexto),
    cvt: n(i.potenciaCvTexto),
    kw: n(i.potenciaKw),
    p: n(i.polos),
    v: n(i.tensao),
    hz: n(i.frequencia),
    c: n(i.carcaca),
    z: n(i.ranhuras),
    di: n(i.diametroInterno),
    de: n(i.diametroExterno),
    dr: n(i.diametroRotor),
    l: n(i.comprimento),
    cap: n(i.capacitor),
    cod: n(i.codigo),
    esq: n(i.esquemaCodigo),
    in: n(i.correnteNominal),
    io: n(i.correnteVazio),
    rpm: n(i.rpm),
    cab: n(i.cabos),
    cf: n(i.confiabilidade),
    nom: i.estimados?.length ? i.estimados : undefined,
    av: i.avisos?.length ? i.avisos : undefined,
    arq: n(i.arquivoOrigem),
    pag: n(i.pagina),
    e: i.enrolamentos ?? [],
  } as RegistroAcervo;
}

/** O desenho da ficha, como no app. Nunca lança exceção. */
export function analisarAcervo(i: ItemAcervo): AnaliseForm {
  try {
    const reg = registroDoItem(i);
    const motivo = ehVentilador(reg) ? 'Motor de ventilador' : motivoSemDesenho([i.aplicacao, i.tipo].filter(Boolean).join(' '));
    return analisarLeitura(lerRegistroAcervo(reg), motivo);
  } catch {
    return { estado: 'inconsistente', erro: 'Os dados desta ficha não fecham um enrolamento.' };
  }
}

/* ---------- textos (features/motores/formatos.ts do app) ---------- */

export function cvTexto(cv: number | null | undefined): string {
  if (cv === null || cv === undefined || !(cv > 0)) return '';
  const r = Math.round(cv * 100) / 100;
  return `${nf(r, Number.isInteger(r) ? 0 : r * 10 === Math.round(r * 10) ? 1 : 2)} cv`;
}

export const faseNome = (f: 1 | 3 | null | undefined) => (f === 1 ? 'Monofásico' : f === 3 ? 'Trifásico' : '');

/** "220/380" → "220/380 V"; já com V fica como está. */
export function tensaoTexto(v: string | null | undefined): string {
  const t = (v ?? '').trim();
  if (!t) return '';
  return /v/i.test(t) ? t : `${t} V`;
}

export function potenciaAcervo(i: Pick<ItemAcervo, 'potenciaCv' | 'potenciaCvTexto'>): string | null {
  if (i.potenciaCvTexto?.trim()) return partesDaPotencia(i.potenciaCvTexto).potencia;
  return cvTexto(i.potenciaCv) || null;
}

export function tituloAcervo(i: Pick<ItemAcervo, 'marca' | 'carcaca' | 'potenciaCv' | 'potenciaCvTexto' | 'aplicacao'>): string {
  const p = partesDaPotencia(i.potenciaCvTexto);
  const marca = i.marca || p.marca;
  const carcaca = i.carcaca || p.carcaca;
  return [marca, potenciaAcervo(i), carcaca].filter(Boolean).join(' · ') || i.aplicacao || 'Ficha do acervo';
}

export function especAcervo(i: Pick<ItemAcervo, 'polos' | 'ranhuras' | 'diametroInterno' | 'comprimento'>): string {
  const medida = i.diametroInterno ? `Ø ${nf(i.diametroInterno, i.diametroInterno % 1 ? 1 : 0)}${i.comprimento ? ` × ${nf(i.comprimento, i.comprimento % 1 ? 1 : 0)}` : ''}` : '';
  return [i.polos ? `${i.polos} polos` : '', i.ranhuras ? `${i.ranhuras} ranhuras` : '', medida].filter(Boolean).join(' · ');
}

/** Texto da confiabilidade da ficha, sempre neutro na tela. */
export function textoConfiabilidade(cf: string | null | undefined): string {
  switch (cf) {
    case 'a':
      return 'Ficha de fábrica';
    case 'm':
      return 'Conferir no motor';
    case 'b':
      return 'Conferir sempre';
    case 't':
      return 'Enviado por técnico';
    default:
      return 'Origem não informada';
  }
}

/** Foto do modelo, servida pela própria API (mesmo endereço do painel). */
export function urlFotoAcervo(id: string | null | undefined, tamanho: 'mini' | 'grande'): string | null {
  if (!id || !/^[0-9a-f]{16}$/.test(id)) return null;
  return `/api/v2/midia/acervo/${id}${tamanho === 'mini' ? '-mini' : ''}.jpg`;
}

/* ---------- ficha do garimpo do YouTube (features/motores/origemAcervo.ts do app) ---------- */

/** Canal da ficha tirada de um vídeo: o servidor grava a origem como "YouTube · <canal>". */
export function canalDaOrigem(arquivo: string | null | undefined): string | null {
  const doVideo = /^YouTube\s*·\s*(.+)$/i.exec((arquivo ?? '').trim());
  return doVideo ? doVideo[1].trim() || null : null;
}

/** Id do vídeo no link guardado na ficha; só endereços do YouTube (watch, shorts, embed, live ou youtu.be). */
export function idDoVideoYoutube(link: string | null | undefined): string | null {
  const m = /^https?:\/\/(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#\s]*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})(?![\w-])/i.exec(String(link ?? '').trim());
  return m ? m[1] : null;
}

/** Capa oficial do vídeo de origem, a imagem que o próprio YouTube publica (480×360, com faixas pretas no 16:9). */
export function capaDoVideo(link: string | null | undefined): string | null {
  const id = idDoVideoYoutube(link);
  return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
}
