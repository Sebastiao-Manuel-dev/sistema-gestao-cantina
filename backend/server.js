require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const crypto = require('crypto');

/* =====================================================================
   CONFIGURAÇÃO
   Defina estas variáveis de ambiente antes de iniciar:
     DB_PASSWORD  (obrigatória)  senha do MySQL
     JWT_SEGREDO  (recomendada)  texto longo e secreto para assinar as sessões
     ORIGEM_PERMITIDA (opcional) endereço do front-end (padrão: http://localhost:4200)
     SENHA_ADMIN_INICIAL (opcional) senha do primeiro admin (padrão: 123)
   ===================================================================== */

if (process.env.db_password === undefined) {
  console.error('Defina a variável de ambiente DB_PASSWORD com a senha do MySQL antes de iniciar o servidor.');
  process.exit(1);
}

const aplicacao = express();
aplicacao.use(cors({ origin: process.env.ORIGEM_PERMITIDA || 'http://localhost:4200' }));
aplicacao.use(express.json());

const conexoes = mysql.createPool({
  host: process.env.db_host ,
  user: process.env.db_user,
  password: process.env.db_password,
  database: process.env.db_name ,
  waitForConnections: true,
  connectionLimit: 10,
  decimalNumbers: true, // DECIMAL volta como número (e não como texto)
  dateStrings: ['DATE'] // datas voltam "2000-05-20" (sem deslocar 1 dia por fuso horário)
});

const PORTA = Number(process.env.PORTA) || 3000;
const DIAS_AVISO_VALIDADE = 7; // avisa a gestão quando faltar até 7 dias para expirar
const INTERVALO_ALERTAS_MS = 60 * 60 * 1000; // confere validades e estoque de hora em hora
const CUSTO_DO_HASH = 10; // força do bcrypt para guardar as senhas
const MINIMO_DIGITOS_TELEFONE = 9;
const MINIMO_CARACTERES_SENHA = 4;
const MAXIMO_CARACTERES_SENHA = 72; // limite do bcrypt
const MAXIMO_TENTATIVAS_DE_ENTRADA = 5; // depois disto a conta fica bloqueada
const MENSAGEM_DE_BLOQUEIO =
  `Conta bloqueada depois de ${MAXIMO_TENTATIVAS_DE_ENTRADA} tentativas erradas. ` +
  'Clique no botão "Ajuda", no canto superior esquerdo da página inicial, e contacte o programador para desbloquear.';
const IDADE_MINIMA_FUNCIONARIO = 16;
const METODOS_PAGAMENTO = ['À mão', 'Transferência', 'Multicaixa'];

const FORMATO_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const FORMATO_USUARIO = /^[a-zA-Z0-9._-]{3,30}$/;
const FORMATO_BI = /^[A-Za-z0-9]{9,16}$/;

/* ===================== UTILITÁRIOS ===================== */

const vazio = (valor) => valor === undefined || valor === null || String(valor).trim() === '';
const texto = (valor) => (vazio(valor) ? null : String(valor).trim());
const arredondar = (valor) => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const apenasDigitos = (valor) => String(valor ?? '').replace(/\D/g, '');

function dataDeHoje() {
  const agora = new Date();
  const doisDigitos = (valor) => String(valor).padStart(2, '0');
  return `${agora.getFullYear()}-${doisDigitos(agora.getMonth() + 1)}-${doisDigitos(agora.getDate())}`;
}

// Aceita "12,5" e "12.5". Vazio vira null; texto inválido vira NaN.
const numero = (valor) => {
  if (vazio(valor)) return null;
  const convertido = Number(String(valor).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(convertido) ? convertido : NaN;
};

// Aceita "2000-05-20" e "2000-05-20T00:00:00.000Z"
const lerData = (valor) => {
  const conteudo = texto(valor);
  const encontrado = conteudo && conteudo.match(/^\d{4}-\d{2}-\d{2}/);
  return encontrado && !isNaN(Date.parse(encontrado[0])) ? encontrado[0] : null;
};

// "2026-11-30" -> "30/11/2026"
const formatarData = (dataIso) => String(dataIso).slice(0, 10).split('-').reverse().join('/');

// 21000 -> "21.000 KZ" | 1500.5 -> "1.500,50 KZ" (formato angolano)
function formatarKz(valor) {
  const numeroValor = Number(valor) || 0;
  const [parteInteira, parteDecimal] = numeroValor.toFixed(Number.isInteger(numeroValor) ? 0 : 2).split('.');
  return `${parteInteira.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${parteDecimal ? ',' + parteDecimal : ''} KZ`;
}

function calcularIdade(dataNascimento) {
  const nascimento = new Date(dataNascimento);
  if (!dataNascimento || isNaN(nascimento)) return null;
  const hoje = new Date();
  let idade = hoje.getFullYear() - nascimento.getFullYear();
  const aindaNaoFezAniversario = hoje.getMonth() < nascimento.getMonth() ||
    (hoje.getMonth() === nascimento.getMonth() && hoje.getDate() < nascimento.getDate());
  if (aindaNaoFezAniversario) idade--;
  return idade;
}

const semAcentos = (valor) => String(valor ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

// O cargo é escrito pela própria pessoa: reconhece vendedor, subgerente, gerente, subadmin e admin (e os femininos)
function reconhecerCargo(cargoDigitado) {
  const conteudo = semAcentos(cargoDigitado).replace(/[\s_-]+/g, ''); // "sub admin" e "sub-admin" valem
  if (/^(admin|administrador|administradora)$/.test(conteudo)) return 'admin';
  if (/^(subadmin|subadministrador|subadministradora)$/.test(conteudo)) return 'subadmin';
  if (/^(gerente|gestor|gestora)$/.test(conteudo)) return 'gerente';
  if (/^(subgerente|subgestor|subgestora)$/.test(conteudo)) return 'subgerente';
  if (/^(vendedor|vendedora)$/.test(conteudo)) return 'vendedor';
  return null;
}

const nomeCompletoValido = (nome) => !!nome && nome.length >= 5 && nome.split(/\s+/).length >= 2;
const telefoneValido = (telefone) => apenasDigitos(telefone).length >= MINIMO_DIGITOS_TELEFONE;

class ErroNegocio extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

// Lança erro 400 listando os campos que faltam ou estão inválidos
function exigirCampos(camposInvalidos) {
  if (camposInvalidos.length) {
    throw new ErroNegocio(400, `Campos obrigatórios em falta ou inválidos: ${camposInvalidos.join(', ')}.`);
  }
}

function lerIdentificador(requisicao) {
  const identificador = Number(requisicao.params.id);
  if (!Number.isInteger(identificador) || identificador <= 0) throw new ErroNegocio(400, 'Identificador inválido.');
  return identificador;
}

// Envolve cada rota: trata erros de negócio e de banco em um só lugar
const tratarRota = (mensagemErro, tratador) => async (requisicao, resposta) => {
  try {
    await tratador(requisicao, resposta);
  } catch (erro) {
    if (erro instanceof ErroNegocio) return resposta.status(erro.status).json({ mensagem: erro.message });
    console.error(mensagemErro, '->', erro.sqlMessage || erro.message);
    if (erro.code === 'ER_DUP_ENTRY') {
      return resposta.status(409).json({ mensagem: 'Registo duplicado.', detalhe: erro.sqlMessage });
    }
    resposta.status(500).json({ mensagem: mensagemErro, detalhe: erro.sqlMessage || erro.message });
  }
};

// Executa várias queries juntas: ou grava tudo, ou nada
async function transacao(trabalho) {
  const conexao = await conexoes.getConnection();
  try {
    await conexao.beginTransaction();
    const resultado = await trabalho(conexao);
    await conexao.commit();
    return resultado;
  } catch (erro) {
    await conexao.rollback();
    throw erro;
  } finally {
    conexao.release();
  }
}

/* ===================== BANCO DE DADOS (cria e conserta sozinho) ===================== */
// Esquema único: serve para criar tabelas novas E para completar tabelas de versões antigas.

const ESQUEMA = {
  usuarios: {
    colunas: {
      nome: "VARCHAR(100) NOT NULL DEFAULT ''",
      usuario: "VARCHAR(50) NOT NULL DEFAULT ''",
      senha: "VARCHAR(255) NOT NULL DEFAULT ''", // sempre guardada com hash bcrypt
      cargo: "ENUM('admin','subadmin','gerente','subgerente','vendedor') NOT NULL DEFAULT 'vendedor'",
      numero_cargo: 'INT NOT NULL DEFAULT 1', // "vendedor 2", "gerente 3"...
      status: "ENUM('pendente','ativo') NOT NULL DEFAULT 'ativo'",
      tentativas_falhadas: 'INT NOT NULL DEFAULT 0', // entradas erradas seguidas
      bloqueado: 'TINYINT(1) NOT NULL DEFAULT 0' // 1 = bloqueada até o programador gerar uma nova senha
    },
    extras: ['UNIQUE KEY uq_usuario (usuario)']
  },
  produtos: {
    colunas: {
      nome: "VARCHAR(100) NOT NULL DEFAULT ''",
      marca: "VARCHAR(50) NOT NULL DEFAULT 'Sem marca'",
      categoria: "VARCHAR(50) DEFAULT 'Geral'",
      preco_compra: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      preco_venda: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      estoque: 'INT NOT NULL DEFAULT 0',
      data_fabricacao: 'DATE NULL',
      data_expiracao: 'DATE NULL',
      aviso_validade: 'TINYINT NOT NULL DEFAULT 0', // 0 = sem aviso, 1 = vai expirar, 2 = expirou
      aviso_estoque: 'TINYINT NOT NULL DEFAULT 0' // 1 = já avisou que o estoque acabou
    }
  },
  funcionarios: {
    colunas: {
      usuario_id: 'INT NULL',
      nome_completo: "VARCHAR(150) NOT NULL DEFAULT ''",
      data_nasc: 'DATE NULL',
      idade: 'INT NULL',
      profissao: "VARCHAR(100) NOT NULL DEFAULT ''",
      telefone: "VARCHAR(30) NOT NULL DEFAULT ''",
      telefone_familiar: 'VARCHAR(30) NULL',
      estado_civil: 'VARCHAR(30) NULL',
      bairro: 'VARCHAR(100) NULL',
      habilitacao_literaria: 'VARCHAR(50) NULL',
      sexo: 'VARCHAR(20) NULL',
      numero_bi: "VARCHAR(50) NOT NULL DEFAULT ''",
      salario_base: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      subsidios: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      numero_familiares: 'INT NULL',
      experiencia_trabalho: 'TEXT NULL',
      data_admissao: 'DATE NULL',
      email: 'VARCHAR(120) NULL',
      naturalidade: 'VARCHAR(100) NULL'
    }
  },
  faturas: {
    colunas: {
      cliente_nome: "VARCHAR(100) DEFAULT 'Consumidor Final'",
      vendedor_id: 'INT NULL',
      vendedor_nome: 'VARCHAR(100) NULL',
      total: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      valor_pago: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      troco: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      metodo_pagamento: "VARCHAR(50) DEFAULT 'À mão'",
      data_venda: 'DATETIME NULL DEFAULT CURRENT_TIMESTAMP'
    },
    extras: ['INDEX idx_data_venda (data_venda)']
  },
  itens_fatura: {
    colunas: {
      fatura_id: 'INT NOT NULL DEFAULT 0',
      produto_id: 'INT NULL',
      produto_nome: "VARCHAR(100) NOT NULL DEFAULT ''",
      quantidade: 'INT NOT NULL DEFAULT 0',
      preco_unitario: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      subtotal: 'DECIMAL(12,2) NOT NULL DEFAULT 0'
    },
    extras: ['INDEX idx_fatura (fatura_id)']
  },
  notificacoes: {
    colunas: {
      tipo: "VARCHAR(50) NOT NULL DEFAULT 'nova_conta'",
      mensagem: "VARCHAR(500) NOT NULL DEFAULT ''",
      usuario_id: 'INT NULL',
      lida: 'TINYINT(1) NOT NULL DEFAULT 0',
      criada_em: 'DATETIME NULL DEFAULT CURRENT_TIMESTAMP',
      destino: "VARCHAR(20) NOT NULL DEFAULT 'admin'" // quem vê o aviso: 'admin' ou 'gerente'
    },
    extras: ['INDEX idx_destino_lida (destino, lida)']
  },
  // Saídas. Feitas pelo admin valem logo; feitas por outros cargos ficam pendentes até serem aprovadas.
  // Guarda os nomes na hora do registo, para o histórico não se perder.
  saidas: {
    colunas: {
      tipo: "ENUM('dinheiro','produto','adiantamento') NOT NULL DEFAULT 'dinheiro'",
      valor: 'DECIMAL(12,2) NOT NULL DEFAULT 0',
      quantidade: 'INT NULL',
      produto_id: 'INT NULL',
      produto_nome: 'VARCHAR(100) NULL',
      funcionario_id: 'INT NULL',
      funcionario_nome: 'VARCHAR(150) NULL',
      motivo: "VARCHAR(255) NOT NULL DEFAULT ''",
      usuario_id: 'INT NULL',
      usuario_nome: "VARCHAR(100) NOT NULL DEFAULT ''",
      usuario_cargo: "VARCHAR(30) NOT NULL DEFAULT ''", // cargo com número, ex.: "admin 1"
      data_saida: 'DATETIME NULL DEFAULT CURRENT_TIMESTAMP',
      status: "ENUM('pendente','aprovada','recusada','devolvida') NOT NULL DEFAULT 'aprovada'", // só "aprovada" desconta
      aprovado_por_id: 'INT NULL',
      aprovado_por_nome: 'VARCHAR(100) NULL',
      aprovado_por_cargo: 'VARCHAR(30) NULL',
      data_aprovacao: 'DATETIME NULL',
      devolvida_por_nome: 'VARCHAR(100) NULL',
      devolvida_por_cargo: 'VARCHAR(30) NULL',
      data_devolucao: 'DATETIME NULL'
    },
    extras: ['INDEX idx_data_saida (data_saida)']
  }
};

function comandoCriarTabela(tabela, { colunas, extras = [] }) {
  const linhas = [
    'id INT AUTO_INCREMENT PRIMARY KEY',
    ...Object.entries(colunas).map(([coluna, definicao]) => `\`${coluna}\` ${definicao}`),
    ...extras
  ];
  return `CREATE TABLE IF NOT EXISTS \`${tabela}\` (\n  ${linhas.join(',\n  ')}\n) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
}

// Um passo do banco que falha não pode derrubar os outros: registamos e seguimos
async function tentarExecutar(descricao, tarefa) {
  try {
    await tarefa();
  } catch (erro) {
    console.error(`Banco: falha em "${descricao}" ->`, erro.sqlMessage || erro.message);
  }
}

async function lerColunas(tabela) {
  const [linhas] = await conexoes.query(
    `SELECT COLUMN_NAME AS nome, COLUMN_TYPE AS tipo, IS_NULLABLE AS anulavel,
            COLUMN_DEFAULT AS padrao, EXTRA AS extra, COLUMN_KEY AS chave
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ?`,
    [tabela]
  );
  return linhas;
}

// Contas que já existiam recebem o número do cargo pela ordem de criação: vendedor 1, vendedor 2...
async function numerarCargosExistentes() {
  const conexao = await conexoes.getConnection();
  try {
    for (const cargo of ['admin', 'subadmin', 'gerente', 'subgerente', 'vendedor']) {
      await conexao.query('SET @numero := 0');
      await conexao.query('UPDATE usuarios SET numero_cargo = (@numero := @numero + 1) WHERE cargo = ? ORDER BY id', [cargo]);
    }
    console.log('Banco actualizado: contas antigas numeradas por cargo (ex.: vendedor 1, vendedor 2).');
  } finally {
    conexao.release();
  }
}

async function garantirEsquema() {
  for (const [tabela, definicao] of Object.entries(ESQUEMA)) {
    await tentarExecutar(`criar tabela ${tabela}`, () => conexoes.query(comandoCriarTabela(tabela, definicao)));
  }

  let numeroDoCargoFoiCriado = false;

  for (const [tabela, { colunas }] of Object.entries(ESQUEMA)) {
    const existentes = await lerColunas(tabela);
    const nomesExistentes = new Set(existentes.map((coluna) => coluna.nome));

    // Completa as colunas que faltam (bancos criados por versões antigas)
    for (const [coluna, definicao] of Object.entries(colunas)) {
      if (nomesExistentes.has(coluna)) continue;
      await tentarExecutar(`criar coluna ${tabela}.${coluna}`, async () => {
        await conexoes.query(`ALTER TABLE \`${tabela}\` ADD COLUMN \`${coluna}\` ${definicao}`);
        console.log(`Banco actualizado: coluna ${tabela}.${coluna} criada.`);
        if (tabela === 'usuarios' && coluna === 'numero_cargo') numeroDoCargoFoiCriado = true;
      });
    }

    // Colunas antigas obrigatórias que o sistema não usa mais impediriam qualquer INSERT: passam a aceitar vazio
    const colunasObsoletas = existentes.filter((coluna) =>
      !colunas[coluna.nome] && coluna.nome !== 'id' && coluna.anulavel === 'NO' && coluna.padrao === null &&
      coluna.chave !== 'PRI' && !/auto_increment|generated/i.test(coluna.extra)
    );
    for (const coluna of colunasObsoletas) {
      await tentarExecutar(`relaxar coluna antiga ${tabela}.${coluna.nome}`, async () => {
        await conexoes.query(`ALTER TABLE \`${tabela}\` MODIFY \`${coluna.nome}\` ${coluna.tipo} NULL`);
        console.log(`Banco actualizado: coluna antiga ${tabela}.${coluna.nome} agora aceita vazio.`);
      });
    }
  }

  // Bancos antigos só tinham admin, gerente e vendedor: amplia a lista de cargos
  const colunaCargo = (await lerColunas('usuarios')).find((coluna) => coluna.nome === 'cargo');
  if (colunaCargo && !/subgerente/.test(colunaCargo.tipo)) {
    await tentarExecutar('ampliar cargos', () =>
      conexoes.query(`ALTER TABLE usuarios MODIFY cargo ${ESQUEMA.usuarios.colunas.cargo}`));
  }

  if (numeroDoCargoFoiCriado) await tentarExecutar('numerar cargos existentes', numerarCargosExistentes);
}

// Senhas antigas guardadas em texto simples passam a ser guardadas com hash bcrypt
async function converterSenhasParaHash() {
  const [usuarios] = await conexoes.query(
    "SELECT id, senha FROM usuarios WHERE senha NOT LIKE '$2a$%' AND senha NOT LIKE '$2b$%' AND senha NOT LIKE '$2y$%'"
  );
  for (const usuario of usuarios) {
    const hashSenha = await bcrypt.hash(String(usuario.senha), CUSTO_DO_HASH);
    await conexoes.query('UPDATE usuarios SET senha = ? WHERE id = ?', [hashSenha, usuario.id]);
    console.log(`Segurança: senha do usuário ${usuario.id} convertida para hash.`);
  }
}

async function proximoNumeroDoCargo(banco, cargo) {
  const [[resultado]] = await banco.query('SELECT COALESCE(MAX(numero_cargo), 0) + 1 AS proximo FROM usuarios WHERE cargo = ?', [cargo]);
  return resultado.proximo;
}

// Se o sistema ainda não tem nenhum usuário, cria o primeiro admin para ser possível entrar.
// Troque a senha pela tela de Segurança no primeiro acesso.
async function garantirAdministradorInicial() {
  const [[{ total }]] = await conexoes.query('SELECT COUNT(*) AS total FROM usuarios');
  if (total > 0) return;
  const senhaInicial = process.env.SENHA_ADMIN_INICIAL || '123';
  const hashSenha = await bcrypt.hash(senhaInicial, CUSTO_DO_HASH);
  await conexoes.query(
    "INSERT INTO usuarios (nome, usuario, senha, cargo, numero_cargo, status) VALUES ('Administrador', 'admin', ?, 'admin', 1, 'ativo')",
    [hashSenha]
  );
  console.log('Primeiro acesso: usuário "admin" criado. Troque a senha na tela Segurança e Privacidade.');
}

/* ===================== AUTENTICAÇÃO / PERMISSÕES ===================== */
// Token assinado (HMAC) sem dependências extras.
let SEGREDO = process.env.JWT_SEGREDO;
if (!SEGREDO) {
  SEGREDO = crypto.randomBytes(32).toString('hex');
  console.warn('Aviso: JWT_SEGREDO não definido. As sessões terminam sempre que o servidor reinicia.');
}
const VALIDADE_TOKEN_MS = 8 * 60 * 60 * 1000; // 8 horas
const HASH_DE_COMPARACAO = bcrypt.hashSync('comparacao-sem-usuario', CUSTO_DO_HASH);

const assinarCorpo = (corpo) => crypto.createHmac('sha256', SEGREDO).update(corpo).digest('base64url');

function criarToken(dados) {
  const corpo = Buffer.from(JSON.stringify({ ...dados, exp: Date.now() + VALIDADE_TOKEN_MS })).toString('base64url');
  return `${corpo}.${assinarCorpo(corpo)}`;
}

function lerToken(token) {
  const [corpo, assinatura] = String(token || '').split('.');
  if (!corpo || !assinatura) return null;
  const assinaturaEsperada = Buffer.from(assinarCorpo(corpo));
  const assinaturaRecebida = Buffer.from(assinatura);
  if (assinaturaEsperada.length !== assinaturaRecebida.length ||
      !crypto.timingSafeEqual(assinaturaEsperada, assinaturaRecebida)) {
    return null;
  }
  try {
    const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    return dados.exp > Date.now() ? dados : null;
  } catch {
    return null;
  }
}

// autenticar() = qualquer usuário logado | autenticar('admin','gerente') = só esses cargos
function autenticar(...cargosPermitidos) {
  return (requisicao, resposta, proximo) => {
    const cabecalho = requisicao.headers.authorization || '';
    const dados = lerToken(cabecalho.startsWith('Bearer ') ? cabecalho.slice(7) : '');
    if (!dados) return resposta.status(401).json({ mensagem: 'Sessão inválida ou expirada. Entre novamente.' });
    if (cargosPermitidos.length && !cargosPermitidos.includes(dados.cargo)) {
      return resposta.status(403).json({ mensagem: 'Sem permissão para esta ação.' });
    }
    requisicao.usuario = dados;
    proximo();
  };
}

// Hierarquia: quanto maior o número, mais alto o cargo
const NIVEIS = { vendedor: 1, subgerente: 2, gerente: 3, subadmin: 4, admin: 5 };
const SOMENTE_ADMIN = ['admin']; // Balanço Financeiro e edição de saídas
const GESTAO = ['admin', 'subadmin', 'gerente', 'subgerente']; // vendedor fica de fora
const nivelDoCargo = (cargo) => NIVEIS[cargo] || 0;

// O admin aprova qualquer conta. Contas de admin e de subadmin só o admin aprova.
// Os outros aprovam contas de cargo igual ou abaixo do seu.
function podeAprovarConta(cargoDeQuemAprova, cargoPedido) {
  if (cargoDeQuemAprova === 'admin') return true;
  if (!GESTAO.includes(cargoDeQuemAprova)) return false;
  if (cargoPedido === 'admin' || cargoPedido === 'subadmin') return false;
  return nivelDoCargo(cargoDeQuemAprova) >= nivelDoCargo(cargoPedido);
}

// Uma saída só é aprovada por quem tem cargo mais alto do que quem a registou
const podeAprovarSaida = (cargoDeQuemAprova, cargoDeQuemRegistou) =>
  GESTAO.includes(cargoDeQuemAprova) && nivelDoCargo(cargoDeQuemAprova) > nivelDoCargo(cargoDeQuemRegistou);

/* ===================== NOTIFICAÇÕES ===================== */

// "vendedor 2" (cargo + número)
const rotuloDoCargo = (cargo, numeroCargo) => (numeroCargo ? `${cargo} ${numeroCargo}` : cargo);

// "vendedor 2 (Flávio Ernandes Manuel)": o admin sabe quem é quem pelo cargo e pelo nome
const descreverAutor = (autor) => `${rotuloDoCargo(autor.cargo, autor.numeroCargo)} (${autor.nome})`;

const limitarMensagem = (mensagem) => String(mensagem).slice(0, 450);

// Avisa o admin sobre o que outra pessoa fez. Ações do próprio admin não geram aviso.
async function avisarAdmin(banco, autor, tipo, mensagem) {
  if (autor.cargo === 'admin') return;
  await banco.query("INSERT INTO notificacoes (tipo, mensagem, destino) VALUES (?, ?, 'admin')", [tipo, limitarMensagem(mensagem)]);
}

// Uma notificação para cada cargo da lista (cada cargo vê só as suas)
async function avisarCargos(banco, cargos, tipo, mensagem) {
  const conteudo = limitarMensagem(mensagem);
  for (const cargo of cargos) {
    await banco.query('INSERT INTO notificacoes (tipo, mensagem, destino) VALUES (?, ?, ?)', [tipo, conteudo, cargo]);
  }
}

// Avisos para toda a gestão
const avisarGestao = (banco, tipo, mensagem) => avisarCargos(banco, GESTAO, tipo, mensagem);

// Cada cargo vê só as suas notificações
aplicacao.get('/api/notificacoes', autenticar(...GESTAO), tratarRota('Erro ao buscar notificações.', async (requisicao, resposta) => {
  const [notificacoes] = await conexoes.query(
    `SELECT n.*, u.usuario, u.cargo, u.status AS status_conta
       FROM notificacoes n
       LEFT JOIN usuarios u ON u.id = n.usuario_id
      WHERE n.destino = ?
      ORDER BY n.lida ASC, n.id DESC
      LIMIT 100`,
    [requisicao.usuario.cargo]
  );
  resposta.json(notificacoes);
}));

aplicacao.put('/api/notificacoes/lidas', autenticar(...GESTAO), tratarRota('Erro ao actualizar notificações.', async (requisicao, resposta) => {
  await conexoes.query('UPDATE notificacoes SET lida = 1 WHERE lida = 0 AND destino = ?', [requisicao.usuario.cargo]);
  resposta.json({ mensagem: 'Notificações marcadas como lidas.' });
}));

aplicacao.put('/api/notificacoes/:id/lida', autenticar(...GESTAO), tratarRota('Erro ao actualizar notificação.', async (requisicao, resposta) => {
  await conexoes.query('UPDATE notificacoes SET lida = 1 WHERE id = ? AND destino = ?', [lerIdentificador(requisicao), requisicao.usuario.cargo]);
  resposta.json({ mensagem: 'Notificação marcada como lida.' });
}));

aplicacao.delete('/api/notificacoes/:id', autenticar(...GESTAO), tratarRota('Erro ao excluir notificação.', async (requisicao, resposta) => {
  await conexoes.query('DELETE FROM notificacoes WHERE id = ? AND destino = ?', [lerIdentificador(requisicao), requisicao.usuario.cargo]);
  resposta.json({ mensagem: 'Notificação excluída.' });
}));

// Confere validades e estoque; avisa a gestão uma única vez por situação
async function verificarAlertas() {
  const [produtos] = await conexoes.query(
    `SELECT id, nome, estoque, data_expiracao, aviso_validade, aviso_estoque,
            DATEDIFF(data_expiracao, CURDATE()) AS dias
       FROM produtos`
  );

  for (const produto of produtos) {
    let situacaoValidade = 0; // 0 = normal, 1 = vai expirar, 2 = expirou
    if (produto.dias !== null) {
      if (produto.dias < 0) situacaoValidade = 2;
      else if (produto.dias <= DIAS_AVISO_VALIDADE) situacaoValidade = 1;
    }

    if (situacaoValidade !== produto.aviso_validade) {
      if (situacaoValidade === 2) {
        await avisarGestao(conexoes, 'produto_expirado', `O produto ${produto.nome} expirou em ${formatarData(produto.data_expiracao)}.`);
      } else if (situacaoValidade === 1 && produto.aviso_validade === 0) {
        const prazo = produto.dias === 0 ? 'expira hoje' : `expira em ${produto.dias} dia(s)`;
        await avisarGestao(conexoes, 'produto_a_expirar', `O produto ${produto.nome} ${prazo} (${formatarData(produto.data_expiracao)}).`);
      }
      await conexoes.query('UPDATE produtos SET aviso_validade = ? WHERE id = ?', [situacaoValidade, produto.id]);
    }

    if (produto.estoque <= 0 && !produto.aviso_estoque) {
      await avisarGestao(conexoes, 'estoque_esgotado', `O estoque do produto ${produto.nome} acabou.`);
      await conexoes.query('UPDATE produtos SET aviso_estoque = 1 WHERE id = ?', [produto.id]);
    } else if (produto.estoque > 0 && produto.aviso_estoque) {
      await conexoes.query('UPDATE produtos SET aviso_estoque = 0 WHERE id = ?', [produto.id]);
    }
  }
}

const verificarAlertasSemBloquear = () =>
  verificarAlertas().catch((erro) => console.error('Alertas ->', erro.sqlMessage || erro.message));

/* ===================== ENTRAR, CRIAR CONTA E SENHA ===================== */

aplicacao.post('/api/login', tratarRota('Erro ao entrar.', async (requisicao, resposta) => {
  const nomeUsuario = texto(requisicao.body.usuario);
  const senha = String(requisicao.body.senha ?? '');
  if (!nomeUsuario || !senha) throw new ErroNegocio(400, 'Informe o usuário e a senha.');

  const [[conta]] = await conexoes.query('SELECT * FROM usuarios WHERE usuario = ?', [nomeUsuario]);

  // Conta bloqueada: só o programador desbloqueia, gerando uma nova senha
  if (conta && conta.bloqueado) throw new ErroNegocio(423, MENSAGEM_DE_BLOQUEIO);

  const senhaCorreta = await bcrypt.compare(senha, conta ? conta.senha : HASH_DE_COMPARACAO);
  if (!conta || !senhaCorreta) {
    if (!conta) throw new ErroNegocio(401, 'Usuário ou senha incorretos.');

    // Cada erro conta; à 5ª tentativa errada a conta fica bloqueada
    await conexoes.query(
      'UPDATE usuarios SET tentativas_falhadas = tentativas_falhadas + 1, bloqueado = (tentativas_falhadas >= ?) WHERE id = ?',
      [MAXIMO_TENTATIVAS_DE_ENTRADA, conta.id]
    );
    const tentativasRestantes = MAXIMO_TENTATIVAS_DE_ENTRADA - (conta.tentativas_falhadas + 1);
    if (tentativasRestantes <= 0) {
      await avisarCargos(conexoes, GESTAO, 'conta_bloqueada',
        `A conta de ${rotuloDoCargo(conta.cargo, conta.numero_cargo)} (${conta.nome}) foi bloqueada depois de ` +
        `${MAXIMO_TENTATIVAS_DE_ENTRADA} tentativas erradas. Só o programador a desbloqueia.`);
      throw new ErroNegocio(423, MENSAGEM_DE_BLOQUEIO);
    }
    throw new ErroNegocio(401,
      `Usuário ou senha incorretos. Restam ${tentativasRestantes} tentativa(s) antes de a conta ser bloqueada.`);
  }
  if (conta.tentativas_falhadas > 0) {
    await conexoes.query('UPDATE usuarios SET tentativas_falhadas = 0 WHERE id = ?', [conta.id]);
  }
  if (conta.status === 'pendente') {
    throw new ErroNegocio(403, 'A sua conta ainda aguarda aprovação do admin ou do gerente.');
  }

  const token = criarToken({
    id: conta.id, nome: conta.nome, usuario: conta.usuario, cargo: conta.cargo, numeroCargo: conta.numero_cargo
  });
  resposta.json({
    id: conta.id, nome: conta.nome, usuario: conta.usuario, cargo: conta.cargo,
    numero_cargo: conta.numero_cargo, status: conta.status, token
  });
}));

// Criar conta: a pessoa escreve o próprio cargo. A conta fica pendente e a ficha do funcionário é criada.
aplicacao.post('/api/usuarios/registrar', tratarRota('Erro ao criar conta.', async (requisicao, resposta) => {
  const corpo = requisicao.body;
  const nomeCompleto = texto(corpo.nome_completo ?? corpo.nome);
  const nomeUsuario = texto(corpo.usuario);
  const senha = String(corpo.senha ?? '');
  const cargo = reconhecerCargo(corpo.cargo);
  const telefone = texto(corpo.telefone);

  const invalidos = [];
  if (!nomeCompletoValido(nomeCompleto)) invalidos.push('nome completo (nome e sobrenome)');
  if (!nomeUsuario || !FORMATO_USUARIO.test(nomeUsuario)) invalidos.push('usuário (3 a 30 letras, números, ponto, hífen ou sublinhado)');
  if (senha.length < MINIMO_CARACTERES_SENHA || senha.length > MAXIMO_CARACTERES_SENHA) {
    invalidos.push(`senha (${MINIMO_CARACTERES_SENHA} a ${MAXIMO_CARACTERES_SENHA} caracteres)`);
  }
  if (!cargo) invalidos.push('cargo (escreva admin, subadmin, gerente, subgerente ou vendedor)');
  if (!telefone || !telefoneValido(telefone)) invalidos.push(`telefone (mínimo ${MINIMO_DIGITOS_TELEFONE} dígitos)`);
  exigirCampos(invalidos);

  const hashSenha = await bcrypt.hash(senha, CUSTO_DO_HASH);

  await transacao(async (conexao) => {
    const [existentes] = await conexao.query('SELECT id FROM usuarios WHERE usuario = ?', [nomeUsuario]);
    if (existentes.length) throw new ErroNegocio(409, 'Este usuário já existe. Escolha outro.');

    const numeroCargo = await proximoNumeroDoCargo(conexao, cargo);
    const [resultado] = await conexao.query(
      "INSERT INTO usuarios (nome, usuario, senha, cargo, numero_cargo, status) VALUES (?, ?, ?, ?, ?, 'pendente')",
      [nomeCompleto, nomeUsuario, hashSenha, cargo, numeroCargo]
    );
    await conexao.query(
      'INSERT INTO funcionarios (usuario_id, nome_completo, profissao, telefone) VALUES (?, ?, ?, ?)',
      [resultado.insertId, nomeCompleto, cargo, telefone]
    );

    const mensagem = limitarMensagem(
      `Nova conta pendente: ${rotuloDoCargo(cargo, numeroCargo)} (${nomeCompleto}), telefone ${telefone}. Aguarda aprovação.`
    );
    // O aviso vai para os cargos que podem aprovar esta conta
    const destinos = GESTAO.filter((destino) => podeAprovarConta(destino, cargo));
    for (const destino of destinos) {
      await conexao.query(
        'INSERT INTO notificacoes (tipo, mensagem, usuario_id, destino) VALUES (?, ?, ?, ?)',
        ['nova_conta', mensagem, resultado.insertId, destino]
      );
    }
  });

  resposta.status(201).json({ mensagem: 'Conta criada. Aguarde a aprovação para poder entrar.' });
}));

aplicacao.get('/api/usuarios/pendentes', autenticar(...GESTAO), tratarRota('Erro ao buscar contas pendentes.', async (requisicao, resposta) => {
  const [usuarios] = await conexoes.query(
    `SELECT u.id, u.nome, u.usuario, u.cargo, u.numero_cargo, u.status, f.telefone
       FROM usuarios u
       LEFT JOIN funcionarios f ON f.usuario_id = u.id
      WHERE u.status = 'pendente'
      ORDER BY u.id`
  );
  resposta.json(usuarios);
}));

async function buscarContaPendente(requisicao) {
  const [[conta]] = await conexoes.query('SELECT * FROM usuarios WHERE id = ?', [lerIdentificador(requisicao)]);
  if (!conta) throw new ErroNegocio(404, 'Conta não encontrada.');
  if (conta.status !== 'pendente') throw new ErroNegocio(400, 'Esta conta já foi tratada.');
  if (!podeAprovarConta(requisicao.usuario.cargo, conta.cargo)) {
    throw new ErroNegocio(403, 'O seu cargo não permite tratar esta conta. Contas de admin e de subadmin só o admin aprova.');
  }
  return conta;
}

aplicacao.put('/api/usuarios/aprovar/:id', autenticar(...GESTAO), tratarRota('Erro ao aprovar conta.', async (requisicao, resposta) => {
  const conta = await buscarContaPendente(requisicao);
  await conexoes.query("UPDATE usuarios SET status = 'ativo' WHERE id = ?", [conta.id]);
  await conexoes.query("UPDATE notificacoes SET lida = 1 WHERE usuario_id = ? AND tipo = 'nova_conta'", [conta.id]);
  await avisarAdmin(conexoes, requisicao.usuario, 'conta_aprovada',
    `${descreverAutor(requisicao.usuario)} aprovou a conta de ${rotuloDoCargo(conta.cargo, conta.numero_cargo)} (${conta.nome}).`);
  resposta.json({ mensagem: `Conta de ${conta.nome} aprovada.` });
}));

aplicacao.delete('/api/usuarios/recusar/:id', autenticar(...GESTAO), tratarRota('Erro ao recusar conta.', async (requisicao, resposta) => {
  const conta = await buscarContaPendente(requisicao);
  await transacao(async (conexao) => {
    await conexao.query('DELETE FROM funcionarios WHERE usuario_id = ?', [conta.id]);
    await conexao.query('DELETE FROM notificacoes WHERE usuario_id = ?', [conta.id]);
    await conexao.query('DELETE FROM usuarios WHERE id = ?', [conta.id]);
    await avisarAdmin(conexao, requisicao.usuario, 'conta_recusada',
      `${descreverAutor(requisicao.usuario)} recusou a conta de ${rotuloDoCargo(conta.cargo, conta.numero_cargo)} (${conta.nome}).`);
  });
  resposta.json({ mensagem: `Conta de ${conta.nome} recusada.` });
}));

aplicacao.post('/api/trocar-senha', autenticar(), tratarRota('Erro ao trocar a senha.', async (requisicao, resposta) => {
  const senhaAtual = String(requisicao.body.senhaAtual ?? '');
  const novaSenha = String(requisicao.body.novaSenha ?? '');
  if (!senhaAtual) throw new ErroNegocio(400, 'Informe a senha atual.');
  if (novaSenha.length < MINIMO_CARACTERES_SENHA || novaSenha.length > MAXIMO_CARACTERES_SENHA) {
    throw new ErroNegocio(400, `A nova senha deve ter entre ${MINIMO_CARACTERES_SENHA} e ${MAXIMO_CARACTERES_SENHA} caracteres.`);
  }
  if (novaSenha === senhaAtual) throw new ErroNegocio(400, 'A nova senha deve ser diferente da atual.');

  const [[conta]] = await conexoes.query('SELECT senha FROM usuarios WHERE id = ?', [requisicao.usuario.id]);
  if (!conta || !(await bcrypt.compare(senhaAtual, conta.senha))) throw new ErroNegocio(400, 'A senha atual está incorreta.');

  await conexoes.query('UPDATE usuarios SET senha = ? WHERE id = ?', [await bcrypt.hash(novaSenha, CUSTO_DO_HASH), requisicao.usuario.id]);
  resposta.json({ mensagem: 'Senha alterada com sucesso.' });
}));

/* ===================== PRODUTOS ===================== */

const SELECIONAR_PRODUTOS = `
  SELECT p.*, (p.preco_venda - p.preco_compra) AS lucro, DATEDIFF(p.data_expiracao, CURDATE()) AS dias_validade
    FROM produtos p`;

// Todos os campos do produto são obrigatórios
function lerProduto(corpo) {
  const produto = {
    nome: texto(corpo.nome),
    marca: texto(corpo.marca),
    categoria: texto(corpo.categoria),
    preco_compra: numero(corpo.preco_compra),
    preco_venda: numero(corpo.preco_venda),
    estoque: numero(corpo.estoque),
    data_fabricacao: lerData(corpo.data_fabricacao),
    data_expiracao: lerData(corpo.data_expiracao)
  };

  const invalidos = [];
  if (!produto.nome || produto.nome.length < 2) invalidos.push('nome');
  if (!produto.marca) invalidos.push('marca');
  if (!produto.categoria) invalidos.push('categoria');
  if (!(produto.preco_compra > 0)) invalidos.push('preço de compra');
  if (!(produto.preco_venda > 0)) invalidos.push('preço de venda');
  if (!Number.isInteger(produto.estoque) || produto.estoque < 0) invalidos.push('estoque');
  if (!produto.data_fabricacao || produto.data_fabricacao > dataDeHoje()) invalidos.push('data de fabricação (não pode ser futura)');
  if (!produto.data_expiracao) invalidos.push('data de expiração');
  else if (produto.data_fabricacao && produto.data_expiracao < produto.data_fabricacao) {
    invalidos.push('data de expiração (anterior à fabricação)');
  }
  exigirCampos(invalidos);
  return produto;
}

aplicacao.get('/api/produtos', autenticar(), tratarRota('Erro ao buscar produtos.', async (requisicao, resposta) => {
  const [produtos] = await conexoes.query(`${SELECIONAR_PRODUTOS} ORDER BY p.nome`);
  if (requisicao.usuario.cargo === 'vendedor') {
    // O vendedor não precisa de ver o preço de compra nem o lucro
    return resposta.json(produtos.map(({ preco_compra, lucro, ...visiveis }) => visiveis));
  }
  resposta.json(produtos);
}));

aplicacao.post('/api/produtos', autenticar(...GESTAO), tratarRota('Erro ao cadastrar produto.', async (requisicao, resposta) => {
  const produto = lerProduto(requisicao.body);
  await conexoes.query(
    `INSERT INTO produtos (nome, marca, categoria, preco_compra, preco_venda, estoque, data_fabricacao, data_expiracao)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [produto.nome, produto.marca, produto.categoria, produto.preco_compra, produto.preco_venda, produto.estoque, produto.data_fabricacao, produto.data_expiracao]
  );
  verificarAlertasSemBloquear();
  resposta.status(201).json({ mensagem: 'Produto cadastrado com sucesso.' });
}));

aplicacao.put('/api/produtos/:id', autenticar(...GESTAO), tratarRota('Erro ao actualizar produto.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  const produto = lerProduto(requisicao.body);
  const [resultado] = await conexoes.query(
    `UPDATE produtos SET nome = ?, marca = ?, categoria = ?, preco_compra = ?, preco_venda = ?, estoque = ?,
            data_fabricacao = ?, data_expiracao = ? WHERE id = ?`,
    [produto.nome, produto.marca, produto.categoria, produto.preco_compra, produto.preco_venda, produto.estoque,
      produto.data_fabricacao, produto.data_expiracao, identificador]
  );
  if (!resultado.affectedRows) throw new ErroNegocio(404, 'Produto não encontrado.');
  await avisarAdmin(conexoes, requisicao.usuario, 'produto_editado', `${descreverAutor(requisicao.usuario)} editou o produto ${produto.nome}.`);
  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Produto actualizado com sucesso.' });
}));

aplicacao.delete('/api/produtos/:id', autenticar(...GESTAO), tratarRota('Erro ao excluir produto.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  const [[produto]] = await conexoes.query('SELECT nome FROM produtos WHERE id = ?', [identificador]);
  if (!produto) throw new ErroNegocio(404, 'Produto não encontrado.');
  await conexoes.query('DELETE FROM produtos WHERE id = ?', [identificador]);
  await avisarAdmin(conexoes, requisicao.usuario, 'produto_excluido', `${descreverAutor(requisicao.usuario)} excluiu o produto ${produto.nome}.`);
  resposta.json({ mensagem: 'Produto excluído.' });
}));

/* ===================== FUNCIONÁRIOS ===================== */

// A ficha completa (a "documentação") tem todos os campos obrigatórios
function lerFicha(corpo) {
  const ficha = {
    nome_completo: texto(corpo.nome_completo),
    profissao: texto(corpo.profissao),
    telefone: texto(corpo.telefone),
    telefone_familiar: texto(corpo.telefone_familiar),
    numero_bi: texto(corpo.numero_bi),
    data_nasc: lerData(corpo.data_nasc),
    sexo: texto(corpo.sexo),
    estado_civil: texto(corpo.estado_civil),
    bairro: texto(corpo.bairro),
    naturalidade: texto(corpo.naturalidade),
    habilitacao_literaria: texto(corpo.habilitacao_literaria),
    numero_familiares: numero(corpo.numero_familiares),
    email: texto(corpo.email),
    data_admissao: lerData(corpo.data_admissao),
    salario_base: numero(corpo.salario_base),
    subsidios: numero(corpo.subsidios),
    experiencia_trabalho: texto(corpo.experiencia_trabalho)
  };

  const invalidos = [];
  if (!nomeCompletoValido(ficha.nome_completo)) invalidos.push('nome completo');
  if (!ficha.profissao) invalidos.push('profissão');
  if (!ficha.telefone || !telefoneValido(ficha.telefone)) invalidos.push('telefone próprio');
  if (!ficha.telefone_familiar || !telefoneValido(ficha.telefone_familiar)) invalidos.push('telefone de familiar');
  if (!ficha.numero_bi || !FORMATO_BI.test(ficha.numero_bi)) invalidos.push('nº do BI');
  if (!ficha.data_nasc || ficha.data_nasc >= dataDeHoje() || calcularIdade(ficha.data_nasc) < IDADE_MINIMA_FUNCIONARIO) {
    invalidos.push(`data de nascimento (idade mínima ${IDADE_MINIMA_FUNCIONARIO} anos)`);
  }
  if (!ficha.sexo) invalidos.push('sexo');
  if (!ficha.estado_civil) invalidos.push('estado civil');
  if (!ficha.bairro) invalidos.push('bairro atual');
  if (!ficha.naturalidade) invalidos.push('naturalidade');
  if (!ficha.habilitacao_literaria) invalidos.push('habilitação literária');
  if (!Number.isInteger(ficha.numero_familiares) || ficha.numero_familiares < 0) invalidos.push('nº de familiares');
  if (!ficha.email || !FORMATO_EMAIL.test(ficha.email)) invalidos.push('e-mail');
  if (!ficha.data_admissao || ficha.data_admissao > dataDeHoje()) invalidos.push('data de admissão (não pode ser futura)');
  else if (ficha.data_nasc && ficha.data_admissao < ficha.data_nasc) invalidos.push('data de admissão (anterior ao nascimento)');
  if (!(ficha.salario_base > 0)) invalidos.push('salário base');
  if (!(ficha.subsidios >= 0)) invalidos.push('subsídios');
  if (!ficha.experiencia_trabalho || ficha.experiencia_trabalho.length < 5) invalidos.push('experiência de trabalho');
  exigirCampos(invalidos);

  ficha.idade = calcularIdade(ficha.data_nasc);
  return ficha;
}

const COLUNAS_FICHA = [
  'nome_completo', 'profissao', 'telefone', 'telefone_familiar', 'numero_bi', 'data_nasc', 'idade', 'sexo',
  'estado_civil', 'bairro', 'naturalidade', 'habilitacao_literaria', 'numero_familiares', 'email',
  'data_admissao', 'salario_base', 'subsidios', 'experiencia_trabalho'
];

aplicacao.get('/api/funcionarios', autenticar(...GESTAO), tratarRota('Erro ao buscar funcionários.', async (requisicao, resposta) => {
  const [funcionarios] = await conexoes.query(
    `SELECT f.*, u.usuario, u.cargo, u.numero_cargo, u.status AS status_conta
       FROM funcionarios f
       LEFT JOIN usuarios u ON u.id = f.usuario_id
      ORDER BY f.nome_completo`
  );
  resposta.json(funcionarios);
}));

aplicacao.post('/api/funcionarios', autenticar(...GESTAO), tratarRota('Erro ao cadastrar funcionário.', async (requisicao, resposta) => {
  const ficha = lerFicha(requisicao.body);
  await conexoes.query(
    `INSERT INTO funcionarios (${COLUNAS_FICHA.join(', ')}) VALUES (${COLUNAS_FICHA.map(() => '?').join(', ')})`,
    COLUNAS_FICHA.map((coluna) => ficha[coluna])
  );
  await avisarAdmin(conexoes, requisicao.usuario, 'funcionario_criado', `${descreverAutor(requisicao.usuario)} cadastrou o funcionário ${ficha.nome_completo}.`);
  resposta.status(201).json({ mensagem: 'Funcionário cadastrado com sucesso.' });
}));

aplicacao.put('/api/funcionarios/:id', autenticar(...GESTAO), tratarRota('Erro ao actualizar funcionário.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  const ficha = lerFicha(requisicao.body);

  await transacao(async (conexao) => {
    const [[existente]] = await conexao.query('SELECT usuario_id FROM funcionarios WHERE id = ?', [identificador]);
    if (!existente) throw new ErroNegocio(404, 'Funcionário não encontrado.');
    await conexao.query(
      `UPDATE funcionarios SET ${COLUNAS_FICHA.map((coluna) => `${coluna} = ?`).join(', ')} WHERE id = ?`,
      [...COLUNAS_FICHA.map((coluna) => ficha[coluna]), identificador]
    );
    if (existente.usuario_id) {
      await conexao.query('UPDATE usuarios SET nome = ? WHERE id = ?', [ficha.nome_completo, existente.usuario_id]);
    }
  });

  await avisarAdmin(conexoes, requisicao.usuario, 'funcionario_editado', `${descreverAutor(requisicao.usuario)} editou a ficha de ${ficha.nome_completo}.`);
  resposta.json({ mensagem: 'Funcionário actualizado com sucesso.' });
}));

aplicacao.delete('/api/funcionarios/:id', autenticar(...GESTAO), tratarRota('Erro ao excluir funcionário.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  const [[funcionario]] = await conexoes.query('SELECT nome_completo FROM funcionarios WHERE id = ?', [identificador]);
  if (!funcionario) throw new ErroNegocio(404, 'Funcionário não encontrado.');
  await conexoes.query('DELETE FROM funcionarios WHERE id = ?', [identificador]);
  await avisarAdmin(conexoes, requisicao.usuario, 'funcionario_excluido', `${descreverAutor(requisicao.usuario)} excluiu o funcionário ${funcionario.nome_completo}.`);
  resposta.json({ mensagem: 'Funcionário excluído.' });
}));

/* ===================== VENDAS E FATURAS ===================== */

// O servidor recalcula preço, total e troco; o vendedor vem do token.
aplicacao.post('/api/vendas', autenticar(), tratarRota('Erro ao finalizar a venda.', async (requisicao, resposta) => {
  const { itens, valor_pago: valorPagoRecebido } = requisicao.body;
  const clienteNome = texto(requisicao.body.cliente_nome) || 'Consumidor Final';
  const metodoPagamento = texto(requisicao.body.metodo_pagamento) || METODOS_PAGAMENTO[0];
  const valorPago = numero(valorPagoRecebido);

  if (!Array.isArray(itens) || itens.length === 0) throw new ErroNegocio(400, 'O carrinho está vazio.');
  if (!METODOS_PAGAMENTO.includes(metodoPagamento)) throw new ErroNegocio(400, 'Forma de pagamento inválida.');
  if (valorPago === null || !(valorPago >= 0)) throw new ErroNegocio(400, 'Informe o valor pago.');

  // Junta linhas repetidas do mesmo produto
  const quantidades = new Map();
  for (const item of itens) {
    const produtoId = Number(item.produto_id);
    const quantidade = Number(item.quantidade);
    if (!Number.isInteger(produtoId) || !Number.isInteger(quantidade) || quantidade <= 0) {
      throw new ErroNegocio(400, 'Item inválido no carrinho.');
    }
    quantidades.set(produtoId, (quantidades.get(produtoId) || 0) + quantidade);
  }

  const venda = await transacao(async (conexao) => {
    const itensFatura = [];
    let total = 0;

    for (const [produtoId, quantidade] of quantidades) {
      const [[produto]] = await conexao.query('SELECT * FROM produtos WHERE id = ? FOR UPDATE', [produtoId]);
      if (!produto) throw new ErroNegocio(404, 'Um dos produtos do carrinho já não existe.');
      if (produto.estoque < quantidade) {
        throw new ErroNegocio(400, `Estoque insuficiente de ${produto.nome} (disponível: ${produto.estoque}).`);
      }
      const subtotal = arredondar(produto.preco_venda * quantidade);
      total = arredondar(total + subtotal);
      itensFatura.push({
        produto_id: produto.id, produto_nome: produto.nome, quantidade, preco_unitario: produto.preco_venda, subtotal
      });
    }

    if (valorPago < total) throw new ErroNegocio(400, `O valor pago é menor que o total (${formatarKz(total)}).`);
    const troco = arredondar(valorPago - total);

    const [fatura] = await conexao.query(
      `INSERT INTO faturas (cliente_nome, vendedor_id, vendedor_nome, total, valor_pago, troco, metodo_pagamento)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [clienteNome, requisicao.usuario.id, requisicao.usuario.nome, total, valorPago, troco, metodoPagamento]
    );
    for (const item of itensFatura) {
      await conexao.query(
        `INSERT INTO itens_fatura (fatura_id, produto_id, produto_nome, quantidade, preco_unitario, subtotal)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [fatura.insertId, item.produto_id, item.produto_nome, item.quantidade, item.preco_unitario, item.subtotal]
      );
      await conexao.query('UPDATE produtos SET estoque = estoque - ? WHERE id = ?', [item.quantidade, item.produto_id]);
    }

    return {
      id: fatura.insertId, total, valor_pago: valorPago, troco, itens: itensFatura,
      cliente_nome: clienteNome, vendedor_nome: requisicao.usuario.nome, metodo_pagamento: metodoPagamento,
      data_venda: new Date().toISOString(), mensagem: 'Venda finalizada com sucesso.'
    };
  });

  verificarAlertasSemBloquear();
  resposta.status(201).json(venda);
}));

aplicacao.get('/api/faturas', autenticar(), tratarRota('Erro ao buscar faturas.', async (requisicao, resposta) => {
  const [faturas] = await conexoes.query('SELECT * FROM faturas ORDER BY id DESC LIMIT 500');
  resposta.json(faturas);
}));

aplicacao.get('/api/faturas/:id/itens', autenticar(), tratarRota('Erro ao buscar itens da fatura.', async (requisicao, resposta) => {
  const [itens] = await conexoes.query('SELECT * FROM itens_fatura WHERE fatura_id = ? ORDER BY id', [lerIdentificador(requisicao)]);
  resposta.json(itens);
}));

aplicacao.put('/api/faturas/:id', autenticar(...GESTAO), tratarRota('Erro ao editar fatura.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  const clienteNome = texto(requisicao.body.cliente_nome);
  const metodoPagamento = texto(requisicao.body.metodo_pagamento);
  exigirCampos([
    ...(clienteNome ? [] : ['nome do cliente']),
    ...(metodoPagamento && METODOS_PAGAMENTO.includes(metodoPagamento) ? [] : ['forma de pagamento'])
  ]);

  const [resultado] = await conexoes.query(
    'UPDATE faturas SET cliente_nome = ?, metodo_pagamento = ? WHERE id = ?',
    [clienteNome, metodoPagamento, identificador]
  );
  if (!resultado.affectedRows) throw new ErroNegocio(404, 'Fatura não encontrada.');
  await avisarAdmin(conexoes, requisicao.usuario, 'fatura_editada', `${descreverAutor(requisicao.usuario)} editou a fatura #${identificador}.`);
  resposta.json({ mensagem: 'Fatura actualizada com sucesso.' });
}));

// Excluir uma fatura cancela a venda: os produtos voltam ao estoque
aplicacao.delete('/api/faturas/:id', autenticar(...GESTAO), tratarRota('Erro ao excluir fatura.', async (requisicao, resposta) => {
  const identificador = lerIdentificador(requisicao);
  await transacao(async (conexao) => {
    const [[fatura]] = await conexao.query('SELECT id FROM faturas WHERE id = ?', [identificador]);
    if (!fatura) throw new ErroNegocio(404, 'Fatura não encontrada.');
    const [itens] = await conexao.query('SELECT produto_id, quantidade FROM itens_fatura WHERE fatura_id = ?', [identificador]);
    for (const item of itens) {
      if (item.produto_id) await conexao.query('UPDATE produtos SET estoque = estoque + ? WHERE id = ?', [item.quantidade, item.produto_id]);
    }
    await conexao.query('DELETE FROM itens_fatura WHERE fatura_id = ?', [identificador]);
    await conexao.query('DELETE FROM faturas WHERE id = ?', [identificador]);
    await avisarAdmin(conexao, requisicao.usuario, 'fatura_excluida', `${descreverAutor(requisicao.usuario)} excluiu a fatura #${identificador}.`);
  });
  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Fatura excluída e produtos devolvidos ao estoque.' });
}));

/* ===================== SAÍDAS (dinheiro, produtos e adiantamentos) ===================== */
// Admin: a saída vale logo.
// Subadmin, gerente e subgerente: a saída fica pendente e só desconta (dinheiro ou estoque)
// quando o admin ou um cargo superior aprova.
// Editar: só o admin. Eliminar: o admin elimina qualquer uma; os outros só as suas (e o admin é avisado).

const cargoBaseDaSaida = (saida) => String(saida.usuario_cargo).split(' ')[0];

function descreverSaida(saida) {
  if (saida.tipo === 'produto') return `${saida.quantidade} x ${saida.produto_nome} (custo ${formatarKz(saida.valor)})`;
  if (saida.tipo === 'adiantamento') return `adiantamento de ${formatarKz(saida.valor)} a ${saida.funcionario_nome}`;
  return `${formatarKz(saida.valor)} em dinheiro`;
}

// Tira do estoque os produtos de uma saída que acabou de ser aprovada
async function baixarEstoqueDaSaida(conexao, saida) {
  if (saida.tipo !== 'produto') return;
  const [[produto]] = await conexao.query('SELECT id, nome, estoque FROM produtos WHERE id = ? FOR UPDATE', [saida.produto_id]);
  if (!produto) throw new ErroNegocio(404, 'O produto desta saída já não existe.');
  if (produto.estoque < saida.quantidade) {
    throw new ErroNegocio(400, `Estoque insuficiente de ${produto.nome} (disponível: ${produto.estoque}).`);
  }
  await conexao.query('UPDATE produtos SET estoque = estoque - ? WHERE id = ?', [saida.quantidade, produto.id]);
}

async function buscarSaida(conexao, requisicao) {
  const [[saida]] = await conexao.query('SELECT * FROM saidas WHERE id = ? FOR UPDATE', [lerIdentificador(requisicao)]);
  if (!saida) throw new ErroNegocio(404, 'Saída não encontrada.');
  return saida;
}

// Avisa quem registou a saída (o grupo do seu cargo) e o admin sobre a decisão
async function avisarDecisaoDaSaida(conexao, saida, quemDecidiu, decisao) {
  const mensagem = `A saída #${saida.id} de ${saida.usuario_cargo} (${saida.usuario_nome}), ${descreverSaida(saida)}, ` +
    `foi ${decisao} por ${descreverAutor(quemDecidiu)}.`;
  const destinos = [cargoBaseDaSaida(saida)];
  if (quemDecidiu.cargo !== 'admin') destinos.push('admin');
  await avisarCargos(conexao, destinos, `saida_${decisao}`, mensagem);
}

aplicacao.get('/api/saidas', autenticar(...GESTAO), tratarRota('Erro ao buscar saídas.', async (requisicao, resposta) => {
  const eu = requisicao.usuario;
  const [saidas] = await conexoes.query('SELECT * FROM saidas ORDER BY id DESC LIMIT 300');

  const resultado = saidas
    .map((saida) => ({
      ...saida,
      usuario_rotulo: saida.usuario_cargo,
      pode_aprovar: saida.status === 'pendente' && podeAprovarSaida(eu.cargo, cargoBaseDaSaida(saida)),
      pode_editar: eu.cargo === 'admin',
      pode_excluir: eu.cargo === 'admin' || saida.usuario_id === eu.id,
      pode_devolver: saida.status === 'aprovada' && (eu.cargo === 'admin' || saida.usuario_id === eu.id)
    }))
    // O admin vê tudo. Os outros veem as suas saídas e as pendentes que podem aprovar.
    .filter((saida) => eu.cargo === 'admin' || saida.usuario_id === eu.id || saida.pode_aprovar);

  resposta.json(resultado);
}));

aplicacao.post('/api/saidas', autenticar(...GESTAO), tratarRota('Erro ao registar saída.', async (requisicao, resposta) => {
  const corpo = requisicao.body;
  const tipo = texto(corpo.tipo);
  const motivo = texto(corpo.motivo);
  const valorInformado = numero(corpo.valor);
  const quantidade = numero(corpo.quantidade);
  const produtoId = numero(corpo.produto_id);
  const funcionarioId = numero(corpo.funcionario_id);

  if (!['dinheiro', 'produto', 'adiantamento'].includes(tipo)) throw new ErroNegocio(400, 'Tipo de saída inválido.');

  const invalidos = [];
  if (!motivo || motivo.length < 3) invalidos.push('motivo');
  if (tipo !== 'produto' && !(valorInformado > 0)) invalidos.push('valor');
  if (tipo === 'produto') {
    if (!Number.isInteger(produtoId)) invalidos.push('produto');
    if (!Number.isInteger(quantidade) || quantidade <= 0) invalidos.push('quantidade');
  }
  if (tipo === 'adiantamento' && !Number.isInteger(funcionarioId)) invalidos.push('funcionário');
  exigirCampos(invalidos);

  const autor = requisicao.usuario;
  const rotuloAutor = rotuloDoCargo(autor.cargo, autor.numeroCargo);
  const aprovadaNaHora = autor.cargo === 'admin';

  await transacao(async (conexao) => {
    let valor = valorInformado;
    let produto = null;
    let funcionario = null;

    if (tipo === 'produto') {
      [[produto]] = await conexao.query('SELECT * FROM produtos WHERE id = ? FOR UPDATE', [produtoId]);
      if (!produto) throw new ErroNegocio(404, 'Produto não encontrado.');
      if (produto.estoque < quantidade) throw new ErroNegocio(400, `Estoque insuficiente de ${produto.nome} (disponível: ${produto.estoque}).`);
      valor = arredondar(produto.preco_compra * quantidade);
    }

    if (tipo === 'adiantamento') {
      [[funcionario]] = await conexao.query('SELECT id, nome_completo FROM funcionarios WHERE id = ?', [funcionarioId]);
      if (!funcionario) throw new ErroNegocio(404, 'Funcionário não encontrado.');
    }

    const saida = {
      tipo, valor, motivo,
      quantidade: tipo === 'produto' ? quantidade : null,
      produto_id: produto ? produto.id : null,
      produto_nome: produto ? produto.nome : null,
      funcionario_id: funcionario ? funcionario.id : null,
      funcionario_nome: funcionario ? funcionario.nome_completo : null,
      usuario_cargo: rotuloAutor
    };

    await conexao.query(
      `INSERT INTO saidas (tipo, valor, quantidade, produto_id, produto_nome, funcionario_id, funcionario_nome,
                           motivo, usuario_id, usuario_nome, usuario_cargo,
                           status, aprovado_por_id, aprovado_por_nome, aprovado_por_cargo, data_aprovacao)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [saida.tipo, saida.valor, saida.quantidade, saida.produto_id, saida.produto_nome, saida.funcionario_id,
        saida.funcionario_nome, saida.motivo, autor.id, autor.nome, rotuloAutor,
        aprovadaNaHora ? 'aprovada' : 'pendente',
        aprovadaNaHora ? autor.id : null, aprovadaNaHora ? autor.nome : null,
        aprovadaNaHora ? rotuloAutor : null, aprovadaNaHora ? new Date() : null]
    );

    if (aprovadaNaHora) {
      await baixarEstoqueDaSaida(conexao, saida);
    } else {
      // O admin (e os cargos acima) sabem logo quem pediu, o cargo, a quantia e o motivo
      const destinos = GESTAO.filter((cargo) => podeAprovarSaida(cargo, autor.cargo));
      await avisarCargos(conexao, destinos, 'saida_pendente',
        `${rotuloAutor} (${autor.nome}) pediu uma saída: ${descreverSaida(saida)}. Motivo: ${motivo}. Aguarda aprovação.`);
    }
  });

  verificarAlertasSemBloquear();
  resposta.status(201).json({
    mensagem: aprovadaNaHora
      ? 'Saída registada com sucesso.'
      : 'Saída registada. Só desconta depois de o admin ou um cargo superior aprovar.'
  });
}));

aplicacao.put('/api/saidas/:id/aprovar', autenticar(...GESTAO), tratarRota('Erro ao aprovar saída.', async (requisicao, resposta) => {
  const aprovador = requisicao.usuario;
  await transacao(async (conexao) => {
    const saida = await buscarSaida(conexao, requisicao);
    if (saida.status !== 'pendente') throw new ErroNegocio(400, 'Esta saída já foi tratada.');
    if (!podeAprovarSaida(aprovador.cargo, cargoBaseDaSaida(saida))) {
      throw new ErroNegocio(403, 'Só o admin ou um cargo superior ao de quem registou pode aprovar esta saída.');
    }
    await baixarEstoqueDaSaida(conexao, saida);
    await conexao.query(
      "UPDATE saidas SET status = 'aprovada', aprovado_por_id = ?, aprovado_por_nome = ?, aprovado_por_cargo = ?, data_aprovacao = NOW() WHERE id = ?",
      [aprovador.id, aprovador.nome, rotuloDoCargo(aprovador.cargo, aprovador.numeroCargo), saida.id]
    );
    await avisarDecisaoDaSaida(conexao, saida, aprovador, 'aprovada');
  });
  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Saída aprovada. O valor já foi descontado.' });
}));

aplicacao.put('/api/saidas/:id/recusar', autenticar(...GESTAO), tratarRota('Erro ao recusar saída.', async (requisicao, resposta) => {
  const quemRecusa = requisicao.usuario;
  await transacao(async (conexao) => {
    const saida = await buscarSaida(conexao, requisicao);
    if (saida.status !== 'pendente') throw new ErroNegocio(400, 'Esta saída já foi tratada.');
    if (!podeAprovarSaida(quemRecusa.cargo, cargoBaseDaSaida(saida))) {
      throw new ErroNegocio(403, 'Só o admin ou um cargo superior ao de quem registou pode recusar esta saída.');
    }
    await conexao.query(
      "UPDATE saidas SET status = 'recusada', aprovado_por_id = ?, aprovado_por_nome = ?, aprovado_por_cargo = ?, data_aprovacao = NOW() WHERE id = ?",
      [quemRecusa.id, quemRecusa.nome, rotuloDoCargo(quemRecusa.cargo, quemRecusa.numeroCargo), saida.id]
    );
    await avisarDecisaoDaSaida(conexao, saida, quemRecusa, 'recusada');
  });
  resposta.json({ mensagem: 'Saída recusada. Nada foi descontado.' });
}));

// Devolver: o que foi retirado volta. O dinheiro e o adiantamento voltam ao balanço e os produtos voltam ao estoque.
// O admin devolve qualquer saída aprovada; os outros só as que registaram. A saída fica no histórico como "devolvida".
aplicacao.put('/api/saidas/:id/devolver', autenticar(...GESTAO), tratarRota('Erro ao devolver saída.', async (requisicao, resposta) => {
  const eu = requisicao.usuario;
  await transacao(async (conexao) => {
    const saida = await buscarSaida(conexao, requisicao);
    if (saida.status !== 'aprovada') throw new ErroNegocio(400, 'Só se pode devolver uma saída que já foi aprovada.');
    if (eu.cargo !== 'admin' && saida.usuario_id !== eu.id) {
      throw new ErroNegocio(403, 'Só pode devolver as saídas que você registou.');
    }
    if (saida.tipo === 'produto') {
      const [resultado] = await conexao.query('UPDATE produtos SET estoque = estoque + ? WHERE id = ?', [saida.quantidade, saida.produto_id]);
      if (!resultado.affectedRows) throw new ErroNegocio(404, 'O produto desta saída já não existe.');
    }
    await conexao.query(
      "UPDATE saidas SET status = 'devolvida', devolvida_por_nome = ?, devolvida_por_cargo = ?, data_devolucao = NOW() WHERE id = ?",
      [eu.nome, rotuloDoCargo(eu.cargo, eu.numeroCargo), saida.id]
    );
    await avisarDecisaoDaSaida(conexao, saida, eu, 'devolvida');
  });
  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Saída devolvida. O valor voltou ao balanço e os produtos voltaram ao estoque.' });
}));

// Só o admin edita uma saída (motivo e valor, ou motivo e quantidade)
aplicacao.put('/api/saidas/:id', autenticar(...SOMENTE_ADMIN), tratarRota('Erro ao editar saída.', async (requisicao, resposta) => {
  const motivo = texto(requisicao.body.motivo);
  const valorNovo = numero(requisicao.body.valor);
  const quantidadeNova = numero(requisicao.body.quantidade);

  await transacao(async (conexao) => {
    const saida = await buscarSaida(conexao, requisicao);
    if (saida.status === 'devolvida') throw new ErroNegocio(400, 'Uma saída devolvida já não pode ser editada.');

    const invalidos = [];
    if (!motivo || motivo.length < 3) invalidos.push('motivo');
    if (saida.tipo === 'produto') {
      if (!Number.isInteger(quantidadeNova) || quantidadeNova <= 0) invalidos.push('quantidade');
    } else if (!(valorNovo > 0)) {
      invalidos.push('valor');
    }
    exigirCampos(invalidos);

    let valor = valorNovo;
    let quantidade = saida.quantidade;

    if (saida.tipo === 'produto') {
      const [[produto]] = await conexao.query('SELECT * FROM produtos WHERE id = ? FOR UPDATE', [saida.produto_id]);
      const diferenca = quantidadeNova - saida.quantidade;
      if (saida.status === 'aprovada') {
        if (!produto) throw new ErroNegocio(404, 'O produto desta saída já não existe.');
        if (diferenca > 0 && produto.estoque < diferenca) {
          throw new ErroNegocio(400, `Estoque insuficiente de ${produto.nome} (disponível: ${produto.estoque}).`);
        }
        await conexao.query('UPDATE produtos SET estoque = estoque - ? WHERE id = ?', [diferenca, produto.id]);
      }
      quantidade = quantidadeNova;
      valor = produto ? arredondar(produto.preco_compra * quantidadeNova) : arredondar((saida.valor / saida.quantidade) * quantidadeNova);
    }

    await conexao.query('UPDATE saidas SET motivo = ?, valor = ?, quantidade = ? WHERE id = ?', [motivo, valor, quantidade, saida.id]);
  });

  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Saída actualizada com sucesso.' });
}));

// Eliminar: o admin elimina qualquer saída; os outros só as que registaram. O admin é avisado.
aplicacao.delete('/api/saidas/:id', autenticar(...GESTAO), tratarRota('Erro ao eliminar saída.', async (requisicao, resposta) => {
  const eu = requisicao.usuario;
  await transacao(async (conexao) => {
    const saida = await buscarSaida(conexao, requisicao);
    if (eu.cargo !== 'admin' && saida.usuario_id !== eu.id) {
      throw new ErroNegocio(403, 'Só pode eliminar as saídas que você registou.');
    }
    // Uma saída de produtos já aprovada devolve os produtos ao estoque
    if (saida.status === 'aprovada' && saida.tipo === 'produto' && saida.produto_id) {
      await conexao.query('UPDATE produtos SET estoque = estoque + ? WHERE id = ?', [saida.quantidade, saida.produto_id]);
    }
    await conexao.query('DELETE FROM saidas WHERE id = ?', [saida.id]);
    await avisarAdmin(conexao, eu, 'saida_eliminada',
      `${descreverAutor(eu)} eliminou a saída #${saida.id}: ${descreverSaida(saida)}. Motivo: ${saida.motivo}. Estado: ${saida.status}.`);
  });
  verificarAlertasSemBloquear();
  resposta.json({ mensagem: 'Saída eliminada.' });
}));

/* ===================== BALANÇO FINANCEIRO (somente admin) ===================== */
// Retiradas, adiantamentos, vendas e lucro líquido referem-se ao mês actual.
// Só contam as saídas aprovadas: o dinheiro só sai quando o admin (ou um cargo superior) aprova.

aplicacao.get('/api/balanco', autenticar(...SOMENTE_ADMIN), tratarRota('Erro ao calcular o balanço.', async (requisicao, resposta) => {
  const inicioDoMes = "DATE_FORMAT(CURDATE(), '%Y-%m-01')";

  const [[funcionarios]] = await conexoes.query(
    'SELECT COUNT(*) AS total, COALESCE(SUM(salario_base + subsidios), 0) AS custo FROM funcionarios'
  );
  const [[produtos]] = await conexoes.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(preco_compra * estoque), 0) AS compras,
            COALESCE(SUM((preco_venda - preco_compra) * estoque), 0) AS lucro
       FROM produtos`
  );
  const [[vendas]] = await conexoes.query(
    `SELECT COALESCE(SUM(CASE WHEN DATE(data_venda) = CURDATE() THEN total END), 0) AS dia,
            COALESCE(SUM(CASE WHEN data_venda >= ${inicioDoMes} THEN total END), 0) AS mes
       FROM faturas`
  );
  const [[lucroDasVendas]] = await conexoes.query(
    `SELECT COALESCE(SUM(i.subtotal - i.quantidade * COALESCE(p.preco_compra, 0)), 0) AS lucro
       FROM itens_fatura i
       JOIN faturas f ON f.id = i.fatura_id
       LEFT JOIN produtos p ON p.id = i.produto_id
      WHERE f.data_venda >= ${inicioDoMes}`
  );
  const [saidasDoMes] = await conexoes.query(
    `SELECT tipo, COALESCE(SUM(valor), 0) AS total FROM saidas
      WHERE status = 'aprovada' AND data_saida >= ${inicioDoMes} GROUP BY tipo`
  );

  const totalDaSaida = (tipo) => (saidasDoMes.find((saida) => saida.tipo === tipo) || { total: 0 }).total;
  const retiradasDinheiro = totalDaSaida('dinheiro');
  const adiantamentos = totalDaSaida('adiantamento');
  const custoRetiradasProdutos = totalDaSaida('produto');

  resposta.json({
    totalFuncionarios: funcionarios.total,
    totalProdutos: produtos.total,
    totalComprasProdutos: arredondar(produtos.compras),
    somaLucroProdutos: arredondar(produtos.lucro),
    custoFuncionarios: arredondar(funcionarios.custo),
    faturamentoDia: arredondar(vendas.dia),
    vendasMes: arredondar(vendas.mes),
    retiradasDinheiro: arredondar(retiradasDinheiro),
    adiantamentos: arredondar(adiantamentos),
    custoRetiradasProdutos: arredondar(custoRetiradasProdutos),
    salarioRestante: arredondar(Math.max(funcionarios.custo - adiantamentos, 0)),
    dinheiroEmCaixa: arredondar(vendas.mes - retiradasDinheiro - adiantamentos),
    totalLucrosDono: arredondar(lucroDasVendas.lucro - funcionarios.custo - custoRetiradasProdutos)
  });
}));

/* ===================== INÍCIO ===================== */

// JSON inválido no corpo do pedido
aplicacao.use((erro, requisicao, resposta, proximo) => {
  if (erro && erro.type === 'entity.parse.failed') return resposta.status(400).json({ mensagem: 'Pedido inválido.' });
  proximo(erro);
});

// garantirEsquema só acrescenta colunas que faltam; aqui o estado "devolvida" entra em bancos antigos
async function actualizarEstadosDasSaidas() {
  await conexoes.query(
    "ALTER TABLE saidas MODIFY status ENUM('pendente','aprovada','recusada','devolvida') NOT NULL DEFAULT 'aprovada'"
  );
}

async function iniciar() {
  await garantirEsquema();
  await tentarExecutar('actualizar estados das saídas', actualizarEstadosDasSaidas);
  await tentarExecutar('converter senhas para hash', converterSenhasParaHash);
  await tentarExecutar('criar admin inicial', garantirAdministradorInicial);
  await tentarExecutar('verificar alertas', verificarAlertas);
  setInterval(verificarAlertasSemBloquear, INTERVALO_ALERTAS_MS);
  aplicacao.listen(PORTA, () => console.log(`Servidor da cantina a correr em http://localhost:${PORTA}`));
}

/* ===================== GERAR SENHA NOVA (só o programador, no computador do servidor) =====================
   Uso:  node server.js gerar-senha NOME_DO_USUARIO
   Desbloqueia a conta, gera uma senha forte aleatória, guarda-a com hash bcrypt e mostra-a uma única vez. */

function gerarSenhaForte(tamanho = 12) {
  const minusculas = 'abcdefghijkmnopqrstuvwxyz';
  const maiusculas = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digitos = '23456789';
  const simbolos = '@#$%&*?';
  const todos = minusculas + maiusculas + digitos + simbolos;
  const sorteio = (conjunto) => conjunto[crypto.randomInt(conjunto.length)];
  const caracteres = [sorteio(minusculas), sorteio(maiusculas), sorteio(digitos), sorteio(simbolos)];
  while (caracteres.length < tamanho) caracteres.push(sorteio(todos));
  for (let i = caracteres.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [caracteres[i], caracteres[j]] = [caracteres[j], caracteres[i]];
  }
<<<<<<< HEAD
  return caracteres.join('');
}
=======
});

app.listen(3000, () => console.log('Servidor da cantina sebastian rodando  na porta 3000'));

>>>>>>> 7754dd391ce5890093031bc866d4741e50a2a52f

async function gerarSenhaNova(nomeUsuario) {
  if (!nomeUsuario) {
    console.error('Uso: node server.js gerar-senha NOME_DO_USUARIO');
    return process.exit(1);
  }
  await garantirEsquema();
  await tentarExecutar('actualizar estados das saídas', actualizarEstadosDasSaidas);
  const [[conta]] = await conexoes.query('SELECT id, nome, cargo, numero_cargo FROM usuarios WHERE usuario = ?', [nomeUsuario]);
  if (!conta) {
    console.error(`Não existe nenhum usuário com o nome "${nomeUsuario}".`);
    return process.exit(1);
  }
  const senhaNova = gerarSenhaForte();
  await conexoes.query(
    'UPDATE usuarios SET senha = ?, bloqueado = 0, tentativas_falhadas = 0 WHERE id = ?',
    [await bcrypt.hash(senhaNova, CUSTO_DO_HASH), conta.id]
  );
  console.log('==============================================');
  console.log(` Conta desbloqueada: ${rotuloDoCargo(conta.cargo, conta.numero_cargo)} (${conta.nome})`);
  console.log(` Usuário:            ${nomeUsuario}`);
  console.log(` NOVA SENHA:         ${senhaNova}`);
  console.log(' Guardada no MySQL com hash. Entregue-a só à pessoa certa e peça-lhe');
  console.log(' para a trocar em "Segurança e privacidade" no primeiro acesso.');
  console.log('==============================================');
  process.exit(0);
}

if (process.argv[2] === 'gerar-senha') {
  gerarSenhaNova(process.argv[3]).catch((erro) => {
    console.error('Não foi possível gerar a senha ->', erro.sqlMessage || erro.message);
    process.exit(1);
  });
} else {
  iniciar().catch((erro) => {
    console.error('Não foi possível iniciar o servidor ->', erro.sqlMessage || erro.message);
    process.exit(1);
  });
}

