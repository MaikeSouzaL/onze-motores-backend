/**
 * Ambiente do teste do controle de acesso do painel: o mesmo de ambiente.js, num banco só dele,
 * com um dono inventado no lugar do PAINEL_DONO_EMAIL e os pedidos de acesso ligados (o teste "pedidos desligados"
 * desliga só dentro dele).
 */
import "./ambiente.js";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/onze-motores-test-painel-acesso";
process.env.PAINEL_DONO_EMAIL = "Dono@T.com";
process.env.PAINEL_PEDIDOS_DE_ACESSO = "1";
