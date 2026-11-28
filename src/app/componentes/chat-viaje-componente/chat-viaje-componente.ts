import { Component, OnInit, OnDestroy, inject, signal, computed, ElementRef, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Subscription, interval, startWith, exhaustMap, catchError, EMPTY, forkJoin, map } from 'rxjs';
import { AgroApiServicio } from '../../servicios/agro-api-servicio';
import { SesionServicio } from '../../servicios/sesion-servicio';
import { mensajeError } from '../../servicios/mensaje-error';
import type { SolicitudChat, MensajeChat, Lote, PersonaChat } from '../../modelos/agro-modelos';

type FilaChat = { clave: string; lote: SolicitudChat['lote']; productor: PersonaChat; transportista: PersonaChat; solicitud?: SolicitudChat };

@Component({selector:'app-chat-viaje-componente',standalone:true,imports:[CommonModule,RouterLink,ReactiveFormsModule],templateUrl:'./chat-viaje-componente.html',styleUrl:'./chat-viaje-componente.css'})
export class ChatViajeComponente implements OnInit, OnDestroy {
  private api=inject(AgroApiServicio); private route=inject(ActivatedRoute); protected sesion=inject(SesionServicio);
  solicitudes=signal<SolicitudChat[]>([]); lotes=signal<Lote[]>([]); seleccion=signal<SolicitudChat|null>(null); mensajes=signal<MensajeChat[]>([]);
  error=signal(''); errorMensajes=signal(''); enviando=signal(false); cargando=signal(true); cargandoMensajes=signal(false); solicitando=signal<string|null>(null);
  filtro=signal<number|null>(null);
  texto=new FormControl('',{nonNullable:true,validators:[Validators.required,Validators.maxLength(500)]});
  formulario=new FormGroup({texto:this.texto});
  @ViewChild('listaMensajes') listaMensajes?: ElementRef<HTMLElement>;
  private listaSub?:Subscription; private mensajesSub?:Subscription; private envioSub?:Subscription; private solicitudSub?:Subscription;
  private versionLista=0;
  get inicio(){return this.sesion.rol==='productor'?'/inicio-productor':'/inicio-transportista';}
  get miId(){return this.sesion.idUsuario;}
  nombre(s:Pick<FilaChat,'productor'|'transportista'>){return this.sesion.rol==='productor'?s.transportista.nombreCompleto:s.productor.nombreCompleto;}
  private clave(id:number,p:number,t:number){return `${id}:${p}:${t}`;}
  actual=computed(()=>{const s=this.seleccion();return s?(this.solicitudes().find(x=>x.idSolicitud===s.idSolicitud)??s):null;});
  filas=computed(()=>{
    const filas=new Map<string,FilaChat>();
    for(const s of this.solicitudes()){
      const clave=this.clave(s.lote.idLote,s.productor.idUsuario,s.transportista.idUsuario);
      filas.set(clave,{clave,lote:s.lote,productor:s.productor,transportista:s.transportista,solicitud:s});
    }
    for(const l of this.lotes()){
      if(!l.transportista||!['formandose','confirmado','en_transito','con_retraso'].includes(l.estadoLote))continue;
      for(const c of l.cargas??[]){
        if(c.estadoCarga==='cancelada'||(this.sesion.rol==='productor'&&c.productor.idUsuario!==this.miId))continue;
        const clave=this.clave(l.idLote,c.productor.idUsuario,l.transportista.idUsuario);
        if(!filas.has(clave))filas.set(clave,{clave,lote:l,productor:c.productor,transportista:l.transportista});
      }
    }
    return [...filas.values()].filter(f=>!this.filtro()||f.lote.idLote===this.filtro());
  });
  ngOnInit(){
    const filtro=Number(this.route.snapshot.queryParamMap.get('idLote'));this.filtro.set(filtro>0?filtro:null);
    const id=this.miId;if(id===null){this.cargando.set(false);return;}
    this.listaSub=interval(5000).pipe(startWith(0),exhaustMap(()=>{
      if(this.solicitando())return EMPTY;
      const version=this.versionLista;
      return forkJoin({solicitudes:this.api.listarSolicitudesChat(),lotes:this.sesion.rol==='productor'?this.api.lotesDeProductor(id):this.api.listarLotesTransportista(id)}).pipe(
        catchError(e=>{this.cargando.set(false);this.error.set(mensajeError(e));return EMPTY;}),
        // Associate the response with the version at which it was requested.
        // A simultaneous request cannot restore a stale list.
        map(datos=>({datos,version})));
    })).subscribe(({datos,version})=>{
      if(version!==this.versionLista)return;
      this.solicitudes.set(datos.solicitudes);this.lotes.set(datos.lotes);this.cargando.set(false);this.error.set('');
    });
  }
  solicitar(f:FilaChat){
    if(this.solicitando()||f.solicitud)return;
    this.versionLista++;this.solicitando.set(f.clave);this.error.set('');
    this.solicitudSub=this.api.solicitarChats(f.lote.idLote,f.productor.idUsuario).subscribe({next:ss=>{
      this.solicitudes.update(prev=>[...prev.filter(x=>!ss.some(y=>y.idSolicitud===x.idSolicitud)),...ss]);this.solicitando.set(null);
    },error:e=>{this.error.set(mensajeError(e));this.solicitando.set(null);}});
  }
  abrir(s:SolicitudChat){
    if(s.estadoSolicitud!=='aprobado'||this.enviando())return;
    this.cerrar();this.seleccion.set(s);this.errorMensajes.set('');this.cargandoMensajes.set(true);
    this.mensajesSub=interval(3000).pipe(startWith(0),exhaustMap(()=>this.api.mensajesChat(s.idSolicitud).pipe(catchError(e=>{
      this.errorMensajes.set(mensajeError(e));this.cargandoMensajes.set(false);return EMPTY;
    })))).subscribe(ms=>{if(this.seleccion()?.idSolicitud===s.idSolicitud){this.cargandoMensajes.set(false);this.errorMensajes.set('');this.combinar(ms);}});
  }
  private combinar(nuevos:MensajeChat[]){
    const existentes=this.mensajes(); const porId=new Map(existentes.map(m=>[m.idMensaje,m]));
    for(const m of nuevos)porId.set(m.idMensaje,m);
    const ms=[...porId.values()].sort((a,b)=>a.fechaEnvio.localeCompare(b.fechaEnvio)||a.idMensaje-b.idMensaje);
    this.mensajes.set(ms);
    if(ms.length>existentes.length)requestAnimationFrame(()=>{const el=this.listaMensajes?.nativeElement;if(el)el.scrollTop=el.scrollHeight;});
  }
  cerrar(){this.mensajesSub?.unsubscribe();this.envioSub?.unsubscribe();this.enviando.set(false);this.seleccion.set(null);this.formulario.reset();this.mensajes.set([]);this.errorMensajes.set('');}
  enviar(){
    const s=this.actual(),t=this.texto.value.trim();if(!s||!t||this.texto.invalid||this.enviando()||s.estadoSolicitud!=='aprobado')return;
    this.enviando.set(true);this.errorMensajes.set('');
    this.envioSub=this.api.enviarMensaje(s.idSolicitud,t).subscribe({next:m=>{
      if(this.seleccion()?.idSolicitud===s.idSolicitud){this.combinar([m]);this.formulario.reset();}this.enviando.set(false);
    },error:e=>{this.errorMensajes.set(mensajeError(e));this.enviando.set(false);}});
  }
  ngOnDestroy(){this.listaSub?.unsubscribe();this.solicitudSub?.unsubscribe();this.cerrar();}
}
