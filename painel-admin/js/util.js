/** Formatos e regras puras do painel (as mesmas do app: src/features/conta/util.ts e src/features/admin/util.ts). */

const dois = (n) => String(n).padStart(2, '0');
const DIA = 24 * 60 * 60 * 1000;

export function paraData(v) {
  if (v === null || v === undefined || v === '') return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function dataBR(v) {
  const d = paraData(v);
  return d ? `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()}` : '';
}

/** dd/mm no ano corrente; dd/mm/aaaa em outro ano. */
export function dataCurta(v, agora = new Date()) {
  const d = paraData(v);
  if (!d) return '';
  return d.getFullYear() === agora.getFullYear() ? `${dois(d.getDate())}/${dois(d.getMonth() + 1)}` : dataBR(d);
}

export function horaBR(v) {
  const d = paraData(v);
  return d ? `${dois(d.getHours())}:${dois(d.getMinutes())}` : '';
}

/** "hoje, 09:12", "ontem", "há 2 dias", ou a data. */
export function quando(v, agora = new Date()) {
  const d = paraData(v);
  if (!d) return '';
  const inicioHoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  const inicioDia = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dias = Math.round((inicioHoje - inicioDia) / DIA);
  if (dias === 0) {
    const min = Math.floor((agora.getTime() - d.getTime()) / 60000);
    if (min >= 0 && min < 60) return min <= 1 ? 'agora há pouco' : `há ${min} min`;
    return `hoje, ${horaBR(d)}`;
  }
  if (dias === 1) return 'ontem';
  if (dias > 1 && dias < 7) return `há ${dias} dias`;
  return dataBR(d);
}

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
/** R$ 1.234,56 */
export const dinheiro = (v) => moeda.format(Number.isFinite(Number(v)) ? Number(v) : 0);
export const numero = (n) => (Number(n) || 0).toLocaleString('pt-BR');
export const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;

/**
 * Foto do Google Drive num tamanho menor (largura em px): a lista e as miniaturas não baixam a foto inteira.
 * Outros endereços ficam como estão.
 */
export function fotoReduzida(url, largura = 200) {
  try {
    const u = new URL(String(url));
    if (/(^|\.)drive\.google\.com$/.test(u.hostname)) {
      const id = u.searchParams.get('id') || (u.pathname.match(/\/file\/d\/([^/]+)/) || [])[1];
      if (id && /^[\w-]{10,}$/.test(id)) return `https://lh3.googleusercontent.com/d/${id}=w${largura}`;
    }
  } catch {
    /* não é endereço */
  }
  return url;
}

export function iniciais(nome) {
  const partes = String(nome ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (partes.length === 0) return '·';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return (partes[0][0] + partes[partes.length - 1][0]).toUpperCase();
}

export const semAcento = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

/** "29,90", "1.234,5", "29.90" → número; vazio ou inválido → null. */
export function lerNumero(texto) {
  const t = String(texto ?? '');
  const limpo = (
    t.includes(',')
      ? t
          .replace(/[^\d,.-]/g, '')
          .replace(/\./g, '')
          .replace(',', '.')
      : t.replace(/[^\d.-]/g, '')
  ).trim();
  if (limpo === '' || limpo === '-' || limpo === '.') return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

export function numeroParaCampo(n, casas = 2) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '';
  return Number(n).toFixed(casas).replace('.', ',');
}

export function mascararDataBR(texto) {
  const d = String(texto ?? '')
    .replace(/\D/g, '')
    .slice(0, 8);
  if (d.length <= 2) return d;
  if (d.length <= 4) return `${d.slice(0, 2)}/${d.slice(2)}`;
  return `${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`;
}

/** "dd/mm/aaaa" como o fim daquele dia; vazio: null; data que não existe: 'invalida'. */
export function lerFimDoDiaBR(texto) {
  const limpo = String(texto ?? '').trim();
  if (!limpo) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(limpo);
  if (!m) return 'invalida';
  const [dia, mes, ano] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(ano, mes - 1, dia, 23, 59, 59);
  if (d.getFullYear() !== ano || d.getMonth() !== mes - 1 || d.getDate() !== dia) return 'invalida';
  return d;
}

/* ---------- usuários (mesma regra do app) ---------- */

/** admin | pago | teste | gratis | atraso | cancelada */
export function situacaoDoUsuario(u, agora = new Date()) {
  if (u.isAdmin) return 'admin';
  const fim = u.endDate ? new Date(u.endDate) : null;
  const futuro = !fim || fim > agora;
  switch (u.status) {
    case 'past_due':
      return 'atraso';
    case 'active':
      if (u.plan) return futuro ? 'pago' : 'atraso';
      return fim && futuro ? 'teste' : 'gratis';
    case 'canceled':
      return fim && fim > agora ? 'cancelada' : 'gratis';
    default:
      return 'gratis';
  }
}

export function descricaoDoPlano(u) {
  switch (situacaoDoUsuario(u)) {
    case 'admin':
      return 'Administrador';
    case 'pago':
      return u.plan === 'annual' ? 'Anual' : 'Mensal';
    case 'teste':
      return `Teste até ${dataCurta(u.endDate)}`;
    case 'atraso':
      return `Em atraso desde ${dataCurta(u.endDate)}`;
    case 'cancelada':
      return `Cancelada, acesso até ${dataCurta(u.endDate)}`;
    default:
      return 'Gratuito';
  }
}

export function descricaoLonga(u) {
  const s = situacaoDoUsuario(u);
  if (s === 'teste') return `Teste grátis até ${dataBR(u.endDate)}`;
  if (s === 'pago') return `Plano ${u.plan === 'annual' ? 'anual' : 'mensal'}${u.endDate ? `, renova em ${dataBR(u.endDate)}` : ''}`;
  if (s === 'atraso') return `Pagamento em atraso desde ${dataBR(u.endDate)}`;
  if (s === 'cancelada') return `Cancelada, acesso até ${dataBR(u.endDate)}`;
  if (s === 'admin') return 'Acesso completo';
  return 'Plano gratuito';
}

export const nomeDoUsuario = (u) => String(u?.name ?? u?.nome ?? '').trim() || u?.email || 'Sem nome';

/** aguardando | respondido | sem-ficha (pedido de ficha) */
export function situacaoDoPedido(status) {
  switch (String(status ?? '').toLowerCase()) {
    case 'concluido':
    case 'ready':
      return 'respondido';
    case 'rejeitado':
    case 'unavailable':
      return 'sem-ficha';
    default:
      return 'aguardando';
  }
}

export const TEXTO_PEDIDO = { aguardando: 'Aguardando', respondido: 'Respondido', 'sem-ficha': 'Sem ficha' };

/** Mensagem pronta para o admin a partir de um erro da API. */
export function mensagemDeErro(e, padrao = 'Não foi possível concluir agora. Tente de novo.') {
  if (!e) return padrao;
  if (e.semRede) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  if (e.status >= 500) return padrao;
  return e.message || padrao;
}
