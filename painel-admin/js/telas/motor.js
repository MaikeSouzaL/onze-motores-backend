/**
 * Cadastro e edição de motor pelo painel (as mesmas etapas do app numa página só: placa, núcleo, enrolamento,
 * ligação, observações e fotos). O motor novo fica na conta do admin. Ao editar, só o que mudou vai para o servidor.
 * Motor do app antigo (sem `bobinagem`): o enrolamento está só em texto e o painel mostra sem mexer.
 */

import { criarMotor, atualizarMotor, excluirMotor, enviarArquivo, lerMotor } from '../api.js';
import { h, criarTela, cabecalho, cartao, botao, campo, segmentado, filtros, linhaInterruptor, aviso, dados, esqueleto, falhaAoCarregar, confirmar, avisar, verFoto, icone } from '../ui.js';
import { dataBR, fotoReduzida, mensagemDeErro, plural } from '../util.js';
import {
  CAMADAS,
  NOME_PARTIDA,
  POLOS,
  PONTAS,
  RAMOS,
  MAX_FOTOS_MOTOR,
  MAX_ETIQUETAS,
  MAX_LETRAS_ETIQUETA,
  apenasNumero,
  formVazio,
  formDeMotor,
  formParaDuplicar,
  limparEtiquetas,
  mudancasDoMotor,
  payloadDeForm,
  polosDaRotacao,
  validar,
} from '../motorForm.js';
import { nomeDoMotor } from './motores.js';

const LADO_MAXIMO = 1600;
const MAX_IMAGEM = 6 * 1024 * 1024;
const MAX_PDF = 15 * 1024 * 1024;

/** Abre o seletor de arquivo do navegador e devolve o arquivo escolhido (ou null). */
function escolherArquivo(aceita) {
  return new Promise((resolver) => {
    const entrada = h('input', { type: 'file', accept: aceita, style: { display: 'none' } });
    entrada.addEventListener('change', () => {
      resolver(entrada.files?.[0] ?? null);
      entrada.remove();
    });
    entrada.addEventListener('cancel', () => {
      resolver(null);
      entrada.remove();
    });
    document.body.append(entrada);
    entrada.click();
  });
}

/** Foto reduzida para até 1600 px no lado maior, em JPEG (como o app faz antes de enviar). */
export async function fotoEmBase64(arquivo) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(arquivo.type)) throw new Error('Escolha uma foto em JPG ou PNG.');
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((ok, falha) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => falha(new Error('Não foi possível abrir esta foto. Tente uma foto em JPG ou PNG.'));
      i.src = url;
    });
    const escala = Math.min(1, LADO_MAXIMO / Math.max(img.naturalWidth, img.naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(img.naturalWidth * escala));
    tela.height = Math.max(1, Math.round(img.naturalHeight * escala));
    const c = tela.getContext('2d');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, tela.width, tela.height);
    c.drawImage(img, 0, 0, tela.width, tela.height);
    const base64 = tela.toDataURL('image/jpeg', 0.85).split(',')[1] ?? '';
    if (base64.length * 0.75 > MAX_IMAGEM) throw new Error('A foto passou de 6 MB mesmo reduzida. Escolha outra.');
    return base64;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function arquivoEmBase64(arquivo) {
  return new Promise((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => falha(new Error('Não foi possível ler o arquivo.'));
    r.readAsDataURL(arquivo);
  });
}

const nomeDoArquivo = (arquivo, padrao) => (arquivo.name || padrao).replace(/[\\/]/g, '-').slice(0, 120);

/** Lista de bobinas: "Passo 1:" e espiras por linha (o trifásico usa uma espira só para todas). */
function linhasDePasso({ itens, comEspiras, erros, prefixo, aoMudar, desabilitado }) {
  return h(
    'div',
    { class: 'passos-bobina' },
    itens.map((p, i) =>
      h(
        'div',
        { class: 'passo-bobina' },
        campo({
          rotulo: `Passo 1:`,
          chave: `${prefixo}-x-${i}`,
          valor: comEspiras ? p.x : p,
          modo: 'numeric',
          max: 4,
          erro: erros[`${prefixo === 'aux' ? 'aux' : 'passo'}${i}`],
          desabilitado,
          aoDigitar: (v, e) => {
            const x = apenasNumero(v);
            if (x !== v) e.currentTarget.value = x;
            aoMudar(itens.map((q, j) => (j === i ? (comEspiras ? { ...q, x } : x) : q)));
          },
        }),
        comEspiras
          ? campo({
              rotulo: 'Espiras',
              chave: `${prefixo}-e-${i}`,
              valor: p.e,
              modo: 'numeric',
              max: 5,
              desabilitado,
              aoDigitar: (v, e) => {
                const x = apenasNumero(v);
                if (x !== v) e.currentTarget.value = x;
                aoMudar(itens.map((q, j) => (j === i ? { ...q, e: x } : q)));
              },
            })
          : null,
        itens.length > 1
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-icone tirar-passo',
                'aria-label': `Tirar a bobina ${i + 1}`,
                title: 'Tirar esta bobina',
                disabled: desabilitado,
                onClick: () => aoMudar(itens.filter((_, j) => j !== i)),
              },
              icone('lixeira'),
            )
          : null,
      ),
    ),
    itens.length < 12 ? botao('Adicionar bobina', { tipo: 'texto', ic: 'mais', pequeno: true, desabilitado, onClick: () => aoMudar([...itens, comEspiras ? { x: '', e: '' } : '']) }) : null,
  );
}

function camposDeFio({ fio, prefixo, aoMudar, desabilitado }) {
  return h(
    'div',
    { class: 'form-linha' },
    campo({
      rotulo: 'Fios em paralelo',
      chave: `${prefixo}-k`,
      valor: fio.k,
      modo: 'numeric',
      max: 2,
      desabilitado,
      aoDigitar: (v, e) => {
        const k = apenasNumero(v);
        if (k !== v) e.currentTarget.value = k;
        aoMudar({ ...fio, k });
      },
    }),
    campo({
      rotulo: 'Bitola',
      chave: `${prefixo}-awg`,
      valor: fio.awg,
      unidade: 'AWG',
      modo: 'numeric',
      max: 2,
      desabilitado,
      ajuda: !fio.awg && fio.mm ? `Guardado em ${String(fio.mm).replace('.', ',')} mm. Digite a bitola para trocar.` : undefined,
      aoDigitar: (v, e) => {
        const awg = apenasNumero(v);
        if (awg !== v) e.currentTarget.value = awg;
        aoMudar({ ...fio, awg, mm: awg ? undefined : fio.mm });
      },
    }),
  );
}

function rotuloDeGrupo(texto, extra) {
  return h('div', { class: 'rotulo-grupo' }, h('span', { class: 'rotulo' }, texto), extra ?? null);
}

export default async function motor(alvo, ctx) {
  const novo = ctx.param === 'novo';
  const de = novo ? ctx.query.get('de') : null;
  const t = criarTela(
    alvo,
    {
      carregando: !novo || !!de,
      erro: null,
      motor: null,
      dono: null,
      temDesenhoAntigo: false,
      inicial: formVazio(),
      f: formVazio(),
      erros: {},
      tentou: false,
      salvando: false,
      excluindo: false,
      enviando: {},
    },
    desenhar,
  );
  let salvo = false;

  async function carregar() {
    t.mudar({ carregando: true, erro: null });
    try {
      if (novo) {
        const r = await lerMotor(de);
        const f = formParaDuplicar(formDeMotor(r.motor));
        t.mudar({ carregando: false, f, inicial: formVazio(), motor: null, dono: null });
        return;
      }
      const r = await lerMotor(ctx.param);
      const inicial = formDeMotor(r.motor);
      t.mudar({ carregando: false, motor: r.motor, dono: r.dono, temDesenhoAntigo: !!r.temDesenhoAntigo, inicial, f: structuredClone(inicial), erros: {}, tentou: false });
    } catch (e) {
      t.mudar({ carregando: false, erro: e.status === 404 ? 'Este motor não existe mais. Ele pode ter sido apagado no app.' : mensagemDeErro(e) });
    }
  }

  const soPlaca = () => !novo && !!t.estado.motor && !t.estado.motor.bobinagem;
  const mudancas = (s = t.estado) => (novo ? null : mudancasDoMotor(s.inicial, s.f, { original: s.motor?.bobinagem ?? null, soPlaca: soPlaca() }));
  const sujo = (s = t.estado) => (novo ? JSON.stringify(s.f) !== JSON.stringify(s.inicial) : Object.keys(mudancas(s)).length > 0);

  /** Muda o formulário; depois de uma tentativa de salvar, os erros acompanham o que é digitado. */
  function setF(parcial) {
    t.mudar((s) => {
      const f = { ...s.f, ...parcial };
      return { f, erros: s.tentou ? validar(f) : {} };
    });
  }

  async function salvar() {
    const s = t.estado;
    const erros = validar(s.f);
    if (Object.keys(erros).length) {
      t.mudar({ erros, tentou: true });
      avisar('Há campos para corrigir.', { erro: true });
      requestAnimationFrame(() => alvo.querySelector('.com-erro')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    if (Object.values(s.enviando).some(Boolean)) {
      avisar('Espere terminar o envio das fotos.', { erro: true });
      return;
    }
    t.mudar({ salvando: true });
    try {
      if (novo) {
        const r = await criarMotor(payloadDeForm(s.f));
        const id = r?.motor?.id;
        salvo = true;
        avisar('Motor cadastrado na sua conta.');
        if (id) ctx.ir(`motor/${encodeURIComponent(id)}`);
        else ctx.ir('motores');
        return;
      }
      const corpo = mudancas(s);
      if (!Object.keys(corpo).length) {
        t.mudar({ salvando: false });
        avisar('Nada mudou.');
        return;
      }
      await atualizarMotor(s.motor.id, corpo);
      const r = await lerMotor(s.motor.id).catch(() => null);
      if (r) {
        const inicial = formDeMotor(r.motor);
        t.mudar({ salvando: false, motor: r.motor, dono: r.dono, inicial, f: structuredClone(inicial), erros: {}, tentou: false });
      } else {
        t.mudar((x) => ({ salvando: false, inicial: structuredClone(x.f), erros: {}, tentou: false }));
      }
      avisar('Motor salvo.');
    } catch (e) {
      t.mudar({ salvando: false });
      avisar(mensagemDeErro(e, novo ? 'Não foi possível cadastrar agora. Nada foi salvo.' : 'Não foi possível salvar agora. Nada foi alterado.'), { erro: true });
    }
  }

  async function apagar() {
    const s = t.estado;
    const deOutro = s.motor?.uid !== ctx.eu?.uid;
    const ok = await confirmar({
      titulo: 'Apagar este motor?',
      texto: deOutro
        ? `O motor sai da conta de ${s.dono?.nome || s.dono?.email || 'outra pessoa'} e de todos que o veem. Não tem volta.`
        : 'O motor sai da sua conta e de todos que o veem. Não tem volta.',
      ok: 'Apagar motor',
      cancelar: 'Voltar',
      perigo: true,
    });
    if (!ok) return;
    t.mudar({ excluindo: true });
    try {
      await excluirMotor(s.motor.id);
      salvo = true;
      avisar('Motor apagado.');
      ctx.ir('motores');
    } catch (e) {
      t.mudar({ excluindo: false });
      avisar(mensagemDeErro(e, 'Não foi possível apagar agora. O motor continua guardado.'), { erro: true });
    }
  }

  /* ---------- fotos e PDF ---------- */

  async function enviarFoto(tipo) {
    const arquivo = await escolherArquivo('image/jpeg,image/png,image/webp');
    if (!arquivo || !t.vivo) return;
    const marca = `${tipo}-${Date.now()}`;
    t.mudar((s) => ({ enviando: { ...s.enviando, [marca]: tipo } }));
    try {
      const base64 = await fotoEmBase64(arquivo);
      const r = await enviarArquivo({ base64, mime: 'image/jpeg', nome: nomeDoArquivo(arquivo, 'foto.jpg').replace(/\.\w+$/, '.jpg'), finalidade: tipo === 'placa' ? 'motor-placa' : 'motor-foto' });
      if (!t.vivo) return;
      if (tipo === 'placa') setF({ fotoPlaca: r.url });
      else setF({ fotos: [...t.estado.f.fotos, r.url] });
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar a foto. Tente de novo.'), { erro: true });
    } finally {
      t.mudar((s) => {
        const enviando = { ...s.enviando };
        delete enviando[marca];
        return { enviando };
      });
    }
  }

  async function enviarPdf() {
    const arquivo = await escolherArquivo('application/pdf');
    if (!arquivo || !t.vivo) return;
    if (arquivo.type !== 'application/pdf') return avisar('Escolha um arquivo PDF.', { erro: true });
    if (arquivo.size > MAX_PDF) return avisar('O PDF passou de 15 MB. Escolha um menor.', { erro: true });
    t.mudar((s) => ({ enviando: { ...s.enviando, pdf: 'pdf' } }));
    try {
      const base64 = await arquivoEmBase64(arquivo);
      const nome = nomeDoArquivo(arquivo, 'motor.pdf');
      const r = await enviarArquivo({ base64, mime: 'application/pdf', nome, finalidade: 'motor-pdf' });
      if (t.vivo) setF({ pdfUrl: r.url, pdfNome: nome, pdfId: r.id ? String(r.id) : null });
    } catch (e) {
      avisar(mensagemDeErro(e, 'Não foi possível enviar o PDF. Tente de novo.'), { erro: true });
    } finally {
      t.mudar((s) => {
        const enviando = { ...s.enviando };
        delete enviando.pdf;
        return { enviando };
      });
    }
  }

  /* ---------- desenho ---------- */

  function cartaoPlaca(s, f, e) {
    const travado = soPlaca();
    return cartao({
      titulo: 'Placa',
      sub: 'O que está escrito na placa do motor.',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        h(
          'div',
          { class: 'form-linha' },
          h(
            'div',
            { class: 'campo' },
            h('span', { class: 'rotulo' }, 'Fase'),
            segmentado(
              [
                { valor: 'tri', texto: 'Trifásico', desabilitado: travado },
                { valor: 'mono', texto: 'Monofásico', desabilitado: travado },
              ],
              f.fase,
              (fase) => setF({ fase }),
              'Fase',
            ),
          ),
          h(
            'div',
            { class: 'campo' },
            h('span', { class: 'rotulo' }, 'Frequência'),
            segmentado(
              [
                { valor: '60', texto: '60 Hz' },
                { valor: '50', texto: '50 Hz' },
              ],
              f.frequencia,
              (frequencia) => setF({ frequencia }),
              'Frequência',
            ),
          ),
        ),
        h(
          'div',
          { class: 'form-linha' },
          campo({ rotulo: 'Marca', chave: 'marca', valor: f.marca, placeholder: 'Ex.: WEG', max: 200, erro: e.marca, aoDigitar: (marca) => setF({ marca }) }),
          campo({ rotulo: 'Modelo', chave: 'modelo', valor: f.modelo, placeholder: 'Ex.: 80 ou 90L', max: 200, aoDigitar: (modelo) => setF({ modelo }) }),
        ),
        h(
          'div',
          { class: 'form-linha' },
          campo({
            rotulo: 'Potência',
            chave: 'potencia',
            valor: f.potencia,
            unidade: 'cv',
            max: 20,
            erro: e.potencia,
            ajuda: 'Use 1,5 ou 1/3.',
            aoDigitar: (v, ev) => {
              const potencia = v.replace(/[^0-9,./]/g, '');
              if (potencia !== v) ev.currentTarget.value = potencia;
              setF({ potencia });
            },
          }),
          campo({
            rotulo: 'Rotação',
            chave: 'rotacao',
            valor: f.rotacao,
            unidade: 'rpm',
            placeholder: '1750',
            max: 20,
            ajuda: 'Em motor de duas velocidades, separe com barra.',
            aoDigitar: (v, ev) => {
              const rotacao = v.replace(/[^0-9/]/g, '');
              if (rotacao !== v) ev.currentTarget.value = rotacao;
              setF({ rotacao });
            },
          }),
        ),
        h(
          'div',
          { class: 'form-linha' },
          campo({
            rotulo: 'Tensão',
            chave: 'voltagem',
            valor: f.voltagem,
            unidade: 'V',
            placeholder: '220/380',
            max: 60,
            ajuda: 'Em motor de duas tensões, separe com barra.',
            aoDigitar: (v, ev) => {
              const voltagem = v.replace(/[^0-9/ eV.,-]/g, '');
              if (voltagem !== v) ev.currentTarget.value = voltagem;
              setF({ voltagem });
            },
          }),
          campo({
            rotulo: 'Corrente',
            chave: 'amperagem',
            valor: f.amperagem,
            unidade: 'A',
            max: 60,
            ajuda: 'Em motor de duas tensões, separe com barra.',
            aoDigitar: (v, ev) => {
              const amperagem = v.replace(/[^0-9,./ -]/g, '');
              if (amperagem !== v) ev.currentTarget.value = amperagem;
              setF({ amperagem });
            },
          }),
        ),
      ),
    });
  }

  function cartaoNucleo(f, e) {
    const sugerido = f.rotacao && !f.polos ? polosDaRotacao(f.rotacao, f.frequencia) : 0;
    const polos = POLOS.map(String);
    if (f.polos && !polos.includes(f.polos)) polos.push(f.polos);
    const decimal = (k, rotulo, unidade = 'mm') =>
      campo({
        rotulo,
        chave: k,
        valor: f[k],
        unidade,
        modo: 'decimal',
        max: 8,
        aoDigitar: (v, ev) => {
          const x = apenasNumero(v, true);
          if (x !== v) ev.currentTarget.value = x;
          setF({ [k]: x });
        },
      });
    return cartao({
      titulo: 'Núcleo',
      sub: 'Polos, ranhuras e medidas do estator.',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        h(
          'div',
          { class: ['campo', e.polos && 'com-erro'] },
          rotuloDeGrupo('Polos', sugerido ? botao(`Pela rotação: ${sugerido} polos`, { tipo: 'texto', pequeno: true, onClick: () => setF({ polos: String(sugerido) }) }) : null),
          filtros(
            polos.map((p) => ({ valor: p, texto: p })),
            f.polos,
            (p) => setF({ polos: f.polos === p ? '' : p }),
            'Polos',
          ),
          e.polos ? h('div', { class: 'campo-erro' }, e.polos) : null,
        ),
        h(
          'div',
          { class: 'form-linha' },
          campo({
            rotulo: 'Ranhuras (canal)',
            chave: 'ranhuras',
            valor: f.ranhuras,
            modo: 'numeric',
            max: 3,
            erro: e.ranhuras,
            ajuda: 'Conte as ranhuras do estator.',
            aoDigitar: (v, ev) => {
              const ranhuras = apenasNumero(v);
              if (ranhuras !== v) ev.currentTarget.value = ranhuras;
              setF({ ranhuras });
            },
          }),
          decimal('diametro', 'Diâmetro interno'),
          decimal('pacote', 'Comprimento do pacote'),
        ),
        rotuloDeGrupo('Ranhura'),
        h('div', { class: 'form-linha' }, decimal('sb', 'Fundo'), decimal('st', 'Boca'), decimal('sh', 'Altura')),
      ),
    });
  }

  function cartaoEnrolamento(f, e) {
    if (f.fase === 'mono') {
      return cartao({
        titulo: 'Enrolamento',
        sub: 'Passos e espiras de cada bobina, do principal e do auxiliar.',
        corpo: h(
          'div',
          { class: 'cartao-corpo form' },
          rotuloDeGrupo('Enrolamento principal (trabalho)'),
          linhasDePasso({ itens: f.principal, comEspiras: true, erros: e, prefixo: 'principal', aoMudar: (principal) => setF({ principal }) }),
          rotuloDeGrupo('Fio do principal'),
          camposDeFio({ fio: f.fioPrincipal, prefixo: 'fio-principal', aoMudar: (fioPrincipal) => setF({ fioPrincipal }) }),
          h('hr', { class: 'divisor' }),
          rotuloDeGrupo('Enrolamento auxiliar (partida)'),
          linhasDePasso({ itens: f.aux, comEspiras: true, erros: e, prefixo: 'aux', aoMudar: (aux) => setF({ aux }) }),
          rotuloDeGrupo('Fio do auxiliar'),
          camposDeFio({ fio: f.fioAux, prefixo: 'fio-aux', aoMudar: (fioAux) => setF({ fioAux }) }),
        ),
      });
    }
    return cartao({
      titulo: 'Enrolamento',
      sub: 'Tipo, passos das bobinas, espiras e fio.',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        h(
          'div',
          { class: 'campo' },
          rotuloDeGrupo('Tipo de enrolamento'),
          filtros(CAMADAS, f.camada, (camada) => setF({ camada }), 'Tipo de enrolamento'),
        ),
        rotuloDeGrupo('Passos das bobinas'),
        linhasDePasso({ itens: f.passosTri, comEspiras: false, erros: e, prefixo: 'tri', aoMudar: (passosTri) => setF({ passosTri }) }),
        h(
          'div',
          { class: 'form-linha' },
          campo({
            rotulo: 'Espiras por bobina',
            chave: 'espirasTri',
            valor: f.espirasTri,
            modo: 'numeric',
            max: 5,
            aoDigitar: (v, ev) => {
              const espirasTri = apenasNumero(v);
              if (espirasTri !== v) ev.currentTarget.value = espirasTri;
              setF({ espirasTri });
            },
          }),
        ),
        rotuloDeGrupo('Fio'),
        camposDeFio({ fio: f.fioTri, prefixo: 'fio-tri', aoMudar: (fioTri) => setF({ fioTri }) }),
      ),
    });
  }

  function cartaoLigacao(f) {
    if (f.fase === 'mono') {
      const precisaCap = f.partida === 'cp' || f.partida === 'psc' || f.partida === 'c2';
      return cartao({
        titulo: 'Partida e cabos',
        sub: 'Como o monofásico parte e como saem os cabos.',
        corpo: h(
          'div',
          { class: 'cartao-corpo form' },
          rotuloDeGrupo('Tipo de partida'),
          h(
            'div',
            { class: 'opcoes-partida', role: 'radiogroup', 'aria-label': 'Tipo de partida' },
            Object.entries(NOME_PARTIDA).map(([v, p]) =>
              h(
                'button',
                { type: 'button', role: 'radio', class: 'opcao', 'aria-checked': f.partida === v ? 'true' : 'false', onClick: () => setF({ partida: v }) },
                h('b', null, p.titulo, f.partida === v ? icone('ok', { width: 16, height: 16 }) : null),
                h('span', null, p.texto),
              ),
            ),
          ),
          precisaCap
            ? h(
                'div',
                { class: 'form-linha' },
                campo({ rotulo: 'Capacitor', chave: 'capacitor', valor: f.capacitor, placeholder: 'Ex.: 40 µF 250 V', max: 60, aoDigitar: (capacitor) => setF({ capacitor }) }),
              )
            : null,
          h(
            'div',
            { class: 'form-linha' },
            h(
              'div',
              { class: 'campo' },
              h('span', { class: 'rotulo' }, 'Rede'),
              segmentado(
                [
                  { valor: 'fn', texto: 'Fase e neutro' },
                  { valor: 'ff', texto: 'Duas fases' },
                ],
                f.rede,
                (rede) => setF({ rede }),
                'Rede',
              ),
            ),
            h(
              'div',
              { class: 'campo' },
              h('span', { class: 'rotulo' }, 'Cabos de saída'),
              segmentado(
                [
                  { valor: '6', texto: '6 cabos' },
                  { valor: '4', texto: '4 cabos' },
                  { valor: '2', texto: '2 cabos' },
                ],
                ['6', '4', '2'].includes(f.saida) ? f.saida : '6',
                (saida) => setF({ saida }),
                'Cabos de saída',
              ),
            ),
          ),
          h(
            'div',
            { class: 'linha-solta' },
            linhaInterruptor({
              titulo: 'Motor bivolt',
              texto: 'Duas metades do principal que ligam em série ou em paralelo.',
              ligado: f.bivolt,
              chave: 'bivolt',
              aoMudar: (bivolt) => setF({ bivolt }),
            }),
          ),
          campo({
            rotulo: 'Anotação da ligação',
            chave: 'ligacaoMono',
            valor: f.ligacaoMono,
            placeholder: 'Ex.: série em 220 V',
            max: 120,
            ajuda: 'Opcional. Aparece em “Ligação” na ficha e no PDF.',
            aoDigitar: (ligacaoMono) => setF({ ligacaoMono }),
          }),
        ),
      });
    }
    return cartao({
      titulo: 'Ligação',
      sub: 'Triângulo ou estrela, pontas na caixa e ramos em paralelo.',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        h(
          'div',
          { class: 'form-linha' },
          h(
            'div',
            { class: 'campo' },
            h('span', { class: 'rotulo' }, 'Ligação'),
            segmentado(
              [
                { valor: 'D', texto: 'Triângulo' },
                { valor: 'Y', texto: 'Estrela' },
              ],
              f.ligacao,
              (ligacao) => setF({ ligacao }),
              'Ligação',
            ),
          ),
          h(
            'div',
            { class: 'campo' },
            h('span', { class: 'rotulo' }, 'Pontas na caixa'),
            segmentado(
              PONTAS.map((p) => ({ valor: p, texto: p })),
              f.pontas,
              (pontas) => setF({ pontas }),
              'Pontas na caixa',
            ),
          ),
          h(
            'div',
            { class: 'campo' },
            h('span', { class: 'rotulo' }, 'Ramos em paralelo'),
            segmentado(
              RAMOS.map((p) => ({ valor: p, texto: p })),
              f.ramos,
              (ramos) => setF({ ramos }),
              'Ramos em paralelo',
            ),
          ),
        ),
      ),
    });
  }

  /** Motor do app antigo: o enrolamento guardado em texto, só para ler. */
  function cartaoEnrolamentoAntigo(m) {
    const aux = m.auxiliar && typeof m.auxiliar === 'object' ? m.auxiliar : {};
    return cartao({
      titulo: 'Núcleo e enrolamento',
      sub: 'Como o app antigo guardou (só leitura aqui).',
      corpo: h(
        'div',
        { class: 'cartao-corpo' },
        dados([
          ['Fase', m.fase],
          ['Ranhuras (canal)', m.canal],
          ['Diâmetro interno', m.diametro],
          ['Comprimento do pacote', m.pacote],
          ['Área', m.area],
          ['Grupos por fase', m.gruposPorFase],
          ['Bobinas por grupo', m.bobinasPorGrupo],
          ['Condutores por ranhura', m.condutorPorRanhura],
          ['Passo', m.passe],
          ['Espiras', m.espiras],
          ['Fio', m.bitolaFio],
          ['Ligação', m.ligacao],
          m.possuiAuxiliar ? ['Auxiliar: passo', aux.passe] : null,
          m.possuiAuxiliar ? ['Auxiliar: espiras', aux.espiras] : null,
          m.possuiAuxiliar ? ['Auxiliar: fio', aux.fio] : null,
          m.possuiAuxiliar ? ['Capacitor', aux.capacitor] : null,
        ]),
      ),
    });
  }

  function cartaoObservacoes(f) {
    const incluir = () => {
      const novas = limparEtiquetas([...f.etiquetas, ...f.etiquetaNova.split(',')]);
      setF({ etiquetas: novas, etiquetaNova: '' });
    };
    const cheio = f.etiquetas.length >= MAX_ETIQUETAS;
    return cartao({
      titulo: 'Observações e etiquetas',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        campo({
          rotulo: 'Observações',
          chave: 'observacoes',
          valor: f.observacoes,
          linhas: 4,
          max: 5000,
          placeholder: 'Ex.: motor de bomba, enrolamento original',
          ortografia: true,
          aoDigitar: (observacoes) => setF({ observacoes }),
        }),
        h(
          'div',
          { class: 'campo' },
          h('label', { for: 'etiqueta-nova' }, 'Etiquetas'),
          f.etiquetas.length
            ? h(
                'div',
                { class: 'etiquetas' },
                f.etiquetas.map((et) =>
                  h(
                    'span',
                    { class: 'etiqueta' },
                    et,
                    h(
                      'button',
                      { type: 'button', 'aria-label': `Tirar a etiqueta ${et}`, onClick: () => setF({ etiquetas: f.etiquetas.filter((x) => x !== et) }) },
                      icone('fechar', { width: 14, height: 14 }),
                    ),
                  ),
                ),
              )
            : null,
          h(
            'div',
            { class: 'etiqueta-entrada' },
            h(
              'div',
              { class: 'campo-caixa' },
              h('input', {
                id: 'etiqueta-nova',
                chave: 'etiqueta-nova',
                type: 'text',
                value: f.etiquetaNova,
                maxlength: MAX_LETRAS_ETIQUETA * 3,
                placeholder: cheio ? `Já tem ${MAX_ETIQUETAS} etiquetas` : 'Ex.: bomba, compressor',
                disabled: cheio,
                autocomplete: 'off',
                onInput: (e) => setF({ etiquetaNova: e.currentTarget.value }),
                onKeydown: (e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    incluir();
                  }
                },
              }),
            ),
            botao('Incluir', { ic: 'mais', desabilitado: cheio || !f.etiquetaNova.trim(), onClick: incluir }),
          ),
          h('div', { class: 'campo-ajuda' }, `Ajudam a achar o motor na busca. Separe várias com vírgula. Até ${MAX_ETIQUETAS}, de até ${MAX_LETRAS_ETIQUETA} letras.`),
        ),
      ),
    });
  }

  function miniatura(url, rotulo, aoTirar, desabilitado) {
    return h(
      'div',
      { class: 'miniatura', role: 'group', 'aria-label': rotulo },
      h(
        'button',
        { type: 'button', class: 'miniatura-abrir', 'aria-label': `Ver ${rotulo}`, onClick: () => verFoto(fotoReduzida(url, 1600), rotulo) },
        h('img', { src: fotoReduzida(url, 400), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }),
      ),
      h('button', { type: 'button', class: 'tirar', 'aria-label': `Tirar ${rotulo}`, title: 'Tirar', disabled: desabilitado, onClick: aoTirar }, icone('fechar', { width: 14, height: 14 })),
    );
  }

  function enviandoTile(texto) {
    return h('div', { class: 'miniatura enviando', role: 'status' }, h('span', { class: 'giro' }), h('span', null, texto));
  }

  function cartaoFotos(s, f) {
    const enviandoPlaca = Object.values(s.enviando).includes('placa');
    const enviandoFotos = Object.values(s.enviando).filter((v) => v === 'foto').length;
    const podeMais = f.fotos.length + enviandoFotos < MAX_FOTOS_MOTOR;
    return cartao({
      titulo: 'Fotos e PDF',
      sub: 'As fotos são reduzidas antes de enviar, como no app.',
      corpo: h(
        'div',
        { class: 'cartao-corpo form' },
        rotuloDeGrupo('Foto da placa'),
        h(
          'div',
          { class: 'miniaturas solta' },
          enviandoPlaca
            ? enviandoTile('Enviando')
            : f.fotoPlaca
              ? miniatura(f.fotoPlaca, 'a foto da placa', () => setF({ fotoPlaca: null }))
              : h('button', { type: 'button', class: 'miniatura adicionar', onClick: () => enviarFoto('placa') }, icone('foto'), h('span', null, 'Enviar foto')),
          f.fotoPlaca && !enviandoPlaca ? botao('Trocar', { tipo: 'texto', pequeno: true, onClick: () => enviarFoto('placa') }) : null,
        ),
        rotuloDeGrupo('Fotos do motor', h('span', { class: 'mudo pequeno' }, `${f.fotos.length} de ${MAX_FOTOS_MOTOR}`)),
        h(
          'div',
          { class: 'miniaturas solta' },
          f.fotos.map((url, i) => miniatura(url, `a foto ${i + 1}`, () => setF({ fotos: f.fotos.filter((_, j) => j !== i) }))),
          Array.from({ length: enviandoFotos }, () => enviandoTile('Enviando')),
          podeMais ? h('button', { type: 'button', class: 'miniatura adicionar', onClick: () => enviarFoto('foto') }, icone('mais'), h('span', null, 'Adicionar')) : null,
        ),
        rotuloDeGrupo('PDF do motor'),
        s.enviando.pdf
          ? h('div', { class: 'linha-arquivo', role: 'status' }, h('span', { class: 'giro' }), h('span', null, 'Enviando o PDF'))
          : f.pdfUrl
            ? h(
                'div',
                { class: 'linha-arquivo' },
                icone('info'),
                h('a', { href: f.pdfUrl, target: '_blank', rel: 'noopener' }, f.pdfNome || 'PDF do motor'),
                botao('Trocar', { tipo: 'texto', pequeno: true, onClick: enviarPdf }),
                botao('Tirar', { tipo: 'texto', pequeno: true, onClick: () => setF({ pdfUrl: null, pdfNome: null, pdfId: null }) }),
              )
            : h(
                'div',
                null,
                botao('Anexar PDF', { ic: 'mais', onClick: enviarPdf }),
                h('div', { class: 'campo-ajuda', style: { marginTop: '6px' } }, 'Opcional: catálogo ou esquema do fabricante, até 15 MB.'),
              ),
      ),
    });
  }

  function desenhar(s) {
    const f = s.f;
    const e = s.erros;
    const m = s.motor;
    const nome = novo ? (de ? 'Duplicar motor' : 'Novo motor') : m ? nomeDoMotor(m) : 'Motor';
    const deOutro = !novo && m && m.uid !== ctx.eu?.uid;
    const nomeDono = s.dono?.nome || s.dono?.email || 'uma conta apagada';
    const topo = cabecalho({
      migalha: [{ texto: 'Motores', href: '#/motores' }, { texto: novo ? 'Novo' : 'Editar' }],
      titulo: nome,
      texto: novo
        ? 'O motor fica na sua conta. Quem tiver “Motores de outras contas” ligado em Planos e limites também vê.'
        : m
          ? `${deOutro ? `Da conta de ${nomeDono}` : 'Da sua conta'} · cadastrado em ${dataBR(m.createdAt)} · atualizado em ${dataBR(m.updatedAt)}`
          : undefined,
      acoes:
        !novo && m
          ? [botao('Duplicar', { ic: 'mais', href: `#/motor/novo?de=${encodeURIComponent(m.id)}` }), botao('Apagar', { tipo: 'perigo', ic: 'lixeira', carregando: s.excluindo, onClick: apagar })]
          : undefined,
    });
    if (s.carregando) return [topo, esqueleto(10)];
    if (s.erro) return [topo, falhaAoCarregar(s.erro, carregar)];
    const avisos = [];
    if (deOutro)
      avisos.push(
        aviso(
          h(
            'p',
            null,
            `Este motor é da conta de ${nomeDono}. O que você mudar aqui muda na conta dessa pessoa. `,
            s.dono?.uid ? h('a', { href: `#/usuario/${encodeURIComponent(s.dono.uid)}` }, 'Ver a pessoa') : null,
          ),
          { tipo: 'alerta' },
        ),
      );
    if (de) avisos.push(aviso('Cópia de outro motor, sem as fotos e o PDF. Confira os dados e cadastre.'));
    if (soPlaca())
      avisos.push(
        aviso(
          'Motor do app antigo: o núcleo e o enrolamento estão só em texto. Aqui dá para mudar a placa, as observações, as etiquetas, as fotos e o PDF. Para mudar o enrolamento, abra o motor no app e toque em Editar.',
          { tipo: 'alerta' },
        ),
      );
    if (s.temDesenhoAntigo) avisos.push(aviso('Este motor tem o desenho de ligação feito à mão no app antigo. O painel não mostra nem muda esse desenho; ele continua guardado.'));

    const nMudancas = novo ? 0 : Object.keys(mudancas(s)).length;
    const erros = Object.keys(e).length;
    const enviando = Object.values(s.enviando).some(Boolean);
    const mostrarBarra = novo || nMudancas > 0 || erros > 0;
    return [
      topo,
      avisos.length ? h('div', { class: 'pilha-avisos' }, avisos) : null,
      h(
        'div',
        { class: 'grade grade-motor' },
        h('div', { class: 'coluna' }, cartaoPlaca(s, f, e), soPlaca() ? cartaoEnrolamentoAntigo(m) : [cartaoNucleo(f, e), cartaoEnrolamento(f, e), cartaoLigacao(f)]),
        h('div', { class: 'coluna' }, cartaoFotos(s, f), cartaoObservacoes(f)),
      ),
      mostrarBarra
        ? h(
            'div',
            { class: ['barra-salvar', erros > 0 && 'erro'] },
            h(
              'span',
              null,
              erros > 0 ? `${plural(erros, 'campo para corrigir', 'campos para corrigir')}.` : enviando ? 'Enviando arquivo…' : novo ? 'O motor fica na sua conta.' : 'Há mudanças para salvar.',
            ),
            h(
              'div',
              { style: { display: 'flex', gap: '8px' } },
              novo
                ? botao('Cancelar', { tipo: 'texto', href: '#/motores' })
                : botao('Descartar', { tipo: 'texto', desabilitado: s.salvando, onClick: () => t.mudar((x) => ({ f: structuredClone(x.inicial), erros: {}, tentou: false })) }),
              botao(novo ? 'Cadastrar motor' : 'Salvar', { tipo: 'primario', carregando: s.salvando, desabilitado: enviando, onClick: salvar }),
            ),
          )
        : null,
    ];
  }

  t.redesenhar();
  if (!novo || de) await carregar();
  return {
    temMudancas: () => !salvo && !t.estado.carregando && !t.estado.erro && sujo(),
    sair: () => (t.vivo = false),
  };
}
