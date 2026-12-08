import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  uid: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  email: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
  },
  name: {
    type: String,
    trim: true,
  },
  photoUrl: {
    type: String,
  },
  provider: {
    type: String,
    default: 'google',
  },
  role: {
    type: String,
    enum: ['user', 'admin'],
    default: 'user',
  },
  active: {
    type: Boolean,
    default: true,
  },
  /**
   * Aceite dos Termos de Serviço e da Política de Privacidade, marcado na tela de entrada do app 2.0:
   * a versão dos textos (data, "AAAA-MM-DD") e quando foi aceita. Campo novo e opcional.
   */
  aceiteTermos: {
    versao: { type: String },
    em: { type: Date },
  },
  /**
   * Exclusão pedida no app e ainda dentro dos 30 dias para voltar atrás (ver ExclusaoConta). Enquanto existe, a conta
   * fica escondida: o app só mostra "Bem-vindo de volta" e o servidor recusa o resto (CONTA_EM_EXCLUSAO).
   */
  exclusaoAgendada: {
    type: new mongoose.Schema({ pedidaEm: Date, apagarEm: Date }, { _id: false }),
    default: undefined,
  },
  /**
   * Última vez que o painel deu ou tirou o papel de administrador desta conta: para que papel foi, quem mudou
   * (e-mail e uid de quem estava no painel) e quando. Campo novo e opcional (pedido do dono em 08/12/2026).
   */
  papelMudanca: {
    type: new mongoose.Schema({ para: { type: String, enum: ['admin', 'user'] }, por: String, porUid: String, em: Date }, { _id: false }),
    default: undefined,
  },
}, {
  timestamps: true,
});

const User = mongoose.model('User', userSchema);

export default User;
