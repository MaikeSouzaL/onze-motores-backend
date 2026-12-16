/**
 * Treino do modelo de motores numa linha de execução separada: a API continua respondendo enquanto ele roda.
 * Recebe as fichas do acervo (como estão no banco) e os motores dos usuários; devolve o modelo e as medidas.
 */
import { parentPort, workerData } from "node:worker_threads";
import { montarExemplos, registroDoBanco } from "./exemplos.js";
import { treinarTudo } from "./treinar.js";

const t0 = Date.now();
const { acervo = [], motores = [] } = workerData || {};
const { exemplos, conta } = montarExemplos(acervo.map(registroDoBanco), motores);
parentPort.postMessage({ andamento: `${exemplos.length} motores aproveitados (${conta.acervo} do acervo, ${conta.usuario} dos usuários)` });
const r = treinarTudo(exemplos, { aoAvancar: (t) => parentPort.postMessage({ andamento: t }) });
parentPort.postMessage({ pronto: { modelo: r.modelo, metricas: r.metricas, conta: { ...conta, total: exemplos.length }, duracaoMs: Date.now() - t0 } });
