"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const combos = require("./combos_servicios_v2");

test("combo conserva compatibilidad DEMO solo sin contexto y valida version", () => {
  const saved = {};
  for (const k of ["GCLOUD_PROJECT", "FUNCTIONS_EMULATOR", "FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "STUDIO70_PRODUCCION_HABILITADA"]) saved[k] = process.env[k];
  try {
    process.env.GCLOUD_PROJECT = "demo-studio70-mejoras";
    process.env.FUNCTIONS_EMULATOR = "true";
    process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:15001";
    process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:15000";
    process.env.STUDIO70_PRODUCCION_HABILITADA = "false";
    assert.doesNotThrow(() => combos.exigirDemo({versionCombo: 1}));
    assert.throws(() => combos.exigirDemo({versionCombo: 2}));
    assert.throws(() => combos.exigirDemo({versionCombo: 1}, {projectId: "otro-proyecto"}));
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
});
