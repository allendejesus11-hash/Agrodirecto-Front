import { MatButtonModule } from '@angular/material/button';
import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { EMPTY, Subscription, interval, startWith, exhaustMap, catchError, map } from 'rxjs';
import { AgroApiServicio } from '../../servicios/agro-api-servicio';
import { SesionServicio } from '../../servicios/sesion-servicio';
import { mensajeError } from '../../servicios/mensaje-error';
import type { SolicitudChat } from '../../modelos/agro-modelos';
@Component({selector:'app-chats-admin-componente',standalone:true,imports:[CommonModule,RouterLink,MatButtonModule],templateUrl:'./chats-admin-componente.html',styleUrl:'../../estilos/admin-base.css'})
export class ChatsAdminComponente implements OnInit,OnDestroy {
 private api=inject(AgroApiServicio);protected sesion=inject(SesionServicio);
 error=signal('');mensaje=signal('');chats=signal<SolicitudChat[]>([]);cargando=signal(true); aprobando=signal<number|null>(null);
 private lista?:Subscription;private accion?:Subscription;private version=0;
 cerrarSesion(e:Event){e.preventDefault();this.sesion.cerrarSesion();}
 ngOnInit(){this.lista=interval(5000).pipe(startWith(0),exhaustMap(()=>{if(this.aprobando()!==null)return EMPTY;const v=this.version;return this.api.listarSolicitudesChat().pipe(map(x=>({x,v})),catchError(e=>{this.cargando.set(false);this.error.set(mensajeError(e));return EMPTY;}));})).subscribe(({x,v})=>{if(v!==this.version)return;this.chats.set(x);this.cargando.set(false);});}
 aprobar(s:SolicitudChat){const id=this.sesion.idUsuario;if(id===null||s.estadoSolicitud!=='pendiente'||this.aprobando()!==null)return;this.version++;this.aprobando.set(s.idSolicitud);this.error.set('');this.mensaje.set('');this.accion=this.api.aprobarChat(s.idSolicitud,id).subscribe({next:x=>{this.chats.update(cs=>cs.map(c=>c.idSolicitud===x.idSolicitud?x:c));this.mensaje.set('Chat habilitado.');this.aprobando.set(null);},error:e=>{this.error.set(mensajeError(e));this.aprobando.set(null);}});}
 ngOnDestroy(){this.lista?.unsubscribe();this.accion?.unsubscribe();}
}
