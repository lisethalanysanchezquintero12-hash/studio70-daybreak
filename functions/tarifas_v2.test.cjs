"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {cotizarIndividual,cotizarCombo,MAX_ENTREGAS,TARIFAS_COMBO}=require("./tarifas_v2");
test("01 individual a 1500/km sin minimo",()=>{
 for(const [m,p] of [[1000,1500],[2000,3000],[4000,6000],[12500,18750],[1,2],[1555,2333]]){
   const r=cotizarIndividual(m);
   assert.equal(r.precioTotal,p);
   assert.equal(r.comisionEmpresa,Math.round(p*.1));
   assert.equal(r.gananciaMensajero+r.comisionEmpresa,p);
 }
});
test("02 distancia vial invalida no se cotiza",()=>{
 for(const m of [0,-1,NaN,Infinity,"1000",null,1.5,Number.MAX_SAFE_INTEGER]){
   assert.throws(()=>cotizarIndividual(m),RangeError);
 }
});
test("03 seis tarifas exactas",()=>{
 assert.deepEqual(TARIFAS_COMBO,{
   medellin:11000,envigado:14000,sabaneta:15000,
   san_antonio_de_prado:18000,bello:10000,copacabana:15000,
 });
 for(const [z,p] of Object.entries(TARIFAS_COMBO)){
   const r=cotizarCombo("medellin",[z,z]);
   assert.equal(r.precioTotal,p*2);
   assert.equal(r.comisionEmpresa,p*.2);
 }
});
test("04 combo mixto desde dos entregas",()=>{
 const r=cotizarCombo("medellin",["bello","sabaneta"]);
 assert.equal(r.precioTotal,25000);
 assert.equal(r.comisionEmpresa,2500);
 assert.equal(r.gananciaMensajero,22500);
 assert.deepEqual(r.entregas,[{orden:1,zona:"bello",precio:10000},
  {orden:2,zona:"sabaneta",precio:15000}]);
});
test("05 cinco entregas con desglose y comision unica",()=>{
 const r=cotizarCombo("medellin",["medellin","envigado","sabaneta",
  "san_antonio_de_prado","copacabana"]);
 assert.equal(r.precioTotal,73000);
 assert.equal(r.comisionEmpresa,7300);
 assert.equal(r.gananciaMensajero,65700);
 assert.equal(r.cantidadEntregas,5);
 assert.deepEqual(r.entregas.map(e=>e.orden),[1,2,3,4,5]);
});
test("06 cantidad, origen y zonas rechazadas",()=>{
 for(const z of [null,"bello","san_antonio_de_prado"]){
   // San Antonio de Prado como origen podra habilitarse solo con decision
   // comercial explicita; no se usa como origen de combo en esta version.
   assert.throws(()=>cotizarCombo(z,["bello","bello"]),RangeError);
 }
 for(const a of [[],["bello"],Array(MAX_ENTREGAS+1).fill("bello"),
  ["bello","itagui"],["bello","constructor"],["bello","__proto__"],
  ["bello",null],["bello",,"sabaneta"],"bello,bello"]){
   assert.throws(()=>cotizarCombo("medellin",a),RangeError);
 }
 assert.equal(cotizarCombo("medellin",Array(MAX_ENTREGAS).fill("bello")).precioTotal,100000);
});
test("07 no se altera tabla ni datos previos",()=>{
 assert.equal(Object.isFrozen(TARIFAS_COMBO),true);
 const input=["bello","medellin"];
 const first=cotizarCombo("medellin",input);
 first.entregas[0].precio=1;
 assert.equal(cotizarCombo("medellin",input).entregas[0].precio,10000);
 assert.deepEqual(input,["bello","medellin"]);
});
