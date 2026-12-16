/**
 * Modelo de motores: o reforço de árvores, os exemplos tirados do acervo, as sugestões, a conferência do cadastro
 * e a trava que não deixa uma versão pior entrar no lugar da ativa.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { treinar, prever } from "../src/ia/reforco.js";
import { exemploDoAcervo, montarExemplos } from "../src/ia/exemplos.js";
import { treinarTudo } from "../src/ia/treinar.js";
import { preverMotor } from "../src/ia/prever.js";
import { conferirMotor } from "../src/ia/conferir.js";
import { motivoDeRecusa } from "../src/services/modeloMotores.service.js";

const acervo = JSON.parse(fs.readFileSync(new URL("../data/acervo-motores.json", import.meta.url), "utf8")).m;

test("reforço de árvores aprende uma regra simples e lê falta de valor", () => {
  const n = 1500;
  const x1 = [];
  const x2 = [];
  const y = [];
  let s = 1;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    const a = r() * 10;
    const b = r() < 0.1 ? NaN : r() * 5;
    x1.push(a);
    x2.push(b);
    y.push(2 * a + (Number.isNaN(b) ? 3 : b) + (r() - 0.5) * 0.2);
  }
  const m = treinar([x1, x2], y, { rodadas: 200, taxa: 0.1 });
  assert.ok(Math.abs(prever(m, [4, 2]) - 10) < 0.8, "2·4 + 2 = 10");
  assert.ok(Math.abs(prever(m, [4, NaN]) - 11) < 1.2, "sem o segundo número, o lado que aprendeu com a falta");
});

let base = null;
const exemplosBase = () => (base ??= montarExemplos(acervo.slice(0, 3000), []));

test("fichas do acervo viram exemplos; gerador, ventilador e medida estimada ficam de fora", () => {
  const { exemplos, conta } = exemplosBase();
  assert.ok(exemplos.length > 300, `poucos exemplos: ${exemplos.length}`);
  assert.equal(conta.acervo, exemplos.length);
  const comEstimado = acervo.find((r) => (r.nom || []).includes("pacote_mm"));
  assert.ok(comEstimado, "o acervo tem ficha com pacote estimado");
  assert.equal(exemploDoAcervo(comEstimado), null);
  const e = exemplos.find((x) => x.tipo === "tri" && x.alvos.espiras !== undefined);
  assert.ok(Math.abs(e.alvos.espiras) < Math.log(3), "o alvo das espiras é a correção da física, perto de zero");
});

let modelo = null;
let metricas = null;
const treinado = () => {
  if (!modelo) {
    const r = treinarTudo(exemplosBase().exemplos, { opcoes: { rodadas: 40, paciencia: 10 } });
    modelo = r.modelo;
    metricas = r.metricas;
  }
  return modelo;
};

test("o treino mede cada alvo sem olhar o núcleo de teste e bate a física nas espiras do trifásico", () => {
  treinado();
  const e = metricas.tri.espiras;
  assert.ok(e.amostras > 200);
  assert.ok(e.erroTipico < e.base.erroTipico, `modelo ${e.erroTipico} contra física ${e.base.erroTipico}`);
  for (const alvo of ["espiras", "cobre", "passo", "ramos"]) assert.ok(modelo.alvos.tri[alvo], `falta o alvo ${alvo}`);
});

test("sugestões para a entrada da calculadora", () => {
  const r = preverMotor(treinado(), { tipo: "tri", ranhuras: 36, polos: 4, diametro: 100, pacote: 100, tensao: 380, frequencia: 60 }, { marca: "WEG" });
  assert.equal(r.ok, true);
  const s = r.sugestoes;
  assert.ok(s.espiras.modelo[0] > 0 && s.espiras.faixaEspiras[0][0] <= s.espiras.modelo[0] && s.espiras.modelo[0] <= s.espiras.faixaEspiras[1][0]);
  assert.match(s.fio.texto, /AWG|mm/);
  assert.match(s.passo.texto, /^1:\d+$/);
  assert.ok([1, 2, 4].includes(s.ramos.ramos), "ramos que dividem 4 polos");
  assert.ok(s.potencia.cv > 0);
});

test("recusa o que não é motor, medida faltando e número absurdo", () => {
  const m = treinado();
  assert.equal(preverMotor(m, { tipo: "tri", maquina: "gerador", ranhuras: 36, polos: 4, diametro: 100, pacote: 100, tensao: 380 }).codigo, "maquina");
  assert.equal(preverMotor(m, { tipo: "tri", ranhuras: 36, polos: 4, tensao: 380 }).codigo, "faltam_medidas");
  assert.equal(preverMotor(m, { tipo: "tri", ranhuras: 1e9, polos: 4, diametro: 100, pacote: 100, tensao: 380 }).codigo, "fora_da_faixa");
  assert.equal(preverMotor(null, { tipo: "tri" }).codigo, "sem_modelo");
});

test("conferência do cadastro: espiras trocadas por engano viram aviso; o normal passa", () => {
  const m = treinado();
  const motor = (espiras) => ({ marca: "WEG", canal: "36", passe: "1-8", espiras: String(espiras), bitolaFio: "1x20", voltagem: "220/380", rotacao: "1730", diametro: "100", pacote: "100", fase: "trifasico" });
  const avisoEspiras = (r) => r.avisos.find((a) => a.campo === "espiras");
  const muito = conferirMotor(m, motor(900));
  assert.equal(muito.ok, true, muito.mensagem);
  assert.equal(muito.completo, true);
  const a = avisoEspiras(muito);
  assert.equal(a?.codigo, "espiras_alto", JSON.stringify(muito.avisos));
  const [de] = a.esperado.de;
  const [ate] = a.esperado.ate;
  assert.ok(de < ate);
  // No meio da faixa que o próprio aviso deu, passa; bem abaixo, avisa que está baixo
  const meio = conferirMotor(m, motor(Math.round(Math.sqrt(de * ate))));
  assert.equal(avisoEspiras(meio), undefined, JSON.stringify(meio.avisos));
  assert.ok(meio.conferidos.includes("espiras"));
  assert.equal(avisoEspiras(conferirMotor(m, motor(Math.max(1, Math.floor(de / 4)))))?.codigo, "espiras_baixo");
  // Espiras erradas não geram também o aviso do fio (que depende delas)
  assert.ok(!muito.avisos.some((x) => x.campo === "bitolaFio"));
});

test("cadastro incompleto: sem espiras, o modelo sugere o que falta", () => {
  const r = conferirMotor(treinado(), { marca: "WEG", canal: "36", voltagem: "220/380", rotacao: "1730", diametro: "100", pacote: "100", fase: "trifasico" });
  assert.equal(r.ok, true, r.mensagem);
  assert.equal(r.completo, false);
  assert.ok(r.sugestoes.espiras?.modelo?.[0] > 0, JSON.stringify(r.sugestoes));
});

test("trava da versão nova: pior que a física ou muito pior que a ativa não entra", () => {
  const m = (tri, mono) => ({ tri: { espiras: tri }, mono: { espiras: mono } });
  const bom = { erroTipico: 0.1, base: { erroTipico: 0.16 } };
  assert.equal(motivoDeRecusa(m(bom, bom), null), null);
  assert.match(motivoDeRecusa(m({ erroTipico: 0.2, base: { erroTipico: 0.16 } }, bom), null), /trifásico não ficaram melhores que a física/);
  assert.match(motivoDeRecusa(m({ erroTipico: 0.14, base: { erroTipico: 0.16 } }, bom), m(bom, bom)), /pioraram/);
  assert.match(motivoDeRecusa({ tri: { espiras: bom }, mono: {} }, m(bom, bom)), /ficou sem o modelo de espiras do monofásico/);
  assert.equal(motivoDeRecusa(m(bom, { amostras: 10, pulado: "poucos motores" }), null), null);
});
