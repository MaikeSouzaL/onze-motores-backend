/**
 * Imagens de conteúdo do app 2.0, servidas pela API (o app não leva foto de conteúdo embutida).
 *
 * Fotos ilustrativas por tipo de motor: o acervo não tem foto de cada modelo, então o app mostra a foto do tipo
 * (trifásico, submerso, motobomba...). São fotos de licença livre do Wikimedia Commons, recortadas e reduzidas.
 * GET /api/v2/midia/tipos-motor         → lista com URL e créditos (público)
 * GET /api/v2/midia/tipos-motor/<tipo>.jpg → a imagem (público, cache de 7 dias)
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";

const PASTA_TIPOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../midia/tipos-motor");

/** Troque o número quando trocar alguma foto: muda a URL e o celular baixa de novo. */
export const VERSAO_FOTOS_TIPO = "1";

export const FOTOS_TIPO_MOTOR = [
  { tipo: "trifasico", arquivo: "trifasico.jpg", autor: "Elecwiki", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:4MTH.JPG" },
  { tipo: "monofasico", arquivo: "monofasico.jpg", autor: "Retired electrician", licenca: "CC0", pagina: "https://commons.wikimedia.org/wiki/File:Yauza_209_(motor)_02_factory_tag.jpg" },
  { tipo: "bomba", arquivo: "bomba.jpg", autor: "Killarnee", licenca: "CC BY-SA 4.0", pagina: "https://commons.wikimedia.org/wiki/File:Water_pump_2.jpg" },
  { tipo: "submerso", arquivo: "submerso.jpg", autor: "Mar11", licenca: "CC BY-SA 4.0", pagina: "https://commons.wikimedia.org/wiki/File:Submersible_pump_0.75HP.jpg" },
  { tipo: "ventilador", arquivo: "ventilador.jpg", autor: "Tha-uzhavan", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:Fan-exhaust-Tamil_Nadu.JPG" },
  { tipo: "gerador", arquivo: "gerador.jpg", autor: "Bsakarya", licenca: "CC BY-SA 3.0", pagina: "https://commons.wikimedia.org/wiki/File:Alternator1.jpg" },
];

/** GET /api/v2/midia/tipos-motor */
export function listarFotosTipo(_req, res) {
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.json({
    success: true,
    data: {
      versao: VERSAO_FOTOS_TIPO,
      fotos: FOTOS_TIPO_MOTOR.map(({ arquivo, ...resto }) => ({ ...resto, url: `/api/v2/midia/tipos-motor/${arquivo}?v=${VERSAO_FOTOS_TIPO}` })),
    },
  });
}

/** Arquivos da pasta midia/tipos-motor: só os listados acima, sem índice nem arquivos ocultos. */
export const arquivosFotosTipo = express.static(PASTA_TIPOS, {
  index: false,
  dotfiles: "deny",
  fallthrough: true,
  maxAge: "7d",
  setHeaders: (res) => res.setHeader("Cross-Origin-Resource-Policy", "cross-origin"),
});
