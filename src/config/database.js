import mongoose from 'mongoose';
import { config } from './index.js';

export const connectDB = async () => {
  try {
    const conn = await mongoose.connect(config.mongoUri);
    console.log(`🍃 MongoDB conectado: ${conn.connection.host}`);
  } catch (error) {
    // Sem usuário/senha no log, mesmo que a mensagem traga a URI
    console.error(`❌ Erro ao conectar no MongoDB: ${String(error.message).replace(/mongodb(\+srv)?:\/\/[^\s"']+@/gi, "mongodb$1://<oculto>@")}`);
    process.exit(1);
  }
};
