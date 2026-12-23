/**
 * Motores antigos (enrolamento só em texto) e fichas do acervo: o painel lê e desenha como o app.
 * Sem navegador: confere o estado da análise e os textos da ficha.
 */
import { describe, expect, it } from 'vitest';
import { analisarMotorSalvo } from '@/desenho/ficha';
import { analisarAcervo, capaDoVideo, especAcervo, idDoVideoYoutube, potenciaAcervo, potenciaCvConfiavel, registroDoItem, tituloAcervo, urlFotoAcervo, type ItemAcervo } from '@/desenho/acervo';

/** Motor do app antigo: tudo em texto, como está no banco. */
const antigoTri = {
  marca: 'WEG',
  modelo: 'W22',
  fase: 'Trifásico',
  potencia: '5 cv',
  rotacao: '1730',
  voltagem: '220/380',
  frequencia: '60',
  amperagem: '13,8/8',
  canal: '36',
  diametro: '110',
  pacote: '90',
  passe: '1:8',
  espiras: '24',
  bitolaFio: '1x18',
  ligacao: 'Estrela',
};

function itemAcervo(extra: Partial<ItemAcervo> = {}): ItemAcervo {
  return {
    id: 'a_1111111111111111',
    marca: 'WEG',
    tipo: 't',
    fase: 3,
    aplicacao: null,
    potenciaCv: 5,
    potenciaCvTexto: null,
    potenciaKw: null,
    polos: 4,
    tensao: '220/380',
    frequencia: 60,
    carcaca: '100L',
    ranhuras: 36,
    diametroInterno: 110,
    diametroExterno: 180,
    diametroRotor: null,
    comprimento: 90,
    capacitor: null,
    codigo: null,
    esquemaCodigo: null,
    correnteNominal: 13.8,
    correnteVazio: null,
    rpm: 1730,
    cabos: null,
    confiabilidade: 'a',
    estimados: [],
    avisos: [],
    arquivoOrigem: null,
    pagina: null,
    enrolamentos: [{ n: 'trif', f: [[1, 18]], es: [24], ps: [8] }],
    ...extra,
  };
}

describe('motor antigo (enrolamento em texto)', () => {
  it('desenha com os dados do cadastro', () => {
    const a = analisarMotorSalvo(antigoTri);
    expect(a.estado).toBe('pronto');
    if (a.estado !== 'pronto') return;
    expect(a.F.ranhuras).toBe(36);
    expect(a.F.polos).toBe(4);
  });

  it('avisa os valores supostos quando falta algo que dá para supor', () => {
    const { frequencia: _f, ...semFrequencia } = antigoTri;
    const a = analisarMotorSalvo(semFrequencia);
    expect(a.estado).toBe('pronto');
    if (a.estado !== 'pronto') return;
    expect(a.suposicoes?.map((x) => x.codigo)).toContain('frequencia_padrao');
    const completo = analisarMotorSalvo(antigoTri);
    expect(completo.estado === 'pronto' ? completo.suposicoes?.map((x) => x.codigo) : null).not.toContain('frequencia_padrao');
  });

  it('sem passo nem espiras: sai o enrolamento mais comum, com o aviso de que é suposto e do que falta', () => {
    const a = analisarMotorSalvo({ ...antigoTri, passe: '', espiras: '' });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.soDesenho).toBe(true);
    expect(a.R.avisos[0].codigo).toBe('passos_supostos');
    expect(a.R.avisos[0].texto).toContain('Falta também: espiras');
  });

  it('sem as ranhuras: faltam dados, e diz quais', () => {
    const a = analisarMotorSalvo({ ...antigoTri, canal: '' });
    if (a.estado !== 'faltam') throw new Error(a.estado);
    expect(a.faltas.map((x) => x.campo)).toContain('canal');
  });

  it('Dahlander e ventilador no nome também têm desenho', () => {
    expect(analisarMotorSalvo({ ...antigoTri, modelo: 'Dahlander 4/8' }).estado).toBe('pronto');
    expect(analisarMotorSalvo({ ...antigoTri, modelo: 'Ventilador de teto' }).estado).toBe('pronto');
  });

  it('cadastro vazio não quebra', () => {
    expect(['faltam', 'inconsistente']).toContain(analisarMotorSalvo({}).estado);
  });
});

describe('ficha do acervo', () => {
  it('ficha completa desenha', () => {
    const a = analisarAcervo(itemAcervo());
    expect(a.estado).toBe('pronto');
  });

  it('sem enrolamento: no trifásico sai o mais comum, avisado; no monofásico falta dado', () => {
    const a = analisarAcervo(itemAcervo({ enrolamentos: [] }));
    expect(a.estado === 'pronto' && a.R.avisos[0].codigo).toBe('passos_supostos');
    expect(analisarAcervo(itemAcervo({ enrolamentos: [], tipo: 'm', fase: 1 })).estado).toBe('faltam');
  });

  it('ventilador também tem desenho', () => {
    expect(analisarAcervo(itemAcervo({ aplicacao: 'Ventilador' })).estado).toBe('pronto');
  });

  it('dados estranhos não quebram a tela', () => {
    const a = analisarAcervo(itemAcervo({ ranhuras: -3, polos: 7, enrolamentos: [{ n: 'trif', es: [Number.NaN], ps: [999] }] }));
    expect(['faltam', 'inconsistente']).toContain(a.estado);
  });

  it('potência lida pelo OCR com a carcaça colada usa só o número certo', () => {
    expect(potenciaCvConfiavel(112, 'B112M4 6 EBERLE')).toBe(6);
    expect(potenciaCvConfiavel(5, '5')).toBe(5);
    expect(potenciaCvConfiavel(112, '6 3 EBERLE')).toBeUndefined();
    expect(registroDoItem(itemAcervo({ potenciaCv: 112, potenciaCvTexto: 'B112M4 6 EBERLE' })).cv).toBe(6);
  });

  it('título e resumo da ficha', () => {
    expect(tituloAcervo(itemAcervo())).toBe('WEG · 5 cv · 100L');
    expect(tituloAcervo(itemAcervo({ marca: null, carcaca: null, potenciaCvTexto: 'B112M4 6 EBERLE' }))).toBe('EBERLE · 6 cv · B112M4');
    expect(tituloAcervo(itemAcervo({ marca: null, carcaca: null, potenciaCv: null, aplicacao: 'Bomba' }))).toBe('Bomba');
    expect(potenciaAcervo({ potenciaCv: 0.5, potenciaCvTexto: null })).toBe('0,5 cv');
    expect(especAcervo(itemAcervo())).toBe('4 polos · 36 ranhuras · Ø 110 × 90');
  });

  it('foto só com id válido, nunca outro endereço', () => {
    expect(urlFotoAcervo('0123456789abcdef', 'mini')).toBe('/api/v2/midia/acervo/0123456789abcdef-mini.jpg');
    expect(urlFotoAcervo('0123456789abcdef', 'grande')).toBe('/api/v2/midia/acervo/0123456789abcdef.jpg');
    expect(urlFotoAcervo('../../etc', 'mini')).toBeNull();
    expect(urlFotoAcervo('https://x.com/a.jpg', 'grande')).toBeNull();
    expect(urlFotoAcervo(null, 'mini')).toBeNull();
  });
});

describe('ficha do garimpo do YouTube', () => {
  it('a capa é a imagem oficial do YouTube, só para links do YouTube', () => {
    expect(capaDoVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(capaDoVideo('https://youtu.be/dQw4w9WgXcQ?t=30')).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    expect(idDoVideoYoutube('https://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(idDoVideoYoutube('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(capaDoVideo('https://exemplo.com/watch?v=dQw4w9WgXcQ')).toBeNull();
    expect(capaDoVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQextra')).toBeNull();
    expect(capaDoVideo('https://www.youtube.com/@canal')).toBeNull();
    expect(capaDoVideo('javascript:alert(1)')).toBeNull();
    expect(capaDoVideo(null)).toBeNull();
  });
});
