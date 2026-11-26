


import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Usuario, Produto, Funcionario, Fatura, ItemCarrinho, BalancoFinanceiro } from './cantina.model';

@Injectable({
  providedIn: 'root'
})
export class CantinaService {
  private apiUrl = 'http://localhost:3000/api';

  constructor(private http: HttpClient) {}

  login(usuario: string, senha: string): Observable<Usuario> {
    return this.http.post<Usuario>(`${this.apiUrl}/login`, { usuario, senha });
  }

  trocarSenha(usuarioId: number, senhaAtual: string, novaSenha: string): Observable<{ mensagem: string }> {
    return this.http.post<{ mensagem: string }>(`${this.apiUrl}/trocar-senha`, { usuarioId, senhaAtual, novaSenha });
  }

  getProdutos(): Observable<Produto[]> {
    return this.http.get<Produto[]>(`${this.apiUrl}/produtos`);
  }

  salvarProduto(p: Produto): Observable<{ mensagem: string }> {
    if (p.id) {
      return this.http.put<{ mensagem: string }>(`${this.apiUrl}/produtos/${p.id}`, p);
    }
    return this.http.post<{ mensagem: string }>(`${this.apiUrl}/produtos`, p);
  }

  excluirProduto(id: number): Observable<{ mensagem: string }> {
    return this.http.delete<{ mensagem: string }>(`${this.apiUrl}/produtos/${id}`);
  }

  getFuncionarios(): Observable<Funcionario[]> {
    return this.http.get<Funcionario[]>(`${this.apiUrl}/funcionarios`);
  }

  salvarFuncionario(f: Funcionario): Observable<{ mensagem: string }> {
    if (f.id) {
      return this.http.put<{ mensagem: string }>(`${this.apiUrl}/funcionarios/${f.id}`, f);
    }
    return this.http.post<{ mensagem: string }>(`${this.apiUrl}/funcionarios`, f);
  }

  excluirFuncionario(id: number): Observable<{ mensagem: string }> {
    return this.http.delete<{ mensagem: string }>(`${this.apiUrl}/funcionarios/${id}`);
  }

  getFaturas(): Observable<Fatura[]> {
    return this.http.get<Fatura[]>(`${this.apiUrl}/faturas`);
  }

  getItensFatura(id: number): Observable<ItemCarrinho[]> {
    return this.http.get<ItemCarrinho[]>(`${this.apiUrl}/faturas/${id}/itens`);
  }

  finalizarVenda(fatura: Fatura): Observable<{ id: number; mensagem: string }> {
    return this.http.post<{ id: number; mensagem: string }>(`${this.apiUrl}/vendas`, fatura);
  }

  excluirFatura(id: number): Observable<{ mensagem: string }> {
    return this.http.delete<{ mensagem: string }>(`${this.apiUrl}/faturas/${id}`);
  }

  getBalanco(): Observable<BalancoFinanceiro> {
    return this.http.get<BalancoFinanceiro>(`${this.apiUrl}/balanco`);
  }
}
