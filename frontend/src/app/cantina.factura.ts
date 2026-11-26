
import { Component, Input } from '@angular/core';
import { Fatura } from './cantina.model';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-cantina-factura',
  standalone:true,
  imports:[CommonModule],
  template: `
    <div *ngIf="fatura" class="card p-4 border-custom bg-white factura-card position-relative">
      <div class="text-center mb-3 pb-2 border-bottom">
        <h4 class="fw-bold mb-1"><i class="bi bi-cup-hot-fill text-warning me-2"></i>CANTINA Sebastian </h4>
        <p class="small text-muted mb-0">Comprovativo de Venda / Fatura</p>
        <small class="fw-bold text-secondary">Nº Fatura: #{{ fatura.id }}</small>
      </div>

      <div class="row small mb-3">
        <div class="col-6">
          <strong>Cliente:</strong> {{ fatura.cliente_nome }}<br>
          <strong>Data:</strong> {{ fatura.data_venda | date:'dd/MM/yyyy HH:mm' }}
        </div>
        <div class="col-6 text-end">
          <strong>Atendido por:</strong> {{ fatura.vendedor_nome }}
        </div>
      </div>

      <table class="table table-sm text-center align-middle small mb-3">
        <thead class="table-light">
          <tr>
            <th class="text-start">Descrição</th>
            <th>Qtd</th>
            <th>Preço</th>
            <th class="text-end">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          <tr *ngFor="let item of fatura.itens">
            <td class="text-start">{{ item.produto_nome }}</td>
            <td>{{ item.quantidade }}</td>
            <td>KZ {{ item.preco_unitario | number:'1.2-2' }}</td>
            <td class="text-end">KZ {{ item.subtotal | number:'1.2-2' }}</td>
          </tr>
        </tbody>
      </table>

      <div class="border-top pt-2 text-end small">
        <div><strong>Total:</strong> <span class="fs-6 fw-bold text-success">KZ {{ fatura.total | number:'1.2-2' }}</span></div>
        <div><strong>Valor Pago:</strong> KZ {{ fatura.valor_pago | number:'1.2-2' }}</div>
        <div><strong>Troco:</strong> KZ {{ fatura.troco | number:'1.2-2' }}</div>
      </div>

      <div class="mt-4 d-print-none text-center">
        <button class="btn btn-primary btn-sm me-2 fw-bold" (click)="imprimir()">
          <i class="bi bi-printer me-1"></i> Imprimir Fatura
        </button>
      </div>
    </div>
  `
})
export class CantinaFacturaComponent {
  @Input() fatura: Fatura | null = null;

  imprimir() {
    const conteudo = document.querySelector('.factura-card')?.innerHTML;
    const janela = window.open('', '', 'height=600,width=800');
    janela?.document.write('<html><head><title>Imprimir Fatura</title>');
    janela?.document.write('<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.0/dist/css/bootstrap.min.css">');
    janela?.document.write('<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap-icons@1.10.5/font/bootstrap-icons.css">');
    janela?.document.write('</head><body style="padding: 20px;">');
    janela?.document.write(conteudo || '');
    janela?.document.write('</body></html>');
    janela?.document.close();
    setTimeout(() => {
      janela?.print();
    }, 250);
  }
}
