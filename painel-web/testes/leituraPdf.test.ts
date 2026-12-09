/** Contas puras do cadastro por PDF: estado, resumo, situação de cada motor, limite do arquivo e erros ao mandar. */
import { describe, expect, it } from 'vitest';
import { erroDoPdf, leituraPdfTerminou, LIMITE_PDF_BYTES, mensagemAoMandarPdf, resumoDaLeituraPdf, textoDaSituacao, textoDoEstadoPdf } from '../src/lib/leituraPdf';

describe('cadastro por PDF', () => {
  it('a leitura termina no pronto e no erro', () => {
    expect(['na-fila', 'lendo', 'cadastrando', 'pronto', 'erro'].map(leituraPdfTerminou)).toEqual([false, false, false, true, true]);
    expect(textoDoEstadoPdf('lendo')).toBe('Lendo o PDF');
    expect(textoDoEstadoPdf(undefined)).toBe('Na fila');
  });

  it('resumo: o que foi cadastrado primeiro, no singular e no plural', () => {
    expect(resumoDaLeituraPdf({ estado: 'pronto', totais: { cadastrados: 12, jaTinha: 1, semVaga: 0 } })).toBe('12 motores cadastrados, 1 já estava na conta');
    expect(resumoDaLeituraPdf({ estado: 'pronto', totais: { cadastrados: 1, jaTinha: 2, semVaga: 1 } })).toBe('1 motor cadastrado, 2 já estavam na conta, 1 ficou sem vaga no plano');
    expect(resumoDaLeituraPdf({ estado: 'pronto', totais: { cadastrados: 0, jaTinha: 3, semVaga: 0 } })).toBe('Nenhum motor novo, 3 já estavam na conta');
    expect(resumoDaLeituraPdf({ estado: 'lendo', totais: { cadastrados: 0, jaTinha: 0, semVaga: 0 } })).toBe('Lendo o PDF');
    expect(textoDaSituacao('ja-tinha')).toBe('Já estava na conta');
    expect(textoDaSituacao('sem-vaga')).toBe('Sem vaga no plano');
  });

  it('arquivo: só PDF, não vazio e até 10 MB', () => {
    expect(erroDoPdf({ size: 1000, type: 'application/pdf', name: 'a.pdf' })).toBeNull();
    // Alguns sistemas não dizem o tipo: vale o nome.
    expect(erroDoPdf({ size: 1000, type: '', name: 'Tabela.PDF' })).toBeNull();
    expect(erroDoPdf({ size: 1000, type: 'image/png', name: 'foto.png' })).toMatch(/não é um PDF/);
    expect(erroDoPdf({ size: 0, type: 'application/pdf', name: 'a.pdf' })).toMatch(/vazio/);
    expect(erroDoPdf({ size: LIMITE_PDF_BYTES + 1, type: 'application/pdf', name: 'a.pdf' })).toMatch(/limite é 10 MB/);
  });

  it('erros ao mandar viram texto claro', () => {
    expect(mensagemAoMandarPdf({ semRede: true })).toMatch(/Sem conexão/);
    expect(mensagemAoMandarPdf({ codigo: 'MUITAS_LEITURAS', status: 429 })).toMatch(/2 PDFs/);
    expect(mensagemAoMandarPdf({ codigo: 'IA_DESLIGADA', status: 503 })).toMatch(/ligar-gemini\.sh/);
    expect(mensagemAoMandarPdf({ codigo: 'RECURSO_PAGO', status: 403, message: 'Função do plano pago.' })).toBe('Função do plano pago.');
    expect(mensagemAoMandarPdf({ status: 413 })).toMatch(/10 MB/);
    expect(mensagemAoMandarPdf({})).toMatch(/Tente de novo/);
  });
});
