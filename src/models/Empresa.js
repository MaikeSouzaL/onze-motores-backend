import mongoose from 'mongoose';

const empresaSchema = new mongoose.Schema({
  uid: { type: String, required: true, unique: true, index: true }, // 1:1 com Usuário
  
  nome: { type: String, trim: true }, // Razão Social
  nomeFantasia: { type: String, trim: true },
  cnpj: { type: String, trim: true },
  
  // Contato
  email: { type: String, trim: true, lowercase: true },
  telefone: { type: String, trim: true },
  
  // Endereço
  endereco: { type: String, trim: true },
  numero: { type: String, trim: true },
  bairro: { type: String, trim: true },
  cidade: { type: String, trim: true },
  cep: { type: String, trim: true },
  uf: { type: String, trim: true, uppercase: true, maxLength: 2 },
  
  // Visual
  logo: { type: String }, // URL da logo
  // Carimbo nos PDFs do app (08/12/2026): foto do carimbo de borracha, recortada e reduzida no app (data URI pequena,
  // por isso no próprio documento), e a escolha de imprimir sem carimbo para carimbar à mão ("a-mao"; vazio = já carimbado).
  carimbo: {
    type: String,
    maxLength: [400000, 'A foto do carimbo está grande demais. Recorte mais perto do carimbo.'],
    validate: {
      validator: (v) => !v || /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(v),
      message: 'A foto do carimbo precisa ser uma imagem PNG, JPG ou WEBP.',
    },
  },
  carimboPdf: { type: String, enum: { values: ['', 'a-mao'], message: 'Escolha inválida para o carimbo nos PDFs.' } },
  
  // Financeiro (para recibos/PIX)
  chavePix: { type: String, trim: true },
  nomeBanco: { type: String, trim: true },
  tipoChavePix: { type: String, trim: true },
  
}, {
  timestamps: true,
});

const Empresa = mongoose.model('Empresa', empresaSchema);

export default Empresa;
