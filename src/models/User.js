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
}, {
  timestamps: true,
});

const User = mongoose.model('User', userSchema);

export default User;
