const test = require("node:test");
const assert = require("node:assert/strict");
const c = require("./combos_servicios_v2");
const {cotizarCombo} = require("./tarifas_v2");
const pagos = require("./pagos_servicios_clientes");
const billeteras = require("./billetera_clientes");
const zonas = ["bello", "sabaneta", "envigado"];
const tarifa = cotizarCombo("medellin", zonas);
const destino = (z) => ({zonaTarifa:z, direccion:z, municipio:z,
  barrio:"b", departamento:"Antioquia", latitud:6.2,longitud:-75.5});
const quote = () => ({...tarifa, origen:destino("medellin"),
  distanciaMetros:20000, distanciaKm:20,
  entregas:tarifa.entregas.map(e=>({...e,destino:destino(e.zona),distanciaMetros:6000,duracion:"100s"}))});
const contactos = {nombreReceptorAutorizado:"Receptor"};
const datos = {versionCombo:1,versionContactos:1,
  entregas:zonas.map((z,i)=>({orden:i+1,nombre:"Cliente",telefono:"3001234567",
    descripcion:"Paquete",nombreReceptorAutorizado:"Receptor"}))};
const info = {nombre:"Cliente",telefono:"3001234567",descripcion:"Paquete"};
const inicial = () => ({...c.preparar(quote(),datos,info,contactos),versionEvidencias:1,estado:"en_camino"});
const paso=(s,n,r="Juan")=>c.avanzar(s,{ordenEntrega:n,nombreReceptorReal:r},123);
test("01 precio mixto y reserva unica",()=>{
  const q=quote(); assert.equal(c.verificarTarifa(q).precioTotal,39000);
  assert.equal(q.comisionEmpresa,3900); assert.equal(q.gananciaMensajero,35100);
  const b=billeteras.acreditarRecarga(billeteras.crearBilleteraVacia(),50000);
  const r=pagos.crearReserva({servicioId:"ABCDEFGHIJKLMNOPQRST",clienteId:"cliente",
    billetera:b,precio:q.precioTotal,comision:q.comisionEmpresa,ganancia:q.gananciaMensajero});
  assert.equal(r.pago.reserva.precio,39000);
  const f=pagos.finalizarPago({pago:r.pago,servicioId:"ABCDEFGHIJKLMNOPQRST",clienteId:"cliente",
    mensajeroId:"mensajero",billetera:r.billetera,saldoGanancias:0,comisionCobrada:false});
  assert.equal(f.pago.estado,"liquidado");
});
test("02 rechaza manipulacion de precio y zona",()=>{
  assert.throws(()=>c.verificarTarifa({...quote(),precioTotal:1}));
  const q=quote(); q.entregas[0].destino.zonaTarifa="medellin";
  assert.throws(()=>c.verificarTarifa(q));
});
test("03 contacto requerido en cada parada",()=>{
  assert.throws(()=>c.preparar(quote(),{...datos,entregas:[]},info,contactos));
  assert.throws(()=>c.preparar(quote(),datos,{...info,telefono:"123"},contactos));
  assert.equal(inicial().entregas.length,3);
});
test("04 primera entrega no cierra y cambia destino",()=>{
  const a=paso(inicial(),1);
  assert.equal(a.final,false); assert.equal(a.campos.entregaActual,2);
  assert.equal(a.campos.destino.zonaTarifa,"sabaneta");
  assert.equal(a.campos.entregas[0].nombreReceptorReal,"Juan");
});
test("05 secuencia estricta y duplicados",()=>{
  const s=inicial(); assert.throws(()=>paso(s,2));
  const s2={...s,...paso(s,1).campos};
  assert.equal(paso(s2,1).repetida,true);
  assert.throws(()=>paso(s2,1,"Otro"));
});
test("06 solo la ultima liquida el servicio",()=>{
  let s=inicial();
  for(let i=1;i<=3;i++){
    const a=paso(s,i); assert.equal(a.final,i===3);
    s={...s,...a.campos,estado:a.final?"entregado":"en_camino"};
  }
  assert.equal(s.entregasCompletadas,3); assert.equal(paso(s,3).repetida,true);
});
test("07 evidencias numeradas no aplican a individuales",()=>{
  assert.throws(()=>c.validarTipoEvidencia({modalidad:"individual"},"entrega_1"));
  assert.doesNotThrow(()=>c.validarTipoEvidencia({},"entrega"));
  assert.equal(c.esNumerada("entrega_11"),false);
  assert.equal(c.esNumerada("entrega_10"),true);
});
test("08 demo estricto y fotografia de la parada actual",()=>{
  const vars={GCLOUD_PROJECT:"demo-studio70-mejoras",FUNCTIONS_EMULATOR:"true",
    FIRESTORE_EMULATOR_HOST:"127.0.0.1:15001",FIREBASE_AUTH_EMULATOR_HOST:"127.0.0.1:15000",
    STUDIO70_PRODUCCION_HABILITADA:"false"};
  const original=Object.fromEntries(Object.keys(vars).map(k=>[k,process.env[k]]));
  try{
    Object.assign(process.env,vars);
    assert.throws(()=>c.exigirDemo({versionCombo:0}));
    assert.doesNotThrow(()=>c.validarTipoEvidencia(inicial(),"entrega_1"));
    assert.throws(()=>c.validarTipoEvidencia(inicial(),"entrega_2"));
    assert.throws(()=>c.validarTipoEvidencia(inicial(),"entrega"));
    process.env.STUDIO70_PRODUCCION_HABILITADA="true";
    assert.throws(()=>c.validarTipoEvidencia(inicial(),"entrega_1"));
  }finally{for(const [k,v] of Object.entries(original)) if(v===undefined)delete process.env[k];else process.env[k]=v;}
});