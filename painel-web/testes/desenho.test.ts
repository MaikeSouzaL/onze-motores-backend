/**
 * Prévia dos desenhos no cadastro de motor: do formulário do painel ao desenho, como o app faz.
 * Sem navegador: confere a análise (pronto / faltam / sem desenho) e que cada vista sai com traços.
 */
import { describe, expect, it } from 'vitest';
import { geometria, ligacaoGrupos, trocarMetal, tresD } from '@/rebobinagem';
import { CABOS_DOS_GRUPOS, codificarExtras, conferirPolos, formDeMotor, formVazio, lerExtras, modoDosGrupos, payloadDeForm, type FormMotor } from '@/lib/motorForm';
import { analisarForm, fichaTextoDeForm, ferroDe } from '@/desenho/ficha';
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

  it('Dahlander, bifásico e ventilador no nome: tem os dados, tem desenho', () => {
    for (const modelo of ['Dahlander 4/8', 'motor bifásico', 'Ventilador de teto', 'Exaustor']) {
      expect(analisarForm({ ...triCompleto(), modelo }).estado, modelo).toBe('pronto');
      expect(analisarForm({ ...monoCompleto(), modelo }).estado, modelo).toBe('pronto');
    }
  });

  it('falta só o que não muda o desenho: sai o desenho e o aviso diz o que falta', () => {
    const a = analisarForm({ ...triCompleto(), voltagem: '', espirasTri: '' });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.soDesenho).toBe(true);
    expect(a.R.avisos[0].codigo).toBe('ficha_incompleta');
    const m = analisarForm({ ...monoCompleto(), aux: [] });
    if (m.estado !== 'pronto') throw new Error(m.estado);
    expect(m.R.avisos[0].codigo).toBe('falta_auxiliar');
    expect(m.R.grupos.every((g) => g.fase === 0)).toBe(true);
  });

  it('ranhuras contadas errado: desenha com a contagem que fecha e avisa', () => {
    const a = analisarForm({ ...monoCompleto(), ranhuras: String(Number(monoCompleto().ranhuras) + 1) });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.Z).toBe(Number(monoCompleto().ranhuras));
    expect(a.R.avisos[0].codigo).toBe('ranhuras_nao_fecham');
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

describe('trifásico com espiras diferentes em cada bobina', () => {
  it('Passo 1, 2, 3 com as suas espiras: grava uma por passo, volta igual e a prévia usa cada uma', () => {
    const f: FormMotor = { ...triCompleto(), passosTri: ['8', '10', '12'], espirasTri: '30', espirasTriLista: ['30', '28', '26'] };
    const p = payloadDeForm(f);
    expect(p.bobinagem.passos).toEqual([8, 10, 12]);
    expect(p.bobinagem.espiras).toEqual([30, 28, 26]);
    expect(p.espiras).toBe('30-28-26');
    const volta = formDeMotor(p);
    expect(volta.espirasTriLista).toEqual(['30', '28', '26']);
    expect(fichaTextoDeForm(f).xTe).toBe('30, 28, 26');
    const a = analisarForm(f);
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.espirasLista).toEqual([26, 28, 30]);
    // Linhas vazias valem as da primeira: grava uma espira só.
    const iguais = payloadDeForm({ ...f, espirasTriLista: ['30', '', ''] });
    expect(iguais.bobinagem.espiras).toEqual([30]);
    expect(formDeMotor(iguais).espirasTriLista).toEqual(['30', '', '']);
  });
});

describe('partida do trifásico, duas velocidades, Steinmetz e polo sombreado', () => {
  it('grava e volta: partida, tipo e polos da outra velocidade cabem no texto da ligação', () => {
    const f: FormMotor = { ...triCompleto(), pontas: '12', ramos: '4', distribuicao: 'opostos', partidaTri: 'sp', especial: '2e', polos2: '12' };
    const p = payloadDeForm(f);
    expect(p.bobinagem.ligacao).toBe('lig=D;ramos=4;pontas=12;g=o;pt=sp;t=2e;p2=12');
    expect(p.bobinagem.ligacao.length).toBeLessThanOrEqual(60);
    expect(p.ligacao).toBe('Triângulo, 12 pontas, grupos em paralelo, partida série-paralelo, Dois enrolamentos');
    const volta = formDeMotor(p);
    expect([volta.partidaTri, volta.especial, volta.polos2]).toEqual(['sp', '2e', '12']);
    expect(lerExtras('pt=xx;t=zz;p2=3')).toEqual({});
    expect(codificarExtras({ pt: 'dir' })).toBe('');
  });

  it('partida que não fecha com os cabos não é gravada; polo sombreado só no monofásico', () => {
    const f: FormMotor = { ...triCompleto(), pontas: '6', partidaTri: 'sp', especial: 'ps' };
    expect(payloadDeForm(f).bobinagem.ligacao).toBe('lig=D;ramos=1;pontas=6');
    const m: FormMotor = { ...monoCompleto(), especial: 'ps' };
    expect(payloadDeForm(m).bobinagem.ligacao).toContain('t=ps');
    expect(formDeMotor(payloadDeForm(m)).especial).toBe('ps');
  });

  it('a prévia leva a partida ao cálculo e monta os quadros de como ligar', () => {
    const a = analisarForm({ ...triCompleto(), partidaTri: 'yd', especial: 'st' });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.partidaTri).toBe('yd');
    expect(a.R.especial).toBe('st');
    const [c] = geometria.comoPartir(a.R, 'yd');
    expect(c.passos.map((x) => x.r)).toEqual(['1', '1 e 6']);
    expect(geometria.steinmetz(a.R)?.titulo).toBe('Rede monofásica de 220 V');
  });

  it('Dahlander escolhido no cadastro: desenha as bobinas e as duas velocidades', () => {
    const a = analisarForm({ ...triCompleto(), especial: 'dc' });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.especial).toBe('dc');
    expect(visaoDoFechamento(a.R, 0, false).rotulos).toHaveLength(2);
    expect(visaoDoFechamento(a.R, 1, false).esquema).not.toBeNull();
  });

  it('polo sombreado: sem auxiliar sai com a espira de sombra; com auxiliar anotado, vale o auxiliar', () => {
    const s = analisarForm({ ...monoCompleto(), especial: 'ps', aux: [] });
    if (s.estado !== 'pronto') throw new Error(s.estado);
    expect(geometria.desenharCircular(s.R).primitivas.some((p) => p.estilo === 'espira-sombra')).toBe(true);
    const c = analisarForm({ ...monoCompleto(), especial: 'ps' });
    if (c.estado !== 'pronto') throw new Error(c.estado);
    expect(c.R.grupos.some((g) => g.fase === 1)).toBe(true);
    // Sem os dados do desenho ainda dá para ver como ligar.
    const vazio = analisarForm({ ...triCompleto(), especial: 'dc', ranhuras: '' });
    if (vazio.estado !== 'faltam') throw new Error(vazio.estado);
    expect(vazio.especial).toBe('dc');
    expect(geometria.duasVelocidades('dc')?.passos[1].unir).toBe('1U, 1V e 1W juntos');
  });
});

describe('fio de alumínio (motor do vídeo do dono: Nova 7,5 cv, 3 fios 20 em alumínio)', () => {
  const nova = (): FormMotor =>
    ({
      ...triCompleto(),
      marca: 'Nova',
      modelo: 'L112M',
      potencia: '7,5',
      voltagem: '220/380/440',
      amperagem: '18,6/10,7/9,3',
      rotacao: '3535',
      polos: '2',
      ranhuras: '36',
      diametro: '100',
      pacote: '150',
      passosTri: ['14', '16', '18'],
      espirasTri: '25',
      espirasTriLista: ['25', '27', '26'],
      fioTri: { k: '3', awg: '20' },
      pontas: '12',
      ramos: '2',
      aluminio: true,
    }) as FormMotor;

  it('grava "al=1" e "alumínio" no texto do fio, e volta ligado', () => {
    const p = payloadDeForm(nova());
    expect(p.bobinagem.ligacao).toContain('al=1');
    expect(p.bitolaFio).toBe('3×20 AWG alumínio');
    expect(formDeMotor(p).aluminio).toBe(true);
    // Cobre não grava nada a mais.
    const c = payloadDeForm({ ...nova(), aluminio: false });
    expect(c.bobinagem.ligacao).not.toContain('al=');
    expect(formDeMotor(c).aluminio).toBe(false);
  });

  it('motor antigo anotado "3x20 alumínio" abre com a chave ligada, e a prévia sabe que é alumínio', () => {
    expect(formDeMotor({ fase: '3', bitolaFio: '3x20 alumínio' }).aluminio).toBe(true);
    const a = analisarForm(nova());
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.aluminio).toBe(true);
    expect(a.R.tipo).toBe('polos');
    expect(a.R.grupos.length).toBe(6);
  });

  it('3 fios 20 de alumínio viram 3 fios 22 de cobre', () => {
    expect(trocarMetal(20, 3, 'aluminio', 'cobre')?.opcoes[0]).toMatchObject({ fios: 3, awg: 22 });
  });
});

describe('polos contra a rotação da placa (motor Nova de 3535 rpm salvo com 6 polos)', () => {
  const nova = (polos: string, camada: FormMotor['camada']): FormMotor =>
    ({
      ...triCompleto(),
      marca: 'Nova',
      rotacao: '3535',
      polos,
      ranhuras: '36',
      diametro: '100',
      pacote: '150',
      camada,
      passosTri: ['18', '16', '14'],
      espirasTri: '26',
      espirasTriLista: ['26', '26', '26'],
      fioTri: { k: '3', awg: '20' },
    }) as FormMotor;

  it('com 6 polos: o primeiro aviso da prévia diz que são 2 polos, e o cadastro oferece trocar', () => {
    const a = analisarForm(nova('6', 'imb'));
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.avisos[0].codigo).toBe('polos_contra_rotacao');
    expect(a.R.avisos[0].texto).toContain('Troque os polos para 2');
    expect(a.R.grupos.filter((g) => g.fase === 0).length).toBe(6);
    expect(conferirPolos('6', '3535', '60')?.certos).toBe(2);
  });

  it('com 2 polos: 2 grupos de 3 bobinas por fase, passos 18, 16 e 14, sem aviso de polos', () => {
    const a = analisarForm(nova('2', 'auto'));
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.avisos.some((x) => x.codigo === 'polos_contra_rotacao')).toBe(false);
    expect(a.R.grupos.filter((g) => g.fase === 0).length).toBe(2);
    expect(a.R.grupos[0].bobinas.length).toBe(3);
    expect(conferirPolos('2', '3535', '60')).toBeNull();
    expect(conferirPolos('4', '1730/3500', '60')).toBeNull();
  });
});

describe('ligação dos grupos: série (6 cabos) ou paralelo (12 cabos)', () => {
  it('série grava 6 pontas e "grupos em série"; paralelo grava 12 pontas e "grupos em paralelo"', () => {
    const s = payloadDeForm({ ...triCompleto(), ...CABOS_DOS_GRUPOS.serie });
    expect(s.bobinagem.ligacao).toContain('pontas=6');
    expect(s.ligacao).toContain('grupos em série');
    const p = payloadDeForm({ ...triCompleto(), ...CABOS_DOS_GRUPOS.paralelo });
    expect(p.bobinagem.ligacao).toContain('pontas=12');
    expect(p.ligacao).toContain('grupos em paralelo');
    expect(modoDosGrupos(formDeMotor(p).pontas, formDeMotor(p).ramos)).toBe('paralelo');
    const a = analisarForm({ ...triCompleto(), ...CABOS_DOS_GRUPOS.paralelo });
    if (a.estado !== 'pronto') throw new Error(a.estado);
    expect(a.R.pontas).toBe(12);
    expect(a.R.ramos).toBe(2);
  });

  it('3, 9 ou 6 cabos com ramos em paralelo continuam em "outro"', () => {
    expect(modoDosGrupos('6', '1')).toBe('serie');
    expect(modoDosGrupos('12', '2')).toBe('paralelo');
    expect(modoDosGrupos('6', '2')).toBe('outro');
    expect(modoDosGrupos('9', '1')).toBe('outro');
    expect(modoDosGrupos('3', '1')).toBe('outro');
  });
});
