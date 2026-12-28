const test=require("node:test");
const assert=require("node:assert/strict");
const {etapa,peticion,crearRuta}=require("./ruta_mensajero_v1");
const ahora=Date.now();
const origen={latitud:6.25,longitud:-75.57,direccion:"Recogida"};
const destino={latitud:6.31,longitud:-75.54,direccion:"Entrega"};
const gps={latitud:6.24,longitud:-75.56,ultimaActualizacion:{toMillis:()=>Date.now()}};
const perfil={activo:true,rol:"mensajero"};
const solicitud={mensajeroId:"m1",estado:"asignado",origen,destino};
test("01 recogida y entrega segun etapa",()=>{
  assert.equal(etapa(solicitud,perfil,gps,"m1",ahora).tipo,"recogida");
  const r=etapa({...solicitud,estado:"en_camino"},perfil,gps,"m1",ahora);
  assert.equal(r.destino.latitud,destino.latitud);
  assert.equal(peticion(r).travelMode,"TWO_WHEELER");
});
test("02 otro usuario, suspendido, finalizado y GPS viejo rechazados",()=>{
  assert.throws(()=>etapa(solicitud,perfil,gps,"otro",ahora));
  assert.throws(()=>etapa(solicitud,{...perfil,activo:false},gps,"m1",ahora));
  assert.throws(()=>etapa({...solicitud,estado:"entregado"},perfil,gps,"m1",ahora));
  assert.throws(()=>etapa(solicitud,perfil,{...gps,ultimaActualizacion:{toMillis:()=>ahora-100000}},"m1",ahora));
});
test("03 ruta vial simulada, no solicitada para ajeno y revalidacion",async()=>{
  let hits=0; let s=solicitud; let cambiar=false;
  const db={collection:n=>({doc:id=>({n,id})}),getAll:async()=>[s,perfil,gps].map(x=>({data:()=>x}))};
  const f=crearRuta({db,verificarEntorno:()=>{},controlarConsumo:async()=>{},cabeceras:async()=>({}),
    fetchFn:async()=>{hits++; if(cambiar)s={...s,estado:"en_camino"};
      return {ok:true,json:async()=>({routes:[{distanceMeters:1000,duration:"100s",polyline:{encodedPolyline:"abc"}}]})};}});
  const req={auth:{uid:"m1"},data:{servicioId:"ABCDEFGHIJKLMNOPQRST"}};
  const r=await f(req); assert.equal(r.polyline,"abc"); assert.equal(hits,1);
  await assert.rejects(()=>f({...req,auth:{uid:"otro"}})); assert.equal(hits,1);
  cambiar=true; await assert.rejects(()=>f(req)); assert.equal(hits,2);
});
