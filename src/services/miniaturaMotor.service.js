/**
 * A IA escolhe a miniatura de cada motor (pedido do dono em 09/12/2026): a foto que mostra o motor em si, nunca o selo.
 * Roda em segundo plano, um motor por vez, depois de criar um motor com fotos, de mudar as fotos ou de cadastrar por
 * vídeo. Nunca trava o cadastro: sem a IA ligada, com erro ou antes de ela olhar, a lista usa a primeira foto do motor
 * (nunca a da placa). A fila fica na memória: se o servidor reiniciar, scripts/escolherMiniaturas.js recupera.
 */
import Motor from '../models/Motor.js';
import { escolherFotoDoMotor, videoIaLigada } from './leituraVideo.service.js';
import { baixarSeguro } from './pdfRender.service.js';
import { MAX_FOTOS_PARA_MINIATURA, lerEscolhaDaMiniatura } from '../utils/miniaturaMotor.js';

const MAX_BYTES_POR_FOTO = 6 * 1024 * 1024;
const TIPOS_DE_IMAGEM = /^image\/(jpeg|png|webp)$/;

/** As fotos do motor, sem vazias e sem repetidas, na ordem. */
function fotosDoMotor(m) {
  return [...new Set((Array.isArray(m?.fotosMotorUrls) ? m.fotosMotorUrls : []).filter((u) => typeof u === 'string' && u.trim()))];
}

/**
 * Mostra as fotos do motor à IA e grava a escolha. Devolve a URL escolhida, null quando nenhuma mostra o motor, ou
 * undefined quando não decidiu (IA desligada, motor sem fotos, fotos que não abrem ou que mudaram enquanto a IA olhava,
 * ou resposta sem capa e sem foto marcada: aí fica o que já estava).
 * Lança o erro da IA.
 */
export async function escolherMiniatura(id) {
  if (!videoIaLigada()) return undefined;
  const m = await Motor.findById(id).select('fotosMotorUrls').lean();
  const fotos = fotosDoMotor(m);
  if (!fotos.length) return undefined;
  const imagens = [];
  for (const url of fotos.slice(0, MAX_FOTOS_PARA_MINIATURA)) {
    try {
      const r = await baixarSeguro(url, { maxBytes: MAX_BYTES_POR_FOTO, timeout: 20_000 });
      const mime = String(r.headers?.['content-type'] || 'image/jpeg')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (TIPOS_DE_IMAGEM.test(mime)) imagens.push({ numero: imagens.length + 1, url, mime, base64: Buffer.from(r.data).toString('base64') });
    } catch {
      // Foto que não abre (apagada, fora dos endereços permitidos, grande demais) fica de fora.
    }
  }
  if (!imagens.length) return undefined;
  const { obj } = await escolherFotoDoMotor({ imagens });
  const { capa, semMotor } = lerEscolhaDaMiniatura(
    obj,
    imagens.map((i) => i.numero),
  );
  if (capa === null && !semMotor.length) return undefined;
  const url = capa === null ? null : imagens.find((i) => i.numero === capa).url;
  const $set = { fotosSemMotor: imagens.filter((i) => semMotor.includes(i.numero)).map((i) => i.url), miniaturaEm: new Date() };
  if (url) $set.miniaturaUrl = url;
  // Só grava se as fotos não mudaram enquanto a IA olhava, e sem mexer na data de alteração (a lista ordena por ela).
  const r = await Motor.updateOne({ _id: id, fotosMotorUrls: m.fotosMotorUrls }, { $set, ...(url ? {} : { $unset: { miniaturaUrl: '' } }) }, { timestamps: false });
  return r.matchedCount ? url : undefined;
}

const fila = new Set();
let rodando = null;

function iniciar() {
  if (rodando || !fila.size) return;
  rodando = (async () => {
    while (fila.size) {
      const id = fila.values().next().value;
      fila.delete(id);
      try {
        await escolherMiniatura(id);
      } catch (e) {
        console.warn(`[miniatura] não deu para escolher a miniatura do motor ${id}: ${e?.codigo || e?.message || e}`);
      }
    }
  })().finally(() => {
    rodando = null;
    iniciar();
  });
}

/** Põe o motor na fila da escolha da miniatura (em segundo plano, um por vez). Sem a IA ligada, não faz nada. */
export function pedirMiniatura(id) {
  if (!id || !videoIaLigada()) return;
  fila.add(String(id));
  iniciar();
}

/** Testes e scripts: espera a fila esvaziar. */
export async function esperarMiniaturas() {
  while (rodando) await rodando;
}
