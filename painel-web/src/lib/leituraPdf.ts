/**
 * Cadastro por PDF (pedido do dono em 09/12/2026): tipos e textos da leitura que o servidor faz em segundo plano.
 * A IA lê o PDF inteiro (tabela do fabricante, fichas, catálogo) e o servidor cadastra todos os motores dele.
 */
import { tamanhoLegivel } from './leituraVideo';

export type EstadoLeituraPdf = 'na-fila' | 'lendo' | 'cadastrando' | 'pronto' | 'erro';
export type SituacaoMotorPdf = 'cadastrado' | 'ja-tinha' | 'sem-vaga';

export type MotorDaLeituraPdf = { rotulo: string; situacao: SituacaoMotorPdf; motorId?: string };

export type LeituraPdf = {
  id: string;
  nomeArquivo?: string;
  tamanho?: number;
  estado: EstadoLeituraPdf;
  etapa?: string;
  erro?: { codigo: string; mensagem: string };
  motores: MotorDaLeituraPdf[];
  totais: { cadastrados: number; jaTinha: number; semVaga: number };
  passou?: boolean;
  duvidas?: string[];
  criadoEm?: string;
  terminadoEm?: string;
};

/** O mesmo limite do servidor (10 MB). */
export const LIMITE_PDF_BYTES = 10 * 1024 * 1024;

export const leituraPdfTerminou = (estado: string | undefined) => estado === 'pronto' || estado === 'erro';

export function textoDoEstadoPdf(estado: string | undefined): string {
  return (
    (
      {
        'na-fila': 'Na fila',
        lendo: 'Lendo o PDF',
        cadastrando: 'Cadastrando',
        pronto: 'Pronto',
        erro: 'Não deu certo',
      } as Record<string, string>
    )[estado ?? ''] ?? 'Na fila'
  );
}

export function textoDaSituacao(s: SituacaoMotorPdf): string {
  return s === 'cadastrado' ? 'Cadastrado' : s === 'ja-tinha' ? 'Já estava na conta' : 'Sem vaga no plano';
}

/** "3 motores cadastrados, 1 já estava na conta" (o que interessa primeiro). */
export function resumoDaLeituraPdf(l: Pick<LeituraPdf, 'estado' | 'totais'>): string {
  if (l.estado !== 'pronto') return textoDoEstadoPdf(l.estado);
  const { cadastrados = 0, jaTinha = 0, semVaga = 0 } = l.totais ?? {};
  const partes = [
    cadastrados === 0 ? 'Nenhum motor novo' : cadastrados === 1 ? '1 motor cadastrado' : `${cadastrados} motores cadastrados`,
    jaTinha ? (jaTinha === 1 ? '1 já estava na conta' : `${jaTinha} já estavam na conta`) : '',
    semVaga ? (semVaga === 1 ? '1 ficou sem vaga no plano' : `${semVaga} ficaram sem vaga no plano`) : '',
  ].filter(Boolean);
  return partes.join(', ');
}

/** Erro de quem escolheu o arquivo antes de enviar, ou null se pode enviar. */
export function erroDoPdf(arquivo: { size: number; type?: string; name?: string }): string | null {
  const ehPdf = arquivo.type === 'application/pdf' || /\.pdf$/i.test(arquivo.name ?? '');
  if (!ehPdf) return 'Este arquivo não é um PDF. Escolha um arquivo .pdf.';
  if (arquivo.size <= 0) return 'Este arquivo está vazio.';
  if (arquivo.size > LIMITE_PDF_BYTES) return `O PDF tem ${tamanhoLegivel(arquivo.size)} e o limite é 10 MB. Escolha um PDF menor.`;
  return null;
}

/** Texto do erro ao mandar o PDF (o servidor já manda mensagem em português; aqui só o que precisa de ajuda a mais). */
export function mensagemAoMandarPdf(e: { status?: number; codigo?: string; message?: string; semRede?: boolean }): string {
  if (e?.semRede) return 'Sem conexão com o servidor. Confira a internet e tente de novo.';
  const msg = typeof e?.message === 'string' ? e.message : '';
  switch (e?.codigo) {
    case 'LIMITE_DIARIO':
      return msg || 'O limite de leituras de PDF de hoje acabou. Tente amanhã.';
    case 'RECURSO_PAGO':
      return msg || 'O cadastro por PDF é uma função do plano pago.';
    case 'MUITAS_LEITURAS':
      return 'Já há 2 PDFs sendo lidos. Espere um terminar para mandar outro.';
    case 'IA_DESLIGADA':
      return 'O cadastro por PDF precisa do Gemini ligado no servidor. Para ligar, rode no servidor bash scripts/ligar-gemini.sh.';
    case 'ARQUIVO_GRANDE':
      return 'O PDF é grande demais. O limite é 10 MB.';
    case 'NAO_E_PDF':
      return 'Este arquivo não é um PDF que dê para abrir.';
  }
  if (e?.status === 413) return 'O PDF é grande demais. O limite é 10 MB.';
  if (e?.status === 415) return 'Este arquivo não é um PDF.';
  if (e?.status === 503) return 'A leitura de PDF está desligada no servidor agora. Tente mais tarde.';
  return msg || 'Não foi possível mandar o PDF. Tente de novo.';
}
