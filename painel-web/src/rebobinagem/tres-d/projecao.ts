/**
 * Projeção de um `Modelo3D` para 2D (câmera orbital com perspectiva), com descarte de faces
 * voltadas para trás e ordenação de trás para frente.
 *
 * Fórmulas do protótipo (HTML:2641-2645, 2722-2725, 3310-3320), as mesmas nos três desenhos:
 *   guinada  : x1 = x·cos(giro) + z·sen(giro) ;  z1 = -x·sen(giro) + z·cos(giro)
 *   arfagem  : q = [x1, y·cos(inc) - z1·sen(inc), y·sen(inc) + z1·cos(inc)]
 *   perspect.: f = dist / (dist - q[2])
 *   tela     : [cx + (q0 - ox)·f·sc, cy - (q1 - oy)·f·sc]
 *   descarte : normal·(olho - ponto) <= 0, com olho = (ox, oy, dist) no espaço da câmera.
 *
 * Divergências deliberadas do protótipo:
 * - A geometria vem pronta do modelo; o protótipo a refazia a cada quadro.
 * - A cor/transparência/destaque não existem aqui: a primitiva leva `estilo`, `fase`, `grupo`,
 *   `bobina` e `luz` (lambert 0..1) e a UI decide (ex.: apagar bobinas já enroladas).
 * - O deslocamento vertical do estator (`H·0,01` só com zoom < 1,2) usa o zoom total da câmera
 *   (no protótipo só o zoom automático de foco entrava no teste).
 * - O giro do eixo (`giroEixo`) gira só as primitivas marcadas `rotor`, antes da câmera.
 */
import { Camera3D, Modelo3D, PontoProjetado, Primitiva2D, Rotulo2D, SaidaProjecao, Vec3 } from './tipos';

/** Cria uma saída com buffers do tamanho do modelo (opcional: `projetar` cria/cresce sozinho). */
export function criarSaidaProjecao(modelo?: Modelo3D): SaidaProjecao {
  const n = modelo ? modelo.vertices.length / 3 : 0;
  return {
    pontos: new Float64Array(2 * n),
    profundidades: new Float64Array(n),
    fatores: new Float64Array(n),
    primitivas: [],
    rotulos: [],
    escala: 1,
    centroX: 0,
    centroY: 0,
    deslocX: 0,
    deslocY: 0,
    distancia: 1,
    reserva: [],
    reservaRotulos: [],
  };
}

function nova2D(): Primitiva2D {
  return {
    indice: 0, trecho: 0, tipo: 'face', estilo: 'ferro', papel: 'corpo', camada: 0, intensidade: 1, fase: -1, grupo: -1, grupoB: -1, bobina: -1,
    inicio: 0, n: 0, corte: 0, profundidade: 0, luz: 0, fator: 1, larguraPx: 0,
  };
}

function novoRotulo(): Rotulo2D {
  return { indice: 0, texto: '', tipo: '', fase: -1, grupo: -1, x: 0, y: 0, profundidade: 0, fator: 1 };
}

const comparar = (a: Primitiva2D, b: Primitiva2D): number => a.camada - b.camada || a.profundidade - b.profundidade;

/** Parâmetros resolvidos da câmera para um modelo. */
interface Contexto {
  cy: number;
  sy: number;
  cp: number;
  sp: number;
  ck: number;
  sk: number;
  gira: boolean;
  ox3: number;
  oy3: number;
  oz3: number;
  dist: number;
  sc: number;
  ox: number;
  oy: number;
  cx: number;
  cyy: number;
  zoom: number;
}

const T = new Float64Array(3);

function contexto(modelo: Modelo3D, camera: Camera3D): Contexto {
  const W = camera.largura;
  const H = camera.altura;
  const zoom = camera.zoom === undefined ? 1 : camera.zoom;
  const giro = camera.giro;
  const inc = camera.inclinacao;
  const cy = Math.cos(giro);
  const sy = Math.sin(giro);
  const cp = Math.cos(inc);
  const sp = Math.sin(inc);
  const giroEixo = camera.giroEixo || 0;
  const al = camera.alvo;
  const c = modelo.centro;
  const dist = modelo.limite * (camera.distancia === undefined ? modelo.distanciaPadrao : camera.distancia);
  const panX = camera.panX || 0;
  const panY = camera.panY || 0;
  const k: Contexto = {
    cy, sy, cp, sp, ck: Math.cos(giroEixo), sk: Math.sin(giroEixo), gira: giroEixo !== 0,
    ox3: c[0] + (al ? al[0] : 0), oy3: c[1] + (al ? al[1] : 0), oz3: c[2] + (al ? al[2] : 0),
    dist, sc: 1, ox: 0, oy: 0, cx: W / 2 + panX, cyy: H / 2 + panY, zoom,
  };
  const e = modelo.enquadramento;
  if (e.tipo === 'esfera') {
    k.sc = ((e.fator * Math.min(W, H * e.fatorAltura)) / modelo.limite) * zoom;
    if (zoom < e.deslocYAteZoom) k.cyy += H * e.deslocY;
  } else {
    let bx0 = 1e9;
    let bx1 = -1e9;
    let by0 = 1e9;
    let by1 = -1e9;
    const P = e.pontos;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i] - c[0];
      const y = P[i + 1] - c[1];
      const z = P[i + 2] - c[2];
      const x1 = x * cy + z * sy;
      const z1 = -x * sy + z * cy;
      const qy = y * cp - z1 * sp;
      if (x1 < bx0) bx0 = x1;
      if (x1 > bx1) bx1 = x1;
      if (qy < by0) by0 = qy;
      if (qy > by1) by1 = qy;
    }
    k.sc = Math.min((W * e.fatorLargura) / (bx1 - bx0), (H * e.fatorAltura) / (by1 - by0)) * zoom;
    k.ox = (bx0 + bx1) / 2;
    k.oy = (by0 + by1) / 2;
  }
  return k;
}

/** Ponto do modelo -> espaço da câmera (em `T`). */
function vista(k: Contexto, x: number, y: number, z: number, rotor: boolean): void {
  if (rotor && k.gira) {
    const x0 = x * k.ck - y * k.sk;
    y = x * k.sk + y * k.ck;
    x = x0;
  }
  x -= k.ox3;
  y -= k.oy3;
  z -= k.oz3;
  const x1 = x * k.cy + z * k.sy;
  const z1 = -x * k.sy + z * k.cy;
  T[0] = x1;
  T[1] = y * k.cp - z1 * k.sp;
  T[2] = y * k.sp + z1 * k.cp;
}

/** Normal do modelo -> espaço da câmera (em `T`). */
function vistaNormal(k: Contexto, nx: number, ny: number, nz: number, rotor: boolean): void {
  if (rotor && k.gira) {
    const x0 = nx * k.ck - ny * k.sk;
    ny = nx * k.sk + ny * k.ck;
    nx = x0;
  }
  const x1 = nx * k.cy + nz * k.sy;
  const z1 = -nx * k.sy + nz * k.cy;
  T[0] = x1;
  T[1] = ny * k.cp - z1 * k.sp;
  T[2] = ny * k.sp + z1 * k.cp;
}

/**
 * Projeta o modelo. Devolve `saida` (a mesma que veio, se veio) com as primitivas visíveis
 * ordenadas de trás para frente: primeiro por `camada`, depois por profundidade crescente
 * (empate mantém a ordem do modelo). Faces/anéis voltados para trás são descartados.
 * Polilinhas são fatiadas em trechos (`PrimitivaModelo.trecho`) para a ordem ficar certa onde
 * o fio passa por trás e pela frente do ferro.
 *
 * Não aloca por quadro (além de um objeto de contexto pequeno): os objetos de `saida.primitivas`
 * e `saida.rotulos` são reaproveitados, então NÃO guarde referências entre quadros.
 */
export function projetar(modelo: Modelo3D, camera: Camera3D, saida?: SaidaProjecao): SaidaProjecao {
  const nV = modelo.vertices.length / 3;
  const S = saida || criarSaidaProjecao(modelo);
  if (S.pontos.length < 2 * nV) {
    S.pontos = new Float64Array(2 * nV);
    S.profundidades = new Float64Array(nV);
    S.fatores = new Float64Array(nV);
  }
  const k = contexto(modelo, camera);
  const { dist, sc, ox, oy, cx, cyy } = k;
  const V = modelo.vertices;
  const N = modelo.normais;
  const REF = modelo.referencias;
  const L = modelo.luzDirecao;
  const pontos = S.pontos;
  const prof = S.profundidades;
  const fat = S.fatores;
  const sqz = Math.sqrt(Math.max(1, k.zoom));
  const lista = S.primitivas;
  const reserva = S.reserva;
  let nu = 0;

  const emitir = (ip: number, trecho: number, inicio: number, n: number, z: number, luz: number, fator: number): void => {
    const p = modelo.primitivas[ip];
    let o: Primitiva2D;
    if (nu < reserva.length) o = reserva[nu];
    else {
      o = nova2D();
      reserva.push(o);
    }
    lista[nu++] = o;
    o.indice = ip;
    o.trecho = trecho;
    o.tipo = p.tipo;
    o.estilo = p.estilo;
    o.papel = p.papel;
    o.camada = p.camada;
    o.intensidade = p.intensidade;
    o.fase = p.fase;
    o.grupo = p.grupo;
    o.grupoB = p.grupoB;
    o.bobina = p.bobina;
    o.inicio = inicio;
    o.n = n;
    o.corte = p.corte;
    o.profundidade = z + p.viesZ;
    o.luz = luz;
    o.fator = fator;
    const lg = p.largura * sc;
    const mx = p.larguraMax * (p.larguraZoom ? sqz : 1);
    o.larguraPx = Math.max(p.larguraMin, Math.min(mx, lg)) * p.larguraFator;
  };

  const prims = modelo.primitivas;
  for (let ip = 0; ip < prims.length; ip++) {
    const p = prims[ip];
    const ini = p.inicio;
    const fim = ini + p.n;
    for (let j = ini; j < fim; j++) {
      vista(k, V[3 * j], V[3 * j + 1], V[3 * j + 2], p.rotor);
      const f = dist / (dist - T[2]);
      pontos[2 * j] = cx + (T[0] - ox) * f * sc;
      pontos[2 * j + 1] = cyy - (T[1] - oy) * f * sc;
      prof[j] = T[2];
      fat[j] = f;
    }
    if (p.tipo === 'linha') {
      if (p.n < 2) continue;
      const passo = p.trecho > 0 ? p.trecho : p.n - 1;
      let t = 0;
      for (let i = 0; i < p.n - 1; i += passo, t++) {
        const fimT = Math.min(p.n, i + passo + 1);
        let z = 0;
        for (let j = ini + i; j < ini + fimT; j++) z += prof[j];
        z /= fimT - i;
        emitir(ip, t, ini + i, fimT - i, z, 0, (fat[ini + i] + fat[ini + fimT - 1]) / 2);
      }
    } else if (p.tipo === 'ponto') {
      emitir(ip, 0, ini, 1, prof[ini], 0, fat[ini]);
    } else {
      vista(k, REF[3 * ip], REF[3 * ip + 1], REF[3 * ip + 2], p.rotor);
      const m0 = T[0];
      const m1 = T[1];
      const m2 = T[2];
      vistaNormal(k, N[3 * ip], N[3 * ip + 1], N[3 * ip + 2], p.rotor);
      if (T[0] * (ox - m0) + T[1] * (oy - m1) + T[2] * (dist - m2) <= 0) continue;
      const l = T[0] * L[0] + T[1] * L[1] + T[2] * L[2];
      emitir(ip, 0, ini, p.n, m2, l > 0 ? l : 0, 1);
    }
  }
  lista.length = nu;
  lista.sort(comparar);

  const rots = modelo.rotulos;
  const lr = S.rotulos;
  const rr = S.reservaRotulos;
  for (let i = 0; i < rots.length; i++) {
    const r = rots[i];
    vista(k, r.x, r.y, r.z, r.rotor);
    const f = dist / (dist - T[2]);
    let o: Rotulo2D;
    if (i < rr.length) o = rr[i];
    else {
      o = novoRotulo();
      rr.push(o);
    }
    lr[i] = o;
    o.indice = i;
    o.texto = r.texto;
    o.tipo = r.tipo;
    o.fase = r.fase;
    o.grupo = r.grupo;
    o.x = cx + (T[0] - ox) * f * sc;
    o.y = cyy - (T[1] - oy) * f * sc;
    o.profundidade = T[2];
    o.fator = f;
  }
  lr.length = rots.length;
  S.escala = sc;
  S.centroX = cx;
  S.centroY = cyy;
  S.deslocX = ox;
  S.deslocY = oy;
  S.distancia = dist;
  return S;
}

/**
 * Projeta um ponto avulso (para cotas, marcas e legendas desenhadas pela UI), com a mesma câmera
 * usada em `projetar`. `rotor` aplica o `giroEixo` ao ponto.
 */
export function projetarPonto(modelo: Modelo3D, camera: Camera3D, ponto: Vec3, rotor = false): PontoProjetado {
  const k = contexto(modelo, camera);
  vista(k, ponto[0], ponto[1], ponto[2], rotor);
  const f = k.dist / (k.dist - T[2]);
  return { x: k.cx + (T[0] - k.ox) * f * k.sc, y: k.cyy - (T[1] - k.oy) * f * k.sc, profundidade: T[2], fator: f };
}
