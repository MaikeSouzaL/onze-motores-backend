/** Contas puras do cadastro por vídeo: tempo, link no tempo, rótulos, limite do arquivo e erros ao começar. */
import { describe, expect, it } from 'vitest';
import {
  erroDoArquivo,
  formatarTempo,
  leituraTerminou,
  linkNoTempo,
  listaDeDuvidas,
  LIMITE_VIDEO_BYTES,
  mensagemAoComecar,
  porcentagemDaLeitura,
  rotuloDaFonte,
  rotuloDaFoto,
  rotuloDoCampo,
  tamanhoLegivel,
  textoDoQueFalta,
  tituloDaLeitura,
} from '@/lib/leituraVideo';

describe('nome das fotos', () => {
  it('capa, motor e selo', () => {
    const fotos = [
      { url: 'a', tipo: 'miniatura' as const },
      { url: 'b', tipo: 'motor' as const },
      { url: 'c', tempo: 4, tipo: 'placa' as const },
    ];
    expect(fotos.map((f) => rotuloDaFoto(f, fotos))).toEqual([
      { nome: 'Capa', deOnde: 'miniatura do vídeo' },
      { nome: 'Motor', deOnde: 'imagem do YouTube' },
      { nome: 'Selo', deOnde: '0:04' },
    ]);
    const semMiniatura = [{ url: 'x', tempo: 6, tipo: 'motor' as const }];
    expect(rotuloDaFoto(semMiniatura[0], semMiniatura).nome).toBe('Capa');
  });
});

describe('porcentagem e quanto falta', () => {
  it('usa a do servidor, não volta para trás e só chega a 100 no pronto', () => {
    expect(porcentagemDaLeitura({ estado: 'cortando', progresso: 37.6 })).toBe(38);
    expect(porcentagemDaLeitura({ estado: 'cortando', progresso: 30 }, 38)).toBe(38);
    expect(porcentagemDaLeitura({ estado: 'cadastrando', progresso: 100 })).toBe(99);
    expect(porcentagemDaLeitura({ estado: 'pronto', progresso: 99 })).toBe(100);
    const e = (estado: 'feito' | 'agora' | 'falta') => ({ chave: 'x', titulo: 'x', estado });
    expect(porcentagemDaLeitura({ estado: 'transcrevendo', etapas: [e('feito'), e('feito'), e('agora'), e('falta')] })).toBe(50);
  });
  it('fala o que falta em minutos', () => {
    expect(textoDoQueFalta(undefined)).toBeNull();
    expect(textoDoQueFalta(12)).toBe('Quase pronto');
    expect(textoDoQueFalta(45)).toBe('Falta menos de 1 minuto');
    expect(textoDoQueFalta(80)).toBe('Falta cerca de 1 minuto');
    expect(textoDoQueFalta(200)).toBe('Falta cerca de 3 minutos');
  });
});

describe('formatarTempo', () => {
  it('usa m:ss e h:mm:ss', () => {
    expect(formatarTempo(0)).toBe('0:00');
    expect(formatarTempo(5)).toBe('0:05');
    expect(formatarTempo(65.9)).toBe('1:05');
    expect(formatarTempo(600)).toBe('10:00');
    expect(formatarTempo(3600)).toBe('1:00:00');
    expect(formatarTempo(3725)).toBe('1:02:05');
  });
  it('valor ruim vira 0:00', () => {
    expect(formatarTempo(undefined)).toBe('0:00');
    expect(formatarTempo(-3)).toBe('0:00');
    expect(formatarTempo('abc')).toBe('0:00');
  });
});

describe('linkNoTempo', () => {
  it('monta o link do YouTube no segundo', () => {
    expect(linkNoTempo({ origem: 'youtube', videoId: 'abc123' }, 83.7)).toBe('https://www.youtube.com/watch?v=abc123&t=83s');
    expect(linkNoTempo({ origem: 'youtube', videoId: 'abc123' }, -1)).toBe('https://www.youtube.com/watch?v=abc123&t=0s');
  });
  it('sem link para arquivo ou sem id', () => {
    expect(linkNoTempo({ origem: 'arquivo', videoId: 'abc123' }, 5)).toBeNull();
    expect(linkNoTempo({ origem: 'youtube' }, 5)).toBeNull();
  });
});

describe('rótulos e estados', () => {
  it('fonte da evidência', () => {
    expect(rotuloDaFonte('fala')).toBe('falado');
    expect(rotuloDaFonte('tela')).toBe('escrito na tela');
    expect(rotuloDaFonte('imagem')).toBe('visto na imagem');
    expect(rotuloDaFonte('outra')).toBe('visto no vídeo');
  });
  it('só pronto e erro são finais', () => {
    expect(leituraTerminou('pronto')).toBe(true);
    expect(leituraTerminou('erro')).toBe(true);
    for (const e of ['na-fila', 'baixando', 'cortando', 'transcrevendo', 'entendendo', 'cadastrando']) expect(leituraTerminou(e)).toBe(false);
  });
  it('nomes de campo e dúvidas', () => {
    expect(rotuloDoCampo('potencia')).toBe('potência');
    expect(rotuloDoCampo('campoNovo')).toBe('campoNovo');
    expect(listaDeDuvidas(['espiras', 'passe'])).toBe('espiras e passo');
    expect(listaDeDuvidas([])).toBeNull();
  });
  it('título da leitura', () => {
    expect(tituloDaLeitura({ origem: 'youtube', titulo: ' Motor WEG ' })).toBe('Motor WEG');
    expect(tituloDaLeitura({ origem: 'arquivo', nomeArquivo: 'a.mp4' })).toBe('a.mp4');
    expect(tituloDaLeitura({ origem: 'youtube' })).toBe('Vídeo do YouTube');
  });
});

describe('arquivo e erros', () => {
  it('tamanho legível', () => {
    expect(tamanhoLegivel(500 * 1024)).toBe('500 KB');
    expect(tamanhoLegivel(35 * 1024 * 1024)).toBe('35 MB');
    expect(tamanhoLegivel(1.5 * 1024 ** 3)).toBe('1,5 GB');
  });
  it('confere o arquivo antes de enviar', () => {
    expect(erroDoArquivo({ size: 1000, type: 'video/mp4' })).toBeNull();
    expect(erroDoArquivo({ size: 1000, type: '' })).toBeNull();
    expect(erroDoArquivo({ size: LIMITE_VIDEO_BYTES + 1, type: 'video/mp4' })).toMatch(/limite é 1 GB/);
    expect(erroDoArquivo({ size: 1000, type: 'image/png' })).toMatch(/não é um vídeo/);
    expect(erroDoArquivo({ size: 0, type: 'video/mp4' })).toMatch(/vazio/);
  });
  it('mensagens ao começar', () => {
    expect(mensagemAoComecar({ codigo: 'LINK_INVALIDO' })).toMatch(/YouTube/);
    expect(mensagemAoComecar({ status: 429, codigo: 'MUITAS_LEITURAS' })).toMatch(/3 vídeos/);
    expect(mensagemAoComecar({ status: 503, codigo: 'IA_DESLIGADA' })).toMatch(/Gemini/);
    expect(mensagemAoComecar({ status: 413 })).toMatch(/1 GB/);
    expect(mensagemAoComecar({ status: 415 })).toMatch(/não é um vídeo/);
    expect(mensagemAoComecar({ semRede: true })).toMatch(/Sem conexão/);
    expect(mensagemAoComecar({ status: 403, codigo: 'LIMITE_DIARIO', message: 'Acabou por hoje.' })).toBe('Acabou por hoje.');
  });
});
