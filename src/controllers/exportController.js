import Motor from '../models/Motor.js';
import User from '../models/User.js';
import Favorite from '../models/Favorite.js';
import { regexContem } from '../utils/seguranca.js';
import { getUserPermissions } from '../utils/permissionUtils.js';

/**
 * Colunas da planilha, com os campos que o motor tem de verdade (os de texto que o app grava e, se
 * faltarem, a bobinagem estruturada). Antes a planilha listava campos de um catálogo antigo (potenciaCV,
 * rpm, numeroPolos, criadoEm...) e saía quase vazia: só marca, modelo, pacote, tensão e frequência.
 */
const listaNumeros = (a) => (Array.isArray(a) && a.length ? a.join('-') : '');
const listaFios = (a) =>
  Array.isArray(a) && a.length
    ? a.map((f) => `${f.quantidade || 1} × ${f.awg ? `AWG ${f.awg}` : f.mm ? `${String(f.mm).replace('.', ',')} mm` : '?'}`).join(' + ')
    : '';
const dataBR = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '');
const faseDe = (m) => m.fase || (m.bobinagem?.fases === 1 ? 'Monofásico' : m.bobinagem?.fases === 3 ? 'Trifásico' : '');

const COLUNAS_CSV = [
  ['Marca', (m) => m.marca],
  ['Modelo', (m) => m.modelo],
  ['Fase', faseDe],
  ['Potência', (m) => m.potencia],
  ['Rotação (rpm)', (m) => m.rotacao],
  ['Tensão (V)', (m) => m.voltagem],
  ['Frequência (Hz)', (m) => m.frequencia],
  ['Corrente (A)', (m) => m.amperagem],
  ['Proteção (IP)', (m) => m.ip],
  ['Polos', (m) => m.bobinagem?.polos],
  ['Ranhuras', (m) => m.canal || m.bobinagem?.ranhuras],
  ['Diâmetro interno (mm)', (m) => m.diametro],
  ['Pacote (mm)', (m) => m.pacote],
  ['Área da ranhura', (m) => m.area],
  ['Passo', (m) => m.passe || listaNumeros(m.bobinagem?.passos)],
  ['Espiras', (m) => m.espiras || listaNumeros(m.bobinagem?.espiras)],
  ['Fio', (m) => m.bitolaFio || listaFios(m.bobinagem?.fios)],
  ['Fios por ranhura', (m) => m.condutorPorRanhura],
  ['Ligação', (m) => m.ligacao || m.bobinagem?.ligacao],
  ['Grupos por fase', (m) => m.gruposPorFase || m.bobinagem?.gruposPorFase],
  ['Bobinas por grupo', (m) => m.bobinasPorGrupo || m.bobinagem?.bobinasPorGrupo],
  ['Auxiliar: passo', (m) => m.auxiliar?.passe || listaNumeros(m.bobinagem?.auxiliar?.passos)],
  ['Auxiliar: espiras', (m) => m.auxiliar?.espiras || listaNumeros(m.bobinagem?.auxiliar?.espiras)],
  ['Auxiliar: fio', (m) => m.auxiliar?.fio || listaFios(m.bobinagem?.auxiliar?.fios)],
  ['Capacitor', (m) => m.auxiliar?.capacitor || m.bobinagem?.auxiliar?.capacitor],
  ['Etiquetas', (m) => (m.tags || []).join(', ')],
  // As observações guardam, no fim, um bloco interno do app ("[[onze:..."): fica fora da planilha.
  ['Observações', (m) => String(m.observacoes || '').split('\n\n[[onze:')[0]],
  ['Cadastrado em', (m) => dataBR(m.createdAt)],
  ['Atualizado em', (m) => dataBR(m.updatedAt)],
  ['ID', (m) => m._id.toString()],
];
/** Ponto e vírgula: é o separador do Excel em português (com vírgula a planilha abre numa coluna só). */
const SEPARADOR = ';';

/**
 * @desc    Exportar motores para CSV
 * @route   GET /api/export/motors/csv
 */
export const exportMotorsToCSV = async (req, res) => {
  try {
    const uid = req.query.uid || req.user?.uid;

    if (!uid) {
      return res.status(400).json({ success: false, message: 'UID obrigatório' });
    }

    // Verificar permissões
    const { isAdmin, config } = await getUserPermissions(uid);

    // Buscar motores conforme permissão
    let query = {};
    // D-010: exporta somente os motores do próprio usuário (admin exporta tudo)
    if (!isAdmin && config && config.canViewMotors === false) {
      return res.status(403).json({ success: false, message: 'Seu plano não permite exportar motores.' });
    }
    if (!isAdmin) query.uid = uid;

    const motors = await Motor.find(query).sort({ createdAt: -1 }).lean();

    // O admin exporta os motores de todos: a coluna do dono só faz sentido para ele.
    const colunas = isAdmin ? [...COLUNAS_CSV, ['Conta (uid)', (m) => m.uid]] : COLUNAS_CSV;
    const csvRows = [colunas.map(([titulo]) => escapeCSV(titulo)).join(SEPARADOR)];
    motors.forEach((motor) => {
      csvRows.push(colunas.map(([, valor]) => escapeCSV(valor(motor))).join(SEPARADOR));
    });

    const csvContent = csvRows.join('\r\n');

    // Configurar headers para download
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="motores_${Date.now()}.csv"`);

    // Adicionar BOM para UTF-8 (para Excel reconhecer acentos)
    res.send('\uFEFF' + csvContent);

  } catch (error) {
    console.error('❌ Erro ao exportar CSV:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Exportar motores para JSON (Backup completo)
 * @route   GET /api/export/motors/backup
 */
export const exportMotorsBackup = async (req, res) => {
  try {
    const uid = req.query.uid || req.user?.uid;

    if (!uid) {
      return res.status(400).json({ success: false, message: 'UID obrigatório' });
    }

    // Verificar permissões
    const { isAdmin } = await getUserPermissions(uid);

    // Apenas admin ou próprios motores
    let query = isAdmin ? {} : { uid };

    const motors = await Motor.find(query).sort({ criadoEm: -1 });

    // Buscar favoritos do usuário
    const favorites = await Favorite.find({ uid }).select('motorId');
    const favoriteIds = favorites.map(f => f.motorId.toString());

    // Buscar dados do usuário
    const user = await User.findOne({ uid });

    const backupData = {
      exportDate: new Date().toISOString(),
      exportedBy: uid,
      totalMotors: motors.length,
      user: {
        uid: user?.uid,
        email: user?.email,
        role: user?.role,
        createdAt: user?.createdAt
      },
      favorites: favoriteIds,
      motors: motors.map(motor => ({
        id: motor._id.toString(),
        ...motor.toObject()
      }))
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="backup_motores_${Date.now()}.json"`);
    res.send(JSON.stringify(backupData, null, 2));

  } catch (error) {
    console.error('❌ Erro ao exportar backup:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Exportar relatório customizado de motores (dados estruturados para PDF)
 * @route   POST /api/export/motors/report
 */
export const exportMotorsReport = async (req, res) => {
  try {
    const { filters, includeFields, groupBy } = req.body;
    const uid = req.body.uid || req.user?.uid;

    if (!uid) {
      return res.status(400).json({ success: false, message: 'UID obrigatório' });
    }

    // Verificar permissões
    const { isAdmin, config } = await getUserPermissions(uid);

    // Construir query baseada nos filtros
    let query = {};
    // D-010: exporta somente os motores do próprio usuário (admin exporta tudo)
    if (!isAdmin && config && config.canViewMotors === false) {
      return res.status(403).json({ success: false, message: 'Seu plano não permite exportar motores.' });
    }
    if (!isAdmin) query.uid = uid;

    // Aplicar filtros customizados
    if (filters) {
      if (filters.marca) query.marca = regexContem(filters.marca);
      if (filters.modelo) query.modelo = regexContem(filters.modelo);
      if (filters.voltagem) query.voltagem = filters.voltagem;
      if (filters.potenciaCV) query.potenciaCV = filters.potenciaCV;
      if (filters.tipo) query.tipo = regexContem(filters.tipo);
    }

    const motors = await Motor.find(query).sort({ criadoEm: -1 });

    // Filtrar campos a incluir
    let reportData = motors;
    if (includeFields && Array.isArray(includeFields)) {
      reportData = motors.map(motor => {
        const filtered = { id: motor._id.toString() };
        includeFields.forEach(field => {
          if (motor[field] !== undefined) {
            filtered[field] = motor[field];
          }
        });
        return filtered;
      });
    }

    // Agrupar dados se solicitado
    let grouped = null;
    if (groupBy) {
      grouped = motors.reduce((acc, motor) => {
        const key = motor[groupBy] || 'Não especificado';
        if (!acc[key]) acc[key] = [];
        acc[key].push(motor);
        return acc;
      }, {});
    }

    res.status(200).json({
      success: true,
      data: {
        total: motors.length,
        filters: filters || {},
        motors: reportData,
        grouped: grouped,
        generatedAt: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error('❌ Erro ao gerar relatório:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc    Exportar estatísticas dos motores
 * @route   GET /api/export/motors/stats
 */
export const exportMotorsStats = async (req, res) => {
  try {
    const uid = req.query.uid || req.user?.uid;

    if (!uid) {
      return res.status(400).json({ success: false, message: 'UID obrigatório' });
    }

    // Verificar permissões
    const { isAdmin, config } = await getUserPermissions(uid);

    let query = {};
    // D-010: exporta somente os motores do próprio usuário (admin exporta tudo)
    if (!isAdmin && config && config.canViewMotors === false) {
      return res.status(403).json({ success: false, message: 'Seu plano não permite exportar motores.' });
    }
    if (!isAdmin) query.uid = uid;

    const motors = await Motor.find(query);

    // Calcular estatísticas
    const stats = {
      total: motors.length,
      byBrand: {},
      byVoltage: {},
      byPower: {},
      byType: {},
      byOwner: {},
      avgPowerCV: 0,
      avgRPM: 0,
      totalMass: 0
    };

    let sumPowerCV = 0;
    let sumRPM = 0;
    let countPowerCV = 0;
    let countRPM = 0;

    motors.forEach(motor => {
      // Por marca
      const brand = motor.marca || 'Não especificado';
      stats.byBrand[brand] = (stats.byBrand[brand] || 0) + 1;

      // Por voltagem
      const voltage = motor.voltagem || 'Não especificado';
      stats.byVoltage[voltage] = (stats.byVoltage[voltage] || 0) + 1;

      // Por potência (faixas)
      const power = motor.potenciaCV || 0;
      let powerRange = 'Não especificado';
      if (power > 0 && power <= 1) powerRange = '0-1 CV';
      else if (power > 1 && power <= 5) powerRange = '1-5 CV';
      else if (power > 5 && power <= 10) powerRange = '5-10 CV';
      else if (power > 10 && power <= 25) powerRange = '10-25 CV';
      else if (power > 25) powerRange = '> 25 CV';
      stats.byPower[powerRange] = (stats.byPower[powerRange] || 0) + 1;

      // Por tipo
      const type = motor.tipo || 'Não especificado';
      stats.byType[type] = (stats.byType[type] || 0) + 1;

      // Por proprietário
      const owner = motor.uid || 'Não especificado';
      stats.byOwner[owner] = (stats.byOwner[owner] || 0) + 1;

      // Somas para médias
      if (motor.potenciaCV) {
        sumPowerCV += motor.potenciaCV;
        countPowerCV++;
      }
      if (motor.rpm) {
        sumRPM += motor.rpm;
        countRPM++;
      }
      if (motor.massa) {
        stats.totalMass += motor.massa;
      }
    });

    stats.avgPowerCV = countPowerCV > 0 ? (sumPowerCV / countPowerCV).toFixed(2) : 0;
    stats.avgRPM = countRPM > 0 ? (sumRPM / countRPM).toFixed(0) : 0;

    res.status(200).json({
      success: true,
      data: stats
    });

  } catch (error) {
    console.error('❌ Erro ao exportar estatísticas:', error);
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Escapar valores para CSV (tratar vírgulas, aspas e quebras de linha)
 */
function escapeCSV(value) {
  if (value === null || value === undefined) return '';
  let str = String(value);
  // Texto que começa com = + @ vira fórmula no Excel: o apóstrofo o mantém como texto.
  if (/^[=+@\t\r]/.test(str)) str = `'${str}`;
  if (str.includes(',') || str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
