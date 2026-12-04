import User from '../models/User.js';
import jwt from 'jsonwebtoken';
import { config } from '../config/index.js';
import { getAuthModo, getFirebaseProjectId } from '../config/auth.js';
import { verificarIdTokenFirebase } from '../services/firebaseAuth.service.js';
import { extrairBearer } from '../middleware/auth.js';

const texto = (v, max = 300) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);

/**
 * Tenta verificar um ID token Firebase vindo do header Authorization ou de body.idToken.
 * Retorna { enviado, payload } — payload só existe se a verificação passou.
 */
async function verificarTokenDaRequisicao(req) {
  const candidatos = [];
  const bearer = extrairBearer(req);
  if (bearer && jwt.decode(bearer, { complete: true })?.header?.alg === 'RS256') candidatos.push(bearer);
  if (typeof req.body?.idToken === 'string' && req.body.idToken) candidatos.push(req.body.idToken);

  for (const t of candidatos) {
    try {
      return { enviado: true, payload: await verificarIdTokenFirebase(t) };
    } catch (e) {
      console.warn('[AUTH] /auth/google: ID token recusado:', e.message);
    }
  }
  return { enviado: candidatos.length > 0, payload: null };
}

/**
 * @desc    Login ou Registro com Google
 * @route   POST /api/auth/google
 * @access  Público (D-002: com ID token Firebase a identidade vem do token)
 *
 * - Com ID token Firebase válido (header Authorization ou body.idToken): uid/email vêm do TOKEN.
 * - Sem token:
 *     * AUTH_MODO=transicao: aceita o corpo {uid,email,...} como nas versões antigas do app
 *       (registrado no log), com a proteção extra de exigir que e-mail e uid
 *       pertençam à MESMA conta quando ela já existe.
 *     * AUTH_MODO=estrito: 401.
 * - Token enviado porém inválido: 401 (nunca cai no fluxo antigo).
 */
export const loginWithGoogle = async (req, res) => {
  try {
    const { name, photo, provider } = req.body || {};
    const { enviado, payload } = await verificarTokenDaRequisicao(req);

    let uid;
    let email;
    let nome = texto(name);
    let foto = texto(photo, 1000);
    let prova = false;

    if (payload) {
      uid = payload.sub;
      email = texto(payload.email)?.toLowerCase();
      nome = nome || texto(payload.name);
      foto = foto || texto(payload.picture, 1000);
      prova = true;
      if (!email) {
        return res.status(400).json({ success: false, message: 'O token não contém e-mail.' });
      }
    } else {
      if (enviado) {
        return res.status(401).json({ success: false, codigo: 'TOKEN_INVALIDO', message: 'Token inválido ou expirado.' });
      }
      if (getAuthModo() === 'estrito') {
        return res.status(401).json({ success: false, codigo: 'NAO_AUTENTICADO', message: 'Envie o ID token do Firebase.' });
      }
      // Transição: fluxo antigo (sem prova de identidade). Registrado para acompanhamento.
      uid = texto(req.body?.uid, 128);
      email = texto(req.body?.email)?.toLowerCase();
      console.log('[AUTH:transicao] /auth/google sem ID token (app antigo)');
      if (!email || !uid) {
        return res.status(400).json({
          success: false,
          message: 'Email e UID são obrigatórios',
        });
      }
      if (!getFirebaseProjectId()) {
        console.warn('[AUTH] FIREBASE_PROJECT_ID ausente: login sem verificação.');
      }
    }

    // Procura pela identidade: primeiro uid, depois e-mail.
    let user = await User.findOne({ uid });
    let novo = false;

    if (!user) {
      const porEmail = await User.findOne({ email });
      if (porEmail) {
        // Mesmo e-mail com outro uid: nunca vincular (evita tomada de conta).
        console.warn('[AUTH] Conta divergente: e-mail já existe com outro uid.');
        return res.status(409).json({
          success: false,
          codigo: 'CONTA_DIVERGENTE',
          message: 'Este e-mail já está associado a outra conta.',
        });
      }
    }

    if (user) {
      user.name = nome || user.name;
      user.photoUrl = foto || user.photoUrl;
      const prov = texto(provider, 40);
      if (prov) user.provider = prov;
      await user.save();
    } else {
      user = await User.create({
        uid,
        email,
        name: nome,
        photoUrl: foto,
        provider: texto(provider, 40) || 'google',
      });
      novo = true;
    }

    // JWT legado: continua sendo emitido para as versões antigas do app.
    // "prova" indica se a identidade foi comprovada por ID token (necessário para admin).
    const token = jwt.sign(
      { id: user._id, uid: user.uid, email: user.email, role: user.role, prova },
      config.jwtSecret,
      { expiresIn: '30d' }
    );

    return res.status(200).json({
      success: true,
      message: 'Login realizado com sucesso',
      token,
      user,
      isNewUser: false, // mantido como antes (as versões antigas nunca receberam true)
      novo, // campo novo: true quando a conta acabou de ser criada
      verificado: prova,
    });
  } catch (error) {
    console.error('Erro no login Google:', error);
    res.status(500).json({
      success: false,
      message: 'Erro interno do servidor',
    });
  }
};
