const { execFile } = require('child_process');
const fs = require('fs').promises;
const { createReadStream } = require('fs');
const path = require('path');
const axios = require('axios');
const cron = require('node-cron');
require('dotenv').config();

/**
 * Serviço de Backup Automático do MongoDB para Google Drive
 *
 * Executa backup diário do banco de dados e salva no Google Drive.
 * Também guarda a cópia no servidor por 7 dias (pasta só do dono do processo).
 */

/** Tira usuário e senha de qualquer endereço mongodb:// antes de ir para o log. */
function ocultarSegredos(texto) {
  // Guloso até o último "@" do trecho: cobre senha com "@" sem codificar.
  return String(texto ?? '').replace(/mongodb(\+srv)?:\/\/[^\s"']+@/gi, 'mongodb$1://<oculto>@');
}

/** mongodump do sistema: MONGODUMP_PATH, senão o do PATH (Linux) ou o caminho antigo no Windows. */
function caminhoMongodump() {
  if (process.env.MONGODUMP_PATH) return process.env.MONGODUMP_PATH;
  return process.platform === 'win32' ? 'C:\\mongodb-database-tools\\bin\\mongodump.exe' : 'mongodump';
}

/** Nome do banco que vem no caminho da URI (mongodb://host/NOME?...), ou null. */
function bancoDaUri(uri) {
  const m = String(uri || '').match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
  return m && m[1] ? decodeURIComponent(m[1]) : null;
}

class BackupService {
  constructor() {
    this.accessToken = null;
    this.tokenExpiry = 0;
    this.backupDir = path.join(__dirname, '../../backups');
    this.isRunning = false;
    
    // Configurações do Google Drive (mesmas do app)
    this.driveConfig = {
      clientId: process.env.DRIVE_CLIENT_ID,
      clientSecret: process.env.DRIVE_CLIENT_SECRET,
      refreshToken: process.env.DRIVE_REFRESH_TOKEN,
      folderId: process.env.DRIVE_BACKUP_FOLDER_ID,
    };
    this.urlEnvioDrive = 'https://www.googleapis.com/upload/drive/v3/files';

    // Configurações do MongoDB
    this.mongoConfig = {
      uri: process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017',
      database: process.env.MONGODB_DATABASE || 'onze-motores',
    };
  }

  /**
   * Obtém Access Token do Google Drive
   */
  async getAccessToken() {
    // Se já tem token válido, retorna
    if (this.accessToken && Date.now() < this.tokenExpiry) {
      return this.accessToken;
    }

    const { clientId, clientSecret, refreshToken } = this.driveConfig;

    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error('Credenciais do Google Drive não configuradas');
    }

    try {
      console.log('🔑 Obtendo Access Token do Google Drive...');

      const response = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        }).toString(),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        }
      );

      this.accessToken = response.data.access_token;
      // Token expira em 1 hora, renovamos com 5 min de antecedência
      this.tokenExpiry = Date.now() + (response.data.expires_in - 300) * 1000;

      console.log('✅ Access Token obtido com sucesso');
      return this.accessToken;
    } catch (error) {
      console.error('❌ Erro ao obter access token:', error.message);
      if (error.response) {
        console.error('❌ Resposta do Google:', error.response.data);
      }
      throw new Error(`Falha na autenticação com Google Drive: ${error.message}`);
    }
  }

  /**
   * Cria o diretório de backups se não existir
   */
  async ensureBackupDir() {
    try {
      await fs.access(this.backupDir);
    } catch {
      console.log('📁 Criando diretório de backups...');
      await fs.mkdir(this.backupDir, { recursive: true, mode: 0o700 });
    }
    // O backup tem os dados de todos os clientes: só o dono do processo lê.
    await fs.chmod(this.backupDir, 0o700).catch(() => {});
  }

  /**
   * Gera o backup num arquivo único compactado (mongodump --archive --gzip).
   * Sem shell e sem a URI no log (D-backup: a falha antiga gravava a senha do banco no error.log).
   */
  async createMongoBackup() {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const backupName = `backup-${timestamp}.archive.gz`;
    const backupPath = path.join(this.backupDir, backupName);
    const { uri, database } = this.mongoConfig;

    const args = [`--uri=${uri}`, '--gzip', `--archive=${backupPath}`];
    // A URI pode já trazer o banco (mongodb://host/onze-motores); só passa --db quando não traz.
    if (!bancoDaUri(uri)) args.push(`--db=${database}`);

    console.log('📦 Criando backup do MongoDB...');
    console.log(`📦 Backup será salvo em: ${backupPath}`);

    await new Promise((resolve, reject) => {
      execFile(caminhoMongodump(), args, { maxBuffer: 10 * 1024 * 1024 }, (error, _stdout, stderr) => {
        if (error) {
          const detalhe = ocultarSegredos(String(stderr || '').trim().split('\n').slice(-5).join('\n'));
          console.error('❌ Erro ao executar mongodump:', ocultarSegredos(error.code === 'ENOENT' ? `mongodump não encontrado (${caminhoMongodump()})` : `saída ${error.code}`));
          if (detalhe) console.error('mongodump:', detalhe);
          reject(new Error('Falha no mongodump (detalhes acima, sem credenciais).'));
          return;
        }
        resolve();
      });
    });

    await fs.chmod(backupPath, 0o600).catch(() => {});
    console.log('✅ Backup criado com sucesso');
    return { backupPath, backupName };
  }

  /**
   * Faz upload do backup para o Google Drive
   */
  async uploadToDrive(filePath, fileName, contentType = 'application/gzip') {
    try {
      console.log('☁️ Fazendo upload para Google Drive...');

      const accessToken = await this.getAccessToken();
      const { folderId } = this.driveConfig;

      const { size: fileSize } = await fs.stat(filePath);

      console.log(`📤 Tamanho do arquivo: ${(fileSize / 1024 / 1024).toFixed(2)} MB`);

      // Metadata do arquivo
      const metadata = {
        name: fileName,
        parents: [folderId],
        description: `Backup automático do MongoDB - ${new Date().toLocaleString('pt-BR')}`,
      };

      // Envio retomável em duas etapas: o arquivo vai do disco direto para a rede, sem passar inteiro pela memória.
      // Com as fotos e os PDFs no banco o backup passa de 600 MB; lido inteiro, estourava o limite de memória do PM2
      // e a API reiniciava no meio do backup (06/12/2026).
      const sessao = await axios.post(`${this.urlEnvioDrive}?uploadType=resumable&fields=id`, metadata, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': contentType,
          'X-Upload-Content-Length': String(fileSize),
        },
      });
      const destino = sessao.headers.location;
      if (!destino) throw new Error('O Google Drive não devolveu o endereço de envio do backup.');

      const response = await axios.put(destino, createReadStream(filePath), {
        headers: {
          'Content-Type': contentType,
          'Content-Length': String(fileSize),
        },
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        // Sem seguir redirecionamento: o follow-redirects guardaria o corpo inteiro na memória.
        maxRedirects: 0,
      });

      const fileId = response.data.id;
      const fileUrl = `https://drive.google.com/file/d/${fileId}/view`;

      console.log('✅ Upload concluído!');
      console.log('🔗 URL:', fileUrl);

      return {
        success: true,
        fileId,
        fileUrl,
        fileName,
        size: fileSize,
      };
    } catch (error) {
      console.error('❌ Erro ao fazer upload:', error.message);
      throw error;
    }
  }

  /**
   * Remove backups locais antigos (mantém últimos 7 dias)
   */
  async cleanupOldBackups() {
    try {
      console.log('🧹 Limpando backups locais antigos...');

      const files = await fs.readdir(this.backupDir);
      const now = Date.now();
      const maxAge = 7 * 24 * 60 * 60 * 1000; // 7 dias em ms

      let removedCount = 0;

      for (const file of files) {
        const filePath = path.join(this.backupDir, file);
        const stats = await fs.stat(filePath);

        // Se arquivo tem mais de 7 dias, remove
        if (now - stats.mtimeMs > maxAge) {
          await fs.rm(filePath, { recursive: true, force: true });
          removedCount++;
          console.log(`🗑️ Removido local: ${file}`);
        }
      }

      console.log(`✅ Limpeza local concluída: ${removedCount} arquivo(s) removido(s)`);
    } catch (error) {
      console.error('⚠️ Erro ao limpar backups locais:', error.message);
    }
  }

  /**
   * Remove backups antigos do Google Drive (mantém últimos 7)
   */
  async cleanupOldDriveBackups() {
    try {
      console.log('🧹 Limpando backups antigos do Google Drive...');

      const accessToken = await this.getAccessToken();
      const { folderId } = this.driveConfig;

      // Listar todos os arquivos de backup na pasta
      const response = await axios.get(
        'https://www.googleapis.com/drive/v3/files',
        {
          params: {
            // Só os arquivos de backup (os .zip antigos e os .archive.gz novos)
            q: `'${folderId}' in parents and trashed=false and name contains 'backup-'`,
            fields: 'files(id, name, createdTime)',
            orderBy: 'createdTime desc',
          },
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        }
      );

      const files = response.data.files || [];
      console.log(`📋 Total de backups no Drive: ${files.length}`);

      // Manter apenas os últimos 7
      const MAX_BACKUPS = 7;
      const filesToDelete = files.slice(MAX_BACKUPS);

      if (filesToDelete.length === 0) {
        console.log('✅ Nenhum backup antigo para remover do Drive');
        return;
      }

      console.log(`🗑️ Removendo ${filesToDelete.length} backup(s) antigo(s) do Drive...`);

      // Deletar backups antigos
      for (const file of filesToDelete) {
        try {
          await axios.delete(
            `https://www.googleapis.com/drive/v3/files/${file.id}`,
            {
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
            }
          );
          console.log(`🗑️ Removido do Drive: ${file.name} (${new Date(file.createdTime).toLocaleDateString('pt-BR')})`);
        } catch (error) {
          console.error(`⚠️ Erro ao deletar ${file.name}:`, error.message);
        }
      }

      console.log(`✅ Limpeza do Drive concluída: ${filesToDelete.length} arquivo(s) removido(s)`);
    } catch (error) {
      console.error('⚠️ Erro ao limpar backups do Drive:', error.message);
    }
  }

  /**
   * Executa o backup completo
   */
  async executeBackup() {
    if (this.isRunning) {
      console.log('⏭️ Backup já está em execução, pulando...');
      return;
    }

    this.isRunning = true;
    const startTime = Date.now();

    try {
      console.log('\n╔════════════════════════════════════════════════╗');
      console.log('║   🔄 INICIANDO BACKUP AUTOMÁTICO DO MONGODB   ║');
      console.log('╚════════════════════════════════════════════════╝');
      console.log(`⏰ Horário: ${new Date().toLocaleString('pt-BR')}\n`);

      // 1. Criar diretório de backups
      await this.ensureBackupDir();

      // 2. Criar backup do MongoDB (arquivo único já compactado)
      const { backupPath, backupName } = await this.createMongoBackup();
      const zipFileName = backupName;

      // 3. Limpar backups locais antigos (> 7 dias). A cópia de hoje fica no servidor
      //    mesmo se o envio ao Drive falhar.
      await this.cleanupOldBackups();

      // 4. Upload para Google Drive
      const uploadResult = await this.uploadToDrive(backupPath, zipFileName, 'application/gzip');

      // 5. Limpar backups antigos do Google Drive (manter últimos 7)
      await this.cleanupOldDriveBackups();

      const duration = ((Date.now() - startTime) / 1000).toFixed(2);

      console.log('\n╔════════════════════════════════════════════════╗');
      console.log('║      ✅ BACKUP CONCLUÍDO COM SUCESSO!          ║');
      console.log('╚════════════════════════════════════════════════╝');
      console.log(`📊 Estatísticas:`);
      console.log(`   - Tamanho: ${(uploadResult.size / 1024 / 1024).toFixed(2)} MB`);
      console.log(`   - Duração: ${duration}s`);
      console.log(`   - Arquivo: ${zipFileName}`);
      console.log(`   - Drive URL: ${uploadResult.fileUrl}\n`);

      return uploadResult;
    } catch (error) {
      console.error('\n╔════════════════════════════════════════════════╗');
      console.error('║        ❌ ERRO NO BACKUP AUTOMÁTICO!           ║');
      console.error('╚════════════════════════════════════════════════╝');
      console.error(`❌ Erro: ${ocultarSegredos(error.message)}`);
      console.error(`📋 Stack: ${ocultarSegredos(error.stack)}\n`);
      throw error;
    } finally {
      this.isRunning = false;
    }
  }

  /**
   * Inicia o agendamento de backups diários
   * Executa todos os dias às 3:00 AM
   */
  startScheduler() {
    console.log('⏰ Agendador de backups iniciado');
    console.log('📅 Backup será executado diariamente às 3:00 AM');

    // Executar todos os dias às 3:00 AM
    // Formato cron: minuto hora dia mês dia-da-semana
    // '0 3 * * *' = às 3:00 AM todos os dias
    cron.schedule('0 3 * * *', async () => {
      console.log('\n⏰ Horário de backup agendado!');
      await this.executeBackup();
    });

    // Também executar na inicialização (opcional, remova se não quiser)
    // console.log('🚀 Executando backup inicial...');
    // this.executeBackup().catch(err => console.error('Erro no backup inicial:', err));
  }

  /**
   * Para testes: executa backup imediatamente
   */
  async testBackup() {
    console.log('🧪 Executando backup de teste...');
    return await this.executeBackup();
  }
}

// Exportar instância única (singleton)
const backupService = new BackupService();

module.exports = {
  backupService,
  BackupService,
  ocultarSegredos,
  bancoDaUri,
};
