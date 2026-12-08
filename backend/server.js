
require('dotenv').config();
const express = require('express');
const mysql = require('mysql2/promise');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const app = express();
app.use(cors());
app.use(express.json());

const pool = mysql.createPool({
  host: process.env.DB_HOST ,
  user: process.env.DB_USER ,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NOME ,
  waitForConnections: true,
  connectionLimit: 10,
  

});

// Autenticação
app.post('/api/login', async (req, res) => {
  const { usuario, senha } = req.body;
  if (!usuario || !senha) return res.status(400).json({ mensagem: 'Preencha todos os campos.' });

  try {
    const [rows] = await pool.query('SELECT * FROM usuarios WHERE usuario = ?', [usuario]);
    if (rows.length === 0) return res.status(401).json({ mensagem: 'Usuário ou senha incorretos.' });

    const user = rows[0];
    const match = await bcrypt.compare(senha, user.senha);
    if (!match) return res.status(401).json({ mensagem: 'Usuário ou senha incorretos.' });

    res.json({ id: user.id, nome: user.nome, usuario: user.usuario, cargo: user.cargo });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro interno no servidor.' });
  }
});

app.post('/api/trocar-senha', async (req, res) => {
  const { usuarioId, senhaAtual, novaSenha } = req.body;
  if (!senhaAtual || !novaSenha) return res.status(400).json({ mensagem: 'Preencha todos os campos.' });

  try {
    const [rows] = await pool.query('SELECT senha FROM usuarios WHERE id = ?', [usuarioId]);
    if (rows.length === 0) return res.status(404).json({ mensagem: 'Usuário não encontrado.' });

    const match = await bcrypt.compare(senhaAtual, rows[0].senha);
    if (!match) return res.status(400).json({ mensagem: 'Senha atual inválida.' });

    const hashNova = await bcrypt.hash(novaSenha, 10);
    await pool.query('UPDATE usuarios SET senha = ? WHERE id = ?', [hashNova, usuarioId]);
    res.json({ mensagem: 'Senha alterada com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao alterar a senha.' });
  }
});

// Produtos
app.get('/api/produtos', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM produtos ORDER BY id DESC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao buscar produtos.' });
  }
});

app.post('/api/produtos', async (req, res) => {
  const { nome, marca, categoria, preco_compra, preco_venda, estoque } = req.body;
  if (!nome || !marca || preco_compra == null || preco_venda == null || estoque == null) {
    return res.status(400).json({ mensagem: 'Preencha todos os campos obrigatórios.' });
  }
  try {
    await pool.query('INSERT INTO produtos (nome, marca, categoria, preco_compra, preco_venda, estoque) VALUES (?,?,?,?,?,?)',
      [nome, marca, categoria || 'Geral', preco_compra, preco_venda, estoque]);
    res.json({ mensagem: 'Produto cadastrado com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao salvar produto.' });
  }
});

app.put('/api/produtos/:id', async (req, res) => {
  const { nome, marca, categoria, preco_compra, preco_venda, estoque } = req.body;
  try {
    await pool.query('UPDATE produtos SET nome=?, marca=?, categoria=?, preco_compra=?, preco_venda=?, estoque=? WHERE id=?',
      [nome, marca, categoria, preco_compra, preco_venda, estoque, req.params.id]);
    res.json({ mensagem: 'Produto atualizado com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao atualizar produto.' });
  }
});

app.delete('/api/produtos/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM produtos WHERE id = ?', [req.params.id]);
    res.json({ mensagem: 'Produto removido com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao remover produto.' });
  }
});

// Funcionários
app.get('/api/funcionarios', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT * FROM funcionarios ORDER BY id DESC');
    res.json(rows);
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao buscar funcionários.' });
  }
});

app.post('/api/funcionarios', async (req, res) => {
  const { nome_completo, data_nasc, idade, profissao, telefone, telefone_familiar, estado_civil, bairro, sexo, numero_bi, salario_base, subsidios } = req.body;
  if (!nome_completo || !profissao || !telefone || !numero_bi || salario_base == null) {
    return res.status(400).json({ mensagem: 'Preencha todos os campos obrigatórios.' });
  }
  try {
    await pool.query(
      `INSERT INTO funcionarios (nome_completo, data_nasc, idade, profissao, telefone, telefone_familiar, estado_civil, bairro, sexo, numero_bi, salario_base, subsidios) 
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [nome_completo, data_nasc || null, idade || null, profissao, telefone, telefone_familiar || '', estado_civil || '', bairro || '', sexo || '', numero_bi, salario_base, subsidios || 0]
    );
    res.json({ mensagem: 'Funcionário cadastrado com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao cadastrar funcionário.' });
  }
});

app.put('/api/funcionarios/:id', async (req, res) => {
  const { nome_completo, data_nasc, idade, profissao, telefone, telefone_familiar, estado_civil, bairro, sexo, numero_bi, salario_base, subsidios } = req.body;
  try {
    await pool.query(
      `UPDATE funcionarios SET nome_completo=?, data_nasc=?, idade=?, profissao=?, telefone=?, telefone_familiar=?, estado_civil=?, bairro=?, sexo=?, numero_bi=?, salario_base=?, subsidios=? WHERE id=?`,
      [nome_completo, data_nasc || null, idade || null, profissao, telefone, telefone_familiar || '', estado_civil || '', bairro || '', sexo || '', numero_bi, salario_base, subsidios || 0, req.params.id]
    );
    res.json({ mensagem: 'Funcionário atualizado com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao atualizar funcionário.' });
  }
});

app.delete('/api/funcionarios/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM funcionarios WHERE id = ?', [req.params.id]);
    res.json({ mensagem: 'Funcionário removido com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao remover funcionário.' });
  }
});

// Vendas / Faturas
app.get('/api/faturas', async (req, res) => {
  try {
    const [faturas] = await pool.query('SELECT * FROM faturas ORDER BY id DESC');
    res.json(faturas);
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao buscar faturas.' });
  }
});

app.get('/api/faturas/:id/itens', async (req, res) => {
  try {
    const [itens] = await pool.query('SELECT * FROM itens_fatura WHERE fatura_id = ?', [req.params.id]);
    res.json(itens);
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao buscar itens da fatura.' });
  }
});

app.post('/api/vendas', async (req, res) => {
  const { cliente_nome, vendedor_id, vendedor_nome, total, valor_pago, troco, itens } = req.body;
  if (!itens || itens.length === 0) return res.status(400).json({ mensagem: 'O carrinho está vazio.' });
  if (valor_pago < total) return res.status(400).json({ mensagem: 'Valor pago insuficiente.' });

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [fatRes] = await conn.query(
      'INSERT INTO faturas (cliente_nome, vendedor_id, vendedor_nome, total, valor_pago, troco) VALUES (?,?,?,?,?,?)',
      [cliente_nome || 'Consumidor Final', vendedor_id, vendedor_nome, total, valor_pago, troco]
    );
    const faturaId = fatRes.insertId;

    for (let item of itens) {
      await conn.query(
        'INSERT INTO itens_fatura (fatura_id, produto_id, produto_nome, quantidade, preco_unitario, subtotal) VALUES (?,?,?,?,?,?)',
        [faturaId, item.produto_id, item.produto_nome, item.quantidade, item.preco_unitario, item.subtotal]
      );
      await conn.query('UPDATE produtos SET estoque = estoque - ? WHERE id = ?', [item.quantidade, item.produto_id]);
    }

    await conn.commit();
    res.json({ id: faturaId, mensagem: 'Venda efetuada com sucesso.' });
  } catch (e) {
    await conn.rollback();
    res.status(500).json({ mensagem: 'Erro ao processar venda.' });
  } finally {
    conn.release();
  }
});

app.delete('/api/faturas/:id', async (req, res) => {
  try {
    await pool.query('DELETE FROM faturas WHERE id = ?', [req.params.id]);
    res.json({ mensagem: 'Fatura eliminada com sucesso.' });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao eliminar fatura.' });
  }
});

// Balanço
app.get('/api/balanco', async (req, res) => {
  try {
    const [[{ totalFuncionarios }]] = await pool.query('SELECT COUNT(*) as totalFuncionarios FROM funcionarios');
    const [[{ totalProdutos }]] = await pool.query('SELECT COUNT(*) as totalProdutos FROM produtos');
    const [[{ totalCompras }]] = await pool.query('SELECT COALESCE(SUM(preco_compra * estoque), 0) as totalCompras FROM produtos');
    const [[{ totalSomaLucros }]] = await pool.query('SELECT COALESCE(SUM((preco_venda - preco_compra) * estoque), 0) as totalSomaLucros FROM produtos');
    const [[{ custoFuncionarios }]] = await pool.query('SELECT COALESCE(SUM(salario_base + subsidios), 0) as custoFuncionarios FROM funcionarios');

    const [[{ vendasDoDia }]] = await pool.query('SELECT COALESCE(SUM(total), 0) as vendasDoDia FROM faturas WHERE DATE(data_venda) = CURDATE()');
    const [[{ vendasDoMes }]] = await pool.query('SELECT COALESCE(SUM(total), 0) as vendasDoMes FROM faturas WHERE MONTH(data_venda) = MONTH(CURDATE()) AND YEAR(data_venda) = YEAR(CURDATE())');

    const lucroLiquidoDono = vendasDoMes - custoFuncionarios;

    res.json({
      totalFuncionarios,
      totalProdutos,
      faturamentoDia: vendasDoDia,
      vendasMes: vendasDoMes,
      totalComprasProdutos: totalCompras,
      somaLucroProdutos: totalSomaLucros,
      custoFuncionarios,
      lucroLiquidoDono
    });
  } catch (e) {
    res.status(500).json({ mensagem: 'Erro ao carregar balanço financeiro.' });
  }
});

app.listen(3000, () => console.log('Servidor da cantina sebastian rodando  na porta 3000'));




