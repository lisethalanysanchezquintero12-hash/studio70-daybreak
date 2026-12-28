"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {zonaVerificada,individualOperativo,verificarIndividual,crearCotizarCombo}=require("./cotizacion_servicios_v2");
const {validarComision,debitar,acreditar}=require("./billetera_mensajeros");
const c=(longText,...types)=>({longText,types});
const comp=(mun,...otros)=>[c("Colombia","country"),
  c("Antioquia","administrative_area_level_1"),
  c(mun,"administrative_area_level_2"),...otros];
test("01 tarifa individual sin piso y comision compatible con billetera",()=>{
 for(const [m,p] of [[1000,1500],[1555,2333],[4000,6000],[4,6]]){
  const r=individualOperativo(m);
  assert.equal(r.precioTotal,p);
  assert.equal(verificarIndividual(r),true);
  assert.equal(verificarIndividual({...r,precioTotal:1}),false);
  const com=validarComision(p,r.comisionEmpresa);
  assert.equal(acreditar(debitar(10000,com),com),10000);
 }
 assert.throws(()=>individualOperativo(1),RangeError);
});
test("02 zonas canonicas y corregimiento verificado",()=>{
 assert.equal(zonaVerificada(comp("Medellín"),"Calle 1, Medellín"),"medellin");
 assert.equal(zonaVerificada(comp("Medellín",c("San Antonio de Prado","sublocality_level_1")),
  "San Antonio de Prado, Medellín"),"san_antonio_de_prado");
 for(const [s,z] of [["Bello","bello"],["Envigado","envigado"],["Sabaneta","sabaneta"],["Copacabana","copacabana"]]){
  assert.equal(zonaVerificada(comp(s),s),z);
 }
});
test("03 zonas ambiguas, no cubiertas y direccion especial sin verificacion",()=>{
 assert.throws(()=>zonaVerificada(comp("Itagüí"),"Itagüí"));
 assert.throws(()=>zonaVerificada(comp("Bello",c("Medellín","locality")),"Bello"));
 assert.throws(()=>zonaVerificada(comp("Medellín"),"San Antonio de Prado, Medellín"));
 assert.throws(()=>zonaVerificada([c("Medellín","locality")],"Medellín"));
 assert.throws(()=>zonaVerificada(comp("Itagüí",c("Medellín","locality")),"Itagüí"));
});
class Err extends Error {constructor(code,msg){super(msg);this.code=code;}}
function fixture(o={}){
 const calls={consumo:0,places:[],routes:[],writes:[]};
 const points={
  origin:{placeId:"origin",direccion:"Medellin",latitud:6.2,longitud:-75.6,zonaTarifa:"medellin"},
  first:{placeId:"first",direccion:"Bello",latitud:6.3,longitud:-75.55,zonaTarifa:"bello"},
  second:{placeId:"second",direccion:"Sabaneta",latitud:6.1,longitud:-75.63,zonaTarifa:"sabaneta"},
 };
 const db={collection(name){
  if(name==="clientes")return {doc:()=>({get:async()=>({data:()=>o.perfil||{uid:"cliente",activo:true}})})};
  assert.equal(name,"cotizaciones_combos_v2");
  return {doc:()=>({id:"A".repeat(20),create:async(v)=>calls.writes.push(v)})};
 }};
 const deps={db,HttpsError:Err,verificarEntorno:()=>{if(o.bloqueado)throw new Err("failed-precondition","entorno");},
  verificarUbicacion:async(id,_token,zone)=>{assert.equal(zone,true);calls.places.push(id);return points[id];},
  controlarConsumo:async()=>{calls.consumo++;},cabeceras:async()=>({}),
  fetchFn:async(url,opts)=>{
   calls.routes.push(JSON.parse(opts.body));assert.match(url,/computeRoutes$/);
   const n=JSON.parse(opts.body).intermediates.length+1;
   return {ok:true,json:async()=>({routes:[{distanceMeters:n*1000,duration:"120s",
    polyline:{encodedPolyline:"fake"},
    legs:Array.from({length:o.malRuta?0:n},()=>({distanceMeters:1000,duration:"60s"}))}]})};
  },serverTimestamp:()=>0,timestamp:(n)=>n};
 const auth={uid:"cliente",token:{email_verified:true,firebase:{sign_in_provider:"password"}}};
 return {calls,points,quote:crearCotizarCombo(deps),auth};
}
test("04 cotizacion combo mixta y privada, una sola ruta en orden",async()=>{
 const f=fixture();
 const r=await f.quote({auth:f.auth,data:{origenPlaceId:"origin",destinosPlaceId:["first","second"]}});
 assert.equal(r.precioTotal,25000);assert.equal(r.comisionEmpresa,2500);
 assert.equal(r.gananciaMensajero,22500);assert.equal(f.calls.routes.length,1);
 assert.equal(f.calls.routes[0].intermediates[0].location.latLng.latitude,6.3);
 assert.equal(f.calls.routes[0].destination.location.latLng.latitude,6.1);
 assert.equal(f.calls.routes[0].travelMode,"TWO_WHEELER");
 assert.equal(f.calls.writes.length,1);assert.equal(f.calls.writes[0].utilizada,false);
 assert.equal(f.calls.writes[0].usuarioId,"cliente");
 assert.equal(f.calls.writes[0].entregas.length,2);
 assert.equal(f.calls.consumo,1);
});
test("05 autenticacion, entorno, perfil y datos manipulados",async()=>{
 const body={origenPlaceId:"origin",destinosPlaceId:["first","second"]};
 for(const [opts,authCode,data] of [[{},null,body],[{bloqueado:true},"auth",body],
  [{perfil:{uid:"cliente",activo:false}},"auth",body],
  [{},"auth",{...body,precioTotal:1}],
  [{},"auth",{...body,destinosPlaceId:["first"]}],
  [{},"auth",{...body,destinosPlaceId:Array(11).fill("first")}],
  [{},"auth",{...body,destinosPlaceId:["origin","first"]}]]){
  const f=fixture(opts);
  await assert.rejects(f.quote({auth:authCode?f.auth:null,data}));
  assert.equal(f.calls.consumo,0);assert.equal(f.calls.places.length,0);
  assert.equal(f.calls.writes.length,0);
 }
});
test("06 destino no cubierto y origen no Medellin no consultan rutas",async()=>{
 for(const [key,z] of [["origin","bello"],["second","itagui"]]){
  const f=fixture();f.points[key].zonaTarifa=z;
  await assert.rejects(f.quote({auth:f.auth,data:{origenPlaceId:"origin",destinosPlaceId:["first","second"]}}));
  assert.equal(f.calls.routes.length,0);assert.equal(f.calls.writes.length,0);
 }
});
test("07 sin ruta completa no se persiste y destinos repetidos consultan una vez",async()=>{
 const data={origenPlaceId:"origin",destinosPlaceId:["first","first","second"]};
 let f=fixture({malRuta:true});
 await assert.rejects(f.quote({auth:f.auth,data}));
 assert.equal(f.calls.writes.length,0);
 f=fixture();
 const r=await f.quote({auth:f.auth,data});
 assert.equal(r.precioTotal,35000);assert.equal(f.calls.places.length,3);
 assert.equal(r.entregas.length,3);
});
test("08 validador real de pagos admite valores debajo de 6000",()=>{
 const p=require("./pagos_servicios_clientes");
 p.validarPrecio(1500,150,1350);
 p.validarPrecio(6000,600,5400);
 assert.throws(()=>p.validarPrecio(1500,151,1349));
 assert.throws(()=>p.validarPrecio(0,0,0));
});
