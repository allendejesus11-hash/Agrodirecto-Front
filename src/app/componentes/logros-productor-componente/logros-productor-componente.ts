import { Component, inject, signal, computed, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AgroApiServicio } from '../../servicios/agro-api-servicio';
import { SesionServicio } from '../../servicios/sesion-servicio';
import { mensajeError } from '../../servicios/mensaje-error';
import type { AhorroProductor } from '../../modelos/agro-modelos';

@Component({ selector: 'app-logros-productor-componente', standalone: true, imports: [CommonModule, RouterLink], templateUrl: './logros-productor-componente.html', styleUrl: './logros-productor-componente.css' })
export class LogrosProductorComponente implements OnInit {
  private api = inject(AgroApiServicio);
  private sesion = inject(SesionServicio);
  error = signal('');
  cargando = signal(false);
  ahorro = signal<AhorroProductor | null>(null);
  barras = computed(() => {
    const meses = this.ahorro()?.ahorroPorMes ?? [];
    const maximo = Math.max(1, ...meses.map(m => m.ahorro));
    const nombres = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    return meses.map(m => ({ ...m, etiqueta: `${nombres[Number(m.mes.slice(5, 7)) - 1]} ${m.mes.slice(2, 4)}`, altura: m.ahorro / maximo * 100 }));
  });
  ngOnInit(): void {
    const id = this.sesion.idUsuario;
    if (id === null) { this.error.set('Inicia sesión para consultar tus ahorros.'); return; }
    this.cargando.set(true);
    this.api.ahorroProductor(id).subscribe({
      next: x => { this.ahorro.set(x); this.cargando.set(false); },
      error: e => { this.error.set(mensajeError(e)); this.cargando.set(false); }
    });
  }
}
