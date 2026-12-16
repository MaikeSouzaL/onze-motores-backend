/**
 * Treino contínuo do modelo de motores, de ponta a ponta no banco de teste: primeiro treino, versão nova quando
 * entram motores (depois do sossego), a versão anterior vira reserva, sugestão pelo modelo ativo e as rotas.
 */
import "./_suporte/ambiente-modelo.js";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import mongoose from "mongoose";
import AcervoMotor from "../src/models/AcervoMotor.js";
import Motor from "../src/models/Motor.js";
import ModeloMotores from "../src/models/ModeloMotores.js";
import { gerarChaves, registroParaDoc } from "../src/utils/acervoNormalizacao.js";
import { conferirETreinar, conferirComModeloAtivo, estadoDoModelo, preverComModeloAtivo, treinarAgora } from "../src/services/modeloMotores.service.js";

const registros = JSON.parse(fs.readFileSync(new URL("../data/acervo-motores.json", import.meta.url), "utf8")).m.slice(0, 2500);

before(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.connection.dropDatabase();
  const chaves = gerarChaves(registros);
  await AcervoMotor.insertMany(registros.map((r, i) => registroParaDoc(r, chaves[i], "teste")));
});

after(async () => {
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
});

test("sem modelo, a sugestão avisa que está no primeiro treino", async () => {
  const r = await preverComModeloAtivo({ tipo: "tri", ranhuras: 36, polos: 4, diametro: 100, pacote: 100, tensao: 380 });
  assert.equal(r.codigo, "sem_modelo");
});

test("primeiro treino: versão 1 ativa, com as medidas de cada alvo e o tamanho guardado", async () => {
  assert.equal(await conferirETreinar(), "primeiro treino");
  // conferirETreinar dispara sem esperar; treinarAgora devolve o mesmo treino em andamento
  const r = await treinarAgora("teste");
  assert.equal(r.versao, 1);
  assert.equal(r.situacao, "ativo", r.recusa);
  const e = await estadoDoModelo({ completo: true });
  assert.equal(e.pronto, true);
  assert.equal(e.ativo.versao, 1);
  assert.ok(e.ativo.motores > 300, `poucos motores: ${e.ativo.motores}`);
  assert.ok(e.ativo.metricas.tri.espiras.erroTipico < e.ativo.metricas.tri.espiras.base.erroTipico);
  assert.ok(e.versoes[0].tamanho > 1000);
  assert.equal(e.versoes[0].modelo, undefined, "a lista do painel não leva o modelo inteiro");
});

test("sem dado novo não treina; motor novo espera o sossego e depois treina a versão 2", async () => {
  assert.equal(await conferirETreinar(), "sem mudança");
  await Motor.create({ uid: "u1", marca: "WEG", canal: "36", passe: "1-8", espiras: "40", bitolaFio: "1x20", voltagem: "220/380", rotacao: "1730", diametro: "100", pacote: "100" });
  assert.equal(await conferirETreinar(Date.now()), "esperando o intervalo", "o último treino acabou de acontecer");
  assert.equal(await conferirETreinar(Date.now() + 21 * 60 * 1000 - 5 * 60 * 1000 + 1000), "esperando o intervalo");
  const depois = Date.now() + 21 * 60 * 1000;
  await Motor.updateOne({ uid: "u1" }, { $set: { espiras: "41" } }); // mudou de novo: o sossego conta a partir daqui
  assert.equal(await conferirETreinar(depois), "dados novos", "passou o intervalo e o sossego");
  const r = await treinarAgora("teste");
  assert.equal(r.versao, 2);
  const versoes = await ModeloMotores.find().sort({ versao: 1 }).select("versao situacao amostras").lean();
  assert.deepEqual(
    versoes.map((v) => v.situacao),
    r.situacao === "ativo" ? ["reserva", "ativo"] : ["ativo", "recusado"],
  );
  assert.equal(await conferirETreinar(), "sem mudança");
});

test("sugestão e conferência pelo modelo ativo dizem a versão", async () => {
  const p = await preverComModeloAtivo({ tipo: "tri", ranhuras: 36, polos: 4, diametro: 100, pacote: 100, tensao: 380 }, { marca: "WEG" });
  assert.equal(p.ok, true, p.mensagem);
  assert.ok(p.modelo.versao >= 1);
  assert.ok(p.sugestoes.espiras.modelo[0] > 0);
  const c = await conferirComModeloAtivo({ marca: "WEG", canal: "36", voltagem: "220/380", rotacao: "1730", diametro: "100", pacote: "100" });
  assert.equal(c.ok, true, c.mensagem);
  assert.ok(c.sugestoes.espiras);
});
