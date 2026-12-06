/**
 * Entrada no painel com a conta Google do app (Firebase, empacotado no painel: nada vem de CDN). O servidor lê o
 * papel de admin no banco a cada chamada: quem não é admin recebe 403 e o painel mostra o aviso.
 *
 * Teste local (só em localhost e só quando o servidor deixa: fora de produção, com o JWT antigo aceito): um token de
 * teste colado à mão, guardado só nesta aba.
 */
import type { Auth } from 'firebase/auth';

const CHAVE_TESTE = 'painel:tokenDeTeste';

type ConfigPainel = { firebase?: Record<string, string> | null; tokenDeTeste?: boolean };
export type Sessao = { teste?: boolean; email?: string | null; nome?: string | null; foto?: string | null };

let config: ConfigPainel = {};
let auth: Auth | null = null;
let fb: typeof import('firebase/auth') | null = null;
let tokenTeste: string | null = null;

export const ehLocal = () => ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

export async function iniciarAuth() {
  try {
    const r = await fetch('config.json', { cache: 'no-store' });
    config = r.ok ? await r.json() : {};
  } catch {
    config = {};
  }
  if (config.tokenDeTeste && ehLocal()) tokenTeste = sessionStorage.getItem(CHAVE_TESTE);
  return { google: !!config.firebase, tokenDeTeste: !!config.tokenDeTeste && ehLocal() };
}

/** O SDK do Firebase só carrega quando é preciso (a primeira tela abre mais rápido). */
async function carregarFirebase(): Promise<Auth> {
  if (auth) return auth;
  const [app, a] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
  fb = a;
  auth = a.getAuth(app.initializeApp(config.firebase as Record<string, string>));
  auth.languageCode = 'pt-BR';
  return auth;
}

/** Chama `aoMudar(sessão | null)` agora e a cada troca de sessão. */
export async function vigiarSessao(aoMudar: (s: Sessao | null) => void) {
  if (tokenTeste) {
    aoMudar({ teste: true });
    return;
  }
  if (!config?.firebase) {
    aoMudar(null);
    return;
  }
  try {
    const a = await carregarFirebase();
    fb!.onAuthStateChanged(a, (u) => aoMudar(u ? { email: u.email, nome: u.displayName, foto: u.photoURL } : null));
  } catch {
    aoMudar(null);
  }
}

export async function entrarComGoogle() {
  const a = await carregarFirebase();
  const provedor = new fb!.GoogleAuthProvider();
  provedor.setCustomParameters({ prompt: 'select_account' });
  await fb!.signInWithPopup(a, provedor);
}

export function entrarComTokenDeTeste(token: string) {
  const t = String(token ?? '').trim();
  if (!t) return false;
  sessionStorage.setItem(CHAVE_TESTE, t);
  tokenTeste = t;
  return true;
}

export async function obterToken(): Promise<string | null> {
  if (tokenTeste) return tokenTeste;
  return auth?.currentUser ? auth.currentUser.getIdToken() : null;
}

export async function sair() {
  sessionStorage.removeItem(CHAVE_TESTE);
  tokenTeste = null;
  if (auth && fb) await fb.signOut(auth).catch(() => undefined);
}

/** Texto amigável para o erro do login com a Google. */
export function erroDeLogin(e: unknown): string | null {
  const c = String((e as { code?: string })?.code ?? '');
  if (c.includes('popup-closed') || c.includes('cancelled-popup')) return null;
  if (c.includes('popup-blocked')) return 'O navegador bloqueou a janela de login. Libere as janelas deste site e tente de novo.';
  if (c.includes('unauthorized-domain')) return 'Este endereço ainda não está liberado no Firebase (Authentication › Configurações › Domínios autorizados).';
  if (c.includes('network')) return 'Sem conexão. Confira a internet e tente de novo.';
  return 'Não foi possível entrar com a Google agora. Tente de novo.';
}
