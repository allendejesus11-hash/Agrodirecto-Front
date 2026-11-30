import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatButtonModule } from '@angular/material/button';
import { Component, inject, signal, OnInit, AfterViewInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, Router, ActivatedRoute } from '@angular/router';
import { FormBuilder, FormControl, ReactiveFormsModule } from '@angular/forms';
import { AgroApiServicio } from '../../servicios/agro-api-servicio';
import { SesionServicio } from '../../servicios/sesion-servicio';
import { mensajeError } from '../../servicios/mensaje-error';
import { cargarLeaflet, agregarMapaBase, punto, geocodificar } from '../../servicios/mapas-servicio';
import type { Cultivo } from '../../modelos/agro-modelos';

@Component({
  selector: 'app-publicar-carga-productor-componente',
  standalone: true,
  imports: [CommonModule, RouterLink, ReactiveFormsModule, MatButtonModule, MatInputModule, MatFormFieldModule, MatCheckboxModule],
  templateUrl: './publicar-carga-productor-componente.html',
  styleUrl: './publicar-carga-productor-componente.css'
})
export class PublicarCargaProductorComponente implements OnInit, AfterViewInit, OnDestroy {
  private api = inject(AgroApiServicio);
  protected sesion = inject(SesionServicio);
  private router = inject(Router);
  private ruta = inject(ActivatedRoute);
  private fb = inject(FormBuilder);

  error = signal('');
  mensaje = signal('');
  cargando = signal(false);
  cultivos = signal<Cultivo[]>([]);
  tipos = [
    { valor: 'perecible', texto: 'Perecible' },
    { valor: 'seco', texto: 'No perecible' }
  ];
  modalCancelar = signal(false);

  acopioSeleccionado = signal<{ lat: number; lng: number } | null>(null);
  destinoSeleccionado = signal<{lat:number;lng:number}|null>(null);
  modoMapa = signal<'acopio'|'destino'>('acopio');
  puntoConfirmado(modo: 'acopio'|'destino'): boolean {
    const p = modo === 'acopio' ? this.acopioSeleccionado() : this.destinoSeleccionado();
    const lat = modo === 'acopio' ? this.latAcopio.value : this.latDestino.value;
    const lon = modo === 'acopio' ? this.lonAcopio.value : this.lonDestino.value;
    return !!p && p.lat === lat && p.lng === lon;
  }
  coordenadasPuntoTexto(): string {
    const p = this.modoMapa() === 'acopio' ? this.acopioSeleccionado() : this.destinoSeleccionado();
    return p && this.puntoConfirmado(this.modoMapa()) ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}` : 'Punto pendiente de confirmar';
  }
  latDestino = new FormControl<number|null>(null);
  lonDestino = new FormControl<number|null>(null);
  private versionBusqueda = 0;
  private marcadorDestino:any;
  private mapa: any;
  private marcador: any;
  private destruido = false;
  errorMapa = signal('');
  buscando = signal(false);
  controlBusqueda = new FormControl('');
  latAcopio = new FormControl<number | null>(null);
  lonAcopio = new FormControl<number | null>(null);

  form = this.fb.nonNullable.group({
    idCultivo: 0,
    pesoKg: 0,
    tipoCarga: 'perecible',
    direccionDestino: '',
    tarifaPropuesta: 0,
    fechaRecojo: '',
    esUrgente: false
  });

  cerrarSesion(e: Event) { e.preventDefault(); this.sesion.cerrarSesion(); }

  ngOnInit(): void {
    this.cargar();
    this.form.controls.direccionDestino.valueChanges.subscribe(() => {
      if (this.modoMapa() === 'destino') this.cancelarBusqueda();
      this.destinoSeleccionado.set(null);
      this.marcadorDestino?.remove();
      this.marcadorDestino = undefined;
      this.latDestino.reset(); this.lonDestino.reset();
    });
  }
  private cancelarBusqueda(): void { this.versionBusqueda++; this.buscando.set(false); }
  elegirMapa(m: 'acopio'|'destino'): void {
    if (m !== this.modoMapa()) {
      this.cancelarBusqueda();
      this.controlBusqueda.setValue(m === 'destino' ? this.form.controls.direccionDestino.value : '');
    }
    this.modoMapa.set(m); this.errorMapa.set('');
    if (m === 'acopio') this.marcador?.dragging?.enable();
    else this.marcador?.dragging?.disable();
  }
  buscarDestino(): void {
    this.elegirMapa('destino');
    this.controlBusqueda.setValue(this.form.controls.direccionDestino.value);
    void this.buscarPunto();
  }
  async buscarPunto(): Promise<void> {
    const texto = this.controlBusqueda.value?.trim();
    if (!texto || this.buscando()) return;
    const modo = this.modoMapa();
    const version = ++this.versionBusqueda;
    this.buscando.set(true); this.errorMapa.set('');
    const p = await geocodificar(texto);
    if (this.destruido || version !== this.versionBusqueda) return;
    this.buscando.set(false);
    if (modo !== this.modoMapa() || texto !== this.controlBusqueda.value?.trim()) return;
    if (!p) { this.errorMapa.set('No se encontró la dirección. Marca el punto manualmente.'); return; }
    this.mapa?.setView([p.lat,p.lon],15);
    if (modo === 'acopio') {
      this.latAcopio.setValue(p.lat); this.lonAcopio.setValue(p.lon);
    } else {
      this.latDestino.setValue(p.lat); this.lonDestino.setValue(p.lon);
    }
    this.errorMapa.set('Verifica la ubicación y confirma el punto de ' + (modo === 'acopio' ? 'acopio.' : 'entrega.'));
  }
  confirmarPunto(): void {
    this.cancelarBusqueda();
    if (this.modoMapa() === 'acopio') this.registrarAcopioManual();
    else this.confirmarDestino();
    const p = this.modoMapa() === 'acopio' ? this.acopioSeleccionado() : this.destinoSeleccionado();
    if (p && this.puntoConfirmado(this.modoMapa())) this.mapa?.setView([p.lat,p.lng],15);
  }
  confirmarDestino(): void {
    const p = punto(this.latDestino.value, this.lonDestino.value);
    if (!p) { this.errorMapa.set('Coordenadas del destino inválidas'); return; }
    this.actualizarDestino(p.lat,p.lon);
  }
  private actualizarDestino(lat:number,lng:number){if(!punto(lat,lng))return;this.destinoSeleccionado.set({lat,lng});this.latDestino.setValue(lat);this.lonDestino.setValue(lng);this.errorMapa.set('');if(!this.mapa)return;const L=(window as any).L;if(!this.marcadorDestino){this.marcadorDestino=L.circleMarker([lat,lng],{radius:9,color:'#fff',weight:2,fillColor:'#c62828',fillOpacity:1}).addTo(this.mapa);}else this.marcadorDestino.setLatLng([lat,lng]);this.marcadorDestino.bindPopup('Destino de entrega').openPopup();}


  ngAfterViewInit(): void {
    queueMicrotask(() => this.inicializarMapaAcopio());
  }

  ngOnDestroy(): void {
    this.destruido = true;
    this.mapa?.remove();
  }

  cargar() {
    this.api.listarCultivos().subscribe({
      next: c => {
        this.cultivos.set(c);
        if (c.length) this.form.patchValue({ idCultivo: c[0].idCultivo });
      },
      error: e => this.error.set(mensajeError(e))
    });
  }

  fechaLocalHoy(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  publicar() {
    const d = this.form.getRawValue();
    this.error.set('');
    if (!d.idCultivo || d.pesoKg <= 0 || d.pesoKg > 50000 || d.tarifaPropuesta <= 0 || !d.direccionDestino.trim() || d.direccionDestino.trim().length>100 || !d.fechaRecojo || d.fechaRecojo < this.fechaLocalHoy()) {
      this.error.set('Completa cultivo, peso, tarifa, destino y fecha no anterior a hoy.');
      return;
    }
    const acopio = this.acopioSeleccionado();
    if (!acopio || acopio.lat !== this.latAcopio.value || acopio.lng !== this.lonAcopio.value) { this.error.set('Selecciona el punto de acopio en el mapa o confirma las coordenadas antes de publicar.'); return; }
    const destino=this.destinoSeleccionado();
    if(!destino||destino.lat!==this.latDestino.value||destino.lng!==this.lonDestino.value){this.error.set('Confirma el punto de entrega antes de publicar.');return;}
    this.cargando.set(true);
    this.api.publicarCarga({...d, latitudAcopio: acopio.lat, longitudAcopio: acopio.lng,latitudDestino:destino.lat,longitudDestino:destino.lng}).subscribe({
      next: r => {
        this.cargando.set(false);
        this.mensaje.set('Carga ' + r.codigoCarga + ' publicada.');
        this.router.navigateByUrl('/cargas-productor');
      },
      error: e => {
        this.cargando.set(false);
        this.error.set(mensajeError(e));
      }
    });
  }

  async inicializarMapaAcopio(): Promise<void> {
    const el = document.getElementById('mapa-acopio');
    if (!el || this.mapa || this.destruido) return;
    try {
      const L = await cargarLeaflet();
      if (this.destruido || !el.isConnected) return;
      this.mapa = L.map(el, { zoomControl: true }).setView([-11.52, -75.9], 7);
      agregarMapaBase(L, this.mapa);
      this.mapa.on('click', (e: any) => { this.cancelarBusqueda(); if (this.modoMapa() === 'acopio') this.actualizarPuntoAcopio(e.latlng.lat, e.latlng.lng); else this.actualizarDestino(e.latlng.lat,e.latlng.lng); });
      const previo = this.acopioSeleccionado();
      if (previo) this.actualizarPuntoAcopio(previo.lat, previo.lng);
      const destino = this.destinoSeleccionado();
      if (destino) this.actualizarDestino(destino.lat, destino.lng);
      this.errorMapa.set('');
      setTimeout(() => this.mapa?.invalidateSize(), 100);
    } catch { this.errorMapa.set('No se pudo cargar el mapa. Puedes ingresar las coordenadas manualmente.'); }
  }

  registrarAcopioManual(): void {
    const p = punto(this.latAcopio.value, this.lonAcopio.value);
    if (!p) { this.errorMapa.set('Introduce latitud y longitud válidas.'); return; }
    this.actualizarPuntoAcopio(p.lat, p.lon);
  }

  private actualizarPuntoAcopio(lat: number, lng: number): void {
    const p = punto(lat,lng);
    if (!p) return;
    this.acopioSeleccionado.set({ lat, lng });
    this.latAcopio.setValue(lat); this.lonAcopio.setValue(lng);
    this.errorMapa.set('');
    if (!this.mapa) return;
    const L = (window as any).L;
    const icono = L.divIcon({className:'pin-acopio-wrapper',html:'<div class="pin-acopio"></div>',iconSize:[22,22],iconAnchor:[11,11]});
    if (!this.marcador) {
      this.marcador = L.marker([lat,lng],{draggable:this.modoMapa() === 'acopio',icon:icono}).addTo(this.mapa);
      this.marcador.on('dragend',(event:any)=>{ this.cancelarBusqueda(); const pos=event.target.getLatLng(); this.actualizarPuntoAcopio(pos.lat,pos.lng); });
    } else this.marcador.setLatLng([lat,lng]);
    this.marcador.bindPopup('Punto de acopio seleccionado').openPopup();
  }
}
