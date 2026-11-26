

export interface Usuario {
  id: number;
  nome: string;
  usuario: string;
  cargo: 'admin' | 'gerente' | 'vendedor';
}

export interface Produto {
  id?: number;
  nome: string;
  marca: string;
  categoria: string;
  preco_compra: number;
  preco_venda: number;
  estoque: number;
}

export interface Funcionario {
  id?: number;
  nome_completo: string;
  data_nasc?: string;
  idade?: number;
  profissao: string;
  telefone: string;
  telefone_familiar?: string;
  estado_civil?: string;
  bairro?: string;
  sexo?: string;
  numero_bi: string;
  salario_base: number;
  subsidios?: number;
}

export interface ItemCarrinho {
  produto_id: number;
  produto_nome: string;
  quantidade: number;
  preco_unitario: number;
  subtotal: number;
  estoque_disponivel: number;
}

export interface Fatura {
  id?: number;
  cliente_nome: string;
  vendedor_id: number;
  vendedor_nome: string;
  total: number;
  valor_pago: number;
  troco: number;
  data_venda?: string;
  itens?: ItemCarrinho[];
}

export interface BalancoFinanceiro {
  totalFuncionarios: number;
  totalProdutos: number;
  faturamentoDia: number;
  vendasMes: number;
  totalComprasProdutos: number;
  somaLucroProdutos: number;
  custoFuncionarios: number;
  lucroLiquidoDono: number;
}


