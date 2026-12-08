/**
 * Quem é administrador: o dono do painel (PAINEL_DONO_EMAIL no .env) e os e-mails que ele liberou no painel
 * (coleção acessospainel). Pedido do dono em 05/12/2026: só o e-mail dele entra; quem tentar entrar com outra
 * conta Google aparece no painel para ele aceitar ou recusar.
 *
 * Com o controle ligado, o papel de admin de cada chamada vem daqui, não de User.role: um admin antigo que não está
 * na lista perde o acesso de admin até o dono liberar o e-mail dele. O e-mail só vale confirmado (conta Google, ou
 * e-mail verificado no Firebase), para ninguém criar uma conta com o e-mail do dono sem ser dono dele.
 *
 * Ligado quando PAINEL_DONO_EMAIL tem um e-mail. Em produção fica sempre ligado: sem dono no .env, ninguém é admin.
 * Fora de produção e sem dono (testes antigos, máquina de desenvolvimento) vale o User.role, como antes.
 */
import AcessoPainel from "../models/AcessoPainel.js";
import User from "../models/User.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_PENDENTES = 200;
const VALIDADE_CACHE_MS = 30_000;

export function normalizarEmail(v) {
  const e = typeof v === "string" ? v.trim().toLowerCase() : "";
  return e.length <= 254 && EMAIL.test(e) ? e : null;
}

/** E-mails do dono, lidos do .env a cada chamada (vírgula separa mais de um). */
export function donosDoPainel() {
  return [
    ...new Set(
      String(process.env.PAINEL_DONO_EMAIL || "")
        .split(/[,;\s]+/)
        .map(normalizarEmail)
        .filter(Boolean),
    ),
  ];
}

export function controleLigado() {
  return donosDoPainel().length > 0 || process.env.NODE_ENV === "production";
}

/**
 * Pedido de acesso: quem entra no painel sem ser admin vira pedido para o dono aceitar. Desligado desde 08/12/2026, a
 * pedido do dono: o painel é só da administração, e outra conta só vê que não tem acesso (nada é gravado). A equipe
 * entra pelo e-mail que o dono libera em Acessos. PAINEL_PEDIDOS_DE_ACESSO=1 no .env religa os pedidos.
 */
export function pedidosLigados() {
  return /^(1|true|sim|ligado)$/i.test(String(process.env.PAINEL_PEDIDOS_DE_ACESSO || "").trim());
}

const emailConfirmado = (ident) => (ident?.emailVerificado === true ? normalizarEmail(ident.email) : null);

export function ehDono(ident) {
  const email = emailConfirmado(ident);
  return !!email && donosDoPainel().includes(email);
}

let cache = { em: 0, liberados: new Set() };

/** Depois de mudar a lista: a próxima chamada relê o banco. */
export function esquecerCache() {
  cache = { em: 0, liberados: new Set() };
}

async function liberados() {
  if (Date.now() - cache.em < VALIDADE_CACHE_MS) return cache.liberados;
  const docs = await AcessoPainel.find({ estado: "liberado" }).select("email").lean();
  cache = { em: Date.now(), liberados: new Set(docs.map((d) => d.email)) };
  return cache.liberados;
}

export async function temAcesso(ident) {
  const email = emailConfirmado(ident);
  if (!email) return false;
  if (donosDoPainel().includes(email)) return true;
  return (await liberados()).has(email);
}

/** Papel de cada chamada: com o controle ligado, admin = dono ou e-mail liberado. */
export async function papelEfetivo(papelDoBanco, ident) {
  if (!controleLigado()) return papelDoBanco;
  return (await temAcesso(ident)) ? "admin" : "user";
}

/**
 * Alguém sem acesso entrou no painel com a conta Google: vira pedido para o dono (ou conta mais uma tentativa).
 * Devolve o estado do pedido. Não cria conta no app.
 */
export async function registrarPedido(ident) {
  const email = emailConfirmado(ident);
  if (!email) return null;
  const agora = new Date();
  const dados = {
    ...(ident.nome ? { nome: String(ident.nome).slice(0, 120) } : {}),
    ...(typeof ident.foto === "string" && ident.foto.startsWith("https://") ? { foto: ident.foto.slice(0, 500) } : {}),
    ...(ident.uid ? { uid: String(ident.uid).slice(0, 128) } : {}),
  };
  const existente = await AcessoPainel.findOneAndUpdate({ email }, { $set: { ultimaTentativaEm: agora, ...dados }, $inc: { tentativas: 1 } }, { returnDocument: "after" }).lean();
  if (existente) return existente.estado;
  if ((await AcessoPainel.countDocuments({ estado: "pendente" })) >= MAX_PENDENTES) return "pendente";
  try {
    await AcessoPainel.create({ email, estado: "pendente", origem: "pedido", tentativas: 1, ultimaTentativaEm: agora, ...dados });
  } catch (e) {
    if (e?.code !== 11000) throw e; // duas tentativas ao mesmo tempo: a outra já gravou
  }
  return "pendente";
}

/** Último acesso de quem foi liberado (no máximo uma escrita a cada 10 minutos por pessoa). */
export async function marcarAcesso(ident) {
  const email = emailConfirmado(ident);
  if (!email || donosDoPainel().includes(email)) return;
  const limite = new Date(Date.now() - 10 * 60_000);
  await AcessoPainel.updateOne(
    { email, estado: "liberado", $or: [{ ultimoAcessoEm: null }, { ultimoAcessoEm: { $lt: limite } }] },
    { $set: { ultimoAcessoEm: new Date(), ...(ident.uid ? { uid: String(ident.uid).slice(0, 128) } : {}) } },
  );
}

const ORDEM = { pendente: 0, liberado: 1, recusado: 2 };
const momento = (d) => new Date(d.ultimaTentativaEm || d.decididoEm || d.createdAt || 0).getTime();

export async function listarAcessos() {
  const lista = await AcessoPainel.find().select("-__v").lean();
  lista.sort((a, b) => ORDEM[a.estado] - ORDEM[b.estado] || momento(b) - momento(a));
  return lista;
}

export async function liberarEmail(email, decididoPor) {
  const agora = new Date();
  const doc = await AcessoPainel.findOneAndUpdate(
    { email },
    { $set: { estado: "liberado", decididoEm: agora, decididoPor }, $setOnInsert: { origem: "manual", tentativas: 0 } },
    { returnDocument: "after", upsert: true, setDefaultsOnInsert: true },
  ).lean();
  esquecerCache();
  return doc;
}

export async function decidir(id, estado, decididoPor) {
  const doc = await AcessoPainel.findByIdAndUpdate(id, { $set: { estado, decididoEm: new Date(), decididoPor } }, { returnDocument: "after" }).lean();
  esquecerCache();
  return doc;
}

export async function apagarAcesso(id) {
  const r = await AcessoPainel.deleteOne({ _id: id });
  esquecerCache();
  return r.deletedCount > 0;
}

/**
 * Como a conta está no painel, para a página do usuário: controle ligado, se é o administrador principal (e-mail no
 * .env) e o estado do e-mail na lista de acesso (liberado, recusado, pendente ou null).
 */
export async function acessoDaConta(email) {
  const e = normalizarEmail(email);
  const doc = e ? await AcessoPainel.findOne({ email: e }).select("estado decididoEm decididoPor").lean() : null;
  return { controle: controleLigado(), dono: !!e && donosDoPainel().includes(e), estado: doc?.estado ?? null };
}

/**
 * Dar ou tirar o papel de administrador de uma conta (pedido do dono em 08/12/2026). Mexe nas duas coisas que fazem
 * alguém ser admin: o User.role (o app lê dele: sem anúncio, sem limite, área de administração) e, com o controle
 * ligado, a lista de acesso do painel (o servidor confere ela em cada chamada). Grava em User.papelMudanca quem
 * mudou e quando; na lista, o decididoPor e o decididoEm.
 *
 * Travas: ninguém tira o próprio papel, o administrador principal (e-mail no .env) não sai pelo painel e o último
 * administrador não sai. Devolve { dados } ou { erro: [status, codigo, mensagem] }.
 */
export async function mudarPapel({ uid, admin, por }) {
  const user = await User.findOne({ uid }).select("uid email role").lean();
  if (!user) return { erro: [404, "USUARIO_NAO_ENCONTRADO", "Usuário não encontrado."] };
  const email = normalizarEmail(user.email);
  const controle = controleLigado();
  const donos = donosDoPainel();
  const agora = new Date();
  const quem = emailConfirmado(por) ?? normalizarEmail(por?.email) ?? null;

  if (admin) {
    if (controle && !email) return { erro: [400, "SEM_EMAIL", "Esta conta não tem e-mail. O painel libera o administrador pelo e-mail da conta Google."] };
    if (controle && !donos.includes(email)) await liberarEmail(email, quem);
  } else {
    if (uid === por?.uid || (email && email === emailConfirmado(por))) return { erro: [400, "PROPRIO_PAPEL", "Você não pode tirar o seu próprio papel de administrador."] };
    if (controle && email && donos.includes(email)) {
      return { erro: [400, "E_DONO", "Esta é a conta do administrador principal, definida no servidor. O papel dela não sai pelo painel."] };
    }
    const restantes = controle
      ? donos.length + (await AcessoPainel.countDocuments({ estado: "liberado", ...(email ? { email: { $ne: email } } : {}) }))
      : await User.countDocuments({ role: "admin", uid: { $ne: uid } });
    if (restantes < 1) return { erro: [400, "ULTIMO_ADMIN", "Esta é a última conta de administrador. Torne outra pessoa administrador antes."] };
    if (controle && email) {
      await AcessoPainel.updateOne({ email, estado: "liberado" }, { $set: { estado: "recusado", decididoEm: agora, decididoPor: quem } });
      esquecerCache();
    }
  }

  const papel = admin ? "admin" : "user";
  await User.updateOne({ uid }, { $set: { role: papel, papelMudanca: { para: papel, por: quem, porUid: por?.uid ?? null, em: agora } } });
  return { dados: { uid, isAdmin: admin, papelMudanca: { para: papel, por: quem, em: agora }, acessoPainel: await acessoDaConta(email) } };
}
