import "./_suporte/ambiente.js";
import test from "node:test";
import assert from "node:assert/strict";
import { lerPotencia, polosDeRotacao, ranhurasDeCanal, faseDeTexto, juntarFotos, miniaturaDoMotor, paraItemV2 } from "../src/utils/motorNormalizacao.js";
import { lerEscolhaDaMiniatura } from "../src/utils/miniaturaMotor.js";
import { escapeRegExp, acharOperadorMongo } from "../src/utils/seguranca.js";
import { calcularEstadoPlano } from "../src/utils/planoUtils.js";
import { respostasDeErroSeguras } from "../src/middleware/hardening.js";
import { opcoesSeguras, urlPermitida, definirMotorDeRender, renderizarHtmlParaPdf } from "../src/services/pdfRender.service.js";
import { gerarChaves } from "../src/utils/acervoNormalizacao.js";
import { getMotorHTML } from "../src/utils/motorPDFHelper.js";

test("PDF antigo do motor: etiquetas em texto (2.0) e no formato antigo, sem HTML injetado", () => {
  const html = getMotorHTML(
    { marca: "WEG", modelo: "W22", tags: ["bomba", { label: "cliente João", bg: "red;background:url(x)", text: "#f00" }, "<b>x</b>", null] },
    { nome: "Oficina" },
    null
  );
  assert.match(html, />\s*bomba\s*</);
  assert.match(html, />\s*cliente João\s*</);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /undefined/);
  assert.doesNotMatch(html, /url\(x\)/);
});

test("potência: formatos reais do banco", () => {
  const cv = (t) => lerPotencia(t).potenciaCv;
  assert.equal(cv("3 CV"), 3);
  assert.equal(cv("50 CV"), 50);
  assert.equal(cv("5,0 cv"), 5);
  assert.equal(cv("20cv"), 20);
  assert.equal(cv("1/3 cv"), 0.333);
  assert.equal(cv("3/4"), 0.75);
  assert.equal(cv("20"), 20);
  const g = lerPotencia("15,0 kva");
  assert.equal(g.potenciaKva, 15);
  assert.equal(g.tipo, "gerador");
  assert.equal(g.potenciaCv, null);
  assert.equal(lerPotencia("abc").potenciaCv, null);
});

test("polos pela rotação e ranhuras pelo canal", () => {
  assert.equal(polosDeRotacao("1750 RPM"), 4);
  assert.equal(polosDeRotacao("3520"), 2);
  assert.equal(polosDeRotacao("3600 rpm"), 2);
  assert.equal(polosDeRotacao("670"), 10);
  assert.equal(polosDeRotacao("200"), null);
  assert.equal(polosDeRotacao("4000"), null);
  assert.equal(polosDeRotacao(""), null);
  assert.equal(ranhurasDeCanal("32"), 32);
  assert.equal(ranhurasDeCanal("x"), null);
  assert.equal(faseDeTexto("Trifásico"), 3);
  assert.equal(faseDeTexto("Monofásico"), 1);
});

test("fotos: a miniatura primeiro, as sem motor depois das outras, a placa por último, sem duplicadas", () => {
  assert.deepEqual(juntarFotos({ fotoPlacaUrl: "a", fotosMotorUrls: ["b", "a", ""] }), ["b", "a"]);
  assert.deepEqual(juntarFotos({ fotoPlacaUrl: "p", fotosMotorUrls: ["s", "m1", "m2"], fotosSemMotor: ["s"], miniaturaUrl: "m2" }), ["m2", "m1", "s", "p"]);
  assert.deepEqual(juntarFotos({ fotoPlacaUrl: "p" }), ["p"]);
});

test("miniatura da lista: a que a IA escolheu; senão a primeira foto com o motor; nunca a da placa", () => {
  assert.equal(miniaturaDoMotor({ fotoPlacaUrl: "p" }), null);
  assert.equal(miniaturaDoMotor({ fotoPlacaUrl: "p", fotosMotorUrls: ["", "m1", "m2"] }), "m1");
  assert.equal(miniaturaDoMotor({ fotosMotorUrls: ["m1", "m2"], miniaturaUrl: "m2" }), "m2");
  // A escolhida saiu das fotos: vale a primeira que a IA não marcou como sem motor.
  assert.equal(miniaturaDoMotor({ fotosMotorUrls: ["s", "m3"], miniaturaUrl: "m2", fotosSemMotor: ["s"] }), "m3");
  assert.equal(miniaturaDoMotor({ fotosMotorUrls: ["s"], fotosSemMotor: ["s"] }), null);
  assert.equal(miniaturaDoMotor(null), null);
  const item = paraItemV2({ _id: "x", fotosMotorUrls: ["m"], miniaturaUrl: "m", fotosSemMotor: [], miniaturaEm: new Date() }, false);
  assert.equal(item.miniatura, "m");
  assert.deepEqual([item.miniaturaUrl, item.fotosSemMotor, item.miniaturaEm], [undefined, undefined, undefined]);
});

test("resposta da IA da miniatura: só números das fotos enviadas; capa marcada sem motor não vale", () => {
  assert.deepEqual(lerEscolhaDaMiniatura({ capa: 2, semMotor: [1, "3", 9, 1] }, [1, 2, 3]), { capa: 2, semMotor: [1, 3] });
  assert.deepEqual(lerEscolhaDaMiniatura({ capa: "1", semMotor: [1] }, [1, 2]), { capa: null, semMotor: [1] });
  assert.deepEqual(lerEscolhaDaMiniatura({ capa: 7 }, [1, 2]), { capa: null, semMotor: [] });
  assert.deepEqual(lerEscolhaDaMiniatura(null, [1]), { capa: null, semMotor: [] });
  assert.deepEqual(lerEscolhaDaMiniatura({ capa: 1.5, semMotor: "1" }, [1]), { capa: null, semMotor: [] });
});

test("escapeRegExp neutraliza metacaracteres; operadores Mongo são achados", () => {
  assert.equal(new RegExp(escapeRegExp("(a+)+$")).test("(a+)+$"), true);
  assert.equal(acharOperadorMongo({ uid: { $ne: "x" } }), "uid.$ne");
  assert.equal(acharOperadorMongo({ a: [{ b: { $gt: 1 } }] }) !== null, true);
  assert.equal(acharOperadorMongo({ a: "ok" }), null);
});

test("plano: active vencido e trial vencido deixam de valer; trial local não é premium", () => {
  const agora = new Date("2026-06-01T00:00:00Z");
  const futuro = new Date("2026-07-01T00:00:00Z");
  const passado = new Date("2026-05-01T00:00:00Z");
  assert.equal(calcularEstadoPlano({ status: "active", endDate: futuro, stripeSubscriptionId: "s" }, agora).isPremium, true);
  assert.equal(calcularEstadoPlano({ status: "active", endDate: passado, stripeSubscriptionId: "s" }, agora).isPremium, false);
  const trial = { status: "active", endDate: futuro, trial: { isTrial: true, trialEndDate: futuro } };
  assert.deepEqual(
    [calcularEstadoPlano(trial, agora).isTrial, calcularEstadoPlano(trial, agora).isPremium],
    [true, false]
  );
  const trialVencido = { status: "active", endDate: passado, trial: { isTrial: true, trialEndDate: passado } };
  assert.equal(calcularEstadoPlano(trialVencido, agora).plano, "free");
  assert.equal(calcularEstadoPlano({ status: "canceled", endDate: futuro }, agora).isPremium, true);
});

test("produção: respostas 5xx não vazam error.message", () => {
  const antes = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    let enviado;
    const res = { statusCode: 500, json: (c) => (enviado = c) };
    respostasDeErroSeguras({ method: "GET", originalUrl: "/api/x" }, res, () => {});
    res.json({ success: false, message: "E11000 duplicate key collection: onze.users", error: "stack..." });
    assert.equal(enviado.message, "Erro interno do servidor");
    assert.equal(JSON.stringify(enviado).includes("E11000"), false);
    const res4 = { statusCode: 400, json: (c) => (enviado = c) };
    respostasDeErroSeguras({ method: "GET", originalUrl: "/api/x" }, res4, () => {});
    res4.json({ success: false, message: "Dados inválidos" });
    assert.equal(enviado.message, "Dados inválidos");
  } finally {
    process.env.NODE_ENV = antes;
  }
});

test("PDF: opções do cliente passam por lista branca; só hosts do Google", async () => {
  const o = opcoesSeguras({ args: ["--evil"], path: "/etc/x", format: "Letter", margin: { top: "10px", left: "x;y" } });
  assert.deepEqual(o, { format: "Letter", printBackground: true, margin: { top: "10px" } });
  assert.equal(urlPermitida("https://drive.google.com/uc?export=view&id=1"), true);
  assert.equal(urlPermitida("http://drive.google.com/x"), false);
  assert.equal(urlPermitida("https://169.254.169.254/latest"), false);
  assert.equal(urlPermitida("https://drive.google.com.evil.com/x"), false);
  // arquivo guardado no banco desta API (lido direto, sem rede); outro caminho ou host do mesmo jeito não vale
  assert.equal(urlPermitida(`https://api.onzemotores.com.br/api/v2/midia/arquivo?id=${"c".repeat(32)}`), true);
  assert.equal(urlPermitida(`https://api.onzemotores.com.br/api/v2/outra?id=${"c".repeat(32)}`), false);
  assert.equal(urlPermitida(`https://evil.com/api/v2/midia/arquivo?id=${"c".repeat(32)}`), false);
  assert.equal(urlPermitida("https://api.onzemotores.com.br/api/v2/midia/arquivo?id=curto"), false);
  let recebido;
  definirMotorDeRender(async (html, opcoes) => ((recebido = opcoes), Buffer.from("PDF")));
  const buf = await renderizarHtmlParaPdf("<p>oi</p>", { args: ["--x"], path: "/tmp/a" });
  assert.equal(buf.toString(), "PDF");
  assert.equal("args" in recebido || "path" in recebido, false);
  definirMotorDeRender(null);
});

test("chaves do acervo são estáveis e repetidos ganham sufixo", () => {
  const a = gerarChaves([{ x: 1 }, { x: 2 }, { x: 1 }]);
  const b = gerarChaves([{ x: 1 }, { x: 2 }, { x: 1 }]);
  assert.deepEqual(a, b);
  assert.equal(new Set(a).size, 3);
});

test("armazenamento local (só desenvolvimento): grava, serve pelo ?id=, recusa id estranho e apaga", async () => {
  const os = await import("node:os");
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), "arq-local-"));
  const antes = { a: process.env.ARMAZENAMENTO, p: process.env.ARMAZENAMENTO_PASTA, u: process.env.ARMAZENAMENTO_URL_BASE };
  process.env.ARMAZENAMENTO = "local";
  process.env.ARMAZENAMENTO_PASTA = pasta;
  process.env.ARMAZENAMENTO_URL_BASE = "http://192.168.0.10:4882/";
  const arm = await import("../src/services/armazenamento.service.js");
  try {
    arm.definirProvedorArmazenamento(null);
    const prov = arm.obterProvedorArmazenamento();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const { id } = await prov.enviar({ buffer: png, mime: "image/png", nome: "x.png" });
    assert.match(id, arm.ID_LOCAL);
    assert.equal(arm.urlDoArquivo(id), `http://192.168.0.10:4882/api/arquivos-locais?id=${id}`);
    const lido = await arm.lerArquivoLocal(id);
    assert.equal(lido.mime, "image/png");
    assert.deepEqual(lido.buffer, png);
    assert.equal(await arm.lerArquivoLocal("../../etc/passwd"), null);
    assert.equal(await arm.lerArquivoLocal("..%2f" + id), null);
    await prov.apagar(id);
    assert.equal(await arm.lerArquivoLocal(id), null);
  } finally {
    for (const [k, v] of [["ARMAZENAMENTO", antes.a], ["ARMAZENAMENTO_PASTA", antes.p], ["ARMAZENAMENTO_URL_BASE", antes.u]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    arm.definirProvedorArmazenamento(null);
    await fs.rm(pasta, { recursive: true, force: true });
  }
  // fora do modo local o padrão é o banco da API (não mais o Drive)
  assert.equal(arm.urlDoArquivo("abc"), "https://api.onzemotores.com.br/api/v2/midia/arquivo?id=abc");
});

test("Drive em modo local: envio grava em disco; renomear e apagar id do Drive nunca chegam no Drive", async () => {
  // Sem credencial de Drive (test/_suporte/ambiente.js): se alguma função caísse no Drive, ela lançaria erro.
  const os = await import("node:os");
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const pasta = await fs.mkdtemp(path.join(os.tmpdir(), "drive-local-"));
  const antes = { a: process.env.ARMAZENAMENTO, p: process.env.ARMAZENAMENTO_PASTA, u: process.env.ARMAZENAMENTO_URL_BASE };
  process.env.ARMAZENAMENTO = "local";
  process.env.ARMAZENAMENTO_PASTA = pasta;
  process.env.ARMAZENAMENTO_URL_BASE = "http://192.168.0.10:4882/";
  const arm = await import("../src/services/armazenamento.service.js");
  const drive = await import("../src/services/googleDriveService.js");
  const drive2 = await import("../src/services/googleDrive.service.js");
  const idDoDrive = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123";
  try {
    arm.definirProvedorArmazenamento(null);
    const base = "http://192.168.0.10:4882/api/arquivos-locais?id=";

    const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
    const foto = await drive.uploadImageBase64AsPublicFile({ base64Data: jpg.toString("base64"), fileName: "capa.jpg", mimeType: "image/jpeg" });
    assert.match(foto.fileId, arm.ID_LOCAL);
    assert.equal(foto.url, base + foto.fileId);
    assert.deepEqual((await arm.lerArquivoLocal(foto.fileId)).buffer, jpg);

    const pdf = Buffer.from("%PDF-1.4 teste");
    const doc = await drive2.uploadPdfToDrive(pdf.toString("base64"), "termo.pdf");
    assert.match(doc.fileId, /\.pdf$/);
    assert.equal(doc.url, base + doc.fileId);
    assert.equal((await arm.lerArquivoLocal(doc.fileId)).mime, "application/pdf");

    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);
    const miniatura = await drive2.uploadImageToDrive(png.toString("base64"), "mini.png");
    assert.equal((await arm.lerArquivoLocal(miniatura.fileId)).mime, "image/png");

    // Dado copiado de produção aponta para o Drive real: renomear e apagar não fazem nada.
    await drive.renameDriveFile(idDoDrive, "novo-nome.pdf");
    await drive.deleteDriveFile(idDoDrive);
    assert.equal(await drive2.deleteFileFromDrive(idDoDrive), true);

    // Arquivo local de verdade é apagado.
    await drive.deleteDriveFile(foto.fileId);
    assert.equal(await drive2.deleteFileFromDrive(doc.fileId), true);
    assert.equal(await arm.lerArquivoLocal(foto.fileId), null);
    assert.equal(await arm.lerArquivoLocal(doc.fileId), null);
  } finally {
    for (const [k, v] of [["ARMAZENAMENTO", antes.a], ["ARMAZENAMENTO_PASTA", antes.p], ["ARMAZENAMENTO_URL_BASE", antes.u]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    arm.definirProvedorArmazenamento(null);
    await fs.rm(pasta, { recursive: true, force: true });
  }
  // Só com ARMAZENAMENTO=drive as funções falam com o Drive; sem credencial ele recusa (prova de que o teste acima
  // não passou pelo Drive). No padrão (banco), id do Drive é ignorado.
  await drive.renameDriveFile(idDoDrive, "x.pdf");
  process.env.ARMAZENAMENTO = "drive";
  try {
    arm.definirProvedorArmazenamento(null);
    assert.equal(arm.armazenamentoNoDrive(), true);
    await assert.rejects(() => drive.renameDriveFile(idDoDrive, "x.pdf"), /Credenciais do Google Drive ausentes/);
  } finally {
    if (antes.a === undefined) delete process.env.ARMAZENAMENTO;
    else process.env.ARMAZENAMENTO = antes.a;
    arm.definirProvedorArmazenamento(null);
  }
});
test("busca pelas medidas do pacote: o que vira medida e o que continua texto", async () => {
  const { separarMedidas, numeroDaMedida, distanciaDasMedidas, medidasEscritas, textoComMedidas } = await import("../src/utils/buscaMedidas.js");
  const med = (q) => separarMedidas(q).medidas;
  assert.deepEqual([med("90x70").comprimento, med("90x70").diametro], [90, 70]);
  assert.deepEqual([med("Ø70 x 90").comprimento, med("Ø70 x 90").diametro], [90, 70]); // o Ø marca o diâmetro
  assert.equal(med("99,9x75").comprimento, 99.9);
  assert.equal(med("90x70x120").externo, 120);
  assert.equal(separarMedidas("weg 90×70 mm 1 cv").resto, "weg 1 cv");
  for (const q of ["1x24", "2 x 25", "1/2 cv", "motor 90", ""]) assert.equal(med(q), null, q);
  assert.deepEqual(["130mm", "130 mm", "99,9mm", "100mm24", "", null, 0].map(numeroDaMedida), [130, 130, 99.9, 100, null, null, null]);
  const m = med("90x70");
  assert.equal(distanciaDasMedidas({ comprimento: 90, diametro: 70 }, m), 0);
  assert.equal(distanciaDasMedidas({ comprimento: 70, diametro: 90 }, m), 1);
  assert.equal(distanciaDasMedidas({ comprimento: 94, diametro: 70 }, m), null); // fora dos 3%
  assert.equal(distanciaDasMedidas({ comprimento: 70, diametro: 90 }, { ...m, ordemLivre: false }), null);
  assert.equal(medidasEscritas(textoComMedidas("G56H 90 × 70"), m), true);
  assert.equal(medidasEscritas(textoComMedidas("G56H 190x70"), m), false);
});
