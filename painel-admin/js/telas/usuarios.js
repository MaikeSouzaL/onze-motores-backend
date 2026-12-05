/** Usuários: busca por nome ou e-mail e filtro pela situação do plano (ADM-03 do app). */

import { listarUsuarios } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, busca, filtros, avatar, selo, esqueleto, falhaAoCarregar, vazio, icone } from '../ui.js';
import { dataCurta, descricaoDoPlano, mensagemDeErro, nomeDoUsuario, numero, semAcento, situacaoDoUsuario } from '../util.js';

const FILTROS = [
  { valor: 'todos', texto: 'Todos' },
  { valor: 'pago', texto: 'Pagantes' },
  { valor: 'gratis', texto: 'Gratuito' },
  { valor: 'teste', texto: 'Teste' },
  { valor: 'atraso', texto: 'Em atraso' },
  { valor: 'cancelada', texto: 'Canceladas' },
  { valor: 'admin', texto: 'Admins' },
];
const PAGINA = 100;

export default async function usuarios(alvo, ctx) {
  const inicial = FILTROS.some((f) => f.valor === ctx.query.get('filtro')) ? ctx.query.get('filtro') : 'todos';
  const t = criarTela(alvo, { lista: null, erro: null, carregando: true, q: ctx.query.get('q') ?? '', filtro: inicial, mostrar: PAGINA }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const lista = await listarUsuarios();
      t.mudar({ lista: lista.map((u) => ({ ...u, _sit: situacaoDoUsuario(u), _busca: semAcento(`${u.name ?? ''} ${u.email ?? ''}`) })), carregando: false });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  /** Guarda busca e filtro no endereço (voltar da tela do usuário mantém a lista como estava). */
  function lembrar(s) {
    const p = new URLSearchParams();
    if (s.filtro !== 'todos') p.set('filtro', s.filtro);
    if (s.q.trim()) p.set('q', s.q.trim());
    const novo = `#/usuarios${p.toString() ? `?${p}` : ''}`;
    if (location.hash !== novo) history.replaceState(null, '', novo);
  }

  function desenhar(s) {
    const topo = cabecalho({
      titulo: 'Usuários',
      texto: 'Toque em uma pessoa para ver o plano, os motores, os pedidos e conceder plano.',
      acoes: botao('Atualizar', { ic: 'atualizar', carregando: s.carregando && !!s.lista, onClick: carregar }),
    });
    if (!s.lista) return [topo, s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(8)];
    const q = semAcento(s.q.trim());
    const contagem = Object.fromEntries(FILTROS.map((f) => [f.valor, f.valor === 'todos' ? s.lista.length : s.lista.filter((u) => u._sit === f.valor).length]));
    const lista = s.lista.filter((u) => (s.filtro === 'todos' || u._sit === s.filtro) && (!q || u._busca.includes(q)));
    const visiveis = lista.slice(0, s.mostrar);
    const mudar = (p) => {
      t.mudar({ ...p, mostrar: PAGINA });
      lembrar(t.estado);
    };
    return [
      topo,
      h(
        'div',
        { class: 'barra-ferramentas' },
        busca({ valor: s.q, placeholder: 'Nome ou e-mail', aoDigitar: (q) => mudar({ q }) }),
        h('span', { class: 'mudo pequeno num' }, `${numero(lista.length)} ${lista.length === 1 ? 'usuário' : 'usuários'} · mais recentes primeiro`),
      ),
      h(
        'div',
        { style: { marginBottom: '16px' } },
        filtros(
          FILTROS.map((f) => ({ ...f, n: contagem[f.valor] })),
          s.filtro,
          (filtro) => mudar({ filtro }),
          'Situação do plano',
        ),
      ),
      cartao({
        corpo: lista.length
          ? h(
              'div',
              { class: 'tabela-caixa' },
              h(
                'table',
                { class: 'tabela' },
                h('thead', null, h('tr', null, h('th', null, 'Pessoa'), h('th', null, 'Plano'), h('th', { class: 'larga' }, 'Cadastro'), h('th', { class: 'direita larga', 'aria-label': 'Abrir' }))),
                h(
                  'tbody',
                  null,
                  visiveis.map((u) => {
                    const nome = nomeDoUsuario(u);
                    const abrir = () => ctx.ir(`usuario/${encodeURIComponent(u.uid)}`);
                    return h(
                      'tr',
                      { class: 'clicavel', tabindex: 0, onClick: abrir, onKeydown: (e) => e.key === 'Enter' && abrir() },
                      h('td', null, h('div', { class: 'celula-pessoa' }, avatar(nome, u.photoUrl), h('div', null, h('b', null, nome), h('span', null, u.email ?? '')))),
                      h(
                        'td',
                        null,
                        u._sit === 'atraso'
                          ? selo(descricaoDoPlano(u), { erro: true })
                          : u._sit === 'pago' || u._sit === 'admin'
                            ? selo(descricaoDoPlano(u), { forte: true })
                            : h('span', { class: 'texto2' }, descricaoDoPlano(u)),
                      ),
                      h('td', { class: 'num texto2 larga' }, dataCurta(u.createdAt)),
                      h('td', { class: 'direita mudo larga' }, icone('seta')),
                    );
                  }),
                ),
              ),
            )
          : vazio({
              ic: 'busca',
              titulo: 'Nenhum usuário encontrado',
              texto: 'Mude a busca ou o filtro.',
              acao: botao('Limpar filtros', { onClick: () => mudar({ q: '', filtro: 'todos' }) }),
            }),
      }),
      lista.length > visiveis.length
        ? h(
            'div',
            { style: { display: 'flex', justifyContent: 'center', marginTop: '16px' } },
            botao(`Mostrar mais (${numero(lista.length - visiveis.length)} restantes)`, { onClick: () => t.mudar({ mostrar: s.mostrar + PAGINA }) }),
          )
        : null,
    ];
  }

  t.redesenhar();
  await carregar();
  return { sair: () => (t.vivo = false) };
}
