

import { Component, OnInit } from '@angular/core';
import { CantinaService } from './cantina.service';
import { CantinaGuard } from './cantina.guard';
import { Usuario, Produto, Funcionario, Fatura, ItemCarrinho, BalancoFinanceiro } from './cantina.model';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { CantinaFacturaComponent } from './cantina.factura';

@Component({
  selector: 'app-root',
  standalone:true,
  imports:[
    CommonModule,
    FormsModule,
CantinaFacturaComponent
  ],
  templateUrl: './app.component.html',
  styleUrls: ['./app.component.css']
})
export class AppComponent implements OnInit {
  tela: 'landing' | 'login' | 'painel' = 'landing';
  paginaAtual: string = 'venda_direta';
  
  carregando: boolean = false;
  mensagemErro: string = '';
  mensagemSucesso: string = '';

  usuarioInput: string = '';
  senhaInput: string = '';
  usuarioLogado: Usuario | null = null;

  // Troca de Senha
  senhaAtualInput: string = '';
  novaSenhaInput: string = '';

  // Produtos
  produtos: Produto[] = [];
  filtroProdNome: string = '';
  filtroProdMarca: string = '';
  filtroProdCategoria: string = '';
  mostrarSomenteEsgotados: boolean = false;
  produtoEmEdicao: Produto = this.novoProdutoObj();

  // Funcionários
  funcionarios: Funcionario[] = [];
  filtroFuncNome: string = '';
  filtroFuncProfissao: string = '';
  funcionarioEmEdicao: Funcionario = this.novoFuncionarioObj();

  // PDV / Caixa
  carrinho: ItemCarrinho[] = [];
  clienteNome: string = 'Consumidor Final';
  valorPago: number = 0;
  totalCarrinho: number = 0;
  trocoCalculado: number = 0;

  // Faturas & Balanço
  faturas: Fatura[] = [];
  faturaSelecionada: Fatura | null = null;
  balanco: BalancoFinanceiro | null = null;

  constructor(public service: CantinaService, public guard: CantinaGuard) {}

  ngOnInit() {
    // Inicialização silenciosa
  }

  // --- AUTENTICAÇÃO COM SPINNER ---
  fazerLogin() {
    if (!this.usuarioInput || !this.senhaInput) {
      this.mensagemErro = 'Preencha o utilizador e a senha!';
      return;
    }
    this.carregando = true;
    this.mensagemErro = '';

    setTimeout(() => {
      this.service.login(this.usuarioInput, this.senhaInput).subscribe({
        next: (user) => {
          this.usuarioLogado = user;
          this.tela = 'painel';
          this.carregando = false;
          this.carregarDadosIniciais();
        },
        error: (err) => {
          this.carregando = false;
          this.mensagemErro = err.error?.mensagem || 'Falha ao autenticar.';
        }
      });
    }, 600);
  }

  sair() {
    this.carregando = true;
    setTimeout(() => {
      this.usuarioLogado = null;
      this.carrinho = [];
      this.tela = 'landing';
      this.carregando = false;
    }, 500);
  }

  carregarDadosIniciais() {
    this.carregarProdutos();
    this.carregarFuncionarios();
    this.carregarFaturas();
  }

  // --- PRODUTOS ---
  carregarProdutos() {
    this.service.getProdutos().subscribe(prods => this.produtos = prods);
  }

  get produtosFiltrados(): Produto[] {
    return this.produtos.filter(p => {
      const matchNome = !this.filtroProdNome || p.nome.toLowerCase().includes(this.filtroProdNome.toLowerCase());
      const matchMarca = !this.filtroProdMarca || p.marca.toLowerCase().includes(this.filtroProdMarca.toLowerCase());
      const matchCat = !this.filtroProdCategoria || p.categoria.toLowerCase().includes(this.filtroProdCategoria.toLowerCase());
      const matchEsgotado = !this.mostrarSomenteEsgotados || p.estoque === 0;
      return matchNome && matchMarca && matchCat && matchEsgotado;
    });
  }

  get produtosEsgotados(): Produto[] {
    return this.produtos.filter(p => p.estoque === 0);
  }

  salvarProduto() {
    this.service.salvarProduto(this.produtoEmEdicao).subscribe({
      next: (res) => {
        this.exibirSucesso(res.mensagem);
        this.produtoEmEdicao = this.novoProdutoObj();
        this.carregarProdutos();
      },
      error: (e) => this.mensagemErro = e.error?.mensagem || 'Erro ao salvar produto'
    });
  }

  editarProduto(p: Produto) {
    this.produtoEmEdicao = { ...p };
  }

  excluirProduto(id?: number) {
    if (!id) return;
    if (confirm('Tem certeza de que deseja eliminar este produto? Esta ação não pode ser desfeita.')) {
      this.service.excluirProduto(id).subscribe({
        next: (res) => {
          this.exibirSucesso(res.mensagem);
          this.carregarProdutos();
        },
        error: (e) => this.mensagemErro = 'Erro ao excluir produto.'
      });
    }
  }

  novoProdutoObj(): Produto {
    return { nome: '', marca: '', categoria: '', preco_compra: 0, preco_venda: 0, estoque: 0 };
  }

  // --- FUNCIONÁRIOS ---
  carregarFuncionarios() {
    this.service.getFuncionarios().subscribe(funcs => this.funcionarios = funcs);
  }

  get funcionariosFiltrados(): Funcionario[] {
    return this.funcionarios.filter(f => {
      const matchNome = !this.filtroFuncNome || f.nome_completo.toLowerCase().includes(this.filtroFuncNome.toLowerCase());
      const matchProf = !this.filtroFuncProfissao || f.profissao.toLowerCase().includes(this.filtroFuncProfissao.toLowerCase());
      return matchNome && matchProf;
    });
  }

  salvarFuncionario() {
    this.service.salvarFuncionario(this.funcionarioEmEdicao).subscribe({
      next: (res) => {
        this.exibirSucesso(res.mensagem);
        this.funcionarioEmEdicao = this.novoFuncionarioObj();
        this.carregarFuncionarios();
      },
      error: (e) => this.mensagemErro = e.error?.mensagem || 'Erro ao salvar funcionário'
    });
  }

  editarFuncionario(f: Funcionario) {
    this.funcionarioEmEdicao = { ...f };
  }

  excluirFuncionario(id?: number) {
    if (!id) return;
    if (confirm('Tem certeza de que deseja eliminar este funcionário?')) {
      this.service.excluirFuncionario(id).subscribe({
        next: (res) => {
          this.exibirSucesso(res.mensagem);
          this.carregarFuncionarios();
        },
        error: (e) => this.mensagemErro = 'Erro ao excluir funcionário.'
      });
    }
  }

  novoFuncionarioObj(): Funcionario {
    return {
      nome_completo: '',
      data_nasc: '',
      idade: undefined,
      profissao: '',
      telefone: '',
      telefone_familiar: '',
      estado_civil: '',
      bairro: '',
      sexo: '',
      numero_bi: '',
      salario_base: 0,
      subsidios: 0
    };
  }

  // --- CAIXA / PONTO DE VENDA (CÁLCULOS ULTRA RÁPIDOS) ---
  adicionarAoCarrinho(p: Produto) {
    if (p.estoque <= 0) {
      alert('Produto esgotado no estoque!');
      return;
    }
    const itemExistente = this.carrinho.find(i => i.produto_id === p.id);
    if (itemExistente) {
      if (itemExistente.quantidade + 1 > p.estoque) {
        alert('Quantidade solicitada excede o estoque!');
        return;
      }
      itemExistente.quantidade++;
      itemExistente.subtotal = itemExistente.quantidade * itemExistente.preco_unitario;
    } else {
      this.carrinho.push({
        produto_id: p.id!,
        produto_nome: p.nome,
        quantidade: 1,
        preco_unitario: p.preco_venda,
        subtotal: p.preco_venda,
        estoque_disponivel: p.estoque
      });
    }
    this.recalcularTotais();
  }

  alterarQtdCarrinho(item: ItemCarrinho, delta: number) {
    const novaQtd = item.quantidade + delta;
    if (novaQtd <= 0) {
      this.carrinho = this.carrinho.filter(i => i.produto_id !== item.produto_id);
    } else {
      if (novaQtd > item.estoque_disponivel) {
        alert('Limite do estoque atingido!');
        return;
      }
      item.quantidade = novaQtd;
      item.subtotal = item.quantidade * item.preco_unitario;
    }
    this.recalcularTotais();
  }

  recalcularTotais() {
    this.totalCarrinho = this.carrinho.reduce((acc, item) => acc + item.subtotal, 0);
    this.calcularTroco();
  }

  calcularTroco() {
    this.trocoCalculado = this.valorPago > this.totalCarrinho ? this.valorPago - this.totalCarrinho : 0;
  }

  finalizarCompra() {
    if (this.carrinho.length === 0) {
      this.mensagemErro = 'Selecione pelo menos um produto para vender.';
      return;
    }
    if (this.valorPago < this.totalCarrinho) {
      this.mensagemErro = 'Valor pago é insuficiente.';
      return;
    }

    const novaFatura: Fatura = {
      cliente_nome: this.clienteNome || 'Consumidor Final',
      vendedor_id: this.usuarioLogado?.id || 0,
      vendedor_nome: this.usuarioLogado?.nome || 'Sistema',
      total: this.totalCarrinho,
      valor_pago: this.valorPago,
      troco: this.trocoCalculado,
      itens: this.carrinho
    };

    this.service.finalizarVenda(novaFatura).subscribe({
      next: (res) => {
        this.exibirSucesso(res.mensagem);
        this.carrinho = [];
        this.valorPago = 0;
        this.totalCarrinho = 0;
        this.trocoCalculado = 0;
        this.carregarProdutos();
        this.carregarFaturas();
      },
      error: (e) => this.mensagemErro = e.error?.mensagem || 'Erro ao finalizar venda.'
    });
  }

  // --- FATURAS ---
  carregarFaturas() {
    this.service.getFaturas().subscribe(fats => this.faturas = fats);
  }

  verDetalhesFatura(f: Fatura) {
    this.service.getItensFatura(f.id!).subscribe(itens => {
      this.faturaSelecionada = { ...f, itens };
    });
  }

  excluirFatura(id?: number) {
    if (!id) return;
    if (confirm('Deseja realmente eliminar esta fatura?')) {
      this.service.excluirFatura(id).subscribe({
        next: (res) => {
          this.exibirSucesso(res.mensagem);
          this.faturaSelecionada = null;
          this.carregarFaturas();
        },
        error: (e) => this.mensagemErro = 'Erro ao excluir fatura.'
      });
    }
  }

  // --- BALANÇO & SEGURANÇA ---
  carregarBalanco() {
    this.service.getBalanco().subscribe(b => this.balanco = b);
  }

  trocarSenha() {
    if (!this.senhaAtualInput || !this.novaSenhaInput) {
      this.mensagemErro = 'Preencha todos os campos de senha.';
      return;
    }
    this.service.trocarSenha(this.usuarioLogado!.id, this.senhaAtualInput, this.novaSenhaInput).subscribe({
      next: (res) => {
        this.exibirSucesso(res.mensagem);
        this.senhaAtualInput = '';
        this.novaSenhaInput = '';
      },
      error: (e) => this.mensagemErro = e.error?.mensagem || 'Erro ao alterar senha.'
    });
  }

  exibirSucesso(msg: string) {
    this.mensagemSucesso = msg;
    this.mensagemErro = '';
    setTimeout(() => this.mensagemSucesso = '', 3500);
  }
}
