(function (global) {
"use strict";
const MIN_MINUTES = 30;
const MAX_STEPS = 50;
const SEC_PER_REP = 3;
const SEC_PER_METER = 0.4;
const REST_PRESETS = [30, 45, 60, 90, 120, 180];
const DURATION_PRESETS = [30, 45, 60, 90];
const CAT_LABELS = {
spinta: "Spinta",
tirata: "Tirata",
gambe: "Gambe",
core: "Core",
cardio: "Cardio",
mobilita: "Mobilità",
};
const EQ_LABELS = {
corpo_libero: "Corpo libero",
manubri: "Manubri",
bilanciere: "Bilanciere",
kettlebell: "Kettlebell",
macchina: "Macchina",
sbarra: "Sbarra",
elastico: "Elastico",
ergometro: "Ergometro",
};
const PLACE_LABELS = { casa: "Casa", palestra: "Palestra", all_aperto: "All'aperto" };
const state = {
loaded: false,
exercises: [],
byId: {},
templates: [],
history: [],
blocks: [],
editingTemplateId: null,
title: "Allenamento libero",
dateIso: "",
targetMinutes: 45,
warmupOn: true,
cooldownOn: true,
warmupModule: "",
cooldownModule: "",
mobilityModules: [],
readinessStatus: null,
autoAdaptReadiness: true,
filterSearch: "",
filterCat: "",
filterEq: "",
filterPlace: "",
busy: false,
statusMsg: "",
statusType: "info",
strengthTests: [],
strengthResults: [],
selectedTestId: "max_trazioni",
testValue: "",
testWeightKg: "",
testReps: "5",
testExerciseId: "panca_piana_bilanciere",
testStatusMsg: "",
testStatusType: "info",
progChains: [],
progressions: [],
progChainId: "trazioni",
progBaseReps: "5",
progTargetReps: "12",
progDaysPerWeek: "3",
progMode: "standalone",
progStatusMsg: "",
progStatusType: "info",
strengthHistory: [],
lastWeights: {},
challenges: [],
challengePresets: [],
challengeStatusMsg: "",
volumeReport: null,
specialtyCatalog: null,
specialtyStatusMsg: "",
};
function esc(str) {
return String(str == null ? "" : str)
.replace(/&/g, "&amp;")
.replace(/</g, "&lt;")
.replace(/>/g, "&gt;")
.replace(/"/g, "&quot;")
.replace(/'/g, "&#39;");
}
function todayIso() {
const d = new Date();
const m = String(d.getMonth() + 1).padStart(2, "0");
const day = String(d.getDate()).padStart(2, "0");
return `${d.getFullYear()}-${m}-${day}`;
}
function apiUrl() {
if (typeof global.GAS_API_URL === "string" && global.GAS_API_URL) return global.GAS_API_URL;
if (typeof GAS_API_URL === "string" && GAS_API_URL) return GAS_API_URL;
return "/api";
}
function athleteToken() {
return typeof global.getAthleteToken === "function" ? global.getAthleteToken() : "";
}
function toast(msg, kind) {
if (typeof global.showToast === "function") {
global.showToast(msg, kind || "info");
}
}
async function apiCall(action, extra) {
const token = athleteToken();
const resp = await fetch(apiUrl(), {
method: "POST",
headers: { "Content-Type": "text/plain" },
body: JSON.stringify(Object.assign({ action, athlete_token: token }, extra || {})),
});
return resp.json();
}
function blockWorkSeconds(b) {
if (b.tipo_misura === "tempo") return Number(b.secondi || 0);
if (b.tipo_misura === "distanza") return Number(b.metri || 0) * SEC_PER_METER;
return Number(b.reps || 0) * SEC_PER_REP;
}
function computeMetrics() {
const wuMod = state.mobilityModules.find((x) => x.id === state.warmupModule);
const cdMod = state.mobilityModules.find((x) => x.id === state.cooldownModule);
const warmupS = wuMod ? Number(wuMod.durata_s || 360) : (state.warmupOn ? 300 : 0);
const cooldownS = cdMod ? Number(cdMod.durata_s || 360) : (state.cooldownOn ? 300 : 0);
let totalSec = warmupS + cooldownS;
let steps = (wuMod ? wuMod.steps.length : (warmupS ? 1 : 0)) + (cdMod ? cdMod.steps.length : (cooldownS ? 1 : 0));
for (const b of state.blocks) {
const serie = Math.max(1, Number(b.serie || 1));
const rest = Math.max(0, Number(b.recupero_s || 0));
if (b.tipo === "emom") {
totalSec += Number(b.minuti || 10) * 60;
steps += 1 + Math.max(1, (b.esercizi || []).length);
} else if (b.tipo === "tabata") {
totalSec += Number(b.rounds || 8) * (Number(b.lavoro_s || 20) + Number(b.recupero_s || 10));
steps += 1 + ((b.esercizi || []).length > 1 ? 4 : 2);
} else if (b.tipo === "amrap") {
totalSec += Number(b.minuti || 12) * 60;
steps += 1;
} else if (b.tipo === "superset" && Array.isArray(b.esercizi)) {
let roundSec = rest;
let subSteps = rest > 0 ? 1 : 0;
for (const e of b.esercizi) {
const er = Math.max(0, Number(e.recupero_s || 0));
roundSec += blockWorkSeconds(e) + er;
subSteps += 1 + (er > 0 ? 1 : 0);
}
totalSec += serie * roundSec;
steps += serie >= 2 ? 1 + subSteps : subSteps;
} else {
totalSec += serie * (blockWorkSeconds(b) + rest);
if (serie >= 2) {
steps += 1 + 1 + (rest > 0 ? 1 : 0);
} else {
steps += 1 + (rest > 0 ? 1 : 0);
}
}
}
return {
estSec: Math.round(totalSec),
estMin: Math.round(totalSec / 60),
steps,
warmupS,
cooldownS,
};
}
function serializeSingle(b, includeSerie) {
const out = {
esercizio: b.esercizio,
recupero_s: Number(b.recupero_s || 0),
};
if (includeSerie) out.serie = Number(b.serie || 1);
if (b.tipo_misura === "tempo") out.secondi = Number(b.secondi || 30);
else if (b.tipo_misura === "distanza") out.metri = Number(b.metri || 40);
else out.reps = Number(b.reps || 10);
if (b.richiede_peso && b.carico_kg !== "" && b.carico_kg !== null && b.carico_kg !== undefined) {
out.carico_kg = Number(b.carico_kg);
}
return out;
}
function serializeBlocks() {
return state.blocks.map((b) => {
if (b.tipo === "emom" || b.tipo === "amrap") {
return {
tipo: b.tipo,
minuti: Number(b.minuti || 10),
esercizi: (b.esercizi || []).map((e) => serializeSingle(e, false)),
};
}
if (b.tipo === "tabata") {
return {
tipo: "tabata",
rounds: Number(b.rounds || 8),
lavoro_s: Number(b.lavoro_s || 20),
recupero_s: Number(b.recupero_s || 10),
esercizi: (b.esercizi || []).map((e) => ({ esercizio: e.esercizio })),
};
}
if (b.tipo === "superset" && Array.isArray(b.esercizi)) {
return {
tipo: "superset",
serie: Number(b.serie || 3),
recupero_s: Number(b.recupero_s || 0),
esercizi: b.esercizi.map((e) => serializeSingle(e, false)),
};
}
return serializeSingle(b, true);
});
}
function defaultBlockFromExercise(ex) {
const preWeight = ex.richiede_peso && state.lastWeights && state.lastWeights[ex.id] != null ? state.lastWeights[ex.id] : "";
return {
esercizio: ex.id,
nome: ex.nome,
tipo_misura: ex.tipo_misura,
richiede_peso: Boolean(ex.richiede_peso),
serie: 3,
reps: ex.tipo_misura === "reps" ? 10 : null,
secondi: ex.tipo_misura === "tempo" ? 45 : null,
metri: ex.tipo_misura === "distanza" ? 40 : null,
recupero_s: 60,
carico_kg: preWeight,
};
}
function addTimedBlock(kind) {
const firstEx = state.byId.push_up || state.exercises[0];
const secondEx = state.byId.squat_corpo_libero || state.exercises[1] || firstEx;
if (!firstEx) return;
if (kind === "emom") {
state.blocks.push({ tipo: "emom", minuti: 10, esercizi: [defaultBlockFromExercise(firstEx)] });
} else if (kind === "tabata") {
state.blocks.push({ tipo: "tabata", rounds: 8, lavoro_s: 20, recupero_s: 10, esercizi: [defaultBlockFromExercise(firstEx)] });
} else if (kind === "amrap") {
state.blocks.push({ tipo: "amrap", minuti: 12, esercizi: [defaultBlockFromExercise(firstEx), defaultBlockFromExercise(secondEx)] });
}
state.statusMsg = "";
render();
}
function addExerciseById(exId) {
const ex = state.byId[exId];
if (!ex) return;
state.blocks.push(defaultBlockFromExercise(ex));
state.statusMsg = "";
render();
}
function moveBlock(idx, delta) {
const next = idx + delta;
if (next < 0 || next >= state.blocks.length) return;
const item = state.blocks.splice(idx, 1)[0];
state.blocks.splice(next, 0, item);
render();
}
function duplicateBlock(idx) {
if (idx < 0 || idx >= state.blocks.length) return;
const src = state.blocks[idx];
const copy =
src.tipo === "superset"
? Object.assign({}, src, { esercizi: (src.esercizi || []).map((e) => Object.assign({}, e)) })
: Object.assign({}, src);
state.blocks.splice(idx + 1, 0, copy);
render();
}
function mergeSuperset(idx) {
if (idx < 0 || idx + 1 >= state.blocks.length) return;
const a = state.blocks[idx];
const b = state.blocks[idx + 1];
if (a.tipo === "superset") {
if (b.tipo === "superset" || a.esercizi.length >= 4) return;
a.esercizi.push(Object.assign({}, b, { recupero_s: 0 }));
state.blocks.splice(idx + 1, 1);
} else if (b.tipo === "superset") {
if (b.esercizi.length >= 4) return;
b.esercizi.unshift(Object.assign({}, a, { recupero_s: 0 }));
state.blocks.splice(idx, 1);
} else {
state.blocks.splice(idx, 2, {
tipo: "superset",
serie: Number(a.serie || 3),
recupero_s: Number(a.recupero_s || 90),
esercizi: [Object.assign({}, a, { recupero_s: 0 }), Object.assign({}, b, { recupero_s: 0 })],
});
}
render();
}
function splitSuperset(idx) {
const b = state.blocks[idx];
if (!b || b.tipo !== "superset" || !Array.isArray(b.esercizi)) return;
const unpacked = b.esercizi.map((e) => Object.assign({}, e, { serie: b.serie, recupero_s: b.recupero_s || 60 }));
state.blocks.splice(idx, 1, ...unpacked);
render();
}
function removeBlock(idx) {
if (idx < 0 || idx >= state.blocks.length) return;
state.blocks.splice(idx, 1);
render();
}
function addSetToLast() {
if (!state.blocks.length) return;
const last = state.blocks[state.blocks.length - 1];
last.serie = Math.min(20, Number(last.serie || 1) + 1);
render();
}
function filteredExercises() {
const q = state.filterSearch.trim().toLowerCase();
return state.exercises.filter((ex) => {
if (state.filterCat && ex.categoria !== state.filterCat) return false;
if (state.filterEq && ex.attrezzo !== state.filterEq) return false;
if (state.filterPlace && (!Array.isArray(ex.luogo) || !ex.luogo.includes(state.filterPlace))) return false;
if (q) {
const hay = `${ex.nome} ${(ex.muscoli || []).join(" ")} ${ex.categoria} ${ex.attrezzo}`.toLowerCase();
if (!hay.includes(q)) return false;
}
return true;
});
}
async function loadAll(force) {
if (state.loaded && !force) {
render();
return;
}
if (!state.dateIso) state.dateIso = todayIso();
const root = document.getElementById("free-workout-builder-root");
if (!root) return;
root.innerHTML = `<div class="p-6 text-center text-sm text-slate-400">Caricamento libreria esercizi e template…</div>`;
try {
const [libRes, tplRes, histRes, stRes, prRes, shRes, chRes, repRes, spRes] = await Promise.all([
apiCall("list_exercise_library"),
apiCall("list_workout_templates"),
apiCall("list_free_workouts", { limit: 20 }),
apiCall("list_strength_tests"),
apiCall("list_progressions"),
apiCall("get_strength_history"),
apiCall("list_challenges"),
apiCall("get_activity_volume_report", { days: 30 }),
apiCall("list_specialty_catalog"),
]);
if (libRes && libRes.ok) {
state.exercises = Array.isArray(libRes.exercises) ? libRes.exercises : [];
state.mobilityModules = Array.isArray(libRes.mobility_modules) ? libRes.mobility_modules : [];
state.readinessStatus = libRes.readiness_status || null;
state.byId = {};
for (const e of state.exercises) state.byId[e.id] = e;
}
if (tplRes && tplRes.ok) {
state.templates = Array.isArray(tplRes.templates) ? tplRes.templates : [];
}
if (histRes && histRes.ok) {
state.history = Array.isArray(histRes.free_workouts) ? histRes.free_workouts : [];
}
if (stRes && stRes.ok) {
state.strengthTests = Array.isArray(stRes.tests) ? stRes.tests : [];
state.strengthResults = Array.isArray(stRes.results) ? stRes.results : [];
}
if (prRes && prRes.ok) {
state.progChains = Array.isArray(prRes.chains) ? prRes.chains : [];
state.progressions = Array.isArray(prRes.progressions) ? prRes.progressions : [];
}
if (shRes && shRes.ok) {
state.strengthHistory = Array.isArray(shRes.exercises) ? shRes.exercises : [];
state.lastWeights = shRes.last_weights && typeof shRes.last_weights === "object" ? shRes.last_weights : {};
}
if (chRes && chRes.ok) {
state.challengePresets = Array.isArray(chRes.presets) ? chRes.presets : [];
state.challenges = Array.isArray(chRes.challenges) ? chRes.challenges : [];
}
if (repRes && repRes.ok) {
state.volumeReport = repRes.report || null;
}
if (spRes && spRes.ok) {
state.specialtyCatalog = spRes;
}
state.loaded = true;
} catch (_err) {
state.statusMsg = "Impossibile caricare la libreria esercizi. Riprova tra poco.";
state.statusType = "error";
}
render();
}
async function saveTemplate(asNew) {
if (!state.blocks.length) {
state.statusMsg = "Aggiungi almeno un esercizio prima di salvare il template.";
state.statusType = "error";
render();
return;
}
const nameInput = document.getElementById("fw-template-name");
const name = (nameInput ? nameInput.value : state.title || "").trim();
if (!name) {
state.statusMsg = "Dai un nome al template (es. Push Day, Gambe Casa).";
state.statusType = "error";
render();
return;
}
state.busy = true;
render();
try {
const m = computeMetrics();
const res = await apiCall("save_workout_template", {
name,
template_id: asNew ? null : state.editingTemplateId,
blocks: serializeBlocks(),
warmup_s: m.warmupS,
cooldown_s: m.cooldownS,
warmup_module: state.warmupModule || null,
cooldown_module: state.cooldownModule || null,
target_minutes: state.targetMinutes,
});
if (res && res.ok) {
state.editingTemplateId = res.template.id;
state.title = res.template.name;
state.statusMsg = `Template "${res.template.name}" salvato.`;
state.statusType = "success";
toast(state.statusMsg, "success");
const tplRes = await apiCall("list_workout_templates");
if (tplRes && tplRes.ok) state.templates = tplRes.templates || [];
} else {
state.statusMsg = (res && res.message) || "Errore nel salvataggio del template.";
state.statusType = "error";
}
} catch (_err) {
state.statusMsg = "Errore di connessione durante il salvataggio.";
state.statusType = "error";
} finally {
state.busy = false;
render();
}
}
async function saveStrengthTest() {
const spec = state.strengthTests.find((t) => t.id === state.selectedTestId);
if (!spec) return;
state.busy = true;
state.testStatusMsg = "";
render();
try {
const payload = { test_id: spec.id, date: state.dateIso || todayIso() };
if (spec.id === "e1rm_submax") {
payload.exercise_id = state.testExerciseId;
payload.weight_kg = state.testWeightKg;
payload.reps = state.testReps;
} else {
payload.value = state.testValue;
}
const res = await apiCall("save_strength_test_result", payload);
if (res && res.ok) {
const r = res.result;
const prTag = r.is_pr ? " 🏆 Nuovo PR!" : "";
state.testStatusMsg = `Test registrato: ${r.value} ${r.unit}.${prTag} Prossimo ritest consigliato: ${r.next_retest_date}.`;
state.testStatusType = "success";
state.testValue = "";
toast(state.testStatusMsg, "success");
const stRes = await apiCall("list_strength_tests");
if (stRes && stRes.ok) state.strengthResults = stRes.results || [];
} else {
state.testStatusMsg = (res && res.message) || "Errore nel salvataggio del test.";
state.testStatusType = "error";
}
} catch (_err) {
state.testStatusMsg = "Errore di connessione durante il salvataggio del test.";
state.testStatusType = "error";
} finally {
state.busy = false;
render();
}
}
async function sendStrengthTestGarmin() {
const spec = state.strengthTests.find((t) => t.id === state.selectedTestId);
if (!spec) return;
state.busy = true;
render();
try {
const res = await apiCall("send_strength_test_to_garmin", {
test_id: spec.id,
exercise_id: spec.id === "e1rm_submax" ? state.testExerciseId : undefined,
date: state.dateIso || todayIso(),
});
if (res && res.ok) {
state.testStatusMsg = `Workout test "${res.workout_name}" accodato per Garmin (${res.date_iso}).`;
state.testStatusType = "success";
toast("Test inviato a Garmin!", "success");
} else {
state.testStatusMsg = (res && res.message) || "Invio test a Garmin non riuscito.";
state.testStatusType = "error";
}
} catch (_err) {
state.testStatusMsg = "Errore di connessione durante l'invio a Garmin.";
state.testStatusType = "error";
} finally {
state.busy = false;
render();
}
}
async function refreshProgressions() {
const prRes = await apiCall("list_progressions");
if (prRes && prRes.ok) {
state.progChains = Array.isArray(prRes.chains) ? prRes.chains : state.progChains;
state.progressions = Array.isArray(prRes.progressions) ? prRes.progressions : [];
}
}
async function createProgression() {
state.busy = true;
state.progStatusMsg = "";
render();
try {
const res = await apiCall("create_progression", {
chain_id: state.progChainId,
base_reps: Number(state.progBaseReps || 0),
target_reps: Number(state.progTargetReps || 10),
days_per_week: Number(state.progDaysPerWeek || 3),
mode: state.progMode || "standalone",
});
if (res && res.ok) {
state.progStatusMsg = `Progressione "${state.progChainId}" creata!`;
state.progStatusType = "success";
toast("Progressione creata!", "success");
await refreshProgressions();
} else {
state.progStatusMsg = (res && res.message) || "Errore creazione progressione.";
state.progStatusType = "error";
}
} catch (_err) {
state.progStatusMsg = "Errore di connessione.";
state.progStatusType = "error";
} finally {
state.busy = false;
render();
}
}
async function logProgressionFeedback(pid, feedback) {
state.busy = true;
render();
try {
const res = await apiCall("log_progression_session", {
progression_id: Number(pid),
feedback,
completed_all_sets: feedback !== "fallita",
date: state.dateIso || todayIso(),
});
if (res && res.ok) {
const dec = res.progression && res.progression.last_decision ? ` (${res.progression.last_decision})` : "";
state.progStatusMsg = `Seduta registrata${dec}.`;
state.progStatusType = "success";
toast("Seduta progressione registrata!", "success");
await refreshProgressions();
} else {
state.progStatusMsg = (res && res.message) || "Errore registrazione seduta.";
state.progStatusType = "error";
}
} catch (_err) {
state.progStatusMsg = "Errore di connessione.";
state.progStatusType = "error";
} finally {
state.busy = false;
render();
}
}
async function sendProgressionGarmin(pid) {
state.busy = true;
render();
try {
const res = await apiCall("send_progression_session_to_garmin", {
progression_id: Number(pid),
date: state.dateIso || todayIso(),
});
if (res && res.ok) {
state.progStatusMsg = `Seduta "${res.workout_name}" accodata per Garmin (${res.date_iso}).`;
state.progStatusType = "success";
toast("Seduta progressione inviata a Garmin!", "success");
await refreshProgressions();
} else {
state.progStatusMsg = (res && res.message) || "Invio a Garmin non riuscito.";
state.progStatusType = "error";
}
} catch (_err) {
state.progStatusMsg = "Errore di connessione.";
state.progStatusType = "error";
} finally {
state.busy = false;
render();
}
}
async function setProgressionMode(pid, mode) {
state.busy = true;
render();
try {
const res = await apiCall("set_progression_mode", { progression_id: Number(pid), mode });
if (res && res.ok) {
state.progStatusMsg = mode === "integrated"
? "Modalità aggiornata: inclusa nel piano normale di allenamento."
: "Modalità aggiornata: attività da sola (separata dal piano).";
state.progStatusType = "success";
toast(state.progStatusMsg, "success");
await refreshProgressions();
} else {
state.progStatusMsg = (res && res.message) || "Errore aggiornamento modalità.";
state.progStatusType = "error";
}
} finally {
state.busy = false;
render();
}
}
async function deleteProgression(pid) {
state.busy = true;
render();
try {
const res = await apiCall("delete_progression", { progression_id: Number(pid) });
if (res && res.ok) {
state.progStatusMsg = "Progressione eliminata.";
state.progStatusType = "info";
await refreshProgressions();
}
} finally {
state.busy = false;
render();
}
}
function loadTemplate(tid, asCopy) {
const tpl = state.templates.find((t) => Number(t.id) === Number(tid));
if (!tpl) return;
const p = tpl.payload || {};
const blocks = Array.isArray(p.blocks) ? p.blocks : [];
function hydrateSingle(b) {
const ex = state.byId[b.esercizio];
if (!ex) return null;
return {
esercizio: ex.id,
nome: ex.nome,
tipo_misura: ex.tipo_misura,
richiede_peso: Boolean(ex.richiede_peso),
serie: Number(b.serie || 3),
reps: b.reps != null ? Number(b.reps) : ex.tipo_misura === "reps" ? 10 : null,
secondi: b.secondi != null ? Number(b.secondi) : ex.tipo_misura === "tempo" ? 45 : null,
metri: b.metri != null ? Number(b.metri) : ex.tipo_misura === "distanza" ? 40 : null,
recupero_s: Number(b.recupero_s || 0),
carico_kg: b.carico_kg != null ? b.carico_kg : "",
};
}
state.blocks = blocks
.map((b) => {
if (b && b.tipo === "superset" && Array.isArray(b.esercizi)) {
const items = b.esercizi.map(hydrateSingle).filter(Boolean);
if (items.length < 2) return null;
return { tipo: "superset", serie: Number(b.serie || 3), recupero_s: Number(b.recupero_s || 90), esercizi: items };
}
return hydrateSingle(b);
})
.filter(Boolean);
state.warmupOn = Number(p.warmup_s != null ? p.warmup_s : 300) > 0;
state.cooldownOn = Number(p.cooldown_s != null ? p.cooldown_s : 300) > 0;
if (p.target_minutes) state.targetMinutes = Math.max(MIN_MINUTES, Number(p.target_minutes));
state.editingTemplateId = asCopy ? null : tpl.id;
state.title = asCopy ? `${tpl.name} (copia)` : tpl.name;
state.statusMsg = asCopy ? `Template "${tpl.name}" duplicato nell'editor.` : `Template "${tpl.name}" caricato.`;
state.statusType = "info";
render();
}
async function deleteTemplate(tid) {
state.busy = true;
render();
try {
const res = await apiCall("delete_workout_template", { template_id: tid });
if (res && res.ok) {
if (Number(state.editingTemplateId) === Number(tid)) state.editingTemplateId = null;
state.templates = state.templates.filter((t) => Number(t.id) !== Number(tid));
state.statusMsg = "Template eliminato.";
state.statusType = "info";
toast("Template eliminato.", "info");
} else {
state.statusMsg = (res && res.message) || "Errore eliminazione template.";
state.statusType = "error";
}
} catch (_err) {
state.statusMsg = "Errore di connessione durante l'eliminazione.";
state.statusType = "error";
} finally {
state.busy = false;
render();
}
}
async function sendToGarmin() {
const m = computeMetrics();
if (!state.blocks.length || m.estSec < MIN_MINUTES * 60 || m.steps > MAX_STEPS) return;
state.busy = true;
state.statusMsg = "";
render();
try {
const res = await apiCall("send_free_workout_to_garmin", {
date: state.dateIso || todayIso(),
title: (state.title || "Allenamento libero").trim(),
blocks: serializeBlocks(),
warmup_s: m.warmupS,
cooldown_s: m.cooldownS,
warmup_module: state.warmupModule || null,
cooldown_module: state.cooldownModule || null,
auto_adapt_readiness: Boolean(state.autoAdaptReadiness),
template_id: state.editingTemplateId,
});
if (res && res.ok) {
state.statusMsg = `Seduta "${res.workout_name}" accodata per Garmin (${res.est_min} min, ${res.garmin_steps}/${MAX_STEPS} step). Riceverai conferma su Telegram.`;
state.statusType = "success";
toast("Seduta libera inviata a Garmin!", "success");
const [histRes, shRes] = await Promise.all([
apiCall("list_free_workouts", { limit: 20 }),
apiCall("get_strength_history"),
]);
if (histRes && histRes.ok) state.history = histRes.free_workouts || [];
if (shRes && shRes.ok) {
state.strengthHistory = shRes.exercises || [];
state.lastWeights = shRes.last_weights || {};
}
} else {
state.statusMsg = (res && res.message) || "Invio a Garmin non riuscito.";
state.statusType = "error";
}
} catch (_err) {
state.statusMsg = "Errore di connessione durante l'invio a Garmin.";
state.statusType = "error";
} finally {
state.busy = false;
render();
}
}
async function createChallenge(presetId) {
state.busy = true;
render();
try {
const res = await apiCall("create_challenge", { preset_id: presetId });
state.challengeStatusMsg = res && res.ok ? `Sfida "${res.challenge.title}" avviata!` : ((res && res.message) || "Errore avvio sfida.");
const chRes = await apiCall("list_challenges");
if (chRes && chRes.ok) state.challenges = chRes.challenges || [];
} finally {
state.busy = false;
render();
}
}
async function logChallengeInc(cid, inc) {
state.busy = true;
render();
try {
const res = await apiCall("log_challenge_progress", { challenge_id: Number(cid), increment: Number(inc) });
state.challengeStatusMsg = res && res.ok ? `Progresso registrato: ${res.challenge.today_amount}/${res.challenge.daily_target}.` : ((res && res.message) || "Errore.");
const chRes = await apiCall("list_challenges");
if (chRes && chRes.ok) state.challenges = chRes.challenges || [];
} finally {
state.busy = false;
render();
}
}
async function sendSpecialtyQuick(actionName, body) {
state.busy = true;
render();
try {
const res = await apiCall(actionName, Object.assign({ date: state.dateIso || todayIso() }, body || {}));
state.specialtyStatusMsg = res && res.ok ? `✅ "${res.workout_name}" accodato per Garmin (${res.date_iso}).` : `⚠️ ${(res && res.message) || "Invio non riuscito."}`;
} finally {
state.busy = false;
render();
}
}
function render() {
const root = document.getElementById("free-workout-builder-root");
if (!root) return;
const m = computeMetrics();
const belowMin = m.estSec < MIN_MINUTES * 60;
const belowTarget = !belowMin && m.estMin < state.targetMinutes;
const overSteps = m.steps > MAX_STEPS;
const canSend = !state.busy && state.blocks.length > 0 && !belowMin && !overSteps;
const exList = filteredExercises();
const statusBox = state.statusMsg
? `<div id="fw-status-banner" role="status" class="rounded-xl px-4 py-3 text-xs font-medium border ${
state.statusType === "success"
? "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
: state.statusType === "error"
? "bg-rose-950/60 border-rose-500/40 text-rose-200"
: "bg-slate-800/80 border-slate-600/50 text-slate-200"
}">${esc(state.statusMsg)}</div>`
: "";
const durationBanner = belowMin
? `<div id="fw-min-duration-warning" class="rounded-xl px-3.5 py-2.5 text-xs bg-amber-950/50 border border-amber-500/40 text-amber-200 flex flex-wrap items-center justify-between gap-2">
<span>⏱️ Durata stimata <strong>${m.estMin} min</strong>: raggiungi almeno <strong>${MIN_MINUTES} min</strong> per abilitare l'invio a Garmin.</span>
${state.blocks.length ? `<button type="button" data-fw-action="add-set-last" class="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-100 font-semibold">+1 serie</button>` : ""}
</div>`
: belowTarget
? `<div id="fw-target-duration-hint" class="rounded-xl px-3.5 py-2.5 text-xs bg-sky-950/40 border border-sky-500/30 text-sky-200 flex flex-wrap items-center justify-between gap-2">
<span>💡 Sotto la durata scelta (${m.estMin}/${state.targetMinutes} min): puoi inviare comunque oppure allungare la seduta.</span>
<div class="flex gap-2">
<button type="button" data-fw-action="add-set-last" class="px-2.5 py-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-100 font-semibold">+1 serie</button>
<button type="button" data-fw-action="focus-library" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100 font-semibold">Aggiungi esercizio</button>
</div>
</div>`
: "";
const stepsWarning = overSteps
? `<div id="fw-steps-warning" class="rounded-xl px-3.5 py-2.5 text-xs bg-rose-950/60 border border-rose-500/50 text-rose-200">
⚠️ Limite orologio Garmin superato: <strong>${m.steps}/${MAX_STEPS} step</strong>. Rimuovi qualche esercizio prima di inviare.
</div>`
: "";
const readinessBanner =
state.readinessStatus && state.readinessStatus.level && state.readinessStatus.level !== "ok"
? `<div id="fw-readiness-banner" class="rounded-xl px-3.5 py-2.5 text-xs bg-amber-950/50 border border-amber-500/40 text-amber-200 flex flex-wrap items-center justify-between gap-2">
<span>🔋 ${esc(state.readinessStatus.advice)}</span>
<label class="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-100">
<input id="fw-auto-readiness-cb" type="checkbox" ${state.autoAdaptReadiness ? "checked" : ""} class="accent-amber-400">
<span>Alleggerisci su Garmin</span>
</label>
</div>`
: "";
const blocksHtml = state.blocks.length
? state.blocks
.map((b, idx) => {
const canMergeNext =
idx + 1 < state.blocks.length &&
!(b.tipo === "superset" && (b.esercizi.length >= 4 || state.blocks[idx + 1].tipo === "superset"));
const restPills = REST_PRESETS.map(
(sec) =>
`<button type="button" data-fw-action="set-rest" data-fw-idx="${idx}" data-fw-val="${sec}" class="px-2 py-0.5 rounded text-[11px] font-mono border ${
Number(b.recupero_s) === sec
? "bg-amber-500/25 border-amber-400 text-amber-200"
: "bg-slate-900 border-slate-700 text-slate-400 hover:text-white"
}">${sec}s</button>`
).join("");
if (b.tipo === "emom" || b.tipo === "tabata" || b.tipo === "amrap") {
const titleMap = { emom: "⏱️ EMOM", tabata: "🔥 Tabata", amrap: "🔁 AMRAP" };
const exNames = (b.esercizi || []).map((e) => esc(e.nome || e.esercizio)).join(" + ");
const cfgFields =
b.tipo === "tabata"
? `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Round
<input type="number" min="4" max="16" value="${esc(b.rounds)}" data-fw-block="${idx}" data-fw-field="rounds" class="w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Lavoro (s)
<input type="number" min="10" max="60" value="${esc(b.lavoro_s)}" data-fw-block="${idx}" data-fw-field="lavoro_s" class="w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Recupero (s)
<input type="number" min="5" max="60" value="${esc(b.recupero_s)}" data-fw-block="${idx}" data-fw-field="recupero_s" class="w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`
: `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Durata (minuti)
<input type="number" min="4" max="${b.tipo === "amrap" ? 40 : 30}" value="${esc(b.minuti)}" data-fw-block="${idx}" data-fw-field="minuti" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`;
return `<div class="rounded-xl border border-emerald-500/40 bg-emerald-950/20 p-3.5 space-y-2.5" data-fw-block-card="${idx}" data-fw-timed="${esc(b.tipo)}">
<div class="flex items-center justify-between gap-2">
<span class="text-sm font-semibold text-emerald-200">${idx + 1}. ${titleMap[b.tipo]} — ${exNames}</span>
<div class="flex items-center gap-1">
<button type="button" data-fw-action="move-up" data-fw-idx="${idx}" ${idx === 0 ? "disabled" : ""} class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↑</button>
<button type="button" data-fw-action="move-down" data-fw-idx="${idx}" ${idx === state.blocks.length - 1 ? "disabled" : ""} class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↓</button>
<button type="button" data-fw-action="del-block" data-fw-idx="${idx}" class="px-2 py-1 text-xs rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">✕</button>
</div>
</div>
<div class="flex flex-wrap items-end gap-3">${cfgFields}</div>
</div>`;
}
if (b.tipo === "superset" && Array.isArray(b.esercizi)) {
const subHtml = b.esercizi
.map((e, sidx) => {
const mKey = e.tipo_misura === "tempo" ? "secondi" : e.tipo_misura === "distanza" ? "metri" : "reps";
const mLbl = e.tipo_misura === "tempo" ? "Secondi" : e.tipo_misura === "distanza" ? "Metri" : "Rip";
const wInp = e.richiede_peso
? `<label class="text-[11px] text-slate-400 flex items-center gap-1">kg
<input type="number" min="0" max="500" step="0.5" placeholder="opz." value="${esc(e.carico_kg)}" data-fw-block="${idx}" data-fw-sub="${sidx}" data-fw-field="carico_kg" class="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-xs text-white font-mono">
</label>`
: "";
return `<div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-slate-950/70 border border-indigo-500/20">
<span class="text-xs font-semibold text-indigo-100">${String.fromCharCode(65 + sidx)}. ${esc(e.nome)}</span>
<div class="flex flex-wrap items-center gap-2">
<label class="text-[11px] text-slate-400 flex items-center gap-1">${mLbl}
<input type="number" min="1" max="5000" value="${esc(e[mKey])}" data-fw-block="${idx}" data-fw-sub="${sidx}" data-fw-field="${mKey}" class="w-16 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-xs text-white font-mono">
</label>
${wInp}
</div>
</div>`;
})
.join("");
return `<div class="rounded-xl border border-indigo-500/40 bg-indigo-950/20 p-3.5 space-y-2.5" data-fw-block-card="${idx}" data-fw-superset="1">
<div class="flex items-center justify-between gap-2">
<span class="text-sm font-semibold text-indigo-200">${idx + 1}. 🔗 Superset (${b.esercizi.length} esercizi)</span>
<div class="flex items-center gap-1">
${canMergeNext ? `<button type="button" data-fw-action="merge-superset" data-fw-idx="${idx}" title="Aggiungi il prossimo esercizio al superset" class="px-2 py-1 text-xs rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200">+🔗</button>` : ""}
<button type="button" data-fw-action="split-superset" data-fw-idx="${idx}" title="Sciogli superset" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-200">Sciogli</button>
<button type="button" data-fw-action="move-up" data-fw-idx="${idx}" ${idx === 0 ? "disabled" : ""} aria-label="Sposta su" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↑</button>
<button type="button" data-fw-action="move-down" data-fw-idx="${idx}" ${idx === state.blocks.length - 1 ? "disabled" : ""} aria-label="Sposta giù" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↓</button>
<button type="button" data-fw-action="del-block" data-fw-idx="${idx}" aria-label="Rimuovi superset" class="px-2 py-1 text-xs rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">✕</button>
</div>
</div>
<div class="space-y-1.5">${subHtml}</div>
<div class="flex flex-wrap items-end gap-3">
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Giri (serie)
<input type="number" min="1" max="20" value="${esc(b.serie)}" data-fw-block="${idx}" data-fw-field="serie" class="w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Recupero fine giro (s)
<input type="number" min="0" max="600" value="${esc(b.recupero_s)}" data-fw-block="${idx}" data-fw-field="recupero_s" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
</div>
<div class="flex flex-wrap items-center gap-1.5">${restPills}</div>
</div>`;
}
const measureField =
b.tipo_misura === "tempo"
? `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Secondi
<input type="number" min="5" max="1800" value="${esc(b.secondi)}" data-fw-block="${idx}" data-fw-field="secondi" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`
: b.tipo_misura === "distanza"
? `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Metri
<input type="number" min="10" max="5000" value="${esc(b.metri)}" data-fw-block="${idx}" data-fw-field="metri" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`
: `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Ripetizioni
<input type="number" min="1" max="200" value="${esc(b.reps)}" data-fw-block="${idx}" data-fw-field="reps" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`;
const weightField = b.richiede_peso
? `<label class="text-[11px] text-slate-400 flex flex-col gap-1">Carico (kg)
<input type="number" min="0" max="500" step="0.5" placeholder="opz." value="${esc(b.carico_kg)}" data-fw-block="${idx}" data-fw-field="carico_kg" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>`
: "";
return `<div class="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-2.5" data-fw-block-card="${idx}">
<div class="flex items-center justify-between gap-2">
<span class="text-sm font-semibold text-white">${idx + 1}. ${esc(b.nome)}</span>
<div class="flex items-center gap-1">
${canMergeNext ? `<button type="button" data-fw-action="merge-superset" data-fw-idx="${idx}" title="Unisci con il prossimo in superset" class="px-2 py-1 text-xs rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200">🔗</button>` : ""}
<button type="button" data-fw-action="move-up" data-fw-idx="${idx}" ${idx === 0 ? "disabled" : ""} aria-label="Sposta su" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↑</button>
<button type="button" data-fw-action="move-down" data-fw-idx="${idx}" ${idx === state.blocks.length - 1 ? "disabled" : ""} aria-label="Sposta giù" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-30">↓</button>
<button type="button" data-fw-action="dup-block" data-fw-idx="${idx}" aria-label="Duplica esercizio" class="px-2 py-1 text-xs rounded bg-slate-800 hover:bg-slate-700 text-slate-300">⧉</button>
<button type="button" data-fw-action="del-block" data-fw-idx="${idx}" aria-label="Rimuovi esercizio" class="px-2 py-1 text-xs rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">✕</button>
</div>
</div>
<div class="flex flex-wrap items-end gap-3">
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Serie
<input type="number" min="1" max="20" value="${esc(b.serie)}" data-fw-block="${idx}" data-fw-field="serie" class="w-16 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
${measureField}
<label class="text-[11px] text-slate-400 flex flex-col gap-1">Recupero (s)
<input type="number" min="0" max="600" value="${esc(b.recupero_s)}" data-fw-block="${idx}" data-fw-field="recupero_s" class="w-20 bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white font-mono">
</label>
${weightField}
</div>
<div class="flex flex-wrap items-center gap-1.5">${restPills}</div>
</div>`;
})
.join("")
: `<div class="rounded-xl border border-dashed border-slate-700 p-5 text-center text-xs text-slate-400">
Nessun esercizio ancora aggiunto. Scegli dalla libreria qui sotto per comporre la seduta.
</div>`;
const libHtml = exList.length
? exList
.map(
(ex) => `<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900/60 border border-slate-800 hover:border-slate-700">
<div class="min-w-0">
<div class="text-xs font-semibold text-white truncate">${esc(ex.nome)}</div>
<div class="text-[11px] text-slate-400 truncate">${esc(CAT_LABELS[ex.categoria] || ex.categoria)} · ${esc(EQ_LABELS[ex.attrezzo] || ex.attrezzo)} · ${esc(ex.tipo_misura)}</div>
</div>
<button type="button" data-fw-action="add-ex" data-fw-ex-id="${esc(ex.id)}" class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40">+ Aggiungi</button>
</div>`
)
.join("")
: `<div class="text-xs text-slate-400 py-3 text-center">Nessun esercizio trovato con i filtri attuali.</div>`;
const tplHtml = state.templates.length
? state.templates
.map(
(t) => `<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-900/60 border border-slate-800" data-fw-template-row="${t.id}">
<div>
<div class="text-xs font-semibold text-white flex items-center gap-1.5">${esc(t.name)}${t.source === "coach" ? `<span class="px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-200 text-[10px] font-bold">Dal Coach</span>` : ""}</div>
<div class="text-[11px] text-slate-400">${(t.payload && t.payload.blocks ? t.payload.blocks.length : 0)} esercizi · ~${esc((t.payload && t.payload.est_min) || 0)} min</div>
</div>
<div class="flex items-center gap-1.5">
<button type="button" data-fw-action="load-tpl" data-fw-tid="${t.id}" class="px-2.5 py-1 text-xs rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100">Carica</button>
<button type="button" data-fw-action="dup-tpl" data-fw-tid="${t.id}" class="px-2.5 py-1 text-xs rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300">Duplica</button>
<button type="button" data-fw-action="del-tpl" data-fw-tid="${t.id}" class="px-2.5 py-1 text-xs rounded-lg bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">Elimina</button>
</div>
</div>`
)
.join("")
: `<div class="text-xs text-slate-400">Nessun template salvato. Componi una seduta e premi "Salva template".</div>`;
const histHtml = state.history.length
? state.history
.map(
(h) => `<div class="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-900/50 border border-slate-800 text-xs">
<div class="min-w-0">
<span class="font-mono text-slate-400 mr-2">${esc(h.date_iso)}</span>
<span class="font-semibold text-white">${esc(h.title)}</span>
<span class="text-slate-400 ml-1">(${(h.blocks || []).length} esercizi · ${esc(h.est_min)} min)</span>
</div>
<span class="px-2 py-0.5 rounded text-[11px] font-mono ${
h.status === "sent"
? "bg-emerald-500/20 text-emerald-300"
: h.status === "failed"
? "bg-rose-500/20 text-rose-300"
: "bg-amber-500/20 text-amber-300"
}">${esc(h.status)}</span>
</div>`
)
.join("")
: `<div class="text-xs text-slate-400">Nessuna seduta libera inviata finora.</div>`;
root.innerHTML = `
<div class="space-y-5">
<div class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-4">
<div class="flex flex-wrap items-start justify-between gap-3">
<div>
<h2 class="text-lg font-bold text-white flex items-center gap-2"><span>🧱</span> Allenamento libero</h2>
<p class="text-xs text-slate-400 mt-0.5">Componi la tua seduta e inviala su Garmin senza modificare il piano periodizzato. Il tuo coach può vedere in sola lettura le sedute libere inviate.</p>
</div>
<div class="flex items-center gap-2 text-xs font-mono">
<span id="fw-est-min-badge" class="px-2.5 py-1 rounded-lg border ${belowMin ? "bg-amber-950/60 border-amber-500/50 text-amber-200" : "bg-emerald-950/50 border-emerald-500/40 text-emerald-200"}">⏱️ ${m.estMin} min</span>
<span id="fw-steps-badge" class="px-2.5 py-1 rounded-lg border ${overSteps ? "bg-rose-950/60 border-rose-500/60 text-rose-200" : "bg-slate-800 border-slate-700 text-slate-200"}">⌚ ${m.steps}/${MAX_STEPS} step</span>
</div>
</div>
<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
<label class="text-xs text-slate-300 flex flex-col gap-1">Nome seduta / template
<input id="fw-template-name" type="text" maxlength="60" value="${esc(state.title)}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white">
</label>
<label class="text-xs text-slate-300 flex flex-col gap-1">Data invio Garmin
<input id="fw-date-input" type="date" value="${esc(state.dateIso || todayIso())}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono">
</label>
<div class="text-xs text-slate-300 flex flex-col gap-1">
<span>Durata desiderata (min ${MIN_MINUTES}m)</span>
<div class="flex gap-1.5">
${DURATION_PRESETS.map(
(d) =>
`<button type="button" data-fw-action="set-target-min" data-fw-val="${d}" class="flex-1 py-2 rounded-xl text-xs font-mono border ${
state.targetMinutes === d
? "bg-amber-500/25 border-amber-400 text-amber-200 font-bold"
: "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"
}">${d}m</button>`
).join("")}
</div>
</div>
</div>
<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-300">
<label class="flex flex-col gap-1">Riscaldamento / Prehab (3.4)
<select id="fw-warmup-mod" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
<option value="">Standard 5 min</option>
${state.mobilityModules.map((mm) => `<option value="${esc(mm.id)}" ${state.warmupModule === mm.id ? "selected" : ""}>${mm.recommended ? "💡 " : ""}${esc(mm.nome)}</option>`).join("")}
</select>
</label>
<label class="flex flex-col gap-1">Defaticamento / Mobilità (3.4)
<select id="fw-cooldown-mod" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
<option value="">Standard 5 min</option>
${state.mobilityModules.map((mm) => `<option value="${esc(mm.id)}" ${state.cooldownModule === mm.id ? "selected" : ""}>${mm.recommended ? "💡 " : ""}${esc(mm.nome)}</option>`).join("")}
</select>
</label>
</div>
<div class="flex flex-wrap items-center gap-4 text-xs text-slate-300">
<label class="inline-flex items-center gap-2 cursor-pointer">
<input id="fw-warmup-cb" type="checkbox" ${state.warmupOn ? "checked" : ""} class="accent-amber-400">
<span>Riscaldamento attivo</span>
</label>
<label class="inline-flex items-center gap-2 cursor-pointer">
<input id="fw-cooldown-cb" type="checkbox" ${state.cooldownOn ? "checked" : ""} class="accent-amber-400">
<span>Defaticamento attivo</span>
</label>
<div class="flex flex-wrap items-center gap-1.5 ml-auto">
<span class="text-slate-400">Blocco a tempo:</span>
<button type="button" data-fw-action="add-timed" data-fw-kind="emom" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-semibold">+ EMOM</button>
<button type="button" data-fw-action="add-timed" data-fw-kind="tabata" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-semibold">+ Tabata</button>
<button type="button" data-fw-action="add-timed" data-fw-kind="amrap" class="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-emerald-200 font-semibold">+ AMRAP</button>
</div>
</div>
${statusBox}
${readinessBanner}
${durationBanner}
${stepsWarning}
<div class="space-y-2.5" id="fw-blocks-list">${blocksHtml}</div>
<div class="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800">
<button type="button" id="fw-btn-send-garmin" data-fw-action="send-garmin" ${canSend ? "" : "disabled"} class="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40 disabled:cursor-not-allowed transition">⌚ Invia a Garmin</button>
<button type="button" id="fw-btn-save-tpl" data-fw-action="save-tpl" ${state.busy ? "disabled" : ""} class="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 border border-amber-400/40 disabled:opacity-40 transition">💾 ${state.editingTemplateId ? "Aggiorna template" : "Salva template"}</button>
${state.editingTemplateId ? `<button type="button" id="fw-btn-save-tpl-new" data-fw-action="save-tpl-new" class="min-h-[44px] px-3 py-2 rounded-xl text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200">Salva come nuovo</button>` : ""}
</div>
</div>
<div class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3" id="fw-library-card">
<div class="flex flex-wrap items-center justify-between gap-2">
<h3 class="text-sm font-bold text-white">📚 Libreria esercizi (${exList.length})</h3>
<span class="text-[11px] text-slate-400">Filtrata su attrezzatura e infortuni del tuo profilo</span>
</div>
<div class="grid grid-cols-1 sm:grid-cols-4 gap-2">
<input id="fw-lib-search" type="search" placeholder="Cerca esercizio o muscolo…" value="${esc(state.filterSearch)}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white">
<select id="fw-lib-cat" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
<option value="">Tutte le categorie</option>
${Object.entries(CAT_LABELS).map(([k, v]) => `<option value="${k}" ${state.filterCat === k ? "selected" : ""}>${v}</option>`).join("")}
</select>
<select id="fw-lib-eq" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
<option value="">Tutti gli attrezzi</option>
${Object.entries(EQ_LABELS).map(([k, v]) => `<option value="${k}" ${state.filterEq === k ? "selected" : ""}>${v}</option>`).join("")}
</select>
<select id="fw-lib-place" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
<option value="">Tutti i luoghi</option>
${Object.entries(PLACE_LABELS).map(([k, v]) => `<option value="${k}" ${state.filterPlace === k ? "selected" : ""}>${v}</option>`).join("")}
</select>
</div>
<div class="max-h-72 overflow-y-auto space-y-1.5 pr-1" id="fw-library-list">${libHtml}</div>
</div>
<div class="grid grid-cols-1 md:grid-cols-2 gap-4">
<div class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
<h3 class="text-sm font-bold text-white">📁 I tuoi template (${state.templates.length})</h3>
<div class="space-y-2" id="fw-templates-list">${tplHtml}</div>
</div>
<div class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-2.5">
<h3 class="text-sm font-bold text-white">🕒 Ultime sedute libere</h3>
<div class="space-y-2" id="fw-history-list">${histHtml}</div>
</div>
</div>
${renderStrengthTestsCard()}
${renderProgressionsCard()}
${renderStrengthHistoryCard()}
${renderChallengesCard()}
${renderSpecialtyWorkoutsCard()}
${renderVolumeReportCard()}
</div>
`;
bindEvents(root);
}
function renderChallengesCard() {
if (!state.challengePresets.length && !state.challenges.length) return "";
const presetsHtml = state.challengePresets
.map(
(p) => `<button type="button" data-fw-action="start-challenge" data-fw-preset="${esc(p.preset_id)}" ${state.busy ? "disabled" : ""} class="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">+ ${esc(p.title)}</button>`
)
.join("");
const activeHtml = state.challenges.length
? state.challenges
.map(function (ch) {
return `<div class="rounded-xl border border-slate-800 bg-slate-950/70 p-3 space-y-2" data-challenge-card="${ch.id}">
<div class="flex flex-wrap items-center justify-between gap-2">
<div class="text-xs font-bold text-white">${esc(ch.title)} · Oggi: <span class="font-mono text-emerald-300">${esc(ch.today_amount)}/${esc(ch.daily_target)}</span> (cap ${esc(ch.daily_cap)})</div>
<span class="text-xs font-mono text-amber-300">🔥 Streak: ${esc(ch.current_streak)} gg</span>
</div>
${
ch.suspended
? `<div class="text-xs text-amber-300">⚠️ ${esc(ch.suspend_reason)}</div>`
: ch.is_rest_day_today
? `<div class="text-xs text-sky-300">🧘 Oggi giorno di pausa obbligatorio per recupero tendineo.</div>`
: `<div class="flex flex-wrap gap-1.5">
${[5, 10, 25].map((inc) => `<button type="button" data-fw-action="log-challenge" data-fw-cid="${ch.id}" data-fw-inc="${inc}" class="px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/40">+${inc}</button>`).join("")}
</div>`
}
</div>`;
})
.join("")
: `<div class="text-xs text-slate-400">Nessuna sfida attiva. Avviane una con i pulsanti qui sopra (con cap giornaliero e pausa obbligatoria).</div>`;
return `<div id="challenges-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
<h3 class="text-base font-bold text-white">🔥 Sfide &amp; Streak mensili</h3>
<div class="flex flex-wrap gap-1.5">${presetsHtml}</div>
${state.challengeStatusMsg ? `<div id="ch-status-banner" class="text-xs text-emerald-200 bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-3 py-2">${esc(state.challengeStatusMsg)}</div>` : ""}
<div class="space-y-2">${activeHtml}</div>
</div>`;
}
function renderSpecialtyWorkoutsCard() {
if (!state.specialtyCatalog) return "";
const stations = Array.isArray(state.specialtyCatalog.hyrox_stations) ? state.specialtyCatalog.hyrox_stations : [];
const stBtns = stations
.map((s) => `<button type="button" data-fw-action="send-hyrox-station" data-fw-sid="${esc(s.id)}" ${state.busy ? "disabled" : ""} class="px-2.5 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-amber-500/30 text-amber-200">🏁 ${esc(s.nome.split("(")[0].trim())}</button>`)
.join("");
return `<div id="specialty-workouts-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
<div>
<h3 class="text-base font-bold text-white">⚡ Sedute speciali &amp; Stazioni HYROX → Garmin</h3>
<p class="text-xs text-slate-400 mt-0.5">Invio 1-click su Garmin: stazioni HYROX singole, cardio a basso impatto, corsa/camminata (C25K/10K), corsa tecnica e pliometria (solo a VAS = 0).</p>
</div>
${state.specialtyStatusMsg ? `<div id="sp-status-banner" class="text-xs text-slate-200 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2">${esc(state.specialtyStatusMsg)}</div>` : ""}
<div class="space-y-1.5">
<div class="text-[11px] font-semibold text-slate-400 uppercase">Stazioni HYROX singole (3.7)</div>
<div class="flex flex-wrap gap-1.5">${stBtns}</div>
</div>
<div class="flex flex-wrap gap-1.5 pt-2 border-t border-slate-800">
<button type="button" data-fw-action="send-specialty" data-fw-sp-kind="run_walk" data-fw-sp-arg="c25k" class="px-3 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">🏃 C25K Sett. 1</button>
<button type="button" data-fw-action="send-specialty" data-fw-sp-kind="non_run_cardio" data-fw-sp-arg="bici" class="px-3 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">🚴 Bici Z2 40'</button>
<button type="button" data-fw-action="send-specialty" data-fw-sp-kind="non_run_cardio" data-fw-sp-arg="vogatore" class="px-3 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">🚣 Vogatore Z2 40'</button>
<button type="button" data-fw-action="send-specialty" data-fw-sp-kind="running_drills" data-fw-sp-arg="andature" class="px-3 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">👟 Corsa tecnica (Andature)</button>
<button type="button" data-fw-action="send-specialty" data-fw-sp-kind="plyometrics" data-fw-sp-arg="1" class="px-3 py-1.5 rounded-lg text-xs bg-slate-950 hover:bg-slate-800 border border-slate-700 text-slate-200">🦘 Pliometria L1 (VAS=0)</button>
</div>
</div>`;
}
function renderVolumeReportCard() {
if (!state.volumeReport) return "";
const tot = state.volumeReport.totals || {};
const muscles = Array.isArray(state.volumeReport.muscle_volume) ? state.volumeReport.muscle_volume.slice(0, 8) : [];
const mHtml = muscles.length
? muscles.map((m) => `<span class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-200">${esc(m.muscle)}: <strong>${esc(m.sets)} serie</strong>${m.tonnage_kg ? ` (${esc(m.tonnage_kg)} kg)` : ""}</span>`).join("")
: `<span class="text-xs text-slate-400">Nessun volume forza registrato negli ultimi 30 giorni.</span>`;
return `<div id="volume-report-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
<h3 class="text-base font-bold text-white">📊 Report attività &amp; volume (ultimi ${esc(state.volumeReport.days || 30)} gg)</h3>
<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
<div class="rounded-xl bg-slate-950 border border-slate-800 p-2.5"><div class="text-slate-400">Sedute</div><div class="text-base font-bold text-white">${esc(tot.sessions || 0)}</div></div>
<div class="rounded-xl bg-slate-950 border border-slate-800 p-2.5"><div class="text-slate-400">Distanza</div><div class="text-base font-bold text-emerald-300">${esc(tot.distance_km || 0)} km</div></div>
<div class="rounded-xl bg-slate-950 border border-slate-800 p-2.5"><div class="text-slate-400">Dislivello</div><div class="text-base font-bold text-amber-300">+${esc(tot.elevation_m || 0)} m</div></div>
<div class="rounded-xl bg-slate-950 border border-slate-800 p-2.5"><div class="text-slate-400">Tempo</div><div class="text-base font-bold text-sky-300">${esc(tot.duration_min || 0)} min</div></div>
</div>
<div class="flex flex-wrap gap-1.5">${mHtml}</div>
</div>`;
}
function renderStrengthHistoryCard() {
const rowsHtml = state.strengthHistory.length
? state.strengthHistory
.slice(0, 12)
.map(
(ex) => `<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-950/70 border border-slate-800 text-xs">
<div class="min-w-0">
<div class="font-semibold text-white">${esc(ex.nome)}</div>
<div class="text-[11px] text-slate-400">Ultimo: <span class="font-mono text-slate-200">${esc(ex.last_weight_kg)} kg</span> (${esc(ex.last_date_iso)}) · Vol. 7gg: <span class="font-mono text-slate-200">${esc(ex.weekly_volume_kg)} kg</span></div>
</div>
<div class="flex items-center gap-2 font-mono">
<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-bold">🏆 PR ${esc(ex.max_weight_kg)} kg</span>
${ex.best_1rm_kg ? `<span class="px-2 py-0.5 rounded bg-slate-800 text-emerald-300">1RM ~${esc(ex.best_1rm_kg)} kg</span>` : ""}
</div>
</div>`
)
.join("")
: `<div class="text-xs text-slate-400">Nessun carico registrato ancora. Quando invii una seduta libera con pesi o un test 1RM, qui compaiono PR, 1RM stimato e precompilazione automatica.</div>`;
return `<div id="strength-history-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3">
<div>
<h3 class="text-base font-bold text-white flex items-center gap-2"><span>📊</span> Storico carichi &amp; PR</h3>
<p class="text-xs text-slate-400 mt-0.5">Max peso, 1RM stimato (Epley) e volume settimanale per esercizio. Il costruttore precompila automaticamente l'ultimo carico usato.</p>
</div>
<div class="space-y-2" id="strength-history-list">${rowsHtml}</div>
</div>`;
}
function renderProgressionsCard() {
const chainLabels = { trazioni: "Trazioni", push_up: "Push-up", dip: "Dip", addominali: "Addominali" };
const chainPills = (state.progChains.length ? state.progChains : [{ chain_id: "trazioni" }, { chain_id: "push_up" }, { chain_id: "dip" }, { chain_id: "addominali" }])
.map(
(c) => `<button type="button" data-fw-action="select-prog-chain" data-fw-chain="${esc(c.chain_id)}" class="px-3 py-1.5 rounded-xl text-xs font-semibold border ${
state.progChainId === c.chain_id
? "bg-indigo-500/25 border-indigo-400 text-indigo-100"
: "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"
}">${esc(chainLabels[c.chain_id] || c.chain_id)}</button>`
)
.join("");
const statusBanner = state.progStatusMsg
? `<div id="prog-status-banner" role="status" class="rounded-xl px-3.5 py-2.5 text-xs border ${
state.progStatusType === "success"
? "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
: state.progStatusType === "error"
? "bg-rose-950/60 border-rose-500/40 text-rose-200"
: "bg-slate-800/80 border-slate-700 text-slate-200"
}">${esc(state.progStatusMsg)}</div>`
: "";
const activeHtml = state.progressions.length
? state.progressions
.map((p) => {
const ns = p.next_session || {};
const paused = ns.status === "paused_for_pain";
return `<div class="rounded-xl border border-slate-800 bg-slate-950/70 p-3.5 space-y-2.5" data-prog-card="${p.id}">
<div class="flex flex-wrap items-center justify-between gap-2">
<div>
<div class="text-sm font-bold text-white">${esc(chainLabels[p.chain_id] || p.chain_id)} · Base ${esc(p.base_reps)} → Target ${esc(p.target_reps)}</div>
<div class="text-[11px] text-slate-400">Settimana ${esc(p.week_index)} · Sedute completate: ${esc(p.sessions_done)} · Gradino ${esc(p.step_level + 1)}/${esc(p.chain_steps || 4)} · <span class="text-indigo-300 font-semibold">${p.mode === "integrated" ? "📅 Inclusa nel piano" : "🧍 Da sola"}</span></div>
</div>
<div class="flex items-center gap-1.5">
<button type="button" data-fw-action="toggle-prog-mode" data-fw-pid="${p.id}" data-fw-mode="${p.mode === "integrated" ? "standalone" : "integrated"}" ${state.busy ? "disabled" : ""} class="px-2.5 py-1 text-xs rounded bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-200 border border-indigo-400/30">${p.mode === "integrated" ? "Passa a: Da sola" : "Includi nel piano"}</button>
<button type="button" data-fw-action="del-prog" data-fw-pid="${p.id}" class="px-2 py-1 text-xs rounded bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">Elimina</button>
</div>
</div>
<div class="rounded-lg px-3 py-2 text-xs ${paused ? "bg-amber-950/50 border border-amber-500/40 text-amber-200" : "bg-slate-900 border border-slate-800 text-slate-200"}">
${paused ? `⚠️ ${esc(ns.message)}` : `🎯 Prossima seduta: <strong>${esc(ns.summary || "--")}</strong>${ns.is_deload ? " <span class='text-sky-300'>(Deload -30%)</span>" : ""}`}
</div>
${p.feasibility && p.feasibility.message ? `<div class="text-[11px] text-slate-400">${esc(p.feasibility.message)}</div>` : ""}
${
paused
? ""
: `<div class="flex flex-wrap items-center gap-1.5">
<button type="button" data-fw-action="send-prog-garmin" data-fw-pid="${p.id}" ${state.busy ? "disabled" : ""} class="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40">⌚ Invia a Garmin</button>
<button type="button" data-fw-action="log-prog" data-fw-pid="${p.id}" data-fw-fb="facile" ${state.busy ? "disabled" : ""} class="px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-emerald-300">✅ Fatta (Facile)</button>
<button type="button" data-fw-action="log-prog" data-fw-pid="${p.id}" data-fw-fb="giusto" ${state.busy ? "disabled" : ""} class="px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-slate-100">✅ Fatta (Giusto)</button>
<button type="button" data-fw-action="log-prog" data-fw-pid="${p.id}" data-fw-fb="al_limite" ${state.busy ? "disabled" : ""} class="px-2.5 py-1.5 rounded-lg text-xs bg-slate-800 hover:bg-slate-700 text-amber-300">😅 Al limite</button>
<button type="button" data-fw-action="log-prog" data-fw-pid="${p.id}" data-fw-fb="fallita" ${state.busy ? "disabled" : ""} class="px-2.5 py-1.5 rounded-lg text-xs bg-rose-950/60 hover:bg-rose-900/60 text-rose-300">❌ Non completata</button>
</div>`
}
</div>`;
})
.join("")
: `<div class="text-xs text-slate-400">Nessuna progressione attiva. Scegli un esercizio qui sopra per iniziare (anche da base 0 con regressioni guidate).</div>`;
return `<div id="progressions-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3.5">
<div>
<h3 class="text-base font-bold text-white flex items-center gap-2"><span>📈</span> Progressioni ad alte ripetizioni</h3>
<p class="text-xs text-slate-400 mt-0.5">Avanza per gradini (anche da 0 reps) con deload automatico ogni 4ª settimana e protezione dolore VAS.</p>
</div>
<div class="flex flex-wrap gap-1.5">${chainPills}</div>
<div class="flex flex-wrap items-center gap-2 text-xs">
<span class="text-slate-400">Modalità:</span>
<button type="button" data-fw-action="select-prog-mode" data-fw-mode="standalone" class="px-3 py-1.5 rounded-xl font-semibold border ${state.progMode === "standalone" ? "bg-indigo-500/25 border-indigo-400 text-indigo-100" : "bg-slate-950 border-slate-700 text-slate-300"}">🧍 Da sola</button>
<button type="button" data-fw-action="select-prog-mode" data-fw-mode="integrated" class="px-3 py-1.5 rounded-xl font-semibold border ${state.progMode === "integrated" ? "bg-emerald-500/25 border-emerald-400 text-emerald-100" : "bg-slate-950 border-slate-700 text-slate-300"}">📅 Inclusa nel piano normale</button>
</div>
<div class="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
<label class="text-xs text-slate-300 flex flex-col gap-1">Base attuale (reps, 0 = regressioni)
<input id="prog-base-input" type="number" min="0" max="100" value="${esc(state.progBaseReps)}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono">
</label>
<label class="text-xs text-slate-300 flex flex-col gap-1">Obiettivo (reps)
<input id="prog-target-input" type="number" min="1" max="200" value="${esc(state.progTargetReps)}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono">
</label>
<label class="text-xs text-slate-300 flex flex-col gap-1">Sedute / settimana
<select id="prog-dpw-select" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
${[2, 3, 4].map((d) => `<option value="${d}" ${Number(state.progDaysPerWeek) === d ? "selected" : ""}>${d} giorni</option>`).join("")}
</select>
</label>
<button type="button" id="prog-btn-create" data-fw-action="create-prog" ${state.busy ? "disabled" : ""} class="min-h-[40px] px-4 py-2 rounded-xl text-xs font-bold bg-indigo-500 hover:bg-indigo-400 text-white disabled:opacity-40">🚀 Avvia progressione</button>
</div>
${statusBanner}
<div class="space-y-2.5" id="prog-active-list">${activeHtml}</div>
</div>`;
}
function renderStrengthTestsCard() {
if (!state.strengthTests.length) return "";
const cur = state.strengthTests.find((t) => t.id === state.selectedTestId) || state.strengthTests[0];
const weightedExs = state.exercises.filter((e) => e.richiede_peso);
const pills = state.strengthTests
.map(
(t) => `<button type="button" data-fw-action="select-test" data-fw-test-id="${esc(t.id)}" class="px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
cur && cur.id === t.id
? "bg-emerald-500/25 border-emerald-400 text-emerald-100"
: "bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500"
}">${esc(t.nome)}${t.excluded_by_injury ? " ⚠️" : ""}</button>`
)
.join("");
const testStatus = state.testStatusMsg
? `<div id="st-status-banner" role="status" class="rounded-xl px-3.5 py-2.5 text-xs border ${
state.testStatusType === "success"
? "bg-emerald-950/60 border-emerald-500/40 text-emerald-200"
: "bg-rose-950/60 border-rose-500/40 text-rose-200"
}">${esc(state.testStatusMsg)}</div>`
: "";
const inputsHtml =
cur.id === "e1rm_submax"
? `<div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
<label class="text-xs text-slate-300 flex flex-col gap-1">Esercizio con carico
<select id="st-ex-select" class="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-2 text-xs text-white">
${weightedExs.map((e) => `<option value="${esc(e.id)}" ${state.testExerciseId === e.id ? "selected" : ""}>${esc(e.nome)}</option>`).join("")}
</select>
</label>
<label class="text-xs text-slate-300 flex flex-col gap-1">Carico usato (kg)
<input id="st-weight-input" type="number" min="1" max="500" step="0.5" value="${esc(state.testWeightKg)}" placeholder="es. 60" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono">
</label>
<label class="text-xs text-slate-300 flex flex-col gap-1">Ripetizioni pulite (3–12)
<input id="st-reps-input" type="number" min="3" max="12" value="${esc(state.testReps)}" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white font-mono">
</label>
</div>`
: `<label class="text-xs text-slate-300 flex flex-col gap-1 max-w-xs">Risultato (${esc(cur.unit)})
<input id="st-value-input" type="number" min="${cur.min_val}" max="${cur.max_val}" value="${esc(state.testValue)}" placeholder="Inserisci numero" class="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-sm text-white font-mono">
</label>`;
const resHtml = state.strengthResults.length
? state.strengthResults
.slice(0, 10)
.map(
(r) => `<div class="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-950/60 border border-slate-800 text-xs">
<div>
<span class="font-mono text-slate-400 mr-2">${esc(r.date_iso)}</span>
<span class="font-semibold text-white">${esc(r.test_name || r.test_id)}</span>
<span class="ml-1.5 font-mono text-emerald-300 font-bold">${esc(r.value)} ${esc(r.unit)}</span>
${r.is_pr ? `<span class="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[10px] font-bold">🏆 PR</span>` : ""}
</div>
<span class="text-[11px] ${r.due_for_retest ? "text-amber-300 font-semibold" : "text-slate-400"}">Ritest: ${esc(r.next_retest_date)}</span>
</div>`
)
.join("")
: `<div class="text-xs text-slate-400">Nessun test registrato. Scegli una prova qui sopra per impostare la tua base.</div>`;
return `<div id="strength-tests-card" class="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 sm:p-5 space-y-3.5">
<div>
<h3 class="text-base font-bold text-white flex items-center gap-2"><span>🎯</span> Test di forza guidati</h3>
<p class="text-xs text-slate-400 mt-0.5">Misura la tua base in sicurezza (mai 1RM reale) per monitorare i progressi e alimentare le progressioni. Ritest consigliato ogni 5 settimane.</p>
</div>
<div class="flex flex-wrap gap-1.5">${pills}</div>
<div class="rounded-xl bg-slate-950/70 border border-slate-800 p-3 text-xs text-slate-300 space-y-1">
<div class="font-semibold text-white">${esc(cur.nome)}</div>
<p>${esc(cur.istruzioni)}</p>
${cur.excluded_by_injury ? `<p class="text-amber-300 font-semibold">⚠️ Attenzione: coinvolge una zona sensibile dichiarata nel tuo profilo.</p>` : ""}
</div>
${testStatus}
${inputsHtml}
<div class="flex flex-wrap items-center gap-2">
<button type="button" id="st-btn-save" data-fw-action="save-test" ${state.busy ? "disabled" : ""} class="min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 disabled:opacity-40">✅ Registra risultato</button>
<button type="button" id="st-btn-garmin" data-fw-action="send-test-garmin" ${state.busy ? "disabled" : ""} class="min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 disabled:opacity-40">⌚ Invia prova a Garmin</button>
</div>
<div class="space-y-1.5 pt-2 border-t border-slate-800" id="st-results-list">${resHtml}</div>
</div>`;
}
function bindEvents(root) {
const nameEl = root.querySelector("#fw-template-name");
if (nameEl) nameEl.addEventListener("input", (e) => { state.title = e.target.value; });
const dateEl = root.querySelector("#fw-date-input");
if (dateEl) dateEl.addEventListener("change", (e) => { state.dateIso = e.target.value; });
const wuEl = root.querySelector("#fw-warmup-cb");
if (wuEl) wuEl.addEventListener("change", (e) => { state.warmupOn = e.target.checked; render(); });
const cdEl = root.querySelector("#fw-cooldown-cb");
if (cdEl) cdEl.addEventListener("change", (e) => { state.cooldownOn = e.target.checked; render(); });
const wuModEl = root.querySelector("#fw-warmup-mod");
if (wuModEl) wuModEl.addEventListener("change", (e) => { state.warmupModule = e.target.value; render(); });
const cdModEl = root.querySelector("#fw-cooldown-mod");
if (cdModEl) cdModEl.addEventListener("change", (e) => { state.cooldownModule = e.target.value; render(); });
const rdCbEl = root.querySelector("#fw-auto-readiness-cb");
if (rdCbEl) rdCbEl.addEventListener("change", (e) => { state.autoAdaptReadiness = e.target.checked; });
const sEl = root.querySelector("#fw-lib-search");
if (sEl) sEl.addEventListener("input", (e) => { state.filterSearch = e.target.value; render(); });
const cEl = root.querySelector("#fw-lib-cat");
if (cEl) cEl.addEventListener("change", (e) => { state.filterCat = e.target.value; render(); });
const eEl = root.querySelector("#fw-lib-eq");
if (eEl) eEl.addEventListener("change", (e) => { state.filterEq = e.target.value; render(); });
const pEl = root.querySelector("#fw-lib-place");
if (pEl) pEl.addEventListener("change", (e) => { state.filterPlace = e.target.value; render(); });
const stValEl = root.querySelector("#st-value-input");
if (stValEl) stValEl.addEventListener("input", (e) => { state.testValue = e.target.value; });
const stWEl = root.querySelector("#st-weight-input");
if (stWEl) stWEl.addEventListener("input", (e) => { state.testWeightKg = e.target.value; });
const stREl = root.querySelector("#st-reps-input");
if (stREl) stREl.addEventListener("input", (e) => { state.testReps = e.target.value; });
const stExEl = root.querySelector("#st-ex-select");
if (stExEl) stExEl.addEventListener("change", (e) => { state.testExerciseId = e.target.value; });
const pBaseEl = root.querySelector("#prog-base-input");
if (pBaseEl) pBaseEl.addEventListener("input", (e) => { state.progBaseReps = e.target.value; });
const pTgtEl = root.querySelector("#prog-target-input");
if (pTgtEl) pTgtEl.addEventListener("input", (e) => { state.progTargetReps = e.target.value; });
const pDpwEl = root.querySelector("#prog-dpw-select");
if (pDpwEl) pDpwEl.addEventListener("change", (e) => { state.progDaysPerWeek = e.target.value; });
root.querySelectorAll("[data-fw-block]").forEach((inp) => {
inp.addEventListener("change", (e) => {
const idx = Number(e.target.getAttribute("data-fw-block"));
const subAttr = e.target.getAttribute("data-fw-sub");
const field = e.target.getAttribute("data-fw-field");
if (!state.blocks[idx]) return;
const val = e.target.value === "" ? "" : Number(e.target.value);
if (subAttr !== null && state.blocks[idx].esercizi && state.blocks[idx].esercizi[Number(subAttr)]) {
state.blocks[idx].esercizi[Number(subAttr)][field] = val;
} else {
state.blocks[idx][field] = val;
}
render();
});
});
root.querySelectorAll("[data-fw-action]").forEach((btn) => {
btn.addEventListener("click", () => {
const act = btn.getAttribute("data-fw-action");
const idx = Number(btn.getAttribute("data-fw-idx"));
if (act === "add-ex") addExerciseById(btn.getAttribute("data-fw-ex-id"));
else if (act === "add-timed") addTimedBlock(btn.getAttribute("data-fw-kind"));
else if (act === "merge-superset") mergeSuperset(idx);
else if (act === "split-superset") splitSuperset(idx);
else if (act === "move-up") moveBlock(idx, -1);
else if (act === "move-down") moveBlock(idx, 1);
else if (act === "dup-block") duplicateBlock(idx);
else if (act === "del-block") removeBlock(idx);
else if (act === "set-rest") {
if (state.blocks[idx]) {
state.blocks[idx].recupero_s = Number(btn.getAttribute("data-fw-val") || 60);
render();
}
} else if (act === "set-target-min") {
state.targetMinutes = Number(btn.getAttribute("data-fw-val") || 45);
render();
} else if (act === "add-set-last") addSetToLast();
else if (act === "focus-library") {
const lib = document.getElementById("fw-lib-search");
if (lib) { lib.scrollIntoView({ behavior: "smooth", block: "center" }); lib.focus(); }
} else if (act === "save-tpl") saveTemplate(false);
else if (act === "save-tpl-new") saveTemplate(true);
else if (act === "load-tpl") loadTemplate(btn.getAttribute("data-fw-tid"), false);
else if (act === "dup-tpl") loadTemplate(btn.getAttribute("data-fw-tid"), true);
else if (act === "del-tpl") deleteTemplate(btn.getAttribute("data-fw-tid"));
else if (act === "send-garmin") sendToGarmin();
else if (act === "select-test") {
state.selectedTestId = btn.getAttribute("data-fw-test-id") || "max_trazioni";
state.testStatusMsg = "";
render();
} else if (act === "save-test") saveStrengthTest();
else if (act === "send-test-garmin") sendStrengthTestGarmin();
else if (act === "select-prog-chain") {
state.progChainId = btn.getAttribute("data-fw-chain") || "trazioni";
render();
} else if (act === "select-prog-mode") {
state.progMode = btn.getAttribute("data-fw-mode") || "standalone";
render();
} else if (act === "toggle-prog-mode") setProgressionMode(btn.getAttribute("data-fw-pid"), btn.getAttribute("data-fw-mode"));
else if (act === "create-prog") createProgression();
else if (act === "log-prog") logProgressionFeedback(btn.getAttribute("data-fw-pid"), btn.getAttribute("data-fw-fb"));
else if (act === "send-prog-garmin") sendProgressionGarmin(btn.getAttribute("data-fw-pid"));
else if (act === "del-prog") deleteProgression(btn.getAttribute("data-fw-pid"));
else if (act === "start-challenge") createChallenge(btn.getAttribute("data-fw-preset"));
else if (act === "log-challenge") logChallengeInc(btn.getAttribute("data-fw-cid"), btn.getAttribute("data-fw-inc"));
else if (act === "send-hyrox-station") sendSpecialtyQuick("send_hyrox_station_to_garmin", { station_id: btn.getAttribute("data-fw-sid") });
else if (act === "send-specialty") {
const k = btn.getAttribute("data-fw-sp-kind");
const a = btn.getAttribute("data-fw-sp-arg");
const b = { kind: k };
if (k === "run_walk") { b.program_id = a; b.week = 1; }
else if (k === "non_run_cardio") { b.discipline = a; b.mode = "aerobic_z2"; b.duration_min = 40; }
else if (k === "running_drills") { b.focus = a; }
else if (k === "plyometrics") { b.level = Number(a || 1); }
sendSpecialtyQuick("send_specialty_workout_to_garmin", b);
}
});
});
}
global.FreeWorkoutBuilder = {
init: loadAll,
reload: function () { return loadAll(true); },
_state: state,
};
})(window);