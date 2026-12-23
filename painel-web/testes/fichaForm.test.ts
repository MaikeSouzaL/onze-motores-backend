/**
 * Formulário da ficha do acervo: a ficha vira campos e volta igual; só o que mudou vai ao servidor;
 * o que o formulário não mostra fica como estava; a prévia do desenho usa os campos digitados.
 */
import { describe, expect, it } from 'vitest';
import { analisarAcervo, type ItemAcervo } from '@/desenho/acervo';
import { enrolamentoDoForm, formDeFicha, formDoEnrolamento, lerCabos, lerFios, lerFormFicha, lerPassos, textoDosFios } from '@/desenho/fichaForm';

function ficha(extra: Partial<ItemAcervo> = {}): ItemAcervo {
  return {
    id: 'a_1111111111111111',
    marca: 'WEG',
    tipo: 't',
    fase: 3,
    aplicacao: null,
    potenciaCv: 5,
    potenciaCvTexto: null,
    potenciaKw: 3.7,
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
    codigo: 'W22',
    esquemaCodigo: null,
    correnteNominal: 13.8,
    correnteVazio: null,
    rpm: 1730,
    cabos: { 'T1/U1': 'AZ', 'T2/V1': 'BR' },
    confiabilidade: 'a',
    estimados: [],
    avisos: [],
    arquivoOrigem: 'tabela.pdf',
    pagina: 3,
    enrolamentos: [
      {
        n: 'trif',
        f: [
          [1, 18],
          [1, 19, 0.9, 1],
        ],
        es: [24],
        ps: [8, 10],
        pt: '1:8:10',
        pg: [[8, 10]],
        eg: [[24, 24]],
        cm: 'dupla',
        lg: 'Triângulo',
        r: 2.4,
      },
    ],
    ...extra,
  };
}

describe('ficha do acervo no formulário', () => {
  it('sem mexer, nada vai ao servidor e a prévia é a própria ficha', () => {
    const i = ficha();
    const r = lerFormFicha(i, formDeFicha(i));
    expect(r.corpo).toEqual({});
    expect(r.erros).toEqual({});
    expect(r.previa).toEqual(i);
  });

  it('o enrolamento sem tipo continua sem tipo, e um tipo fora da lista continua o mesmo', () => {
    for (const e of [
      { es: [30], ps: [8] },
      { n: '16 e', es: [30], ps: [8] },
    ]) {
      const i = ficha({ enrolamentos: [e] });
      expect(lerFormFicha(i, formDeFicha(i)).corpo).toEqual({});
    }
  });

  it('manda só o que mudou; vazio apaga; a fase leva o tipo junto', () => {
    const i = ficha();
    const f = { ...formDeFicha(i), marca: ' Kolbach ', carcaca: '', polos: '6', correnteNominal: '12,5', fase: '1' as const };
    const r = lerFormFicha(i, f);
    expect(r.erros).toEqual({});
    expect(r.corpo).toEqual({ marca: 'Kolbach', carcaca: null, polos: 6, correnteNominal: 12.5, fase: 1 });
    expect([r.previa.fase, r.previa.tipo, r.previa.polos]).toEqual([1, 'm', 6]);
  });

  it('número errado fica de fora do envio e da prévia, com o motivo no campo', () => {
    const i = ficha();
    const r = lerFormFicha(i, { ...formDeFicha(i), polos: '5', ranhuras: '36,5', rpm: 'x' });
    expect(r.erros).toEqual({ polos: 'Número par, de 2 a 48.', ranhuras: 'Número inteiro, sem vírgula.', rpm: 'Digite um número.' });
    expect(r.corpo).toEqual({});
    expect(r.previa.polos).toBe(4);
  });

  it('potência corrigida tira o texto lido da tabela (que mandava mais que o número)', () => {
    const i = ficha({ potenciaCv: 112, potenciaCvTexto: 'B112M4 6 EBERLE', marca: null });
    const r = lerFormFicha(i, { ...formDeFicha(i), potenciaCv: '6' });
    expect(r.corpo).toEqual({ potenciaCv: 6, potenciaCvTexto: null });
    expect(r.previa.potenciaCvTexto).toBeNull();
  });

  it('cabos: uma linha por terminal', () => {
    expect(lerCabos('T1/U1: AZ\n\n T2/V1 = BR ')).toEqual({ cabos: { 'T1/U1': 'AZ', 'T2/V1': 'BR' } });
    expect(lerCabos('  ')).toEqual({ cabos: null });
    expect(lerCabos('T1 azul').erro).toBeTruthy();
    const i = ficha();
    expect(lerFormFicha(i, { ...formDeFicha(i), cabos: 'T1/U1: VM' }).corpo).toEqual({ cabos: { 'T1/U1': 'VM' } });
  });
});

describe('enrolamento no formulário', () => {
  it('fios: ida e volta, com diâmetro e alumínio', () => {
    expect(
      textoDosFios([
        [1, 18],
        [2, 19, 0.9, 1],
        [1, 0, 1.2],
      ]),
    ).toBe('1x18 + 2x19 (0,9 mm) Al + 1x1,2 mm');
    expect(lerFios('1x18 + 2x19 (0,9 mm) Al + 1x1,2 mm')).toEqual({
      f: [
        [1, 18],
        [2, 19, 0.9, 1],
        [1, 0, 1.2],
      ],
    });
    expect(lerFios('18; 2×20')).toEqual({
      f: [
        [1, 18],
        [2, 20],
      ],
    });
    expect(lerFios('').f).toEqual([]);
    expect(lerFios('1x60').erro).toBeTruthy();
    expect(lerFios('fio 18').erro).toBeTruthy();
  });

  it('passos: "8, 10" ou "1:8 1:10"', () => {
    expect(lerPassos('8, 10')).toEqual({ ps: [8, 10] });
    expect(lerPassos('1:8 1:10')).toEqual({ ps: [8, 10] });
    expect(lerPassos('8 e 10').erro).toBeTruthy();
  });

  it('guarda o que o formulário não mostra e tira os grupos que ficariam errados', () => {
    const o = ficha().enrolamentos[0];
    const igual = enrolamentoDoForm(formDoEnrolamento(o));
    expect(igual.enrolamento).toEqual(o);
    const novosPassos = enrolamentoDoForm({ ...formDoEnrolamento(o), passos: '7, 9' }).enrolamento;
    expect(novosPassos).toEqual({ n: 'trif', f: o.f, es: [24], ps: [7, 9], cm: 'dupla', lg: 'Triângulo', r: 2.4 });
    const novasEspiras = enrolamentoDoForm({ ...formDoEnrolamento(o), espiras: '26' }).enrolamento;
    expect(novasEspiras).toEqual({ n: 'trif', f: o.f, es: [26], ps: [8, 10], pt: '1:8:10', pg: [[8, 10]], cm: 'dupla', lg: 'Triângulo', r: 2.4 });
  });

  it('o desenho deixa de ser suposto quando o admin escreve o enrolamento', () => {
    const i = ficha({ enrolamentos: [] });
    const primeiroAviso = (x: typeof i) => {
      const a = analisarAcervo(x);
      return a.estado === 'pronto' ? a.R.avisos[0]?.codigo : a.estado;
    };
    expect(primeiroAviso(i)).toBe('passos_supostos');
    const f = formDeFicha(i);
    f.enrolamentos = [{ ...formDoEnrolamento(null), fios: '1x18', passos: '8, 10', espiras: '24' }];
    const r = lerFormFicha(i, f);
    expect(r.erros).toEqual({});
    expect(r.corpo).toEqual({ enrolamentos: [{ n: 'trif', f: [[1, 18]], ps: [8, 10], es: [24] }] });
    expect(analisarAcervo(r.previa).estado).toBe('pronto');
    expect(primeiroAviso(r.previa)).not.toBe('passos_supostos');
  });

  it('com erro num enrolamento, a lista não vai ao servidor e o erro aponta o campo', () => {
    const i = ficha();
    const f = formDeFicha(i);
    f.enrolamentos = [{ ...f.enrolamentos[0], fios: '1 x dezoito' }];
    const r = lerFormFicha(i, f);
    expect(Object.keys(r.erros)).toEqual(['enrolamento-0-fios']);
    expect(r.corpo).toEqual({});
  });
});
