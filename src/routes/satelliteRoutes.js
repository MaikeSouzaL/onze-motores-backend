import express from 'express';
import { exigirAdmin, guardaParamUid } from '../middleware/auth.js';
import SignatureConfig from '../models/SignatureConfig.js';
import VersionApp from '../models/VersionApp.js';
import CoilTemplate from '../models/CoilTemplate.js';
import EsquemaPedido from '../models/EsquemaPedido.js';

const router = express.Router();
router.param('uid', guardaParamUid);

// --- Signature Config ---
router.get('/signature/:uid', async (req, res) => {
  try {
    const config = await SignatureConfig.findOne({ uid: req.params.uid });
    res.json({ success: true, data: config });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

router.post('/signature', async (req, res) => {
  try {
    const { uid: uidCorpo, ...data } = req.body || {};
    const uid = req.user?.uid || uidCorpo;
    const config = await SignatureConfig.findOneAndUpdate(
      { uid },
      { uid, ...data },
      { new: true, upsert: true }
    );
    res.json({ success: true, data: config });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

// --- Version App ---
router.get('/version', async (req, res) => {
  try {
    // Retorna a última versão ativa
    const version = await VersionApp.findOne({ active: true }).sort({ createdAt: -1 });
    
    if (!version) {
        return res.status(404).json({ success: false, message: "Nenhuma versão encontrada" });
    }

    res.json({ success: true, data: version });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

// --- Coil Templates ---
router.get('/coil-templates', async (req, res) => {
  try {
    const uid = req.query.uid || req.user?.uid;
    const templates = await CoilTemplate.find({
      $or: [{ uid }, { isPublic: true }]
    });
    res.json({ success: true, data: templates });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

router.post('/coil-templates', async (req, res) => {
  try {
    const b = req.body || {};
    const template = await CoilTemplate.create({
      uid: req.user?.uid || b.uid,
      nome: b.nome,
      dados: b.dados,
      // só admin publica template para todos
      isPublic: req.user?.role === 'admin' ? !!b.isPublic : false,
    });
    res.json({ success: true, data: template });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

router.delete('/coil-templates/:id', async (req, res) => {
  try {
    const alvo = await CoilTemplate.findById(req.params.id);
    if (!alvo) return res.status(404).json({ success: false, message: 'Template não encontrado' });
    // Com token: só o dono apaga o próprio; públicos só admin. (Sem token: modo transição.)
    if (req.user && req.user.role !== 'admin' && (alvo.isPublic || alvo.uid !== req.user.uid)) {
      return res.status(403).json({ success: false, message: 'Permissão negada' });
    }
    await CoilTemplate.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Template deletado' });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

// --- Esquema Pedidos ---
router.get('/esquema-pedidos', async (req, res) => {
  try {
    const { status } = req.query;
    const uid = req.query.uid || (req.user && req.user.role !== 'admin' ? req.user.uid : undefined);

    // Listar TODOS os pedidos (sem uid) é ação de administrador (F-14)
    if (!uid && !(req.user && req.user.role === 'admin')) {
      return res.status(403).json({ success: false, message: 'Permissão negada' });
    }

    let query = {};
    
    // Se tiver uid, filtra pelo usuário (usuários comuns)
    if (uid) {
      query.uid = uid;
    }
    // Se não tiver uid mas tiver status, permite buscar todos com esse status (admins)
    // Se não tiver nem uid nem status, retorna todos (apenas admins devem fazer isso)
    
    // Se tiver status, filtra pelo status
    if (status) {
      query.status = status;
    }

    const pedidos = await EsquemaPedido.find(query).sort({ createdAt: -1 });
    res.json({ success: true, data: pedidos });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

router.post('/esquema-pedidos', async (req, res) => {
  try {
    const b = req.body || {};
    const pedido = await EsquemaPedido.create({
      uid: req.user?.uid || b.uid,
      motorDados: b.motorDados,
      observacoes: b.observacoes,
    });
    res.json({ success: true, data: pedido });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

router.put('/esquema-pedidos/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { uid: uidCorpo, ...corpo } = req.body || {};
    const uid = req.user?.uid || uidCorpo;
    const admin = req.user?.role === 'admin';
    // Dono altera só observações/dados; status e resposta são do admin
    const updateData = admin
      ? { status: corpo.status, resposta: corpo.resposta, observacoes: corpo.observacoes, motorDados: corpo.motorDados }
      : { observacoes: corpo.observacoes, motorDados: corpo.motorDados };
    Object.keys(updateData).forEach((k) => updateData[k] === undefined && delete updateData[k]);

    // Buscar o pedido primeiro
    const pedido = await EsquemaPedido.findById(id);

    if (!pedido) {
      return res.status(404).json({ success: false, message: 'Pedido não encontrado' });
    }

    // Verificar se o usuário tem permissão (deve ser o dono ou admin)
    // Por enquanto, apenas o dono pode atualizar
    // TODO: Adicionar verificação de admin quando necessário
    if (!admin && uid && pedido.uid !== uid) {
      console.warn('[ESQUEMA-PEDIDOS] Tentativa de atualizar pedido de outro usuário', {
        pedidoUid: pedido.uid,
        requestUid: uid
      });
      return res.status(403).json({ 
        success: false, 
        message: 'Permissão negada' 
      });
    }

    // Atualizar o pedido
    const pedidoAtualizado = await EsquemaPedido.findByIdAndUpdate(
      id,
      updateData,
      { new: true }
    );

    res.json({ success: true, data: pedidoAtualizado });
  } catch (error) {
    res.status(500).json({ success: false, error: 'Erro interno do servidor' });
  }
});

export default router;
