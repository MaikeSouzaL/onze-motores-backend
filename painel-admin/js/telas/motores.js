/**
 * Motores: todos os motores guardados no app, de todas as contas, com busca no servidor.
 * O motor novo vai para a conta do admin (quem tiver "Motores de outras contas" ligado vê).
 */

import { listarMotores } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, busca, filtros, selo, esqueleto, falhaAoCarregar, vazio, icone, adiar } from '../ui.js';
import { dataCurta, dataBR, fotoReduzida, mensagemDeErro, numero } from '../util.js';

const LIMITE = 50;

/** "1,5 cv · 1735 rpm · 220/380 V", sem repetir a unidade que já veio no texto. */
export function placaCurta(m) {
  const partes = [];
  if (m.potencia) partes.push(/[a-z]/i.test(m.potencia) ? m.potencia : `${m.potencia} cv`);
  if (m.rotacao) partes.push(/[a-z]/i.test(m.rotacao) ? m.rotacao : `${m.rotacao} rpm`);
  if (m.voltagem) partes.push(/v\s*$/i.test(m.voltagem) ? m.voltagem : `${m.voltagem} V`);
  return partes.join(' · ');
}

export function nucleoCurto(m) {
  const partes = [];
  if (m.fase === 1) partes.push('Monofásico');
  if (m.fase === 3) partes.push('Trifásico');
  if (m.polos) partes.push(`${m.polos} polos`);
  if (m.ranhuras) partes.push(`${m.ranhuras} ranhuras`);
  return partes.join(' · ');
}

export const nomeDoMotor = (m) => [m.marca, m.modelo].filter(Boolean).join(' ') || 'Motor sem nome';

export default async function motores(alvo, ctx) {
  const dono = ctx.query.get('dono') === 'admin' ? 'admin' : ctx.query.get('uid') ? 'uid' : 'todos';
  const t = criarTela(
    alvo,
    { dados: null, erro: null, carregando: true, q: ctx.query.get('q') ?? '', dono, uid: ctx.query.get('uid') ?? '', pagina: Math.max(1, Number(ctx.query.get('pagina')) || 1) },
    desenhar,
  );
  let seq = 0;

  function lembrar(s) {
    const p = new URLSearchParams();
    if (s.dono === 'admin') p.set('dono', 'admin');
    if (s.dono === 'uid' && s.uid) p.set('uid', s.uid);
    if (s.q.trim()) p.set('q', s.q.trim());
    if (s.pagina > 1) p.set('pagina', String(s.pagina));
    const novo = `#/motores${p.toString() ? `?${p}` : ''}`;
    if (location.hash !== novo) history.replaceState(null, '', novo);
  }

  async function carregar() {
    const s = t.estado;
    const minha = ++seq;
    t.mudar({ carregando: true, erro: null });
    lembrar(s);
    const params = { pagina: s.pagina, limite: LIMITE };
    if (s.q.trim()) params.q = s.q.trim();
    if (s.dono === 'admin') params.dono = 'admin';
    if (s.dono === 'uid' && s.uid) params.uid = s.uid;
    try {
      const dados = await listarMotores(params);
      if (minha !== seq) return;
      t.mudar({ dados, carregando: false });
    } catch (e) {
      if (minha !== seq) return;
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }
  const buscarDepois = adiar(carregar, 350);

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Motores',
      texto: 'Todos os motores guardados no app. O motor que você cadastra aqui fica na sua conta; quem tiver "Motores de outras contas" ligado também vê.',
      acoes: [botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.dados, onClick: carregar }), botao('Adicionar motor', { tipo: 'primario', ic: 'mais', href: '#/motor/novo' })],
    });
    const d = s.dados;
    const opcoes = [
      { valor: 'todos', texto: 'Todas as contas' },
      { valor: 'admin', texto: 'Da minha conta' },
    ];
    if (s.uid) opcoes.push({ valor: 'uid', texto: d?.itens?.[0]?.dono?.nome ? `De ${d.itens[0].dono.nome}` : 'De uma pessoa' });
    const ferramentas = [
      h(
        'div',
        { class: 'barra-ferramentas' },
        busca({
          valor: s.q,
          placeholder: 'Marca, modelo, potência, tensão ou etiqueta',
          aoDigitar: (q) => {
            t.mudar({ q, pagina: 1 });
            buscarDepois();
          },
        }),
        d ? h('span', { class: 'mudo pequeno num' }, `${numero(d.total)} ${d.total === 1 ? 'motor' : 'motores'} · mais recentes primeiro`) : null,
      ),
      h(
        'div',
        { style: { marginBottom: '16px' } },
        filtros(
          opcoes,
          s.dono,
          (valor) => {
            t.mudar({ dono: valor, pagina: 1 });
            carregar();
          },
          'De quem',
        ),
      ),
    ];
    if (!d) return [topo, ferramentas, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(8)];
    const paginas = Math.max(1, Math.ceil(d.total / d.limite));
    const irPara = (pagina) => {
      t.mudar({ pagina });
      carregar();
      document.querySelector('.principal')?.scrollTo?.({ top: 0 });
      window.scrollTo({ top: 0 });
    };
    return [
      topo,
      ferramentas,
      s.erro ? h('div', { class: 'aviso erro', role: 'alert', style: { marginBottom: '16px' } }, icone('erro'), h('div', { class: 'aviso-texto' }, h('p', null, s.erro))) : null,
      cartao({
        corpo: d.itens.length
          ? h(
              'div',
              { class: 'tabela-caixa' },
              h(
                'table',
                { class: 'tabela' },
                h(
                  'thead',
                  null,
                  h(
                    'tr',
                    null,
                    h('th', null, 'Motor'),
                    h('th', { class: 'larga' }, 'Núcleo'),
                    h('th', null, 'Conta'),
                    h('th', { class: 'larga' }, 'Atualizado'),
                    h('th', { class: 'direita larga', 'aria-label': 'Abrir' }),
                  ),
                ),
                h(
                  'tbody',
                  null,
                  d.itens.map((m) => {
                    const abrir = () => ctx.ir(`motor/${encodeURIComponent(m.id)}`);
                    return h(
                      'tr',
                      { class: 'clicavel', tabindex: 0, onClick: abrir, onKeydown: (e) => e.key === 'Enter' && abrir() },
                      h(
                        'td',
                        null,
                        h(
                          'div',
                          { class: 'celula-motor' },
                          h(
                            'span',
                            { class: 'motor-foto', 'aria-hidden': 'true' },
                            m.foto
                              ? h('img', { src: fotoReduzida(m.foto, 120), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onError: (e) => e.currentTarget.replaceWith(icone('motor')) })
                              : icone('motor'),
                          ),
                          h('div', null, h('b', null, nomeDoMotor(m)), h('span', null, placaCurta(m) || 'Sem dados da placa')),
                        ),
                      ),
                      h('td', { class: 'texto2 larga' }, nucleoCurto(m) || h('span', { class: 'mudo' }, '—')),
                      h('td', null, m.dono.eu ? selo('Sua conta', { forte: true }) : h('span', { class: 'texto2' }, m.dono.nome || m.dono.email || 'Conta apagada')),
                      h('td', { class: 'num texto2 larga', title: dataBR(m.atualizadoEm) }, dataCurta(m.atualizadoEm)),
                      h('td', { class: 'direita mudo larga' }, icone('seta')),
                    );
                  }),
                ),
              ),
            )
          : vazio({
              ic: s.q.trim() ? 'busca' : 'motor',
              titulo: s.q.trim() ? 'Nenhum motor encontrado' : s.dono === 'admin' ? 'Nenhum motor na sua conta' : 'Nenhum motor guardado',
              texto: s.q.trim() ? 'Mude a busca ou o filtro.' : 'Cadastre o primeiro motor por aqui.',
              acao: s.q.trim()
                ? botao('Limpar busca', {
                    onClick: () => {
                      t.mudar({ q: '', pagina: 1 });
                      carregar();
                    },
                  })
                : botao('Adicionar motor', { tipo: 'primario', ic: 'mais', href: '#/motor/novo' }),
            }),
      }),
      paginas > 1
        ? h(
            'div',
            { class: 'paginacao' },
            botao('Anterior', { desabilitado: s.pagina <= 1 || s.carregando, onClick: () => irPara(s.pagina - 1) }),
            h('span', { class: 'mudo pequeno num' }, `Página ${numero(s.pagina)} de ${numero(paginas)}`),
            botao('Próxima', { desabilitado: s.pagina >= paginas || s.carregando, onClick: () => irPara(s.pagina + 1) }),
          )
        : null,
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
