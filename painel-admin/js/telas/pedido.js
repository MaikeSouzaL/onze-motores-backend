/** Um pedido de ficha: dados do motor, fotos enviadas e a resposta do administrador (ADM-06 do app). */

import { listarPedidos, listarUsuarios, responderPedido } from '../api.js';
import { h, criarTela, cabecalho, cartao, dados, botao, campo, segmentado, aviso, esqueleto, falhaAoCarregar, vazio, avisar, verFoto, selo } from '../ui.js';
import { dataBR, horaBR, mensagemDeErro, nomeDoUsuario, situacaoDoPedido, TEXTO_PEDIDO } from '../util.js';

const ROTULOS = {
  modelo: 'Modelo',
  faseTipo: 'Fase',
  quantidadeCanais: 'Ranhuras',
  diametroPacote: 'Diâmetro do pacote',
  comprimentoPacote: 'Comprimento do pacote',
  diametroBoca: 'Diâmetro da boca',
  marca: 'Marca',
  potencia: 'Potência',
  polos: 'Polos',
  rpm: 'Rotação',
  tensao: 'Tensão',
  descricao: 'Descrição',
};
const EM_MM = new Set(['diametroPacote', 'comprimentoPacote', 'diametroBoca']);
const simples = (v) => (typeof v === 'string' && v.trim() !== '') || typeof v === 'number';

function valorLegivel(chave, v) {
  const s = String(v).trim();
  if (chave === 'faseTipo') return /^mono/i.test(s) ? 'Monofásico' : /^tri/i.test(s) ? 'Trifásico' : s;
  if (EM_MM.has(chave) && /^\d+([.,]\d+)?$/.test(s)) return `${s.replace('.', ',')} mm`;
  if (chave === 'rpm' && /^\d+$/.test(s)) return `${s} rpm`;
  if (chave === 'tensao' && /^[\d/ ,.]+$/.test(s)) return `${s} V`;
  return s;
}

const rotuloDaChave = (k) => {
  const s = k
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const RESULTADOS = [
  { valor: 'concluido', texto: 'Respondido' },
  { valor: 'rejeitado', texto: 'Sem ficha' },
  { valor: 'pendente', texto: 'Pendente' },
];

export default async function pedido(alvo, ctx) {
  const id = ctx.param;
  const t = criarTela(alvo, { d: null, erro: null, carregando: true, resultado: 'concluido', resposta: '', inicial: null, enviando: false, erroEnvio: null }, desenhar);

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      const [pedidos, usuarios] = await Promise.all([listarPedidos(), listarUsuarios().catch(() => [])]);
      const p = pedidos.find((x) => x._id === id);
      if (!p) throw Object.assign(new Error('Pedido não encontrado. Ele pode ter sido removido.'), { status: 404 });
      const dono = usuarios.find((u) => u.uid === p.uid);
      ctx.contadores({ pedidos: pedidos.filter((x) => situacaoDoPedido(x.status) === 'aguardando').length });
      const resultado = situacaoDoPedido(p.status) === 'sem-ficha' ? 'rejeitado' : 'concluido';
      const resposta = p.resposta ?? '';
      t.mudar({
        d: { p, dono: dono ? nomeDoUsuario(dono) : null, email: dono?.email ?? null, foto: dono?.photoUrl ?? null },
        resultado,
        resposta,
        inicial: { resultado, resposta },
        carregando: false,
      });
    } catch (e) {
      t.mudar({ erro: mensagemDeErro(e), carregando: false });
    }
  }

  const temMudancas = () => {
    const s = t.estado;
    return !!s.inicial && !s.enviando && (s.resultado !== s.inicial.resultado || s.resposta.trim() !== s.inicial.resposta.trim());
  };

  async function enviar() {
    const s = t.estado;
    if (!s.d) return;
    if (s.resultado === 'concluido' && !s.resposta.trim()) {
      t.mudar({ erroEnvio: 'Escreva a resposta ou o link da ficha para quem pediu.' });
      return;
    }
    t.mudar({ enviando: true, erroEnvio: null });
    try {
      await responderPedido(s.d.p._id, { status: s.resultado, resposta: s.resposta.trim(), motorDados: s.d.p.motorDados ?? {} });
      avisar(s.resultado === 'concluido' ? 'Resposta enviada.' : s.resultado === 'rejeitado' ? 'Marcado como sem ficha.' : 'Pedido voltou para pendente.');
      t.mudar({ inicial: { resultado: s.resultado, resposta: s.resposta.trim() } });
      ctx.ir('pedidos');
    } catch (e) {
      t.mudar({ erroEnvio: mensagemDeErro(e, 'Não foi possível salvar a resposta. Tente de novo.'), enviando: false });
    }
  }

  function desenhar(s) {
    const migalha = [{ texto: 'Pedidos de ficha', href: '#/pedidos' }, { texto: 'Pedido' }];
    if (!s.d) return [cabecalho({ migalha, titulo: 'Pedido de ficha' }), s.erro ? falhaAoCarregar(s.erro, carregar) : esqueleto(8)];
    const { p, dono, email } = s.d;
    const m = p.motorDados ?? {};
    const conhecidos = Object.keys(ROTULOS).filter((k) => simples(m[k]));
    const outros = Object.keys(m).filter((k) => !ROTULOS[k] && simples(m[k]) && k !== 'fotosUrls');
    const fotos = Array.isArray(m.fotosUrls) ? m.fotosUrls.filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)) : [];
    const sit = situacaoDoPedido(p.status);
    return [
      cabecalho({
        migalha,
        titulo: String(m.modelo || 'Pedido sem modelo'),
        texto: p.createdAt ? `Pedido em ${dataBR(p.createdAt)} às ${horaBR(p.createdAt)}` : undefined,
        acoes: selo(TEXTO_PEDIDO[sit], { forte: sit === 'aguardando' }),
      }),
      h(
        'div',
        { class: 'grade grade-2' },
        h(
          'div',
          null,
          cartao({
            titulo: 'Quem pediu',
            corpo: dados([
              ['Nome', dono && p.uid ? h('a', { href: `#/usuario/${encodeURIComponent(p.uid)}` }, dono) : 'Usuário não encontrado'],
              ['E-mail', email],
            ]),
          }),
          cartao({
            titulo: 'Motor',
            corpo:
              conhecidos.length + outros.length === 0
                ? vazio({ ic: 'motor', titulo: 'Sem dados', texto: 'O pedido veio sem dados do motor.' })
                : dados([...conhecidos.map((k) => [ROTULOS[k], valorLegivel(k, m[k])]), ...outros.map((k) => [rotuloDaChave(k), String(m[k])])]),
          }),
          fotos.length
            ? cartao({
                titulo: 'Fotos enviadas',
                sub: `${fotos.length} ${fotos.length === 1 ? 'foto' : 'fotos'}`,
                corpo: h(
                  'div',
                  { class: 'miniaturas' },
                  fotos.map((u, i) =>
                    h(
                      'button',
                      { type: 'button', class: 'miniatura', 'aria-label': `Foto ${i + 1} de ${fotos.length}`, onClick: () => verFoto(u, `Foto ${i + 1} de ${fotos.length}`) },
                      h('img', { src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
                    ),
                  ),
                ),
              })
            : null,
          p.observacoes ? cartao({ titulo: 'Observações do usuário', corpo: h('div', { class: 'cartao-corpo', style: { whiteSpace: 'pre-line' } }, p.observacoes) }) : null,
        ),
        cartao({
          titulo: 'Resposta',
          sub: 'Quem pediu vê este texto no aviso do app',
          corpo: h(
            'div',
            { class: 'cartao-corpo form' },
            segmentado(RESULTADOS, s.resultado, (resultado) => t.mudar({ resultado, erroEnvio: null }), 'Resultado'),
            campo({
              rotulo: s.resultado === 'rejeitado' ? 'Motivo (aparece para o usuário)' : 'Resposta ou link da ficha',
              chave: 'resposta',
              linhas: 7,
              max: 2000,
              valor: s.resposta,
              aoDigitar: (v) => {
                t.estado.resposta = v;
                if (t.estado.erroEnvio) t.mudar({ erroEnvio: null });
              },
              ajuda: 'Ponha aqui o link, o prazo e qualquer recado.',
            }),
            s.erroEnvio ? aviso(s.erroEnvio, { tipo: 'erro' }) : null,
            botao(s.enviando ? 'Salvando…' : 'Salvar resposta', { tipo: 'primario', largo: true, carregando: s.enviando, onClick: enviar }),
          ),
        }),
      ),
    ];
  }

  t.redesenhar();
  await carregar();
  return { temMudancas, sair: () => (t.vivo = false) };
}
