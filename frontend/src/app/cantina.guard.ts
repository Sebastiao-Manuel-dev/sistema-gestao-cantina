

import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root'
})
export class CantinaGuard {
  podeAcessarProdutos(cargo?: string): boolean {
    return cargo === 'admin' || cargo === 'gerente';
  }

  podeAcessarFuncionarios(cargo?: string): boolean {
    return cargo === 'admin';
  }

  podeAcessarBalanco(cargo?: string): boolean {
    return cargo === 'admin' || cargo === 'gerente';
  }
}
