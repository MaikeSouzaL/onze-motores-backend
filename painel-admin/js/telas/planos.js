/**
 * Planos e limites (ADM-02 e ADM-02b do app): preços, Google Play, limite do plano gratuito, teste grátis, motores de
 * outras contas e a oferta para quem não assina, com o que muda e quem é afetado antes de salvar.
 * O preço salvo vai sozinho para a Google Play (o servidor troca lá).
 */

import { lerConfig, salvarConfig, listarUsuarios, lerPlay, enviarPrecosPlay, lerMe } from '../api.js';
import { h, criarTela, cabecalho, cartao, dados, botao, campo, linhaInterruptor, segmentado, aviso, esqueleto, falhaAoCarregar, dialogo, avisar, confirmar } from '../ui.js';
import { dataBR, dinheiro, lerFimDoDiaBR, lerNumero, mascararDataBR, mensagemDeErro, numeroParaCampo, plural, quando, situacaoDoUsuario } from '../util.js';

const OFERTA_VAZIA = { enabled: false, title: '', text: '', endsAt: null, everyDays: 0 };
const TITULO_MAX = 60;
const TEXTO_MAX = 200;
const PLANOS = ['monthly', 'annual'];
const NOMES = { monthly: 'Mensal', annual: 'Anual' };
const NAO_CONFIGURADO = 'GOOGLE_PLAY_NAO_CONFIGURADO';

function doConfig(c) {
  const o = c.offer ?? OFERTA_VAZIA;
  const dias = Math.round(Number(o.everyDays)) || 0;
  return {
    mensal: numeroParaCampo(c.pricing.monthly),
    anual: numeroParaCampo(c.pricing.annual),
    limite: String(c.freeTier.maxMotors),
    catalogoGratis: c.freeTier.canOnlySeeOwnMotors === false,
    catalogoPago: c.paidTier?.canOnlySeeOwnMotors === false,
    testeLigado: !!c.freeTrial.enabled,
    testeDias: String(c.freeTrial.days),
    ofertaLigada: !!o.enabled,
    ofertaTitulo: o.title ?? '',
    ofertaTexto: o.text ?? '',
    ofertaAte: o.endsAt ? dataBR(o.endsAt) : '',
    frequencia: dias >= 1 ? 'dias' : 'sempre',
    ofertaDias: dias >= 1 ? String(dias) : '3',
  };
}

const textoFrequencia = (dias) => (dias >= 1 ? `A cada ${plural(dias, 'dia', 'dias')}` : 'Sempre que abrir o app');

function textoAnual(mensal, anual) {
  const porMes = anual / 12;
  const base = `Equivale a ${dinheiro(porMes)} por mês`;
  const dif = Math.round((1 - porMes / mensal) * 100);
  if (dif > 0) return `${base}, ${dif} % a menos que o mensal.`;
  if (dif < 0) return `${base}: sai mais caro que pagar o mensal.`;
  return `${base}, o mesmo que o mensal.`;
}

function economiaAnual(mensal, anual) {
  if (!(mensal > 0) || !(anual > 0)) return null;
  const pct = Math.round((1 - anual / (mensal * 12)) * 100);
  return pct > 0 ? pct : null;
}

/* ---------- Google Play (o mesmo de PrecosNaPlay.tsx do app) ---------- */

const mesmoPreco = (a, b) => a != null && b != null && Math.round(a * 100) === Math.round(b * 100);

function valorNaPlay(p, precoAdmin) {
  if (!p) return 'Sem resposta';
  if (p.erro) return 'Não foi possível ler';
  if (p.existe === false) return 'Ainda não existe';
  if (p.preco == null) return 'Sem preço no Brasil';
  const partes = [dinheiro(p.preco)];
  if (p.estado && p.estado !== 'ACTIVE') partes.push('inativo');
  if (precoAdmin != null && !mesmoPreco(p.preco, precoAdmin)) partes.push('diferente do preço salvo');
  return partes.join(', ');
}

function textoAoSalvar(e) {
  if (e.ok) return 'Planos salvos e preço trocado na Google Play.';
  if (e.emAndamento) return 'Planos salvos. A Google Play está demorando: o resultado aparece em instantes.';
  if (e.codigo === NAO_CONFIGURADO) return 'Planos salvos. O preço vai para a Google Play quando a credencial for configurada no servidor.';
  return 'Planos salvos, mas o preço não foi para a Google Play. Veja o motivo em Na Google Play.';
}

function textoAoEnviar(e) {
  if (e.ok) {
    const planos = Object.values(e.planos ?? {});
    return planos.length > 0 && planos.every((p) => p?.acao === 'igual') ? 'A Google Play já estava com estes preços.' : 'Preços enviados para a Google Play.';
  }
  if (e.codigo === NAO_CONFIGURADO) return 'O servidor ainda não tem a credencial da Google Play.';
  return 'Algum preço não foi para a Google Play. Veja o motivo no quadro Na Google Play.';
}

function textoDoEnvio(e) {
  const q = quando(e.em);
  const em = q.charAt(0).toUpperCase() + q.slice(1);
  if (e.ok) return `${em}: deu certo`;
  if (e.emAndamento) return `${em}: em andamento`;
  return `${em}: não foi`;
}

function motivosDasFalhas(play) {
  const envio = play.ultimoEnvio;
  const porMotivo = new Map();
  for (const p of PLANOS) {
    for (const motivo of [envio && !envio.ok ? envio.planos?.[p]?.erro : undefined, play.naPlay?.[p]?.erro]) {
      if (!motivo) continue;
      const planos = porMotivo.get(motivo) ?? new Set();
      planos.add(p);
      porMotivo.set(motivo, planos);
    }
  }
  const lista = [...porMotivo].map(([motivo, planos]) => (planos.size === PLANOS.length ? motivo : `${NOMES[[...planos][0]]}: ${motivo}`));
  if (lista.length === 0 && envio && !envio.ok && !envio.emAndamento && envio.mensagem) lista.push(envio.mensagem);
  return lista;
}

export default async function planos(alvo, ctx) {
  const t = criarTela(alvo, { config: null, usuarios: [], r: null, parcial: true, erro: null, carregando: true, salvando: false, play: undefined, erroPlay: null, enviando: false }, desenhar);
  let releitura = null;

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const [config, usuarios, me] = await Promise.all([lerConfig(), listarUsuarios().catch(() => []), lerMe().catch(() => null)]);
      if (!config) throw new Error('O servidor não devolveu as configurações.');
      t.mudar({ config, usuarios, r: doConfig(config), parcial: !!me?.recursosPlanoGratis, carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  async function carregarPlay() {
    t.mudar({ erroPlay: null });
    try {
      t.mudar({ play: await lerPlay() });
    } catch (e) {
      t.mudar({ erroPlay: mensagemDeErro(e, 'Não foi possível conferir os preços na Google Play.') });
    }
  }

  function lerPlayDepois() {
    clearTimeout(releitura);
    releitura = setTimeout(carregarPlay, 15000);
  }

  async function enviarPlay() {
    t.mudar({ enviando: true });
    try {
      const r = await enviarPrecosPlay();
      avisar(textoAoEnviar(r), { erro: !r.ok });
      t.mudar((s) => ({ play: s.play ? { ...s.play, ultimoEnvio: r } : s.play }));
      await carregarPlay();
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar os preços agora. Tente de novo.'), { erro: true });
    } finally {
      t.mudar({ enviando: false });
    }
  }

  function calcular(s) {
    const { r, config } = s;
    const ate = lerFimDoDiaBR(r.ofertaAte);
    const c = {
      mensal: lerNumero(r.mensal),
      anual: lerNumero(r.anual),
      limite: lerNumero(r.limite),
      dias: lerNumero(r.testeDias),
      ofertaAte: ate,
      ofertaCada: r.frequencia === 'sempre' ? 0 : lerNumero(r.ofertaDias),
    };
    const ofertaNova =
      c.ofertaAte === 'invalida' || c.ofertaCada === null
        ? null
        : { enabled: r.ofertaLigada, title: r.ofertaTitulo.trim(), text: r.ofertaTexto.trim(), endsAt: c.ofertaAte ? c.ofertaAte.toISOString() : null, everyDays: c.ofertaCada };

    const erros = {};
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

    const mudancas = [];
    const afetados = [];
    if (c.mensal !== null && c.mensal !== config.pricing.monthly) mudancas.push({ rotulo: 'Preço mensal', antes: dinheiro(config.pricing.monthly), depois: dinheiro(c.mensal) });
    if (c.anual !== null && c.anual !== config.pricing.annual) mudancas.push({ rotulo: 'Preço anual', antes: dinheiro(config.pricing.annual), depois: dinheiro(c.anual) });
    if (c.limite !== null && c.limite !== config.freeTier.maxMotors) mudancas.push({ rotulo: 'Motores no plano gratuito', antes: String(config.freeTier.maxMotors), depois: String(c.limite) });
    const antes = doConfig(config);
    const ligado = (v) => (v ? 'Ligado' : 'Desligado');
    if (r.catalogoGratis !== antes.catalogoGratis) mudancas.push({ rotulo: 'Motores de outras contas (gratuito)', antes: ligado(antes.catalogoGratis), depois: ligado(r.catalogoGratis) });
    if (r.catalogoPago !== antes.catalogoPago) mudancas.push({ rotulo: 'Motores de outras contas (assinantes e teste)', antes: ligado(antes.catalogoPago), depois: ligado(r.catalogoPago) });
    if (r.testeLigado !== !!config.freeTrial.enabled) mudancas.push({ rotulo: 'Teste grátis', antes: ligado(config.freeTrial.enabled), depois: ligado(r.testeLigado) });
    if (r.testeLigado && c.dias !== null && c.dias !== config.freeTrial.days) mudancas.push({ rotulo: 'Dias de teste', antes: String(config.freeTrial.days), depois: String(c.dias) });

    const us = s.usuarios;
    const pagantes = us.filter((u) => situacaoDoUsuario(u) === 'pago').length;
    const gratuitos = us.filter((u) => situacaoDoUsuario(u) === 'gratis').length;
    const mudouPreco = mudancas.some((m) => m.rotulo.startsWith('Preço'));
    if (mudouPreco)
      afetados.push(
        s.play === null
          ? 'O servidor em uso ainda não leva o preço para a Google Play: troque também na Play Console, porque quem cobra é a Google Play.'
          : 'O servidor troca o preço na Google Play ao salvar. Vale para quem assinar dali em diante; quem já assina continua com o preço de quando assinou.',
      );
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
        afetados.push('O texto da oferta não muda o preço cobrado: quem cobra é a Google Play, com os preços acima.');
      }
    }
    const sujo = JSON.stringify(r) !== JSON.stringify(doConfig(config));
    return { c, erros, valido: Object.keys(erros).length === 0, mudancas, afetados, ofertaNova, temOferta, sujo };
  }

  async function revisar() {
    const s = t.estado;
    const k = calcular(s);
    if (!k.valido || !k.mudancas.length) return;
    await dialogo({
      titulo: 'Confirmar mudanças',
      largo: true,
      corpo: h(
        'div',
        null,
        h(
          'div',
          { class: 'mudancas' },
          k.mudancas.map((m) => h('div', { class: 'mudanca' }, h('b', { style: { fontWeight: 500 } }, m.rotulo), h('div', null, h('span', null, `${m.antes} → `), m.depois))),
        ),
        k.afetados.length
          ? [
              h('h3', { class: 'subtitulo-dialogo' }, 'Quem é afetado'),
              h(
                'ul',
                { class: 'afetados' },
                k.afetados.map((a) => h('li', null, a)),
              ),
            ]
          : null,
      ),
      botoes: [
        { texto: 'Voltar e revisar', valor: null },
        { texto: 'Salvar mudanças', valor: 'salvar', tipo: 'primario' },
      ],
      aoConfirmar: () => salvar(k),
    });
  }

  async function salvar(k) {
    const { config, r, parcial } = t.estado;
    t.mudar({ salvando: true });
    try {
      const resp = await salvarConfig({
        pricing: { ...config.pricing, monthly: k.c.mensal, annual: k.c.anual },
        // Servidor novo grava campo a campo: manda só o limite e o catálogo, para não desfazer o que foi escolhido em
        // Funções do plano pago. O antigo troca o bloco inteiro.
        freeTier: parcial ? { maxMotors: k.c.limite, canOnlySeeOwnMotors: !r.catalogoGratis } : { ...config.freeTier, maxMotors: k.c.limite, canOnlySeeOwnMotors: !r.catalogoGratis },
        paidTier: parcial ? { canOnlySeeOwnMotors: !r.catalogoPago } : { ...config.paidTier, canOnlySeeOwnMotors: !r.catalogoPago },
        freeTrial: { enabled: r.testeLigado, days: r.testeLigado ? k.c.dias : config.freeTrial.days },
        ...(k.temOferta && k.ofertaNova ? { offer: k.ofertaNova } : {}),
      });
      const novo = resp?.data;
      if (!novo) throw new Error('O servidor não confirmou o salvamento.');
      const playSync = resp.playSync ?? null;
      t.mudar((s) => ({ config: novo, r: doConfig(novo), salvando: false, play: playSync && s.play ? { ...s.play, ultimoEnvio: playSync } : s.play }));
      avisar(playSync ? textoAoSalvar(playSync) : 'Planos e limites salvos.', { erro: !!playSync && !playSync.ok && !playSync.emAndamento && playSync.codigo !== NAO_CONFIGURADO });
      if (playSync) {
        if (playSync.emAndamento) lerPlayDepois();
        else carregarPlay();
      }
      return true;
    } catch (e) {
      t.mudar({ salvando: false });
      avisar(mensagemDeErro(e, 'Não foi possível salvar. Nada foi alterado.'), { erro: true });
      return false;
    }
  }

  const mudarR = (p) => t.mudar((s) => ({ r: { ...s.r, ...p } }));
  const soDigitos = (max) => (v, e) => {
    const limpo = v.replace(/\D/g, '').slice(0, max);
    if (limpo !== v) e.currentTarget.value = limpo;
    return limpo;
  };

  function blocoPlay(s) {
    const precos = { monthly: s.config.pricing.monthly, annual: s.config.pricing.annual };
    const legenda = h(
      'p',
      { class: 'pequeno mudo', style: { margin: '0', padding: '0 20px 16px' } },
      'Quem cobra é a Google Play. Ao salvar um preço novo, o servidor troca o preço lá: vale para quem assinar dali em diante, e quem já assina continua com o preço de quando assinou.',
    );
    let corpo;
    if (s.erroPlay)
      corpo = h('div', { class: 'cartao-corpo' }, aviso(s.erroPlay, { tipo: 'erro' }), h('div', { style: { marginTop: '12px' } }, botao('Tentar de novo', { ic: 'atualizar', onClick: carregarPlay })));
    else if (s.play === undefined) corpo = h('div', { class: 'cartao-corpo texto2' }, 'Conferindo na Google Play…');
    else if (s.play === null)
      corpo = h(
        'div',
        { class: 'cartao-corpo' },
        aviso('O servidor em uso ainda não leva os preços para a Google Play. Até publicar a versão nova do servidor, troque o preço também na Play Console.'),
      );
    else if (!s.play.configurado)
      corpo = h('div', { class: 'cartao-corpo' }, aviso('O servidor ainda não tem a credencial da Google Play. Os preços ficam guardados e vão para a Play assim que ela for configurada.'));
    else {
      const envio = s.play.ultimoEnvio;
      const falhas = motivosDasFalhas(s.play);
      corpo = [
        dados([
          ...PLANOS.map((p) => [`${NOMES[p]} (${s.play.naPlay?.[p]?.productId ?? (p === 'monthly' ? s.play.produtos?.mensal : s.play.produtos?.anual)})`, valorNaPlay(s.play.naPlay?.[p], precos[p])]),
          ['Último envio', envio ? textoDoEnvio(envio) : 'Nenhum ainda'],
        ]),
        h(
          'div',
          { class: 'cartao-corpo', style: { display: 'grid', gap: '10px' } },
          envio?.emAndamento && envio.mensagem ? aviso(envio.mensagem) : null,
          falhas.map((f) => aviso(f, { tipo: 'erro' })),
          botao(s.enviando ? 'Enviando…' : 'Enviar preços para a Play', { ic: 'enviar', carregando: s.enviando, onClick: enviarPlay }),
        ),
      ];
    }
    return cartao({ titulo: 'Na Google Play', sub: s.play?.pacote ?? '', corpo: [corpo, legenda] });
  }

  function previa(s, k) {
    const r = s.r;
    const agora = Date.now();
    const ate = k.c.ofertaAte instanceof Date ? k.c.ofertaAte : null;
    const valida = r.ofertaLigada && r.ofertaTitulo.trim() && (!ate || ate.getTime() >= agora);
    const titulo = valida ? r.ofertaTitulo.trim() : 'Libere tudo no Onze Motores';
    const texto = valida ? r.ofertaTexto.trim() : 'Motores sem limite, desenho automático e todos os documentos em PDF com a logo da sua oficina.';
    const mensal = k.c.mensal > 0 ? k.c.mensal : s.config.pricing.monthly;
    const anual = k.c.anual > 0 ? k.c.anual : s.config.pricing.annual;
    const eco = economiaAnual(mensal, anual);
    return h(
      'div',
      { style: { display: 'grid', gap: '12px', justifyItems: 'center' } },
      h(
        'div',
        { class: 'celular', 'aria-label': 'Prévia da tela de assinar' },
        h('img', { src: 'icone.svg', alt: '', style: { width: '64px', margin: '0 auto' } }),
        h('h3', { style: { textAlign: 'center' } }, titulo),
        texto ? h('p', { style: { textAlign: 'center' } }, texto) : null,
        valida && ate ? h('p', { style: { textAlign: 'center', fontSize: '12px' } }, `Vale até ${dataBR(ate)}`) : null,
        h(
          'div',
          { class: 'plano' },
          h('div', null, h('b', null, 'Anual'), h('div', { style: { fontSize: '12px', color: '#a6a39a' } }, `equivale a ${dinheiro(anual / 12)} por mês`)),
          h('b', null, dinheiro(anual)),
        ),
        eco ? h('div', { style: { fontSize: '12px', color: '#c2c0b6', marginTop: '-6px' } }, `${eco} % mais barato que pagar o mensal o ano todo`) : null,
        h('div', { class: 'plano' }, h('div', null, h('b', null, 'Mensal'), h('div', { style: { fontSize: '12px', color: '#a6a39a' } }, 'cancele quando quiser')), h('b', null, dinheiro(mensal))),
        h('div', { class: 'assinar' }, 'Assinar'),
        h('div', { style: { textAlign: 'center', fontSize: '13px', color: '#c2c0b6' } }, 'Agora não'),
      ),
      h(
        'span',
        { class: 'pequeno mudo', style: { textAlign: 'center', maxWidth: '320px' } },
        valida
          ? 'É assim que aparece para quem ainda não assina.'
          : 'Sem oferta escrita valendo: aparece o texto padrão, que muda conforme a situação da conta (por exemplo, "Faltam 3 dias de teste grátis").',
      ),
    );
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Planos e limites',
      texto: 'Preços, o que o plano gratuito tem, teste grátis e a oferta para quem ainda não assina. Antes de salvar você vê o que muda e quem é afetado. Os limites valem no servidor.',
      acoes: botao('Atualizar', {
        ic: 'atualizar',
        carregando: s.carregando && !!s.r,
        onClick: async () => {
          if (s.r && calcular(s).sujo && !(await confirmar({ titulo: 'Descartar as mudanças?', texto: 'Atualizar lê de novo o que está salvo no servidor.', ok: 'Descartar', perigo: true }))) return;
          carregar();
          carregarPlay();
        },
      }),
    });
    if (!s.r) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(10)];
    const k = calcular(s);
    const { erros, c } = k;
    const r = s.r;
    return [
      topo,
      h(
        'div',
        { class: 'grade grade-2' },
        h(
          'div',
          null,
          cartao({
            titulo: 'Preços',
            corpo: h(
              'div',
              { class: 'cartao-corpo form' },
              h(
                'div',
                { class: 'form-linha' },
                campo({ rotulo: 'Plano mensal', antes: 'R$', chave: 'mensal', modo: 'decimal', valor: r.mensal, erro: erros.mensal, aoDigitar: (v) => mudarR({ mensal: v }) }),
                campo({
                  rotulo: 'Plano anual',
                  antes: 'R$',
                  chave: 'anual',
                  modo: 'decimal',
                  valor: r.anual,
                  erro: erros.anual,
                  ajuda: c.mensal && c.anual ? textoAnual(c.mensal, c.anual) : undefined,
                  aoDigitar: (v) => mudarR({ anual: v }),
                }),
              ),
            ),
          }),
          cartao({
            titulo: 'Plano gratuito',
            corpo: [
              h(
                'div',
                { class: 'cartao-corpo' },
                campo({
                  rotulo: 'Motores cadastrados',
                  unidade: 'motores',
                  chave: 'limite',
                  modo: 'numeric',
                  valor: r.limite,
                  erro: erros.limite,
                  ajuda: 'Quantidade máxima de motores próprios.',
                  aoDigitar: (v, e) => mudarR({ limite: soDigitos(6)(v, e) }),
                }),
              ),
              h(
                'ul',
                { class: 'lista-simples', style: { borderTop: '1px solid var(--borda)' } },
                h(
                  'li',
                  { class: 'clicavel', onClick: () => ctx.ir('funcoes') },
                  h('div', null, h('div', null, 'Funções do plano pago'), h('div', { class: 'pequeno mudo' }, 'O que é pago e os acessos por dia de quem não paga')),
                  h('span', { class: 'mudo' }, '›'),
                ),
              ),
            ],
          }),
          cartao({
            titulo: 'Teste grátis',
            corpo: [
              linhaInterruptor({ titulo: 'Oferecer teste grátis', texto: 'Para contas novas', ligado: r.testeLigado, chave: 'teste', aoMudar: (v) => mudarR({ testeLigado: v }) }),
              r.testeLigado
                ? h(
                    'div',
                    { style: { padding: '0 20px 16px', maxWidth: '320px' } },
                    campo({
                      rotulo: 'Dias de teste',
                      unidade: 'dias',
                      chave: 'testeDias',
                      modo: 'numeric',
                      valor: r.testeDias,
                      erro: erros.dias,
                      aoDigitar: (v, e) => mudarR({ testeDias: soDigitos(3)(v, e) }),
                    }),
                  )
                : null,
            ],
          }),
          cartao({
            titulo: 'Motores de outras contas',
            corpo: [
              linhaInterruptor({
                titulo: 'Plano gratuito',
                texto: 'Vê os motores cadastrados por todas as contas',
                ligado: r.catalogoGratis,
                chave: 'catGratis',
                aoMudar: (v) => mudarR({ catalogoGratis: v }),
              }),
              linhaInterruptor({
                titulo: 'Assinantes e teste grátis',
                texto: 'Vê os motores cadastrados por todas as contas',
                ligado: r.catalogoPago,
                chave: 'catPago',
                aoMudar: (v) => mudarR({ catalogoPago: v }),
              }),
            ],
          }),
        ),
        h('div', null, blocoPlay(s)),
      ),
      h('div', { class: 'secao-titulo' }, h('h2', null, 'Oferta para quem não assina')),
      k.temOferta
        ? h(
            'div',
            { class: 'grade grade-2' },
            cartao({
              corpo: [
                h(
                  'div',
                  { class: 'cartao-corpo form' },
                  h(
                    'p',
                    { class: 'texto2', style: { margin: 0 } },
                    'Quem ainda não paga (teste, gratuito, vencido ou em atraso) vê a tela de assinar. Sem oferta escrita, ela mostra um texto conforme a situação da conta, como “Faltam 3 dias de teste grátis”.',
                  ),
                  h('div', { class: 'rotulo' }, 'Mostrar a tela'),
                  segmentado(
                    [
                      { valor: 'sempre', texto: 'Sempre que abrir' },
                      { valor: 'dias', texto: 'A cada alguns dias' },
                    ],
                    r.frequencia,
                    (v) => mudarR({ frequencia: v }),
                    'Mostrar a tela',
                  ),
                  r.frequencia === 'sempre'
                    ? h(
                        'p',
                        { class: 'pequeno mudo', style: { margin: 0 } },
                        'Aparece toda vez que a pessoa abre o app, com pelo menos 4 horas entre uma vez e outra, para não voltar ao trocar de app.',
                      )
                    : h(
                        'div',
                        { style: { maxWidth: '320px' } },
                        campo({
                          rotulo: 'A cada',
                          unidade: 'dias',
                          chave: 'ofertaDias',
                          modo: 'numeric',
                          valor: r.ofertaDias,
                          erro: erros.ofertaDias,
                          ajuda: 'De 1 a 30 dias.',
                          aoDigitar: (v, e) => mudarR({ ofertaDias: soDigitos(2)(v, e) }),
                        }),
                      ),
                ),
                linhaInterruptor({
                  titulo: 'Usar uma oferta escrita',
                  texto: 'Seu título e texto no lugar do texto padrão',
                  ligado: r.ofertaLigada,
                  chave: 'ofertaLigada',
                  aoMudar: (v) => mudarR({ ofertaLigada: v }),
                }),
                r.ofertaLigada
                  ? h(
                      'div',
                      { class: 'cartao-corpo form', style: { borderTop: '1px solid var(--borda)' } },
                      campo({
                        rotulo: 'Título',
                        chave: 'ofertaTitulo',
                        max: TITULO_MAX,
                        valor: r.ofertaTitulo,
                        placeholder: 'Ex.: Anual com 20 % de desconto',
                        erro: erros.ofertaTitulo,
                        ajuda: `${r.ofertaTitulo.length} de ${TITULO_MAX} letras`,
                        ortografia: true,
                        aoDigitar: (v) => mudarR({ ofertaTitulo: v }),
                      }),
                      campo({
                        rotulo: 'Texto',
                        chave: 'ofertaTexto',
                        max: TEXTO_MAX,
                        linhas: 3,
                        valor: r.ofertaTexto,
                        placeholder: 'Ex.: Só até o fim do mês. Assine o anual e pague menos por mês.',
                        erro: erros.ofertaTexto,
                        ajuda: `${r.ofertaTexto.length} de ${TEXTO_MAX} letras`,
                        aoDigitar: (v) => mudarR({ ofertaTexto: v }),
                      }),
                      h(
                        'div',
                        { style: { maxWidth: '320px' } },
                        campo({
                          rotulo: 'Vale até',
                          chave: 'ofertaAte',
                          modo: 'numeric',
                          valor: r.ofertaAte,
                          placeholder: 'dd/mm/aaaa',
                          erro: erros.ofertaAte,
                          ajuda: 'Opcional. Depois dessa data volta o texto padrão.',
                          aoDigitar: (v, e) => {
                            const m = mascararDataBR(v);
                            if (m !== v) e.currentTarget.value = m;
                            mudarR({ ofertaAte: m });
                          },
                        }),
                      ),
                    )
                  : null,
                h(
                  'p',
                  { class: 'pequeno mudo', style: { margin: 0, padding: '14px 20px', borderTop: '1px solid var(--borda)' } },
                  'O texto da oferta não muda o preço cobrado. Para dar desconto de verdade, baixe o preço acima: o servidor leva o preço novo para a Google Play.',
                ),
              ],
            }),
            cartao({ titulo: 'Prévia', sub: 'Como aparece no celular', corpo: h('div', { class: 'cartao-corpo' }, previa(s, k)) }),
          )
        : aviso(
            'O servidor em uso ainda não tem a oferta. Quem não assina vê a tela de assinar sempre que abre o app, com o texto padrão. Para escrever a sua oferta, publique a versão nova do servidor.',
          ),
      k.sujo || k.mudancas.length
        ? h(
            'div',
            { class: ['barra-salvar', !k.valido && 'erro'] },
            h('span', null, !k.valido ? 'Há campos para corrigir.' : k.mudancas.length ? `${plural(k.mudancas.length, 'mudança', 'mudanças')} para salvar.` : 'Nada muda no que vale hoje.'),
            h(
              'div',
              { style: { display: 'flex', gap: '8px' } },
              botao('Descartar', { tipo: 'texto', desabilitado: s.salvando, onClick: () => t.mudar({ r: doConfig(s.config) }) }),
              botao('Revisar e salvar', { tipo: 'primario', desabilitado: !k.valido || k.mudancas.length === 0, carregando: s.salvando, onClick: revisar }),
            ),
          )
        : null,
    ];
  }

  t.redesenhar();
  carregarPlay();
  await carregar();
  return {
    temMudancas: () => !!t.estado.r && !!t.estado.config && !t.estado.salvando && calcular(t.estado).sujo,
    sair: () => {
      t.vivo = false;
      clearTimeout(releitura);
    },
  };
}
