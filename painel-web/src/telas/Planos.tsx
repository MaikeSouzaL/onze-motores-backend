/**
 * Planos e limites (ADM-02 e ADM-02b do app): preços, meio de cobrança (Google Play ou Stripe), Google Play, limite do
 * plano gratuito, teste grátis, motores de outras contas e a oferta para quem não assina, com o que muda e quem é
 * afetado antes de salvar. O preço salvo vai sozinho para a Google Play (o servidor troca lá); no Stripe ele vale
 * direto em cada pagamento novo.
 */
import * as React from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { lerConfig, salvarConfig, listarUsuarios, lerPlay, enviarPrecosPlay, lerMe, lerStripe, atualizarAvisoStripe } from '@/lib/api';
import { dataBR, dinheiro, lerFimDoDiaBR, lerNumero, mascararDataBR, mensagemDeErro, numeroParaCampo, plural, quando, situacaoDoUsuario, type UsuarioLista } from '@/lib/util';
import { useMudancasNaoSalvas, useRoteador } from '@/roteador';
import { Botao } from '@/components/ui/botao';
import { Bloco, Cartao, CartaoCorpo, CartaoTopo } from '@/components/ui/cartao';
import { Campo, RotuloGrupo, soDigitos } from '@/components/ui/campo';
import { Aviso, Dados, Esqueleto, FalhaAoCarregar, Secao } from '@/components/ui/diversos';
import { LinhaInterruptor } from '@/components/ui/interruptor';
import { Segmentado } from '@/components/ui/segmentado';
import { ItemLista, ListaSimples } from '@/components/ui/tabela';
import { BarraSalvar, Cabecalho, Coluna, Grade } from '@/components/pagina';
import { Mudancas } from '@/components/mudancas';
import { abrirDialogo, avisar, confirmar } from '@/components/dialogos';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Config = any;
type Play = any;
type Stripe = any;
type Meio = 'google_play' | 'stripe';

const OFERTA_VAZIA = { enabled: false, title: '', text: '', endsAt: null, everyDays: 0 };
const PROMO_VAZIA = { enabled: false, monthly: null, annual: null, endsAt: null };
const TITULO_MAX = 60;
const TEXTO_MAX = 200;
const PLANOS = ['monthly', 'annual'] as const;
const NOMES: Record<string, string> = { monthly: 'Mensal', annual: 'Anual' };
const NAO_CONFIGURADO = 'GOOGLE_PLAY_NAO_CONFIGURADO';

type Form = ReturnType<typeof doConfig>;

function doConfig(c: Config) {
  const o = c.offer ?? OFERTA_VAZIA;
  const p = c.promotion ?? PROMO_VAZIA;
  const dias = Math.round(Number(o.everyDays)) || 0;
  return {
    promoLigada: !!p.enabled,
    promoMensal: numeroParaCampo(p.monthly),
    promoAnual: numeroParaCampo(p.annual),
    promoAte: p.endsAt ? dataBR(p.endsAt) : '',
    mensal: numeroParaCampo(c.pricing.monthly),
    anual: numeroParaCampo(c.pricing.annual),
    limite: String(c.freeTier.maxMotors),
    catalogoGratis: c.freeTier.canOnlySeeOwnMotors === false,
    catalogoPago: c.paidTier?.canOnlySeeOwnMotors === false,
    testeLigado: !!c.freeTrial.enabled,
    testeDias: String(c.freeTrial.days),
    ofertaLigada: !!o.enabled,
    ofertaTitulo: (o.title ?? '') as string,
    ofertaTexto: (o.text ?? '') as string,
    ofertaAte: o.endsAt ? dataBR(o.endsAt) : '',
    frequencia: (dias >= 1 ? 'dias' : 'sempre') as 'dias' | 'sempre',
    ofertaDias: dias >= 1 ? String(dias) : '3',
    meio: (c.billing?.method === 'stripe' ? 'stripe' : 'google_play') as Meio,
    pix: c.billing?.stripePix === true,
  };
}

const NOME_MEIO: Record<Meio, string> = { google_play: 'Google Play', stripe: 'Stripe' };
const nomeDoMeio = (meio: Meio, pix: boolean) => (meio === 'stripe' ? (pix ? 'Stripe (cartão e Pix)' : 'Stripe (só cartão)') : NOME_MEIO.google_play);

const textoFrequencia = (dias: number) => (dias >= 1 ? `A cada ${plural(dias, 'dia', 'dias')}` : 'Sempre que abrir o app');

function textoAnual(mensal: number, anual: number) {
  const porMes = anual / 12;
  const base = `Equivale a ${dinheiro(porMes)} por mês`;
  const dif = Math.round((1 - porMes / mensal) * 100);
  if (dif > 0) return `${base}, ${dif} % a menos que o mensal.`;
  if (dif < 0) return `${base}: sai mais caro que pagar o mensal.`;
  return `${base}, o mesmo que o mensal.`;
}

function economiaAnual(mensal: number, anual: number) {
  if (!(mensal > 0) || !(anual > 0)) return null;
  const pct = Math.round((1 - anual / (mensal * 12)) * 100);
  return pct > 0 ? pct : null;
}

/* ---------- Promoção (06/12/2026): preço menor por plano, só com a cobrança pelo Stripe ---------- */

const temMaisDe2Casas = (v: number) => Math.abs(Math.round(v * 100) - v * 100) > 1e-6;
const menorQue = (a: number, b: number) => Math.round(a * 100) < Math.round(b * 100);
const textoPromo = (v: number | null | undefined) => (v != null && v > 0 ? dinheiro(v) : 'Sem promoção');

/** "De R$ 288,00 por R$ 111,00 (61 % a menos)". */
function textoDePor(normal: number | null, promo: number | null) {
  if (!(normal && normal > 0) || !(promo && promo > 0) || !menorQue(promo, normal)) return undefined;
  const pct = Math.round((1 - promo / normal) * 100);
  return `De ${dinheiro(normal)} por ${dinheiro(promo)} (${pct} % a menos).`;
}

/** Preço da promoção que o app mostraria agora para o plano, ou null. */
function promoValendo(r: Form, c: { promoMensal: number | null; promoAnual: number | null; promoAte: Date | null | 'invalida' }, plano: 'monthly' | 'annual', normal: number) {
  if (!r.promoLigada || r.meio !== 'stripe' || c.promoAte === 'invalida') return null;
  if (c.promoAte && c.promoAte.getTime() < Date.now()) return null;
  const v = plano === 'monthly' ? c.promoMensal : c.promoAnual;
  return v != null && v > 0 && normal > 0 && menorQue(v, normal) ? v : null;
}

/* ---------- Google Play (o mesmo de PrecosNaPlay.tsx do app) ---------- */

const mesmoPreco = (a: number | null | undefined, b: number | null | undefined) => a != null && b != null && Math.round(a * 100) === Math.round(b * 100);

function valorNaPlay(p: any, precoAdmin: number | null) {
  if (!p) return 'Sem resposta';
  if (p.erro) return 'Não foi possível ler';
  if (p.existe === false) return 'Ainda não existe';
  if (p.preco == null) return 'Sem preço no Brasil';
  const partes = [dinheiro(p.preco)];
  if (p.estado && p.estado !== 'ACTIVE') partes.push('inativo');
  if (precoAdmin != null && !mesmoPreco(p.preco, precoAdmin)) partes.push('diferente do preço salvo');
  return partes.join(', ');
}

function textoAoSalvar(e: any) {
  if (e.ok) return 'Planos salvos e preço trocado na Google Play.';
  if (e.emAndamento) return 'Planos salvos. A Google Play está demorando: o resultado aparece em instantes.';
  if (e.codigo === NAO_CONFIGURADO) return 'Planos salvos. O preço vai para a Google Play quando a credencial for configurada no servidor.';
  return 'Planos salvos, mas o preço não foi para a Google Play. Veja o motivo em Na Google Play.';
}

function textoAoEnviar(e: any) {
  if (e.ok) {
    const planos = Object.values(e.planos ?? {}) as any[];
    return planos.length > 0 && planos.every((p) => p?.acao === 'igual') ? 'A Google Play já estava com estes preços.' : 'Preços enviados para a Google Play.';
  }
  if (e.codigo === NAO_CONFIGURADO) return 'O servidor ainda não tem a credencial da Google Play.';
  return 'Algum preço não foi para a Google Play. Veja o motivo no quadro Na Google Play.';
}

function textoDoEnvio(e: any) {
  const q = quando(e.em);
  const em = q.charAt(0).toUpperCase() + q.slice(1);
  if (e.ok) return `${em}: deu certo`;
  if (e.emAndamento) return `${em}: em andamento`;
  return `${em}: não foi`;
}

function motivosDasFalhas(play: Play) {
  const envio = play.ultimoEnvio;
  const porMotivo = new Map<string, Set<string>>();
  for (const p of PLANOS) {
    for (const motivo of [envio && !envio.ok ? envio.planos?.[p]?.erro : undefined, play.naPlay?.[p]?.erro]) {
      if (!motivo) continue;
      const planos = porMotivo.get(motivo) ?? new Set<string>();
      planos.add(p);
      porMotivo.set(motivo, planos);
    }
  }
  const lista = [...porMotivo].map(([motivo, planos]) => (planos.size === PLANOS.length ? motivo : `${NOMES[[...planos][0]]}: ${motivo}`));
  if (lista.length === 0 && envio && !envio.ok && !envio.emAndamento && envio.mensagem) lista.push(envio.mensagem);
  return lista;
}

function calcular(r: Form, config: Config, usuarios: UsuarioLista[], play: Play, stripe: Stripe) {
  const ate = lerFimDoDiaBR(r.ofertaAte);
  const c = {
    mensal: lerNumero(r.mensal),
    anual: lerNumero(r.anual),
    limite: lerNumero(r.limite),
    dias: lerNumero(r.testeDias),
    ofertaAte: ate,
    ofertaCada: r.frequencia === 'sempre' ? 0 : lerNumero(r.ofertaDias),
    promoMensal: lerNumero(r.promoMensal),
    promoAnual: lerNumero(r.promoAnual),
    promoAte: lerFimDoDiaBR(r.promoAte),
  };
  const ofertaNova =
    c.ofertaAte === 'invalida' || c.ofertaCada === null
      ? null
      : { enabled: r.ofertaLigada, title: r.ofertaTitulo.trim(), text: r.ofertaTexto.trim(), endsAt: c.ofertaAte ? c.ofertaAte.toISOString() : null, everyDays: c.ofertaCada };

  const erros: Record<string, string> = {};
  if (c.mensal === null || c.mensal <= 0) erros.mensal = 'Digite um valor maior que zero.';
  if (c.anual === null || c.anual <= 0) erros.anual = 'Digite um valor maior que zero.';
  if (c.limite === null || c.limite < 0 || !Number.isInteger(c.limite)) erros.limite = 'Digite um número inteiro, 0 ou mais.';
  if (r.testeLigado && (c.dias === null || c.dias < 1 || !Number.isInteger(c.dias))) erros.dias = 'Digite os dias de teste (1 ou mais).';
  if (r.ofertaLigada && !r.ofertaTitulo.trim()) erros.ofertaTitulo = 'Escreva o título da oferta, ou desligue a oferta.';
  if (r.ofertaTitulo.trim().length > TITULO_MAX) erros.ofertaTitulo = `Use até ${TITULO_MAX} letras.`;
  if (r.ofertaTexto.trim().length > TEXTO_MAX) erros.ofertaTexto = `Use até ${TEXTO_MAX} letras.`;
  if (c.ofertaAte === 'invalida') erros.ofertaAte = 'Digite a data como dd/mm/aaaa, ou deixe vazio para não ter prazo.';
  else if (r.ofertaLigada && c.ofertaAte && c.ofertaAte.getTime() < Date.now()) erros.ofertaAte = 'Essa data já passou: a oferta não apareceria. Escolha uma data futura ou deixe vazio.';
  if (r.frequencia === 'dias' && (c.ofertaCada === null || c.ofertaCada < 1 || c.ofertaCada > 30 || !Number.isInteger(c.ofertaCada))) erros.ofertaDias = 'Digite de 1 a 30 dias.';
  const temCobranca = !!config.billing;
  const meioAntes: Meio = config.billing?.method === 'stripe' ? 'stripe' : 'google_play';
  if (temCobranca && r.meio === 'stripe' && meioAntes !== 'stripe' && stripe && !stripe.configurado)
    erros.meio = 'O servidor ainda não tem a chave do Stripe. Sem ela ninguém consegue pagar: continue na Google Play até a chave ser colocada.';
  else if (temCobranca && r.meio === 'stripe' && meioAntes !== 'stripe' && stripe?.chavePublica && !stripe.chavePublica.colocada)
    erros.meio =
      'Falta a chave publicável do Stripe (pk_live_) no servidor. Sem ela o app não mostra o pagamento no cartão: rode o script das chaves (passo a passo abaixo) e depois troque para o Stripe.';
  if (temCobranca && r.meio === 'stripe' && r.pix && !(config.billing?.stripePix === true) && stripe?.conta && !stripe.conta.pix)
    erros.pix = 'O Pix ainda não está liberado na conta do Stripe. Ligue o Pix no painel do Stripe (Configurações › Formas de pagamento) e volte aqui.';

  const temPromocao = !!config.promotion;
  for (const [campo, valor, normal] of [
    ['promoMensal', c.promoMensal, c.mensal],
    ['promoAnual', c.promoAnual, c.anual],
  ] as const) {
    const digitado = (campo === 'promoMensal' ? r.promoMensal : r.promoAnual).trim();
    if (!digitado) continue;
    if (valor === null || valor <= 0) erros[campo] = 'Digite um valor maior que zero, ou deixe vazio para não ter promoção neste plano.';
    else if (temMaisDe2Casas(valor)) erros[campo] = 'Use no máximo 2 casas decimais.';
    else if (normal && normal > 0 && !menorQue(valor, normal)) erros[campo] = `Tem de ser menor que o preço normal (${dinheiro(normal)}).`;
  }
  if (r.promoLigada && !r.promoMensal.trim() && !r.promoAnual.trim()) erros.promoAnual = 'Ponha o preço da promoção em pelo menos um plano, ou desligue a promoção.';
  if (c.promoAte === 'invalida') erros.promoAte = 'Digite a data como dd/mm/aaaa, ou deixe vazio para não ter prazo.';
  else if (r.promoLigada && c.promoAte && c.promoAte.getTime() < Date.now()) erros.promoAte = 'Essa data já passou: a promoção não valeria. Escolha uma data futura ou deixe vazio.';
  const promoMensalOk = r.promoMensal.trim() ? c.promoMensal : null;
  const promoAnualOk = r.promoAnual.trim() ? c.promoAnual : null;
  const promocaoNova =
    c.promoAte === 'invalida' ? null : { enabled: r.promoLigada, monthly: promoMensalOk, annual: promoAnualOk, endsAt: c.promoAte ? c.promoAte.toISOString() : null };

  const mudancas: Array<{ rotulo: string; antes: string; depois: string }> = [];
  const afetados: string[] = [];
  if (c.mensal !== null && c.mensal !== config.pricing.monthly) mudancas.push({ rotulo: 'Preço mensal', antes: dinheiro(config.pricing.monthly), depois: dinheiro(c.mensal) });
  if (c.anual !== null && c.anual !== config.pricing.annual) mudancas.push({ rotulo: 'Preço anual', antes: dinheiro(config.pricing.annual), depois: dinheiro(c.anual) });
  if (c.limite !== null && c.limite !== config.freeTier.maxMotors) mudancas.push({ rotulo: 'Motores no plano gratuito', antes: String(config.freeTier.maxMotors), depois: String(c.limite) });
  const antes = doConfig(config);
  const ligado = (v: boolean) => (v ? 'Ligado' : 'Desligado');
  if (r.catalogoGratis !== antes.catalogoGratis) mudancas.push({ rotulo: 'Motores de outras contas (gratuito)', antes: ligado(antes.catalogoGratis), depois: ligado(r.catalogoGratis) });
  if (r.catalogoPago !== antes.catalogoPago) mudancas.push({ rotulo: 'Motores de outras contas (assinantes e teste)', antes: ligado(antes.catalogoPago), depois: ligado(r.catalogoPago) });
  if (r.testeLigado !== !!config.freeTrial.enabled) mudancas.push({ rotulo: 'Teste grátis', antes: ligado(config.freeTrial.enabled), depois: ligado(r.testeLigado) });
  if (r.testeLigado && c.dias !== null && c.dias !== config.freeTrial.days) mudancas.push({ rotulo: 'Dias de teste', antes: String(config.freeTrial.days), depois: String(c.dias) });

  const pixAntes = config.billing?.stripePix === true;
  const mudouMeio = temCobranca && (r.meio !== meioAntes || (r.meio === 'stripe' && r.pix !== pixAntes));
  if (mudouMeio) mudancas.push({ rotulo: 'Meio de cobrança', antes: nomeDoMeio(meioAntes, pixAntes), depois: nomeDoMeio(r.meio, r.pix) });

  const us = usuarios;
  const pagantes = us.filter((u) => situacaoDoUsuario(u) === 'pago').length;
  const gratuitos = us.filter((u) => situacaoDoUsuario(u) === 'gratis').length;
  const mudouPreco = mudancas.some((m) => m.rotulo.startsWith('Preço'));
  if (mudouPreco)
    afetados.push(
      r.meio === 'stripe'
        ? 'No Stripe o preço novo vale para quem pagar dali em diante; quem já assina no cartão continua com o preço de quando assinou. O servidor também leva o preço para a Google Play.'
        : play === null
          ? 'O servidor em uso ainda não leva o preço para a Google Play: troque também na Play Console, porque quem cobra é a Google Play.'
          : 'O servidor troca o preço na Google Play ao salvar. Vale para quem assinar dali em diante; quem já assina continua com o preço de quando assinou.',
    );
  if (mudouMeio && r.meio !== meioAntes) {
    if (r.meio === 'stripe') {
      afetados.push(
        `Quem for assinar passa a pagar numa página segura do Stripe, por cima do app: ${r.pix ? 'cartão (renova sozinho) ou Pix (vale 1 mês ou 1 ano e não renova sozinho)' : 'cartão, que renova sozinho'}.`,
      );
      afetados.push('Quem já assina pela Google Play continua lá até cancelar.');
      afetados.push('Se o app estiver na Play Store, a Google pode tirar da loja um app que cobra a assinatura fora da Google Play.');
    } else {
      afetados.push('Quem for assinar passa a pagar pela Google Play.');
      afetados.push('Quem já assina no cartão pelo Stripe continua sendo cobrado no cartão até cancelar; quem pagou por Pix usa até vencer.');
    }
  } else if (mudouMeio) afetados.push(r.pix ? 'O Pix volta a aparecer na tela de assinar.' : 'O Pix some da tela de assinar; quem já pagou por Pix usa até vencer.');
  if (mudouPreco && pagantes > 0) afetados.push(`${plural(pagantes, 'assinante pagante', 'assinantes pagantes')} hoje.`);
  if (c.limite !== null && c.limite !== config.freeTier.maxMotors) {
    afetados.push(`${plural(gratuitos, 'usuário no plano gratuito', 'usuários no plano gratuito')} passa${gratuitos === 1 ? '' : 'm'} a valer o novo limite.`);
    if (c.limite < config.freeTier.maxMotors) afetados.push('Quem já tem mais motores que o novo limite continua vendo os motores, mas não consegue cadastrar outros.');
  }
  if (r.catalogoGratis !== antes.catalogoGratis)
    afetados.push(
      `${plural(gratuitos, 'usuário no plano gratuito', 'usuários no plano gratuito')} ${r.catalogoGratis ? 'passa' : 'deixa'}${gratuitos === 1 ? '' : 'm'} a ver os motores das outras contas.`,
    );
  if (r.catalogoPago !== antes.catalogoPago)
    afetados.push(`${plural(pagantes, 'assinante', 'assinantes')} e quem está no teste ${r.catalogoPago ? 'passam' : 'deixam'} a ver os motores das outras contas.`);
  if (r.catalogoGratis !== antes.catalogoGratis || r.catalogoPago !== antes.catalogoPago)
    afetados.push('Quem vê o motor de outra conta não edita nem exclui: só quem cadastrou, ou o admin. O nome da conta dona não aparece.');
  if (r.testeLigado !== !!config.freeTrial.enabled || (r.testeLigado && c.dias !== config.freeTrial.days)) afetados.push('A mudança no teste vale para contas novas. Testes em andamento não mudam.');

  if (temPromocao && promocaoNova) {
    const p = config.promotion ?? PROMO_VAZIA;
    const antesAte = p.endsAt ? dataBR(p.endsAt) : 'Sem prazo';
    const depoisAte = promocaoNova.endsAt ? dataBR(promocaoNova.endsAt) : 'Sem prazo';
    const n = mudancas.length;
    if (promocaoNova.enabled !== !!p.enabled) mudancas.push({ rotulo: 'Promoção', antes: p.enabled ? 'Ligada' : 'Desligada', depois: promocaoNova.enabled ? 'Ligada' : 'Desligada' });
    const iguais = (a: number | null | undefined, b: number | null | undefined) => (a == null ? b == null : b != null && Math.round(a * 100) === Math.round(b * 100));
    if (!iguais(promocaoNova.monthly, p.monthly)) mudancas.push({ rotulo: 'Promoção do mensal', antes: textoPromo(p.monthly), depois: textoPromo(promocaoNova.monthly) });
    if (!iguais(promocaoNova.annual, p.annual)) mudancas.push({ rotulo: 'Promoção do anual', antes: textoPromo(p.annual), depois: textoPromo(promocaoNova.annual) });
    if (depoisAte !== antesAte) mudancas.push({ rotulo: 'Promoção vale até', antes: antesAte, depois: depoisAte });
    if (mudancas.length > n) {
      if (promocaoNova.enabled) {
        afetados.push(
          'Quem assinar durante a promoção paga o preço da promoção: no cartão, só na 1ª cobrança (a renovação é pelo preço normal); no Pix, o pagamento daquele período. O app mostra o preço antigo riscado e o preço da promoção.',
        );
        if (r.meio !== 'stripe') afetados.push('A cobrança está pela Google Play: a promoção só aparece e só vale quando o meio de cobrança for o Stripe.');
        afetados.push('Quem já assina não muda nada.');
      } else afetados.push('A promoção some do app e quem assinar paga o preço normal.');
    }
  }

  const temOferta = !!config.offer;
  if (temOferta && ofertaNova) {
    const o = config.offer ?? OFERTA_VAZIA;
    const antesAte = o.endsAt ? dataBR(o.endsAt) : 'Sem prazo';
    const depoisAte = ofertaNova.endsAt ? dataBR(ofertaNova.endsAt) : 'Sem prazo';
    const n = mudancas.length;
    if (ofertaNova.enabled !== !!o.enabled) mudancas.push({ rotulo: 'Oferta escrita', antes: o.enabled ? 'Ligada' : 'Desligada', depois: ofertaNova.enabled ? 'Ligada' : 'Desligada' });
    if (ofertaNova.title !== (o.title ?? '')) mudancas.push({ rotulo: 'Título da oferta', antes: o.title || '(vazio)', depois: ofertaNova.title || '(vazio)' });
    if (ofertaNova.text !== (o.text ?? '')) mudancas.push({ rotulo: 'Texto da oferta', antes: o.text || '(vazio)', depois: ofertaNova.text || '(vazio)' });
    if (depoisAte !== antesAte) mudancas.push({ rotulo: 'Oferta vale até', antes: antesAte, depois: depoisAte });
    const cadaAntes = Math.round(Number(o.everyDays)) || 0;
    if (ofertaNova.everyDays !== cadaAntes) mudancas.push({ rotulo: 'Mostrar a oferta', antes: textoFrequencia(cadaAntes), depois: textoFrequencia(ofertaNova.everyDays) });
    if (mudancas.length > n) {
      const naoPagam = us.filter((u) => !['pago', 'admin', 'cancelada'].includes(situacaoDoUsuario(u))).length;
      afetados.push(`${plural(naoPagam, 'usuário que ainda não assina passa', 'usuários que ainda não assinam passam')} a ver a oferta nova na próxima vez que ela aparecer.`);
      afetados.push(`O texto da oferta não muda o preço cobrado: quem cobra é ${r.meio === 'stripe' ? 'o Stripe' : 'a Google Play'}, com os preços acima.`);
    }
  }
  const sujo = JSON.stringify(r) !== JSON.stringify(doConfig(config));
  return { c, erros, valido: Object.keys(erros).length === 0, mudancas, afetados, ofertaNova, temOferta, temCobranca, promocaoNova, temPromocao, sujo };
}

type Conta = ReturnType<typeof calcular>;

export default function Planos() {
  const { ir } = useRoteador();
  const [config, setConfig] = React.useState<Config | null>(null);
  const [usuarios, setUsuarios] = React.useState<UsuarioLista[]>([]);
  const [r, setR] = React.useState<Form | null>(null);
  const [parcial, setParcial] = React.useState(true);
  const [erro, setErro] = React.useState<string | null>(null);
  const [carregando, setCarregando] = React.useState(true);
  const [salvando, setSalvando] = React.useState(false);
  const [play, setPlay] = React.useState<Play | undefined>(undefined);
  const [erroPlay, setErroPlay] = React.useState<string | null>(null);
  const [enviando, setEnviando] = React.useState(false);
  const [stripe, setStripe] = React.useState<Stripe | undefined>(undefined);
  const [erroStripe, setErroStripe] = React.useState<string | null>(null);
  const releitura = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const carregar = React.useCallback(async () => {
    setCarregando(true);
    setErro(null);
    try {
      const [cfg, us, me] = await Promise.all([lerConfig(), listarUsuarios().catch(() => []), lerMe().catch(() => null)]);
      if (!cfg) throw new Error('O servidor não devolveu as configurações.');
      setConfig(cfg);
      setUsuarios(us);
      setR(doConfig(cfg));
      setParcial(!!me?.recursosPlanoGratis);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setCarregando(false);
    }
  }, []);

  const carregarPlay = React.useCallback(async () => {
    setErroPlay(null);
    try {
      setPlay(await lerPlay());
    } catch (e) {
      setErroPlay(mensagemDeErro(e, 'Não foi possível conferir os preços na Google Play.'));
    }
  }, []);

  const carregarStripe = React.useCallback(async () => {
    setErroStripe(null);
    try {
      setStripe(await lerStripe());
    } catch (e) {
      setErroStripe(mensagemDeErro(e, 'Não foi possível conferir o Stripe no servidor.'));
    }
  }, []);

  React.useEffect(() => {
    carregarPlay();
    carregarStripe();
    carregar();
    return () => {
      if (releitura.current) clearTimeout(releitura.current);
    };
  }, [carregar, carregarPlay, carregarStripe]);

  const k: Conta | null = r && config ? calcular(r, config, usuarios, play, stripe) : null;
  const ref = React.useRef({ k, salvando });
  ref.current = { k, salvando };
  useMudancasNaoSalvas(() => !!ref.current.k?.sujo && !ref.current.salvando);

  async function enviarPlay() {
    setEnviando(true);
    try {
      const resp = await enviarPrecosPlay();
      avisar(textoAoEnviar(resp), { erro: !resp.ok });
      setPlay((p: Play) => (p ? { ...p, ultimoEnvio: resp } : p));
      await carregarPlay();
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar os preços agora. Tente de novo.'), { erro: true });
    } finally {
      setEnviando(false);
    }
  }

  async function salvar(k: Conta) {
    if (!config || !r) return false;
    setSalvando(true);
    try {
      const resp = await salvarConfig({
        pricing: { ...config.pricing, monthly: k.c.mensal, annual: k.c.anual },
        // Servidor novo grava campo a campo: manda só o limite e o catálogo, para não desfazer o que foi escolhido em
        // Funções do plano pago. O antigo troca o bloco inteiro.
        freeTier: parcial ? { maxMotors: k.c.limite, canOnlySeeOwnMotors: !r.catalogoGratis } : { ...config.freeTier, maxMotors: k.c.limite, canOnlySeeOwnMotors: !r.catalogoGratis },
        paidTier: parcial ? { canOnlySeeOwnMotors: !r.catalogoPago } : { ...config.paidTier, canOnlySeeOwnMotors: !r.catalogoPago },
        freeTrial: { enabled: r.testeLigado, days: r.testeLigado ? k.c.dias : config.freeTrial.days },
        ...(k.temOferta && k.ofertaNova ? { offer: k.ofertaNova } : {}),
        ...(k.temCobranca ? { billing: { method: r.meio, stripePix: r.pix } } : {}),
        ...(k.temPromocao && k.promocaoNova ? { promotion: k.promocaoNova } : {}),
      });
      const novo = resp?.data;
      if (!novo) throw new Error('O servidor não confirmou o salvamento.');
      const playSync = resp.playSync ?? null;
      setConfig(novo);
      setR(doConfig(novo));
      if (playSync) setPlay((p: Play) => (p ? { ...p, ultimoEnvio: playSync } : p));
      avisar(playSync ? textoAoSalvar(playSync) : 'Planos e limites salvos.', { erro: !!playSync && !playSync.ok && !playSync.emAndamento && playSync.codigo !== NAO_CONFIGURADO });
      if (playSync) {
        if (playSync.emAndamento) {
          if (releitura.current) clearTimeout(releitura.current);
          releitura.current = setTimeout(carregarPlay, 15000);
        } else carregarPlay();
      }
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.'), { erro: true });
      return false;
    } finally {
      setSalvando(false);
    }
  }

  async function revisar() {
    if (!k || !k.valido || !k.mudancas.length) return;
    await abrirDialogo({
      titulo: 'Confirmar mudanças',
      largo: true,
      corpo: <Mudancas itens={k.mudancas.map((m) => ({ titulo: m.rotulo, antes: m.antes, depois: m.depois }))} afetados={k.afetados} />,
      botoes: [
        { texto: 'Voltar e revisar', valor: null },
        { texto: 'Salvar mudanças', valor: 'salvar', tipo: 'primario' },
      ],
      aoConfirmar: () => salvar(k),
    });
  }

  const mudarR = (p: Partial<Form>) => setR((s) => (s ? { ...s, ...p } : s));

  const topo = (
    <Cabecalho
      titulo="Planos e limites"
      texto="Preços, por onde o app cobra, o que o plano gratuito tem, teste grátis e a oferta para quem ainda não assina. Antes de salvar você vê o que muda e quem é afetado. Os limites valem no servidor."
      acoes={
        <Botao
          icone={<RefreshCw />}
          carregando={carregando && !!r}
          onClick={async () => {
            if (k?.sujo && !(await confirmar({ titulo: 'Descartar as mudanças?', texto: 'Atualizar lê de novo o que está salvo no servidor.', ok: 'Descartar', perigo: true }))) return;
            carregar();
            carregarPlay();
            carregarStripe();
          }}
        >
          Atualizar
        </Botao>
      }
    />
  );
  if (!r || !config || !k)
    return (
      <>
        {topo}
        {erro ? <FalhaAoCarregar mensagem={erro} tentar={carregar} /> : <Esqueleto linhas={10} />}
      </>
    );
  const { erros, c } = k;

  return (
    <div className="animate-subir">
      {topo}
      <Grade>
        <Coluna>
          <Bloco titulo="Preços">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="mensal" rotulo="Plano mensal" antes="R$" modo="decimal" valor={r.mensal} erro={erros.mensal} aoDigitar={(v) => mudarR({ mensal: v })} />
              <Campo
                id="anual"
                rotulo="Plano anual"
                antes="R$"
                modo="decimal"
                valor={r.anual}
                erro={erros.anual}
                ajuda={c.mensal && c.anual ? textoAnual(c.mensal, c.anual) : undefined}
                aoDigitar={(v) => mudarR({ anual: v })}
              />
            </div>
          </Bloco>
          {k.temPromocao ? (
            <Cartao>
              <CartaoTopo titulo="Promoção" />
              <LinhaInterruptor
                id="promo"
                titulo="Ligar a promoção"
                texto="O app mostra o preço antigo riscado e o preço da promoção"
                ligado={r.promoLigada}
                aoMudar={(v) => mudarR({ promoLigada: v })}
              />
              {r.promoLigada ? (
                <CartaoCorpo className="grid animate-subir gap-4 border-t border-borda">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Campo
                      id="promoMensal"
                      rotulo="Promoção do mensal"
                      antes="R$"
                      modo="decimal"
                      valor={r.promoMensal}
                      placeholder="Sem promoção"
                      erro={erros.promoMensal}
                      ajuda={textoDePor(c.mensal, c.promoMensal) ?? 'Vazio: o mensal fica pelo preço normal.'}
                      aoDigitar={(v) => mudarR({ promoMensal: v })}
                    />
                    <Campo
                      id="promoAnual"
                      rotulo="Promoção do anual"
                      antes="R$"
                      modo="decimal"
                      valor={r.promoAnual}
                      placeholder="Sem promoção"
                      erro={erros.promoAnual}
                      ajuda={textoDePor(c.anual, c.promoAnual) ?? 'Vazio: o anual fica pelo preço normal.'}
                      aoDigitar={(v) => mudarR({ promoAnual: v })}
                    />
                  </div>
                  <div className="max-w-[320px]">
                    <Campo
                      id="promoAte"
                      rotulo="Vale até"
                      modo="numeric"
                      filtro={mascararDataBR}
                      valor={r.promoAte}
                      placeholder="dd/mm/aaaa"
                      erro={erros.promoAte}
                      ajuda="Opcional. Depois dessa data volta o preço normal sozinho."
                      aoDigitar={(v) => mudarR({ promoAte: v })}
                    />
                  </div>
                </CartaoCorpo>
              ) : null}
              <p className="m-0 border-t border-borda px-5 py-3.5 text-[13px] leading-5 text-mudo">
                {r.meio === 'stripe'
                  ? 'Vale na cobrança pelo Stripe. No cartão, só a 1ª cobrança sai pelo preço da promoção e a renovação é pelo preço normal. No Pix, vale o pagamento feito durante a promoção.'
                  : 'A cobrança está pela Google Play, que cobra o preço da loja: a promoção só aparece no app e só vale quando o meio de cobrança for o Stripe.'}
              </p>
            </Cartao>
          ) : null}
          <Cartao>
            <CartaoTopo titulo="Plano gratuito" />
            <CartaoCorpo>
              <Campo
                id="limite"
                rotulo="Motores cadastrados"
                unidade="motores"
                modo="numeric"
                filtro={soDigitos(6)}
                valor={r.limite}
                erro={erros.limite}
                ajuda="Quantidade máxima de motores próprios."
                aoDigitar={(v) => mudarR({ limite: v })}
              />
            </CartaoCorpo>
            <div className="border-t border-borda">
              <ListaSimples>
                <ItemLista aoAbrir={() => ir('funcoes')}>
                  <div className="text-texto">Funções do plano pago</div>
                  <div className="text-[13px] text-mudo">O que é pago e os acessos por dia de quem não paga</div>
                </ItemLista>
              </ListaSimples>
            </div>
          </Cartao>
          <Cartao>
            <CartaoTopo titulo="Teste grátis" />
            <LinhaInterruptor id="teste" titulo="Oferecer teste grátis" texto="Para contas novas" ligado={r.testeLigado} aoMudar={(v) => mudarR({ testeLigado: v })} />
            {r.testeLigado ? (
              <div className="max-w-[320px] animate-subir px-5 pb-4">
                <Campo id="testeDias" rotulo="Dias de teste" unidade="dias" modo="numeric" filtro={soDigitos(3)} valor={r.testeDias} erro={erros.dias} aoDigitar={(v) => mudarR({ testeDias: v })} />
              </div>
            ) : null}
          </Cartao>
          <Cartao>
            <CartaoTopo titulo="Motores de outras contas" />
            <LinhaInterruptor id="catGratis" titulo="Plano gratuito" texto="Vê os motores cadastrados por todas as contas" ligado={r.catalogoGratis} aoMudar={(v) => mudarR({ catalogoGratis: v })} />
            <div className="border-t border-borda">
              <LinhaInterruptor
                id="catPago"
                titulo="Assinantes e teste grátis"
                texto="Vê os motores cadastrados por todas as contas"
                ligado={r.catalogoPago}
                aoMudar={(v) => mudarR({ catalogoPago: v })}
              />
            </div>
          </Cartao>
        </Coluna>
        <div className="grid min-w-0 content-start gap-4">
          {k.temCobranca ? (
            <BlocoCobranca r={r} erro={erros.meio} erroPix={erros.pix} stripe={stripe} erroStripe={erroStripe} tentar={carregarStripe} aoAtualizarStripe={setStripe} mudar={mudarR} />
          ) : null}
          <BlocoPlay config={config} play={play} erroPlay={erroPlay} enviando={enviando} enviar={enviarPlay} tentar={carregarPlay} />
        </div>
      </Grade>

      <Secao titulo="Oferta para quem não assina" />
      {k.temOferta ? (
        <Grade>
          <Cartao>
            <CartaoCorpo className="grid gap-3">
              <p className="m-0 text-sm leading-6 text-texto2">
                Quem ainda não paga (teste, gratuito, vencido ou em atraso) vê a tela de assinar. Sem oferta escrita, ela mostra um texto conforme a situação da conta, como “Faltam 3 dias de teste
                grátis”.
              </p>
              <RotuloGrupo>Mostrar a tela</RotuloGrupo>
              <Segmentado
                rotulo="Mostrar a tela"
                opcoes={[
                  { valor: 'sempre', texto: 'Sempre que abrir' },
                  { valor: 'dias', texto: 'A cada alguns dias' },
                ]}
                valor={r.frequencia}
                aoMudar={(v) => mudarR({ frequencia: v })}
              />
              {r.frequencia === 'sempre' ? (
                <p className="m-0 text-[13px] leading-5 text-mudo">Aparece toda vez que a pessoa abre o app, com pelo menos 4 horas entre uma vez e outra, para não voltar ao trocar de app.</p>
              ) : (
                <div className="max-w-[320px]">
                  <Campo
                    id="ofertaDias"
                    rotulo="A cada"
                    unidade="dias"
                    modo="numeric"
                    filtro={soDigitos(2)}
                    valor={r.ofertaDias}
                    erro={erros.ofertaDias}
                    ajuda="De 1 a 30 dias."
                    aoDigitar={(v) => mudarR({ ofertaDias: v })}
                  />
                </div>
              )}
            </CartaoCorpo>
            <div className="border-t border-borda">
              <LinhaInterruptor
                id="ofertaLigada"
                titulo="Usar uma oferta escrita"
                texto="Seu título e texto no lugar do texto padrão"
                ligado={r.ofertaLigada}
                aoMudar={(v) => mudarR({ ofertaLigada: v })}
              />
            </div>
            {r.ofertaLigada ? (
              <CartaoCorpo className="grid animate-subir gap-4 border-t border-borda">
                <Campo
                  id="ofertaTitulo"
                  rotulo="Título"
                  max={TITULO_MAX}
                  valor={r.ofertaTitulo}
                  placeholder="Ex.: Anual com 20 % de desconto"
                  erro={erros.ofertaTitulo}
                  ajuda={`${r.ofertaTitulo.length} de ${TITULO_MAX} letras`}
                  ortografia
                  aoDigitar={(v) => mudarR({ ofertaTitulo: v })}
                />
                <Campo
                  id="ofertaTexto"
                  rotulo="Texto"
                  max={TEXTO_MAX}
                  linhas={3}
                  ortografia
                  valor={r.ofertaTexto}
                  placeholder="Ex.: Só até o fim do mês. Assine o anual e pague menos por mês."
                  erro={erros.ofertaTexto}
                  ajuda={`${r.ofertaTexto.length} de ${TEXTO_MAX} letras`}
                  aoDigitar={(v) => mudarR({ ofertaTexto: v })}
                />
                <div className="max-w-[320px]">
                  <Campo
                    id="ofertaAte"
                    rotulo="Vale até"
                    modo="numeric"
                    filtro={mascararDataBR}
                    valor={r.ofertaAte}
                    placeholder="dd/mm/aaaa"
                    erro={erros.ofertaAte}
                    ajuda="Opcional. Depois dessa data volta o texto padrão."
                    aoDigitar={(v) => mudarR({ ofertaAte: v })}
                  />
                </div>
              </CartaoCorpo>
            ) : null}
            <p className="m-0 border-t border-borda px-5 py-3.5 text-[13px] leading-5 text-mudo">
              O texto da oferta não muda o preço cobrado. Para dar desconto de verdade, baixe o preço acima:{' '}
              {r.meio === 'stripe' ? 'ele vale no próximo pagamento pelo Stripe.' : 'o servidor leva o preço novo para a Google Play.'}
            </p>
          </Cartao>
          <Bloco titulo="Prévia" sub="Como aparece no celular">
            <Previa r={r} k={k} config={config} />
          </Bloco>
        </Grade>
      ) : (
        <Aviso>
          O servidor em uso ainda não tem a oferta. Quem não assina vê a tela de assinar sempre que abre o app, com o texto padrão. Para escrever a sua oferta, publique a versão nova do servidor.
        </Aviso>
      )}

      {k.sujo || k.mudancas.length ? (
        <BarraSalvar
          erro={!k.valido}
          texto={!k.valido ? 'Há campos para corrigir.' : k.mudancas.length ? `${plural(k.mudancas.length, 'mudança', 'mudanças')} para salvar.` : 'Nada muda no que vale hoje.'}
        >
          <Botao tipo="texto" disabled={salvando} onClick={() => setR(doConfig(config))}>
            Descartar
          </Botao>
          <Botao tipo="primario" disabled={!k.valido || k.mudancas.length === 0} carregando={salvando} onClick={revisar}>
            Revisar e salvar
          </Botao>
        </BarraSalvar>
      ) : null}
    </div>
  );
}

/** O aviso de pagamentos (webhook) está certo na conta do Stripe? null: não deu para conferir (servidor antigo ou sem chave). */
function avisoCerto(st: Stripe): boolean | null {
  const a = st?.aviso;
  if (!a) return st?.configurado ? !!st.avisos : null;
  return !!(a.existe && a.ligado && (!a.faltam || a.faltam.length === 0));
}

function textoDoAviso(st: Stripe): string {
  const a = st.aviso;
  if (!a) return st.avisos ? 'Ligados' : 'Faltam ligar';
  if (!a.existe) return 'Faltam ligar';
  if (!a.ligado) return 'Desligados no Stripe';
  if (a.faltam?.length) return `Falta${a.faltam.length > 1 ? 'm' : ''} ${a.faltam.length} tipo${a.faltam.length > 1 ? 's' : ''} de aviso`;
  return 'Ligados';
}

function linhasDoStripe(st: Stripe): Array<[string, string]> {
  const pk = st.chavePublica;
  const linhas: Array<[string, string]> = [['Chave secreta', !st.configurado ? 'Falta colocar' : st.modo === 'real' ? 'Real (cobra de verdade)' : 'Teste (ninguém é cobrado)']];
  if (pk) linhas.push(['Chave publicável', pk.colocada ? `${pk.modo === 'real' ? 'Real' : 'Teste'}, termina em ${pk.final}` : 'Falta colocar']);
  linhas.push(['Avisos do Stripe', textoDoAviso(st)]);
  if (pk) linhas.push(['Cartão dentro do app', st.configurado && pk.colocada ? 'Pronto' : 'Falta a chave publicável']);
  const c = st.conta;
  if (c) {
    if (c.nome) linhas.push(['Conta', c.nome]);
    linhas.push(['Cobrar no cartão', c.cobra && c.cartao ? 'Liberado' : 'Bloqueado']);
    linhas.push(['Pix', c.pix ? 'Liberado' : 'Não ligado na conta']);
    linhas.push(['Repasse ao banco', c.repassa ? 'Liberado' : 'Parado']);
  }
  return linhas;
}

const COMANDO_STRIPE = 'bash /var/www/backend/scripts/ligar-stripe.sh';

/**
 * As chaves do Stripe ficam só no .env do servidor (pedido do dono em 06/12/2026: "nada no banco, o mais seguro
 * possível"): o painel não recebe nem mostra chave nenhuma. Aqui só o passo a passo do script que o dono roda no
 * terminal do servidor (dá para abrir pelo celular, no painel da Hostinger).
 */
function ComoColocarChaves({ stripe }: { stripe: Stripe }) {
  const faltaPublica = !!stripe.chavePublica && !stripe.chavePublica.colocada;
  const precisa = !stripe.configurado || stripe.modo !== 'real' || faltaPublica;
  const [aberto, setAberto] = React.useState(precisa);
  React.useEffect(() => {
    if (precisa) setAberto(true);
  }, [precisa]);
  if (!aberto)
    return (
      <CartaoCorpo className="border-t border-borda">
        <Botao tipo="texto" onClick={() => setAberto(true)}>
          Como trocar as chaves do Stripe
        </Botao>
      </CartaoCorpo>
    );
  return (
    <CartaoCorpo className="grid gap-3 border-t border-borda">
      <p className="m-0 text-[13px] leading-5 text-texto2">Por segurança, as chaves do Stripe ficam só no arquivo .env do servidor: nunca no banco nem no painel. Para colocar ou trocar:</p>
      <ol className="m-0 grid gap-1 pl-5 text-[13px] leading-5 text-texto2">
        <li>No site do Stripe, abra Desenvolvedores › Chaves de API. Deixe à mão a chave publicável (pk_live_) e a chave secreta (sk_live_).</li>
        <li>No painel da Hostinger, abra a VPS e o Terminal do navegador.</li>
        <li>Rode o comando abaixo e cole as duas chaves quando ele pedir. Elas não aparecem na tela.</li>
      </ol>
      <code className="block break-all rounded-md border border-borda bg-fundo px-3 py-2 font-mono text-[13px] text-texto">{COMANDO_STRIPE}</code>
      <p className="m-0 text-[13px] leading-5 text-mudo">
        O script confere as chaves no Stripe, cria o aviso de pagamentos, grava tudo no .env e reinicia o servidor. Depois, volte aqui e atualize a página.
      </p>
      {!precisa ? (
        <div>
          <Botao tipo="texto" onClick={() => setAberto(false)}>
            Fechar
          </Botao>
        </div>
      ) : null}
    </CartaoCorpo>
  );
}

/** Põe no aviso de pagamentos que já existe no Stripe os eventos novos (Pix e cartão dentro do app). Nenhuma chave muda. */
function AtualizarAviso({ stripe, aoAtualizar }: { stripe: Stripe; aoAtualizar: (s: Stripe) => void }) {
  const [atualizando, setAtualizando] = React.useState(false);
  const [erro, setErro] = React.useState<string | null>(null);
  const existe = !stripe.aviso || stripe.aviso.existe;
  async function atualizar() {
    setAtualizando(true);
    setErro(null);
    try {
      const s = await atualizarAvisoStripe();
      aoAtualizar(s);
      avisar('Aviso de pagamentos atualizado no Stripe.');
    } catch (e) {
      setErro(mensagemDeErro(e, 'Não foi possível atualizar o aviso agora. Tente de novo.'));
    } finally {
      setAtualizando(false);
    }
  }
  if (!existe)
    return (
      <CartaoCorpo className="border-t border-borda">
        <Aviso tipo="alerta">
          O Stripe ainda não avisa este servidor quando um pagamento cai. Sem o aviso, renovação, cancelamento e Pix pago com o app fechado não chegam. Rode o comando {COMANDO_STRIPE} no terminal do
          servidor: ele cria o aviso para {stripe.enderecoAvisos}.
        </Aviso>
      </CartaoCorpo>
    );
  return (
    <CartaoCorpo className="grid gap-3 border-t border-borda">
      <Aviso tipo="alerta">O aviso de pagamentos do Stripe não está completo: falta avisar do Pix e do cartão pagos dentro do app. O servidor completa o aviso sem mexer nas chaves.</Aviso>
      {erro ? <Aviso tipo="erro">{erro}</Aviso> : null}
      <div>
        <Botao icone={<RefreshCw />} carregando={atualizando} onClick={atualizar}>
          Completar o aviso de pagamentos
        </Botao>
      </div>
    </CartaoCorpo>
  );
}

/** Por onde o app cobra: Google Play ou Stripe (cartão e, se ligado, Pix). */
function BlocoCobranca({
  r,
  erro,
  erroPix,
  stripe,
  erroStripe,
  tentar,
  aoAtualizarStripe,
  mudar,
}: {
  r: Form;
  erro?: string;
  erroPix?: string;
  stripe: Stripe;
  erroStripe: string | null;
  tentar: () => void;
  aoAtualizarStripe: (s: Stripe) => void;
  mudar: (p: Partial<Form>) => void;
}) {
  return (
    <Cartao>
      <CartaoTopo titulo="Meio de cobrança" sub="Por onde o app cobra a assinatura" />
      <CartaoCorpo className="grid gap-3">
        <Segmentado
          rotulo="Meio de cobrança"
          opcoes={[
            { valor: 'google_play', texto: 'Google Play' },
            { valor: 'stripe', texto: 'Stripe' },
          ]}
          valor={r.meio}
          aoMudar={(v) => mudar({ meio: v as Meio })}
        />
        <p className="m-0 text-[13px] leading-5 text-mudo">
          {r.meio === 'stripe'
            ? 'A pessoa paga dentro do próprio app: no cartão (renova sozinho) ou no Pix, com QR Code e código copia e cola. Nada abre fora do app.'
            : 'A janela de pagamento da Google Play abre por cima do app. A Google fica com parte de cada pagamento.'}
        </p>
        {erro ? <Aviso tipo="erro">{erro}</Aviso> : null}
        {r.meio === 'stripe' ? <Aviso tipo="alerta">Com o app na Play Store, a Google pode tirar da loja um app que cobra a assinatura fora da Google Play.</Aviso> : null}
      </CartaoCorpo>
      {r.meio === 'stripe' ? (
        <>
          <div className="border-t border-borda">
            <LinhaInterruptor id="pix" titulo="Aceitar Pix" texto="Vale 1 mês ou 1 ano e não renova sozinho. O cartão renova sozinho." ligado={r.pix} aoMudar={(v) => mudar({ pix: v })} />
            {erroPix ? (
              <CartaoCorpo className="pt-0">
                <Aviso tipo="erro">{erroPix}</Aviso>
              </CartaoCorpo>
            ) : null}
          </div>
          <div className="border-t border-borda">
            {erroStripe ? (
              <CartaoCorpo>
                <Aviso tipo="erro">{erroStripe}</Aviso>
                <div className="mt-3">
                  <Botao icone={<RefreshCw />} onClick={tentar}>
                    Tentar de novo
                  </Botao>
                </div>
              </CartaoCorpo>
            ) : stripe === undefined ? (
              <CartaoCorpo className="text-sm text-texto2">Conferindo o Stripe no servidor…</CartaoCorpo>
            ) : stripe === null ? (
              <CartaoCorpo>
                <Aviso>O servidor em uso ainda não cobra pelo Stripe. Publique a versão nova do servidor antes de escolher o Stripe.</Aviso>
              </CartaoCorpo>
            ) : (
              <>
                <Dados className="py-1" linhas={linhasDoStripe(stripe)} />
                <ComoColocarChaves stripe={stripe} />
                {stripe.configurado && stripe.modo !== 'real' ? (
                  <CartaoCorpo className="border-t border-borda">
                    <Aviso>Modo de teste: ninguém é cobrado de verdade. Para testar, pague com o cartão 4242 4242 4242 4242, qualquer validade futura e qualquer código.</Aviso>
                  </CartaoCorpo>
                ) : null}
                {stripe.conta && stripe.conta.pendencias > 0 ? (
                  <CartaoCorpo className="border-t border-borda">
                    <Aviso tipo="alerta">
                      O Stripe pede dados que faltam no cadastro da conta. Enquanto isso o dinheiro fica parado no Stripe e a conta pode parar de cobrar. Entre no painel do Stripe e complete o que ele
                      pedir.
                    </Aviso>
                  </CartaoCorpo>
                ) : null}
                {stripe.configurado && avisoCerto(stripe) === false ? <AtualizarAviso stripe={stripe} aoAtualizar={aoAtualizarStripe} /> : null}
              </>
            )}
          </div>
        </>
      ) : null}
    </Cartao>
  );
}

function BlocoPlay({ config, play, erroPlay, enviando, enviar, tentar }: { config: Config; play: Play; erroPlay: string | null; enviando: boolean; enviar: () => void; tentar: () => void }) {
  const precos: Record<string, number> = { monthly: config.pricing.monthly, annual: config.pricing.annual };
  let corpo: React.ReactNode;
  if (erroPlay)
    corpo = (
      <CartaoCorpo>
        <Aviso tipo="erro">{erroPlay}</Aviso>
        <div className="mt-3">
          <Botao icone={<RefreshCw />} onClick={tentar}>
            Tentar de novo
          </Botao>
        </div>
      </CartaoCorpo>
    );
  else if (play === undefined) corpo = <CartaoCorpo className="text-sm text-texto2">Conferindo na Google Play…</CartaoCorpo>;
  else if (play === null)
    corpo = (
      <CartaoCorpo>
        <Aviso>O servidor em uso ainda não leva os preços para a Google Play. Até publicar a versão nova do servidor, troque o preço também na Play Console.</Aviso>
      </CartaoCorpo>
    );
  else if (!play.configurado)
    corpo = (
      <CartaoCorpo>
        <Aviso>O servidor ainda não tem a credencial da Google Play. Os preços ficam guardados e vão para a Play assim que ela for configurada.</Aviso>
      </CartaoCorpo>
    );
  else {
    const envio = play.ultimoEnvio;
    const falhas = motivosDasFalhas(play);
    corpo = (
      <>
        <Dados
          className="py-1"
          linhas={[
            ...PLANOS.map((p): [string, string] => [
              `${NOMES[p]} (${play.naPlay?.[p]?.productId ?? (p === 'monthly' ? play.produtos?.mensal : play.produtos?.anual)})`,
              valorNaPlay(play.naPlay?.[p], precos[p]),
            ]),
            ['Último envio', envio ? textoDoEnvio(envio) : 'Nenhum ainda'],
          ]}
        />
        <CartaoCorpo className="grid gap-2.5 border-t border-borda">
          {envio?.emAndamento && envio.mensagem ? <Aviso>{envio.mensagem}</Aviso> : null}
          {falhas.map((f, i) => (
            <Aviso key={i} tipo="erro">
              {f}
            </Aviso>
          ))}
          <div>
            <Botao icone={<Send />} carregando={enviando} onClick={enviar}>
              {enviando ? 'Enviando…' : 'Enviar preços para a Play'}
            </Botao>
          </div>
        </CartaoCorpo>
      </>
    );
  }
  return (
    <Cartao>
      <CartaoTopo titulo="Na Google Play" sub={play?.pacote ?? ''} />
      {corpo}
      <p className="m-0 px-5 pb-4 text-[13px] leading-5 text-mudo">
        Quem cobra é a Google Play. Ao salvar um preço novo, o servidor troca o preço lá: vale para quem assinar dali em diante, e quem já assina continua com o preço de quando assinou.
      </p>
    </Cartao>
  );
}

/** Prévia da tela de assinar do app (sempre no tema escuro do app). */
function Previa({ r, k, config }: { r: Form; k: Conta; config: Config }) {
  const ate = k.c.ofertaAte instanceof Date ? k.c.ofertaAte : null;
  const valida = r.ofertaLigada && !!r.ofertaTitulo.trim() && (!ate || ate.getTime() >= Date.now());
  const titulo = valida ? r.ofertaTitulo.trim() : 'Libere tudo no Onze Motores';
  const texto = valida ? r.ofertaTexto.trim() : 'Motores sem limite, desenho automático e todos os documentos em PDF com a logo da sua oficina.';
  const mensal = (k.c.mensal ?? 0) > 0 ? (k.c.mensal as number) : config.pricing.monthly;
  const anual = (k.c.anual ?? 0) > 0 ? (k.c.anual as number) : config.pricing.annual;
  const pMensal = promoValendo(r, k.c, 'monthly', mensal);
  const pAnual = promoValendo(r, k.c, 'annual', anual);
  const promoAte = k.c.promoAte instanceof Date ? k.c.promoAte : null;
  const eco = economiaAnual(mensal, pAnual ?? anual);
  const preco = (normal: number, promo: number | null) =>
    promo ? (
      <div className="text-right">
        <s className="num block text-xs text-mudo">{dinheiro(normal)}</s>
        <b className="num text-sm">{dinheiro(promo)}</b>
      </div>
    ) : (
      <b className="num text-sm">{dinheiro(normal)}</b>
    );
  return (
    <div className="grid justify-items-center gap-3">
      <div
        data-tema="escuro"
        aria-label="Prévia da tela de assinar"
        className="grid w-full max-w-[300px] gap-3 rounded-[28px] border-[6px] border-[#30302e] bg-fundo px-5 py-6 text-texto shadow-flutuante"
      >
        <img src="icone.svg" alt="" className="mx-auto w-16" />
        <h3 className="m-0 text-center text-lg leading-snug font-semibold break-words">{titulo}</h3>
        {texto ? <p className="m-0 text-center text-[13px] leading-5 break-words text-texto2">{texto}</p> : null}
        {valida && ate ? <p className="m-0 text-center text-xs text-mudo">Vale até {dataBR(ate)}</p> : null}
        {pMensal || pAnual ? <p className="m-0 text-center text-xs font-semibold text-texto">Promoção{promoAte ? ` até ${dataBR(promoAte)}` : ''}</p> : null}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-acento bg-superficie px-3.5 py-3">
          <div>
            <b className="text-sm">Anual</b>
            <div className="text-xs text-mudo">equivale a {dinheiro((pAnual ?? anual) / 12)} por mês</div>
          </div>
          {preco(anual, pAnual)}
        </div>
        {eco ? <div className="-mt-1.5 text-xs text-texto2">{eco} % mais barato que pagar o mensal o ano todo</div> : null}
        {pAnual ? <div className="-mt-1.5 text-xs text-mudo">No cartão, renova por {dinheiro(anual)}</div> : null}
        <div className="flex items-center justify-between gap-3 rounded-xl border border-borda bg-superficie px-3.5 py-3">
          <div>
            <b className="text-sm">Mensal</b>
            <div className="text-xs text-mudo">{pMensal ? `no cartão, renova por ${dinheiro(mensal)}` : 'cancele quando quiser'}</div>
          </div>
          {preco(mensal, pMensal)}
        </div>
        <div className="rounded-xl bg-acento py-3 text-center text-sm font-semibold text-sobre-acento">Assinar</div>
        <div className="text-center text-[13px] text-texto2">Agora não</div>
      </div>
      <span className="max-w-[320px] text-center text-[13px] leading-5 text-mudo">
        {valida
          ? 'É assim que aparece para quem ainda não assina.'
          : 'Sem oferta escrita valendo: aparece o texto padrão, que muda conforme a situação da conta (por exemplo, "Faltam 3 dias de teste grátis").'}
      </span>
    </div>
  );
}
