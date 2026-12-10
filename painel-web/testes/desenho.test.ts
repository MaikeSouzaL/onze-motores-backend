/**
 * Prévia dos desenhos no cadastro de motor: do formulário do painel ao desenho, como o app faz.
 * Sem navegador: confere a análise (pronto / faltam / sem desenho) e que cada vista sai com traços.
 */
import { describe, expect, it } from 'vitest';
import { geometria, ligacaoGrupos, tresD } from '@/rebobinagem';
import { codificarExtras, formDeMotor, formVazio, lerExtras, payloadDeForm, type FormMotor } from '@/lib/motorForm';
import { analisarForm, fichaTextoDeForm, ferroDe, motivoSemDesenho } from '@/desenho/ficha';
import { visaoDoFechamento } from '@/desenho/fechamento';

function triCompleto(): FormMotor {
  return {
    ...formVazio(),
    marca: 'WEG',
    modelo: 'W22',
    fase: 'tri',
    potencia: '5 cv',
    voltagem: '220/380',
    amperagem: '13,8/8',
    rotacao: '1730',
    polos: '4',
    ranhuras: '36',
    diametro: '110',
    pacote: '90',
    passosTri: ['8'],
    espirasTri: '24',
    fioTri: { k: '1', awg: '18' },
  } as FormMotor;
}

function monoCompleto(): FormMotor {
  return {
    ...formVazio(),
    marca: 'Eberle',
    modelo: 'B56',
    fase: 'mono',
    potencia: '1/2',
    voltagem: '127/220',
    bivolt: true,
    polos: '4',
    ranhuras: '24',
    principal: [
      { x: '5', e: '40' },
      { x: '3', e: '30' },
    ],
    aux: [{ x: '5', e: '50' }],
    fioPrincipal: { k: '1', awg: '20' },
    fioAux: { k: '1', awg: '23' },
  } as FormMotor;
}

describe('ficha do formulário', () => {
  it('trifásico: passos, espiras e a primeira tensão', () => {
    const t = fichaTextoDeForm(triCompleto());
    expect(t.xtipo).toBe('tri');
    expect(t.xTp).toBe('1:8');
    expect(t.xV).toBe('220');
    expect(t.xP).toBe('5');
  });

  it('monofásico bivolt calcula pela menor tensão e ignora linhas de passo vazias', () => {
    const f = monoCompleto();
    f.principal = [...f.principal, { x: '', e: '' }];
    const t = fichaTextoDeForm(f);
    expect(t.xV).toBe('127');
    expect(t.xMp).toBe('1:5, 1:3');
    expect(t.xMe).toBe('40, 30');
    expect(t.xAp).toBe('1:5');
  });
});

describe('análise do formulário', () => {
  it('formulário vazio: faltam dados, sem quebrar', () => {
    const a = analisarForm(formVazio() as FormMotor);
    expect(a.estado).toBe('faltam');
    if (a.estado === 'faltam') expect(a.faltas.length + (a.erro ? 1 : 0)).toBeGreaterThan(0);
  });

  it('trifásico completo fica pronto para desenhar', () => {
    const a = analisarForm(triCompleto());
    expect(a.estado).toBe('pronto');
  });

  it('monofásico completo fica pronto para desenhar', () => {
    const a = analisarForm(monoCompleto());
    expect(a.estado).toBe('pronto');
    if (a.estado === 'pronto') expect(a.R.mono).toBe(true);
  });

  it('sem ranhuras volta a pedir dados', () => {
    const a = analisarForm({ ...triCompleto(), ranhuras: '' });
    expect(a.estado).toBe('faltam');
  });

  it('Dahlander, bifásico e ventilador não têm desenho automático', () => {
    expect(analisarForm({ ...triCompleto(), modelo: 'Dahlander 4/8' }).estado).toBe('sem-desenho');
    expect(motivoSemDesenho('motor bifásico')).not.toBeNull();
    expect(motivoSemDesenho('Ventilador de teto')).not.toBeNull();
    expect(motivoSemDesenho('WEG W22')).toBeNull();
  });

  it('dados que não fecham não derrubam a tela', () => {
    const a = analisarForm({ ...triCompleto(), ranhuras: '7', polos: '6' });
    expect(['faltam', 'inconsistente']).toContain(a.estado);
  });
});

describe('vistas do desenho', () => {
  for (const [nome, form] of [
    ['trifásico', triCompleto],
    ['monofásico', monoCompleto],
  ] as const) {
    it(`${nome}: planificado, circular, esquema, placa e 3D saem com traços`, () => {
      const a = analisarForm(form());
      if (a.estado !== 'pronto') throw new Error(`esperava pronto, veio ${a.estado}`);
      const { R, F } = a;

      const plan = geometria.desenharPlanificado(R, { retas: false, larguraDisponivel: 660 });
      expect(plan.primitivas.length).toBeGreaterThan(0);
      expect(plan.largura).toBeGreaterThan(0);

      const circ = geometria.desenharCircular(R, ligacaoGrupos(R), { mola: true });
      expect(circ.primitivas.length).toBeGreaterThan(0);
      expect(circ.grupos.length).toBeGreaterThan(0);

      const esquema = visaoDoFechamento(R, 0, false);
      expect(esquema.titulo).toBeTruthy();
      // Opção fora da lista cai na primeira, sem quebrar.
      expect(visaoDoFechamento(R, 99, true).titulo).toBeTruthy();

      const m = tresD.construirEnrolamento3D(R, ferroDe(F));
      expect(m.primitivas.length).toBeGreaterThan(0);
      expect(m.vertices.length).toBeGreaterThan(0);
    });
  }
});

describe('grupos opostos (de frente) nos ramos e nas metades do bivolt', () => {
  it('ficam gravados como "g=o", voltam ao abrir e a prévia liga 1 com 3, 2 com 4', () => {
    expect(codificarExtras({ lig: 'D', ramos: 2, pontas: 6, dist: 'opostos' })).toBe('lig=D;ramos=2;pontas=6;g=o');
    expect(codificarExtras({ lig: 'D', ramos: 2, pontas: 6, dist: 'vizinhos' })).toBe('lig=D;ramos=2;pontas=6');
    expect(lerExtras('lig=D;ramos=2;pontas=6;g=o').dist).toBe('opostos');
    // O monofásico mais comprido ainda cabe nos 60 caracteres do servidor.
    expect(codificarExtras({ partida: 'psc', rede: 'ff', saida: 6, bivolt: true, dist: 'opostos' }).length).toBeLessThanOrEqual(60);

    const f: FormMotor = { ...triCompleto(), camada: 'dupla', passosTri: [], ramos: '2', distribuicao: 'opostos' };
    const p = payloadDeForm(f);
    expect(p.bobinagem.ligacao).toBe('lig=D;ramos=2;pontas=6;g=o');
    expect(formDeMotor(p).distribuicao).toBe('opostos');
    // Editar no painel sem mexer não apaga a marca (antes o painel regravava sem ela).
    expect(payloadDeForm(formDeMotor(p)).bobinagem.ligacao).toBe('lig=D;ramos=2;pontas=6;g=o');

    const a = analisarForm(f);
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.distribuicao).toBe('opostos');
    expect(ligacaoGrupos(a.R)[0].map((r) => r.passos.map((x) => x.num))).toEqual([
      [1, 3],
      [2, 4],
    ]);
    // Monofásico sem bivolt: a marca não vale (não há metades).
    expect(payloadDeForm({ ...monoCompleto(), bivolt: false, distribuicao: 'opostos' }).bobinagem.ligacao).not.toMatch(/g=o/);
    expect(payloadDeForm({ ...monoCompleto(), distribuicao: 'opostos' }).bobinagem.ligacao).toMatch(/g=o/);
  });
});
